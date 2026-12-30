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
    // 3003/3006 传入的是编码名 'h264' / 'h265'，旧宿主也会直接传数字或字符串负载编号。
    // 只识别这两种已知写法，保持旧枚举和压缩字节不变，不能把会议中某个摄像头的编码当作下行格式。
    const videoFormat = mspPlayConfig.videoFormat;
    const format = videoFormat === 'h264' || videoFormat == 102 ? 'H264' : 'H265';
    self.postMessage(
      { type: ACTION_MSG_TYPE.DATA_TYPE.CALLBACK_VIDEO_STREAM_DATA, data, cid: g_getMediaDataJson.cid, format },
      [data.buffer],
    );
  }
}

// 本地预览的参数集与压缩透传分开持有。普通预测帧在首个 NAL 即结束判断，不增加整帧复制。
const previewAccess = new icpDecoderLifecycle.PreviewAccess();

// 5 秒只决定本地诊断频率，与上游 127 的超时放行相互独立。断流期间没有输入，不另建轮询。
const referenceWaitLogMs = 5000;
let referenceWaitStartMs = 0;
let nextReferenceLogMs = 0;

/**
 * 在 WebCodecs 过载后跳过预测帧时调用。第一次丢帧重新起算，换档、重建和关键帧恢复共用
 * g_missingReference 的原有复位条件。只报告本次实际等待毫秒和队列帧数，避免输出帧内容或业务标识。
 */
function noteMissingReference(nowMs, queueSize) {
  if (!g_missingReference) {
    referenceWaitStartMs = nowMs;
    nextReferenceLogMs = nowMs + referenceWaitLogMs;
    return;
  }
  if (nowMs < nextReferenceLogMs) return;
  nextReferenceLogMs = nowMs + referenceWaitLogMs;
  try {
    console.warn('[W.Decoder][MissingReference] waiting for key frame', {
      waitedMs: Math.round(nowMs - referenceWaitStartMs),
      queueFrames: queueSize,
    });
  } catch {
    // 日志失败不能进入外层保护分支，否则缺少参考的预测帧会被放行给解码器和透传订阅者。
  }
}

/** 仅在队列首次越过高水位时记录帧数。日志异常不能跳过本张预测帧的丢弃和参考链标记。 */
function logRealtimeOverload(queueSize) {
  try {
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
  } catch {
    // 保留原高水位状态，回到当前帧继续判断，不能落入外层保护逻辑的异常放行路径。
  }
}

/** 仅在 127 等待结束时记录已跳过的帧数。实际关键帧到达与原超时放行沿用各自的日志级别。 */
function logKeyFrameResume(isKeyFrame) {
  try {
    const prefix = '[' + getCurrentDate() + '][W.Decoder][WaitKeyFrame] ';
    const summary = g_waitKeyDropCount + ' 帧, cid:' + g_cid;
    if (isKeyFrame) console.info(prefix + '关键帧到达，恢复解码, 丢弃 ' + summary);
    else console.warn(prefix + '等待关键帧超时，强制恢复解码, 丢弃 ' + summary);
  } catch {
    // 等待已解除，宿主拒绝打印时也要保留本张恢复帧的透传与解码顺序。
  }
}

/** WASM 解复用送出的压缩视频帧。保留原始时间戳和关键帧依赖，失败走解码恢复路径。 */
const handleDemuxData = (start, size, frametype, timestamp) => {
  try {
    const heap = wasmInstance.HEAP8;
    if (start < 0 || size <= 0 || start + size > heap.byteLength) return;
    const bytes = new Uint8Array(heap.buffer, heap.byteOffset + start, size);
    const isKeyFrame = previewAccess.inspect(bytes, g_videoPtType == 102);
    if (isKeyFrame === undefined) {
      // 旧模块把单独收到的参数也标为 5 或 19。保留原订阅和调试消息，但它不算首张画面，也不能解除等待。
      // 不额外开放等待期内原本被跳过的非关键附属数据。旧帧型仅用于原调试和订阅，不能决定预览恢复。
      const reportedKey = frametype == PROMISE_KEY_FRAME_TYPE_H264 || frametype == PROMISE_KEY_FRAME_TYPE_H265;
      if (reportedKey || (!g_realtimeDropping && !g_missingReference && !g_waitKeyFrame))
        publishCompressedFrame(bytes, frametype);
      return;
    }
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
          logRealtimeOverload(queueSize);
        }
        // 回到低水位即结束限流。若整段高水位只收到关键帧，没有真正跳过参考帧，后续 P 帧可直接送入。
        if (queueSize <= REALTIME_RESUME_QUEUE_FRAMES) g_realtimeDropping = false;
        if (isKeyFrame) {
          // 等待期间没有投帧，不能把停顿时间算在刚送入的关键帧上。
          if (g_missingReference || g_waitKeyFrame) {
            g_lastOutputMs = demuxNowMs;
            g_firstKeyFrameFedMs = 0;
          }
          g_missingReference = false;
        } else if (g_realtimeDropping || g_missingReference) {
          // 丢过一张预测帧就无法证明后续帧仍可独立解码。队列回落只解除负载限制，不能修复参考链。
          noteMissingReference(demuxNowMs, queueSize);
          g_missingReference = true;
          g_realtimeDropCount++;
          previewAccess.skipPicture(bytes);
          return;
        }
      }
    } catch (guardErr) {
      /* 保护逻辑异常不影响主流程 */
    }
    // 上游丢帧后等关键帧：丢弃参考不完整的P帧，避免花屏
    if (g_waitKeyFrame) {
      if (isKeyFrame || performance.now() - g_waitKeyStartMs > WAIT_KEY_FRAME_TIMEOUT_MS) {
        g_waitKeyFrame = false;
        logKeyFrameResume(isKeyFrame);
      } else {
        g_waitKeyDropCount++;
        previewAccess.skipPicture(bytes);
        return;
      }
    }
    // EncodedVideoChunk 在同步构造时取得数据副本。非共享堆在回调内只借字节视图，避免再中转一份整帧；
    // 浏览器可能拒收共享缓冲区，pthread 版本需要先复制有效区间。
    publishCompressedFrame(bytes, frametype);
    if (!previewAccess.hasRoot) return;
    // 建立参考链前不能消费附带参数的预测帧。只保留参数，等待浏览器能接受的下一张独立画面。
    if (!webVideoCodecsDecoder?.readyFlag || (!isKeyFrame && webVideoCodecsDecoder.keyFrameReceived === false)) {
      previewAccess.skipPicture(bytes);
      return;
    }
    const input = previewAccess.forDecode(bytes);
    const output = input.buffer instanceof ArrayBuffer ? input : new Uint8Array(input);
    if (isKeyFrame && 0 == g_firstKeyFrameFedMs) g_firstKeyFrameFedMs = performance.now();
    webVideoCodecsDecoder.decode(output, timestamp, isKeyFrame, frametype);
  } catch (error) {
    // 单帧失败沿用原返回路径。不能把原生解码器抛出的帧信息或异常正文写入控制台。
    reportDecoderFailure('handleDemuxData', error);
  }
};
