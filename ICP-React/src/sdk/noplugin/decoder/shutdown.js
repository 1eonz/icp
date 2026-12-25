/**
 * 线程最终退出与内部自愈共用收尾。无私有端口时下一条初始化会紧跟着同步执行，
 * 所以任何 await 都放在同步解绑之后。最终退出另等原生解码器关闭并确认。
 */

/** 同一线程恢复后从首帧重新校时。序号只递增，避免恢复前旧 130/131 解锁恢复后的新帧。 */
function clearDecoderFlow() {
  // 清除异步唤醒后再放弃压缩包，防止旧代定时器碰到重开的解码器。
  cancelVideoAckWait();
  g_rtpCacheBuffer.length = 0;
  previewAccess.reset();
  g_realtimeDropping = false;
  g_missingReference = false;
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
  g_backlogDropping = false;
  g_keyFrameFllowCount = 0;
  // 每代首次收到的 110 重新建立诊断原点，不沿用故障前的排队统计。
  g_diagLastDrainLagMs = -1;
  g_diagLastPostMs = 0;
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
  if (g_decoderRetiring) {
    recoveringAudio.clear();
    decoderModules.stop();
  }
  g_initGeneration++;
  workerCodec.reset();
  clearTimeout(g_pthreadLoadErrorTimer);
  g_pthreadLoadErrorTimer = null;
  stopDegradeWatchdog();
  if (g_decoderRetiring && workerPort) {
    workerPort.onmessage = null;
    workerPort.close();
    workerPort = null;
  }
  mspPlayConfig = null;
  // 内部自愈没有改变媒体订阅。保留最新的 122 和摄像头规格，在加载途中若收到关闭订阅，以新指令为准。
  if (g_decoderRetiring) g_cameraConfig = g_getMediaDataJson = null;
  g_rtpDecoderIsInit = g_cameraEncoderIsInit = false;
  webVideoCodecsDecoder = wasmInstance = g_encodeWasmInstance = null;
  let completed = true;
  try {
    instance?._StopRTPParse(g_cid);
  } catch {
    completed = false;
  } finally {
    // 旧堆异常时释放也可能失败，仍需继续停止线程、复位并回复本次停止确认。
    try {
      decoderInput.release();
    } catch {
      completed = false;
    }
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
const guardedDecoderCommand = icpDecoderLifecycle.guardDecoderShutdown(self.onmessage, ACTION_MSG_TYPE.DATA_TYPE);
/** 在等待初始化收尾之前先锁住故障恢复，避免挂断期间的模块失败被误报成 133。 */
self.onmessage = function handleDecoderCommand(event) {
  if (event.data?.type === ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP && event.ports?.length) {
    g_decoderRetiring = true;
    // 挂断优先，不能让在途确认随后触发 133 重建，同一次停止仍走原来的私有确认端口。
    cancelAudioHandoff?.();
    // 不等 8 秒加载预算才退出。直接唤醒还在等共享结果的本路，另一线程可继续使用相同下载。
    decoderModules.stop();
  }
  if (g_decoderRetiring && event.data?.type !== ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP) return Promise.resolve();
  return guardedDecoderCommand.call(this, event);
};
