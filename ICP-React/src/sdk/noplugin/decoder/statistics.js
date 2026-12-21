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

/** 3 秒进入、0.8 秒恢复。中间区间保留上次判定，避免解码器在临界积压时反复抽帧。 */
function adaptiveFrameSampleCalculate(timestamp) {
  if (g_iDecodeType === 1) g_beforeDecodeTimestamp = timestamp;
  const ticks = calcDecodeBacklogTs();
  if (ticks > G_DECODE_BACKLOG_TS) g_PFrameMaxShowCount = 26;
  else if (ticks < G_DECODE_BACKLOG_RESUME_TS) g_PFrameMaxShowCount = 500;
}
