/**
 * 解码侧唯一 RTP 入口。只接收本代端口，PCMU、PCMA、AMR 独立解码，
 * 视频按同一时间戳计算一次丢帧判据，不对每个分片重复计算或创建定时任务。
 */

/** 只有存在真实积压才抽 H.264 的非关键帧。长 GOP 本身不代表解码吃紧，H.265 沿用原抽帧上限。 */
function sampleVideoPacket(packet) {
  const timestamp = rtpTimestamp(packet);
  const key = isKeyFrameStartPacket(packet);
  if (timestamp !== g_rtpNewFrameTimestamp || key) {
    g_rtpNewFrameTimestamp = timestamp;
    adaptiveFrameSampleCalculate(timestamp);
    g_keyFrameRtpFlag = key;
    g_keyFrameFllowCount = key ? 0 : g_keyFrameFllowCount + 1;
    if (g_videoPtType == 102) {
      const ticks = calcDecodeBacklogTs();
      if (ticks > G_DECODE_BACKLOG_TS || g_rtpCacheBuffer.length >= G_RTP_BACKLOG_DROP_WATERMARK)
        g_backlogDropping = true;
      else if (ticks < G_DECODE_BACKLOG_RESUME_TS) g_backlogDropping = false;
    }
  }
  if (g_keyFrameRtpFlag || g_keyFrameFllowCount < g_PFrameMaxShowCount) return true;
  return g_videoPtType == 102 && !g_backlogDropping;
}

/**
 * 数据是独占的整包或线程池暂存的原视图，头不足、过大都不送入原生解码器。
 * 自愈重新加载期间直接丢弃过期输入，不能堆在等待队列里，避免恢复后先播放几秒旧视频。
 */
function receiveDecoderPacket(bytes) {
  if (!bytes || bytes.byteLength < 12 || bytes.byteLength > 1500 || !g_rtpDecoderIsInit || !wasmInstance) return;
  if (pthreadPendingCount() > 0) {
    pthreadReholdPacket(bytes);
    return;
  }
  const packet = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const type = packet[1] & 0x7f;
  if (type === 0 || type === 8 || type === 114) {
    pushAudioRtpToWasm(packet);
    return;
  }
  if (type != g_videoPtType || (type !== 102 && type !== 104)) return;
  if (realtimeRtpInputGuard(packet) || !sampleVideoPacket(packet)) return;
  g_rtpCacheBuffer.push(packet);
  drainRtpCacheBuffer();
}

/** 127 只要求原生 WebCodecs 等下一张关键帧。WASM 自行处理参考帧缺失，不能停止它的音频解码。 */
function attachRtpInput(port) {
  if (workerPort && workerPort !== port) {
    workerPort.onmessage = null;
    workerPort.close();
  }
  workerPort = port;
  port.onmessage = ({ data }) => {
    if (port !== workerPort) return;
    switch (data.type) {
      case ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA:
        receiveDecoderPacket(data.data);
        break;
      case ACTION_MSG_TYPE.DATA_TYPE.DECODE_WAIT_KEY_FRAME:
        if (webVideoCodecsDecoder?.readyFlag && !g_waitKeyFrame) {
          g_waitKeyFrame = true;
          g_waitKeyStartMs = performance.now();
          g_waitKeyDropCount = 0;
        }
        break;
    }
  };
  port.start();
}

/** 摄像头 H.264 只需封装，I420 还需要编码。两条链都在本次同步调用完成后归还输入，不保留页面数据。 */
function encodeCameraPacket(data, encoded) {
  const instance = g_encodeWasmInstance;
  if (!g_cameraEncoderIsInit || !instance) return;
  const bytes = data.data instanceof Uint8Array ? data.data : new Uint8Array(data.data);
  icpDecoderLifecycle.withCodecInput(instance, bytes, (pointer, size) => {
    if (encoded) instance._PushAvcStream(pointer, size, data.ssrcVideo);
    else instance._YUVToRTP(pointer, size, data.ssrcVideo);
  });
}
