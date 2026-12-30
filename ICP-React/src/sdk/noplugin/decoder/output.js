/** WASM 只读堆输出和 WebCodecs 帧交付。转移独占副本，不能转移整个堆；页面消费后归还对应序号。 */
const handleSendRtpData = (start, size) => {
  // WASM 编码器仍持有原始堆。只把当前 RTP 包的独立数组转给页面上送。
  const u8s = g_encodeWasmInstance.HEAP8.subarray(start, start + size);
  const rawBuffer = new Uint8Array(u8s);
  self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.SEND_RTP_DATA, start: rawBuffer, size: size }, [rawBuffer.buffer]);
};

// 在途帧限流：上一帧未被主线程确认消费前不再发新帧，避免主线程卡顿时带画面数据的消息在队列里堆积导致 OOM。
// 运行时协商：收到主线程的第一个 YUV_DATA_ACK 后才启用限流。旧版页面脚本不回 ack，此时自动保持限流前的行为，
// 避免“新 worker + 旧页面脚本”混用时画面被压到约 1 帧/秒。
// 超时兜底：主线程 1 秒内未确认（页面脚本被冻结/暂停）时放行下一帧，之后每路每秒最多再发 1 帧。
const YUV_INFLIGHT_TIMEOUT_MS = 1000;
let g_yuvThrottleEnabled = false;
let g_yuvInFlight = false;
let g_yuvInFlightSince = 0;
let g_yuvSeq = 0;
let g_yuvInFlightSeq = 0;
let g_yuvSentCount = 0;
let g_yuvDropCount = 0;
let g_yuvStatTime = 0;

// DEMUX 通路背压（webcodecs 解码帧）：主线程渲染完一帧后回 ack，未确认前不再发新帧，
// 避免主线程渲染慢时已解码 VideoFrame 在消息队列堆积（显存/内存双占用、端到端延迟上升）。
// 与 YUV 一致采用运行时协商：收到首个 DEMUX_DATA_ACK 后才启用，兼容旧版页面脚本。
const DEMUX_INFLIGHT_TIMEOUT_MS = 1000;
let g_demuxThrottleEnabled = false;
let g_demuxInFlight = false;
let g_demuxInFlightSince = 0;
let g_demuxSeq = 0;
let g_demuxInFlightSeq = 0;
let g_demuxSentCount = 0;
let g_demuxDropCount = 0;
let g_demuxStatTime = 0;

/** WASM 回调传入紧凑 I420 的指针、字节数、原显示时标与宽高。只有可交付的帧才复制，转移后等待匹配的 130。 */
const handleYUVData = (start, size, pts, width, height, timestamp) => {
  const now = performance.now();
  // 被限流丢弃的帧也必须更新，否则会被解码积压丢帧逻辑误判为积压
  g_afterDecodeTimestamp = timestamp;
  // 统计起点在流初始化时设置；未经初始化路径时以首帧时间作为起点
  if (g_yuvStatTime <= 0) {
    g_yuvStatTime = now;
  }

  if (g_yuvThrottleEnabled && g_yuvInFlight && now - g_yuvInFlightSince < YUV_INFLIGHT_TIMEOUT_MS) {
    g_yuvDropCount++;
  } else {
    const u8s = wasmInstance.HEAP8.subarray(start, start + size);
    const output = new Uint8Array(u8s);
    g_yuvInFlight = true;
    g_yuvInFlightSince = now;
    g_yuvSentCount++;
    g_yuvInFlightSeq = ++g_yuvSeq;
    try {
      icpDecoderLifecycle.postDecoderOutput(
        {
          type: ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA,
          seq: g_yuvInFlightSeq,
          data: output,
          size: size,
          pts: pts,
          width: width,
          height: height,
        },
        wasmInstance.HEAP8.buffer,
        self,
      );
    } catch (e) {
      g_yuvInFlight = false;
      throw e;
    }
  }
  // 每 10 秒汇总一次限流情况，不逐帧打印；只在有丢帧时输出，经 degradeLog 投递主线程，使其进入页面日志
  if (now - g_yuvStatTime >= 10000) {
    if (g_yuvDropCount > 0) {
      degradeLog(
        '[' + getCurrentDate() + '][W.Decoder][YUV_FLOW] cid:',
        g_cid,
        ' , sent:',
        g_yuvSentCount,
        ' , dropped(in-flight):',
        g_yuvDropCount,
      );
    }
    g_yuvSentCount = 0;
    g_yuvDropCount = 0;
    g_yuvStatTime = now;
  }
};

// 音频 RTP 直接送 wasm：wasm 按负载类型转给 AMR/PCMU/PCMA 解码器，不参与视频组帧
function pushAudioRtpToWasm(output) {
  if (null == wasmInstance) return;
  const lastDataLen = output.byteLength;
  if (lastDataLen > 1500) {
    console.warn(
      '[' + getCurrentDate() + '][W.Decoder] audio rtp packet too large(' + lastDataLen + 'B > 1500B), drop it. cid:',
      g_cid,
    );
    return;
  }
  if (bDebugFlag) {
    console.log(
      '[' + getCurrentDate() + '][W.Decoder] recv audio rtp, time:\t',
      Date.now(),
      '\t, pt:\t',
      output[1] & 0x7f,
      '\t, seq:\t',
      (output[2] << 8) + output[3],
    );
  }
  const instance = wasmInstance;
  try {
    decoderInput.push(instance, g_cid, output);
  } catch (error) {
    // 单包失败仍继续处理下一包。同步栈释放借用权，停止本路或换堆时再归还内存。
    reportDecoderFailure('pushAudioRtpToWasm', error);
  }
}

/**
 * 从当前 WASM 堆拷出一份完整 PCM 后转移。旧字段 pts 保留底层给出的 32 位呼叫号，非采样时标。
 * 订阅回调中的 cid 直接取原请求，不能拿可能丢失前导零的数值代替它。
 */
const handleAudioData = (start, size, pts) => {
  const u8s = wasmInstance.HEAP8.subarray(start, start + size);
  const rawBuffer = new Uint8Array(u8s);
  if (g_getMediaDataJson && ('0' == g_getMediaDataJson.dataType || '2' == g_getMediaDataJson.dataType)) {
    icpDecoderLifecycle.postDecoderOutput(
      {
        type: ACTION_MSG_TYPE.DATA_TYPE.AUDIO_DATA,
        start: rawBuffer,
        size: size,
        pts: pts,
        cid: g_getMediaDataJson.cid,
        format: 'PCM',
      },
      wasmInstance.HEAP8.buffer,
      self,
    );
  } else {
    icpDecoderLifecycle.postDecoderOutput(
      { type: ACTION_MSG_TYPE.DATA_TYPE.AUDIO_DATA, start: rawBuffer, size: size, pts: pts },
      wasmInstance.HEAP8.buffer,
      self,
    );
  }
};

//*** webcodecs硬解码结束，解码后数据处理的回调函数 ****
const handleFrame = (videoFrame) => {
  try {
    // 解码健康统计：出帧即视为当前档位正常，重置错误计数
    g_lastOutputMs = performance.now();
    g_firstFrameOut = true;
    g_webcodecsErrorCount = 0;
    g_afterDecodeTimestamp = videoFrame.timestamp;
    const now = g_lastOutputMs;
    if (g_demuxStatTime <= 0) {
      g_demuxStatTime = now;
    }
    // 在途背压：上一帧未被主线程确认渲染完前丢弃新帧（VideoFrame 由 webcodecs 输出回调的 finally 统一 close）
    if (g_demuxThrottleEnabled && g_demuxInFlight && now - g_demuxInFlightSince < DEMUX_INFLIGHT_TIMEOUT_MS) {
      g_demuxDropCount++;
    } else {
      g_demuxInFlight = true;
      g_demuxInFlightSince = now;
      g_demuxSentCount++;
      g_demuxInFlightSeq = ++g_demuxSeq;
      try {
        self.postMessage(
          {
            type: ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA,
            seq: g_demuxInFlightSeq,
            frameDecData: videoFrame,
            size: 0,
            cid: g_cid,
          },
          [videoFrame],
        );
      } catch (e) {
        g_demuxInFlight = false;
        throw e;
      }
    }
    // 每 10 秒汇总一次背压丢帧情况，只在有丢帧时经 degradeLog 投递主线程，避免逐帧打印
    if (now - g_demuxStatTime >= 10000) {
      if (g_demuxDropCount > 0) {
        degradeLog(
          '[' + getCurrentDate() + '][W.Decoder][DEMUX_FLOW] cid:',
          g_cid,
          ' , sent:',
          g_demuxSentCount,
          ' , dropped(in-flight):',
          g_demuxDropCount,
        );
      }
      g_demuxSentCount = 0;
      g_demuxDropCount = 0;
      g_demuxStatTime = now;
    }
  } catch (error) {
    // 这里只做限频诊断。原生帧仍由 WebCodecs 的输出回调在 finally 中关闭。
    reportDecoderFailure('handleFrame', error, ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA);
  }
};
