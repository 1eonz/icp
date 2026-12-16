
var FUNCID_ENUM = {
	SCANVIDEO: 1,
	GETDECIVEDETAIL: 2,
	PAUSEMONITORVIDEO: 3,
	BUILDWEBSOCKETCON: 4,
	RECEIVERTPDATA: 5,
	CLOSEMSPPLAYERANDDOM: 6,
	CREATEDOM: 7,
	CREATERTP: 8,
	PLAYRINGTONE: 9,
	CLOSERINGTONE: 10,
	SETSTONEVOLUME: 11,
	GETFMT: 12,
	STARTMEDIA: 13,
	GETSESSIONID: 14,
	STOPALLRINGANDCLOSECONNECTIONS:20,
	MUTESPEAKER:21,
	UNMUTESPEAKER:22,
	MUTEGROUP:23,
	UNMUTEGROUP:24,
	SETGROUPVOLUME:25,
	MUTEMIC:26,
	UNMUTEMIC:27,
	SENDDTMF:28,
	GETAUDIODEVICELIST:29,
	GETVOLUME:30,
	SETVOLUME:31,
	SETRINGVOLUME:32,
	SWITCHAUDIODEVICE:33,
	QUERYSOUNDDEVICE:34,
	STOPALLRINGTONES:35,
	STOPCAPTUREBYCID:36,
	DELGROUPCALL1003:37,
	DELGROUPCALL1011:38,
	GETSOUNDDEVICE:39,
	CAMERAABILITY:40,
	ROTATE:41,
	SETVIDEOWINDOWMODE:42,
	CHECKVIDEODECODESUPPORT:43,
	QUERYVIDEOINFO:44,
	SETMEDIAMODE:45,
	SWITCHWINDOW:46,
	SETLANGUAGE:47
};

// 消息类型
var MessageType = {
    LIFECYCLE: "lifecycle",
    LOG: "log",
    REQUEST: "request",
    RESPONSE: "response",
    EVENT: "event",
    WORKER_REQUEST: "worker_request"
}

// mpv接口类型
var MpvCallType = {
	SCREENSHOT: 1,
};

/**
 * 麦克风权限状态读取（上下文无关：页面/worker 均可用，ICPSDK_Common.js 在两套打包产物中都有）。
 * 状态来源 cloudICP.dispatch.device.micPermission：
 * - 页面侧由 NoPlugin 的 initMicPermission 初始化/刷新（permissions.query + onchange）；
 * - worker 侧由页面经 setCloudICP 消息同步（ICPSDK_UMP.js 构造器预置 'unknown'）。
 * 读取失败一律返回 'unknown'（不提示不拦截，行为同现状）。
 */
function getMicPermissionState() {
    try {
        if (typeof cloudICP !== 'undefined' && cloudICP && cloudICP.dispatch
            && cloudICP.dispatch.device && cloudICP.dispatch.device.micPermission) {
            return cloudICP.dispatch.device.micPermission;
        }
    } catch (e) {
    }
    return 'unknown';
}

/**
 * 获取麦克风权限提示文案（中英文，跟随 cloudICP.config.language，与提示音语言设置 ChangeLanguage 联动）。
 * @param {String} apiName 接口名
 * @return {String} desc 文案
 */
function getMicPermissionDesc(apiName) {
    var isCn = true;
    try {
        if (typeof cloudICP !== 'undefined' && cloudICP && cloudICP.config
            && cloudICP.config["language"] && 'en' === String(cloudICP.config["language"]).toLowerCase()) {
            isCn = false;
        }
    } catch (e) {
    }
    if (isCn) {
        return apiName + ': 麦克风权限被浏览器拒绝，本次通话语音不可用。请在浏览器地址栏权限设置中重新允许麦克风访问后重试。';
    }
    return apiName + ': Microphone permission is denied by the browser, voice will be unavailable. Please allow microphone access in the browser site settings (address bar permission icon) and retry.';
}

/**
 * 麦克风权限检查（音频相关业务接口入口调用）：
 * 仅在 denied 时通过 param.callback 返回 rsp:'-9' 提示，不阻断原有业务流程。
 */
function checkMicPermissionSafe(apiName, param) {
    try {
        if ('denied' !== getMicPermissionState()) {
            return;
        }
        if (!param || typeof param['callback'] !== 'function') {
            return;
        }
        var result = {
            "rsp": "-9",
            "desc": getMicPermissionDesc(apiName)
        };
        console.warn('[' + apiName + '] ' + result["desc"]);
        param['callback'](result);
        // 注意：仅提示，不 return 阻断，业务流程按原逻辑继续
    } catch (e) {
        // 检查失败不影响业务流程
    }
}

/**
 * VideoCapture.init 的 audio 约束统一入口（上下文无关）：
 * 麦克风权限被拒(denied)时返回 false，避免组合 getUserMedia 请求因音频被拒整体失败、
 * 拖死视频采集导致视频黑屏（视频业务保活：仅语音不可用）。
 */
function getMicAudioConstraintsSafe(audioParam) {
    try {
        if ('denied' === getMicPermissionState()) {
            return false;
        }
    } catch (e) {
    }
    return audioParam;
}

/**
 * 静默保活发送门控：仅当该 cid 对应通道可发送时才编码静默音/静默帧。
 * 本文件被 ICPSDK_ALL.js、Interface_ICPSDK_ALL.js 与 worker.js 共同打入，各采集路径统一复用本函数。
 * worker.js 由 build_ump.sh 打入本文件但不含 _mediaWssMap 声明，缺省跳过门控（等价 fail-open）。
 * @param {Object} capture VideoCapture 实例（需实现 setSendGate）
 * @param {*} cid 通道 id
 */
function bindCaptureSendGate(capture, cid) {
    if (!capture || typeof capture.setSendGate !== "function") return;
    if (typeof _mediaWssMap === "undefined" || !_mediaWssMap || typeof _mediaWssMap.get !== "function") return;
    capture.setSendGate(() => {
        const o = _mediaWssMap.get(cid);
        return !!(o && o.connect && o.connect.readyState === 1);
    });
}

