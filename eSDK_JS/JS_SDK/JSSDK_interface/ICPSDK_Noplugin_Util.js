
/**
 * initFuncMap: Statically fill some functions in the funcMap table to execute media-plane operation requests in multiple windows.
 * @param {Object} param {
 * }
 */
ICP_Dispatch_Util.prototype.initFuncMap = function() {	
    funcMap[FUNCID_ENUM.SCANVIDEO] = cloudICP.dispatch.util.scanVideo;
    funcMap[FUNCID_ENUM.GETDECIVEDETAIL] = cloudICP.dispatch.util.getDeciveDetail;
    funcMap[FUNCID_ENUM.CHECKVIDEODECODESUPPORT] = cloudICP.dispatch.util.checkVideoDecodeSupport;
    funcMap[FUNCID_ENUM.PAUSEMONITORVIDEO] = cloudICP.dispatch.util.pauseMonitorVideo;
    funcMap[FUNCID_ENUM.BUILDWEBSOCKETCON] = cloudICP.dispatch.util.buildWebsocketCon;
    funcMap[FUNCID_ENUM.RECEIVERTPDATA] = cloudICP.dispatch.util.receiveRTPData;
    funcMap[FUNCID_ENUM.CLOSEMSPPLAYERANDDOM] = cloudICP.dispatch.util.closeMspPlayerAndDom;
    funcMap[FUNCID_ENUM.CREATEDOM] = cloudICP.dispatch.util.createDom;
    funcMap[FUNCID_ENUM.CREATERTP] = cloudICP.dispatch.util.createRtp;
    funcMap[FUNCID_ENUM.PLAYRINGTONE] = cloudICP.dispatch.util.playRingtone;
    funcMap[FUNCID_ENUM.CLOSERINGTONE] = cloudICP.dispatch.util.closeRingtone;
    funcMap[FUNCID_ENUM.SETSTONEVOLUME] = cloudICP.dispatch.util.setStoneVolume;
    funcMap[FUNCID_ENUM.GETFMT] = cloudICP.dispatch.util.getFmt;  
    funcMap[FUNCID_ENUM.STARTMEDIA] = cloudICP.dispatch.util.startMedia; 
    funcMap[FUNCID_ENUM.GETSESSIONID] = cloudICP.dispatch.util.getSessionID; 
    funcMap[FUNCID_ENUM.STOPALLRINGANDCLOSECONNECTIONS] = cloudICP.dispatch.noplugin.stopAllRingingAndCloseConnections_wrequst;
    funcMap[FUNCID_ENUM.GETAUDIODEVICELIST] = cloudICP.dispatch.noplugin.getAudioDeviceList_wrequst;
    funcMap[FUNCID_ENUM.GETSOUNDDEVICE] = cloudICP.dispatch.util.getSoundDevice_wrequst;
    funcMap[FUNCID_ENUM.GETVOLUME] = cloudICP.dispatch.util.getVolume_wrequst;
    funcMap[FUNCID_ENUM.SETVOLUME] = cloudICP.dispatch.util.setVolume_wrequst;
    funcMap[FUNCID_ENUM.SETRINGVOLUME] = cloudICP.dispatch.util.setRingVolume_wrequst;
    funcMap[FUNCID_ENUM.MUTESPEAKER] = cloudICP.dispatch.util.muteSpeaker_wrequst;
    funcMap[FUNCID_ENUM.UNMUTESPEAKER] = cloudICP.dispatch.util.unmuteSpeaker_wrequst;
    funcMap[FUNCID_ENUM.MUTEGROUP] = cloudICP.dispatch.util.muteGroup_wrequst;
    funcMap[FUNCID_ENUM.UNMUTEGROUP] = cloudICP.dispatch.util.unmuteGroup_wrequst;
    funcMap[FUNCID_ENUM.SETGROUPVOLUME] = cloudICP.dispatch.util.setGroupVolume_wrequst;
    funcMap[FUNCID_ENUM.MUTEMIC] = cloudICP.dispatch.util.muteMic_wrequst;
    funcMap[FUNCID_ENUM.UNMUTEMIC] = cloudICP.dispatch.util.unmuteMic_wrequst;
    funcMap[FUNCID_ENUM.QUERYSOUNDDEVICE] = cloudICP.dispatch.util.querySoundDevice_wrequst;
    funcMap[FUNCID_ENUM.SWITCHAUDIODEVICE] = cloudICP.dispatch.util.switchAudioDevice_wrequst;
    funcMap[FUNCID_ENUM.SENDDTMF] = cloudICP.dispatch.util.sendDTMF_wrequst;
    funcMap[FUNCID_ENUM.STOPALLRINGTONES] = cloudICP.dispatch.noplugin.stopAllRingtones_wrequst;
    funcMap[FUNCID_ENUM.STOPCAPTUREBYCID] = cloudICP.dispatch.noplugin.stopCaptureByCid_wrequst;
    funcMap[FUNCID_ENUM.CAMERAABILITY] = cloudICP.dispatch.util.queryCameraAbility_wrequst;
    funcMap[FUNCID_ENUM.ROTATE] = cloudICP.dispatch.noplugin.rotate;
    funcMap[FUNCID_ENUM.SETVIDEOWINDOWMODE] = cloudICP.dispatch.noplugin.setVideoWindowMode;
    funcMap[FUNCID_ENUM.QUERYVIDEOINFO] = cloudICP.dispatch.noplugin.queryVideoInfo;
    funcMap[FUNCID_ENUM.SETMEDIAMODE] = cloudICP.dispatch.noplugin.setMediaMode;
    funcMap[FUNCID_ENUM.SWITCHWINDOW] = cloudICP.dispatch.noplugin.switchWindow;
    funcMap[FUNCID_ENUM.SETLANGUAGE] = cloudICP.dispatch.util.setLanguage;
}

// worker 侧 ChangeLanguage 改完 config 后广播同步页面侧实例
ICP_Dispatch_Util.prototype.setLanguage = function (value) {
    if (!value || !value.value || ('en' != value.value && 'cn' != value.value)) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.config["language"] = value.value;
}

ICP_Dispatch_Util.prototype.workerRequestValueInvalid = function (depth = 0) {
    const error = new Error();
    const stackLine = error.stack.split('\n')[2 + depth];
    const funName =  stackLine.match(/at (\S+)/)[1];	
    cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "worker.js request " + funName + ", but value is invalid." });
}

ICP_Dispatch_Util.prototype.scanVideo = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.scanVideo(value.value);
}

ICP_Dispatch_Util.prototype.getDeciveDetail = function () {
    cloudICP.dispatch.noplugin.getDeciveDetail();
}

ICP_Dispatch_Util.prototype.checkVideoDecodeSupport = function () {
    cloudICP.dispatch.noplugin.probeWebcodecsSupport();
}

ICP_Dispatch_Util.prototype.pauseMonitorVideo = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.pauseMonitorVideo(value.value);
}

ICP_Dispatch_Util.prototype.buildWebsocketCon = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.buildWebsocketCon(value.value);
}

ICP_Dispatch_Util.prototype.receiveRTPData = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.receiveRTPData(value.value);
}

// 视频媒体资源
ICP_Dispatch_Util.prototype.closeMspPlayerAndDom = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.closeMspPlayerAndDom(value.value);
}

ICP_Dispatch_Util.prototype.createDom = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.createDom(value.value);
}

ICP_Dispatch_Util.prototype.createRtp = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.createRtp(value.value);
}

ICP_Dispatch_Util.prototype.playRingtone = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.playRingtone(value.value);
}

// 删除提示音
ICP_Dispatch_Util.prototype.closeRingtone = function (value) {
    if (!value || !value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.closeRingtone(value.value);
}

ICP_Dispatch_Util.prototype.setStoneVolume = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.setStoneVolume(value.value);
}

ICP_Dispatch_Util.prototype.getFmt = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.getFmt(value.value);
}

ICP_Dispatch_Util.prototype.getSoundDevice_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.getSoundDevice_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.getVolume_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.getVolume_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.setVolume_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.setVolume_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.setRingVolume_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.setRingVolume_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.muteSpeaker_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.muteSpeaker_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.unmuteSpeaker_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.unmuteSpeaker_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.muteGroup_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.muteGroup_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.unmuteGroup_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.unmuteGroup_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.setGroupVolume_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.setGroupVolume_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.muteMic_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.muteMic_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.unmuteMic_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.unmuteMic_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.querySoundDevice_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.querySoundDevice_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.switchAudioDevice_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.switchAudioDevice_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.sendDTMF_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.sendDTMF_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.queryCameraAbility_wrequst = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    cloudICP.dispatch.noplugin.queryCameraAbility_wrequst(value.value);
}

ICP_Dispatch_Util.prototype.getSessionID = function (value) {
    if (!value.value) {
        cloudICP.dispatch.util.workerRequestValueInvalid();
        return;
    }
    if (value.value.session) {
        cloudICP.userInfo.session = value.value.session;
        cloudICP.userInfo.isdn = value.value.isdn;
        cloudICP.userInfo.ws = value.value.ws;
        cloudICP.userInfo.param = value.value.param;
    }
}

/**
 * initFuncMap: Starts the media plane, and creates websocket and connection, MspPlayer object, and VideoCapture object.
 * @param {Object} param {
 * value: Parameters for constructing the media plane
 * websocketType: WebSocket type.
 * hanndleData: Construct the implementation functions of the player and collector.
 * bussType: Business Type
 * }
 */
ICP_Dispatch_Util.prototype.startMedia = async function(params) {
    const value = params?.value;
    if (!value.rsp) {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "worker.js request startMedia, but rsp is invalid." });
        return;
    }
    // if (0 === cloudICP.dispatch.device.audioDevices.length) {// 首次音视频业务获取录音、摄像头、扬声器设备，也可以改为每次音视频业务都重新获取一次录音、摄像头、扬声器设备
    //     cloudICP.dispatch.noplugin.getDeciveDetail();
    // }
    //await cloudICP.dispatch.noplugin.getDeciveDetail();//每次音视频业务都重新获取一次录音、摄像头、扬声器设备
    switch(value.rsp) {
        case 1006:
                if (!_mediaWssMap.has(value["cid"])) {
                    cloudICP.dispatch.noplugin.buildWebsocketCon(value, value.websocketType, cloudICP.dispatch.noplugin.hanndleData_1006);
                }					
        break;
        case 1011:
                cloudICP.dispatch.noplugin.hanndleData_1011(value);
        break;
        case 2003:
        case 2007:
                if (!_mediaWssMap.has(value["cid"])) {
                    cloudICP.dispatch.noplugin.buildWebsocketCon(value, value.websocketType, cloudICP.dispatch.noplugin.hanndleData_2003_2007);
                }
        break;
        case 2045:
                cloudICP.dispatch.noplugin.hanndleData_2045(value);
        break;
        case 3003:
        case 3006:
                cloudICP.dispatch.noplugin.buildWebsocketCon(value, value.websocketType, cloudICP.dispatch.noplugin.hanndleData_3003_3006);
        break;
        default:
            cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "worker.js request startMedia, but rsp(" + value.rsp + ") isn't defined." });
        break;
    }
}

/**
 * hanndleData_3003_3006: Media-plane operations for processing events 3003 and 3006.
 * @param {Object} param {
 * value: Parameters for constructing the media plane
 * _mediaSDKServerWs: WebSocket object.
 * mspPlayConfig: get mspPlayer parameter.
 * }
 */
ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_3003_3006 = async function(_mediaSDKServerWs, value, mspPlayConfig) {
    let VideoCapture = null;
    let MspPlayer = null;
    let captureContainerID = null;
    var callStatusMgr = value.callStatusMgr;
    var call = value.call;
    var windowInfos = value.windowInfos;
    var windowToolbarInfo = value.windowToolbarInfo;
    let playerContainerID = null;
    var opt = windowInfos.opt;
    // 确定本端和对端的窗口的大小
    const { width, height } = cloudICP.dispatch.noplugin.getFmt(value["fmt"]);
        
    if (opt == undefined || '3003' == value.rsp.toString()) {
        playerContainerID = windowInfos["playerContainerID"];
        // 容器可能晚于媒体面建连才渲染（首次登录后偶现），最多等 3 秒；等不到则通知上层并终止本路媒体面
        if (!(await cloudICP.dispatch.noplugin.waitForDom(playerContainerID))) {
            cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": 'cid=' + value["cid"] + ' playerContainerID dom not found in 3000ms, playerContainerID=' + playerContainerID });
            const retEvent = {
                "eventName": "onMediaNotify",
                "rsp": "-1",
                "value": {
                    "cid": value["cid"],
                    "playerContainerID": playerContainerID,
                    "desc": "playerContainerID dom not found in 3000ms"
                }
            };
            try {
                if ((-1 !== cloudICP.config["mode"].indexOf("explore_more")) && typeof funcMap[mediadataFuncId] === 'function') {
                    funcMap[mediadataFuncId](retEvent);
                } else {
                    // EVENT_LIST 只在 SharedWorker 内存在，页面未注册媒体数据回调时不能直接取其属性，否则通知会因抛异常而丢失
                    const onMediaNotify = cloudICP.dispatch.event?.EVENT_LIST?.["MSPNotify"]?.["onMediaNotify"];
                    if (typeof onMediaNotify === 'function') {
                        onMediaNotify(retEvent);
                    } else {
                        console.error('[hanndleData_3003_3006] no onMediaNotify handler registered, notify dropped, cid=' + value["cid"]);
                    }
                }
            } catch (error) {
                console.error('[hanndleData_3003_3006] onMediaNotify callback error:', error);
            }
            return null;
        }
        // 等待容器期间媒体 websocket 可能已断开（onclose/onerror 会把 readyState 置 0）：不再创建采集和播放器
        if (_mediaSDKServerWs.readyState !== 1) {
            cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": 'cid=' + value["cid"] + ' media websocket closed while waiting playerContainerID dom.' });
            return null;
        }
    }
    // 视频点呼
    if (call && (call.callType == callStatusMgr.VIDEO || call.callType == callStatusMgr.VIDEOCONF)) {
        // 创建容器
        if (opt == undefined || '3003' == value.rsp.toString()) {
            captureContainerID = cloudICP.dispatch.noplugin.createDom(playerContainerID);
        }
        console.log("创建播放器时间戳:\t", Date.now())
        VideoCapture = new window.VideoCapture({
            // 设置语言为中文
            lang: 'zh',
            showToast:false,
            // 设置数据格式（可选 YUV 或 H264），浏览器不支持 WebCodecs 时自动回退 YUV 软编码
            dataFormat: cloudICP.dispatch.noplugin.getUploadEncodeFormat(),
            audioOutputFormat: Number(value["audio"]),
            ssrcVideo: value["video_ssrc"],
            ssrcAudio: value["audio_ssrc"],
            debugH264AndPcm: {
                debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
                containerBox: null,
                downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
                rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
            },
            // 处理错误
            onError: (message, error) => {
                console.error('采集错误:', message, error);
            },
            // 处理成功
            onSuccess: message => {
                console.log('操作成功:', message);
                if (sessionStorage.getItem('isLog')) {
                    VideoCapture.setWasmLog(102, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
                    VideoCapture.setWasmLog(103, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
                }
            },
            // 处理媒体数据
            onData: videoData => {
                //   判断连接是否建立，建立的话发送rtp
                if (_mediaWssMap.has(value["cid"]) && _mediaWssMap.get(value["cid"])?.connect?.readyState === 1) {
                    _mediaWssMap.get(value["cid"])["connect"].send(videoData);
                }
            },
            previewElement: captureContainerID,
            videoConfLocalWindow: call.callType == callStatusMgr.VIDEOCONF ? cloudICP.config["videoConfLocalWindow"] : true,
            preview: true,
            renderConverterYUV: false,
            microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
        });

        // 静默生产端门控：通道可发送才编码静默音/帧（真实音视频编码路径不受影响）
        bindCaptureSendGate(VideoCapture, value["cid"]);
        // 初始化并开始采集
        await VideoCapture.init({
            // 无摄像头设备时可通过 cloudICP.config.enableFakeCamera=true 声明外部注入了虚拟视频源（demo 模拟摄像头）
            video: opt == "audioAccept" ? false
                : (cloudICP.dispatch.device.videoDevices.length > 0 || cloudICP.config['enableFakeCamera'] === true),
            // 业务需要视频（非 audioAccept）：无摄像头时由静默帧保活
            silentVideo: opt !== "audioAccept",
            audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
                sampleRate: 8000,
                channels: 1
            } : false),
            videoConstraints: {
                width: width > cloudICP.dispatch.device.width ? cloudICP.dispatch.device.width : width,
                height: height > cloudICP.dispatch.device.height ? (cloudICP.dispatch.device.width * 9) / 16 : height,
                frameRate: { ideal: cloudICP.dispatch.device.frameRate || 25 }
            },
            facingMode: 'user' // 使用前置摄像头
        });

        VideoCapture.start();
    }
    // 初始化 MspPlayer			
    mspPlayConfig.containerBox = playerContainerID;
    mspPlayConfig.canvasWidth = width;
    mspPlayConfig.canvasHeight = height;
    mspPlayConfig.showControls = false; // 传入参数决定是否显示播放控制栏
    mspPlayConfig.rtpConfig = { cid: value["cid"] };
    mspPlayConfig.videoFormat = value["videopttype"] == '102' ? 'h264' : 'h265'; // h264 或 h265，目前仅支持这两个
    mspPlayConfig.videoPtType = parseInt(value["videopttype"]);
    // 业务未在 windowInfo 里指定画面适配模式时（如选看会议多画面），回退到全局配置，与视频监控、视频点呼的取值方式一致
    const windowVideoResizeMode = value.windowInfos ? value.windowInfos["videoResizeMode"] : undefined;
    mspPlayConfig.videoResizeMode = parseInt(undefined !== windowVideoResizeMode ? windowVideoResizeMode : cloudICP.config["videoResizeMode"]);
    mspPlayConfig.playerDebug = {
        isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false
    };
    mspPlayConfig.demo_wssflow_enable = cloudICP.config["demo_wssflow_enable"];
    // 音视频通道的音频 RTP 由解码 worker 解码为 PCM 后回传，播放器不在主线程加载 wasm
    mspPlayConfig.audioDecodedInWorker = !!(_mediaSDKServerWs && _mediaSDKServerWs.busnessType === "audioAndVideo");
    mspPlayConfig.playerConfig = {
        audioConfig: {
            inputCodec: 'Int16',
            channels: 1,
            sampleRate: 8000,
            flushTime: 20,
            audioVolume: 0.5,
            deviceId:cloudICP.config['devInfo']?.speakerId? cloudICP.config['devInfo']?.speakerId:undefined
        },
        playConfig: {
            decodeType: resolveDecodeType(cloudICP.config.decodeType),
            systemType : cloudICP.config.systemType,
        },
        mediaMode: {
            video: opt == "audioAccept" ? false : true,
            audio: true
        }
    };
    // 浏览器不支持 webcodecs 时回退 wasm 解码
    await cloudICP.dispatch.noplugin.checkVideoDecodeSupport(mspPlayConfig);
    MspPlayer = new window.MspPlayer(mspPlayConfig);
    delete mspPlayConfig.containerBox;
    mspPlayConfig.decodeMode = MspPlayer.decodeMode;
    mspPlayConfig.useWebcodecs = MspPlayer.useWebcodecs;
    const wssObj = {
        "cid": value["cid"],
        "connect": _mediaSDKServerWs,
        "player": MspPlayer,
        "capture": VideoCapture,
        "type": "audioAndVideo",
        "playerContainerID": playerContainerID,
        "confId": value.confId ? value.confId : 0,
        "isVideoDial": value.isVideoDial ? value.isVideoDial : 0
    };
    _mediaWssMap.set(value["cid"], wssObj);
    recvVideoDialCid = value.cid;
    return MspPlayer;
}

/**
 * hanndleData_1006: Media-plane operations for processing events 1006.
 * @param {Object} param {
 * value: Parameters for constructing the media plane
 * _mediaSDKServerWs: WebSocket object.
 * mspPlayConfig: get mspPlayer parameter.
 * }
 */
ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_1006 = async function(_mediaSDKServerWs, value, mspPlayConfig) {
    let MspPlayer = null;
    let VideoCapture = null;

    if (value.user === value["speaker"]) {
        VideoCapture = new window.VideoCapture({
            // 设置语言为中文
            lang: 'zh',
            showToast:false,
            // 设置数据格式（可选 YUV 或 H264）
            dataFormat: 'YUV',
            audioOutputFormat: Number(value["audio"]),
            ssrcAudio: value["audio_ssrc"],
            debugH264AndPcm: {
                debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
                downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
                rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
            },
            // 处理错误
            onError: (message, error) => {
                console.error('采集错误:', message, error);
            },
            // 处理成功
            onSuccess: message => {
                console.log('操作成功:', message);
            },
            // 处理媒体数据
            onData: videoData => {
                if (_mediaWssMap.has(value["cid"]) && _mediaWssMap.get(value["cid"])?.connect?.readyState === 1) {
                    _mediaWssMap.get(value["cid"])["connect"].send(videoData);
                }
            },
            preview: false,
            renderConverterYUV: false,
            microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
        });
        // 初始化并开始采集
        await VideoCapture.init({
            video: false,
            audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
                sampleRate: 8000,
                channels: 1
            } : false),
            videoConstraints: {
                width: { ideal: cloudICP.dispatch.device.width || 1280 },
                height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
                frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 }
            },
            facingMode: 'user' // 使用前置摄像头
        });

        const wssObj = {
            "cid": value["cid"],
            "grpid": value["grpid"],
            "connect": _mediaSDKServerWs,
            "player": null,
            "capture": VideoCapture,
            "type": "audio",
            // 记录 1006 建链时协商的音频格式与 ssrc，供后续 1011 抢权时复用（BDC 通道按此建立，不能变）
            "audioPayload": value["audio"],
            "audioSsrc": value["audio_ssrc"],
            "confId": value.confId ? value.confId : 0
        };
        _mediaWssMap.set(value["cid"], wssObj);
        // 静默生产端门控 + 入 map 后再启动：通道不可发时不编码、断连时 onclose 可停止计时器
        bindCaptureSendGate(VideoCapture, value["cid"]);
        VideoCapture.start();
    } else {
        // 初始化 MspPlayer
        MspPlayer = new window.MspPlayer({
            showControls: false, // 传入参数决定是否显示播放控制栏
            rtpConfig: { cid: value["cid"] },
            videoFormat: value["videopttype"] == '102' ? 'h264' : 'h265', // h264 或 h265，目前仅支持这两个
            playerDebug: {
                isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false
            },
            playerConfig: {
                audioConfig: {
                    inputCodec: 'Int16',
                    channels: 1,
                    sampleRate: 8000,
                    flushTime: 20,
                    audioVolume: undefined != value.audioVolume ? Number(value.audioVolume) / 100 : 0.5,
                    deviceId:cloudICP.config['devInfo']?.speakerId? cloudICP.config['devInfo']?.speakerId:undefined
                },
                playConfig: {
                    decodeType: true, // 纯音频固定 wasm：缺省会被 MspPlayer 按 webcodecs 探测，无 VideoDecoder 的浏览器会抛错
                    systemType : cloudICP.config.systemType,
                },
                mediaMode: {
                    video: false,
                    audio: true
                }
            },
            pauseStatus: undefined != value.grpPauseStatus ? value.grpPauseStatus : false
        });
        const wssObj = {
            "cid": value["cid"],
            "grpid": value.grpid,
            "connect": _mediaSDKServerWs,
            "player": MspPlayer,
            "capture": null,
            "type": "audio",
            // 记录 1006 建链时协商的音频格式与 ssrc，供后续 1011 抢权时复用（BDC 通道按此建立，不能变）
            "audioPayload": value["audio"],
            "audioSsrc": value["audio_ssrc"],
            "confId": value.confId ? value.confId : 0
        };
        _mediaWssMap.set(value["cid"], wssObj);
    }
    return MspPlayer;
}

/**
 * hanndleData_1011: Media-plane operations for processing events 1011.
 * @param {Object} param {
 * value: Parameters for constructing the media plane
 * }
 */
ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_1011 = async function(value) { 
    let MspPlayer = null;
    let VideoCapture = null;

    if (value.user === value["speaker"]) {
        // 组呼语音流的编码格式与 ssrc 必须沿用 1006 建链时协商的值（BDC 通道按 1006 的 audio/audio_ssrc 建立），
        // 1011 抢权只是切换讲话人，不能改用其他格式；否则对端会听到均匀间隔的杂音。
        const prevObj = _mediaWssMap.has(value["cid"]) ? _mediaWssMap.get(value["cid"]) : null;
        let audioOutputFormat = 114;
        if (prevObj && undefined != prevObj["audioPayload"] && '' !== prevObj["audioPayload"]) {
            audioOutputFormat = Number(prevObj["audioPayload"]);
        } else if (undefined != value["audio"] && '' !== value["audio"]) {
            audioOutputFormat = Number(value["audio"]);
        }
        let ssrcAudio = undefined != value["audio_ssrc"] ? value["audio_ssrc"] : (prevObj ? prevObj["audioSsrc"] : undefined);
        console.log('[hanndleData_1011] snatch audio format:', audioOutputFormat, ', ssrc:', ssrcAudio,
            ', 1006 audio:', prevObj ? prevObj["audioPayload"] : undefined, ', 1011 audio:', value["audio"]);
        VideoCapture = new window.VideoCapture({
            // 设置语言为中文
            lang: 'zh',
            showToast:false,
            // 设置数据格式（可选 YUV 或 H264）
            dataFormat: 'YUV',
            audioOutputFormat: audioOutputFormat,
            ssrcAudio: ssrcAudio,
            debugH264AndPcm: {
                debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
                downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
                rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
            },
            // 处理错误
            onError: (message, error) => {
                console.error('采集错误:', message, error);
            },
            // 处理成功
            onSuccess: message => {
                console.log('操作成功:', message);
            },
            // 处理媒体数据
            onData: videoData => {
                if (_mediaWssMap.has(value.cid) && _mediaWssMap.get(value.cid)?.connect?.readyState === 1) {
                    _mediaWssMap.get(value.cid)["connect"].send(videoData);
                }
            },
            preview: false,
            renderConverterYUV: false,
            microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
        });
        // 初始化并开始采集
        await VideoCapture.init({
            video: false,
            audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
                sampleRate: 8000,
                channels: 1
            } : false),
            videoConstraints: {
                width: { ideal: cloudICP.dispatch.device.width || 1280 },
                height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
                frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 }
            },
            facingMode: 'user' // 使用前置摄像头
        });

        if (_mediaWssMap.has(value["cid"])) {
            let obj = _mediaWssMap.get(value["cid"]);
            obj["capture"]?.stop();
            obj["capture"] = VideoCapture;
            bindCaptureSendGate(VideoCapture, value["cid"]);
            VideoCapture.start();
            obj["player"]?.stop();
            obj["player"] = null;
            // 本端抢权讲话：断开下行播放器引用，避免后续 RTP 仍被推给已停止的播放器
            if (obj["connect"]) {
                obj["connect"].MspPlayer = null;
            }
        }
    } else {
        // 初始化 MspPlayer
        MspPlayer = new window.MspPlayer({
            showControls: false, // 传入参数决定是否显示播放控制栏
            rtpConfig: { cid: value.cid },
            videoFormat: 'h264', // h264 或 h265，目前仅支持这两个
            playerDebug: {
                isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false
            },
            playerConfig: {
                audioConfig: {
                    inputCodec: 'Int16',
                    channels: 1,
                    sampleRate: 8000,
                    flushTime: 20,
                    audioVolume: Number(value.audioVolume) / 100,
                    deviceId:cloudICP.config['devInfo']?.speakerId? cloudICP.config['devInfo']?.speakerId:undefined
                },
                playConfig: {
                    decodeType: true, // 纯音频固定 wasm：缺省会被 MspPlayer 按 webcodecs 探测，无 VideoDecoder 的浏览器会抛错
                    systemType : cloudICP.config.systemType,
                },
                mediaMode: {
                    video: false,
                    audio: true
                }
            },
            pauseStatus: value.grpPauseStatus
        });
        if (_mediaWssMap.has(value.cid)) {
            let obj = _mediaWssMap.get(value.cid);
            obj["player"] = MspPlayer;
            obj["grpid"] = value["grpid"];
            obj["capture"]?.stop();
            obj["capture"] = null;
            // 关键：下行音频 RTP 由 rtp.handle.worker 以 ONLY_AUDIO_RTP_PACKET 回传页面，
            // 而页面分发只认 connect.MspPlayer（见 buildWebsocketCon 的 onmessage）。
            // 组呼抢权(1011 远端讲话)时此前未挂接，导致 RTP 被直接丢弃、调度台听不到对端声音。
            if (obj["connect"]) {
                obj["connect"].MspPlayer = MspPlayer;
            }
            cloudICP.dispatch.noplugin.receiveRTPData(value.cid);
        }
    }
}
/**
 * hanndleData_2003_2007: Media-plane operations for processing events 2003 and 2007.
 * @param {Object} param {
 * value: Parameters for constructing the media plane
 * _mediaSDKServerWs: WebSocket object.
 * mspPlayConfig: get mspPlayer parameter.
 * }
 */
ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_2003_2007 = async function(_mediaSDKServerWs, value, mspPlayConfig) {
    let MspPlayer = null;
    let VideoCapture = null;

    VideoCapture = new window.VideoCapture({
        // 设置语言为中文
        lang: 'zh',
        showToast:false,
        // 设置数据格式（可选 YUV 或 H264）
        dataFormat: 'YUV',
        audioSourceType: value.iAudioSourceType ? value.iAudioSourceType : 'mic',
        audioSourceContent: value.audioSourceContent ? value.audioSourceContent : null,
        audioOutputFormat: Number(value["audio"]),
        ssrcAudio: value["audio_ssrc"],
        debugH264AndPcm: {
            debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
            downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
            rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
        },
        // 处理错误
        onError: (message, error) => {
            console.error('采集错误:', message, error);
        },
        // 处理成功
        onSuccess: message => {
            console.log('操作成功:', message);
            if (sessionStorage.getItem('isLog')) {
                VideoCapture.setWasmLog(101, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
                VideoCapture.setWasmLog(102, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
            }
        },
        // 处理媒体数据
        onData: videoData => {
            if (_mediaWssMap.has(value["cid"]) && _mediaWssMap.get(value["cid"])?.connect?.readyState === 1) {
                _mediaWssMap.get(value["cid"])["connect"].send(videoData);
            }
        },
        preview: false,
        renderConverterYUV: false,
        microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
    });


    // 先初始化 MspPlayer（同步构造，下行播放立即可用），再异步 init 采集：
    // 否则 MspPlayer 要等 getUserMedia+wasm（Firefox 冷启动 3~6 秒）才创建，
    // 期间到达的下行音频 RTP 全被丢弃 → 接通后无声/断续
    MspPlayer = new window.MspPlayer({
        showControls: false, // 传入参数决定是否显示播放控制栏
        audioSourceType: value.iAudioSourceType ? value.iAudioSourceType : 'mic',
        rtpConfig: { cid: value["cid"] },
        videoFormat: value["videopttype"] == '102' ? 'h264' : 'h265', // h264 或 h265，目前仅支持这两个
        playerDebug: {
            isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false
        },
        playerConfig: {
            audioConfig: {
                inputCodec: 'Int16',
                channels: 1,
                sampleRate: 8000,
                flushTime: 20,
                audioVolume: 0.5,
                deviceId:cloudICP.config['devInfo']?.speakerId? cloudICP.config['devInfo']?.speakerId:undefined
            },
            playConfig: {
                decodeType: true, // 纯音频固定 wasm：缺省会被 MspPlayer 按 webcodecs 探测，无 VideoDecoder 的浏览器会抛错
                systemType : cloudICP.config.systemType,
            },
            mediaMode: {
                video: false,
                audio: true
            }
        }
    });

    const wssObj = {
        "cid": value["cid"],
        "connect": _mediaSDKServerWs,
        "player": MspPlayer,
        "capture": VideoCapture,
        "type": "audio",
        "confId": value.confId ? value.confId : 0
    };
    _mediaWssMap.set(value["cid"], wssObj);

    bindCaptureSendGate(VideoCapture, value["cid"]);

    // 采集初始化后置异步：先返回 player 让下行链路立即可用，
    // getUserMedia（Firefox 冷启动 3.5s）不阻塞下行播放与事件回调
    (async () => {
        try {
            await VideoCapture.init({
                video: false,
                audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
                    sampleRate: 8000,
                    channels: 1
                } : false),
                videoConstraints: {
                    width: { ideal: cloudICP.dispatch.device.width || 1280 },
                    height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
                    frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 }
                },
                facingMode: 'user' // 使用前置摄像头
            });
            VideoCapture.start();
        } catch (e) {
            console.error('[hanndleData_2003_2007] VideoCapture.init failed:', e);
        }
    })();

    return MspPlayer;
}

/**
 * hanndleData_2045: Media-plane operations for processing events 2045.
 * @param {Object} param {
 * value: Parameters for constructing the media plane
 * }
 */
ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_2045 = async function(value) {
    if (_mediaWssMap.has(value["cid"])) {
        let VideoCapture = _mediaWssMap.get(value["cid"])["capture"];
        
        // 重新初始化采集器
        await VideoCapture.init({
            video: false,
            audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
                sampleRate: 8000,
                channels: 1
            } : false),
            videoConstraints: {
                width: { ideal: cloudICP.dispatch.device.width || 1280 },
                height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
                frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 }
            },
            facingMode: 'user'
        });
        
        // 再启动采集
        VideoCapture.start();
    }
}

ICPSDK_Dispatch_NoPlugin.prototype.stopAllRingingAndCloseConnections_wrequst = function () {
    // 停止所有振铃
    if (Array.isArray(ringingList)) {
        ringingList.forEach(item => {
            if (item && item.cid) {
                cloudICP.dispatch.noplugin.closeRingtone(item.cid);
                cloudICP.dispatch.util.log(undefined, { "logLevel": "info", "logMsg": "[stopAllRingingAndCloseConnections] 停止振铃:" + item.cid });
            }
        });
    } else {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "warn", "logMsg": "[stopAllRingingAndCloseConnections] ringingList 不是数组" });
    }

    // 关闭所有 WebSocket 连接
    var cidSet = new Set();
    if (_mediaWssMap && typeof _mediaWssMap.forEach === 'function') {
        _mediaWssMap.forEach((value, key) => {
            cidSet.add(key);
        });
    } else {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "warn", "logMsg": "[stopAllRingingAndCloseConnections] _mediaWssMap 不存在或不支持 forEach" });
    }
    for (let cid of cidSet) {
        cloudICP.dispatch.noplugin.closeMspPlayerAndDom(cid);
        cloudICP.dispatch.util.log(undefined, { "logLevel": "info", "logMsg": "[stopAllRingingAndCloseConnections] 释放业务cid(" + cid + ")资源, 关闭连接websocket!" });
    }
    cloudICP.dispatch.util.log(undefined, { "logLevel": "info", "logMsg": "[stopAllRingingAndCloseConnections] 完成" });
};

ICPSDK_Dispatch_NoPlugin.prototype.sendDTMF_wrequst = function (param) {
    const result = {
        rsp: "0",
        desc: "sendDTMF_wrequst success"
    };

    if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["capture"]) {
        const audiovideoCapture = _mediaWssMap.get(param["cid"])["capture"];
        const ret = audiovideoCapture.send_dtmf(param["function"]);

        if (ret === -1) {
            result["rsp"] = "-4";
            result["desc"] = "sendDTMF_wrequst: function value is invalid";
        } else if (ret === -2) {
            result["rsp"] = "-4";
            result["desc"] = "sendDTMF_wrequst: send failure, recorder not ready.";
        }

    } else {
        result["rsp"] = "-4";
        result["desc"] = "sendDTMF_wrequst: capture not found";
    }
    param.rsp = '0';
    param.value = {};
    param.value.cid = param.cid;
    param.value.function = param.function;
    var funcId = param.funcId;
    delete param.cid;
    delete param.function;
    delete param.reqId;
    delete param.funcId;
    if (typeof funcMap[funcId] != 'undefined') {
        // 根据funcId调用缓存中的回调函数
        funcMap[funcId](param);
    } else {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "sendDTMF_wrequst not find function." });
    }
};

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
            if (device.kind === "audioinput") {
                input.push(swapped);
            } else if (device.kind === "audiooutput") {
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
        console.error("getAudioDeviceList_wrequst: Failed to retrieve device list", e);
        cloudICP.dispatch.event.delMSPNotify({
            rsp: 131077,
            input: [],
            output: [],
            error: e.message
        });
    }
};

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
        if (device.kind === "audioinput") {
            // 只有不是"默认 -"或"通讯 -"开头的设备才添加到input
            if (!isDefaultOrCommDevice) {
                input.push(swapped);
			}
            
        } else if (device.kind === "audiooutput") {
			 if (!isDefaultOrCommDevice){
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
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "getSoundDevice_wrequst not find function." });
    }
}

ICPSDK_Dispatch_NoPlugin.prototype.getVolume_wrequst = function (param) {
    let rsp = 0;
    let AudioVolume = [];    
    var result = {
        rsp: 0,
        desc: ""
    };

    if (param["cid"] == "-1") {
        let obj = {
            "default": 0,
            "number": "",
            "resID": -1
        };
        AudioVolume.push(obj);
        _mediaWssMap.forEach(item => {
            if (item["player"]) {
                let obj = {};
                obj["resID"] = item["cid"];
                obj["Volume"] = Number(item["player"].getVolume() * 100);
                obj["number"] = "";
                AudioVolume.push(obj);
            }
        });
    } else {
        if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["player"]) {
            let obj = {};
            obj["resID"] = param["cid"];
            obj["Volume"] = Number(_mediaWssMap.get(param["cid"])["player"].getVolume() * 100);
            obj["number"] = "";
            AudioVolume.push(obj);
        } else {
            rsp = -1;
            result.rsp = rsp;
            result.desc = "getVolume: The current cid is not exist";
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
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "getVolume_wrequst not find function." });
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.setVolume_wrequst = function (param) {
    let rsp = 0;

    // 设置全场音量
    if (param["cid"] === "-1") {
        for (const value of _mediaWssMap.values()) {
            if (value["player"]) {
                value["player"].volume(Number(param["volume"]) / 100);
            }
        }
    } else {
        if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["player"]) {
            _mediaWssMap.get(param["cid"])["player"].volume(Number(param["volume"]) / 100);
        } else {
            rsp = -1;
        }
    }
    param.rsp = rsp.toString();
    param.value = {};
    param.value.cid = param.cid;
    param.value.Volume = param["volume"];
    var funcId = param.funcId;
    delete param.cid;
    delete param.volume;
    delete param.reqId;
    delete param.funcId;
    if (typeof funcMap[funcId] != 'undefined') {
        // 根据funcId调用缓存中的回调函数
        funcMap[funcId](param);
    } else {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "setVolume_wrequst not find function." });
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.setRingVolume_wrequst = function (param) {
    if (param["volume"] > 100) {
        param["volume"] = 100;
    }

    cloudICP.dispatch.noplugin.setStoneVolume(param["volume"]);
    cloudICP.ringVolume = param["volume"];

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
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "setRingVolume_wrequst not find function." });
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.muteSpeaker_wrequst = function(param) {
    let rsp = 0;
    const result = { rsp: 0, desc: "" };

    if (param["cid"] === "-1") {
        // 全部静音
        for (const value of _mediaWssMap.values()) {
            const player = value["player"];
            if (player && !player.pauseStatus) {
                player.pause();
                if (!player.pauseStatus) {
                    break;
                }
            }
        }
    } else {
        // 单个静音
        if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["player"]) {
            const player = _mediaWssMap.get(param["cid"])["player"];
            if (!player.pauseStatus) {
                player.pause();
                if (!player.pauseStatus) {
                    rsp = -1;
                    result["rsp"] = rsp;
                    result["desc"] = "muteSpeaker_wrequst: Failed to mute the speaker";
                    cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
                    return;
                }
            }
        } else {
            rsp = -1;
            result["rsp"] = rsp;
            result["desc"] = "muteSpeaker_wrequst: Failed to mute the speaker (player not found)";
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
        console.log("[muteSpeaker_wrequst] 静音完成，cid =", param["cid"], ", result =", param.rsp, ", time =", Date.now());
    } else {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "muteSpeaker_wrequst not find function." });
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.unmuteSpeaker_wrequst = function (param) {
    let rsp = 0;
    const result = {
        rsp: 0,
        desc: ""
    };
    try {
        if (param["cid"] === "-1") {
            for (const value of _mediaWssMap.values()) {
                if (value["player"] && value["player"].pauseStatus) {
                    value["player"].pause();
                    if (value["player"].pauseStatus) {
                        break; // 有未成功取消静音的直接跳出
                    }
                }
            }
        } else {
            if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["player"]) {
                const player = _mediaWssMap.get(param["cid"])["player"];
                if (player.pauseStatus) {
                    player.pause(); // pause() 本项目中控制播放与静音切换
                    if (player.pauseStatus) {
                        result.desc = "unmuteSpeaker_wrequst: Failed to unmute the speaker"
                        result.rsp = -1
                        cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
                        return;
                    }
                }
            } else {
                result.desc = "unmuteSpeaker_wrequst: Failed to unmute the speaker"
                result.rsp = -1
                cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
                rsp = -1;
                return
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
            console.log("[unmuteSpeaker_wrequst] 静音完成，cid =", param["cid"], ", result =", param.rsp, ", time =", Date.now());
        } else {
            cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "unmuteSpeaker_wrequst not find function." });
        }
    } catch (e) {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "unmuteSpeaker_wrequst Exception occurred." });
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.muteGroup_wrequst = function (param) {
    let rsp = 0
    cloudICP.dispatch.noplugin.callCloudICP("grpList", [{ logLevelNum: 1, logMsg: "来自页面的日志" }], async function (resp) {
        // 组呼发起前静音
        if (
            ![..._mediaWssMap.values()].some(
                (value) => value["grpid"] == param["grpid"]
            )
        ) {
            cloudICP.dispatch.noplugin.setCloudICP("grpList", [...resp.data, param["grpid"]]); // 将 grpid 添加到主线的 grpList
        }

        for (const value of _mediaWssMap.values()) {
            // 组呼发起后静音
            if (value["grpid"] == param["grpid"]) {
                if (value["player"] && !value["player"].pauseStatus) {
                    value["player"].pause();
                    if (!value["player"].pauseStatus) {
                        result["desc"] = "muteGroup: Failed to mute the group speaker";
                        param["callback"](result);
                        return;
                    }
                    // 使用 setCloudICP 修改主线的 grpList
                    cloudICP.dispatch.noplugin.setCloudICP("grpList", [...resp.data, param["grpid"]]); // 将 grpid 添加到主线的 grpList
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
            console.log("[muteGroup_wrequst] 静音完成，grpid =", param.grpid, ", result =", param.rsp, ", time =", Date.now());
        } else {
            cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "muteGroup_wrequst not find function." });
        }
    });
};

ICPSDK_Dispatch_NoPlugin.prototype.unmuteGroup_wrequst = function (param) {
    let rsp = 0;
    const result = {
        rsp: 0,
        desc: ""
    };

    for (const value of _mediaWssMap.values()) {
        if (value["grpid"] == param["grpid"]) {
            if (value["player"] && value["player"].pauseStatus) {
                value["player"].pause();
                if (value["player"].pauseStatus) {
                    rsp = -1;
                    result["rsp"] = rsp;
                    result["desc"] = "unmuteGroup_wrequst: Failed to unmute the group speaker";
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
        console.log("[unmuteGroup_wrequst] 静音完成，grpid =", param.grpid, ", result =", param.rsp, ", time =", Date.now());
    } else {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "unmuteGroup_wrequst not find function." });
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.setGroupVolume_wrequst = function (param) {
    const grpid = param["grpid"];
    const volume = param["volume"];
    try {
        cloudICP.dispatch.noplugin.callCloudICP("grpVolumeList", [], async function (resp) {
            const updatedGrpVolumeList = { ...resp.data, [grpid]: volume.toString() };
            cloudICP.dispatch.noplugin.setCloudICP("grpVolumeList", updatedGrpVolumeList, function (result) {
                if (result.ret === 0) {
                    for (const value of _mediaWssMap.values()) {
                        if (value["grpid"] === grpid) {
                            if (value["player"]) {
                                value["player"].volume(Number(volume) / 100);
                            }
                        }
                    }
                } else {
                    console.error("Failed to update grpVolumeList:", result.msg);
                }
            });

            param.rsp = '0';
            param.value = {};
            param.value.cid = param.grpid;
            param.value.Volume = param["volume"];
            var funcId = param.funcId;
            delete param.grpid;
            delete param.volume;
            delete param.reqId;
            delete param.funcId;
            if (typeof funcMap[funcId] != 'undefined') {
                // 根据funcId调用缓存中的回调函数
                funcMap[funcId](param);
            } else {
                cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "setGroupVolume_wrequst not find function." });
            }
        })
    } catch (e) {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "setGroupVolume_wrequst Exception occurred." });
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.muteMic_wrequst = function (param) {
    let rsp = 0;
    if (param["cid"] == "-1") {
        for (const value of _mediaWssMap.values()) {
            value["capture"] && value["capture"].pauseAudio(0);
        }
    } else {
        if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["player"]) _mediaWssMap.get(param["cid"])["capture"].pauseAudio(0);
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
        cloudICP.dispatch.util.log(undefined, { "logLevel": "info", "logMsg": "[muteMic_wrequst] 静音mic完成，cid =" + param.value.cid + ", result =" + param.rsp + ", time =" + Date.now() });
    } else {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "muteMic_wrequst not find function." });
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.unmuteMic_wrequst = function (param) {
    let rsp = 0;
    if (param["cid"] == "-1") {
        for (const value of _mediaWssMap.values()) {
            value["capture"] && value["capture"].pauseAudio(1);
        }
    } else {
        if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["player"]) _mediaWssMap.get(param["cid"])["capture"].pauseAudio(1);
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
        cloudICP.dispatch.util.log(undefined, { "logLevel": "info", "logMsg": "[unmuteMic_wrequst] 取消静音mic完成，cid =" + param.value.cid + ", result =" + param.rsp + ", time =" + Date.now() });
    } else {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "unmuteMic_wrequst not find function." });
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.querySoundDevice_wrequst = function(param){
    console.log("免插件模式：查询声卡设备");
    let rsp = 0;
    const devices = [];
    _mediaWssMap.forEach((value, key) => {
        if (value.devInfo) {
            devices.push({
                mediaInfo: {
                    inputDev: value.devInfo.micId || [],
                    outputDev: value.devInfo.speakerId || [],
                },
                number: value.number,
            });
        }
    });
    if (devices.length === 0 && cloudICP.config["devInfo"]) {
        devices.push({
            mediaInfo: {
                inputDev: cloudICP.config["devInfo"].micId || [],
                outputDev: cloudICP.config["devInfo"].speakerId || [],
            },
            number: "",
        });
    }
 
    param.rsp = rsp.toString();
    param.value = {};
    param.value.devices = devices
    var funcId = param.funcId;
    delete param.cid;
    delete param.reqId;
    delete param.funcId;

    if (typeof funcMap[funcId] != 'undefined') {
        // 根据funcId调用缓存中的回调函数
        funcMap[funcId](param);
    } else {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "querySoundDevice_wrequst not find function." });
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.switchAudioDevice_wrequst = async function (param) {
    let rsp = 0
    const result = {
        rsp: 0,
        desc: ""
    };
    const deviceList = await VideoCapture.getDevices();
    var inputDeviceId = "";
    var outputDeviceId = "";
    deviceList.audioDevices.forEach((device) => {
		// 过滤以"默认 -"或"通讯 -"开头的设备
		if (device.label == param["inputDev"]) {
            inputDeviceId = device.deviceId;
        }
		if (device.label == param["outputDev"]) {
            outputDeviceId = device.deviceId;
        }
    });
    if (inputDeviceId == "") {
        result.desc += " switchAudioDevice_wrequst: inputDev is invalid.";
        result.rsp = -1;
    }
    if (outputDeviceId == "") {
        result.desc += " switchAudioDevice_wrequst: outputDev is invalid.";
        result.rsp = -1;
    }
    if (result.rsp == -1) {
        cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
        return;
    }
    const bindInfo = {
        cid: param["cid"],
        number: param["number"],
        audioDevice: {
            inputDev: param["inputDev"],
            outputDev: param["outputDev"],
            isValid: true,
        },
    };
    if (param["cid"] != -1) {
        const mediaWssMap = _mediaWssMap.get(param["cid"]);
        const handleDeviceSwitch = (deviceType, deviceId, switchFunction) => {
            if (mediaWssMap && mediaWssMap[deviceType]) {
                const timer = setTimeout(() => {
                    const device = mediaWssMap[deviceType];
                    device[switchFunction](deviceId);
 
                    const oldInfo = _mediaWssMap.get(param["cid"]) || {};
                    _mediaWssMap.set(param["cid"], {
                        ...oldInfo,
                        devInfo: {
                            micId:
                                deviceType === "capture" ? deviceId : oldInfo?.devInfo?.micId,
                            speakerId:
                                deviceType === "player"
                                    ? deviceId
                                    : oldInfo?.devInfo?.speakerId,
                        },
                    });

                    // 同步更新全局 devInfo：组呼 PTT(hanndleData_1011) 重建 capture/player 时
                    // 取的是 cloudICP.config['devInfo']，不同步会导致切换被 PTT 重建打回旧设备
                    cloudICP.config['devInfo'] = {
                        ...cloudICP.config['devInfo'],
                        micId:
                            deviceType === "capture"
                                ? deviceId
                                : cloudICP.config['devInfo']?.micId,
                        speakerId:
                            deviceType === "player"
                                ? deviceId
                                : cloudICP.config['devInfo']?.speakerId,
                    };
 
                    clearTimeout(timer);
                }, 100);
                console.log(`${deviceType} 切换成功: ${deviceId}`);
            } else {
                console.log(`无法找到 ${deviceType}`);
                result.rsp = -1
            }
        };
        handleDeviceSwitch("player", outputDeviceId, "switchSpeaker");
        handleDeviceSwitch("capture", inputDeviceId, "switchMicrophone");
    } else {
        cloudICP.config['devInfo'] = {
            micId: inputDeviceId,
            speakerId: outputDeviceId
        }
        cloudICP.dispatch.noplugin.funcMap_callback(param.callbackFuncId, result);
        param.rsp = rsp.toString();
        param.value = {};
        param.value.inputDev = param.inputDev;
        param.value.outputDev = param.outputDev;
        param.value.number = param.number;
        var funcId = param.funcId;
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
            cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "switchAudioDevice_wrequst not find function." });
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
    var funcId = param.funcId;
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
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "switchAudioDevice_wrequst not find function." });
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.stopAllRingtones_wrequst = function () {
    if (Array.isArray(ringingList)) {
        ringingList.forEach(item => {
            if (item && item.cid) {
                cloudICP.dispatch.noplugin.closeRingtone(item.cid);
                console.log("[stopAllRingtones] 已停止振铃:", item.cid);
            } else {
                console.warn("[stopAllRingtones] 无效的 item 或缺少 cid:", item);
            }
        });
        console.log("[stopAllRingtones] 振铃处理完成，总数:", ringingList.length);
    } else {
        console.warn("[stopAllRingtones] ringingList 不是有效数组");
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.stopCaptureByCid_wrequst = function (value) {
    if (!value || !_mediaWssMap || typeof _mediaWssMap.has !== "function") {
        console.warn("[stopCaptureByCid] 参数错误或 _mediaWssMap 不存在");
        return;
    }
    const cid = value.value || value
    if (_mediaWssMap.has(cid)) {
        const mediaObj = _mediaWssMap.get(cid);
        if (mediaObj && mediaObj.capture) {
            mediaObj.capture.stop();
            console.log("[stopCaptureByCid] 停止并清除采集设备：", cid);
        } else {
            console.warn("[stopCaptureByCid] 找不到 capture 对象：", cid);
        }
    } else {
        console.warn("[stopCaptureByCid] cid 不存在于 _mediaWssMap：", cid);
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.queryCameraAbility_wrequst = async function (param) {
    const result = {
        rsp: 0,
        desc: "",
        camera_ability:''
    };
    const rMaps = {
        "1": { width: 176, height: 144, ability: 1 },
        "0": { width: 352, height: 288, ability: 2 },
        "2": { width: 640, height: 480, ability: 4 },
        "3": { width: 1280, height: 720, ability: 8 },
        "4": { width: 1920, height: 1080, ability: 16 },
        "5": { width: 2560, height: 1440, ability: 32 },
        "6": { width: 4096, height: 2160, ability: 64 }
    };
    const supportedConstraints = await window.VideoCapture.getSupportedConstraints();
    if (supportedConstraints && supportedConstraints.width && supportedConstraints.height) {
        const maxWidth = supportedConstraints.width.max;
        const minWidth = supportedConstraints.width.min;
        const maxHeight = supportedConstraints.height.max;
        const minHeight = supportedConstraints.height.min;
        let cameraInfo = 0;
        for (const [key, value] of Object.entries(rMaps)) {
            if (value.width >= minWidth &&
                value.width <= maxWidth &&
                value.height >= minHeight &&
                value.height <= maxHeight) {
                cameraInfo += value.ability;
            }
        }
        cloudICP.config["cameraInfo"] = cameraInfo;
        result.camera_ability = cameraInfo
        cloudICP.dispatch.noplugin.funcMap_callback(param.funcId, result);
    } else {
        cloudICP.dispatch.noplugin.funcMap_callback(param.funcId, result);
    }
};

ICPSDK_Dispatch_NoPlugin.prototype.funcMap_callback = function (funcId, param, depth = 0) {
    const error = new Error();
    const stackLine = error.stack.split('\n')[2 + depth];
    const funName =  stackLine.match(/at (\S+)/)[1];	
    if (typeof funcMap[funcId] != 'undefined') {
        // 根据funcId调用缓存中的回调函数
        funcMap[funcId](param);
    } else {
        cloudICP.dispatch.util.log(undefined, { "logLevel": "error", "logMsg": "[" + funName.toString() + "] callback funcId=" + funcId + ", not find function." });
    }
}
