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

  /** 先按话路顺序收集设备，追加最近的单路偏好。都没有时才返回全局设置，缺省号码为空串。 */
  ICPSDK_Dispatch_NoPlugin.prototype.querySoundDevice_wrequst = function (param) {
    console.log('免插件模式：查询声卡设备');
    const devices = [];
    const appendDevice = ({ devInfo, number }) => {
      if (devInfo)
        devices.push({ mediaInfo: { inputDev: devInfo.micId || [], outputDev: devInfo.speakerId || [] }, number });
    };
    _mediaWssMap.forEach(appendDevice);
    if (icpSoundSnapshot) appendDevice(icpSoundSnapshot);
    if (!devices.length) appendDevice({ devInfo: cloudICP.config.devInfo, number: '' });
    emitAudioEvent(param, 'querySoundDevice_wrequst', 0, { devices }, ['cid']);
  };

  /** 按设备显示名选择输入和输出。枚举异步返回后仍核对原实例，保留原先的回执、事件与切换顺序。 */
  ICPSDK_Dispatch_NoPlugin.prototype.switchAudioDevice_wrequst = async function (param) {
    const result = { rsp: 0, desc: '' };
    const isActive = icpMediaLifecycle.observeDevices(_mediaWssMap, param['cid']);
    const request = ++sequence;
    let deviceList;
    try {
      deviceList = await VideoCapture.getDevices();
    } catch (error) {
      // 外接的设备提供者也可能同步抛错。按旧的无设备路径返回一次失败，不增加事件通知。
      console.warn('[switchAudioDevice] 枚举设备失败', error?.name);
    }
    let inputDeviceId = '';
    let outputDeviceId = '';
    // 此入口按标签匹配最后一个同名设备。不要套用 39 号查询的别名过滤规则。
    for (const device of Array.isArray(deviceList?.audioDevices) ? deviceList.audioDevices : []) {
      if (device?.label == param.inputDev) inputDeviceId = device?.deviceId ?? '';
      if (device?.label == param.outputDev) outputDeviceId = device?.deviceId ?? '';
    }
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
    const global = param.cid == -1;
    if (!global) {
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
        cloudICP.config.devInfo = { micId: inputDeviceId, speakerId: outputDeviceId };
        // 单路快照优先于全局配置查询。全局切换成功后清掉旧值，避免继续向上级显示已经替换的偏好。
        icpSoundSnapshot = undefined;
      }
    }
    // 有效设备名均先给数值操作回执，再发字符串成功事件，即使单路缺少采集器也保留这两次通知。
    cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
    const value = { inputDev: param.inputDev, outputDev: param.outputDev };
    const removed = ['cid', 'number', 'inputDev', 'outputDev'];
    if (global) {
      value.number = param.number;
      removed.push('callbackFuncId');
    }
    emitAudioEvent(param, 'switchAudioDevice_wrequst', 0, value, removed);
  };
})();
