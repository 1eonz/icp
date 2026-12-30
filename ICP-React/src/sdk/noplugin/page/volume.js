/** 音频设备枚举、音量与静音。按原设备和通话类型更新播放实例，再通过旧回调表返回结果。 */
/**
 * 将同一次枚举结果转换为旧接口的输入和输出列表。历史接口交换设备标识和显示名，
 * 只有多窗口 39 号查询过滤中文默认设备别名，131077 保留全部。无效结果交给各自的失败出口。
 */
const splitAudioDevices = (list, filterAliases) => {
  // 内置播放器保留直接调用的两数组结构，只有原始结果包含本次枚举状态。旧提供者仍按数组判断。
  if (list?.[Symbol.for('icp.noplugin.deviceEnumerationFailed')]) throw new Error('设备枚举失败');
  const devices = list?.audioDevices;
  if (!Array.isArray(devices)) throw new TypeError('缺少音频设备列表');
  const input = [];
  const output = [];
  for (const device of devices) {
    if (device.kind !== 'audioinput' && device.kind !== 'audiooutput') continue;
    const swapped = { ...device, label: device.deviceId, deviceId: device.label };
    if (
      filterAliases &&
      [swapped.label, swapped.deviceId].some((name) => name?.startsWith('默认 -') || name?.startsWith('通讯 -'))
    )
      continue;
    if (device.kind === 'audioinput') input.push(swapped);
    else output.push(swapped);
  }
  return { input, output };
};

/** 兼容旧的 131077 入口。通知在捕获范围外执行，上级抛错不能触发第二次空列表通知。 */
ICPSDK_Dispatch_NoPlugin.prototype.getAudioDeviceList_wrequst = async function () {
  let result;
  try {
    const deviceList = await VideoCapture.getDevices();
    result = { rsp: 131077, ...splitAudioDevices(deviceList, false) };
  } catch (error) {
    // 保留旧通知的错误字段和空数组，不把设备错误原文写进日志。
    console.warn('[getAudioDeviceList_wrequst] 音频设备枚举失败');
    result = { rsp: 131077, input: [], output: [], error: error?.message };
  }
  // 多窗口独立页只登记 39 号查询，部分旧宿主才有 131077 消费方法。没有旧通知处理器时
  // 不能把无请求编号的结果塞给别的订阅，也不能让未等待 Promise 的调用方收到未处理拒绝。
  const events = cloudICP.dispatch.event;
  if (typeof events?.delMSPNotify !== 'function') {
    console.warn('[getAudioDeviceList_wrequst] 未登记旧设备通知');
    return;
  }
  events.delMSPNotify(result);
};

/**
 * 901 的受理回执由共享线程单独发送。页面只交付这次 39 号请求的结果事件，
 * 枚举明确失败返回字符串 -1 和两份空数组。真实的零设备结果仍成功，不重复申请权限。
 */
ICPSDK_Dispatch_NoPlugin.prototype.getSoundDevice_wrequst = async function (param) {
  let rsp = '0';
  let value;
  try {
    const devices = await VideoCapture.getDevices();
    const { input, output } = splitAudioDevices(devices, true);
    value = { speaker: output, mic: input };
  } catch {
    rsp = '-1';
    value = { speaker: [], mic: [] };
    console.warn('[getSoundDevice_wrequst] 音频设备枚举失败');
  }

  // 沿用本次请求传入的 funcId 和业务附加字段。上级可以在回调内再次查询，不能删除持续订阅。
  const funcId = param.funcId;
  param.rsp = rsp;
  param.value = value;
  delete param.reqId;
  delete param.funcId;
  if (typeof funcMap[funcId] === 'function') {
    funcMap[funcId](param);
  } else {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'getSoundDevice_wrequst not find function.' });
  }
};

/** 按通话或设备选择音量来源，保留上级响应原字段。 */
ICPSDK_Dispatch_NoPlugin.prototype.getVolume_wrequst = function (param) {
  const AudioVolume = [];
  const result = {
    rsp: 0,
    desc: '',
  };

  /** 旧播放器可能在连接表移除前先停止。已停或没有有效音量的项不能参与百分比换算。 */
  const appendVolume = (player, cid) => {
    if (!player || player.stopStatus === true || typeof player.getVolume !== 'function') return false;
    let value;
    try {
      value = player.getVolume();
    } catch {
      // 旧宿主已清空语言或设备时可能同步抛错，仅略过本路，不能打断其它通话和业务回执。
      return false;
    }
    // 保留旧宿主返回数值字符串的换算，拒绝 Error、空值和无法表示的读数。
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return false;
    const volume = Number(value) * 100;
    if (!Number.isFinite(volume)) return false;
    AudioVolume.push({ resID: cid, Volume: volume, number: '' });
    return true;
  };

  if (param['cid'] == '-1') {
    // 全量查询保留首个默认项及后续有效话路顺序，单个已释放播放器不应中断其余话路。
    AudioVolume.push({ default: 0, number: '', resID: -1 });
    _mediaWssMap.forEach((item) => appendVolume(item.player, item.cid));
  } else if (!appendVolume(_mediaWssMap.get(param['cid'])?.player, param['cid'])) {
    // 沿用单路找不到播放器时的操作失败回执，不新增历史事件。
    result.rsp = -1;
    result.desc = 'getVolume: The current cid is not exist';
    cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
    return;
  }

  cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
  param.rsp = '0';
  param.value = {};
  param.value.VolumeDesc = AudioVolume;
  param.value.cid = param.cid;
  var funcId = param.funcId;
  delete param.cid;
  delete param.callbackFuncId;
  delete param.reqId;
  delete param.funcId;
  if (typeof funcMap[funcId] != 'undefined') {
    // 根据funcId调用缓存中的回调函数
    funcMap[funcId](param);
  } else {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'getVolume_wrequst not find function.' });
  }
};

/** 为当前通话设置播放音量，保留单路和全局参数的原处理顺序。 */
ICPSDK_Dispatch_NoPlugin.prototype.setVolume_wrequst = function (param) {
  let rsp = 0;

  /** 正常播放器返回 undefined。跨窗口宿主返回的 Error 也按无可用输出处理，不能依赖同一原型链。 */
  const applyVolume = (player) => {
    if (!player || player.stopStatus === true || typeof player.volume !== 'function') return false;
    try {
      const result = player.volume(Number(param['volume']) / 100);
      return Object.prototype.toString.call(result) !== '[object Error]';
    } catch {
      // 同步异常和返回错误对象均视为本路无可用输出，不增发新的回调。
      return false;
    }
  };
  if (param['cid'] === '-1') {
    // 和缺少播放器时一样跳过已退出的话路，全量操作的事件次数和值类型沿用原约定。
    for (const value of _mediaWssMap.values()) applyVolume(value.player);
  } else if (!applyVolume(_mediaWssMap.get(param['cid'])?.player)) {
    rsp = -1;
  }
  param.rsp = rsp.toString();
  param.value = {};
  param.value.cid = param.cid;
  param.value.Volume = param['volume'];
  var funcId = param.funcId;
  delete param.cid;
  delete param.volume;
  delete param.reqId;
  delete param.funcId;
  if (typeof funcMap[funcId] != 'undefined') {
    // 根据funcId调用缓存中的回调函数
    funcMap[funcId](param);
  } else {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'setVolume_wrequst not find function.' });
  }
};

/** 更新铃声音量，不改变其它话路的扬声器增益。 */
ICPSDK_Dispatch_NoPlugin.prototype.setRingVolume_wrequst = function (param) {
  if (param['volume'] > 100) {
    param['volume'] = 100;
  }

  cloudICP.dispatch.noplugin.setStoneVolume(param['volume']);
  cloudICP.ringVolume = param['volume'];

  param.rsp = '0';
  param.value = {};
  param.value.volume = param.volume;
  var funcId = param.funcId;
  delete param.volume;
  delete param.reqId;
  delete param.funcId;
  if (typeof funcMap[funcId] != 'undefined') {
    // 根据funcId调用缓存中的回调函数
    funcMap[funcId](param);
  } else {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'setRingVolume_wrequst not find function.' });
  }
};

/**
 * 全量请求按发起时的播放器顺序执行。pause 会翻转状态且允许宿主同步关闭、重开或替换话路，
 * 所以跳过已撤销的对象，不能把旧操作施加到回调中新建的同号播放器。纯上行和已停止的路没有输出。
 * 返回值只汇总同步状态，声卡的异步完成仍归播放器处理，不能为其再发一次历史回执。
 */
function setAllSpeakerMute(muted) {
  const targets = Array.from(_mediaWssMap, ([cid, entry]) => ({ cid, entry, player: entry.player }));
  let success = true;
  for (const { cid, entry, player } of targets) {
    if (!player || _mediaWssMap.get(cid) !== entry || entry.player !== player) continue;
    try {
      if (player.stopStatus === true || Boolean(player.pauseStatus) === muted) continue;
      const result = player.pause();
      // 跨窗口 Error 不能用本页 instanceof 判定。旧播放器可能只通过状态未翻转报告失败。
      if (Object.prototype.toString.call(result) !== '[object Error]' && Boolean(player.pauseStatus) === muted)
        continue;
    } catch {
      // 某路播放器已经失效时仍需处理余下的话路，异常正文中可能包含设备信息。
    }
    success = false;
    console.warn('[speaker] 全量切换失败，cid=', cid, 'muted=', muted);
  }
  return success;
}

/** 暂停指定通话的下行播放，字符串 -1 表示全部。单路失败只交付操作回执。 */
ICPSDK_Dispatch_NoPlugin.prototype.muteSpeaker_wrequst = function (param) {
  const result = { rsp: 0, desc: '' };
  if (param['cid'] === '-1') {
    if (!setAllSpeakerMute(true)) {
      result.rsp = -1;
      result.desc = 'muteSpeaker_wrequst: Failed to mute the speaker';
    }
  } else {
    const player = _mediaWssMap.get(param.cid)?.player;
    if (!player) {
      result.rsp = -1;
      result.desc = 'muteSpeaker_wrequst: Failed to mute the speaker (player not found)';
      cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
      return;
    }
    if (!player.pauseStatus) {
      player.pause();
      if (!player.pauseStatus) {
        result.rsp = -1;
        result.desc = 'muteSpeaker_wrequst: Failed to mute the speaker';
        cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
        return;
      }
    }
  }

  // 操作回执使用数字，结果事件使用字符串。回调可改写 result，先保存本次汇总值。
  const response = String(result.rsp);
  cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
  param.rsp = response;
  param.value = {};
  // 事件会删除顶层 cid，宿主也能同步改写 value。固定本次标识和汇总值供回调后的日志使用。
  const cid = param.cid;
  param.value.cid = cid;
  var funcId = param.funcId;
  delete param.cid;
  delete param.callbackFuncId;
  delete param.reqId;
  delete param.funcId;
  if (typeof funcMap[funcId] != 'undefined') {
    // 根据funcId调用缓存中的回调函数
    funcMap[funcId](param);
    console.log('[muteSpeaker_wrequst] 静音完成，cid =', cid, ', result =', response, ', time =', Date.now());
  } else {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'muteSpeaker_wrequst not find function.' });
  }
};

/** 恢复指定通话或全部通话的下行播放，沿用原请求回执和持续通知入口。 */
ICPSDK_Dispatch_NoPlugin.prototype.unmuteSpeaker_wrequst = function (param) {
  const result = { rsp: 0, desc: '' };
  try {
    if (param['cid'] === '-1') {
      if (!setAllSpeakerMute(false)) {
        result.rsp = -1;
        result.desc = 'unmuteSpeaker_wrequst: Failed to unmute the speaker';
      }
    } else {
      const player = _mediaWssMap.get(param.cid)?.player;
      if (player?.pauseStatus) player.pause();
      if (!player || player.pauseStatus) {
        result.desc = 'unmuteSpeaker_wrequst: Failed to unmute the speaker';
        result.rsp = -1;
        cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
        return;
      }
    }

    // 沿用解除静音事件原有的 callbackFuncId 字段，只有全量部分失败时改变结果值。
    const response = String(result.rsp);
    cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
    param.rsp = response;
    param.value = {};
    // 解除静音沿用相同的标识快照，避免从已交付的事件中回读日志字段。
    const cid = param.cid;
    param.value.cid = cid;
    var funcId = param.funcId;
    delete param.cid;
    delete param.reqId;
    delete param.funcId;
    if (typeof funcMap[funcId] != 'undefined') {
      // 根据funcId调用缓存中的回调函数
      funcMap[funcId](param);
      console.log('[unmuteSpeaker_wrequst] 解除静音完成，cid =', cid, ', result =', response, ', time =', Date.now());
    } else {
      cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'unmuteSpeaker_wrequst not find function.' });
    }
  } catch (e) {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'unmuteSpeaker_wrequst Exception occurred.' });
  }
};

/** 按群组范围暂停下行播放，保留原分组记录和回调约定。 */
ICPSDK_Dispatch_NoPlugin.prototype.muteGroup_wrequst = function (param) {
  let rsp = 0;
  cloudICP.dispatch.noplugin.callCloudICP(
    'grpList',
    [{ logLevelNum: 1, logMsg: '来自页面的日志' }],
    async function (resp) {
      // 组呼发起前静音
      if (![..._mediaWssMap.values()].some((value) => value['grpid'] == param['grpid'])) {
        cloudICP.dispatch.noplugin.setCloudICP('grpList', [...resp.data, param['grpid']]); // 将 grpid 添加到主线的 grpList
      }

      for (const value of _mediaWssMap.values()) {
        // 组呼发起后静音
        if (value['grpid'] == param['grpid']) {
          if (value['player'] && !value['player'].pauseStatus) {
            value['player'].pause();
            if (!value['player'].pauseStatus) {
              // 单窗口直接回调沿用设备模块的 -3。多窗口的 callback 不可跨线程克隆，按原事件登记回传失败。
              const failure = { rsp: '-3', desc: 'muteGroup: Failed to mute the group speaker' };
              if (typeof param.callback === 'function') param.callback(failure);
              else if (typeof funcMap[param.funcId] === 'function') {
                const { grpid, funcId, ...notice } = param;
                delete notice.reqId;
                funcMap[funcId]({ ...notice, ...failure, value: { cid: grpid } });
              }
              return;
            }
            // 使用 setCloudICP 修改主线的 grpList
            cloudICP.dispatch.noplugin.setCloudICP('grpList', [...resp.data, param['grpid']]); // 将 grpid 添加到主线的 grpList
          }
          break;
        }
      }

      // 群组事件继续以 value.cid 交付群组号，日志保留原类型的 grpid，不向事件补回已删除的字段。
      const grpid = param.grpid;
      const response = rsp.toString();
      param.rsp = response;
      param.value = {};
      param.value.cid = grpid;
      var funcId = param.funcId;
      delete param.grpid;
      delete param.reqId;
      delete param.funcId;
      if (typeof funcMap[funcId] != 'undefined') {
        // 根据funcId调用缓存中的回调函数
        funcMap[funcId](param);
        console.log('[muteGroup_wrequst] 静音完成，grpid =', grpid, ', result =', response, ', time =', Date.now());
      } else {
        cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'muteGroup_wrequst not find function.' });
      }
    },
  );
};

/** 按群组范围解除静音，不改变其它分组对应的话路。 */
ICPSDK_Dispatch_NoPlugin.prototype.unmuteGroup_wrequst = function (param) {
  let rsp = 0;
  const result = {
    rsp: 0,
    desc: '',
  };

  for (const value of _mediaWssMap.values()) {
    if (value['grpid'] == param['grpid']) {
      if (value['player'] && value['player'].pauseStatus) {
        value['player'].pause();
        if (value['player'].pauseStatus) {
          rsp = -1;
          result['rsp'] = rsp;
          result['desc'] = 'unmuteGroup_wrequst: Failed to unmute the group speaker';
          cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
          return;
        }
      }
    }
  }

  if (0 == rsp) {
    cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
  }

  // 事件接收方可能复用或清空对象。群组标识和结果在交付前保留，日志仍在回调后记录。
  const grpid = param.grpid;
  const response = rsp.toString();
  param.rsp = response;
  param.value = {};
  param.value.cid = grpid;
  var funcId = param.funcId;
  delete param.grpid;
  delete param.reqId;
  delete param.callbackFuncId;
  delete param.funcId;
  if (typeof funcMap[funcId] != 'undefined') {
    // 根据funcId调用缓存中的回调函数
    funcMap[funcId](param);
    console.log('[unmuteGroup_wrequst] 解除静音完成，grpid =', grpid, ', result =', response, ', time =', Date.now());
  } else {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'unmuteGroup_wrequst not find function.' });
  }
};

/** 写入群组音量，并按原顺序通知已登记的调用方。 */
ICPSDK_Dispatch_NoPlugin.prototype.setGroupVolume_wrequst = function (param) {
  const grpid = param['grpid'];
  const volume = param['volume'];
  try {
    cloudICP.dispatch.noplugin.callCloudICP('grpVolumeList', [], async function (resp) {
      const updatedGrpVolumeList = { ...resp.data, [grpid]: volume.toString() };
      cloudICP.dispatch.noplugin.setCloudICP('grpVolumeList', updatedGrpVolumeList, function (result) {
        if (result.ret === 0) {
          for (const value of _mediaWssMap.values()) {
            if (value['grpid'] === grpid) {
              if (value['player']) {
                value['player'].volume(Number(volume) / 100);
              }
            }
          }
        } else {
          console.error('Failed to update grpVolumeList:', result.msg);
        }
      });

      param.rsp = '0';
      param.value = {};
      param.value.cid = param.grpid;
      param.value.Volume = param['volume'];
      var funcId = param.funcId;
      delete param.grpid;
      delete param.volume;
      delete param.reqId;
      delete param.funcId;
      if (typeof funcMap[funcId] != 'undefined') {
        // 根据funcId调用缓存中的回调函数
        funcMap[funcId](param);
      } else {
        cloudICP.dispatch.util.log(undefined, {
          logLevel: 'error',
          logMsg: 'setGroupVolume_wrequst not find function.',
        });
      }
    });
  } catch (e) {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'setGroupVolume_wrequst Exception occurred.' });
  }
};

/** 26、27 由共享线程传入 { funcId, value }。直接调用可传业务对象，空消息不能触发设备操作或回调。 */
const micRequest = (value) => {
  if (!value || typeof value !== 'object') return;
  // 显式的空 value 仍按无效消息处理，不能回落到外层并把消息号当作业务回调再次转发。
  const request = Object.prototype.hasOwnProperty.call(value, 'value') ? value.value : value;
  if (!request || typeof request !== 'object' || Array.isArray(request)) return;
  if (request === value && request.cid == null) return;
  return request;
};

/** 保留旧公共转发签名和同步返回方式，参数无效时不进入 SDK 的静音处理器。 */
ICP_Dispatch_Util.prototype.muteMic_wrequst = function (value) {
  const request = micRequest(value);
  if (request) cloudICP.dispatch.noplugin.muteMic_wrequst(request);
};

/** 恢复麦克风与静音共用请求边界，两者仍分别走原函数表和业务事件。 */
ICP_Dispatch_Util.prototype.unmuteMic_wrequst = function (value) {
  const request = micRequest(value);
  if (request) cloudICP.dispatch.noplugin.unmuteMic_wrequst(request);
};

/** 按 cid 暂停或恢复麦克风，0 为暂停，1 为恢复。保活由采集器维护，缺少设备时保持原字符串结果。 */
const setMicrophoneState = (param, state) => {
  if (!param || typeof param !== 'object' || Array.isArray(param)) return;
  const cid = param.cid;
  let rsp = 0;
  if (cid === '-1' || cid === -1) {
    // 全部操作允许其中一些连接只有下行或尚未取得设备，缺少采集器不影响其余连接。
    for (const value of _mediaWssMap.values()) {
      const capture = value?.capture;
      if (typeof capture?.pauseAudio === 'function') capture.pauseAudio(state);
    }
  } else {
    // 单向上行可以没有播放器，只有下行时也不能解引用缺失的采集器。
    const capture = _mediaWssMap.get(cid)?.capture;
    if (typeof capture?.pauseAudio === 'function') capture.pauseAudio(state);
    else rsp = -1;
  }

  // 保留事件对象的原地修改与一次同步通知，日志用本次快照，避免从上级已经清空的对象回读。
  param.rsp = rsp.toString();
  param.value = { cid };
  const funcId = param.funcId;
  delete param.cid;
  delete param.reqId;
  delete param.funcId;
  const method = state === 0 ? 'muteMic_wrequst' : 'unmuteMic_wrequst';
  if (typeof funcMap[funcId] !== 'function') {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: method + ' not find function.' });
    return;
  }
  funcMap[funcId](param);
  const operation = state === 0 ? '静音' : '取消静音';
  cloudICP.dispatch.util.log(undefined, {
    logLevel: 'info',
    logMsg: '[' + method + '] ' + operation + 'mic完成，cid =' + cid + ', result =' + rsp + ', time =' + Date.now(),
  });
};

/** 按旧协议暂停真实麦克风输入，不关闭通话。 */
ICPSDK_Dispatch_NoPlugin.prototype.muteMic_wrequst = function (param) {
  setMicrophoneState(param, 0);
};

/** 按旧协议恢复麦克风，实际设备状态与保活退出由采集器判断。 */
ICPSDK_Dispatch_NoPlugin.prototype.unmuteMic_wrequst = function (param) {
  setMicrophoneState(param, 1);
};
