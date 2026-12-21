/**
 * 旧码流信息事件。宽高可能来自旋转后的画面，档位以总像素比较。没有登记条目时沿用 640×480。
 * 比最低档更小或尚未得到有效尺寸时同样保留原默认字符串 "2"。
 */
const videoFormatByPixels = (width, height) => {
  const levels = [176 * 144, 352 * 288, 640 * 480, 1280 * 720, 1920 * 1080, 2560 * 1440, 4096 * 2160];
  const pixels = width * height;
  let result = '2';
  for (const [index, limit] of levels.entries()) {
    if (!(pixels >= limit)) break;
    result = String(index);
  }
  return result;
};

/** 多窗口仍发带 funcId 的原结果给共享线程。单窗口保持回调名、返回码和失败时只带 cid 的结构。 */
const notifyVideoInfo = (resultVal, tabPageId) => {
  const entry = _mediaWssMap.get(resultVal.cid);
  const info = resultVal.videoInfo;
  const valid = info && typeof info === 'object';
  if (valid) info.fmt = entry ? videoFormatByPixels(entry.width, entry.height) : '2';
  else console.warn('OnQueryVideoInfoResult: videoInfo is null (wasm not ready or info invalid), cid=', resultVal.cid);
  if (cloudICP.config.mode.includes('explore_one')) {
    const value = { cid: resultVal.cid };
    if (valid)
      Object.assign(value, {
        bitRate: info.bitrate,
        lossRate: info.packetLossRate,
        frameRate: info.framerate,
        fmt: info.fmt,
      });
    const target = cloudICP.dispatch.event.EVENT_LIST.MSPNotify.OnQueryVideoInfoResult;
    target.event = { eventName: 'OnQueryVideoInfoResult', rsp: valid ? '0' : '-1', value };
    sendEvent2Page(tabPageId, target);
  } else if (cloudICP.config.mode.includes('explore_more')) {
    const funcId = 'func_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
    const message = { type: 'SendVideoInfoResult', tabPageId, value: { funcId, resultVal } };
    window.myWorker.port.postMessage([json2String(message)]);
  }
};
