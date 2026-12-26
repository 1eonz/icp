/** 视频点呼与会议的媒体建立。等待容器、申请采集、登记媒体和交出预览分开判断，异步返回必须仍属于本次连接。 */

/**
 * 3003 和 3006 都能开通会议，需按共享线程给出的通话类型判断，不能靠操作号或会议号猜测。
 * 多窗口旧包在会议窗口未指定时由播放器保持比例。若继承全局的 1，16:9 合成图会被拉满非等比容器。
 * 窗口显式值（含数字 0 和字符串 '1'）仍最优先，其它业务沿用全局回退，不改写上级入参。
 */
function resolveVideoResizeMode(value) {
  const mode = value.windowInfos?.videoResizeMode;
  if (mode !== undefined) return parseInt(mode);
  const conference = value.callStatusMgr?.VIDEOCONF;
  if (cloudICP.config.mode === 'explore_more' && conference != null && value.call?.callType == conference) return 0;
  return parseInt(cloudICP.config.videoResizeMode);
}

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
      // 和语音采集、解码耗尽共用同一页面出口，保留原失败说明、窗口字段及同步调用时机。
      notifyLocalMediaFailure({
        cid: value['cid'],
        playerContainerID,
        desc: 'playerContainerID dom not found in 3000ms',
      });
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
    // 内置采集器在 init 结算前调用 onError。仅保留本次可公开的原因，等确认连接仍有效再通知。
    let captureFailure = '视频采集初始化失败';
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
      // 运行中也可能报告设备错误。不能由此直接推断初始化失败或释放下行播放器。
      onError: (message, error) => {
        captureFailure = captureFailureReason(error, message, '视频采集初始化失败');
        console.error('采集错误:', captureFailure);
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
    const initialized = await VideoCapture.init({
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
    // 内置 init 明确失败或浏览器不支持时保留下行；旧包装成功时可不返回值，抛错仍交给原开通回滚。
    if (initialized === false || VideoCapture.ifEnvironmentOk === false) {
      const desc = VideoCapture.ifEnvironmentOk === false ? '浏览器不支持 getUserMedia API' : captureFailure;
      const notice = { cid: value.cid, desc };
      if (playerContainerID != null) notice.playerContainerID = playerContainerID;
      notifyLocalMediaFailure(notice);
      // 上级可同步挂断或重用同号。此时不能再为旧通话申请解码器或挂载画布。
      if (_mediaSDKServerWs.checkOpening?.() === false || _mediaSDKServerWs.closedByRelease) return null;
    } else {
      VideoCapture.start();
    }
  }
  // 初始化 MspPlayer
  mspPlayConfig.containerBox = playerContainerID;
  mspPlayConfig.canvasWidth = width;
  mspPlayConfig.canvasHeight = height;
  mspPlayConfig.showControls = false; // 传入参数决定是否显示播放控制栏
  mspPlayConfig.rtpConfig = { cid: value['cid'] };
  mspPlayConfig.videoFormat = value['videopttype'] == '102' ? 'h264' : 'h265'; // h264 或 h265，目前仅支持这两个
  mspPlayConfig.videoPtType = parseInt(value['videopttype']);
  mspPlayConfig.videoResizeMode = resolveVideoResizeMode(value);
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
