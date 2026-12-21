/** 语音点呼、组呼、换权与复用采集器。任何异步开麦先记录本代，迟到的上行数据不得交给同号新通话。 */
(() => {
  /** 组呼接通。讲话人只创建上行采集时可合法返回空播放器，连接必须继续保留给后续换权。 */
  ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_1006 = async function (_mediaSDKServerWs, value, mspPlayConfig) {
    let MspPlayer = null;
    let VideoCapture = null;

    if (value.user === value['speaker']) {
      VideoCapture = new window.VideoCapture({
        // 设置语言为中文
        lang: 'zh',
        showToast: false,
        // 设置数据格式（可选 YUV 或 H264）
        dataFormat: 'YUV',
        audioOutputFormat: Number(value['audio']),
        ssrcAudio: value['audio_ssrc'],
        debugH264AndPcm: {
          debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
          downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
          rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false,
        },
        // 处理错误
        onError: (message, error) => {
          console.error('采集错误:', message, error);
        },
        // 处理成功
        onSuccess: (message) => {
          console.log('操作成功:', message);
        },
        // 处理媒体数据
        onData: (videoData) => {
          if (_mediaWssMap.get(value.cid)?.capture !== VideoCapture) return;
          if (_mediaWssMap.has(value['cid']) && _mediaWssMap.get(value['cid'])?.connect?.readyState === 1) {
            _mediaWssMap.get(value['cid'])['connect'].send(videoData);
          }
        },
        preview: false,
        renderConverterYUV: false,
        microphoneDeviceId: cloudICP.config['devInfo']?.micId ? cloudICP.config['devInfo']?.micId : undefined,
      });
      // 初始化并开始采集
      if (_mediaSDKServerWs.checkOpening?.(VideoCapture) === false) return null;
      await VideoCapture.init({
        video: false,
        audio: getMicAudioConstraintsSafe(
          cloudICP.dispatch.device.audioDevices.length > 0
            ? {
                sampleRate: 8000,
                channels: 1,
              }
            : false,
        ),
        videoConstraints: {
          width: { ideal: cloudICP.dispatch.device.width || 1280 },
          height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
          frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 },
        },
        facingMode: 'user', // 使用前置摄像头
      });

      if (_mediaSDKServerWs.checkOpening?.() === false) return null;
      const wssObj = {
        cid: value['cid'],
        grpid: value['grpid'],
        connect: _mediaSDKServerWs,
        player: null,
        capture: VideoCapture,
        type: 'audio',
        // 记录 1006 建链时协商的音频格式与 ssrc，供后续 1011 抢权时复用（BDC 通道按此建立，不能变）
        audioPayload: value['audio'],
        audioSsrc: value['audio_ssrc'],
        confId: value.confId ? value.confId : 0,
      };
      _mediaWssMap.set(value['cid'], wssObj);
      // 静默生产端门控 + 入 map 后再启动：通道不可发时不编码、断连时 onclose 可停止计时器
      icpMediaLifecycle.bindCaptureSendGate(VideoCapture, value['cid'], _mediaWssMap);
      VideoCapture.start();
    } else {
      // 初始化 MspPlayer
      MspPlayer = new window.MspPlayer({
        showControls: false, // 传入参数决定是否显示播放控制栏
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
            audioVolume: undefined != value.audioVolume ? Number(value.audioVolume) / 100 : 0.5,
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
        pauseStatus: undefined != value.grpPauseStatus ? value.grpPauseStatus : false,
      });
      const wssObj = {
        cid: value['cid'],
        grpid: value.grpid,
        connect: _mediaSDKServerWs,
        player: MspPlayer,
        capture: null,
        type: 'audio',
        // 记录 1006 建链时协商的音频格式与 ssrc，供后续 1011 抢权时复用（BDC 通道按此建立，不能变）
        audioPayload: value['audio'],
        audioSsrc: value['audio_ssrc'],
        confId: value.confId ? value.confId : 0,
      };
      _mediaWssMap.set(value['cid'], wssObj);
    }
    return MspPlayer;
  };

  /** 组呼换权，按当前讲话人与既有连接更新发送和播放角色，不重复创建收包线程。 */
  ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_1011 = async function (value) {
    let MspPlayer;
    let VideoCapture = null;

    const voiceEntry = _mediaWssMap.get(value.cid);
    if (voiceEntry?.connect?.readyState !== 1 || voiceEntry.connect.closedByRelease) return;
    voiceEntry.connect.cancelVoiceOpening?.();
    if (value.user === value['speaker']) {
      // 组呼语音流的编码格式与 ssrc 必须沿用 1006 建链时协商的值（BDC 通道按 1006 的 audio/audio_ssrc 建立），
      // 1011 抢权只是切换讲话人，不能改用其他格式；否则对端会听到均匀间隔的杂音。
      const prevObj = _mediaWssMap.has(value['cid']) ? _mediaWssMap.get(value['cid']) : null;
      let audioOutputFormat = 114;
      if (prevObj && undefined != prevObj['audioPayload'] && '' !== prevObj['audioPayload']) {
        audioOutputFormat = Number(prevObj['audioPayload']);
      } else if (undefined != value['audio'] && '' !== value['audio']) {
        audioOutputFormat = Number(value['audio']);
      }
      let ssrcAudio =
        undefined != value['audio_ssrc'] ? value['audio_ssrc'] : prevObj ? prevObj['audioSsrc'] : undefined;
      console.log(
        '[hanndleData_1011] snatch audio format:',
        audioOutputFormat,
        ', ssrc:',
        ssrcAudio,
        ', 1006 audio:',
        prevObj ? prevObj['audioPayload'] : undefined,
        ', 1011 audio:',
        value['audio'],
      );
      VideoCapture = new window.VideoCapture({
        // 设置语言为中文
        lang: 'zh',
        showToast: false,
        // 设置数据格式（可选 YUV 或 H264）
        dataFormat: 'YUV',
        audioOutputFormat: audioOutputFormat,
        ssrcAudio: ssrcAudio,
        debugH264AndPcm: {
          debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
          downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
          rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false,
        },
        // 处理错误
        onError: (message, error) => {
          console.error('采集错误:', message, error);
        },
        // 处理成功
        onSuccess: (message) => {
          console.log('操作成功:', message);
        },
        // 处理媒体数据
        onData: (videoData) => {
          if (_mediaWssMap.get(value.cid)?.capture !== VideoCapture) return;
          if (_mediaWssMap.has(value.cid) && _mediaWssMap.get(value.cid)?.connect?.readyState === 1) {
            _mediaWssMap.get(value.cid)['connect'].send(videoData);
          }
        },
        preview: false,
        renderConverterYUV: false,
        microphoneDeviceId: cloudICP.config['devInfo']?.micId ? cloudICP.config['devInfo']?.micId : undefined,
      });
      // 初始化并开始采集
      const finishOpening = icpMediaLifecycle.observeVoiceOpening(voiceEntry, VideoCapture, true);
      try {
        await VideoCapture.init({
          video: false,
          audio: getMicAudioConstraintsSafe(
            cloudICP.dispatch.device.audioDevices.length > 0
              ? {
                  sampleRate: 8000,
                  channels: 1,
                }
              : false,
          ),
          videoConstraints: {
            width: { ideal: cloudICP.dispatch.device.width || 1280 },
            height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
            frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 },
          },
          facingMode: 'user', // 使用前置摄像头
        });
      } catch (error) {
        finishOpening(undefined);
        throw error;
      }
      if (!finishOpening(_mediaWssMap.get(value.cid))) return;
      if (_mediaWssMap.has(value['cid'])) {
        let obj = _mediaWssMap.get(value['cid']);
        obj['capture']?.stop();
        obj['capture'] = VideoCapture;
        icpMediaLifecycle.bindCaptureSendGate(VideoCapture, value['cid'], _mediaWssMap);
        VideoCapture.start();
        obj['player']?.stop();
        obj['player'] = null;
        // 本端抢权讲话：断开下行播放器引用，避免后续 RTP 仍被推给已停止的播放器
        if (obj['connect']) {
          obj['connect'].MspPlayer = null;
        }
      }
    } else {
      // 初始化 MspPlayer
      MspPlayer = new window.MspPlayer({
        showControls: false, // 传入参数决定是否显示播放控制栏
        rtpConfig: { cid: value.cid },
        videoFormat: 'h264', // h264 或 h265，目前仅支持这两个
        playerDebug: {
          isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false,
        },
        playerConfig: {
          audioConfig: {
            inputCodec: 'Int16',
            channels: 1,
            sampleRate: 8000,
            flushTime: 20,
            audioVolume: Number(value.audioVolume) / 100,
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
        pauseStatus: value.grpPauseStatus,
      });
      if (_mediaWssMap.has(value.cid)) {
        let obj = _mediaWssMap.get(value.cid);
        obj['player']?.stop();
        obj['player'] = MspPlayer;
        obj['grpid'] = value['grpid'];
        obj['capture']?.stop();
        obj['capture'] = null;
        // 关键：下行音频 RTP 由 rtp.handle.worker 以 ONLY_AUDIO_RTP_PACKET 回传页面，
        // 而页面分发只认 connect.MspPlayer（见 buildWebsocketCon 的 onmessage）。
        // 组呼抢权(1011 远端讲话)时此前未挂接，导致 RTP 被直接丢弃、调度台听不到对端声音。
        if (obj['connect']) {
          obj['connect'].MspPlayer = MspPlayer;
        }
        cloudICP.dispatch.noplugin.receiveRTPData(value.cid);
      }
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
        console.error('采集错误:', message, error);
      },
      // 处理成功
      onSuccess: (message) => {
        console.log('操作成功:', message);
        if (sessionStorage.getItem('isLog')) {
          VideoCapture.setWasmLog(101, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
          VideoCapture.setWasmLog(102, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
        }
      },
      // 处理媒体数据
      onData: (videoData) => {
        if (_mediaWssMap.get(value.cid)?.capture !== VideoCapture) return;
        if (_mediaWssMap.has(value['cid']) && _mediaWssMap.get(value['cid'])?.connect?.readyState === 1) {
          _mediaWssMap.get(value['cid'])['connect'].send(videoData);
        }
      },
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

    // 采集初始化后置异步：先返回 player 让下行链路立即可用，
    // getUserMedia（Firefox 冷启动 3.5s）不阻塞下行播放与事件回调
    (async () => {
      try {
        const finishOpening = icpMediaLifecycle.observeVoiceOpening(wssObj, VideoCapture, false);
        try {
          await VideoCapture.init({
            video: false,
            audio: getMicAudioConstraintsSafe(
              cloudICP.dispatch.device.audioDevices.length > 0
                ? {
                    sampleRate: 8000,
                    channels: 1,
                  }
                : false,
            ),
            videoConstraints: {
              width: { ideal: cloudICP.dispatch.device.width || 1280 },
              height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
              frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 },
            },
            facingMode: 'user', // 使用前置摄像头
          });
        } catch (error) {
          finishOpening(undefined);
          throw error;
        }
        if (!finishOpening(_mediaWssMap.get(value.cid))) return;
        VideoCapture.start();
      } catch (e) {
        console.error('[hanndleData_2003_2007] VideoCapture.init failed:', e);
      }
    })();

    return MspPlayer;
  };

  /** 按会话指令暂停或恢复输入，旧通道的设备回调不得接管新一代采集。 */
  ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_2045 = async function (value) {
    if (_mediaWssMap.has(value['cid'])) {
      const voiceEntry = _mediaWssMap.get(value.cid);
      if (!voiceEntry.capture || voiceEntry.connect?.readyState !== 1 || voiceEntry.connect.closedByRelease) return;
      let VideoCapture = _mediaWssMap.get(value['cid'])['capture'];

      // 重新初始化采集器
      const finishOpening = icpMediaLifecycle.observeVoiceOpening(voiceEntry, VideoCapture, false);
      try {
        await VideoCapture.init({
          video: false,
          audio: getMicAudioConstraintsSafe(
            cloudICP.dispatch.device.audioDevices.length > 0
              ? {
                  sampleRate: 8000,
                  channels: 1,
                }
              : false,
          ),
          videoConstraints: {
            width: { ideal: cloudICP.dispatch.device.width || 1280 },
            height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
            frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 },
          },
          facingMode: 'user',
        });

        // 再启动采集
      } catch (error) {
        finishOpening(undefined);
        throw error;
      }
      if (!finishOpening(_mediaWssMap.get(value.cid))) return;
      VideoCapture.start();
    }
  };
})();
