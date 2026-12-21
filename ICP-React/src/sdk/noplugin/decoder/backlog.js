/** 按 RTP 时间戳、积压和关键帧边界决定是否跳过过时视频，音频不参与视频补帧。 */

// 判断RTP包是否为关键帧起始包（H264: SPS/PPS/IDR单NAL 或 FU-A首片IDR；H265: VPS/SPS/PPS/IDR单NAL 或 FU首片）
function isKeyFrameStartPacket(pkt) {
  try {
    if (!pkt || pkt.length < 14) return false;
    if (102 == g_videoPtType) {
      const nal = 0x1f & pkt[12];
      if (5 == nal || 7 == nal || 8 == nal) return true; // 单NAL: IDR / SPS / PPS
      if (28 == nal && 0x80 & pkt[13] && 5 == (0x1f & pkt[13])) return true; // FU-A首片且NAL类型为IDR
    } else if (104 == g_videoPtType) {
      const t = (0x7e & pkt[12]) >> 1;
      if (19 == t || 32 == t || 33 == t || 34 == t) return true; // 单NAL: IDR/VPS/SPS/PPS
      // FU首片：H265 NAL头占2字节，FU头在 pkt[14]（S位 + 低6位类型）
      if (49 == t && pkt.length > 15 && 0x80 & pkt[14]) {
        const ft = 0x3f & pkt[14];
        if (19 == ft || 32 == ft || 33 == ft || 34 == ft) return true;
      }
    }
  } catch {
    /* 诊断失败不得阻塞解码，未识别的包继续由原解码器处理。 */
  }
  return false;
}

// 提取RTP包时间戳（90kHz）
function rtpTimestamp(pkt) {
  return icpDecoderLifecycle.videoTimestamp(pkt);
}

// 判断是否为本路视频RTP包（实时性保护各入口共用；音频包直接放行，不做丢帧判定）
function isVideoRtpPacket(pkt) {
  return !!(pkt && pkt.length >= 8 && g_videoPtType == (0x7f & pkt[1]));
}

// 计算包媒体时间落后墙钟的毫秒数（<0 表示超前）；首个包校准锚点，媒体超前超3s（漂移/回绕）时重新锚定
function realtimeRtpWallLagMs(pkt) {
  try {
    if (!isVideoRtpPacket(pkt)) return 0; // 仅视频包（音频时钟不同，跳过）
    const ts = rtpTimestamp(pkt);
    const nowMs = performance.now();
    if (0 === g_wallAnchorMs) {
      g_wallAnchorMs = nowMs;
      g_wallAnchorRtpTs = ts;
      return 0;
    }
    let lagMs = nowMs - g_wallAnchorMs - ((ts - g_wallAnchorRtpTs) | 0) / 90;
    if (lagMs < -3000 || lagMs > 3600000) {
      // 媒体超前墙钟(漂移/回绕)或异常：重新锚定
      g_wallAnchorMs = nowMs;
      g_wallAnchorRtpTs = ts;
      return 0;
    }
    return lagMs;
  } catch {
    /* 诊断失败不得阻塞解码，未识别的包继续由原解码器处理。 */
  }
  return 0;
}

/** 关键帧可能只有一个包。帧首同时有 marker 时立即校时，不能等到下一张预测帧才解除保护。 */
function passKeyFramePacket(packet, complete) {
  const nowMs = performance.now();
  g_realtimePassKeyFrame = !complete;
  g_realtimeSkipStartMs = nowMs;
  if (complete) {
    g_wallAnchorMs = nowMs;
    g_wallAnchorRtpTs = rtpTimestamp(packet);
  }
}

// 实时性保护丢包决策（入口/drain 共用）：返回 true 表示丢弃该包。
// 超阈值进入跳帧态丢包；关键帧起始包起整帧透传到帧尾（marker），防止关键帧被延迟判定锯断导致解码断流。
function realtimeRtpDropDecision(pkt, lagMs) {
  const isKey = isKeyFrameStartPacket(pkt);
  const isFrameEnd = 0 !== (0x80 & pkt[1]); // RTP marker位：帧最后一个包
  if (g_realtimeSkipToKey) {
    if (isKey) {
      g_realtimeSkipToKey = false;
      passKeyFramePacket(pkt, isFrameEnd);
      console.info(
        '[' +
          getCurrentDate() +
          '][W.Decoder][RealtimeGuard][RTP] 关键帧到达, 整帧透传开始' +
          ', 本次已丢弃 ' +
          g_realtimeSkipCount +
          ' 包, cid:' +
          g_cid,
      );
      return false;
    }
    if (performance.now() - g_realtimeSkipStartMs > RTP_PROCESS_SKIP_TIMEOUT_MS) {
      g_realtimeSkipToKey = false;
      g_wallAnchorMs = 0; // 超时强退并重新锚定墙钟
      console.warn(
        '[' +
          getCurrentDate() +
          '][W.Decoder][RealtimeGuard][RTP] 跳帧超时强退(未识别到关键帧)' +
          ', 丢弃 ' +
          g_realtimeSkipCount +
          ' 包, cid:' +
          g_cid,
      );
      return false;
    }
    g_realtimeSkipCount++;
    return true; // 丢弃旧帧的包
  }
  if (g_realtimePassKeyFrame) {
    // 帧尾 marker 丢失时超时强退并重锚，避免透传态永久停留导致实时性保护失效
    const isTimeout = performance.now() - g_realtimeSkipStartMs > RTP_PROCESS_SKIP_TIMEOUT_MS;
    if (isFrameEnd || isTimeout) {
      // 收到末包或等待超时都要校时，避免下一帧仍沿用跳帧前的时间差。
      passKeyFramePacket(pkt, true);
      if (isTimeout) {
        console.warn('[' + getCurrentDate() + '][W.Decoder][RealtimeGuard][RTP] 关键帧透传超时强退, cid:' + g_cid);
      }
    }
    return false; // 关键帧整帧透传（含marker帧尾包本身）
  }
  if (lagMs > REALTIME_WALL_LAG_MS) {
    if (isKey) {
      passKeyFramePacket(pkt, isFrameEnd);
      return false;
    }
    g_realtimeSkipToKey = true;
    g_realtimeSkipStartMs = performance.now();
    g_realtimeSkipCount++;
    console.warn(
      '[' +
        getCurrentDate() +
        '][W.Decoder][RealtimeGuard][RTP] 墙钟延迟≈' +
        lagMs.toFixed(0) +
        'ms > ' +
        REALTIME_WALL_LAG_MS +
        'ms, 丢旧帧跳到关键帧, cid:' +
        g_cid,
    );
    return true;
  }
  return false;
}

// RTP入口实时性保护：在 onmessage 收包处调用，返回 true 表示丢弃该包（不入队）。
function realtimeRtpInputGuard(pkt) {
  try {
    if (!isVideoRtpPacket(pkt)) return false;
    const lagMs = realtimeRtpWallLagMs(pkt);
    // 诊断上报仅调试模式开启，避免主线程无消费方时的常驻消息
    const nowDiag = performance.now();
    if (bDebugFlag && nowDiag - g_diagLastPostMs > 2000) {
      g_diagLastPostMs = nowDiag;
      try {
        self.postMessage({
          type: ACTION_MSG_TYPE.DATA_TYPE.REALTIME_DIAG,
          cid: g_cid,
          buf: g_rtpCacheBuffer.length,
          inLag: Math.round(lagMs),
          drLag: Math.round(g_diagLastDrainLagMs),
          q:
            null !== webVideoCodecsDecoder && webVideoCodecsDecoder.getDecodeQueueSize
              ? webVideoCodecsDecoder.getDecodeQueueSize()
              : -1,
          skip: g_realtimeSkipCount,
          drop: g_realtimeDropCount,
          dropping: g_realtimeDropping,
          skipToKey: g_realtimeSkipToKey,
        });
      } catch {
        /* 诊断失败不得阻塞解码，未识别的包继续由原解码器处理。 */
      }
    }
    return realtimeRtpDropDecision(pkt, lagMs);
  } catch {
    /* 诊断失败不得阻塞解码，未识别的包继续由原解码器处理。 */
  }
  return false;
}

// RTP drain 实时性保护：兜底定时器饥饿导致 g_rtpCacheBuffer 内包变陈旧的场景。
function realtimeRtpDrainGuard(pkt) {
  try {
    if (!isVideoRtpPacket(pkt)) return false;
    const lagMs = realtimeRtpWallLagMs(pkt);
    g_diagLastDrainLagMs = lagMs;
    return realtimeRtpDropDecision(pkt, lagMs);
  } catch {
    /* 诊断失败不得阻塞解码，未识别的包继续由原解码器处理。 */
  }
  return false;
}

// RTP缓存排水：同步排空队列，逐个送 wasm 组帧（H264/H265 共用）；超长包丢弃（wasm 内部缓冲固定 1500 且无边界检查）
// 注意：必须在收包处同步调用，不能依赖 setTimeout——后台标签页/Worker 的定时器会被浏览器节流，
// 会导致队列只进不出、内存无界增长直至 OOM。
function drainRtpCacheBuffer() {
  if (null == wasmInstance) return;
  let drained = 0;
  while (null != wasmInstance && g_rtpCacheBuffer.length > 0 && drained++ < 128) {
    const rtpData = g_rtpCacheBuffer.shift();
    if (!rtpData) break;
    // 排队期间解码器可能刚启动并新建了线程（线程池在解码器启动时才扩充）。
    // 以真正送入 wasm 的时刻为准再判断一次，否则主线程会等一个还没启动的解码线程而卡死
    if (pthreadPendingCount() > 0) {
      pthreadReholdPacket(rtpData);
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
    if (realtimeRtpDrainGuard(rtpData)) continue;
    // 恢复流程会把全局 wasmInstance 置空，这里用局部引用，保证触发恢复后 finally 仍能正确释放
    const inst = wasmInstance;
    try {
      icpDecoderLifecycle.withCodecInput(inst, rtpData, (ptr, bytes) => inst._PushVideoRTPPacket(g_cid, ptr, bytes));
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
