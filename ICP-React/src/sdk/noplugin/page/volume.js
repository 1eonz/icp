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
  let rsp = 0;
  let AudioVolume = [];
  var result = {
    rsp: 0,
    desc: '',
  };

  if (param['cid'] == '-1') {
    let obj = {
      default: 0,
      number: '',
      resID: -1,
    };
    AudioVolume.push(obj);
    _mediaWssMap.forEach((item) => {
      if (item['player']) {
        let obj = {};
        obj['resID'] = item['cid'];
        obj['Volume'] = Number(item['player'].getVolume() * 100);
        obj['number'] = '';
        AudioVolume.push(obj);
      }
    });
  } else {
    if (_mediaWssMap.has(param['cid']) && _mediaWssMap.get(param['cid'])['player']) {
      let obj = {};
      obj['resID'] = param['cid'];
      obj['Volume'] = Number(_mediaWssMap.get(param['cid'])['player'].getVolume() * 100);
      obj['number'] = '';
      AudioVolume.push(obj);
    } else {
      rsp = -1;
      result.rsp = rsp;
      result.desc = 'getVolume: The current cid is not exist';
      cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
      return;
    }
  }

  if (0 == rsp) {
    cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
  }

  param.rsp = rsp.toString();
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

  // 设置全场音量
  if (param['cid'] === '-1') {
    for (const value of _mediaWssMap.values()) {
      if (value['player']) {
        value['player'].volume(Number(param['volume']) / 100);
      }
    }
  } else {
    if (_mediaWssMap.has(param['cid']) && _mediaWssMap.get(param['cid'])['player']) {
      _mediaWssMap.get(param['cid'])['player'].volume(Number(param['volume']) / 100);
    } else {
      rsp = -1;
    }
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

/** 暂停指定通话的下行播放，字符串 -1 表示全部。同步请求回执与后续通知分别交付。 */
ICPSDK_Dispatch_NoPlugin.prototype.muteSpeaker_wrequst = function (param) {
  let rsp = 0;
  const result = { rsp: 0, desc: '' };

  if (param['cid'] === '-1') {
    // 全部静音
    for (const value of _mediaWssMap.values()) {
      const player = value['player'];
      if (player && !player.pauseStatus) {
        player.pause();
        if (!player.pauseStatus) {
          break;
        }
      }
    }
  } else {
    // 单个静音
    if (_mediaWssMap.has(param['cid']) && _mediaWssMap.get(param['cid'])['player']) {
      const player = _mediaWssMap.get(param['cid'])['player'];
      if (!player.pauseStatus) {
        player.pause();
        if (!player.pauseStatus) {
          rsp = -1;
          result['rsp'] = rsp;
          result['desc'] = 'muteSpeaker_wrequst: Failed to mute the speaker';
          cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
          return;
        }
      }
    } else {
      rsp = -1;
      result['rsp'] = rsp;
      result['desc'] = 'muteSpeaker_wrequst: Failed to mute the speaker (player not found)';
      cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
      return;
    }
  }

  if (0 == rsp) {
    cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
  }

  param.rsp = rsp.toString();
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
  let rsp = 0;
  const result = {
    rsp: 0,
    desc: '',
  };
  try {
    if (param['cid'] === '-1') {
      for (const value of _mediaWssMap.values()) {
        if (value['player'] && value['player'].pauseStatus) {
          value['player'].pause();
          if (value['player'].pauseStatus) {
            break; // 有未成功取消静音的直接跳出
          }
        }
      }
    } else {
      if (_mediaWssMap.has(param['cid']) && _mediaWssMap.get(param['cid'])['player']) {
        const player = _mediaWssMap.get(param['cid'])['player'];
        if (player.pauseStatus) {
          player.pause(); // pause() 本项目中控制播放与静音切换
          if (player.pauseStatus) {
            result.desc = 'unmuteSpeaker_wrequst: Failed to unmute the speaker';
            result.rsp = -1;
            cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
            return;
          }
        }
      } else {
        result.desc = 'unmuteSpeaker_wrequst: Failed to unmute the speaker';
        result.rsp = -1;
        cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
        rsp = -1;
        return;
      }
    }

    if (0 == rsp) {
      cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
    }

    param.rsp = '0';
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
    if (_mediaWssMap.has(param['cid']) && _mediaWssMap.get(param['cid'])['player'])
      _mediaWssMap.get(param['cid'])['capture'].pauseAudio(0);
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
    if (_mediaWssMap.has(param['cid']) && _mediaWssMap.get(param['cid'])['player'])
      _mediaWssMap.get(param['cid'])['capture'].pauseAudio(1);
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
