/**
 * 解码侧唯一 RTP 入口。只接收本代端口，PCMU、PCMA、AMR 独立解码，
 * 视频按同一时间戳计算一次丢帧判据，不对每个分片重复计算或创建定时任务。
 */

// 首次启动前由收包线程暂存，内部自愈时原端口仍在送包，只有本解码线程知道堆的重建进度。
// 沿用启动时的 10 包、200 ms 双限，不为每个包单独创建定时器。不会跨端口或跨通话保留音频。
const recoveringAudio = new icpDecoderLifecycle.StartingAudio();
// 带原始接收时刻的 110 同时表明本路有语音并且两端支持故障交接。纯监控和旧端口无需额外等待。
let hasTimedAudio = false;
// 仅对已复核的 PCMU 与 H.264 组合启用短等待，不能用通道名猜测音频类型或改变其它编码的时序。
let hasTimedPcmu = false;

/**
 * 只保存同一条连接在内部恢复期间收到的完整 PCMU、PCMA 或 AMR 包。
 * 原端口转移的是独占缓冲，直接保存即可。测试或线程池传入切片时只复制当前可见数据。
 * 视频参考帧可能已经不完整，仍等重新同步，不把高码率视频塞入这段语音缓冲。
 */
function holdRecoveryAudio(bytes, receivedAtMs) {
  if (!bytes || bytes.byteLength < 12 || bytes.byteLength > 1500) return;
  const packet = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const type = packet[1] & 0x7f;
  if (type !== 0 && type !== 8 && type !== 114) return;
  const full = packet.byteOffset === 0 && packet.byteLength === packet.buffer.byteLength;
  // 首次到达 RTP 端时开始计算包龄。只有旧端口缺标记时，才用本解码线程的实际到达时刻。
  const received = Number.isFinite(receivedAtMs) ? receivedAtMs : performance.timeOrigin + performance.now();
  recoveringAudio.hold(full ? packet.buffer : packet.slice().buffer, received);
}

/** 数据是独占整包或线程池暂存的视图。固定头不足、过大、已经挂断的输入不交给原生解码器。 */
function receiveDecoderPacket(bytes, receivedAtMs) {
  if (!bytes || bytes.byteLength < 12 || bytes.byteLength > 1500 || g_decoderRetiring) return;
  if (!g_rtpDecoderIsInit || !wasmInstance) {
    if (g_workerErrorRecoverPending && workerPort) holdRecoveryAudio(bytes, receivedAtMs);
    return;
  }
  if (pthreadPendingCount() > 0) {
    pthreadReholdPacket(bytes, receivedAtMs);
    return;
  }
  const packet = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const type = packet[1] & 0x7f;
  if (type === 0 || type === 8 || type === 114) {
    if (Number.isFinite(receivedAtMs)) {
      hasTimedAudio = true;
      if (type === 0) hasTimedPcmu = true;
    }
    pushAudioRtpToWasm(packet);
    return;
  }
  if (type != g_videoPtType || (type !== 102 && type !== 104)) return;
  if (realtimeRtpInputGuard(packet, receivedAtMs)) return;
  submitVideoPacket(packet);
}

/** 127 只要求原生 WebCodecs 等下一张关键帧。WASM 自行处理参考帧缺失，不能停止它的音频解码。 */
function attachRtpInput(port) {
  if (workerPort && workerPort !== port) {
    hasTimedAudio = hasTimedPcmu = false;
    // 旧端口已交出的短等待包属于上一条输入流，迟到的确认不可把它们带进新流。
    cancelVideoAckWait();
    g_rtpCacheBuffer.length = 0;
    recoveringAudio.clear();
    workerPort.onmessage = null;
    workerPort.close();
  }
  workerPort = port;
  port.onmessage = ({ data }) => {
    if (port !== workerPort) return;
    switch (data.type) {
      case ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA:
        receiveDecoderPacket(data.data, data.receivedAtMs);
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
