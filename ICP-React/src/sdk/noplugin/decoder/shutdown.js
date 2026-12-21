/**
 * 线程最终退出与内部自愈共用收尾。无私有端口时下一条初始化会紧跟着同步执行，
 * 所以任何 await 都放在同步解绑之后。最终退出另等原生解码器关闭并确认。
 */

/** 同一线程恢复后从首帧重新校时。序号只递增，避免恢复前旧 130/131 解锁恢复后的新帧。 */
function clearDecoderFlow() {
  g_rtpCacheBuffer.length = 0;
  g_realtimeDropping = false;
  g_realtimeDropCount = 0;
  g_waitKeyFrame = false;
  g_waitKeyDropCount = 0;
  g_realtimeSkipToKey = false;
  g_realtimeSkipCount = 0;
  g_rtpPushErrCount = 0;
  g_realtimePassKeyFrame = false;
  g_wallAnchorMs = g_wallAnchorRtpTs = 0;
  g_beforeDecodeTimestamp = 0;
  g_afterDecodeTimestamp = g_rtpNewFrameTimestamp = undefined;
  g_keyFrameRtpFlag = g_backlogDropping = g_isKeyFrameExtracted = false;
  g_keyFrameFllowCount = 0;
  g_PFrameMaxShowCount = 500;
  g_yuvInFlight = g_demuxInFlight = false;
  g_yuvInFlightSince = g_demuxInFlightSince = 0;
  g_yuvStatTime = g_demuxStatTime = 0;
  g_yuvSentCount = g_yuvDropCount = g_demuxSentCount = g_demuxDropCount = 0;
  g_decodeTier = 2;
  g_wasmFallbackRequested = g_degradeTriggered = false;
  resetDecodeHealthStats();
}

/** 先断开当前回调，再清理旧实例。停止失败也必须终止本代 pthread，交给页面的布尔确认只发一次。 */
async function shutdownDecoder(event) {
  const final = Boolean(event.ports?.length);
  const decoder = webVideoCodecsDecoder;
  const instance = wasmInstance;
  const children = g_ptWorkers.slice();
  g_initGeneration++;
  workerCodec.reset();
  clearTimeout(g_pthreadLoadErrorTimer);
  g_pthreadLoadErrorTimer = null;
  stopDegradeWatchdog();
  if (final && workerPort) {
    workerPort.onmessage = null;
    workerPort.close();
    workerPort = null;
  }
  mspPlayConfig = g_getMediaDataJson = null;
  g_rtpDecoderIsInit = g_cameraEncoderIsInit = false;
  webVideoCodecsDecoder = wasmInstance = g_encodeWasmInstance = null;
  let completed = true;
  try {
    instance?._StopRTPParse(g_cid);
  } catch {
    completed = false;
  } finally {
    // 必须等原生解析器退出后再终止其依赖线程。超时仍由页面的独立计时器终止整只 Worker。
    pthreadResetHold();
    pthreadTerminateAll(children);
    clearDecoderFlow();
  }
  try {
    const closing = decoder?.close();
    if (final) await closing;
    else closing?.catch?.(() => console.warn('[W.Decoder] 自愈前关闭旧解码器失败'));
  } catch {
    completed = false;
  } finally {
    icpDecoderLifecycle.confirmWorkerStop(event, completed);
  }
}

// 先等已启动的探测或模块初始化收尾，最终停止期间拒绝重入。内部自愈不走私有端口。
self.onmessage = icpDecoderLifecycle.guardDecoderShutdown(self.onmessage, ACTION_MSG_TYPE.DATA_TYPE);
