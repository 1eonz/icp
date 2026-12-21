/** 按连接和实例身份切换音频设备。保留本次设备快照，避免换权或挂断时将旧结果写入新播放器。 */
(() => {
  let icpSoundSnapshot;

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
    const deviceList = await VideoCapture.getDevices();
    var inputDeviceId = '';
    var outputDeviceId = '';
    deviceList.audioDevices.forEach((device) => {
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
      const handleDeviceSwitch = (deviceType, deviceId, switchFunction) => {
        if (mediaWssMap && mediaWssMap[deviceType]) {
          const timer = setTimeout(() => {
            const device = mediaWssMap[deviceType];
            if (!isActive(deviceType, device)) return;
            device[switchFunction](deviceId);
            if (!isActive(deviceType, device)) return;

            const oldInfo = icpSoundSnapshot || {};
            icpSoundSnapshot = {
              ...oldInfo,
              devInfo: {
                micId: deviceType === 'capture' ? deviceId : oldInfo?.devInfo?.micId,
                speakerId: deviceType === 'player' ? deviceId : oldInfo?.devInfo?.speakerId,
              },
            };

            // 同步更新全局 devInfo：组呼 PTT(hanndleData_1011) 重建 capture/player 时
            // 取的是 cloudICP.config['devInfo']，不同步会导致切换被 PTT 重建打回旧设备
            cloudICP.config['devInfo'] = {
              ...cloudICP.config['devInfo'],
              micId: deviceType === 'capture' ? deviceId : cloudICP.config['devInfo']?.micId,
              speakerId: deviceType === 'player' ? deviceId : cloudICP.config['devInfo']?.speakerId,
            };

            clearTimeout(timer);
          }, 100);
          console.log(`${deviceType} 切换成功: ${deviceId}`);
        } else {
          console.log(`无法找到 ${deviceType}`);
          result.rsp = -1;
        }
      };
      handleDeviceSwitch('player', outputDeviceId, 'switchSpeaker');
      handleDeviceSwitch('capture', inputDeviceId, 'switchMicrophone');
    } else {
      cloudICP.config['devInfo'] = {
        micId: inputDeviceId,
        speakerId: outputDeviceId,
      };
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
