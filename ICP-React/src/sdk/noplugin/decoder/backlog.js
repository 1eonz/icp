/**
 * 解码 Worker 收到视频后只在帧边界决定是否追赶。90 kHz 媒体时钟用于比较输入与输出进度，
 * 等待时长取自同源两个 Worker 的单调时钟。网络设备的时钟偏差、低帧率和长 GOP 均不能单独触发丢帧。
 */
// 每路专用线程的音视频共享同一个同步输入区。挂断和自愈由 shutdownDecoder 归还。
const decoderInput = icpDecoderLifecycle.createRtpInput();
const RTP_PREDICTED = 0;
const RTP_CONFIG = 1;
const RTP_RANDOM_ACCESS = 2;

/** 区分参数集和真正能恢复参考链的画面。部分 H.265 设备发 IDR_W_RADL、IDR_N_LP 或 CRA。 */
function videoUnitRole(nal, h264) {
  if (h264) {
    if (nal === 5) return RTP_RANDOM_ACCESS;
    if (nal === 7 || nal === 8) return RTP_CONFIG;
  } else {
    // 16～18 为 BLA，19～20 为 IDR，21 为 CRA。保留 32～34 的参数集，但不提前恢复预测帧。
    if (nal >= 16 && nal <= 21) return RTP_RANDOM_ACCESS;
    if (nal >= 32 && nal <= 34) return RTP_CONFIG;
  }
  return RTP_PREDICTED;
}

/**
 * 仅读取本次固定头之后的 NAL 类型。沿用媒体模块的固定头布局，分片只有起点能开始新的独立图像。
 * H.264 STAP-A 按每段网络序长度定位，不搜索压缩正文。无效或不完整的声明不能据此解除等待。
 */
function videoPacketRole(packet) {
  if (packet.length < 14) return RTP_PREDICTED;
  const h264 = g_videoPtType == 102;
  const type = h264 ? packet[12] & 31 : (packet[12] >> 1) & 63;
  if (h264 && type === 24) {
    let position = 13;
    let role = RTP_PREDICTED;
    while (position + 2 < packet.length) {
      const size = (packet[position] << 8) | packet[position + 1];
      position += 2;
      if (!size || position + size > packet.length) return RTP_PREDICTED;
      role = Math.max(role, videoUnitRole(packet[position] & 31, true));
      position += size;
    }
    return position === packet.length ? role : RTP_PREDICTED;
  }
  if ((h264 && type === 28) || (!h264 && type === 49)) {
    const offset = h264 ? 13 : 14;
    if (packet.length <= offset + 1) return RTP_PREDICTED;
    const fragment = packet[offset];
    const role = videoUnitRole(fragment & (h264 ? 31 : 63), h264);
    if (role === RTP_CONFIG) return role;
    return fragment & 128 && !(fragment & 64) ? role : RTP_PREDICTED;
  }
  return videoUnitRole(type, h264);
}

/** 保持旧版无符号 RTP 时标读取，首包值允许为零。 */
function rtpTimestamp(packet) {
  return icpDecoderLifecycle.videoTimestamp(packet);
}

/** 只用于旧调试消息的 inLag 和 drLag。它描述两种时钟的相对变化，不能解释为本机排队时间。 */
function realtimeRtpWallLagMs(packet, nowMs = performance.now()) {
  const ts = rtpTimestamp(packet);
  const lagMs = nowMs - g_wallAnchorMs - ((ts - g_wallAnchorRtpTs) | 0) / 90;
  if (!g_wallAnchorMs || lagMs < -3000 || lagMs > 3600000) {
    g_wallAnchorMs = nowMs;
    g_wallAnchorRtpTs = ts;
    return 0;
  }
  return lagMs;
}

/** 关键帧可以只有一包。收到末片即完成校时，不把等待关键帧的时间算进刚送入的画面。 */
function passKeyFramePacket(packet, complete, nowMs) {
  g_realtimePassKeyFrame = !complete;
  g_realtimeSkipStartMs = nowMs;
  if (complete) {
    g_wallAnchorMs = nowMs;
    g_wallAnchorRtpTs = rtpTimestamp(packet);
  }
}

/**
 * waitMs 来自首片进入 RTP 线程至解码端收包的实际等待。单帧各片共用一次决策，避免送了一半才截断。
 * 已丢过预测帧时即使等待回落也要等独立画面。五秒兜底只在新时标退出本地跳帧并重置计时锚点，不关闭 Worker。
 */
function realtimeRtpDropDecision(
  packet,
  waitMs,
  role = videoPacketRole(packet),
  nowMs = performance.now(),
  overloaded = false,
  firstInFrame = true,
) {
  const complete = !!(packet[1] & 128);
  if (g_realtimePassKeyFrame) {
    if (complete || nowMs - g_realtimeSkipStartMs > RTP_PROCESS_SKIP_TIMEOUT_MS)
      passKeyFramePacket(packet, true, nowMs);
    return false;
  }
  if (!g_realtimeSkipToKey && !overloaded && waitMs <= REALTIME_WALL_LAG_MS) return false;
  if (role === RTP_RANDOM_ACCESS) {
    g_realtimeSkipToKey = false;
    passKeyFramePacket(packet, complete, nowMs);
    return false;
  }
  // 暂停或调度延迟可能让同一帧的分片跨过期限。首片已丢时放行尾片会把残缺数据送入 WASM。
  // 仅限制超时放行，仍允许同一时标的参数集和真正的随机访问起点按各自规则通过。
  if (firstInFrame && g_realtimeSkipToKey && nowMs - g_realtimeSkipStartMs > RTP_PROCESS_SKIP_TIMEOUT_MS) {
    g_realtimeSkipToKey = false;
    g_wallAnchorMs = 0;
    return false;
  }
  // 参数集可能与 IDR/CRA 分包甚至分时标发送。保留其内容，不把它当作已完成的关键画面。
  if (role === RTP_CONFIG) return false;
  if (!g_realtimeSkipToKey) {
    g_realtimeSkipToKey = true;
    g_realtimeSkipStartMs = nowMs;
  }
  g_realtimeSkipCount++;
  return true;
}

/** 诊断只随调试开关启用。沿用原消息、字段、两秒节奏，端口退出不妨碍媒体收尾。 */
function reportVideoBacklog(packet, nowMs) {
  const lagMs = realtimeRtpWallLagMs(packet, nowMs);
  if (nowMs - g_diagLastPostMs <= 2000) return;
  g_diagLastPostMs = nowMs;
  try {
    self.postMessage({
      type: ACTION_MSG_TYPE.DATA_TYPE.REALTIME_DIAG,
      cid: g_cid,
      buf: g_rtpCacheBuffer.length,
      inLag: Math.round(lagMs),
      drLag: Math.round(g_diagLastDrainLagMs),
      q: webVideoCodecsDecoder?.getDecodeQueueSize?.() ?? -1,
      skip: g_realtimeSkipCount,
      drop: g_realtimeDropCount,
      dropping: g_realtimeDropping,
      skipToKey: g_realtimeSkipToKey,
    });
  } catch {
    // 调试接收方可能先于解码线程停止。
  }
}

/**
 * 将两只线程各自的 timeOrigin 与 performance.now() 相加，两个单调时刻之差才是实际等待毫秒数。
 * 旧端口不带此值时，仅依赖已有的真实解码积压与队列水位，不能用发送端时间猜测。
 */
function realtimeRtpInputGuard(packet, receivedAtMs) {
  const timestamp = rtpTimestamp(packet);
  const first = timestamp !== g_rtpNewFrameTimestamp;
  if (!first && !g_realtimeSkipToKey && !g_realtimePassKeyFrame) return false;
  const nowMs = performance.now();
  const role = videoPacketRole(packet);
  let waitMs = 0;
  let overloaded = false;
  if (first) {
    // 新时间戳说明前一张已结束，某些设备不置 marker，不能让跨帧的透传状态阻塞健康检查。
    if (g_realtimePassKeyFrame) passKeyFramePacket(packet, true, nowMs);
    g_rtpNewFrameTimestamp = timestamp;
    if (bDebugFlag) reportVideoBacklog(packet, nowMs);
    if (Number.isFinite(receivedAtMs)) {
      const elapsed = performance.timeOrigin + nowMs - receivedAtMs;
      if (Number.isFinite(elapsed) && elapsed > 0) waitMs = elapsed;
    }
    overloaded = adaptiveFrameSampleCalculate(timestamp, role);
  }
  return realtimeRtpDropDecision(packet, waitMs, role, nowMs, overloaded, first);
}

// 会议 H.264 的相邻视频时标可能在 5 ms 内连续到达。给已发的 I420 留出短暂的确认时间，
// 预算从该张送出起算，不能每来一片重新续期。12 ms 小于本批 PCMU 一个 20 ms 包的周期。
// 只留压缩包，64 × 1500 字节以内，远小于一张 1080p 原图，也小于单次 128 包的出队上限。
const VIDEO_ACK_GRACE_MS = 12;
const VIDEO_ACK_MAX_PACKETS = 64;
let videoAckWait = null;

/** 只撤销本代的单次等待。停止和换端口时由调用方丢弃旧输入，不能在已释放的堆上补解。 */
function cancelVideoAckWait() {
  if (!videoAckWait) return;
  clearTimeout(videoAckWait.timer);
  videoAckWait = null;
}

/** 后台定时器可能延后。每个后续输入都检查同一截止时间和包数，任一到限就按原顺序立即送入。 */
function submitVideoPacket(packet) {
  g_rtpCacheBuffer.push(packet);
  if (!videoAckWait) return drainRtpCacheBuffer();
  if (g_rtpCacheBuffer.length >= VIDEO_ACK_MAX_PACKETS || performance.now() >= videoAckWait.deadlineMs) {
    resumeVideoAfterAck(true);
  }
}

/** 匹配的确认允许下一张进入原生解码，但不能为同批后续帧重开预算。超时或满队列时整批放行。 */
function resumeVideoAfterAck(expired = false) {
  if (!videoAckWait) return;
  const deadlineMs = expired ? 0 : videoAckWait.deadlineMs;
  cancelVideoAckWait();
  if (!g_decoderRetiring && g_rtpDecoderIsInit) drainRtpCacheBuffer(deadlineMs);
}

/**
 * 只对收到带时刻 PCMU 的 H.264 单线程软解连接生效。RtpFrame.push 在时标变化时才解上一张，
 * 同一时标的后续分片仍直接交给原生组帧器。新时标过早到达时暂留压缩包，给 130 回执处理机会。
 * 音频不进此队列。无确认旧页面、WebCodecs、纯视频和已超预算的慢页面仍直接送入并沿用原丢帧规则。
 */
function waitForVideoAck(packet, batchDeadlineMs) {
  if (!hasTimedPcmu || g_videoPtType !== 102 || g_iDecodeType !== 1 || g_ptWorkers.length) return false;
  if (!batchDeadlineMs || !g_yuvInFlight || !g_yuvThrottleEnabled) return false;
  // WASM 的 i32 回调可能给出负数，统一当成无符号 90 kHz 时标后再和网络序比较。
  if (rtpTimestamp(packet) === g_afterDecodeTimestamp >>> 0) return false;
  const deadlineMs = Math.min(batchDeadlineMs, g_yuvInFlightSince + VIDEO_ACK_GRACE_MS);
  const remainingMs = deadlineMs - performance.now();
  if (remainingMs <= 0) return false;
  const timer = setTimeout(() => {
    if (videoAckWait?.timer === timer) resumeVideoAfterAck(true);
  }, remainingMs);
  videoAckWait = { timer, deadlineMs };
  return true;
}

/** 输入已在唯一入口按整帧作过判断，出队时不能用同一个时钟偏差再次截断这张图。 */
function drainRtpCacheBuffer(batchDeadlineMs = Infinity) {
  if (null == wasmInstance) return;
  let drained = 0;
  while (null != wasmInstance && g_rtpCacheBuffer.length > 0 && drained++ < 128) {
    if (waitForVideoAck(g_rtpCacheBuffer[0], batchDeadlineMs)) return;
    const rtpData = g_rtpCacheBuffer.shift();
    if (!rtpData) break;
    // 排队期间解码器可能刚启动并新建了线程（线程池在解码器启动时才扩充）。
    // 以真正送入 wasm 的时刻为准再判断一次，否则主线程会等一个还没启动的解码线程而卡死
    if (pthreadPendingCount() > 0) {
      pthreadReholdPacket(rtpData);
      // 兼容其它旧胶水在首个压缩包中才创建线程的情况。这一批剩余包也要先于后到的包归入等待队列。
      while (g_rtpCacheBuffer.length) pthreadReholdPacket(g_rtpCacheBuffer.shift());
      return;
    }
    const lastDataLen = rtpData.byteLength;
    if (lastDataLen > 1500) {
      console.warn(
        '[' + getCurrentDate() + '][W.Decoder] rtp packet too large(' + lastDataLen + 'B > 1500B), drop it. cid:',
        g_cid,
      );
      continue;
    }
    if (bDebugFlag) g_diagLastDrainLagMs = realtimeRtpWallLagMs(rtpData);
    // 传入当前实例，恢复中即使全局被清空，旧输入区仍按借用它的堆释放。
    const inst = wasmInstance;
    try {
      decoderInput.push(inst, g_cid, rtpData);
      g_rtpPushErrCount = 0;
    } catch (e) {
      // 单包失败继续处理后续包；连续失败说明 wasm 实例已不可用，接入统一恢复通道
      g_rtpPushErrCount++;
      console.warn(
        '[' + getCurrentDate() + '][W.Decoder] push rtp error(' + g_rtpPushErrCount + '):',
        e,
        'cid:',
        g_cid,
      );
      if (g_rtpPushErrCount >= RTP_PUSH_ERR_MAX) {
        g_rtpPushErrCount = 0;
        startWorkerRecovery('push rtp error');
      }
    }
  }
}
