/** 按连接和实例身份切换音频设备。保留本次设备快照，避免换权或挂断时将旧结果写入新播放器。 */
(() => {
  let icpSoundSnapshot;
  let sequence = 0;
  const latestSwitch = new WeakMap();
  const saved = { capture: 0, player: 0 };

  /** 只记住最近一次成功的输入和输出。各方向独立，以免切麦失败连带撤回已生效的扬声器。 */
  function rememberDevice(kind, deviceId, request) {
    if (request < saved[kind]) return;
    saved[kind] = request;
    const key = kind === 'capture' ? 'micId' : 'speakerId';
    icpSoundSnapshot = { devInfo: { ...icpSoundSnapshot?.devInfo, [key]: deviceId } };
    cloudICP.config.devInfo = { ...cloudICP.config.devInfo, [key]: deviceId };
  }

  ICPSDK_Dispatch_NoPlugin.prototype.querySoundDevice_wrequst = function (param) {
    console.log('免插件模式：查询声卡设备');
    let rsp = 0;
    const devices = [];
    const appendDevice = (value) => {
      if (value.devInfo) {
        devices.push({
          mediaInfo: {
            inputDev: value.devInfo.micId || [],
            outputDev: value.devInfo.speakerId || [],
          },
          number: value.number,
        });
      }
    };
    _mediaWssMap.forEach(appendDevice);
    if (icpSoundSnapshot) appendDevice(icpSoundSnapshot);
    if (devices.length === 0 && cloudICP.config['devInfo']) {
      devices.push({
        mediaInfo: {
          inputDev: cloudICP.config['devInfo'].micId || [],
          outputDev: cloudICP.config['devInfo'].speakerId || [],
        },
        number: '',
      });
    }

    param.rsp = rsp.toString();
    param.value = {};
    param.value.devices = devices;
    var funcId = param.funcId;
    delete param.cid;
    delete param.reqId;
    delete param.funcId;

    if (typeof funcMap[funcId] != 'undefined') {
      // 根据funcId调用缓存中的回调函数
      funcMap[funcId](param);
    } else {
      cloudICP.dispatch.util.log(undefined, {
        logLevel: 'error',
        logMsg: 'querySoundDevice_wrequst not find function.',
      });
    }
  };

  ICPSDK_Dispatch_NoPlugin.prototype.switchAudioDevice_wrequst = async function (param) {
    let rsp = 0;
    const result = {
      rsp: 0,
      desc: '',
    };
    const isActive = icpMediaLifecycle.observeDevices(_mediaWssMap, param['cid']);
    const request = ++sequence;
    let deviceList;
    try {
      deviceList = await VideoCapture.getDevices();
    } catch (error) {
      // 外接的设备提供者也可能同步抛错。按旧的无设备路径返回一次失败，不增加事件通知。
      console.warn('[switchAudioDevice] 枚举设备失败', error?.name);
    }
    var inputDeviceId = '';
    var outputDeviceId = '';
    const devices = Array.isArray(deviceList?.audioDevices) ? deviceList.audioDevices : [];
    devices.forEach((device) => {
      // 过滤以"默认 -"或"通讯 -"开头的设备
      if (device.label == param['inputDev']) {
        inputDeviceId = device.deviceId;
      }
      if (device.label == param['outputDev']) {
        outputDeviceId = device.deviceId;
      }
    });
    if (inputDeviceId == '') {
      result.desc += ' switchAudioDevice_wrequst: inputDev is invalid.';
      result.rsp = -1;
    }
    if (outputDeviceId == '') {
      result.desc += ' switchAudioDevice_wrequst: outputDev is invalid.';
      result.rsp = -1;
    }
    if (result.rsp == -1) {
      cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
      return;
    }
    if (param['cid'] != -1) {
      const mediaWssMap = _mediaWssMap.get(param['cid']);
      // 第一次回执表示是否找到目标对象，事件表示本次请求已处理。硬件操作沿用 100 ms 延时，
      // 不能等浏览器授权后再通知，也不能把设备实际失败改写成第二次业务回执。
      const handleDeviceSwitch = (deviceType, deviceId, switchFunction) => {
        const device = mediaWssMap?.[deviceType];
        if (!device) {
          result.rsp = -1;
          return;
        }
        if ((latestSwitch.get(device) || 0) > request) return;
        latestSwitch.set(device, request);
        const current = () => latestSwitch.get(device) === request && isActive(deviceType, device);
        setTimeout(async () => {
          if (!current()) return;
          const previous = device.pcmPlayer;
          try {
            // switchSpeaker 的公开成功值仍是 undefined。本版播放器仅在成功后交接 PCM 实例，
            // 旧宿主自定义设备没有 pcmPlayer 字段，沿用同步无返回值表示成功的约定。
            const switched = await device[switchFunction](deviceId);
            if (!current() || switched === false) return;
            if (deviceType === 'player' && previous && previous === device.pcmPlayer) return;
            rememberDevice(deviceType, deviceId, request);
          } catch (error) {
            // 设备及浏览器的拒绝留在本地。绝不能把失败的设备写入下次组呼换权使用的首选项。
            console.warn('[switchAudioDevice] 切换失败', deviceType, error?.name);
          }
        }, 100);
      };
      handleDeviceSwitch('player', outputDeviceId, 'switchSpeaker');
      handleDeviceSwitch('capture', inputDeviceId, 'switchMicrophone');
    } else {
      // 全局设置无需实际打开设备，仍同步生效。慢枚举不得覆盖另一路已成功选中的新设置。
      if (request >= saved.capture && request >= saved.player) {
        saved.capture = saved.player = request;
        cloudICP.config['devInfo'] = { micId: inputDeviceId, speakerId: outputDeviceId };
      }
      cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
      param.rsp = rsp.toString();
      param.value = {};
      param.value.inputDev = param.inputDev;
      param.value.outputDev = param.outputDev;
      param.value.number = param.number;
      const funcId = param.funcId;
      delete param.cid;
      delete param.number;
      delete param.inputDev;
      delete param.outputDev;
      delete param.reqId;
      delete param.funcId;
      delete param.callbackFuncId;

      if (typeof funcMap[funcId] != 'undefined') {
        // 根据funcId调用缓存中的回调函数
        funcMap[funcId](param);
      } else {
        cloudICP.dispatch.util.log(undefined, {
          logLevel: 'error',
          logMsg: 'switchAudioDevice_wrequst not find function.',
        });
      }
      return;
    }

    if (0 == rsp) {
      cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
    }

    param.rsp = rsp.toString();
    param.value = {};
    param.value.inputDev = param.inputDev;
    param.value.outputDev = param.outputDev;
    const funcId = param.funcId;
    delete param.cid;
    delete param.number;
    delete param.inputDev;
    delete param.outputDev;
    delete param.reqId;
    delete param.funcId;
    if (typeof funcMap[funcId] != 'undefined') {
      // 根据funcId调用缓存中的回调函数
      funcMap[funcId](param);
    } else {
      cloudICP.dispatch.util.log(undefined, {
        logLevel: 'error',
        logMsg: 'switchAudioDevice_wrequst not find function.',
      });
    }
  };
})();
