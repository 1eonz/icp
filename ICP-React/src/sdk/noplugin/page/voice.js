/** 语音点呼、组呼、换权与复用采集器。任何异步开麦先记录本代，迟到的上行数据不得交给同号新通话。 */
// 半双工停麦不会从通话表删除采集器，不能只凭实例相同判断允许发包。只有实际启动的本代可以上行。
const activeVoiceInputs = new WeakSet();
// 授权结束到设备交接之间仍有同步宿主回调。每次 1011 只持有本次交接标记，后到的换权或放权立即使其失效。
const groupHandovers = new WeakMap();

/**
 * 先撤销发送资格，即使 stop 同步交回一包尾音也不能在放权后送出。
 * 旧宿主可同步抛错，继续交给外层清理。异步拒绝只记固定原因，不能用旧编号干预后来的采集。
 */
function stopVoiceCapture(capture) {
  activeVoiceInputs.delete(capture);
  // 放权时采集器可能还未完成挂接。撤销发送资格后缺少 stop 就直接结束，已实现的 stop 抛错仍交给原清理流程。
  if (typeof capture?.stop !== 'function') return;
  const stopped = capture.stop();
  if (stopped == null) return;
  // 宿主可能重写 console.warn。单独接住日志异常，避免停止失败又产生未处理的拒绝。
  void Promise.resolve(stopped)
    .catch(() => console.warn('[ICP][capture] 语音采集异步停止失败'))
    .catch(() => undefined);
}

/**
 * 收到放权或远端讲话时，先撤销旧麦的发送资格，再调用任何可能重入的宿主方法。
 * 半双工停麦保留采集器供 2045 复用。交给远端时先从本路摘下旧麦，由这里负责最后一次停止。
 * 撤销临时抢权、建立下行、停旧麦各自都可能抛错，必须逐项执行，最后交还首个同步异常。
 */
function withdrawVoiceInput(entry, handover) {
  const capture = entry.capture;
  if (capture) activeVoiceInputs.delete(capture);
  if (handover) entry.capture = null;
  else groupHandovers.delete(entry);
  icpMediaLifecycle.finishMediaCleanup([
    () => entry.connect?.cancelVoiceOpening?.(),
    () => handover?.(),
    () => {
      // 原地停麦期间若同步挂断，挂断流程已归还该实例，不能再次 stop 或触碰新通话。
      if (capture && (handover || entry.capture === capture)) stopVoiceCapture(capture);
    },
  ]);
}

/**
 * 组呼已收到 1006，但媒体还在握手或开麦。1011 与 1012 可能早于正式登记，只有本代连接可以领取。
 * role 为 null 表示无人占权，不生成占位的播放器或采集器。音频格式和首包始终使用原建链参数。
 */
function groupOpening(link, value) {
  let control = openingVoiceControls.get(link);
  if (!control) {
    control = { role: value };
    openingVoiceControls.set(link, control);
  }
  return control;
}

/** 仅更新本页仍在开通的同类型业务。没有 value 是停麦；半双工的 2045 恢复与组呼 1011 分开处理。 */
function changeOpeningVoice(cid, value) {
  const link = icpConnectingMedia.get(cid);
  if (!link || link.closedByRelease || link.busnessType !== 'audio') return false;
  const initial = link.startParam;
  if (initial.rsp === 1006) {
    if (value && value.rsp !== 1011) return false;
    const control = groupOpening(link, initial);
    control.role = value ?? null;
    // 等待授权时已放权，不能等用户关闭权限弹窗才开始接收远端的第一句话。
    // 再次成为讲话人时也可能更新音源，旧授权不能把包送向先前的 SSRC。
    if (!value || value.user !== value.speaker || (value.audio_ssrc ?? initial.audio_ssrc) !== control.ssrc)
      control.interrupt?.();
    return true;
  }
  if ((initial.rsp === 2003 || initial.rsp === 2007) && (!value || value.rsp === 2045)) {
    openingVoiceControls.set(link, { stopped: !value });
    return true;
  }
  return false;
}

(() => {
  // 相同的采集器可能被 2045 再次初始化。错误回调早于 init 结算，只暂存可公开的原因；
  // 是否还属于当前通话必须等原开通或换权检查完成后判断，不能直接在 onError 里通知上级。
  const voiceInitReasons = new WeakMap();

  /** 启动可以同步产生首包。先开放本代发送，若宿主启动抛错则收回并原样抛出。 */
  function startVoiceCapture(capture) {
    activeVoiceInputs.add(capture);
    try {
      capture.start();
    } catch (error) {
      activeVoiceInputs.delete(capture);
      throw error;
    }
  }

  /** 只向本路仍在使用的收包线程发送 RTP。2003、2007 和 1006、1011 都可能在停麦后交回尾包。 */
  function sendVoicePacket(cid, capture, data) {
    if (!activeVoiceInputs.has(capture)) return;
    const entry = _mediaWssMap.get(cid);
    if (entry?.capture === capture && entry.connect?.readyState === 1 && !entry.connect.closedByRelease) {
      entry.connect.send(data);
    }
  }

  /** 采集器构造时也可能报告环境错误，此时实例尚未交付，后续通过 ifEnvironmentOk 确认。 */
  function recordVoiceError(capture, message, error) {
    const reason = captureFailureReason(error, message, '语音采集初始化失败');
    if (capture && voiceInitReasons.has(capture)) voiceInitReasons.set(capture, reason);
    console.error('[voice] 语音采集错误', reason);
  }

  /** 各路仍在原 await 处等待同一个初始化结果，保持设备约束、采样率和旧宿主的同步调用顺序。 */
  function initializeVoiceInput(capture) {
    voiceInitReasons.set(capture, undefined);
    return capture.init({
      video: false,
      audio: getMicAudioConstraintsSafe(
        cloudICP.dispatch.device.audioDevices.length > 0 ? { sampleRate: 8000, channels: 1 } : false,
      ),
      videoConstraints: {
        width: { ideal: cloudICP.dispatch.device.width || 1280 },
        height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
        frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 },
      },
      facingMode: 'user',
    });
  }

  /** 仅由通过代次检查的请求领取原因。旧包装成功可无返回值，实际浏览器环境不支持时也会提前返回。 */
  function finishVoiceInput(capture, initialized, error) {
    const reason = voiceInitReasons.get(capture);
    voiceInitReasons.delete(capture);
    if (capture.ifEnvironmentOk === false) return '浏览器不支持 getUserMedia API';
    if (initialized === false) return reason || captureFailureReason(error, undefined, '语音采集初始化失败');
    return null;
  }
  /** 无人占权时保持 1006 原连接，下一次 1011 仍通过这条连接发送或接收，不能为此重建 WebSocket。 */
  function registerGroup(link, value, player, capture) {
    _mediaWssMap.set(value.cid, {
      cid: value.cid,
      grpid: value.grpid,
      connect: link,
      player,
      capture,
      type: 'audio',
      audioPayload: value.audio,
      audioSsrc: value.audio_ssrc,
      confId: value.confId ? value.confId : 0,
    });
  }

  /** 组呼建链和抢权共用相同的采集设置。每次构造独立闭包，迟到的 onData 永远引用创建它的那只采集器。 */
  function createGroupCapture(cid, audioOutputFormat, ssrcAudio) {
    // 旧包装可在构造阶段报告设备错误，此时实例尚未交付，须保留可读取的空值。
    let capture = null;
    capture = new window.VideoCapture({
      lang: 'zh',
      showToast: false,
      dataFormat: 'YUV',
      audioOutputFormat,
      ssrcAudio,
      debugH264AndPcm: {
        debug: sessionStorage.getItem('isDebug') == 1,
        downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1,
        rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1,
      },
      onError: (message, error) => recordVoiceError(capture, message, error),
      onSuccess: (message) => console.log('操作成功:', message),
      onData: (data) => sendVoicePacket(cid, capture, data),
      preview: false,
      renderConverterYUV: false,
      microphoneDeviceId: cloudICP.config.devInfo?.micId || undefined,
    });
    return capture;
  }

  /** 1006 和 1011 的下行都是 8 kHz 单声道。音量传入 0 到 1 的增益，格式占位和静音缺省由各自入口决定。 */
  function createGroupPlayer(cid, videoFormat, audioVolume, pauseStatus) {
    return new window.MspPlayer({
      showControls: false,
      rtpConfig: { cid },
      videoFormat,
      playerDebug: {
        isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1,
      },
      playerConfig: {
        audioConfig: {
          inputCodec: 'Int16',
          channels: 1,
          sampleRate: 8000,
          flushTime: 20,
          audioVolume,
          deviceId: cloudICP.config.devInfo?.speakerId || undefined,
        },
        playConfig: {
          // 纯音频由页端 WASM 解码，不能因为浏览器没有 VideoDecoder 而中断语音。
          decodeType: true,
          systemType: cloudICP.config.systemType,
        },
        mediaMode: { video: false, audio: true },
      },
      pauseStatus,
    });
  }

  /** 组呼接通。握手或授权期间可多次换权，始终使用同一次 1006 的连接、应答和负载类型。 */
  ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_1006 = async function (_mediaSDKServerWs, value, mspPlayConfig) {
    const control = groupOpening(_mediaSDKServerWs, value);
    while (control.role && control.role.user === control.role.speaker) {
      control.ssrc = control.role.audio_ssrc ?? value.audio_ssrc;
      const capture = createGroupCapture(value.cid, Number(value.audio), control.ssrc);
      if (_mediaSDKServerWs.checkOpening?.(capture) === false) return null;
      // 只打断本次授权的等待，不能取消浏览器的权限弹窗。旧轨道迟到时由采集器的 stop 负责归还。
      let interrupted = false;
      const withdrawn = new Promise((resolve) => {
        control.interrupt = () => {
          interrupted = true;
          resolve(false);
        };
      });
      let initialized = false;
      let failure;
      try {
        initialized = await Promise.race([initializeVoiceInput(capture), withdrawn]);
      } catch (error) {
        failure = error;
      }
      if (_mediaSDKServerWs.checkOpening?.() === false) return null;
      const desc = finishVoiceInput(capture, initialized, failure);
      if (!interrupted && desc) {
        // 同步失败通知也能触发 1011、放权或挂断。通知结束前仍保留撤销入口，不把旧采集登记给新讲话人。
        notifyLocalMediaFailure({ cid: value.cid, desc });
        if (_mediaSDKServerWs.checkOpening?.() === false || _mediaSDKServerWs.closedByRelease) return null;
      }
      delete control.interrupt;
      if (interrupted) {
        // 先移出等待表，避免 stop 重入时再次归还。重新选择本代最新角色，不递归调用宿主包装的公开入口。
        _mediaSDKServerWs.checkOpening?.(null);
        stopVoiceCapture(capture);
        if (_mediaSDKServerWs.checkOpening?.() === false || _mediaSDKServerWs.closedByRelease) return null;
        continue;
      }
      registerGroup(_mediaSDKServerWs, value, null, capture);
      icpMediaLifecycle.bindCaptureSendGate(capture, value.cid, _mediaWssMap);
      // 失败时保留原实例和连接供 2045 显式重试，未获准前既不启动也不发送。
      if (!desc) startVoiceCapture(capture);
      return null;
    }
    if (!control.role) {
      registerGroup(_mediaSDKServerWs, value, null, null);
      return null;
    }
    // 角色变化可以更新音量和暂停状态。建链时的字段与编号不因后到通知缺省而丢失。
    const volume = control.role.audioVolume ?? value.audioVolume;
    const MspPlayer = createGroupPlayer(
      value.cid,
      value.videopttype == '102' ? 'h264' : 'h265',
      volume != null ? Number(volume) / 100 : 0.5,
      control.role.grpPauseStatus ?? value.grpPauseStatus ?? false,
    );
    registerGroup(_mediaSDKServerWs, value, MspPlayer, null);
    return MspPlayer;
  };

  /** 收包入口和停止流程各持有播放器引用。换权必须一并更新，避免向旧播放器交包或在挂断时重复停止。 */
  function setGroupPlayer(entry, player) {
    entry.player = player;
    entry.connect.MspPlayer = player;
    entry.connect.videoPlayers = player ? [player] : [];
  }

  /** 远端取得话权。125 只交给连接的当前播放器，先换引用再重挂订阅，最后归还旧设备。 */
  function receiveGroupSpeaker(entry, value, hasControl) {
    const previous = entry.player;
    let next;
    // 撤销上次授权或构造播放器时，宿主可能同步挂断或再次切换说话人。只准接管原来的连接和角色。
    const current = () => hasControl() && entry.player === previous && !entry.capture;
    withdrawVoiceInput(entry, () => {
      if (!current()) return;
      next = createGroupPlayer(value.cid, 'h264', Number(value.audioVolume) / 100, value.grpPauseStatus);
      if (!current()) {
        next.stop();
        return;
      }
      entry.grpid = value.grpid ?? entry.grpid;
      setGroupPlayer(entry, next);
      // 即使宿主在重挂订阅时抛错，也必须继续停止上一位讲话人的播放器和本地麦克风。
      icpMediaLifecycle.finishMediaCleanup([() => attachVoiceSubscription(entry), () => previous?.stop()]);
    });
    if (next && entry.player === next && hasControl()) cloudICP.dispatch.noplugin.receiveRTPData(value.cid);
  }

  /** 组呼换权，按当前讲话人与既有连接更新发送和播放角色，不重复创建收包线程。 */
  ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_1011 = async function (value) {
    const voiceEntry = _mediaWssMap.get(value.cid);
    if (!voiceEntry) {
      changeOpeningVoice(value.cid, value);
      return;
    }
    if (voiceEntry.connect?.readyState !== 1 || voiceEntry.connect.closedByRelease) return;
    // 同号可能已经转为点呼或视频会议。迟到的组呼换权不能停止另一种业务的设备或覆盖其播放器。
    if (voiceEntry.connect.startParam?.rsp !== 1006) return;
    // 授权检查只覆盖 init 等待期。stop、start 或播放器构造时同步放权，即使仍复用同一个采集器也必须退出。
    const handover = {};
    groupHandovers.set(voiceEntry, handover);
    const hasControl = () =>
      groupHandovers.get(voiceEntry) === handover &&
      _mediaWssMap.get(value.cid) === voiceEntry &&
      !voiceEntry.connect.closedByRelease;
    if (value.user === value['speaker']) {
      voiceEntry.connect.cancelVoiceOpening?.();
      if (!hasControl()) return;
      // 负载类型优先用 1006 的协商结果，数字 0 对应 PCMU，不能按假值回退。1011 显式指定
      // 新的同步源标识 SSRC 时使用该值，省略才回退到 1006，保留既有编号类型和旧默认值 114。
      let payload = voiceEntry.audioPayload;
      if (payload == null || payload === '') payload = value.audio;
      const audioOutputFormat = payload == null || payload === '' ? 114 : Number(payload);
      const ssrcAudio = value.audio_ssrc ?? voiceEntry.audioSsrc;
      const VideoCapture = createGroupCapture(value.cid, audioOutputFormat, ssrcAudio);
      if (!hasControl()) {
        stopVoiceCapture(VideoCapture);
        return;
      }
      // 初始化并开始采集
      const finishOpening = icpMediaLifecycle.observeVoiceOpening(voiceEntry, VideoCapture, true);
      let initialized = false;
      let failure;
      try {
        initialized = await initializeVoiceInput(VideoCapture);
      } catch (error) {
        failure = error;
      }
      if (!finishOpening(_mediaWssMap.get(value.cid))) return;
      const desc = finishVoiceInput(VideoCapture, initialized, failure);
      if (desc) {
        // 临时采集器尚未接管话权。失败时保留原来的下行和已有上行，不停用仍能工作的播放器。
        stopVoiceCapture(VideoCapture);
        if (hasControl()) {
          notifyLocalMediaFailure({ cid: value.cid, desc });
        }
        return;
      }
      const previous = voiceEntry.capture;
      voiceEntry.capture = VideoCapture;
      if (previous) stopVoiceCapture(previous);
      // 停止、启动都可同步触发挂断或远端换权。新实例已登记，重入者会归还它，不得继续写回旧状态。
      if (!hasControl() || voiceEntry.capture !== VideoCapture) return;
      icpMediaLifecycle.bindCaptureSendGate(VideoCapture, value.cid, _mediaWssMap);
      if (!hasControl() || voiceEntry.capture !== VideoCapture) return;
      startVoiceCapture(VideoCapture);
      if (!hasControl() || voiceEntry.capture !== VideoCapture) return;
      const oldPlayer = voiceEntry.player;
      setGroupPlayer(voiceEntry, null);
      oldPlayer?.stop();
    } else {
      receiveGroupSpeaker(voiceEntry, value, hasControl);
    }
  };

  /** 点呼或语音会议接通。按方向登记播放器和麦克风，保留原推送回调与参数。 */
  ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_2003_2007 = async function (_mediaSDKServerWs, value, mspPlayConfig) {
    let MspPlayer;
    let VideoCapture = null;

    VideoCapture = new window.VideoCapture({
      // 设置语言为中文
      lang: 'zh',
      showToast: false,
      // 设置数据格式（可选 YUV 或 H264）
      dataFormat: 'YUV',
      audioSourceType: value.iAudioSourceType ? value.iAudioSourceType : 'mic',
      audioSourceContent: value.audioSourceContent ? value.audioSourceContent : null,
      audioOutputFormat: Number(value['audio']),
      ssrcAudio: value['audio_ssrc'],
      debugH264AndPcm: {
        debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
        downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
        rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false,
      },
      // 处理错误
      onError: (message, error) => {
        recordVoiceError(VideoCapture, message, error);
      },
      // 处理成功
      onSuccess: (message) => {
        console.log('操作成功:', message);
        if (sessionStorage.getItem('isLog')) {
          VideoCapture.setWasmLog(101, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
          VideoCapture.setWasmLog(102, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
        }
      },
      // 下行播放器可以先于授权开通。发送资格只能由本次成功启动的采集器取得。
      onData: (data) => sendVoicePacket(value.cid, VideoCapture, data),
      preview: false,
      renderConverterYUV: false,
      microphoneDeviceId: cloudICP.config['devInfo']?.micId ? cloudICP.config['devInfo']?.micId : undefined,
    });

    // 先初始化 MspPlayer（同步构造，下行播放立即可用），再异步 init 采集：
    // 否则 MspPlayer 要等 getUserMedia+wasm（Firefox 冷启动 3~6 秒）才创建，
    // 期间到达的下行音频 RTP 全被丢弃 → 接通后无声/断续
    MspPlayer = new window.MspPlayer({
      showControls: false, // 传入参数决定是否显示播放控制栏
      audioSourceType: value.iAudioSourceType ? value.iAudioSourceType : 'mic',
      rtpConfig: { cid: value['cid'] },
      videoFormat: value['videopttype'] == '102' ? 'h264' : 'h265', // h264 或 h265，目前仅支持这两个
      playerDebug: {
        isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false,
      },
      playerConfig: {
        audioConfig: {
          inputCodec: 'Int16',
          channels: 1,
          sampleRate: 8000,
          flushTime: 20,
          audioVolume: 0.5,
          deviceId: cloudICP.config['devInfo']?.speakerId ? cloudICP.config['devInfo']?.speakerId : undefined,
        },
        playConfig: {
          decodeType: true, // 纯音频固定 wasm：缺省会被 MspPlayer 按 webcodecs 探测，无 VideoDecoder 的浏览器会抛错
          systemType: cloudICP.config.systemType,
        },
        mediaMode: {
          video: false,
          audio: true,
        },
      },
    });

    const wssObj = {
      cid: value['cid'],
      connect: _mediaSDKServerWs,
      player: MspPlayer,
      capture: VideoCapture,
      type: 'audio',
      confId: value.confId ? value.confId : 0,
    };
    _mediaWssMap.set(value['cid'], wssObj);

    icpMediaLifecycle.bindCaptureSendGate(VideoCapture, value['cid'], _mediaWssMap);

    // 半双工可能在握手前就已失去话权。保留可被 2045 重用的采集器和正常下行，不发起已经过期的开麦。
    if (openingVoiceControls.get(_mediaSDKServerWs)?.stopped) return MspPlayer;

    // 采集初始化后置异步：先返回 player 让下行链路立即可用，
    // getUserMedia（Firefox 冷启动 3.5s）不阻塞下行播放与事件回调
    (async () => {
      try {
        const finishOpening = icpMediaLifecycle.observeVoiceOpening(wssObj, VideoCapture, false);
        let initialized = false;
        let failure;
        try {
          initialized = await initializeVoiceInput(VideoCapture);
        } catch (error) {
          failure = error;
        }
        if (!finishOpening(_mediaWssMap.get(value.cid))) return;
        const desc = finishVoiceInput(VideoCapture, initialized, failure);
        // 下行已交给连接，只阻止失败的上行启动。保留同一采集器供下一次 2045 显式重试。
        if (desc) {
          notifyLocalMediaFailure({ cid: value.cid, desc });
          return;
        }
        startVoiceCapture(VideoCapture);
      } catch (e) {
        console.error('[hanndleData_2003_2007] 语音采集启动异常', e?.name);
      }
    })();

    return MspPlayer;
  };

  /** 按半双工恢复指令重新申请语音输入，旧通道的设备回调不得接管同号的视频采集。 */
  ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_2045 = async function (value) {
    const voiceEntry = _mediaWssMap.get(value.cid);
    if (!voiceEntry) {
      changeOpeningVoice(value.cid, value);
      return;
    }
    const { capture, connect } = voiceEntry;
    if (voiceEntry.type !== 'audio' || !capture || connect?.readyState !== 1 || connect.closedByRelease) return;
    // 旧包装也会在组呼失败后用 2045 重试。由本次明确的重开接管，不能让尚未退出的 1011 再启动一次。
    groupHandovers.delete(voiceEntry);
    const finishOpening = icpMediaLifecycle.observeVoiceOpening(voiceEntry, capture, false);
    let initialized = false;
    let failure;
    try {
      initialized = await initializeVoiceInput(capture);
    } catch (error) {
      failure = error;
    }
    if (!finishOpening(_mediaWssMap.get(value.cid))) return;
    const desc = finishVoiceInput(capture, initialized, failure);
    // 2045 在原采集器上操作，失败后的轨道和编码回滚由 init 自己负责，不能关掉下一次重开的资源。
    if (desc) {
      notifyLocalMediaFailure({ cid: value.cid, desc });
      return;
    }
    startVoiceCapture(capture);
  };
})();
