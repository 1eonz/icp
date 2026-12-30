/** 停止指定采集、相机能力查询和旧回调路由。回调表仍由公共 SDK 持有。 */
ICPSDK_Dispatch_NoPlugin.prototype.stopAllRingtones_wrequst = function () {
  if (Array.isArray(ringingList)) {
    // 关闭会同步从列表移除，遍历快照以免跳过相邻铃声。
    ringingList.slice().forEach((item) => {
      if (item?.cid != null) {
        cloudICP.dispatch.noplugin.closeRingtone(item.cid);
        console.log('[stopAllRingtones] 已停止振铃:', item.cid);
      } else {
        console.warn('[stopAllRingtones] 无效的 item 或缺少 cid:', item);
      }
    });
    console.log('[stopAllRingtones] 振铃处理完成，总数:', ringingList.length);
  } else {
    console.warn('[stopAllRingtones] ringingList 不是有效数组');
  }
};

/** 组呼 1012 与半双工停麦使用原类型 cid，已收到建链但尚未登记时也要撤销本路的开麦。 */
ICPSDK_Dispatch_NoPlugin.prototype.stopCaptureByCid_wrequst = function (value) {
  // 36 通常携带标量 value，直接调用也可能传 cid 或 { cid }。不做字符串转数字，避免停错同号话路。
  const payload = value?.value ?? value;
  const cid = payload?.cid ?? payload;
  const validCid = typeof cid === 'string' ? cid.trim() !== '' : Number.isFinite(cid);
  if (!validCid || !_mediaWssMap || typeof _mediaWssMap.has !== 'function' || typeof _mediaWssMap.get !== 'function') {
    console.warn('[stopCaptureByCid] 参数错误或 _mediaWssMap 不存在');
    return;
  }
  if (_mediaWssMap.has(cid)) {
    const mediaObj = _mediaWssMap.get(cid);
    // 36 来自组呼放权和半双工停麦，不能停掉已复用同号的视频点呼或会议的音视频采集。
    if (mediaObj?.type === 'audioAndVideo') return;
    // 临时抢权和原麦可能同时存在。先封住旧上行再分别停止，保留本路实例供 2045 复用。
    if (mediaObj) withdrawVoiceInput(mediaObj);
    if (typeof mediaObj?.capture?.stop === 'function') {
      console.log('[stopCaptureByCid] 停止并清除采集设备：', cid);
    } else {
      console.warn('[stopCaptureByCid] 找不到 capture 对象：', cid);
    }
  } else if (!changeOpeningVoice(cid)) {
    console.warn('[stopCaptureByCid] cid 不存在于 _mediaWssMap：', cid);
  }
};

/** 按设备支持的最小及最大分辨率筛选旧档位，沿用 camera_ability 和原函数表回调。 */
ICPSDK_Dispatch_NoPlugin.prototype.queryCameraAbility_wrequst = async function (param) {
  const result = {
    rsp: 0,
    desc: '',
    camera_ability: '',
  };
  const rMaps = {
    1: { width: 176, height: 144, ability: 1 },
    0: { width: 352, height: 288, ability: 2 },
    2: { width: 640, height: 480, ability: 4 },
    3: { width: 1280, height: 720, ability: 8 },
    4: { width: 1920, height: 1080, ability: 16 },
    5: { width: 2560, height: 1440, ability: 32 },
    6: { width: 4096, height: 2160, ability: 64 },
  };
  let supportedConstraints;
  try {
    supportedConstraints = await window.VideoCapture.getSupportedConstraints();
  } catch (error) {
    // 老设备查询不到能力时 camera_ability 是空串，不能将权限失败误写为支持档位 0。
    console.warn('[queryCameraAbility] 读取能力失败', error?.name);
  }
  if (supportedConstraints && supportedConstraints.width && supportedConstraints.height) {
    const maxWidth = supportedConstraints.width.max;
    const minWidth = supportedConstraints.width.min;
    const maxHeight = supportedConstraints.height.max;
    const minHeight = supportedConstraints.height.min;
    let cameraInfo = 0;
    for (const value of Object.values(rMaps)) {
      if (
        value.width >= minWidth &&
        value.width <= maxWidth &&
        value.height >= minHeight &&
        value.height <= maxHeight
      ) {
        cameraInfo += value.ability;
      }
    }
    cloudICP.config['cameraInfo'] = cameraInfo;
    result.camera_ability = cameraInfo;
    cloudICP.dispatch.noplugin.funcMap_callback(param.funcId, result);
  } else {
    cloudICP.dispatch.noplugin.funcMap_callback(param.funcId, result);
  }
};

/** 同步转交原参数，不删除持续事件的登记。仅缺少回调时记录调用来源。 */
ICPSDK_Dispatch_NoPlugin.prototype.funcMap_callback = function (funcId, param, depth = 0) {
  // 只有诊断缺失的回调才需要收集堆栈。Firefox 的调用栈没有 Chrome 的 "at" 前缀，
  // 解析失败不能阻止上级的正常响应，尤其是音量、静音和摄像头能力回调。
  if (typeof funcMap[funcId] != 'undefined') {
    // 根据funcId调用缓存中的回调函数
    funcMap[funcId](param);
  } else {
    const line = new Error().stack?.split('\n')[2 + depth] || '';
    const funName = line.match(/at (\S+)/)?.[1] || line.split('@')[0] || 'funcMap_callback';
    cloudICP.dispatch.util.log(undefined, {
      logLevel: 'error',
      logMsg: '[' + funName + '] callback funcId=' + funcId + ', not find function.',
    });
  }
};
