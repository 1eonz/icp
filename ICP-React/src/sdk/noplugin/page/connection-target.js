/**
 * 从旧信令确定媒体地址和监控重建参数。只读取登录上下文，不解析或改写服务器给出的端口、SSRC 类型。
 * 页端只负责把这些信息交给收包线程，实际 WebSocket 仍由该线程创建。
 */

/** BDC 只有在目标是另一台已知服务器时才使用定制域名，默认域名已含端口分隔符。 */
const mediaSocketTarget = (param, type) => {
  const user = cloudICP.userInfo;
  if (!user.param || !user.ws) {
    console.log(
      '[WARN] buildWebsocketCon: userInfo.param/ws empty, fallback to default domain (window without login context?)',
    );
  }
  const loggedInHost = user.ws ? user.ws.split(',')[0] : null;
  const video = type == 'audioAndVideo';
  const audio = type == 'audio';
  // 两种链路的字段不同。视频含音频 SSRC，但不带独立的 audioArr。空位保持 null，不能被序列化省略。
  const videoArr = video ? param.server_video.split(',') : null;
  const audioArr = audio ? param.server.split(',') : null;
  const address = videoArr || audioArr;
  let domain = 'eapp610.huawei.com:';
  if (address && user.param === 'bdc' && address[0] != '0.0.0.0' && address[0] != loggedInHost) {
    domain = ipToDomainCustom(address[0]);
  }
  return {
    wssUrl: address ? 'wss://' + domain + address[1] : null,
    videoArr,
    videoSsrc: video ? param.video_ssrc : null,
    audioArr,
    audioSsrc: address ? param.audio_ssrc : null,
  };
};

/** 仅视频监控可以重建。保留假值与显式 null，未指定的选项仍由原监控接口补缺省值。 */
const rememberMonitorRequest = (link, param) => {
  const info = param.windowInfos;
  if (!param.call || param.call.callType != SDK_CALL_TYPE_MONITOR || !info?.playerContainerID) return;
  const monitorParam = {};
  for (const key of ['fmt', 'mute', 'confirm', 'camera']) {
    if (info[key] !== undefined) monitorParam[key] = info[key];
  }
  link.monitorRequest = { to: param.callee, playerContainerID: info.playerContainerID, monitorParam };
};

/** 连接携带原对象与创建函数供重连复用。历史 busnessType、hanndleData 拼写、日志时序和字段形状保持不变。 */
const prepareMediaLink = (link, param, type, hanndleData, target) => {
  const time = cloudICP.util.getCurrentDate();
  // 原建链使用未赋值的局部 tabPageId。必须显式传 undefined，不能回退到同名全局并发给另一标签页。
  if (
    cloudICP.config.mode.indexOf('explore_more') === -1 &&
    !sendMsg2Page(0, MessageType.LOG, '[INFO][' + time + '] connectToMediaSDKServer: WebSocket connect begin.')
  ) {
    cloudICP.util.log(undefined, { logLevel: 'info', logMsg: 'connectToMediaSDKServer: WebSocket connect begin.' });
  }
  cloudICP.util.log(undefined, {
    logLevel: 'info',
    logMsg: 'cid=' + param.cid + ' start new websocket for recv rtp data.',
  });
  link.cid = param.cid;
  link.wssUrl = target.wssUrl;
  link.busnessType = type;
  link.startParam = param;
  link.hanndleData = hanndleData;
  link.mediaRebuildProbe = null;
  rememberMonitorRequest(link, param);
  link.renderingFlag = false;
  link.bitmap = null;
  link.cutdownCount = 0;
  link.renderCountTotal = 0;
  link.renderTimeTotal = 0;
  if (typeof MozWebSocket === 'undefined') link.binaryType = 'arraybuffer';
  cloudICP.util.log(undefined, { logLevel: 'info', logMsg: 'created rtp.handle.worker.js' });
};
