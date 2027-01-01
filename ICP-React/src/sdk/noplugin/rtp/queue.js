/**
 * RTP 收包分派。纯语音继续以 125 交给页面，视频通话的音频和视频只通过本代端口转移给解码器。
 * 所有媒体数据都在当前线程处理类型和队列，不给 React 或共享信令线程发送高频帧。
 */

// 每只专用收包线程属于一条连接。只记视频包数与本线程的两个单调时刻，不保存包、标识或地址。
// 这两个计数跨解码端口替换连续累计，不能把连接内的换代误读成再次收到第一包。
const videoProgress = { received: 0, posted: 0, receivedMs: 0, postedMs: 0, reported: false };

/**
 * 在已收视频的连接第一次报告 error 或异常 close 时，给本机控制台留一条排查空窗的记录。
 * 接收指收包回调看到包，转交只说明 110 成功投递，无法证明对端消费。没有转交过用 null 区别于刚转交。
 * 主动停止先清空队列。这里不创建轮询、不接管重拨，也不把记录加到原来的 7 / 8 消息中。
 */
function reportInterruptedVideo(phase) {
  if (!g_rtpQueue || !videoProgress.received || videoProgress.reported) return;
  videoProgress.reported = true;
  const now = performance.now();
  try {
    // 提前序列化白名单数字，线程销毁后仍能从本机控制台文本读取，不能把整个事件或连接交给日志。
    console.info(
      '[ICP][video-input]',
      JSON.stringify({
        phase,
        received: videoProgress.received,
        posted: videoProgress.posted,
        sinceReceiveMs: Math.round(now - videoProgress.receivedMs),
        sincePostMs: videoProgress.posted ? Math.round(now - videoProgress.postedMs) : null,
        decoderReady: g_DecoderWorkerIsReady,
      }),
    );
  } catch {
    // 宿主可以禁用或包装控制台。日志异常不能触发第二次 Worker 故障。
  }
}

/** 转移 WebSocket 交出的独占包。转移成功后不可再访问 buffer，调用方必须先完成所有计数和类型判断。 */
function sendRtpDataToDecodeChannelMessage(bytes, timestamp, receivedAtMs) {
  if (!workerPort) return;
  const message = { type: ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA, data: bytes };
  // 仅在 110 私有消息中标记语音与视频首片的本地接收时刻。不改 RTP 字节、媒体时标或上级事件。
  if (Number.isFinite(receivedAtMs)) message.receivedAtMs = receivedAtMs;
  workerPort.postMessage(message, [bytes]);
  // 只有 VideoPackets 提供视频时标，零也是有效值。投递抛错时不更新，音频先到或持续到达也不刷新视频时刻。
  if (timestamp !== undefined) {
    videoProgress.posted++;
    videoProgress.postedMs = performance.now();
  }
}

/** 确认只来自当前端口，不能用上一代的就绪消息启动新队列。先送音频再唤醒视频，避免首句被大量分片阻挡。 */
function decoderReady(port) {
  if (port !== workerPort || g_DecoderWorkerIsReady || g_decoderHandoff) return;
  g_DecoderWorkerIsReady = true;
  // 补投期间端口可能被同步替换或暂停。后续旧语音不得跨代，旧 11 也不能提前启动新一代视频。
  startingAudio.flush(performance.timeOrigin + performance.now(), (bytes, receivedAtMs) => {
    if (port !== workerPort || !g_DecoderWorkerIsReady) return;
    try {
      sendRtpDataToDecodeChannelMessage(bytes, undefined, receivedAtMs);
    } catch {
      // 单个启动包转移失败后不能重发，也不能因此跳过剩余有效语音或首张已就绪的画面。
    }
  });
  if (port === workerPort && g_DecoderWorkerIsReady) g_rtpQueue?.resume();
}

/**
 * 仅当前解码端口可以暂停本路。先禁止继续转移，再从相同端口回送 paused，确保它排在先前的 110 之后。
 * 如果对面还有未消费的包，接回原来的独占缓冲并按顺序放在新到语音之前。没有逐包确认和常驻定时器。
 */
function pauseFailedDecoder(port, message) {
  if (port !== workerPort) return;
  let reply;
  if (!g_decoderHandoff) {
    g_DecoderWorkerIsReady = false;
    g_rtpQueue?.destroy();
    g_rtpQueue = null;
    g_decoderHandoff = message.phase === 'pause' ? 'paused' : 'retired';
    if (g_decoderHandoff === 'retired') return;
    reply = 'paused';
  } else if (g_decoderHandoff === 'paused' && message.phase === 'return') {
    g_decoderHandoff = 'retired';
    startingAudio.prependReturned(message.packets, performance.timeOrigin + performance.now());
    reply = 'stored';
  } else return;
  try {
    port.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.DECODER_RECOVERY_EXHAUSTED, phase: reply });
  } catch {
    // 旧端口可能已被页面撤销，不能让确认失败关闭仍在送音的媒体 WebSocket。
  }
}

/**
 * 仅原连接的 133 与页面明确要求接续同时成立时，交还最近 10 包且不超过 200 ms 的语音。
 * 普通重绑、128 降级、同号新开和主动挂断都清空旧内容。双方消息跨端口先后不定，旧通知只认端口对象。
 */
function attachDecoder(port, resumeAudio = false) {
  if (!g_decoderHandoff || !resumeAudio) startingAudio.clear();
  g_decoderHandoff = null;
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
      case ACTION_MSG_TYPE.DATA_TYPE.DECODER_RECOVERY_EXHAUSTED:
        pauseFailedDecoder(port, event.data);
        break;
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
    // 只读取一次收包时刻。即使交接两次，200 ms 的预算仍从本次到达开始计算。
    const receivedAtMs = performance.timeOrigin + performance.now();
    if (g_DecoderWorkerIsReady) sendRtpDataToDecodeChannelMessage(bytes, undefined, receivedAtMs);
    else startingAudio.hold(bytes, receivedAtMs);
    return;
  }
  if (type === 102 || type === 104) {
    videoProgress.received++;
    videoProgress.receivedMs = performance.now();
    g_rtpQueue?.write(packet, videoProgress.receivedMs);
  }
}
