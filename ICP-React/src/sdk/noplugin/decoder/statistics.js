/** 统计解码进度和 RTP 积压，按既有阈值执行采样。保留原事件数据形状。 */
//*** 获取视频统计信息 ****
const GetVideoInfo = (cid) => {
  if (!wasmInstance) {
    console.error('[' + getCurrentDate() + '][W.Decoder] wasmInstance not initialized');
    return null;
  }

  try {
    //数据返回格式 方便上层解析 CID|码率(单位kbps)|帧率|丢包率
    const cidInt = parseInt(cid, 10);
    // _GetVideoStatistics 返回的是指向字符串的指针(内存地址)
    // 需要使用 UTF8ToString 将其转换为 JavaScript 字符串
    let infoStrPtr = wasmInstance._GetVideoStatistics(cidInt);
    let infoStr = wasmInstance.UTF8ToString(infoStrPtr);

    // 按竖线分割字符串: CID|码率(单位kbps)|帧率|丢包率
    const parts = infoStr.split('|');

    // 如果分割失败或格式不正确，返回原始字符串
    if (parts.length !== 4) {
      // 仍按旧约定返回原字符串，但统计内容可能带业务字段，日志只保留固定的格式异常分类。
      reportDecoderFailure('videoInfoFormat', { name: 'DataError' });
      return infoStr;
    }

    // 解析并返回结构化数据
    const structuredInfo = {
      cid: parseInt(parts[0], 10),
      bitrate: parseInt(parts[1], 10), // 单位: kbps
      framerate: parseInt(parts[2], 10),
      packetLossRate: parts[3], // 保留百分号字符串，如 "0.50%"
    };

    let videoInfo = structuredInfo;
    console.log('[' + getCurrentDate() + '][W.Decoder] 获取视频信息:', videoInfo);
    return videoInfo;
  } catch (error) {
    reportDecoderFailure('GetVideoInfo', error);
    return null;
  }
};

// 只允许本地异常类别。原始消息、堆栈和自定义 name 都可能夹带地址、账号或媒体内容。
const decoderErrorNames = new Set([
  'TypeError',
  'RangeError',
  'ReferenceError',
  'DataError',
  'DataCloneError',
  'InvalidStateError',
  'NotSupportedError',
  'RuntimeError',
]);

/** 命令和输出共用异常分类。宿主抛出的对象可能连 name 读取都会失败，只取一次且不转成字符串。 */
function decoderErrorCategory(error) {
  try {
    const name = error?.name;
    return decoderErrorNames.has(name) ? name : 'Error';
  } catch {
    return 'Error';
  }
}

// 只允许调用点给出的固定阶段名或内部消息号作为键，不按设备和通话号增长。
const decoderErrorLogIntervalMs = 5000;
const lastDecoderErrorMs = new Map();

/**
 * 按内部操作号或阶段分别限频。投递失败沿用 11、115、133，解码失败不虚构消息号。
 * 仅用线程单调时钟和已知错误类别，不输出堆内容、错误原文或堆栈，不通过 129 上报。
 */
function reportDecoderFailure(step, error, type) {
  const key = type ?? step;
  const nowMs = performance.now();
  const previousMs = lastDecoderErrorMs.get(key);
  if (previousMs !== undefined && nowMs - previousMs < decoderErrorLogIntervalMs) return;
  lastDecoderErrorMs.set(key, nowMs);
  try {
    const operation = type === undefined ? '' : ' type=' + type;
    const text = '[W.Decoder][' + step + ']' + operation + ' ' + decoderErrorCategory(error);
    if (step === 'pushAudioRtpToWasm' || step === 'videoInfoFormat') console.warn(text);
    else console.error(text);
  } catch {
    // 宿主可能禁用控制台，输出诊断失败不能再次触发解码自愈或中断退出。
  }
}

/** 向本路收包端口投递控制消息。端口尚未移交或已解绑时不补发给下一代。 */
function sendDataToRtpWorker(data) {
  try {
    if (!workerPort) return;

    // 使用Transferable传输
    workerPort.postMessage(data);
  } catch (error) {
    // 这里仅发送初始化就绪 11 或恢复耗尽 133。失败保持原来的不重发语义。
    reportDecoderFailure('sendDataToRtpWorker', error, data.type);
  }
}

/** 回调时间戳与送入时间均按 90 kHz 的 RTP 数值比较。首张未解出不能用开播前的任意时钟原点推断积压。 */
function calcDecodeBacklogTs() {
  return icpDecoderLifecycle.videoBacklogTicks(g_beforeDecodeTimestamp, g_afterDecodeTimestamp);
}

/**
 * H.264 和 H.265 共用 3 秒进入、0.8 秒恢复的迟滞区间。只比较已经送入的上一帧与最近输出，
 * 不能拿刚从网络收到的新时标先做减法，否则暂停或切换发送端基准的第一帧会造成虚假积压。
 * 26 张的抽帧限制只在确有积压时生效，没有压力不限定关键帧之间的画面数。
 */
function adaptiveFrameSampleCalculate(timestamp, role) {
  const ticks = calcDecodeBacklogTs();
  if (g_iDecodeType === 1) g_beforeDecodeTimestamp = timestamp;
  if (ticks > G_DECODE_BACKLOG_TS || g_rtpCacheBuffer.length >= G_RTP_BACKLOG_DROP_WATERMARK) g_backlogDropping = true;
  else if (ticks < G_DECODE_BACKLOG_RESUME_TS) g_backlogDropping = false;
  if (role !== RTP_PREDICTED) {
    g_keyFrameFllowCount = 0;
    return false;
  }
  g_keyFrameFllowCount = Math.min(G_BACKLOG_PREDICTED_LIMIT, g_keyFrameFllowCount + 1);
  return g_backlogDropping && g_keyFrameFllowCount >= G_BACKLOG_PREDICTED_LIMIT;
}
