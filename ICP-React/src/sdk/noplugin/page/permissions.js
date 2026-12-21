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

/** 查询音视频设备与约束，再同步麦克风授权状态。播放器尚未加载时仅记录警告。 */
ICPSDK_Dispatch_NoPlugin.prototype.getDeciveDetail = async function () {
  if (!window.VideoCapture) {
    console.warn('[getDeciveDetail] window.VideoCapture is undefined, time:\t', Date.now());
    let logContent = '[getDeciveDetail] window.VideoCapture is undefined, time:\t' + Date.now();
    serverLogger('warn', logContent);
    return;
  }
  const deviceList = await window.VideoCapture.getDevices();
  const { audioDevices, videoDevices } = deviceList;
  cloudICP.dispatch.device.audioDevices = audioDevices;
  cloudICP.dispatch.device.videoDevices = videoDevices;
  // 用于videoCapture中videoConstraints的参数
  const supportedConstraints = await window.VideoCapture.getSupportedConstraints();
  cloudICP.dispatch.device.frameRate = supportedConstraints?.frameRate?.max;
  cloudICP.dispatch.device.width = supportedConstraints?.width?.max;
  cloudICP.dispatch.device.height = supportedConstraints?.height?.max;
  // 日志只统计设备数量与能力上限。浏览器返回的设备标签、设备 ID 不应写入日志。
  serverLogger(
    'info',
    'getDeciveDetail audio=' +
      audioDevices?.length +
      ', video=' +
      videoDevices?.length +
      ', frameRate=' +
      supportedConstraints?.frameRate?.max +
      ', maxWidth=' +
      supportedConstraints?.width?.max +
      ', maxHeight=' +
      supportedConstraints?.height?.max,
  );

  // 查询并初始化麦克风权限全局状态（granted/denied/prompt/unknown），并监听浏览器权限变更
  cloudICP.dispatch.noplugin.initMicPermission();
  // 关键：getDevices 内部的 gUM 可能刚弹过权限框（用户首次选择允许/阻止）或刚被浏览器记住的拒绝决定直接拒绝，
  // 此时权限状态相对 initMicPermission 的查询时点已发生变化，必须重新刷新一次，
  // 否则用户在登录弹框中点"阻止"后 micPermission 仍停留在 prompt，业务侧无法感知 denied。
  cloudICP.dispatch.noplugin.refreshMicPermissionAfterGum();
};

/**
 * refreshMicPermissionAfterGum: getDeciveDetail 内 getDevices 的 gUM 执行后刷新麦克风权限状态。
 * 用户刚在权限弹框中做出选择（或浏览器记忆的拒绝决定刚生效）时，重新查询真实状态并同步 worker。
 * 场景：登录时权限为 prompt → getDevices 弹框 → 用户点"阻止" → 此处刷新为 denied。
 */
ICPSDK_Dispatch_NoPlugin.prototype.refreshMicPermissionAfterGum = function () {
  const query = microphoneQuery;
  try {
    if (!navigator.permissions || !navigator.permissions.query) {
      return;
    }
    navigator.permissions
      .query({ name: 'microphone' })
      .then((status) => {
        if (query !== microphoneQuery) return;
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

// 一个页面共用同一份权限状态，反复登录或获取设备不能叠加多个浏览器监听。
let microphoneQuery = 0;
let microphoneStatus;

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
        if (query !== microphoneQuery) return;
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
        if (query !== microphoneQuery) return;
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
  const query = microphoneQuery;

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ audio: true, video: false })
      .then((stream) => {
        try {
          stream.getTracks().forEach(function (track) {
            track.stop();
          });
        } catch {
          /* 设备退出时轨道可能已结束，仍需同步本次权限结果。 */
        }
        if (query !== microphoneQuery) return;
        cloudICP.dispatch.device.micPermission = 'granted';
        console.log('[micPermission] probe(gUM) state: granted');
        this.syncMicPermissionToWorker('granted');
      })
      .catch((error) => {
        if (query !== microphoneQuery) return;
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

/** 按 cid 和 opType 控制监控暂停或恢复，参数与登录失败仍走原同步回调。 */
ICPSDK_Dispatch_NoPlugin.prototype.pauseMonitorVideo = function (param) {
  cloudICP.util.LogInputParam(param);
  var tabPageId = param.tabPageId;
  if (param['value'] != undefined) {
    param = param.value;
  }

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
  if (!cloudICP.util.checkCid(param['cid'])) {
    result['desc'] = 'pauseMonitorVideo: The cid is invalid';
    param['callback'](result);
    return;
  }
  if ('play' != param['opType'] && 'pause' != param['opType']) {
    result['desc'] = 'pauseMonitorVideo: opType is invalid';
    param['callback'](result);
    return;
  }

  const videoPlayer = _mediaWssMap.get(param['cid']);
  if (!videoPlayer) {
    result['rsp'] = '-7';
    result['desc'] = 'pauseMonitorVideo: The monitor does not exist';
    param['callback'](result);
    return;
  }
  if (videoPlayer && videoPlayer['player']) {
    if (param['opType'] === 'pause') {
      if (videoPlayer['player'].pauseStatus) {
        result['desc'] = 'pauseMonitorVideo: The monitoring video has been paused';
        param['callback'](result);
        return;
      } else {
        videoPlayer['player'].pause();
        result['rsp'] = '0';
        result['desc'] = '';
        param['callback'](result);
      }
    }
    if (param['opType'] === 'play') {
      if (videoPlayer['player'].pauseStatus) {
        videoPlayer['player'].pause();
        result['rsp'] = '0';
        result['desc'] = '';
        param['callback'](result);
      } else {
        result['desc'] = 'pauseMonitorVideo: The monitoring video is playing';
        param['callback'](result);
        return;
      }
    }
  }
};
