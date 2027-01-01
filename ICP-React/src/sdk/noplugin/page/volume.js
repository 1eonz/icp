/** 音频设备枚举、音量与静音。按原设备和通话类型更新播放实例，再通过旧回调表返回结果。 */
/**
 * 多窗口设备和音量事件共用出口。保留原参数对象、字符串结果和业务附加字段。各接口对 cid、
 * callbackFuncId 等字段的省略规则不同，调用方只列出本次还要删除的字段。返回是否已交付，供日志判断。
 * 单次操作回执由调用方在此之前独立发出，不能在这里捕获、重试或撤销持续订阅。
 */
function emitAudioEvent(param, method, rsp, value, removed = []) {
  const funcId = param.funcId;
  param.rsp = String(rsp);
  param.value = value;
  for (const field of removed) delete param[field];
  delete param.reqId;
  delete param.funcId;
  if (typeof funcMap[funcId] !== 'function') {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: method + ' not find function.' });
    return false;
  }
  funcMap[funcId](param);
  return true;
}

/**
 * 批量操作只取一次设备快照。播放器和采集器可以同步回调宿主，执行前核对原连接项与设备引用，
 * 跳过已拆除、同号重开或中途被换掉的设备，避免在动态增长的 Map 上不断处理新加入的话路。
 */
function* audioTargets(kind) {
  const targets = Array.from(_mediaWssMap, ([cid, entry]) => ({ cid, entry, device: entry?.[kind] }));
  for (const target of targets) {
    const { cid, entry, device } = target;
    if (device && _mediaWssMap.get(cid) === entry && entry[kind] === device) yield target;
  }
}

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
  emitAudioEvent(param, 'getSoundDevice_wrequst', rsp, value);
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
    for (const { entry, device } of audioTargets('player')) appendVolume(device, entry.cid);
  } else if (!appendVolume(_mediaWssMap.get(param['cid'])?.player, param['cid'])) {
    // 沿用单路找不到播放器时的操作失败回执，不新增历史事件。
    result.rsp = -1;
    result.desc = 'getVolume: The current cid is not exist';
    cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
    return;
  }

  cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
  emitAudioEvent(param, 'getVolume_wrequst', 0, { VolumeDesc: AudioVolume, cid: param.cid }, ['cid', 'callbackFuncId']);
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
    for (const { device } of audioTargets('player')) applyVolume(device);
  } else if (!applyVolume(_mediaWssMap.get(param['cid'])?.player)) {
    rsp = -1;
  }
  emitAudioEvent(param, 'setVolume_wrequst', rsp, { cid: param.cid, Volume: param.volume }, ['cid', 'volume']);
};

/** 更新铃声音量，不改变其它话路的扬声器增益。 */
ICPSDK_Dispatch_NoPlugin.prototype.setRingVolume_wrequst = function (param) {
  if (param.volume > 100) param.volume = 100;
  cloudICP.dispatch.noplugin.setStoneVolume(param.volume);
  cloudICP.ringVolume = param.volume;
  emitAudioEvent(param, 'setRingVolume_wrequst', 0, { volume: param.volume }, ['volume']);
};

/**
 * 全量请求按发起时的播放器顺序执行。pause 会翻转状态且允许宿主同步关闭、重开或替换话路，
 * 所以跳过已撤销的对象，不能把旧操作施加到回调中新建的同号播放器。纯上行和已停止的路没有输出。
 * 返回值只汇总同步状态，声卡的异步完成仍归播放器处理，不能为其再发一次历史回执。
 */
function setAllSpeakerMute(muted) {
  let success = true;
  for (const { cid, device: player } of audioTargets('player')) {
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
    try {
      console.warn('[speaker] 全量切换失败，cid=', cid, 'muted=', muted);
    } catch {
      // 宿主禁用控制台时继续下一路，最后仍然交付失败汇总。
    }
  }
  return success;
}

/** 单路暂停是状态翻转，只在确需切换时调用。群组里没有播放器时由调用方跳过，指定扬声器缺失则失败。 */
function setPlayerMute(player, muted) {
  if (!player) return false;
  if (Boolean(player.pauseStatus) !== muted) player.pause();
  return Boolean(player.pauseStatus) === muted;
}

/** 扬声器与群组均通过 value.cid 回送原号。交付前保存标识，避免上级修改事件对象影响后续日志。 */
function emitMuteEvent(param, method, muted, field, response) {
  const id = param[field];
  // 扬声器解除静音与群组静音保留 callbackFuncId，反向操作删除。历史差异独立于回执是否存在。
  const removeCallback = field === 'cid' ? muted : !muted;
  const removed = removeCallback ? [field, 'callbackFuncId'] : [field];
  if (!emitAudioEvent(param, method, response, { cid: id }, removed)) return;
  const action = muted ? '静音' : '解除静音';
  console.log(
    '[' + method + '] ' + action + '完成，' + field + ' =',
    id,
    ', result =',
    response,
    ', time =',
    Date.now(),
  );
}

/** 单路失败只给操作回执。全量即使部分失败，也要给订阅者单独交付字符串结果。 */
function setSpeakerMute(param, muted) {
  const method = muted ? 'muteSpeaker_wrequst' : 'unmuteSpeaker_wrequst';
  const all = param.cid === '-1';
  const player = all ? undefined : _mediaWssMap.get(param.cid)?.player;
  const success = all ? setAllSpeakerMute(muted) : setPlayerMute(player, muted);
  const result = { rsp: success ? 0 : -1, desc: '' };
  if (!success) {
    result.desc = method + ': Failed to ' + (muted ? 'mute' : 'unmute') + ' the speaker';
    if (muted && !all && !player) result.desc += ' (player not found)';
  }
  // 宿主可以同步改写回执，不能用改写后的值覆盖实际结果。
  const response = String(result.rsp);
  cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
  if (all || success) emitMuteEvent(param, method, muted, 'cid', response);
}

/** 暂停指定通话的下行播放，字符串 -1 表示全部。保留原同步异常。 */
ICPSDK_Dispatch_NoPlugin.prototype.muteSpeaker_wrequst = function (param) {
  setSpeakerMute(param, true);
};

/** 解除静音沿用旧接口的异常边界，宿主抛错也不能重发回执。 */
ICPSDK_Dispatch_NoPlugin.prototype.unmuteSpeaker_wrequst = function (param) {
  try {
    setSpeakerMute(param, false);
  } catch {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'unmuteSpeaker_wrequst Exception occurred.' });
  }
};

/** 群组静音失败时优先使用单窗口直接回调。多窗口只有事件登记，不得把 callback 发给共享线程。 */
function reportGroupMuteFailure(param) {
  const failure = { rsp: '-3', desc: 'muteGroup: Failed to mute the group speaker' };
  if (typeof param.callback === 'function') param.callback(failure);
  else if (typeof funcMap[param.funcId] === 'function') {
    const { grpid, funcId, ...notice } = param;
    delete notice.reqId;
    funcMap[funcId]({ ...notice, ...failure, value: { cid: grpid } });
  }
}

/** 按群组范围暂停下行播放。原入口只处理首个同组记录，一次遍历即可确定是否需要预先登记静音。 */
ICPSDK_Dispatch_NoPlugin.prototype.muteGroup_wrequst = function (param) {
  cloudICP.dispatch.noplugin.callCloudICP(
    'grpList',
    [{ logLevelNum: 1, logMsg: '来自页面的日志' }],
    async function (resp) {
      let remember = true;
      for (const entry of _mediaWssMap.values()) {
        if (entry.grpid != param.grpid) continue;
        const player = entry.player;
        remember = !!player && !player.pauseStatus;
        if (remember && !setPlayerMute(player, true)) return reportGroupMuteFailure(param);
        break;
      }
      // 组呼未发起或刚刚成功静音时才写入。已静音、只有上行的记录不重复添加。
      if (remember) cloudICP.dispatch.noplugin.setCloudICP('grpList', [...resp.data, param.grpid]);
      emitMuteEvent(param, 'muteGroup_wrequst', true, 'grpid', '0');
    },
  );
};

/** 与静音不同，解除静音遍历本次所有同组播放器，首个失败只给一次操作回执。 */
ICPSDK_Dispatch_NoPlugin.prototype.unmuteGroup_wrequst = function (param) {
  const result = { rsp: 0, desc: '' };
  for (const { entry, device } of audioTargets('player')) {
    if (entry.grpid == param.grpid && !setPlayerMute(device, false)) {
      result.rsp = -1;
      result.desc = 'unmuteGroup_wrequst: Failed to unmute the group speaker';
      break;
    }
  }
  const success = result.rsp === 0;
  cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
  if (success) emitMuteEvent(param, 'unmuteGroup_wrequst', false, 'grpid', '0');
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
          // 群组音量要求严格匹配原编号，与静音的宽松匹配不同。
          for (const { entry, device } of audioTargets('player')) {
            if (entry.grpid === grpid) device.volume(Number(volume) / 100);
          }
        } else {
          console.error('Failed to update grpVolumeList:', result.msg);
        }
      });

      // 事件在提交写入后立即返回，不等待上面独立的共享线程回执。
      emitAudioEvent(param, 'setGroupVolume_wrequst', 0, { cid: param.grpid, Volume: param.volume }, [
        'grpid',
        'volume',
      ]);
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
    for (const { device: capture } of audioTargets('capture')) {
      if (typeof capture?.pauseAudio === 'function') capture.pauseAudio(state);
    }
  } else {
    // 单向上行可以没有播放器，只有下行时也不能解引用缺失的采集器。
    const capture = _mediaWssMap.get(cid)?.capture;
    if (typeof capture?.pauseAudio === 'function') capture.pauseAudio(state);
    else rsp = -1;
  }

  // 保留事件对象的原地修改与一次同步通知，日志用本次快照，避免从上级已经清空的对象回读。
  const method = state === 0 ? 'muteMic_wrequst' : 'unmuteMic_wrequst';
  if (!emitAudioEvent(param, method, rsp, { cid }, ['cid'])) return;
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
