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

// 首次启动前由收包线程暂存，内部自愈时原端口仍在送包，只有本解码线程知道堆的重建进度。
// 沿用启动时的 10 包、200 ms 双限，不为每个包单独创建定时器。不会跨端口或跨通话保留音频。
const recoveringAudio = new icpDecoderLifecycle.StartingAudio();

/**
 * 只保存同一条连接在内部恢复期间收到的完整 PCMU、PCMA 或 AMR 包。
 * 原端口转移的是独占缓冲，直接保存即可。测试或线程池传入切片时只复制当前可见数据。
 * 视频参考帧可能已经不完整，仍等重新同步，不把高码率视频塞入这段语音缓冲。
 */
function holdRecoveryAudio(bytes) {
  if (g_decoderRetiring || !g_workerErrorRecoverPending || !workerPort) return;
  const packet = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const type = packet[1] & 0x7f;
  if (type !== 0 && type !== 8 && type !== 114) return;
  const full = packet.byteOffset === 0 && packet.byteLength === packet.buffer.byteLength;
  recoveringAudio.hold(full ? packet.buffer : packet.slice().buffer, performance.now());
}

/** 数据是独占整包或线程池暂存的视图。固定头不足、过大、已经挂断的输入不交给原生解码器。 */
function receiveDecoderPacket(bytes) {
  if (!bytes || bytes.byteLength < 12 || bytes.byteLength > 1500 || g_decoderRetiring) return;
  if (!g_rtpDecoderIsInit || !wasmInstance) {
    holdRecoveryAudio(bytes);
    return;
  }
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
    recoveringAudio.clear();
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
