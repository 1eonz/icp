/** 视频点呼与会议的媒体建立。等待容器、申请采集、登记媒体和交出预览分开判断，异步返回必须仍属于本次连接。 */
/**
 * 视频点呼、监控和会议按原操作选择上下行。连接持有预览、采集器和播放器，配置对象同时交给解码线程。
 * 设备、容器或解码能力异步返回时先核对本代连接，已取消的请求返回 null。
 */
ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_3003_3006 = async function (_mediaSDKServerWs, value, mspPlayConfig) {
  let VideoCapture = null;
  let captureContainerID = null;
  var callStatusMgr = value.callStatusMgr;
  var call = value.call;
  var windowInfos = value.windowInfos;
  let playerContainerID = null;
  var opt = windowInfos.opt;
  // 确定本端和对端的窗口的大小
  const { width, height } = cloudICP.dispatch.noplugin.getFmt(value['fmt']);

  if (opt == undefined || '3003' == value.rsp.toString()) {
    playerContainerID = windowInfos['playerContainerID'];
    // 容器可能晚于媒体面建连才渲染（首次登录后偶现），最多等 3 秒；等不到则通知上层并终止本路媒体面
    _mediaSDKServerWs.checkOpening?.(undefined, 'wait');
    const found = await cloudICP.dispatch.noplugin.waitForDom(playerContainerID);
    if (!checkRecoveryContainer(_mediaSDKServerWs)) return null;
    if (!found) {
      cloudICP.dispatch.util.log(undefined, {
        logLevel: 'error',
        logMsg:
          'cid=' + value['cid'] + ' playerContainerID dom not found in 3000ms, playerContainerID=' + playerContainerID,
      });
      const retEvent = {
        eventName: 'onMediaNotify',
        rsp: '-1',
        value: {
          cid: value['cid'],
          playerContainerID: playerContainerID,
          desc: 'playerContainerID dom not found in 3000ms',
        },
      };
      try {
        if (-1 !== cloudICP.config['mode'].indexOf('explore_more') && typeof funcMap[mediadataFuncId] === 'function') {
          funcMap[mediadataFuncId](retEvent);
        } else {
          // EVENT_LIST 只在 SharedWorker 内存在，页面未注册媒体数据回调时不能直接取其属性，否则通知会因抛异常而丢失
          const onMediaNotify = cloudICP.dispatch.event?.EVENT_LIST?.['MSPNotify']?.['onMediaNotify'];
          if (typeof onMediaNotify === 'function') {
            onMediaNotify(retEvent);
          } else {
            console.error(
              '[hanndleData_3003_3006] no onMediaNotify handler registered, notify dropped, cid=' + value['cid'],
            );
          }
        }
      } catch (error) {
        console.error('[hanndleData_3003_3006] onMediaNotify callback error:', error);
      }
      return null;
    }
    // 等待容器期间媒体 websocket 可能已断开（onclose/onerror 会把 readyState 置 0）：不再创建采集和播放器
    if (_mediaSDKServerWs.readyState !== 1) {
      cloudICP.dispatch.util.log(undefined, {
        logLevel: 'error',
        logMsg: 'cid=' + value['cid'] + ' media websocket closed while waiting playerContainerID dom.',
      });
      return null;
    }
  }
  // 视频点呼
  if (call && (call.callType == callStatusMgr.VIDEO || call.callType == callStatusMgr.VIDEOCONF)) {
    // 创建容器
    if (opt == undefined || '3003' == value.rsp.toString()) {
      const created = !document.getElementById('captureContainer_' + playerContainerID);
      captureContainerID = cloudICP.dispatch.noplugin.createDom(playerContainerID);
      icpMediaLifecycle.claimPreview(
        _mediaSDKServerWs,
        document.getElementById(playerContainerID),
        document.getElementById(captureContainerID),
        created,
      );
      if (_mediaSDKServerWs.checkOpening?.(undefined, 'wait') === false) return null;
    }
    console.log('创建播放器时间戳:\t', Date.now());
    VideoCapture = new window.VideoCapture({
      // 设置语言为中文
      lang: 'zh',
      showToast: false,
      // 设置数据格式（可选 YUV 或 H264），浏览器不支持 WebCodecs 时自动回退 YUV 软编码
      dataFormat: cloudICP.dispatch.noplugin.getUploadEncodeFormat(),
      audioOutputFormat: Number(value['audio']),
      ssrcVideo: value['video_ssrc'],
      ssrcAudio: value['audio_ssrc'],
      debugH264AndPcm: {
        debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
        containerBox: null,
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
          VideoCapture.setWasmLog(102, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
          VideoCapture.setWasmLog(103, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
        }
      },
      // 处理媒体数据
      onData: (videoData) => {
        if (_mediaWssMap.get(value.cid)?.capture !== VideoCapture) return;
        //   判断连接是否建立，建立的话发送rtp
        if (_mediaWssMap.has(value['cid']) && _mediaWssMap.get(value['cid'])?.connect?.readyState === 1) {
          _mediaWssMap.get(value['cid'])['connect'].send(videoData);
        }
      },
      previewElement: captureContainerID,
      videoConfLocalWindow: call.callType == callStatusMgr.VIDEOCONF ? cloudICP.config['videoConfLocalWindow'] : true,
      preview: true,
      renderConverterYUV: false,
      microphoneDeviceId: cloudICP.config['devInfo']?.micId ? cloudICP.config['devInfo']?.micId : undefined,
    });

    // 静默生产端门控：通道可发送才编码静默音/帧（真实音视频编码路径不受影响）
    if (_mediaSDKServerWs.checkOpening?.(VideoCapture, 'wait') === false) return null;
    icpMediaLifecycle.bindCaptureSendGate(VideoCapture, value['cid'], _mediaWssMap);
    // 初始化并开始采集
    if (_mediaSDKServerWs.checkOpening?.() === false) return null;
    await VideoCapture.init({
      // 无摄像头设备时可通过 cloudICP.config.enableFakeCamera=true 声明外部注入了虚拟视频源（demo 模拟摄像头）
      video:
        opt == 'audioAccept'
          ? false
          : cloudICP.dispatch.device.videoDevices.length > 0 || cloudICP.config['enableFakeCamera'] === true,
      // 业务需要视频（非 audioAccept）：无摄像头时由静默帧保活
      silentVideo: opt !== 'audioAccept',
      audio: getMicAudioConstraintsSafe(
        cloudICP.dispatch.device.audioDevices.length > 0
          ? {
              sampleRate: 8000,
              channels: 1,
            }
          : false,
      ),
      videoConstraints: {
        width: width > cloudICP.dispatch.device.width ? cloudICP.dispatch.device.width : width,
        height: height > cloudICP.dispatch.device.height ? (cloudICP.dispatch.device.width * 9) / 16 : height,
        frameRate: { ideal: cloudICP.dispatch.device.frameRate || 25 },
      },
      facingMode: 'user', // 使用前置摄像头
    });

    if (_mediaSDKServerWs.checkOpening?.() === false) return null;
    VideoCapture.start();
  }
  // 初始化 MspPlayer
  mspPlayConfig.containerBox = playerContainerID;
  mspPlayConfig.canvasWidth = width;
  mspPlayConfig.canvasHeight = height;
  mspPlayConfig.showControls = false; // 传入参数决定是否显示播放控制栏
  mspPlayConfig.rtpConfig = { cid: value['cid'] };
  mspPlayConfig.videoFormat = value['videopttype'] == '102' ? 'h264' : 'h265'; // h264 或 h265，目前仅支持这两个
  mspPlayConfig.videoPtType = parseInt(value['videopttype']);
  // 业务未在 windowInfo 里指定画面适配模式时（如选看会议多画面），回退到全局配置，与视频监控、视频点呼的取值方式一致
  const windowVideoResizeMode = value.windowInfos ? value.windowInfos['videoResizeMode'] : undefined;
  mspPlayConfig.videoResizeMode = parseInt(
    undefined !== windowVideoResizeMode ? windowVideoResizeMode : cloudICP.config['videoResizeMode'],
  );
  mspPlayConfig.playerDebug = {
    isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false,
  };
  mspPlayConfig.demo_wssflow_enable = cloudICP.config['demo_wssflow_enable'];
  // 音视频通道的音频 RTP 由解码 worker 解码为 PCM 后回传，播放器不在主线程加载 wasm
  mspPlayConfig.audioDecodedInWorker = !!(_mediaSDKServerWs && _mediaSDKServerWs.busnessType === 'audioAndVideo');
  mspPlayConfig.playerConfig = {
    audioConfig: {
      inputCodec: 'Int16',
      channels: 1,
      sampleRate: 8000,
      flushTime: 20,
      audioVolume: 0.5,
      deviceId: cloudICP.config['devInfo']?.speakerId ? cloudICP.config['devInfo']?.speakerId : undefined,
    },
    playConfig: {
      decodeType: resolveDecodeType(cloudICP.config.decodeType),
      systemType: cloudICP.config.systemType,
    },
    mediaMode: {
      video: opt == 'audioAccept' ? false : true,
      audio: true,
    },
  };
  // 浏览器不支持 webcodecs 时回退 wasm 解码
  if (_mediaSDKServerWs.checkOpening?.(undefined, 'wait') === false) return null;
  await cloudICP.dispatch.noplugin.checkVideoDecodeSupport(mspPlayConfig);
  // 解码探测也是异步等待。只有仍持有原节点的监控才可构造播放器，避免覆盖新使用者的画布。
  if (!checkRecoveryContainer(_mediaSDKServerWs)) return null;
  if (_mediaSDKServerWs.checkOpening?.(undefined, 'commit') === false) return null;
  const MspPlayer = new window.MspPlayer(mspPlayConfig);
  // 历史构造器在容器不合规时会返回 Error。检查能力也能识别其它窗口构造的错误对象，
  // 无需修改公开构造器或禁止 audioAccept 的无画面模式。返回 null 交给开通等待表归还采集和线程。
  if (typeof MspPlayer.mount !== 'function' || typeof MspPlayer.stop !== 'function') {
    MspPlayer.stop?.();
    cloudICP.util.log(undefined, { logLevel: 'error', logMsg: 'video player creation failed before registration.' });
    return null;
  }
  // 宿主可以包装构造器并在构造期间同步重开。此时旧结果不再写回同号通话表。
  if (_mediaSDKServerWs.checkOpening?.(undefined, 'commit') === false) {
    MspPlayer.stop();
    return null;
  }
  delete mspPlayConfig.containerBox;
  mspPlayConfig.decodeMode = MspPlayer.decodeMode;
  mspPlayConfig.useWebcodecs = MspPlayer.useWebcodecs;
  const wssObj = {
    cid: value['cid'],
    connect: _mediaSDKServerWs,
    player: MspPlayer,
    capture: VideoCapture,
    type: 'audioAndVideo',
    playerContainerID: playerContainerID,
    confId: value.confId ? value.confId : 0,
    isVideoDial: value.isVideoDial ? value.isVideoDial : 0,
  };
  registerOpeningVideo(wssObj);
  // 保留旧经典脚本向 window 写入最近视频点呼 cid 的可观察行为。
  window.recvVideoDialCid = value.cid;
  return MspPlayer;
};
