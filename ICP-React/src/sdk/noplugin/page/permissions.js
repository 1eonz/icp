/** 视频参数、麦克风授权与监控暂停。权限变化仍使用旧信令和回调入口，不能替用户同意授权。 */
var ringingList = [];

/** 读取指定 cid 的画面到原回调。保留登录、参数和播放器状态的原错误码。 */
ICPSDK_Dispatch_NoPlugin.prototype.scanVideo = function (param) {
  cloudICP.util.LogInputParam(param);
  var tabPageId = param.tabPageId;
  if (param['value'] != undefined) {
    param = param.value;
  }

  if (undefined == param) {
    cloudICP.util.log(tabPageId, {
      logLevel: 'error',
      logMsg: 'scanVideo: param is invalid',
    });
    return;
  }

  if (undefined == param['callback'] || typeof param['callback'] != 'function') {
    cloudICP.util.log(tabPageId, {
      logLevel: 'error',
      logMsg: 'scanVideo: callback is not a function',
    });
    return;
  }

  var result = {
    rsp: '-3',
    desc: '',
  };

  if (!cloudICP.userInfo['isdn']) {
    result['desc'] = 'scanVideo: The user does not logined';
    param['callback'](result);
    return;
  }

  result['rsp'] = '-2';
  if (!cloudICP.util.checkCid(param['cid'])) {
    result['desc'] = 'scanVideo: The cid is invalid';
    param['callback'](result);
    return;
  }

  if (!param['videoParam']) {
    result['desc'] = 'scanVideo: videoParam is invalid';
    param['callback'](result);
    return;
  }

  if (!param['videoParam']['width']) {
    result['desc'] = 'scanVideo: width is invalid';
    param['callback'](result);
    return;
  }

  if (!param['videoParam']['height']) {
    result['desc'] = 'scanVideo: height is invalid';
    param['callback'](result);
    return;
  }

  const wssObj = _mediaWssMap.get(param['cid']);
  if (!wssObj) {
    result['rsp'] = '-7';
    result['desc'] = 'scanVideo: The call does not exist';
    param['callback'](result);
    return;
  } else {
    if (wssObj['player']) {
      wssObj['player'].scan(Number(param['videoParam']['width']), Number(param['videoParam']['height']));
      result['rsp'] = '0';
      result['desc'] = '';
      param['callback'](result);
    } else {
      result['rsp'] = '-7';
      result['desc'] = 'scanVideo: The video does not exist';
      param['callback'](result);
      return;
    }
  }
};

// 获取上行视频编码格式：浏览器不支持 WebCodecs(MediaStreamTrackProcessor/VideoEncoder)时
// (如 Firefox 桌面版)，H264 硬编码不可用，回退为 YUV(wasm 软编码)，保证对端能看到本端摄像头画面
ICPSDK_Dispatch_NoPlugin.prototype.getUploadEncodeFormat = function () {
  if (typeof MediaStreamTrackProcessor == 'undefined' || typeof VideoEncoder == 'undefined') {
    console.warn('[getUploadEncodeFormat] WebCodecs not supported, fallback upload encode format to YUV.');
    return 'YUV';
  }
  // 页面未设置 encodeType（如演示页初始化未执行/时序异常）时默认 H264；
  // 否则返回 null 会使 VideoCapture 的 H264/YUV 两条编码分支都不进入，导致完全不编码、对端无画面
  return sessionStorage.getItem('encodeType') || 'H264';
};

// 设备列表和相机能力分别异步返回。新一轮刷新开始后，旧能力、旧错误都不能写入新的设备缓存。
let deviceDetailQuery = 0;

/**
 * 登录时的 2 号内部刷新没有业务回调。枚举不可用时撤销旧设备与尺寸，只做无弹窗的权限刷新。
 * 能力读取失败则保留已取得的设备列表，沿用能力为空时的尺寸缺省及原权限监听流程。
 */
ICPSDK_Dispatch_NoPlugin.prototype.getDeciveDetail = async function () {
  const query = ++deviceDetailQuery;
  const provider = window.VideoCapture;
  if (!provider) {
    console.warn('[getDeciveDetail] window.VideoCapture is undefined');
    serverLogger('warn', '[getDeciveDetail] window.VideoCapture is undefined');
    return;
  }
  const device = cloudICP.dispatch.device;
  let audioDevices = [];
  let videoDevices = [];
  let enumerated = false;
  try {
    const list = await provider.getDevices();
    if (query !== deviceDetailQuery) return;
    if (
      !list?.[Symbol.for('icp.noplugin.deviceEnumerationFailed')] &&
      Array.isArray(list?.audioDevices) &&
      Array.isArray(list?.videoDevices)
    ) {
      audioDevices = list.audioDevices;
      videoDevices = list.videoDevices;
      enumerated = true;
    }
  } catch {
    if (query !== deviceDetailQuery) return;
  }
  device.audioDevices = audioDevices;
  device.videoDevices = videoDevices;

  // 保持成功路径先发布设备再查询相机。明确拒绝时不因清理缓存而发起额外的设备授权。
  let constraints;
  if (enumerated) {
    try {
      constraints = await provider.getSupportedConstraints();
    } catch {
      if (query !== deviceDetailQuery) return;
      console.warn('[getDeciveDetail] 相机能力查询失败');
    }
  } else {
    console.warn('[getDeciveDetail] 设备枚举失败');
  }
  if (query !== deviceDetailQuery) return;
  device.frameRate = constraints?.frameRate?.max;
  device.width = constraints?.width?.max;
  device.height = constraints?.height?.max;
  // 仅记录数量和能力上限，不能把设备标签、设备标识或浏览器异常正文发给日志通道。
  serverLogger(
    'info',
    'getDeciveDetail audio=' +
      audioDevices.length +
      ', video=' +
      videoDevices.length +
      ', frameRate=' +
      device.frameRate +
      ', maxWidth=' +
      device.width +
      ', maxHeight=' +
      device.height,
  );
  if (query !== deviceDetailQuery) return;
  // initMicPermission 在浏览器不支持权限查询时可能申请真实音轨，枚举未完成时只做被动刷新。
  if (enumerated) cloudICP.dispatch.noplugin.initMicPermission();
  if (query === deviceDetailQuery) cloudICP.dispatch.noplugin.refreshMicPermissionAfterGum();
};

// 一个页面共用同一份权限状态，反复登录或获取设备不能叠加多个浏览器监听。
let microphoneQuery = 0;
let microphoneStatus;

/**
 * 权限初始化、被动刷新与录音探测分别跨过浏览器异步边界。即使新一轮枚举失败、没有重新初始化
 * 权限监听，也要作废旧查询的成功和失败结果，避免覆盖新状态或因旧拒绝再次弹出录音授权。
 * 已登记的 onchange 仍代表浏览器的实时变化，只有下一次初始化替换监听时才将它撤下。
 */
const capturePermissionQuery = () => {
  const query = microphoneQuery;
  const detail = deviceDetailQuery;
  return () => query === microphoneQuery && detail === deviceDetailQuery;
};

/**
 * refreshMicPermissionAfterGum: getDeciveDetail 内 getDevices 的 gUM 执行后刷新麦克风权限状态。
 * 用户刚在权限弹框中做出选择（或浏览器记忆的拒绝决定刚生效）时，重新查询真实状态并同步 worker。
 * 场景：登录时权限为 prompt → getDevices 弹框 → 用户点"阻止" → 此处刷新为 denied。
 */
ICPSDK_Dispatch_NoPlugin.prototype.refreshMicPermissionAfterGum = function () {
  const isCurrent = capturePermissionQuery();
  try {
    if (!navigator.permissions || !navigator.permissions.query) {
      return;
    }
    navigator.permissions
      .query({ name: 'microphone' })
      .then((status) => {
        if (!isCurrent()) return;
        if (cloudICP.dispatch.device.micPermission !== status.state) {
          console.log(
            '[micPermission] refresh after gUM: ' + cloudICP.dispatch.device.micPermission + ' -> ' + status.state,
          );
          cloudICP.dispatch.device.micPermission = status.state;
          this.syncMicPermissionToWorker(status.state);
        }
      })
      .catch(() => {
        // 不支持时静默忽略，保持现有状态
      });
  } catch (error) {
    // 刷新失败不影响业务流程
  }
};

/**
 * initMicPermission: 初始化/刷新麦克风权限全局状态 cloudICP.dispatch.device.micPermission。
 * - 优先通过 navigator.permissions.query 获取初值（Chrome/Edge/Firefox 125+）；
 * - Permissions API 不可用或 microphone 查询不被支持时（旧版 Firefox/Safari 等），
 *   降级用一次轻量 getUserMedia({audio:true}) 探测真实权限（成功立即 stop 音轨，
 *   与登录时 getDeciveDetail 拿设备 label 的既有 gUM 行为一致，不新增权限弹框）；
 * - 挂 onchange 监听（支持时），用户在浏览器地址栏权限设置中修改后实时刷新，无需刷新页面；
 * - explore_more（多窗口 worker）模式下，通过 setCloudICP 消息将状态同步到 worker 侧 cloudICP，
 *   供 worker 侧业务接口(checkMicPermissionSafe/getMicAudioConstraintsSafe，定义于 ICPSDK_Common.js)使用。
 */
ICPSDK_Dispatch_NoPlugin.prototype.initMicPermission = function () {
  const query = ++microphoneQuery;
  const isCurrent = capturePermissionQuery();
  if (microphoneStatus) microphoneStatus.onchange = null;
  microphoneStatus = null;

  try {
    if (!navigator.permissions || !navigator.permissions.query) {
      // 浏览器不支持 Permissions API：降级 getUserMedia 探测
      this.probeMicPermissionByGum();
      return;
    }
    navigator.permissions
      .query({ name: 'microphone' })
      .then((status) => {
        if (!isCurrent()) return;
        microphoneStatus = status;
        cloudICP.dispatch.device.micPermission = status.state;
        console.log('[micPermission] init state: ' + status.state);
        this.syncMicPermissionToWorker(status.state);
        status.onchange = () => {
          if (microphoneStatus !== status || query !== microphoneQuery) return;
          cloudICP.dispatch.device.micPermission = status.state;
          console.log('[micPermission] state changed to: ' + status.state);
          this.syncMicPermissionToWorker(status.state);
        };
      })
      .catch((error) => {
        if (!isCurrent()) return;
        // 部分浏览器(如旧版 Firefox/Safari)不支持 microphone 权限查询：降级 getUserMedia 探测
        console.warn('[micPermission] query failed, fallback to getUserMedia probe:', error);
        this.probeMicPermissionByGum();
      });
  } catch (error) {
    console.warn('[micPermission] init error, keep unknown:', error);
  }
};

/**
 * probeMicPermissionByGum: Permissions API 不可用时的麦克风权限探测兜底。
 * 用一次轻量 getUserMedia({audio:true}) 判断真实权限（granted/denied），成功后立即停止音轨。
 * - granted：gUM 成功；
 * - denied：NotAllowedError/SecurityError（用户曾拒绝，浏览器记住决定后不再弹框，直接抛错）；
 * - 其他错误（如 NotFoundError 无麦克风设备）：保持 'unknown'，不提示不拦截。
 */
ICPSDK_Dispatch_NoPlugin.prototype.probeMicPermissionByGum = function () {
  const isCurrent = capturePermissionQuery();

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ audio: true, video: false })
      .then((stream) => {
        // 即便探测属于上次登录，临时音轨也由本次调用持有，须先全部归还再判断结果是否有效。
        try {
          stream.getTracks().forEach(function (track) {
            track.stop();
          });
        } catch {
          /* 设备退出时轨道可能已结束，仍需同步本次权限结果。 */
        }
        if (!isCurrent()) return;
        cloudICP.dispatch.device.micPermission = 'granted';
        console.log('[micPermission] probe(gUM) state: granted');
        this.syncMicPermissionToWorker('granted');
      })
      .catch((error) => {
        if (!isCurrent()) return;
        if (error && ('NotAllowedError' === error.name || 'SecurityError' === error.name)) {
          cloudICP.dispatch.device.micPermission = 'denied';
          console.log('[micPermission] probe(gUM) state: denied');
          this.syncMicPermissionToWorker('denied');
          return;
        }
        console.warn('[micPermission] probe(gUM) failed, keep unknown:', error);
      });
  } catch (error) {
    console.warn('[micPermission] probe error, keep unknown:', error);
  }
};

/**
 * syncMicPermissionToWorker: explore_more 模式下把 micPermission 状态同步到 worker 侧 cloudICP。
 */
ICPSDK_Dispatch_NoPlugin.prototype.syncMicPermissionToWorker = function (state) {
  try {
    if (
      cloudICP &&
      cloudICP.config &&
      -1 !== cloudICP.config['mode'].indexOf('explore_more') &&
      cloudICP.dispatch &&
      cloudICP.dispatch.noplugin &&
      cloudICP.dispatch.noplugin.setCloudICP
    ) {
      cloudICP.dispatch.noplugin.setCloudICP('dispatch.device.micPermission', state);
    }
  } catch (error) {
    // 同步失败不影响页面侧状态
  }
};

/**
 * 多窗口页面没有共享线程的 ICPSDK_Util。优先沿用宿主校验，否则按原 checkCid 和 isNumber
 * 接受不带前导零的十进制字符串（单独的 0 有效），最多 32 位且不超过有符号 32 位上限。
 * 校验时不转换传入的键，查找时也不能把数字、字符串或带前导零的编号当成同一路。
 */
const validMonitorCid = (cid) => {
  if (typeof cloudICP.util.checkCid === 'function') return cloudICP.util.checkCid(cid);
  return typeof cid === 'string' && cid.length <= 32 && /^(0|[1-9][0-9]*)$/.test(cid) && Number(cid) <= 2147483647;
};

/** 按 cid 和 opType 控制监控暂停或恢复，参数与登录失败仍走原同步回调。 */
ICPSDK_Dispatch_NoPlugin.prototype.pauseMonitorVideo = function (param) {
  // 部分宿主提供原入参日志工具。独立多窗口页只有 log，不能让可选日志挡住业务回调。
  if (param != null && typeof cloudICP.util.LogInputParam === 'function') cloudICP.util.LogInputParam(param);
  const tabPageId = param?.tabPageId;
  if (param?.value != null) param = param.value;

  if (undefined == param) {
    cloudICP.util.log(tabPageId, {
      logLevel: 'error',
      logMsg: 'pauseMonitorVideo: param is invalid',
    });
    return;
  }

  if (undefined == param['callback'] || typeof param['callback'] != 'function') {
    cloudICP.util.log(tabPageId, {
      logLevel: 'error',
      logMsg: 'pauseMonitorVideo: callback is not a function',
    });
    return;
  }

  var result = {
    rsp: '-3',
    desc: '',
  };

  if (!cloudICP.userInfo['isdn']) {
    result['desc'] = 'pauseMonitorVideo: The user does not logined';
    param['callback'](result);
    return;
  }

  if (-1 == cloudICP.config['mode'].indexOf('explore')) {
    result['desc'] = 'pauseMonitorVideo: This API is not supported in this mode';
    param['callback'](result);
    return;
  }

  result['rsp'] = '-2';
  if (!validMonitorCid(param.cid)) {
    result['desc'] = 'pauseMonitorVideo: The cid is invalid';
    param['callback'](result);
    return;
  }
  if ('play' != param['opType'] && 'pause' != param['opType']) {
    result['desc'] = 'pauseMonitorVideo: opType is invalid';
    param['callback'](result);
    return;
  }

  const player = _mediaWssMap.get(param.cid)?.player;
  // 组呼上行可以只有采集器，旧通话关闭时也可能残留已停的播放器。与缺少监控记录一样
  // 同步返回一次 -7，不能替用户关闭该话路或把操作投给同号新播放器。
  if (!player || player.stopStatus === true || typeof player.pause !== 'function') {
    result.rsp = '-7';
    result.desc = 'pauseMonitorVideo: The monitor does not exist';
    param.callback(result);
    return;
  }

  // pause 是翻转操作。重复暂停和重复播放仍沿用原参数错误及提示，不触碰设备。
  const paused = param.opType === 'pause';
  if (Boolean(player.pauseStatus) === paused) {
    result.desc = paused
      ? 'pauseMonitorVideo: The monitoring video has been paused'
      : 'pauseMonitorVideo: The monitoring video is playing';
  } else {
    player.pause();
    result.rsp = '0';
    result.desc = '';
  }
  param.callback(result);
};
