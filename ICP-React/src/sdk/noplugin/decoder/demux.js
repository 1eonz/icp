/**
 * 只在开启调试或透传时复制当前帧。对 WASM 子视图直接 postMessage 会克隆整个底层堆，
 * 共享堆还会让上层读到下次回调覆盖后的内容。两种订阅各持有一份独占的有符号字节，互不分离对方的 buffer。
 */
function publishCompressedFrame(bytes, frametype) {
  if (bDebugFlag) {
    const videodata = new Int8Array(bytes);
    self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.H264_H265_DATA, videodata, frametype }, [videodata.buffer]);
  }
  if (g_getMediaDataJson && (g_getMediaDataJson.dataType == '1' || g_getMediaDataJson.dataType == '2')) {
    const data = new Int8Array(bytes);
    // 透传格式沿用旧 videoFormat 的比较规则，不将 videoPtType 的数字语义悄悄带入旧回调。
    const format = mspPlayConfig.videoFormat == 102 ? 'H264' : 'H265';
    self.postMessage(
      { type: ACTION_MSG_TYPE.DATA_TYPE.CALLBACK_VIDEO_STREAM_DATA, data, cid: g_getMediaDataJson.cid, format },
      [data.buffer],
    );
  }
}

/** 从带三或四字节起始码的 Annex B 中读取首个网络抽象层单元。保留原 H.265 掩码值而非移位后的编号。 */
function firstUnitType(bytes) {
  if (bytes[0] !== 0 || bytes[1] !== 0) return 0;
  const offset = bytes[2] === 1 ? 3 : bytes[2] === 0 && bytes[3] === 1 ? 4 : 0;
  if (!offset || bytes.length <= offset) return 0;
  return bytes[offset] & (g_videoPtType === 102 ? 0x1f : 0x7e);
}

/** WASM 解复用送出的压缩视频帧。保留原始时间戳和关键帧依赖，失败走解码恢复路径。 */
const handleDemuxData = (start, size, frametype, timestamp) => {
  const isKeyFrame = frametype == PROMISE_KEY_FRAME_TYPE_H264 || PROMISE_KEY_FRAME_TYPE_H265 == frametype;
  try {
    // 解码健康统计：记录 demux 输入时刻，用于判断输入是否持续（区分"无输入"与"解码停滞"）
    if (0 == g_firstDemuxMs) g_firstDemuxMs = performance.now();
    const demuxNowMs = performance.now();
    // 输入中断后恢复：以当前时刻重锚出帧基准，避免断流前的旧出帧时刻导致恢复瞬间被误判为解码停滞
    if (g_lastDemuxMs > 0 && demuxNowMs - g_lastDemuxMs > DEGRADE_STALL_TIMEOUT_MS) {
      g_lastOutputMs = demuxNowMs;
    }
    g_lastDemuxMs = demuxNowMs;
    g_beforeDecodeTimestamp = timestamp;
    // 实时性保护（webcodecs 路径）：按解码队列深度抽帧，防止内部队列积压导致延迟无限增长
    try {
      if (null != webVideoCodecsDecoder && webVideoCodecsDecoder.readyFlag) {
        const queueSize = webVideoCodecsDecoder.getDecodeQueueSize();
        if (!g_realtimeDropping && queueSize > REALTIME_DROP_QUEUE_FRAMES) {
          g_realtimeDropping = true;
          console.warn(
            '[' +
              getCurrentDate() +
              '][W.Decoder][RealtimeGuard] 待解码队列 ' +
              queueSize +
              ' 帧 > ' +
              REALTIME_DROP_QUEUE_FRAMES +
              ', 开始丢P帧跳到实时点, cid:' +
              g_cid,
          );
        }
        if (g_realtimeDropping) {
          if (!isKeyFrame) {
            g_realtimeDropCount++;
            if (0 == g_realtimeDropCount % 50) {
              // 每50帧告警一次，避免日志刷屏
              console.warn(
                '[' +
                  getCurrentDate() +
                  '][W.Decoder][RealtimeGuard] 丢帧中, 队列 ' +
                  queueSize +
                  ' 帧, 累计丢弃 ' +
                  g_realtimeDropCount +
                  ' 帧, cid:' +
                  g_cid,
              );
            }
            return; // 丢P帧，等关键帧恢复（避免参考缺失花屏）
          }
          // 关键帧永远放行；队列排空后恢复正常解码
          if (queueSize <= REALTIME_RESUME_QUEUE_FRAMES) {
            g_realtimeDropping = false;
            console.info(
              '[' +
                getCurrentDate() +
                '][W.Decoder][RealtimeGuard] 队列已排空(' +
                queueSize +
                ' 帧), 恢复正常解码, 累计丢弃 ' +
                g_realtimeDropCount +
                ' 帧, cid:' +
                g_cid,
            );
          }
        }
      }
    } catch (guardErr) {
      /* 保护逻辑异常不影响主流程 */
    }
    // 上游丢帧后等关键帧：丢弃参考不完整的P帧，避免花屏
    if (g_waitKeyFrame) {
      if (isKeyFrame) {
        g_waitKeyFrame = false;
        console.info(
          '[' +
            getCurrentDate() +
            '][W.Decoder][WaitKeyFrame] 关键帧到达，恢复解码, 丢弃 ' +
            g_waitKeyDropCount +
            ' 帧, cid:' +
            g_cid,
        );
      } else if (performance.now() - g_waitKeyStartMs > WAIT_KEY_FRAME_TIMEOUT_MS) {
        g_waitKeyFrame = false;
        console.warn(
          '[' +
            getCurrentDate() +
            '][W.Decoder][WaitKeyFrame] 等待关键帧超时，强制恢复解码, 丢弃 ' +
            g_waitKeyDropCount +
            ' 帧, cid:' +
            g_cid,
        );
      } else {
        g_waitKeyDropCount++;
        return;
      }
    }
    // EncodedVideoChunk 在同步构造时取得数据副本。非共享堆在回调内只借字节视图，避免再中转一份整帧；
    // 浏览器可能拒收共享缓冲区，pthread 版本需要先复制有效区间。
    const heap = wasmInstance.HEAP8;
    if (start < 0 || size <= 0 || start + size > heap.byteLength) return;
    const bytes = new Uint8Array(heap.buffer, heap.byteOffset + start, size);
    publishCompressedFrame(bytes, frametype);
    if (!webVideoCodecsDecoder?.readyFlag) return;
    if (!g_isKeyFrameExtracted) {
      const unit = firstUnitType(bytes);
      g_isKeyFrameExtracted = g_videoPtType === 102 ? unit === 7 : unit === 64;
    }
    // 收到参数集后仍需由解码器核对首个关键帧。尚未满足条件时不复制压缩画面。
    if (g_isKeyFrameExtracted) {
      const output = bytes.buffer instanceof ArrayBuffer ? bytes : new Uint8Array(bytes);
      if (isKeyFrame && 0 == g_firstKeyFrameFedMs) g_firstKeyFrameFedMs = performance.now();
      webVideoCodecsDecoder.decode(output, timestamp, isKeyFrame, frametype);
    }
  } catch (error) {
    console.error('[' + getCurrentDate() + '][W.Decoder][handleDemuxData] get error.', error);
  }
};
