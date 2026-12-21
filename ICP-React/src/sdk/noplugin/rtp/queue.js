/**
 * RTP 收包分派。纯语音继续以 125 交给页面，视频通话的音频和视频只通过本代端口转移给解码器。
 * 所有媒体数据都在当前线程处理类型和队列，不给 React 或共享信令线程发送高频帧。
 */

/** 转移 WebSocket 交出的独占包。转移成功后不可再访问 buffer，调用方必须先完成所有计数和类型判断。 */
function sendRtpDataToDecodeChannelMessage(bytes) {
  if (!workerPort) return;
  workerPort.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA, data: bytes }, [bytes]);
}

/** 确认只来自当前端口，不能用上一代的就绪消息启动新队列。先送音频再唤醒视频，避免首句被大量分片阻挡。 */
function decoderReady(port) {
  if (port !== workerPort || g_DecoderWorkerIsReady) return;
  g_DecoderWorkerIsReady = true;
  startingAudio.flush(performance.now(), sendRtpDataToDecodeChannelMessage);
  g_rtpQueue?.resume();
}

/** 每次重建都要清空两类队列、撤下旧端口，避免旧码流进入同号的新解码器。 */
function attachDecoder(port) {
  startingAudio.clear();
  g_rtpQueue?.destroy();
  if (workerPort) {
    workerPort.onmessage = null;
    workerPort.close();
  }
  g_DecoderWorkerIsReady = false;
  workerPort = port;
  g_rtpQueue = new icpTransportLifecycle.VideoPackets({
    send: sendRtpDataToDecodeChannelMessage,
    /** 只在当前代确实跳过一组旧分片时通知等待关键帧，不向新端口补发旧的 127。 */
    waitKeyFrame() {
      if (port === workerPort) port.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.DECODE_WAIT_KEY_FRAME });
    },
  });
  port.onmessage = (event) => {
    switch (event.data.type) {
      case ACTION_MSG_TYPE.DATA_TYPE.DECODE_WORKER_INIT_WASM_OVER:
        decoderReady(port);
        break;
    }
  };
  port.start();
}

/** 按低七位读取 PCMU、PCMA、AMR 和两种视频类型。长度不足固定头的包不能误判为 0 号音频。 */
function receiveMediaPacket(event) {
  const bytes = event.data;
  if (!bytes) return;
  if (g_WebsocketOnlyAudoData) {
    self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.ONLY_AUDIO_RTP_PACKET, cid: g_websocketParam.cid, data: bytes });
    return;
  }
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < 12) return;
  const packet = new Uint8Array(bytes);
  const type = packet[1] & 0x7f;
  if (type === 0 || type === 8 || type === 114) {
    if (g_DecoderWorkerIsReady) sendRtpDataToDecodeChannelMessage(bytes);
    else startingAudio.hold(bytes, performance.now());
    return;
  }
  if (type === 102 || type === 104) g_rtpQueue?.write(packet);
}
