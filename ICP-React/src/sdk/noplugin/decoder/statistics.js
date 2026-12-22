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
      console.warn('[' + getCurrentDate() + '][W.Decoder] 视频信息格式异常:', infoStr);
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
    console.error('[' + getCurrentDate() + '][W.Decoder] 获取视频信息错误:', error);
    return null;
  }
};

/** 向本路收包端口投递控制消息。端口尚未移交或已解绑时不补发给下一代。 */
function sendDataToRtpWorker(data) {
  try {
    if (!workerPort) return;

    // 使用Transferable传输
    workerPort.postMessage(data);
  } catch (error) {
    console.error('[' + getCurrentDate() + '][W.Decoder][sendDataToRtpWorker] get error.');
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
