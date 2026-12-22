/** 加载 WASM 与 WebCodecs，监测解码出图和降级条件。重建保留旧超时、错误码和通知顺序。 */
const decoderModules = icpDecoderLifecycle.decoderModuleLoader(wasm);
// 1 和 2 号消息共用一次加载资格。超时或被复位的旧任务不能替新一轮打印成功或失败。
const loadWasm = async (isCurrent) => {
  try {
    const instance = await decoderModules.load(isCurrent);
    if (!instance || !isCurrent()) return;
    console.log('[' + getCurrentDate() + '][W.Decoder] MSP Wasm', 'loading successfully!');
    return instance;
  } catch (error) {
    if (!isCurrent()) return;
    console.error('[' + getCurrentDate() + '][W.Decoder] MSP Wasm', 'loading failed!');
  }
};

/** 用本地日期格式化诊断时间，媒体调度仍以 performance.now() 单调时钟为准。 */
const getCurrentDate = function () {
  var date = new Date();
  var year = date.getFullYear();
  var month = date.getMonth() + 1;
  month = month < 10 ? '0' + month : month;
  var day = date.getDate();
  day = day < 10 ? '0' + day : day;
  var hour = date.getHours();
  hour = hour < 10 ? '0' + hour : hour;
  var minute = date.getMinutes();
  minute = minute < 10 ? '0' + minute : minute;
  var second = date.getSeconds();
  second = second < 10 ? '0' + second : second;
  var msecond = date.getMilliseconds();
  msecond = msecond < 10 ? '0' + msecond : msecond;
  var current = year + '-' + month + '-' + day + ' ' + hour + ':' + minute + ':' + second + '.' + msecond;
  return current;
};

//*** 初始化webcodecs解码器 ****
const initWebCodecsDecoder = async () => {
  const config = {
    onDecodeError: (error) => {
      if (error?.restart) {
        // 异常前未配对的参数集只属于旧解码器，不能作为新一代的首个访问点。
        previewAccess.reset();
        // 解码器随后由 SDK 重建，新解码器要等到下一个关键帧才出帧。看门狗的出帧基线同步复位，
        // 否则会按重建前最后一次出帧的时间判定"解码停滞"，在等待关键帧期间就把这一路降级到软解。
        // 同时记下报错时刻，让重建后的宽限期从报错时就开始（GPU 进程无响应时，重建本身也会被延迟）
        g_firstFrameOut = false;
        g_firstKeyFrameFedMs = 0;
        g_lastRebuildMs = performance.now();
        // 此刻新解码器尚未创建，实际档位未知，不再提前上报软解；由重建完成后的 recovered 按实际档位判断
      }
      degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] decoder error:', error.type, ',', error.message);
    },
    onStatusChange: (statusInfo) => {
      // 这里只统计解码状态。页面的显示方式由档位通知决定。
      switch (statusInfo.status) {
        case 'waiting_keyframe':
          // 等待关键帧
          console.info('[' + getCurrentDate() + '][W.Decoder] worker 解码器状态:', statusInfo.message);
          break;
        case 'recovered': {
          g_webcodecsRebuildCount++;
          g_lastRebuildMs = performance.now();
          // 重建完成后再读取解码器选定的偏好，避免仅因重建就切换绘制通道。
          const dt = null != webVideoCodecsDecoder ? webVideoCodecsDecoder.getDecodeType() : '';
          if ('prefer-software' === dt) {
            notifyDecodeTierChanged(1);
          }
          degradeLog(
            '[' +
              getCurrentDate() +
              '][W.Decoder][degrade] webcodecs status recovered (rebuild ' +
              g_webcodecsRebuildCount +
              '):',
            statusInfo.message,
            ', decodeType:',
            dt,
          );
          break;
        }
        case 'failed':
          g_webcodecsErrorCount++;
          degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] webcodecs status failed:', statusInfo.message);
          break;
        case 'error':
          console.error('[' + getCurrentDate() + '][W.Decoder] worker 解码器状态:', statusInfo.message);
          break;
        default:
          // 无
          break;
      }
    },
    onFirstFrameDecoded: () => {
      console.log('[' + getCurrentDate() + '][W.Decoder] worker 首帧解码完成！');
    },
  };
  const decoder = new VideoStreamDecoder(config);
  webVideoCodecsDecoder = decoder;
  // 页端默认给前 16 路硬件偏好，达到限额后仅申请软件偏好。普通硬件偏好仍走原先硬件不支持时的软解探测。
  const preference = mspPlayConfig?.forceAcceleration === 'prefer-software' ? 'prefer-software' : undefined;
  await decoder.init(
    g_videoPtType,
    g_systemType,
    (frame) => {
      // 旧实例在关闭前可能仍有异步输出。外层 finally 负责关闭原生帧，不得将它投递给新连接。
      if (decoder === webVideoCodecsDecoder) handleFrame(frame);
    },
    preference,
  );
  if (decoder !== webVideoCodecsDecoder) return;
  // 仅 init 成功后记录解码偏好（init 抛异常时构造函数默认值 prefer-software 会造成误判）
  g_startDecodeType = webVideoCodecsDecoder.getDecodeType();
  webVideoCodecsDecoder.readyFlag = true;
};

//*** 解码健康看门狗与降级（webcodecs硬解 -> webcodecs软解 -> wasm软解） ****
const resetDecodeHealthStats = () => {
  g_firstDemuxMs = 0;
  g_lastDemuxMs = 0;
  g_lastOutputMs = 0;
  g_firstKeyFrameFedMs = 0;
  g_firstFrameOut = false;
  g_webcodecsErrorCount = 0;
  g_webcodecsRebuildCount = 0;
  g_lastRebuildMs = 0;
};

/** 停止本代健康检查并清空句柄，重复调用不得创建新任务。 */
const stopDegradeWatchdog = () => {
  if (null != g_degradeTimer) {
    clearInterval(g_degradeTimer);
    g_degradeTimer = null;
  }
};

// 请求主线程重建 video.play.worker，以 wasm 软解模式继续（每会话仅一次）
const requestWasmFallback = (reason) => {
  if (g_wasmFallbackRequested) return;
  g_wasmFallbackRequested = true;
  g_decodeTier = 2;
  notifyDecodeTierChanged(2);
  g_degradeTriggered = true;
  stopDegradeWatchdog();
  if (null != webVideoCodecsDecoder) {
    webVideoCodecsDecoder.readyFlag = false;
  }
  degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] request wasm fallback, reason:', reason, ', cid:', g_cid);
  self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.REQUEST_WASM_FALLBACK, cid: g_cid, reason: reason });
};

// 逐级降级：当前档位失败后先尝试 webcodecs 软解，软解也失败再请求 wasm
const triggerDegrade = async (reason) => {
  if (g_degradeTriggered || g_decodeTier >= 2 || g_wasmFallbackRequested) return;
  g_degradeTriggered = true;
  const startMs = performance.now();
  const generation = g_initGeneration;
  const queueSize =
    null != webVideoCodecsDecoder && webVideoCodecsDecoder.getDecodeQueueSize
      ? webVideoCodecsDecoder.getDecodeQueueSize()
      : -1;
  degradeLog(
    '[' + getCurrentDate() + '][W.Decoder][degrade] tier',
    g_decodeTier,
    '->',
    g_decodeTier + 1,
    ', reason:',
    reason,
    ', cid:',
    g_cid,
    ', queue:',
    queueSize,
  );
  if (0 == g_decodeTier) {
    try {
      // 重建期间暂停喂帧，避免 decoder 已关闭而短暂异常
      if (null != webVideoCodecsDecoder) {
        webVideoCodecsDecoder.readyFlag = false;
        // 旧硬解尚未用掉的参数不能交给另一只解码器，新一代从自己的码流开始建立参数。
        previewAccess.reset();
      }
      const ok = null != webVideoCodecsDecoder && (await webVideoCodecsDecoder.degradeToSoftware());
      // 探测期间可能发生挂断或同线程恢复，旧结果不能触发新会话降档、恢复或通知。
      if (generation !== g_initGeneration) return;
      if (ok) {
        g_decodeTier = 1;
        notifyDecodeTierChanged(1);
        webVideoCodecsDecoder.readyFlag = true;
        resetDecodeHealthStats();
        // 软解重建后需要重新等关键帧，清理实时性保护遗留状态避免误判
        g_waitKeyFrame = false;
        g_waitKeyDropCount = 0;
        g_realtimeDropping = false;
        g_missingReference = false;
        g_degradeTriggered = false;
        degradeLog(
          '[' + getCurrentDate() + '][W.Decoder][degrade] switched to webcodecs software, cost:',
          (performance.now() - startMs).toFixed(0) + 'ms, cid:',
          g_cid,
        );
        return;
      }
      degradeLog(
        '[' + getCurrentDate() + '][W.Decoder][degrade] rebuild webcodecs software failed, cost:',
        (performance.now() - startMs).toFixed(0) + 'ms, cid:',
        g_cid,
      );
    } catch (e) {
      degradeLog(
        '[' + getCurrentDate() + '][W.Decoder][degrade] rebuild webcodecs software error:',
        e && e.message,
        ', cid:',
        g_cid,
      );
    }
  }
  if (generation === g_initGeneration) requestWasmFallback(reason);
};

// 看门狗：单定时器低频检查，每帧只更新墙钟时间戳
const checkDecodeHealth = () => {
  try {
    if (g_decodeTier >= 2 || g_wasmFallbackRequested) return;
    if (null != webVideoCodecsDecoder && webVideoCodecsDecoder.circuitBroken) {
      triggerDegrade('circuit_broken');
      return;
    }
    if (g_webcodecsErrorCount >= DEGRADE_ERROR_THRESHOLD) {
      triggerDegrade('decode-error');
      return;
    }
    // 距上次重建已超过窗口：之前故障后已稳定运行，视为偶发，计数清零重新累计
    if (g_webcodecsRebuildCount > 0 && performance.now() - g_lastRebuildMs > DEGRADE_REBUILD_WINDOW_MS) {
      g_webcodecsRebuildCount = 0;
    }
    // 同一档位内反复重建解码器：偶发错误自愈可接受，但反复重建说明该档位不稳定，降级换档
    if (g_webcodecsRebuildCount >= DEGRADE_REBUILD_THRESHOLD) {
      degradeLog(
        '[' + getCurrentDate() + '][W.Decoder][degrade] check fail: repeated decoder rebuild, count:',
        g_webcodecsRebuildCount,
        ', cid:',
        g_cid,
      );
      triggerDegrade('repeat-rebuild');
      return;
    }
    // 解码器刚重建过：多路同时重建时 GPU 进程需要时间恢复，期间短时间不出帧不作为降级依据。
    // 此时不叠加另一只解码器，等宽限期结束再依据实际输出判断。
    if (g_lastRebuildMs > 0 && performance.now() - g_lastRebuildMs < DEGRADE_REBUILD_GRACE_MS) return;
    // 主动等关键帧/跳帧期间没有送解码，不判定为停滞（避免实时性保护误触发降级）
    if (g_waitKeyFrame || g_realtimeSkipToKey || g_realtimePassKeyFrame || g_missingReference) return;
    if (0 == g_firstDemuxMs) return;
    const nowMs = performance.now();
    // 解码器未就绪（初始化失败/未创建）：webcodecs 通路无法解码，直接降级
    if (null == webVideoCodecsDecoder || !webVideoCodecsDecoder.readyFlag) {
      if (nowMs - g_firstDemuxMs > DEGRADE_FIRST_FRAME_TIMEOUT_MS) {
        degradeLog(
          '[' + getCurrentDate() + '][W.Decoder][degrade] check fail: decoder not ready, sinceFirstDemux:',
          (nowMs - g_firstDemuxMs).toFixed(0) + 'ms, cid:',
          g_cid,
        );
        triggerDegrade('decoder-not-ready');
      }
      return;
    }
    if (!g_firstFrameOut) {
      // 关键帧已送入但仍无帧输出，视为硬解静默失败。
      // 计时起点是送入的第一帧关键帧：若以最近一帧关键帧为起点，关键帧间隔小于超时时间时永远不会触发
      if (g_firstKeyFrameFedMs > 0 && nowMs - g_firstKeyFrameFedMs > DEGRADE_FIRST_FRAME_TIMEOUT_MS) {
        degradeLog(
          '[' + getCurrentDate() + '][W.Decoder][degrade] check fail: no first frame, sinceFirstKeyFrameFed:',
          (nowMs - g_firstKeyFrameFedMs).toFixed(0) + 'ms, sinceFirstDemux:',
          (nowMs - g_firstDemuxMs).toFixed(0) + 'ms, queue:',
          null != webVideoCodecsDecoder && webVideoCodecsDecoder.getDecodeQueueSize
            ? webVideoCodecsDecoder.getDecodeQueueSize()
            : -1 + ', cid:',
          g_cid,
        );
        triggerDegrade('first-frame-timeout');
      }
      return;
    }
    // 输入仍在持续但没有输出：判定解码停滞
    if (nowMs - g_lastOutputMs > DEGRADE_STALL_TIMEOUT_MS && nowMs - g_lastDemuxMs <= DEGRADE_STALL_TIMEOUT_MS) {
      degradeLog(
        '[' + getCurrentDate() + '][W.Decoder][degrade] check fail: output stall, sinceLastOutput:',
        (nowMs - g_lastOutputMs).toFixed(0) + 'ms, sinceLastDemux:',
        (nowMs - g_lastDemuxMs).toFixed(0) + 'ms, queue:',
        null != webVideoCodecsDecoder && webVideoCodecsDecoder.getDecodeQueueSize
          ? webVideoCodecsDecoder.getDecodeQueueSize()
          : -1 + ', cid:',
        g_cid,
      );
      triggerDegrade('frame-stall');
    }
  } catch {
    /* 本轮健康检查失败时继续使用当前档位，下一轮再判断。 */
  }
};

/** 只为运行中的 WebCodecs 路径开启一只低频定时器，WASM 已经是末级。 */
const startDegradeWatchdog = () => {
  if (null != g_degradeTimer) return;
  if (0 != g_iDecodeType) return; // wasm 解码档不再降级
  g_degradeTimer = setInterval(checkDecodeHealth, DEGRADE_CHECK_INTERVAL_MS);
  degradeLog(
    '[' + getCurrentDate() + '][W.Decoder][degrade] watchdog start, interval:',
    DEGRADE_CHECK_INTERVAL_MS + 'ms, cid:',
    g_cid,
  );
};
