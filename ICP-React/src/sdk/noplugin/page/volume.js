/** 音频设备枚举、音量与静音。按原设备和通话类型更新播放实例，再通过旧回调表返回结果。 */
ICPSDK_Dispatch_NoPlugin.prototype.getAudioDeviceList_wrequst = async function () {
  try {
    const deviceList = await VideoCapture.getDevices();

    function swapIdAndLabel(device) {
      return {
        ...device,
        label: device.deviceId,
        deviceId: device.label,
      };
    }

    const input = [];
    const output = [];

    deviceList.audioDevices.forEach((device) => {
      const swapped = swapIdAndLabel(device);
      if (device.kind === 'audioinput') {
        input.push(swapped);
      } else if (device.kind === 'audiooutput') {
        output.push(swapped);
      }
    });

    const meidaSDKparam = {
      rsp: 131077,
      input,
      output,
    };

    cloudICP.dispatch.event.delMSPNotify(meidaSDKparam);
  } catch (e) {
    console.error('getAudioDeviceList_wrequst: Failed to retrieve device list', e);
    cloudICP.dispatch.event.delMSPNotify({
      rsp: 131077,
      input: [],
      output: [],
      error: e.message,
    });
  }
};

/** 读取音频设备状态，通过旧回调表返回设备数据。 */
ICPSDK_Dispatch_NoPlugin.prototype.getSoundDevice_wrequst = async function (param) {
  const deviceList = await VideoCapture.getDevices();
  function swapIdAndLabel(device) {
    return {
      ...device,
      label: device.deviceId,
      deviceId: device.label,
    };
  }
  const input = [];
  const output = [];
  deviceList.audioDevices.forEach((device) => {
    const swapped = swapIdAndLabel(device);
    // 过滤以"默认 -"或"通讯 -"开头的设备
    const deviceLabel = swapped.label || '';
    const deviceId = swapped.deviceId || '';

    // 检查标签或设备ID是否以指定前缀开头
    const isDefaultOrCommDevice =
      deviceLabel.startsWith('默认 -') ||
      deviceLabel.startsWith('通讯 -') ||
      deviceId.startsWith('默认 -') ||
      deviceId.startsWith('通讯 -');
    if (device.kind === 'audioinput') {
      // 只有不是"默认 -"或"通讯 -"开头的设备才添加到input
      if (!isDefaultOrCommDevice) {
        input.push(swapped);
      }
    } else if (device.kind === 'audiooutput') {
      if (!isDefaultOrCommDevice) {
        output.push(swapped);
      }
    }
  });
  param.rsp = '0';
  param.value = {};
  param.value.speaker = output;
  param.value.mic = input;
  var funcId = param.funcId;
  delete param.reqId;
  delete param.funcId;
  if (typeof funcMap[funcId] != 'undefined') {
    // 根据funcId调用缓存中的回调函数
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
  param.value.cid = param.cid;
  var funcId = param.funcId;
  delete param.cid;
  delete param.callbackFuncId;
  delete param.reqId;
  delete param.funcId;
  if (typeof funcMap[funcId] != 'undefined') {
    // 根据funcId调用缓存中的回调函数
    funcMap[funcId](param);
    console.log('[muteSpeaker_wrequst] 静音完成，cid =', param['cid'], ', result =', param.rsp, ', time =', Date.now());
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
    param.value.cid = param.cid;
    var funcId = param.funcId;
    delete param.cid;
    delete param.reqId;
    delete param.funcId;
    if (typeof funcMap[funcId] != 'undefined') {
      // 根据funcId调用缓存中的回调函数
      funcMap[funcId](param);
      console.log(
        '[unmuteSpeaker_wrequst] 静音完成，cid =',
        param['cid'],
        ', result =',
        param.rsp,
        ', time =',
        Date.now(),
      );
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

      param.rsp = rsp.toString();
      param.value = {};
      param.value.cid = param.grpid;
      var funcId = param.funcId;
      delete param.grpid;
      delete param.reqId;
      delete param.funcId;
      if (typeof funcMap[funcId] != 'undefined') {
        // 根据funcId调用缓存中的回调函数
        funcMap[funcId](param);
        console.log(
          '[muteGroup_wrequst] 静音完成，grpid =',
          param.grpid,
          ', result =',
          param.rsp,
          ', time =',
          Date.now(),
        );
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

  param.rsp = rsp.toString();
  param.value = {};
  param.value.cid = param.grpid;
  var funcId = param.funcId;
  delete param.grpid;
  delete param.reqId;
  delete param.callbackFuncId;
  delete param.funcId;
  if (typeof funcMap[funcId] != 'undefined') {
    // 根据funcId调用缓存中的回调函数
    funcMap[funcId](param);
    console.log(
      '[unmuteGroup_wrequst] 静音完成，grpid =',
      param.grpid,
      ', result =',
      param.rsp,
      ', time =',
      Date.now(),
    );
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

/** 按 cid 暂停真实麦克风输入，连接保活由采集器管理。 */
ICPSDK_Dispatch_NoPlugin.prototype.muteMic_wrequst = function (param) {
  let rsp = 0;
  if (param['cid'] == '-1') {
    for (const value of _mediaWssMap.values()) {
      value.capture?.pauseAudio(0);
    }
  } else {
    // 单向上行可以没有播放器，只有下行时也不能解引用缺失的采集器。
    const capture = _mediaWssMap.get(param.cid)?.capture;
    if (capture) capture.pauseAudio(0);
    else rsp = -1;
  }

  param.rsp = rsp.toString();
  param.value = {};
  param.value.cid = param.cid;
  var funcId = param.funcId;
  delete param.cid;
  delete param.reqId;
  delete param.funcId;
  if (typeof funcMap[funcId] != 'undefined') {
    // 根据funcId调用缓存中的回调函数
    funcMap[funcId](param);
    cloudICP.dispatch.util.log(undefined, {
      logLevel: 'info',
      logMsg:
        '[muteMic_wrequst] 静音mic完成，cid =' + param.value.cid + ', result =' + param.rsp + ', time =' + Date.now(),
    });
  } else {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'muteMic_wrequst not find function.' });
  }
};

/** 按 cid 恢复麦克风，实际设备状态与保活退出由采集器判断。 */
ICPSDK_Dispatch_NoPlugin.prototype.unmuteMic_wrequst = function (param) {
  let rsp = 0;
  if (param['cid'] == '-1') {
    for (const value of _mediaWssMap.values()) {
      value.capture?.pauseAudio(1);
    }
  } else {
    const capture = _mediaWssMap.get(param.cid)?.capture;
    if (capture) capture.pauseAudio(1);
    else rsp = -1;
  }

  param.rsp = rsp.toString();
  param.value = {};
  param.value.cid = param.cid;
  var funcId = param.funcId;
  delete param.cid;
  delete param.reqId;
  delete param.funcId;
  if (typeof funcMap[funcId] != 'undefined') {
    // 根据funcId调用缓存中的回调函数
    funcMap[funcId](param);
    cloudICP.dispatch.util.log(undefined, {
      logLevel: 'info',
      logMsg:
        '[unmuteMic_wrequst] 取消静音mic完成，cid =' +
        param.value.cid +
        ', result =' +
        param.rsp +
        ', time =' +
        Date.now(),
    });
  } else {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'unmuteMic_wrequst not find function.' });
  }
};
