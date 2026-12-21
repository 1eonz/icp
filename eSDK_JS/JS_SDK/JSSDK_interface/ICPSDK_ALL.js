
function _registerEvent(target, eventType, cb) {
	const eventListener = target.addEventListener || target.attachEvent;
	eventListener.call(target, eventType, cb);

	return {
		remove: function () {
			const eventRemover = target.removeEventListener || target.detachEvent;
			eventRemover.call(target, eventType, cb);
		},
	};
}

function openUriWithTimeoutHack(uri, failCb, successCb, timeoutDuration) {
	let target = window;
	while (target !== target.parent) {
		target = target.parent;
	}

	// 隐藏的 iframe 只在检测期间需要，检测结束后（成功或超时）都从页面中移除，
	// 避免每次调用都在页面中遗留一个 iframe
	var iframe = document.createElement('iframe');
	iframe.style.display = 'none';
	document.body.appendChild(iframe);

	function finish(isSuccess) {
		clearTimeout(timeout);
		handler.remove();
		if (iframe.parentNode) {
			iframe.parentNode.removeChild(iframe);
		}
		if (isSuccess) {
			successCb();
		} else {
			failCb();
		}
	}

	let timeout = setTimeout(function () {
		finish(false);
	}, timeoutDuration);

	let handler = _registerEvent(target, 'blur', function () {
		finish(true);
	});

	iframe.src = uri;

}

window.addEventListener('beforeunload', function () {
    sendMsg2ShareWorker(MessageType.LIFECYCLE, ReqEnum.LIFECYCLE.DESTRUCTPAGE, tabPageId);
});

var jsonObject = undefined;
var tabPageId = undefined;

const INIT_FUNCID_OVER_NUM = 1000;
// 与多窗口运行件保持相同起点。较小的数字和字符串为预留回调；动态编号中，
// EVENTREGISTER 等持续回调需单独保留，不能被单次应答或五分钟兜底清理。
var funcId = INIT_FUNCID_OVER_NUM;
var mediadataFuncId = -1; // 上册用户，注册获取音视频数据事件对应的funId
var webcodecsSupportFuncId = -1; // 注册获取webcodecs视频解码支持事件对应的funcId
var webcodecsNotSupportFuncId = -1; // 注册获取webcodecs视频解码不支持事件对应的funcId

// 缓存事件回调函数和接口回调函数
var funcMap = {};

// 通过事件注册（EVENTREGISTER）登记的回调编号。这类回调会被工作线程反复调用，不能按单次接口回调释放
var eventCallbackFuncIds = {};

// 请求类型
var ReqEnum = {
    LIFECYCLE: {
        REGISTERPAGE: 1, // 注册page
        INITMSP: 2, // 初始化MSP
        DESTRUCTPAGE: 3 // 销毁tab页面对应worker中的资源
    },
    AUTH: {
        UNIFIEDLOGIN: 101, // 统一登录
        UNIFIEDLOGOUT: 102, // 统一登出
        UNIFIPASSWORDCHANGE: 103, // 统一修改密码
        GETLOGINSTATUS: 104, // 获取用户登录状态
        CONFIGSDKSERVERDNS:105 //配置sdkserver本地的域名服务器
    },
    VOICE: {
        DIAL: 201, // 语音点呼
        ANSWER: 202, // 语音接听
        REJECT: 203, // 语音拒接
        RELEASE: 204, // 语音挂断
        INTERCEPT: 205, // 语音抢话
        HOLD: 206, // 保持
        UNHOLD: 207, // 取保持
        TRANSFER: 208, // 点呼人工转接
        CANCELTRANSFER: 209, // 点呼人工转接取消
        BREAKOFF: 210, // 点呼强拆
        HALFDIAL: 211, // 半双工点呼发起/抢话
        RELEASEHALFDIAL: 212, // 半双工点呼释放
        CLOSEHALFDIAL: 213, // 半双工点呼挂断
        DISCREETLISTEN: 214, // 开启/关闭缜密侦听
        AMBIENCELISTEN: 215, // 开启环境侦听
        SUBSCRIBEUSERSTATUS: 216, // 订阅用户
        UNSUBSCRIBEUSERSTATUS: 217, // 取消用户订阅
        DIALOUT: 218, // 发起PSTN/PLMN 电话呼叫
        RELEASEDIALOUT: 219, // 挂断PSTN/PLMN 电话呼叫
        VOICEBROADCAST: 220, // 发起PSTN/PLMN电话呼叫广播
        STARTBROADCAST: 221, // 发起广播命令
        STOPBROADCAST: 222, // 停止广播命令
        GETBROADCASTLIST: 223, // 查询三方广播信息
        SPEECH2TEXT: 224 //语音识别
    },
    VIDEO: {
        MONITORVIDEO: 301, // 视频监控
        DIALVIDEO: 302, // 视频点呼
        ANSWER: 303, // 视频接听
        REJECT: 304, // 视频拒接
        RELEASE: 305, // 视频挂断
        DISPATCHVIDEO: 306, // 视频分发
        CANCELVIDEODISPATCH: 307, // 视频分发取消
        STARTVIDEOUPLOADWALL: 308, // 视频上墙
        STOPVIDEOUPLOADWALL: 309, // 视频下墙
        PTZCTRLCAMERA: 310, // PTZ操作
        SETWSSFLOWWINFMTTYPE: 311, // 改变分辨率
        ROTATE:312,  //视频旋转
        QUERYVIDEOINFO:313, //查询视频信息
        SETVIDEOWINDOWMODE:314, //设置画面比例
        SWITCHWINDOW:315 //视频窗口交换（视频电呼本地/远端窗口位置交换）
    },
    GROUP: {
        ADDDYNAMICGROUP: 401, // 动态群组创建
        DELETEDYNAMICGROUP: 402, // 动态群组删除
        MODIFYDYNAMICGROUP: 403, // 动态群组修改
        
        ADDPATCHGROUP: 405, // 派接组创建
        DELETEPATCHGROUP: 406, // 派接组删除
        ADDPATCHGROUPMEMBER: 407, // 添加派接组成员
        DELETEPATCHGROUPMEMBER: 408, // 删除派接组成员
        
        SUBSCRIBETALKINGGROUP: 411, // 订阅群组
        UNSUBSCRIBETALKINGGROUP: 412, // 去订阅群组
        JOINTALKINGGROUP: 413, // 加入组呼
        SUBJOINTALKINGGROUP: 414, // 订阅并自动加入组呼
        PTTTALKINGGROUP: 415, // 组呼发起或抢权
        PTTRELEASETALKINGGROUP: 416, // 组呼放权
        LEAVETALKINGGROUP: 417, // 退出组呼
        PTTTALKINGGROUPEMERGENCYCALL: 418, // 紧急组呼
        BREAKOFFTALKINGGROUP: 419, // 组呼强拆
        ADDTALKINGGROUPTEMPUSER: 420, // 组呼添加临时用户
        BREAKINTALKINGGROUP: 421, // 组呼强插
        GETPDTGROUPINFO: 422, // 查询PDT用户当前组
        SETLISTENGROUP: 423 // 设置监听组
    },
    CONF: {
        CREATECONF: 501, // 创建音视频会议
        JOINCONF: 502, // 主动加入音视频会议
        ACCEPTAUDIOCONF: 503, // 音频被动入会
        ACCEPTVIDEOCONF: 504, // 视频被动入会
        REJECTAUDIOCONF: 505, // 音频拒接入会
        REJECTVIDEOCONF: 506, // 视频拒接入会
        EXITAUDIOCONF: 507, // 离开音频会议
        EXITVIDEOCONF: 508, // 离开视频会议
        ADDCONFMEMBERS: 509, // 增加与会成员
        HANGUPCONFMEMBER: 510, // 挂断成员
        CALLCONFMEMBER: 511, // 重呼成员
        ENDCONF: 512, // 结束会议
        MUTECONFMEMBER: 513, // 静音会议成员
        MUTECONF: 514, // 静音会议
        HOLDCONF: 515, // 保持会议
        UNHOLDCONF: 516, // 取消保持会议
        WATCHCONFMEMBER: 517, // 选看与会者
        WATCHMIXPICTURE: 518, // 选看多画面
        BROADCASTCONFMEMBER: 519, // 广播与会者
        BROADCASTMIXPICTURE: 520, // 广播多画面
        CANCELBROADCASTCONFMEMBER: 521, // 取消广播与会者
        CANCELBROADCASTMIXPICTURE: 522, // 取消广播多画面
        STARTCONFUPLOADWALL: 523, // 开始会议上墙
        STOPCONFUPLOADWALL: 524, // 停止会议上墙
        QUERYCONFLISTBYATTENDEE: 525, // 查看调度员所在的会议信息
        QUERYRECORDURLBYCONFID: 526, // 会议录制信息查询
        QUERYVWALLDISPLAYMATRIXINFO: 527, // 查询大屏上墙显示模式
        QUERYCONFWALLINFO: 528, // 查询大屏上墙图层
        SETCHAIRMANNAME: 529, // 设置主席名字
        SETSPOKENMEMBER: 530, // 指定发言方
        DELCONFMEMBER: 531, // 删除成员
        PROXYFLOORGROUP: 532, // 群组用户话权代理
        PROXYFLOORGATEWAY: 533, // 网关用户话权代理
        QUERYCONTINUOUSPRESENCEINFO: 534, // 查询多画面信息
        ACCEPTAPPLYFLOOR: 535, // 接受举手申请
        REJECTAPPLYFLOOR: 536, // 拒绝举手申请
        APPLYFLOOR: 537, // 举手申请
        SETCHAIRMAN: 538, // 切换会议主席
        PROLONGCONFTIME: 539, // 延长会议时间
        QUERYVDCADDRESSBOOK: 540, // 查询VDC通讯录
        QUERYCONFERENCELIST: 541, // 查询会议列表
        QUERYCONFERENCEINFO: 542, // 查询指定会议ID信息
        QUERYCONFEREEADDRESSBOOK: 543, // 查询与会人通讯录
        LOCKVIDEOSOURCE: 544, // 锁定视频源
        LOCKCONF: 545, // 锁定会议
        QUERYCONFERENCEBYID: 546, // 根据外部会议ID查询内部会议ID
        MODCONF: 547, // 修改会议
        DELCONF: 548, // 取消预约会议
        QUERYCASCONFINFOS: 549, //查询级联会议结构信息
        QUERYORGTREE: 550, //查询组织树
        QUERYAREAORGINFO: 551 , //查询SMC信息
        QUERYCONFURL: 552, // 查询会议入会链接
        SETTEXTTIPS: 553, //设置会议字幕横幅
        CLOSECONFMEMBERCAMERA: 554, // 关闭会议成员摄像头画面
    },
    SMS: {
        SENDDISPSMS: 601, // 短信发送
        SENDDISPMMS: 602, // 彩信发送
        SMSACK: 603, // 短彩信回执
        BATCHSMSACK: 604 // 批量短彩信回执
    },
    GIS: {
        SUBSCRIBEGIS: 701, // GIS订阅
        UNSUBSCRIBEGIS: 702, // GIS取消订阅
        QUERYGISSUBLIST: 703 // GIS订阅终端列表查询
    },
    QUERY: {
        QUERYTALKINGGROUP: 801, // 查询群组（过时）
        QUERYTALKINGGROUPV1: 802, // 查询群组
        QUERYTALKINGGROUPMEMBERS: 803, // 查询群组成员（过时）
        QUERYTALKINGGROUPMEMBERSV1: 804, // 查询群组成员
        QUERYDYNAMICGROUPMEMBERS: 805, // 查询动态组成员
        QUERYSTATICGROUP: 806, // 查询静态组（过时）
        QUERYSTATICGROUPV1: 807, // 查询静态组
        QUERYUSERLIST: 808, // 查询用户（过时）
        QUERYUSERLISTV1: 809, // 查询用户
        QUERYCAMERAS: 810, // 查询摄像头（过时）
        QUERYSPECIFIEDLEVELCAMERA: 811, // 查询指定层级的摄像头
        QUERYDECODER: 812, // 查询解码器
        QUERYDEPARTMENTLIST: 813, // 查询部门
        QUERYCAMERALEVEL: 814, // 查询摄像头层级
        QUERYCAMERALEVELPERMISSION: 815, // 查询摄像头层级权限
        QUERYTALKINGGROUPINFO: 816, // 查询群组属性
        QUERYPATCHGROUPINFO: 817, // 查询派接组属性
        QUERYTALKINGGROUPPATCHEDINFO: 818, // 查询群组被派接属性
        QUERYUSERINFO: 819, // 查询用户属性
        QUERYCAMERAINFO: 820, // 查询摄像头属性
        QUERYCAMERAPERMISSIONINFO: 821, // 查询摄像头权限开关
        QUERYCALLINFO: 822, // 查询视频呼叫信息
        QUERYDCINFO: 823, // 查询调度员属性
        QUERYUEINFO: 824, // 查询终端属性
        QUERYUEGISINFO: 825, // 查询终端GIS配置
        QUERYRECORD: 826, // 查询录音录像文件信息
        QUERYCAMERAGPSINFO: 827, // 获取所有摄像头GPS信息
        QUERYMRS: 828, // 查询录音录像服务器
        QUERYDEVICEIDRELATIONSHIP: 829, // 查询GBID和ISDN对应关系
        QUERYDYNAMICGROUP: 830, // 查询动态组
        QUERYPATCHGROUP: 831, // 查询派接组
        QUERYPATCHGROUPMEMBERS: 832, // 查询派接组成员
        QUERYCAMERASV1: 833, // 查询摄像头
        QUERYGISTRACK: 834, // 查询摄像头
        QUERYSUBNETRANGE: 835, // 查询所有的子网号段信息
        QUERYDCMANAGERRANGE: 836, // 查询调度员管理号段信息
        QUERYMANAGERDEPARTMENTLIST: 837, // 批量查询调度员管理部门
        QUERYANONYMOUSURL: 838, // 查询匿名播放录音录像URL
        QUERYHLSURL: 839, // 获取录音录像HLS地址
        QUERYADDRESSBOOKEXT: 840, // 查询扩展用户
        QUERYFUZZUSEREXT: 841, // 模糊查询用户
    },
    DEVICE: {
        GETSOUNDDEVICE: 901, // 查询扬声器和麦克风列表
        GETVOLUME: 902, // 查询扬声器音量
        SETVOLUME: 903, // 设置扬声器音量
        MUTESPEAKER: 904, // 静音扬声器
        UNMUTESPEAKER: 905, // 取消静音扬声器
        MUTEMIC: 906, // 静音麦克风
        UNMUTEMIC: 907, // 取消静音麦克风
        QUERYSOUNDDEVICE: 908, // 查询声卡设备
        ASSIGNSOUNDDEVICE: 909, // 切换声卡设备
        SENDDTMF: 910, // 二次拨号
        QUERYCAMERAABILITY: 911, // 查询本地摄像头能力
        STOPPLAYTONE: 912, // 停止播放放音
        GETVERSION: 913, // 版本号查询
        INITMRS: 914, // 初始化录音录像服务器
        FORCEINITMSP: 915, // 强制初始化MSP
        HIDEVIDEOWINDOW: 916, // 窗口隐藏
        WINDOWONTOP: 917, // 窗口置顶
        WINDOWDRAGENABLE: 918, // 窗口可拖动
        SHOWWINDOWBORDER: 919, // 窗口显示标题栏
        SETWINDOWINFO: 920, // 修改窗口位置和大小
        GETRESOLUTION: 921, // 获取屏幕分辨率
        SNAPSHOT: 922, // 截图
        STARTLOCALRECORD: 923, // 开始本地录音录像
        STOPLOCALRECORD: 924, // 关闭本地录音录像
        PLAYAUDIOSHORTMSG: 925, // 语音短消息生成amr文件
        CREATEWINDOW: 926, // 创建用户视频窗口
        DESTROYWINDOW: 927, // 释放用户视频窗口
        RINGTYPE: 928, // 振铃开关
        SETLINKEDPHONE: 929, // 绑定硬话机
        SETRINGVOLUME: 930, // 设置振铃音量
        MUTEGROUP: 931, // 静音群组
        UNMUTEGROUP: 932, // 取消静音群组
        SETGROUPVOLUME: 933, // 设置群组扬声器音量
        GETMSPVERSION: 934, // 获取MSP版本号
        CHECKMSPISINSTALL: 935, // 检查MSP是否已安装
        SETMEDIAMODE:936, // 设置媒体透传开关
        UPGRADEMSPVERSION:937, // MSP版本升级或回退
        SETLOCALRECORDPARAM:938, // 设置本地录音录像位置
        STARTWINDOWSHARE:939, // 开始共享桌面
        STOPWINDOWSHARE:940, // 停止共享桌面
        WAVTRANSFERPCM:941, // wav文件转pcm格式
        CHANGELANGUAGE:942, // 修改msp语音提示音的语言（中文chinese、英文english）
        SUBSCRIBEEVENT:943, // 订阅事件
        DESUBSCRIBEEVENT:944, // 取消订阅事件
    },
    REGISTER: {
        EVENTREGISTER: 1001
    },
    WEBSOCKET: {
        CHANGEMDCIP: 1101,
        GETLOCALIP: 1102
    },
    UTIL: {
        CLOSEWSSFLOWWINDOW: 1201,
        RESTFULREQUEST: 1202
    },
    AI: {
        GETABSTRACT: 1301,
        AUDIO2TEXT: 1302,
        CHAT: 1303,
        TRANSLATE: 1304,
        CONF2TEXT: 1305
    },
}

function printConsoleLog(param) {
    var date = new Date();
    var year = date.getFullYear();
    var month = date.getMonth() + 1;
    month = month < 10 ? "0" + month : month;
    var day = date.getDate();
    day = day < 10 ? "0" + day : day;
    var hour = date.getHours();
    hour = hour < 10 ? "0" + hour : hour;
    var minute = date.getMinutes();
    minute = minute < 10 ? "0" + minute : minute;
    var second = date.getSeconds();
    second = second < 10 ? "0" + second : second;
    var msecond = date.getMilliseconds();
    msecond = msecond < 10 ? "0" + msecond : msecond;
    var current = year + "-" + month + "-" + day + " " + hour + ":" + minute + ":" + second + "." + msecond;
    console.log('[' + current + '] ' + param);
}

function xmlToJson(xml) {
    let obj = {};
    if (xml.nodeType === 1) {
        if (xml.attributes.length > 0) {
            obj["@attributes"] = {};
            for (let j = 0; j < xml.attributes.length; j++) {
                let attribute = xml.attributes.item(j);
                obj["@attributes"][attribute.nodeName] = attribute.nodeValue;
            }
        }
    } else if (xml.nodeType === 3) {
        return xml.nodeValue.trim();
    }

    let textContent = '';
    if (xml.hasChildNodes()) {
        for (let i = 0; i < xml.childNodes.length; i++) {
            let item = xml.childNodes.item(i);
            if (item.nodeType === 3) {
                textContent += item.nodeValue;
            } else {
                let nodeName = item.tagName;
                let childObj = xmlToJson(item);
                if (nodeName in obj) {
                    if (!Array.isArray(obj[nodeName])) {
                        obj[nodeName] = [obj[nodeName]];
                    }
                    obj[nodeName].push(childObj);
                } else {
                    obj[nodeName] = childObj;
                }
            }
        }
    }

    let trimmedText = textContent.trim();
    if (trimmedText) {
        return trimmedText;
    }

    if (Object.keys(obj).length === 0) {
        return '';
    }

    return obj;
}

function printLog(msg, isEvent) {
    if (msg["xml"]) {
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(msg.xml, "text/xml");
        const json = xmlToJson(xmlDoc.documentElement);
        msg["data"] = json;     
        delete msg["xml"];
    }

    if (typeof uiManager === "undefined") {
        return;
    }
    if (uiManager != undefined && uiManager.isSilence) {
        if (msg["eventName"] == "OnRecvGISNotify" ||
            msg["eventName"] == "OnUserStatusNotify") {
            return;
        }
    };

    var logMsg = 'Event';
    if (isEvent == null) {
        uiManager.insertResponseEditor(msg);
        return;
    }

    var date = getCurrentDate();// new Date().format("yyyy-MM-dd hh:mm:ss");
    $('#log-area').val($('#log-area').val() + '[' + date + '] ' + logMsg + ': ' + JSON.stringify(msg) + '\n');
    $('#log-area').scrollTop($('#log-area')[0].scrollHeight);
}

async function serverLogger(logLevel, logContent) {
    return;
    try {
		let apiUrl = "https://sdkserver.cloudicp.huawei.com:8043/jssdklogserver/v1/logger/normal";
		let isdn = cloudICP.userInfo["isdn"];
 
        const logPayload = {
            isdn: isdn,
            logLevel: logLevel,
            logContent: logContent
        };
		
        const response = await fetch(apiUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(logPayload),
        });
 
        if (!response.ok) {
            console.error(`HTTP Response Status: ${response.status}`);
        }
		
    } catch (error) {
        console.error('Fatal Error: ', error.message);
    }
}

function getCurrentDate() {
    var date = new Date();
    var year = date.getFullYear();
    var month = date.getMonth() + 1;
    month = month < 10 ? "0" + month : month;
    var day = date.getDate();
    day = day < 10 ? "0" + day : day;
    var hour = date.getHours();
    hour = hour < 10 ? "0" + hour : hour;
    var minute = date.getMinutes();
    minute = minute < 10 ? "0" + minute : minute;
    var second = date.getSeconds();
    second = second < 10 ? "0" + second : second;
    var msecond = date.getMilliseconds();
    msecond = msecond < 10 ? "0" + msecond : msecond;
    var current = year + "-" + month + "-" + day + " " + hour + ":" + minute + ":" + second + "." + msecond;
    return current;
}

function eventHandle(jsonObject) {
    var data = jsonObject.value;
    console.log("eventHandle:", data)
    if (data['eventName'] != undefined) {
        var cmd = data['eventName']
    }
    if (data['rsp'] != undefined) {
        var rsp = data['rsp']
    }
    if (data['value'] != undefined) {
        var value = data['value']
    }

    if ("OnCallConnect" == cmd || "OnConfConnect" == cmd) {
        if ("3003" == rsp || "3006" == rsp) {
            if (undefined != value.wssUrl && undefined != value.cid) {
                // CAD一机多屏，worker分发被订阅事件给多个窗口时，仅呼叫建立/接通窗口建立媒体通道
                if (jsonObject.dstTabPageId && jsonObject.dstTabPageId != tabPageId) {
                    console.log('video OnCallConnect, dstTabPageId is not me, not create player !!!');
                    return;
                }
                console.log('video OnCallConnect, create player !!!');
                var strWssUrl = value.wssUrl;
                var strCid = value.cid;
                var iPos = strWssUrl.lastIndexOf(':')
                iPort = parseInt(strWssUrl.substr(iPos+1, strWssUrl.length - iPos - 1));
                iWidth = value["width"];
                iHeight = value["height"];
                //iWidth = "480";
                //iHeight = "640";
                /////////////////////////////////// 调用——start
                if (!window.yuvIndex) {
                    window.yuvIndex = 1;
                } else {
                    window.yuvIndex++;
                    window.yuvIndex %= 17;
                    window.yuvIndex = window.yuvIndex == 0 ? 1 : window.yuvIndex;
                }
                const notifyMSP = function () {
                    console.info("调用改变分辨率接口");
                };
                const box = document.getElementById(`yuv-player-00${window.yuvIndex}`);
                console.log('wssflow create player, iPort=%d, iWidth=%d, iHeight=%d, strWssUrl=%s, window.yuvIndex=%d', iPort, iWidth, iHeight, strWssUrl, window.yuvIndex);
                console.info('box---------', box)
                box.style.width = iWidth + 'px';
                box.style.height = iHeight + 'px';
                new CREATE_PLAYER_DEMO({
                    wsUrl: strWssUrl,
                    port: iPort,
                    box,
                    sharpType: {
                        width: iWidth,
                        height: iHeight
                    },
                    cid: strCid,
                    tabPageId: tabPageId,
                    changeCB: notifyMSP,
                });
                ///////////////////////////////////——end
                return;
            }
        }
    }

    switch (cmd) {
        case "OnModifyPasswordNotify":
            if (rsp == "0") {
                $("#logined-user").text(Config.i18n.common.label.usernotlogined);
            }
            break;
        default:
            break;
    }
}

function sendMsg2ShareWorker(messageType, operateId, param){ 
    var toWorkJsonMsg = {};
    toWorkJsonMsg['type'] = messageType;
    toWorkJsonMsg['operateId'] = operateId;
    toWorkJsonMsg['tabPageId'] = tabPageId;
    toWorkJsonMsg['value'] = param;
    if (!param['funcId'] && param["callback"]) {
        funcMap[funcId] = param["callback"];
        if ('onMediaNotify' == param.eventName) {
            mediadataFuncId = funcId;
        } else if ('OnWebcodecsSupport' == param.eventName) {
            webcodecsSupportFuncId = funcId;
        } else if ('OnWebcodecsNotSupport' == param.eventName) {
            webcodecsNotSupportFuncId = funcId;
        }
        param['funcId'] = funcId;
        // 事件注册登记的回调会被工作线程反复调用，需要一直保留，不能按单次接口回调释放
        var isEventCallback = (messageType == MessageType.EVENT && operateId == ReqEnum.REGISTER.EVENTREGISTER);
        if (isEventCallback) {
            eventCallbackFuncIds[funcId] = true;
        } else {
            // worker 一直没有应答时，回调会一直留在 funcMap 里直到页面卸载；
            // 超过 5 分钟仍未应答的单次接口回调在此释放
            (function(asyncFuncId) {
                setTimeout(function() {
                    if (asyncFuncId >= INIT_FUNCID_OVER_NUM
                        && asyncFuncId != mediadataFuncId
                        && asyncFuncId != webcodecsSupportFuncId
                        && asyncFuncId != webcodecsNotSupportFuncId) {
                        delete funcMap[asyncFuncId];
                    }
                }, 300000);
            })(funcId);
        }
        funcId++;
    }
    if(window.myWorker) {
        var jsonMsg = JSON.stringify(toWorkJsonMsg, function(key, val) {
                        return val;
                    });
        window.myWorker.port.postMessage([jsonMsg]);
    }
};

// 检查浏览器是否支持worker
function IsSupportWorker() {
    if (typeof(Worker) === 'undefined')	// 使用Worker前检查一下浏览器是否支持
        $("#showResult").val(' Sorry! No Web Worker support.. ');
    else {
        $("#showResult").val(' Success! The Web Worker support.. ');
        if(window.w){
            printLog("window.w is exist!");
        }else{
            printLog("window.w is not exist!");
        }
    }
};

string2Json = function(strJson) {
	try {
		var a = JSON.parse(strJson, function(k, v) {
			if (null != v && v.indexOf && v.indexOf('function') > -1) {
				return eval("(function(){return " + v + " })()");
			} else if (null != v && v.indexOf && v.indexOf('=>') > -1) { // 支持箭头函数
				return eval("(function(){return " + v + " })()");
			}
			return v;
		});
		return a;
	} catch (e) {
		//alert(e); // error in the above string (in this case, yes)!
		console.log('parse json error: ' + strJson);
		return null;
	}
};

json2String = function(jsonObject) {
	var jsonStrMsg = JSON.stringify(jsonObject, function(key, val) {
		if (typeof val === 'function') {
			return val + '';
		}
		return val;
	});
	return jsonStrMsg;
};

function isJSON(strJson) {
    try {
        var obj = JSON.parse(strJson);
        return true;
    } catch(e) {
        return false;
    }
}

function isNumber(param) {
    if (undefined == param || "" == param) {
		return false;
	}
	var regex = /^[1-9]+[0-9]*$/;
	if (regex.test(param) || /^0$/.test(param)) {
		return true;
	}
	return false;
}

function getDecodeTypeByArch() {
    const ua = navigator.userAgent.toLowerCase();
    const platform = navigator.platform.toLowerCase();
    var iRet = 0;
  
    // 判断是否为 ARM 架构（包含 aarch64/arm64）      
    const isARM =
      ua.includes("aarch64") ||
      ua.includes("arm64") ||
      platform.includes("aarch64") ||
      ua.includes("arm") ||
      platform.includes("arm");

    // 判断是否为 linux X86_64 架构      
    const is_Linux_X86_64 =
      (ua.includes("x86_64") && ua.includes("linux")) ||
      (platform.includes("x86_64") && platform.includes("linux"))

    // 判断是否为 window 系统      
    const is_Win_X86_64 =
      ua.includes("win32") || 
      ua.includes("win64") ||
      platform.includes("win32") || 
      platform.includes("win64")
    
    if (is_Win_X86_64) {
        iRet = 0;
    } else if (isARM) {
        iRet = 1;
    } else if (is_Linux_X86_64) {
        iRet = 2;
    }
  
    return iRet; // 0:window（硬解码）  1:arm（软解码）  2:Linux_X86_64（软解码）     
}

// 与workerJs第二次握手后，status: 1，则isInit: true
var isInit = false;
var sdkVersion = "026.100.090";
const _mediaWssMap = new Map();
var cloudICP;

(function(root, factory) {
    if (typeof define === 'function' && define.amd) {
        // AMD. Register as an anonymous module.
        define([], factory);
    } else if (typeof exports === 'object') {
        // Node. Does not work with strict CommonJS, but
        // only CommonJS-like environments that support module.exports,
        // like Node.
        module.exports = factory();
    } else if (this == undefined) {
        window.ICPSDK = factory();
    } else {
        // Browser globals (root is window)
        root.ICPSDK = factory();
    }
}(this, function() {
    function ICPSDK(config) {
        sessionStorage.setItem('isDebug',0);
        sessionStorage.setItem('isLog',0);
        sessionStorage.setItem('encodeType','H264');
		var iSystemType = getDecodeTypeByArch();
		switch (iSystemType) {
			case 0:
				config["systemType"] = "windows";
				break;
			case 1:
				config["systemType"] = "arm64";
				break;
			case 2:
				config["systemType"] = "amd64";
				break;
		}
		// ARM 不设缺省：保持 undefined，建流时按浏览器 webcodecs 能力自动决策（支持则用 webcodecs，否则 wasm）
		if (undefined == config["decodeType"] && 1 != iSystemType) {
			config["decodeType"] = iSystemType;
		}

        this.dispatch = {};
        this.config = config;
        this.isSwitched = false;
        this.dispatch.auth = new ICP_Dispatch_Auth();
        this.dispatch.event = new ICP_Dispatch_Event();
        this.dispatch.gis = new ICP_Dispatch_GIS();
        this.dispatch.sms = new ICP_Dispatch_Sms();
        this.dispatch.voice = new ICP_Dispatch_Voice();
        this.dispatch.video = new ICP_Dispatch_Video();
        this.dispatch.group = new ICP_Dispatch_Group();
        this.dispatch.webSocket = new ICP_Dispatch_WebSocket();
        this.dispatch.device = new ICP_Dispatch_Device();
        // 麦克风权限全局状态：granted/denied/prompt/unknown，由 NoPlugin 的 initMicPermission 初始化/刷新
        this.dispatch.device.micPermission = 'unknown';
        this.dispatch.query = new ICP_Dispatch_Query();
        this.dispatch.conf = new ICP_Dispatch_Conf();
        this.dispatch.util = new ICP_Dispatch_Util();
        this.util = new ICP_Dispatch_Util();
        this.dispatch.noplugin = new ICPSDK_Dispatch_NoPlugin();
        this.dispatch.broadcastinfo = new ICP_Dispatch_BroadCastInfo();
        this.dispatch.ai = new ICP_Dispatch_Ai();
        this.ringVolume = 50;
		this.userInfo = {
			"session": "",
			"isdn": "",
			"sdkVersion": sdkVersion
		};
		this.pcmChunksCaller = [];
		this.pcmChunksCallee = [];
        cloudICP = this;
        cloudICP.config["mspVersion"] = sdkVersion;
        
        if (!!window.SharedWorker && !window.myWorker) {
            printConsoleLog('---- create new worker ----');
            window.myWorker = new SharedWorker("./js/huaweiSDK/worker.js");
            cloudICP.dispatch.util.initFuncMap();
            window.myWorker.port.onmessage = function (e) {
                var jsonMsg = e.data;
                // 已登录时 SharedWorker 会在页面握手前单独推送登录上下文，外层和 value 均可为 JSON。
                // 先识别这类纯数据消息，避免旧 string2Json 的函数还原或报错日志接触会话内容。
                // 其他消息仍沿用原解析器、回调和初始化次序。上下文不写入全局的上一条事件 jsonObject。
                if (typeof jsonMsg === 'string' && jsonMsg.indexOf('"loginContext"') !== -1) {
                    try {
                        var loginMessage = JSON.parse(jsonMsg);
                        if (loginMessage.type === "loginContext") {
                            var ctxValue = loginMessage.value;
                            if (typeof ctxValue === 'string') ctxValue = JSON.parse(ctxValue);
                            if (ctxValue && typeof ctxValue === 'object' && !Array.isArray(ctxValue)) {
                                cloudICP.userInfo["session"] = ctxValue.session || "";
                                cloudICP.userInfo["ws"] = ctxValue.ws || "";
                                cloudICP.userInfo["param"] = ctxValue.param || "";
                                cloudICP.userInfo["isdn"] = ctxValue.isdn || "";
                            }
                            return;
                        }
                    } catch (e) {
                        // 畸形上下文不能触发握手，也不能打印含有登录参数的原报文。
                        return;
                    }
                }
                jsonObject = string2Json(jsonMsg)

                if (jsonObject.value != undefined && jsonObject.value != "" && typeof jsonObject.value == 'string') {
                    if (isJSON(jsonObject.value)) {
                        jsonObject.value = string2Json(jsonObject.value);
                    } else if (jsonObject.type == "log") {
                        console.log(jsonObject.value)
                    }
                }

                if (tabPageId == undefined) {
                    console.log("---- initializing the MSP ----")
                    if (jsonObject['tabPageId'] != undefined && jsonObject['tabPageId'] != "") {
                        tabPageId = jsonObject['tabPageId']
                    } else if(jsonObject.value != "" && jsonObject.value != undefined) {
                        if (jsonObject['value']['tabPageId'] != undefined && jsonObject['value']['tabPageId'] != "") {
                            tabPageId = jsonObject['value']['tabPageId']
                        }
                    }
                    if (!config["serverAddress"]) {
                        printLog('serverAddress is invalid.');
                        cloudICP.dispatch.util.log({ "logLevel": "error", "logMsg": "serverAddress is invalid" });
                        throw new Error("serverAddress is invalid");
                        return;
                    }
                    
                    if (!config["serverDomain"]) {
                        config["serverDomain"] = "sdkserver.cloudicp.huawei.com";
                    }

                    if (undefined == config["sdkStatusNotify"] || typeof config["sdkStatusNotify"] != "function") {
                        printLog('sdkStatusNotify is invalid.');
                        cloudICP.dispatch.util.log({ "logLevel": "error", "logMsg": "sdkStatusNotify is invalid" });
                        throw new Error("sdkStatusNotify is invalid");
                        return;
                    }
    
                    if (!config["localMediaServiceWSPort"] || !cloudICP.dispatch.util.checkPort(config["localMediaServiceWSPort"])) {
                        config["localMediaServiceWSPort"] = "17802";
                    }

                    if (!config["localMediaDataServiceWSPort"] || !cloudICP.dispatch.util.checkPort(config["localMediaDataServiceWSPort"])) {
                        config["localMediaDataServiceWSPort"] = "17803";
                    }
                
                    if (!config["localDeamonServiceWSPort"] || !cloudICP.dispatch.util.checkPort(config["localDeamonServiceWSPort"])) {
                        config["localDeamonServiceWSPort"] = "17801";
                    }
            
                    if (undefined == config["videoConfLocalWindow"]) {
                        config["videoConfLocalWindow"] = true;
                    } else {
                        config["videoConfLocalWindow"] = config["videoConfLocalWindow"];
                    }
            
                    if (undefined == config["demo_wssflow_enable"]) {
                        config["demo_wssflow_enable"] = false;
                    } else {
                        config["demo_wssflow_enable"] = config["demo_wssflow_enable"];
                    }
            
                    if (undefined == config["websocketLinkCheckEnable"]) {
                        config["websocketLinkCheckEnable"] = false;
                    }
            
                    if (!config["serverWSPort"]) {
                        config["serverWSPort"] = "8002";
                    }
            
                    if (!config["serverHttpPort"]) {
                        config["serverHttpPort"] = "8002";
                    }
            
                    if (!config["debugMode"] || (config["debugMode"] != "true" && config["debugMode"] != "false") || config["debugMode"] == "false") {
                        config["debugMode"] = false;
                    } else {
                        config["debugMode"] = true;
                    }
                                
                    if (!config["mode"]) {
                        config["mode"] = "window";
                    }
            
                    if (!config["ringFlag"]) {
                        config["ringFlag"] = "0";
                    }
            
                    if (!config["ssl_enable"]) {
                        config["ssl_enable"] = true;
                    }

                    if (config["sdkStatusNotify"]) {
                        funcMap["sdkStatusNotify"] = config["sdkStatusNotify"];
                        delete config["sdkStatusNotify"];
                        config["funcId"] = "sdkStatusNotify";
                    }
            
                    config["sdkServerHttpTimeout"] = "60000";
                    sendMsg2ShareWorker(MessageType.LIFECYCLE, ReqEnum.LIFECYCLE.INITMSP, config);
		
                    return;
                }

                // 旧 Demo 的 registerEvent 会同步调用检查 isInit 的接口，先按完成握手的状态放行。
                if (isInit != true) {
                    isInit = true;
                }

                if (config["isDemo"] && !config["isRegister"]) {
                    console.log("demo page start register event")
                    registerEvent();
                    config["isRegister"] = true;
                }

                do {
                    if (typeof jsonObject.value.funcId == 'undefined') {
                        break;
                    }

                    var tempFuncId = jsonObject.value.funcId

                    if (jsonObject.value.logType != undefined) {
                        delete jsonObject.value.logType
                    }

                    if ("sdkStatusNotify" == jsonObject.value.funcId) {
                        console.log("---- invoke the sdkStatusNotify function ----")
                        delete jsonObject.value.funcId;
                        if (jsonObject["value"]["status"] == "1") {
                            isInit = true;
                        }

                        if (false == window.isSecureContext && undefined != jsonObject.value.status) {
                            jsonObject.value.status = '5';
                            jsonObject.value.desc = "browser context is not in a secure environment, so the computer's microphone and speakers cannot be used and need to be adjusted.";
                        }
                        
                        funcMap["sdkStatusNotify"](jsonObject.value);
                        break;
                    }
                    if (MessageType.WORKER_REQUEST == jsonObject.type) {
                        console.log("[worker_request] funcId:", jsonObject.value.funcId, 'value=', jsonObject.value.value)
                    }
                    console.log("---- invoke the callback function ----")
                    delete jsonObject.value.funcId;
                    if (typeof funcMap[tempFuncId] != 'undefined') {
                        // 根据funcId调用缓存中的回调函数
                        funcMap[tempFuncId](jsonObject.value);
                        // 释放 sendMsg2ShareWorker 为单次接口调用动态申请的数字 funcId 回调，避免轮巡长保场景下累积。
                        // 仅释放数字 key（>=1000）中的单次接口回调；事件注册登记的回调（eventCallbackFuncIds）会被反复调用，
                        // 和音视频数据/编解码能力事件回调一样保留。字符串 key 为事件处理回调（如 sdkStatusNotify），
                        // 以及 FUNCID_ENUM 静态注册项（1~45）均不能释放。
                        if ('number' == typeof tempFuncId && tempFuncId >= INIT_FUNCID_OVER_NUM
                            && !eventCallbackFuncIds[tempFuncId]
                            && tempFuncId != mediadataFuncId
                            && tempFuncId != webcodecsSupportFuncId
                            && tempFuncId != webcodecsNotSupportFuncId) {
                            delete funcMap[tempFuncId];
                        }
                    }
                } while (false)

                // isdn存在则为登陆或登出接口
                if (jsonObject["isdn"] != undefined && typeof jsonObject["isdn"] != "undefined") {
                    console.log("---- update the user isdn to", jsonObject["isdn"], " ----");
                    setTimeout(() => {
                        cloudICP.dispatch.noplugin.getDeciveDetail();
                    }, 500);                    
                    if (config["isDemo"]) {
                        if (jsonObject["isdn"] != "" && jsonObject["value"]["rsp"] == "0") { // 登录接口
                            $("#logined-user").text(Config.i18n.common.label.user + jsonObject["isdn"]);
                        } else if (jsonObject["isdn"] == "" && jsonObject["value"]["rsp"] == "0") { // 登出接口
                            $("#logined-user").text(Config.i18n.common.label.usernotlogined);
                        }
                    }
                }

                if (jsonObject.value.eventName != undefined && jsonObject.value.eventName != "" && config["isOpenEventHandle"]) {
                    console.log("handle event")
                    eventHandle(jsonObject)
                }

                if (jsonObject["value"] != undefined && jsonObject["value"]["desc"] == 'modify mdcip success !') {
                    console.log("entry print mdc mod");
                    if (jsonObject["value"]["mdcip"]) {
                        config["mdcip"] = jsonObject["value"]["mdcip"];
                        delete jsonObject["value"]["mdcip"];
                    }
                    jsonObject.event = json2String(jsonObject.value).replace(/[\'\"\\\/\b\f\n\r\t]/g, '');
                    printLog(jsonObject.value, true);
                }

            }
            sendMsg2ShareWorker(MessageType.LIFECYCLE, ReqEnum.LIFECYCLE.REGISTERPAGE, "");
        } else {
            IsSupportWorker();
            printLog("++++ 浏览器不支持SharedWorker ++++");
        }
    }
    return ICPSDK;
}));

ICPSDK.prototype.getSdkServerUrl = function () {
    return "https://" + this.config["serverDomain"] + ":" + this.config["serverHttpPort"] + "/sdkserver";
}

function ICP_Dispatch_Auth() {  
};

function ICP_Dispatch_Event() {  
};

function ICP_Dispatch_GIS() {  
};

function ICP_Dispatch_Sms() {  
};

function ICP_Dispatch_Voice() {  
};

function ICP_Dispatch_Video() {  
};

function ICP_Dispatch_Group() {  
};

function ICP_Dispatch_WebSocket() {  
};

function ICP_Dispatch_BroadCastInfo() {  
};

function ICP_Dispatch_Device() {  
	this.isDTMFDone = true;
	this.recordsArr = [];
	this.audioDevices = [];
	this.videoDevices = [];
	this.frameRate = null;
	this.width = null;
	this.height = null;
};

function ICP_Dispatch_Query() {  
};

function ICP_Dispatch_Conf() {  
};

function ICP_Dispatch_Util() {
};

function ICP_Dispatch_Ai() {  
};

/**
 * login module
 * @param {Object} param {
 *  param: ,
 *  interface: 
 * }
 */
ICP_Dispatch_Auth.prototype.unifiedLogin = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.AUTH.UNIFIEDLOGIN, param);
}

ICP_Dispatch_Auth.prototype.unifiedLogout = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.AUTH.UNIFIEDLOGOUT, param);
}

ICP_Dispatch_Auth.prototype.unifiPasswordChange = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.AUTH.UNIFIPASSWORDCHANGE, param);
}

ICP_Dispatch_Auth.prototype.GetLoginStatus = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.AUTH.GETLOGINSTATUS, param);
}

async function downloadFile(url, result) {
	try {
		const response = await fetch(url);
		if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
		
		const blob = await response.blob();
		const blobUrl = URL.createObjectURL(blob);
		
		const a = document.createElement('a');
		a.href = blobUrl;
		a.download = url.split('/').pop();
		document.body.appendChild(a);
		a.click();
		
		// 清理内存
		URL.revokeObjectURL(blobUrl);
		document.body.removeChild(a);
		result.rsp = "0";
		result.desc = 'success';
	} catch (error) {
		result.rsp = "-3";
		result.desc = 'failure: ' + error;
	}
}

ICP_Dispatch_Auth.prototype.configSdkserverDNS = function (param) {	
    var result = {
        "rsp": "0",
        "desc": "success"
    };
	if (undefined == param) {
		console.error('configSdkserverDNS: param is not invalid.');
        result["rsp"] = "-2";
		result["desc"] = "configSdkserverDNS: param is not invalid.";
		param["callback"](result);
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		console.error('configSdkserverDNS: callback is not a function.');
        result["rsp"] = "-2";
		result["desc"] = "configSdkserverDNS: callback is not a function.";
		param["callback"](result);
		return;
	}

	if (!cloudICP.util.checkIp(param["mdcip"])) {
        result["rsp"] = "-2";
		result["desc"] = "configSdkserverDNS: param'mdcip is invalid";
		param["callback"](result);
		return;
    }  

    if (undefined == param["checkDNS"]) {
        result["rsp"] = "-2";
		result["desc"] = "configSdkserverDNS: param'checkDNS not get";
		param["callback"](result);
		return;
    }
    
    if (undefined == param["isDownload"]) {
        param["isDownload"] = false;
    }

    var url = "";
    var loginUser = Date.now();
    var strUrl = "";
    if (!param["checkDNS"]) { // 如果不是判断是否dns是否已经配置并且是正确的，而是下载请求
        strUrl = "http://" + param["mdcip"] + ":8002/sdkserver/v1/nocertrequest/" + loginUser + "/getSdkserverLocalDNS?mdcip="
         + param["mdcip"] + "&checkDNS=false" + "&systemType=" + cloudICP.config.systemType;
        const strTempUrl = strUrl.replace("https://", "http://");
        url = strTempUrl.replace("8002", "8001");
    } else { // 判断本地sdkserver的DNS是否正确使用域名发送请求
        strUrl = cloudICP.getSdkServerUrl() + "/v1/nocertrequest/" + loginUser + "/getSdkserverLocalDNS?mdcip="
         + param["mdcip"] + "&checkDNS=true" + "&systemType=" + cloudICP.config.systemType;
        url = strUrl;
    }

    var loginParam = { "loginUser": loginUser.toString()};
    var ajaxCfg = {
        "type": "GET",
        "url": url,
        "async": true,
        "data": loginParam,
        "callback": function(data) {
            if (data["rsp"] == "-1") { // https请求发送失败，需要bat脚本重新配置sdkserver本地DNS，如果是网络问题，暂且统一重新配置。
                result.desc = 'The https request for the "' + url + '" failed.';
                result.rsp = "-1";
                param["callback"](result);
            } else if ("-6" == data["rsp"]) {
                result["rsp"] = data["rsp"];
                var strDownloadUrl = "http://" + param["mdcip"] + ":8009/" + data.downloadId + "_confSdkDNS.exe";
                if (cloudICP.config.systemType.includes('arm')) {
                    strDownloadUrl = "http://" + param["mdcip"] + ":8009/" + data.downloadId + "_installcertsdns_arm64.deb";
                } else if (cloudICP.config.systemType.includes('amd')) {
                    strDownloadUrl = "http://" + param["mdcip"] + ":8009/" + data.downloadId + "_installcertsdns_amd64.deb";
                }
                if (!!data["downloadId"]) {
                    result["downloadUrl"] = strDownloadUrl;	
                    if (param["isDownload"]) {
                        downloadFile(strDownloadUrl, result);	
                    }	
                }
                result["desc"] = "configSdkserverDNS: Failed to obtain real-time mdcip value.";				
                param["callback"](result);			
            } else if (data["rsp"] == "0") {
                if (!param["checkDNS"]) { // 如果不是判断是否dns是否已经配置并且是正确的，而是下载请求
                    var strDownloadUrl = "http://" + param["mdcip"] + ":8009/" + data.downloadId + "_confSdkDNS.exe";
                    // var strDownloadUrl = "https://" + param["mdcip"] + ":8010/" + data.downloadId + "_confSdkDNS.exe";
                    if (cloudICP.config.systemType.includes('arm')) {
                        strDownloadUrl = "http://" + param["mdcip"] + ":8009/" + data.downloadId + "_installcertsdns_arm64.deb";
                    } else if (cloudICP.config.systemType.includes('amd')) {
                        strDownloadUrl = "http://" + param["mdcip"] + ":8009/" + data.downloadId + "_installcertsdns_amd64.deb";
                    }
                    result.desc = "link is downloading...";
                    result["downloadUrl"] = strDownloadUrl;	
                    param["callback"](result);	
                    if (param["isDownload"]) {
                        downloadFile(strDownloadUrl, result);	
                    }		
                } else { // 如果是判断dns是否正确
                    if (data.mdcip.includes(param["mdcip"])) {
                        // 新增bdcip域名连接测试
                        if (data.bdcip) {
                            let canConnect = false;
                            const bdcipList = data.bdcip.split(',');
                            
                            // 为每个bdcip生成域名并测试连接
                            const testConnections = bdcipList.map(ip => {
                                return new Promise((resolve) => {
                                    // 去掉IP中的点号
                                    const ipWithoutDots = ip.replace(/\./g, '');
                                    // 生成域名
                                    const domain = `bdc${ipWithoutDots}.eapp610.huawei.com`;
                                    // 生成wssurl地址
                                    const wssUrl = `wss://${domain}:8029`;
                                    
                                    // 尝试连接
                                    testWebSocketConnection(wssUrl, (success) => {
                                        resolve(success);
                                    });
                                });
                            });
                            
                            // 等待所有连接测试完成
                            Promise.all(testConnections).then(results => {
                                // 如果所有连接都失败
                                if (results.every(success => success === false)) {
                                    result.rsp = "-1";
                                    result.desc = "All bdcip domain connections failed.";
                                }
                                
                                // 继续原有的mdcip判断逻辑
                                result["desc"] = "The local DNS of the SDK server has been configured successfully. You do not need to download the intall.exe again to reconfigure it.";
                                param["callback"](result);
                            }).catch(() => {
                                // 如果发生异常，保持原有逻辑
                                result["desc"] = "The local DNS of the SDK server has been configured successfully. You do not need to download the intall.exe again to reconfigure it.";
                                param["callback"](result);
                            });
                        } else {
                            result["desc"] = "The local DNS of the SDK server has been configured successfully. You do not need to download the intall.exe again to reconfigure it.";
                            param["callback"](result);
                        }
                    } else { // 需要下载脚本更新dns，因为mdcip地址与目标环境不匹配
                        result.desc = "The domain name address of the local SDK server is inconsistent with the MDCIP address of the target environment server.";
                        result.rsp = "-1";
                        param["callback"](result);
                    }
                }
            } else {
                result["rsp"] = "-7";
                result["desc"] = "configSdkserverDNS: get download url of confSdkDNS.exe failure.";
                if (cloudICP.config.systemType.includes('arm')) {
                    result["desc"] = "configSdkserverDNS: get download url of installcertsdns_arm64.deb failure.";
                } else if (cloudICP.config.systemType.includes('amd')) {
                    result["desc"] = "configSdkserverDNS: get download url of installcertsdns_amd64.deb failure.";
                }
                param["callback"](result);
            }
        }
    }

	cloudICP.util.ajax(ajaxCfg);
}

// 辅助函数：测试WebSocket连接
function testWebSocketConnection(url, callback) {
    let ws;
    const timeout = setTimeout(() => {
        if (ws) {
            ws.close();
        }
        callback(false);
    }, 5000); // 5秒超时
    
    try {
        ws = new WebSocket(url);
        
        ws.onopen = function() {
            clearTimeout(timeout);
            ws.close();
            callback(true);
        };
        
        ws.onerror = function() {
            clearTimeout(timeout);
            callback(false);
        };
    } catch (e) {
        clearTimeout(timeout);
        callback(false);
    }
}

/**
 * voice module
 * @param {Object} param {
 *  param: ,
 *  interface: 
 * }
 */
ICP_Dispatch_Voice.prototype.dial = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.DIAL, param);
}

ICP_Dispatch_Voice.prototype.answer = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.ANSWER, param);
}

ICP_Dispatch_Voice.prototype.reject = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.REJECT, param);
}

ICP_Dispatch_Voice.prototype.release = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.RELEASE, param);
}

ICP_Dispatch_Voice.prototype.intercept = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.INTERCEPT, param);
}

ICP_Dispatch_Voice.prototype.hold = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.HOLD, param);
}

ICP_Dispatch_Voice.prototype.unhold = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.UNHOLD, param);
}

ICP_Dispatch_Voice.prototype.transfer = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.TRANSFER, param);
}

ICP_Dispatch_Voice.prototype.cancelTransfer = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.CANCELTRANSFER, param);
}

ICP_Dispatch_Voice.prototype.breakOff = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.BREAKOFF, param);
}

ICP_Dispatch_Voice.prototype.halfDial = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.HALFDIAL, param);
}

ICP_Dispatch_Voice.prototype.releaseHalfDial = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.RELEASEHALFDIAL, param);
}

ICP_Dispatch_Voice.prototype.closeHalfDial = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.CLOSEHALFDIAL, param);
}

ICP_Dispatch_Voice.prototype.discreetListen = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.DISCREETLISTEN, param);
}

ICP_Dispatch_Voice.prototype.ambienceListen = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.AMBIENCELISTEN, param);
}

ICP_Dispatch_Voice.prototype.subscribeUserStatus = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.SUBSCRIBEUSERSTATUS, param);
}

ICP_Dispatch_Voice.prototype.unsubscribeUserStatus = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.UNSUBSCRIBEUSERSTATUS, param);
}

ICP_Dispatch_Voice.prototype.dialout = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.DIALOUT, param);
}

ICP_Dispatch_Voice.prototype.releaseDialout = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.RELEASEDIALOUT, param);
}

ICP_Dispatch_Voice.prototype.voiceBroadcast = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.VOICEBROADCAST, param);
}

ICP_Dispatch_Voice.prototype.speech2Text = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.SPEECH2TEXT, param);
}

/**
 * broadcastinfo module
 * @param {Object} param {
 *  param: ,
 *  interface: 
 * }
 */
ICP_Dispatch_BroadCastInfo.prototype.startBroadCast = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.STARTBROADCAST, param);
}

ICP_Dispatch_BroadCastInfo.prototype.stopBroadCast = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.STOPBROADCAST, param);
}

ICP_Dispatch_BroadCastInfo.prototype.getBroadCastList = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VOICE.GETBROADCASTLIST, param);
}

/**
 * video module
 * @param {Object} param {
 *  param: ,
 *  interface: 
 * }
 */
ICP_Dispatch_Video.prototype.monitorVideo = function (param) {
    if (undefined != param && undefined != param.playerContainerID && typeof param.callback == "function") {
		var isPlayerContaineridRepeat = false;
		_mediaWssMap.forEach((value, key) => {
			if(undefined != value && value.playerContainerID == param.playerContainerID) {
				isPlayerContaineridRepeat = true;
			}
		});
		if (isPlayerContaineridRepeat) {
            var result = { "rsp": "-2" };
			result["desc"] = "monitorVideo: The playerContainerID is invalid";
			param["callback"](result);
			return;
		}
    }
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.MONITORVIDEO, param);
}

ICP_Dispatch_Video.prototype.dialVideo = function (param) {
    if (undefined != param && undefined != param.playerContainerID && typeof param.callback == "function") {
		var isPlayerContaineridRepeat = false;
		_mediaWssMap.forEach((value, key) => {
			if(undefined != value && value.playerContainerID == param.playerContainerID) {
				isPlayerContaineridRepeat = true;
			}
		});
		if (isPlayerContaineridRepeat) {
            var result = { "rsp": "-2" };
			result["desc"] = "dialVideo: The playerContainerID is invalid";
			param["callback"](result);
			return;
		}
    }
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.DIALVIDEO, param);
}

ICP_Dispatch_Video.prototype.answer = function (param) {
    if (undefined != param && undefined != param.playerContainerID && typeof param.callback == "function") {
		var isPlayerContaineridRepeat = false;
		_mediaWssMap.forEach((value, key) => {
			if(undefined != value && value.playerContainerID == param.playerContainerID) {
				isPlayerContaineridRepeat = true;
			}
		});
		if (isPlayerContaineridRepeat) {
            var result = { "rsp": "-2" };
			result["desc"] = "answer: The playerContainerID is invalid";
			param["callback"](result);
			return;
		}
    }
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.ANSWER, param);
}

ICP_Dispatch_Video.prototype.reject = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.REJECT, param);
}

ICP_Dispatch_Video.prototype.release = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.RELEASE, param);
}

ICP_Dispatch_Video.prototype.dispatchVideo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.DISPATCHVIDEO, param);
}

ICP_Dispatch_Video.prototype.cancelVideoDispatch = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.CANCELVIDEODISPATCH, param);
}

ICP_Dispatch_Video.prototype.startVideoUploadWall = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.STARTVIDEOUPLOADWALL, param);
}

ICP_Dispatch_Video.prototype.stopVideoUploadWall = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.STOPVIDEOUPLOADWALL, param);
}

ICP_Dispatch_Video.prototype.ptzctrlCamera = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.PTZCTRLCAMERA, param);
}

ICP_Dispatch_Video.prototype.setWssflowWinFmttype = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.SETWSSFLOWWINFMTTYPE, param);
}

ICP_Dispatch_Video.prototype.rotate = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.ROTATE, param);
}

ICP_Dispatch_Video.prototype.setVideoWindowMode = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.SETVIDEOWINDOWMODE, param);
}

ICP_Dispatch_Video.prototype.queryVideoInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.QUERYVIDEOINFO, param);
}

ICP_Dispatch_Video.prototype.switchWindow = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.VIDEO.SWITCHWINDOW, param);
}
/**
 * group module
 * @param {Object} param {
 *  param: ,
 *  interface: 
 * }
 */
ICP_Dispatch_Group.prototype.addDynamicGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.ADDDYNAMICGROUP, param);
}

ICP_Dispatch_Group.prototype.deleteDynamicGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.DELETEDYNAMICGROUP, param);
}

ICP_Dispatch_Group.prototype.modifyDynamicGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.MODIFYDYNAMICGROUP, param);
}

ICP_Dispatch_Group.prototype.addPatchGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.ADDPATCHGROUP, param);
}

ICP_Dispatch_Group.prototype.deletePatchGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.DELETEPATCHGROUP, param);
}

ICP_Dispatch_Group.prototype.addPatchGroupMember = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.ADDPATCHGROUPMEMBER, param);
}

ICP_Dispatch_Group.prototype.deletePatchGroupMember = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.DELETEPATCHGROUPMEMBER, param);
}

ICP_Dispatch_Group.prototype.subscribeTalkingGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.SUBSCRIBETALKINGGROUP, param);
}

ICP_Dispatch_Group.prototype.unsubscribeTalkingGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.UNSUBSCRIBETALKINGGROUP, param);
}

ICP_Dispatch_Group.prototype.joinTalkingGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.JOINTALKINGGROUP, param);
}

ICP_Dispatch_Group.prototype.subjoinTalkingGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.SUBJOINTALKINGGROUP, param);
}

ICP_Dispatch_Group.prototype.pttTalkingGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.PTTTALKINGGROUP, param);
}

ICP_Dispatch_Group.prototype.pttreleaseTalkingGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.PTTRELEASETALKINGGROUP, param);
}

ICP_Dispatch_Group.prototype.leaveTalkingGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.LEAVETALKINGGROUP, param);
}

ICP_Dispatch_Group.prototype.pttTalkingGroupEmergencyCall = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.PTTTALKINGGROUPEMERGENCYCALL, param);
}

ICP_Dispatch_Group.prototype.breakoffTalkingGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.BREAKOFFTALKINGGROUP, param);
}

ICP_Dispatch_Group.prototype.addTalkingGroupTempUser = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.ADDTALKINGGROUPTEMPUSER, param);
}

ICP_Dispatch_Group.prototype.breakinTalkingGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.BREAKINTALKINGGROUP, param);
}

ICP_Dispatch_Group.prototype.getPDTGroupInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.GETPDTGROUPINFO, param);
}

ICP_Dispatch_Group.prototype.setListenGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GROUP.SETLISTENGROUP, param);
}

/**
 * WebSocket module
 * @param {Object} param {
 *  param: ,
 *  interface: 
 * }
 */

ICP_Dispatch_WebSocket.prototype.getLocalIp = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.WEBSOCKET.GETLOCALIP, param);
}

ICP_Dispatch_WebSocket.prototype.ModifyMdcIp = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.WEBSOCKET.CHANGEMDCIP, param);
}

ICP_Dispatch_WebSocket.prototype.getLocalIpCallBack = function (data) {
    if (data["result"] == 0) {
		var param = {
			"status": "0",
			"desc": "get localip and cameraInfo success."
		}
		var date = getCurrentDate();
		$('#log-area').val($('#log-area').val() + '[' + date + '] SDK Status Nofity : ' + JSON.stringify(param) + '\n');
		$('#log-area').scrollTop($('#log-area')[0].scrollHeight);
	}
    config["mdcip"] = data["mdcip"]
}


/**
 * conf module
 * @param {Object} param {
 *  param: ,
 *  interface: 
 * }
 */
ICP_Dispatch_Conf.prototype.createConf = function (param) {
    if (undefined != param && undefined != param.playerContainerID && typeof param.callback == "function") {
		var isPlayerContaineridRepeat = false;
		_mediaWssMap.forEach((value, key) => {
			if(undefined != value && value.playerContainerID == param.playerContainerID) {
				isPlayerContaineridRepeat = true;
			}
		});
		if (isPlayerContaineridRepeat) {
            var result = { "rsp": "-2" };
			result["desc"] = "createConf: The playerContainerID is invalid";
			param["callback"](result);
			return;
		}
    }
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.CREATECONF, param);
}

ICP_Dispatch_Conf.prototype.joinConf = function (param) {
    if (undefined != param && undefined != param.playerContainerID && typeof param.callback == "function") {
		var isPlayerContaineridRepeat = false;
		_mediaWssMap.forEach((value, key) => {
			if(undefined != value && value.playerContainerID == param.playerContainerID) {
				isPlayerContaineridRepeat = true;
			}
		});
		if (isPlayerContaineridRepeat) {
            var result = { "rsp": "-2" };
			result["desc"] = "joinConf: The playerContainerID is invalid";
			param["callback"](result);
			return;
		}
    }
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.JOINCONF, param);
}

ICP_Dispatch_Conf.prototype.acceptAudioConf = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.ACCEPTAUDIOCONF, param);
}

ICP_Dispatch_Conf.prototype.acceptVideoConf = function (param) {
    if (undefined != param && undefined != param.playerContainerID && typeof param.callback == "function") {
		var isPlayerContaineridRepeat = false;
		_mediaWssMap.forEach((value, key) => {
			if(undefined != value && value.playerContainerID == param.playerContainerID) {
				isPlayerContaineridRepeat = true;
			}
		});
		if (isPlayerContaineridRepeat) {
            var result = { "rsp": "-2" };
			result["desc"] = "acceptVideoConf: The playerContainerID is invalid";
			param["callback"](result);
			return;
		}
    }
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.ACCEPTVIDEOCONF, param);
}

ICP_Dispatch_Conf.prototype.rejectAudioConf = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.REJECTAUDIOCONF, param);
}

ICP_Dispatch_Conf.prototype.rejectVideoConf = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.REJECTVIDEOCONF, param);
}

ICP_Dispatch_Conf.prototype.exitAudioConf = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.EXITAUDIOCONF, param);
}

ICP_Dispatch_Conf.prototype.exitVideoConf = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.EXITVIDEOCONF, param);
}

ICP_Dispatch_Conf.prototype.addConfMembers = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.ADDCONFMEMBERS, param);
}

ICP_Dispatch_Conf.prototype.hangupConfMember = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.HANGUPCONFMEMBER, param);
}

ICP_Dispatch_Conf.prototype.callConfMember = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.CALLCONFMEMBER, param);
}

ICP_Dispatch_Conf.prototype.endConf = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.ENDCONF, param);
}

ICP_Dispatch_Conf.prototype.closeConfMemberCamera = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.CLOSECONFMEMBERCAMERA, param);
}

ICP_Dispatch_Conf.prototype.muteConfMember = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.MUTECONFMEMBER, param);
}

ICP_Dispatch_Conf.prototype.muteConf = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.MUTECONF, param);
}

ICP_Dispatch_Conf.prototype.holdConf = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.HOLDCONF, param);
}

ICP_Dispatch_Conf.prototype.unholdConf = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.UNHOLDCONF, param);
}

ICP_Dispatch_Conf.prototype.watchConfMember = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.WATCHCONFMEMBER, param);
}

ICP_Dispatch_Conf.prototype.watchMixPicture = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.WATCHMIXPICTURE, param);
}

ICP_Dispatch_Conf.prototype.broadcastConfMember = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.BROADCASTCONFMEMBER, param);
}

ICP_Dispatch_Conf.prototype.broadcastMixPicture = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.BROADCASTMIXPICTURE, param);
}

ICP_Dispatch_Conf.prototype.cancelBroadcastConfMember = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.CANCELBROADCASTCONFMEMBER, param);
}

ICP_Dispatch_Conf.prototype.cancelBroadcastMixPicture = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.CANCELBROADCASTMIXPICTURE, param);
}

ICP_Dispatch_Conf.prototype.startConfUploadWall = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.STARTCONFUPLOADWALL, param);
}

ICP_Dispatch_Conf.prototype.stopConfUploadWall = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.STOPCONFUPLOADWALL, param);
}

ICP_Dispatch_Conf.prototype.queryConferenceList = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYCONFERENCELIST, param);
}

ICP_Dispatch_Conf.prototype.queryConferenceInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYCONFERENCEINFO, param);
}

ICP_Dispatch_Conf.prototype.queryConfListByAttendee = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYCONFLISTBYATTENDEE, param);
}

ICP_Dispatch_Conf.prototype.queryRecordURLByConfID = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYRECORDURLBYCONFID, param);
}

ICP_Dispatch_Conf.prototype.queryVWallDisplayMatrixInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYVWALLDISPLAYMATRIXINFO, param);
}

ICP_Dispatch_Conf.prototype.queryConfWallInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYCONFWALLINFO, param);
}

ICP_Dispatch_Conf.prototype.setChairmanName = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.SETCHAIRMANNAME, param);
}

ICP_Dispatch_Conf.prototype.setSpokenMember = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.SETSPOKENMEMBER, param);
}

ICP_Dispatch_Conf.prototype.delConfMember = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.DELCONFMEMBER, param);
}

ICP_Dispatch_Conf.prototype.proxyFloorGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.PROXYFLOORGROUP, param);
}

ICP_Dispatch_Conf.prototype.proxyFloorGateway = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.PROXYFLOORGATEWAY, param);
}

ICP_Dispatch_Conf.prototype.queryContinuousPresenceInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYCONTINUOUSPRESENCEINFO, param);
}

ICP_Dispatch_Conf.prototype.acceptApplyFloor = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.ACCEPTAPPLYFLOOR, param);
}

ICP_Dispatch_Conf.prototype.rejectApplyFloor = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.REJECTAPPLYFLOOR, param);
}

ICP_Dispatch_Conf.prototype.applyFloor = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.APPLYFLOOR, param);
}

ICP_Dispatch_Conf.prototype.setChairman = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.SETCHAIRMAN, param);
}

ICP_Dispatch_Conf.prototype.prolongConfTime = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.PROLONGCONFTIME, param);
}

ICP_Dispatch_Conf.prototype.queryVDCAddressBook = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYVDCADDRESSBOOK, param);
}

ICP_Dispatch_Conf.prototype.queryConfereeAddressBook = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYCONFEREEADDRESSBOOK, param);
}

ICP_Dispatch_Conf.prototype.lockVideoSource = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.LOCKVIDEOSOURCE, param);
}

ICP_Dispatch_Conf.prototype.lockConf = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.LOCKCONF, param);
}

ICP_Dispatch_Conf.prototype.queryConferenceById = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYCONFERENCEBYID, param);
}

ICP_Dispatch_Conf.prototype.modConf = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.MODCONF, param);
}

ICP_Dispatch_Conf.prototype.delConf = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.DELCONF, param);
}

ICP_Dispatch_Conf.prototype.queryCasConfInfos = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYCASCONFINFOS, param);
}

ICP_Dispatch_Conf.prototype.queryOrgTree = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYORGTREE, param);
}

ICP_Dispatch_Conf.prototype.queryAreaOrgInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYAREAORGINFO, param);
}

ICP_Dispatch_Conf.prototype.queryConfURL = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.QUERYCONFURL, param);
}

ICP_Dispatch_Conf.prototype.setTextTips = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.CONF.SETTEXTTIPS, param);
}
/**
 * sms module
 * @param {Object} param {
 *  param: ,
 *  interface: 
 * }
 */
ICP_Dispatch_Sms.prototype.sendDispSMS = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.SMS.SENDDISPSMS, param);
}

ICP_Dispatch_Sms.prototype.sendDispMMS = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.SMS.SENDDISPMMS, param);
}

ICP_Dispatch_Sms.prototype.smsACK = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.SMS.SMSACK, param);
}

ICP_Dispatch_Sms.prototype.batchsmsACK = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.SMS.BATCHSMSACK, param);
}

/**
 * gis module
 * @param {Object} param {
 *  passInPrams: ,
 *  interface: 
 * }
 */
ICP_Dispatch_GIS.prototype.subscribeGIS = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GIS.SUBSCRIBEGIS, param);
}

ICP_Dispatch_GIS.prototype.unsubscribeGIS = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GIS.UNSUBSCRIBEGIS, param);
}

ICP_Dispatch_GIS.prototype.queryGISSubList = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.GIS.QUERYGISSUBLIST, param);
}

/**
 * query module
 * @param {Object} param {
 *  passInPrams: ,
 *  interface: 
 * }
 */
ICP_Dispatch_Query.prototype.queryTalkingGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYTALKINGGROUP, param);
}

ICP_Dispatch_Query.prototype.queryTalkingGroupV1 = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYTALKINGGROUPV1, param);
}

ICP_Dispatch_Query.prototype.querySubNetRange = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYSUBNETRANGE, param);
}

ICP_Dispatch_Query.prototype.queryTalkingGroupMembers = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYTALKINGGROUPMEMBERS, param);
}

ICP_Dispatch_Query.prototype.queryTalkingGroupMembersV1 = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYTALKINGGROUPMEMBERSV1, param);
}

ICP_Dispatch_Query.prototype.queryDynamicGroupMembers = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYDYNAMICGROUPMEMBERS, param);
}

ICP_Dispatch_Query.prototype.queryStaticGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYSTATICGROUP, param);
}

ICP_Dispatch_Query.prototype.queryStaticGroupV1 = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYSTATICGROUPV1, param);
}

ICP_Dispatch_Query.prototype.queryUserList = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYUSERLIST, param);
}

ICP_Dispatch_Query.prototype.queryUserListV1 = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYUSERLISTV1, param);
}

ICP_Dispatch_Query.prototype.queryAddressBookExt = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYADDRESSBOOKEXT, param);
}

ICP_Dispatch_Query.prototype.queryFuzzUserExt = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYFUZZUSEREXT, param);
}

ICP_Dispatch_Query.prototype.queryCameras = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYCAMERAS, param);
}

ICP_Dispatch_Query.prototype.queryCamerasV1 = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYCAMERASV1, param);
}

ICP_Dispatch_Query.prototype.querySpecifiedLevelCamera = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYSPECIFIEDLEVELCAMERA, param);
}

ICP_Dispatch_Query.prototype.queryDecoder = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYDECODER, param);
}

ICP_Dispatch_Query.prototype.queryDepartmentList = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYDEPARTMENTLIST, param);
}

ICP_Dispatch_Query.prototype.queryCameraLevel = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYCAMERALEVEL, param);
}

ICP_Dispatch_Query.prototype.queryCameraLevelPermission = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYCAMERALEVELPERMISSION, param);
}

ICP_Dispatch_Query.prototype.queryTalkingGroupInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYTALKINGGROUPINFO, param);
}

ICP_Dispatch_Query.prototype.queryPatchGroupInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYPATCHGROUPINFO, param);
}

ICP_Dispatch_Query.prototype.queryTalkingGroupPatchedInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYTALKINGGROUPPATCHEDINFO, param);
}

ICP_Dispatch_Query.prototype.queryUserInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYUSERINFO, param);
}

ICP_Dispatch_Query.prototype.queryCameraInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYCAMERAINFO, param);
}

ICP_Dispatch_Query.prototype.queryCameraPermissionInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYCAMERAPERMISSIONINFO, param);
}

ICP_Dispatch_Query.prototype.queryCallInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYCALLINFO, param);
}

ICP_Dispatch_Query.prototype.queryDCInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYDCINFO, param);
}

ICP_Dispatch_Query.prototype.queryUEInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYUEINFO, param);
}

ICP_Dispatch_Query.prototype.queryUEGisInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYUEGISINFO, param);
}

ICP_Dispatch_Query.prototype.queryGISTrack = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYGISTRACK, param);
}

ICP_Dispatch_Query.prototype.queryRecord = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYRECORD, param);
}

ICP_Dispatch_Query.prototype.queryCameraGPSInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYCAMERAGPSINFO, param);
}

ICP_Dispatch_Query.prototype.queryMRS = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYMRS, param);
}

ICP_Dispatch_Query.prototype.queryDeviceIDRelationship = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYDEVICEIDRELATIONSHIP, param);
}

ICP_Dispatch_Query.prototype.queryDynamicGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYDYNAMICGROUP, param);
}

ICP_Dispatch_Query.prototype.queryPatchGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYPATCHGROUP, param);
}

ICP_Dispatch_Query.prototype.queryPatchGroupMembers = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYPATCHGROUPMEMBERS, param);
}

ICP_Dispatch_Query.prototype.queryDCManagerRange = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYDCMANAGERRANGE, param);
}

ICP_Dispatch_Query.prototype.queryManagerDepartmentList = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYMANAGERDEPARTMENTLIST, param);
}

ICP_Dispatch_Query.prototype.queryAnonymousURL = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYANONYMOUSURL, param);
}

ICP_Dispatch_Query.prototype.getHLS = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.QUERY.QUERYHLSURL, param);
}

/**
 * device module 
 * @param {Object} param {
 *  passInPrams: ,
 *  interface: 
 * }
 */
ICP_Dispatch_Device.prototype.getSoundDevice = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.GETSOUNDDEVICE, param);
}

ICP_Dispatch_Device.prototype.getVolume = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.GETVOLUME, param);
}

ICP_Dispatch_Device.prototype.setVolume = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.SETVOLUME, param);
}

ICP_Dispatch_Device.prototype.muteSpeaker = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.MUTESPEAKER, param);
}

ICP_Dispatch_Device.prototype.unmuteSpeaker = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.UNMUTESPEAKER, param);
}

ICP_Dispatch_Device.prototype.muteGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.MUTEGROUP, param);
}

ICP_Dispatch_Device.prototype.unmuteGroup = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.UNMUTEGROUP, param);
}

ICP_Dispatch_Device.prototype.setGroupVolume = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.SETGROUPVOLUME, param)
}

ICP_Dispatch_Device.prototype.muteMic = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.MUTEMIC, param);
}

ICP_Dispatch_Device.prototype.unmuteMic = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.UNMUTEMIC, param);
}

ICP_Dispatch_Device.prototype.querySoundDevice = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.QUERYSOUNDDEVICE, param);
}

ICP_Dispatch_Device.prototype.assignSoundDevice = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.ASSIGNSOUNDDEVICE, param);
}

ICP_Dispatch_Device.prototype.sendDTMF = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.SENDDTMF, param);
}

ICP_Dispatch_Device.prototype.queryCameraAbility = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.QUERYCAMERAABILITY, param);
}

ICP_Dispatch_Device.prototype.stopPlayTone = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.STOPPLAYTONE, param);
}

ICP_Dispatch_Device.prototype.getVersion = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.GETVERSION, param);
}

ICP_Dispatch_Device.prototype.initMRS = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.INITMRS, param);
}

ICP_Dispatch_Device.prototype.forceInitMSP = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.FORCEINITMSP, param);
}

ICP_Dispatch_Device.prototype.hideVideoWindow = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.HIDEVIDEOWINDOW, param);
}

ICP_Dispatch_Device.prototype.windowOnTop = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.WINDOWONTOP, param);
}

ICP_Dispatch_Device.prototype.windowDragEnable = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.WINDOWDRAGENABLE, param);
}

ICP_Dispatch_Device.prototype.showWindowBorder = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.SHOWWINDOWBORDER, param);
}

ICP_Dispatch_Device.prototype.setWindowInfo = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.SETWINDOWINFO, param);
}

ICP_Dispatch_Device.prototype.getResolution = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.GETRESOLUTION, param);
}

ICP_Dispatch_Device.prototype.snapshot = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.SNAPSHOT, param);
}

ICP_Dispatch_Device.prototype.setLocalRecordParam = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.SETLOCALRECORDPARAM, param);
}

ICP_Dispatch_Device.prototype.startWindowShare = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.STARTWINDOWSHARE, param);
}

ICP_Dispatch_Device.prototype.stopWindowShare = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.STOPWINDOWSHARE, param);
}

ICP_Dispatch_Device.prototype.startLocalRecord = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.STARTLOCALRECORD, param);
}

ICP_Dispatch_Device.prototype.stopLocalRecord = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.STOPLOCALRECORD, param);
}

ICP_Dispatch_Device.prototype.playAudioShortMsg = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.PLAYAUDIOSHORTMSG, param);
}

ICP_Dispatch_Device.prototype.createWindow = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.CREATEWINDOW, param);
}

ICP_Dispatch_Device.prototype.destroyWindow = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.DESTROYWINDOW, param);
}

ICP_Dispatch_Device.prototype.ringType = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.RINGTYPE, param);
}

ICP_Dispatch_Device.prototype.setLinkedPhone = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.SETLINKEDPHONE, param);
}

ICP_Dispatch_Device.prototype.setRingVolume = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.SETRINGVOLUME, param);
}

ICP_Dispatch_Device.prototype.getMspVersion = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.GETMSPVERSION, param);
}

ICP_Dispatch_Device.prototype.checkMSPIsInstall = function (param) {
	if (undefined == param || undefined == param.mdcip || !cloudICP.dispatch.util.checkIp(param.mdcip)) {
        console.warn("[checkMSPIsInstall] param is invalid, param:" + JSON.stringify(param));
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
        console.warn("[checkMSPIsInstall] callback is not a function, param:" + JSON.stringify(param));
		return;
	}

    // 0:（x86/x64）  1:（ARM）  2:（Linux X86_64）
    var iSystemType = getDecodeTypeByArch();
    var strUrl;
    if (iSystemType == 0) { // window
        strUrl = "https://" + cloudICP.config.serverDomain + ":8010/" + cloudICP.config.mspVersion 
        + "/msp_" + cloudICP.config.mspVersion + "_x64.zip";
    } else if (iSystemType == 1) { // linux aarch64
        strUrl = "https://" + cloudICP.config.serverDomain + ":8010/" + cloudICP.config.mspVersion 
        + "/msp_" + cloudICP.config.mspVersion + "_arm64.deb";
    } else if (iSystemType == 2) { // linux x86_64
        strUrl = "https://" + cloudICP.config.serverDomain + ":8010/" + cloudICP.config.mspVersion 
        + "/msp_" + cloudICP.config.mspVersion + "_amd64.deb";
    }

	var strVersion = "MSP_V" + cloudICP.config.mspVersion + ".zip";
    cloudICP.config.hasExeCheckMsp = true;
    cloudICP.config.setMDCIP = param.mdcip;
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.CHECKMSPISINSTALL, param);
	setTimeout(() => {
		openUriWithTimeoutHack(//检测视频插件MSP是否安装、运行
			'myapp://',  //myapp 是已注册的自定义协议
			() => {
				var checkMspBtnObj = document.getElementById("check-msp-btn-msg");
				var messageElement = document.getElementById('open-msp-result-message');
				if (checkMspBtnObj) {
					$("#check-msp-btn-msg").text("MSP插件未安装");
				}
				if (messageElement) {
					messageElement.innerHTML = '<b id="checkmsp-message" style="text-align:left;color:#0000FF;font-size:18px">检测结果：</b>' 
					+ '<b style="text-align:left;font-size:18px"> MSP 插件未安装。请下载、安装MSP插件: </b>' + '<a style="color:red;font-size:16px" href="' 
					+ strUrl + '">' + strVersion + '</a>';
				}
				param.callback({
					"isInstall" : false,
					"downloadUrl" : strUrl
				});
			},
			() => {
				var checkMspBtnObj = document.getElementById("check-msp-btn-msg");
				var messageElement = document.getElementById('open-msp-result-message');
				if (checkMspBtnObj) {
					$("#check-msp-btn-msg").text("MSP插件已安装");
				}
				if (messageElement) {
					messageElement.innerHTML = '<b id="checkmsp-message" style="text-align:left;color:#0000FF;font-size:18px">检测结果：</b>' + '<font>MSP 插件已安装。</font>';
				}
				param.callback({
					"isInstall" : true
				});
			},
			2000
		);
	}, 100);
}

ICP_Dispatch_Device.prototype.setMediaMode = function (param) {
	if ('0' == param["switch"] && cloudICP.config.isDownloadMediaData) {
		{ // caller			
			// 计算总长度
			const totalLength = cloudICP.pcmChunksCaller.reduce(
				(acc, chunk) => acc + chunk.length,
				0
			);
			if ( 0 < totalLength) {
				// 创建一个新的Int16Array来存储所有数据
				const pcmBuffer = new Uint8Array(totalLength);
	
				// 合并所有PCM数据
				let offset = 0;
				for (const chunk of cloudICP.pcmChunksCaller) {
					pcmBuffer.set(chunk, offset);
					offset += chunk.length;
				}
						
				// 创建Blob并下载
				// 注意：这里直接使用pcmBuffer，保持16位整数格式
				const pcmBlob = new Blob([pcmBuffer.buffer], { type: 'audio/pcm' });
				const pcmUrl = URL.createObjectURL(pcmBlob);
				const pcmLink = document.createElement('a');
				pcmLink.href = pcmUrl;
				pcmLink.download = 'received_audio_caller' + `_${Date.now()}.pcm`;
				pcmLink.click();
				URL.revokeObjectURL(pcmUrl);
			}
			cloudICP.pcmChunksCaller = [];
		}
		{ // callee			
			// 计算总长度
			const totalLength = cloudICP.pcmChunksCallee.reduce(
				(acc, chunk) => acc + chunk.length,
				0
			);
			if ( 0 < totalLength) {
				// 创建一个新的Int16Array来存储所有数据
				const pcmBuffer = new Uint8Array(totalLength);
	
				// 合并所有PCM数据
				let offset = 0;
				for (const chunk of cloudICP.pcmChunksCallee) {
					pcmBuffer.set(chunk, offset);
					offset += chunk.length;
				}
						
				// 创建Blob并下载
				// 注意：这里直接使用pcmBuffer，保持16位整数格式
				const pcmBlob = new Blob([pcmBuffer.buffer], { type: 'audio/pcm' });
				const pcmUrl = URL.createObjectURL(pcmBlob);
				const pcmLink = document.createElement('a');
				pcmLink.href = pcmUrl;
				pcmLink.download = 'received_audio_callee' + `_${Date.now()}.pcm`;
				pcmLink.click();
				URL.revokeObjectURL(pcmUrl);
			}
			cloudICP.pcmChunksCallee = [];
		}
	}
	if (cloudICP.config.isDownloadMediaData && param.switch == '1') {
		cloudICP.pcmChunksCaller = [];
		cloudICP.pcmChunksCallee = [];
	}
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.SETMEDIAMODE, param);
}

ICP_Dispatch_Device.prototype.wavTransferPcm = function (param) {
	if ('0' == param["switch"] && cloudICP.config.isDownloadMediaData) {
		{ // caller			
			// 计算总长度
			const totalLength = cloudICP.pcmChunksCaller.reduce(
				(acc, chunk) => acc + chunk.length,
				0
			);
			if ( 0 < totalLength) {
				// 创建一个新的Int16Array来存储所有数据
				const pcmBuffer = new Uint8Array(totalLength);
	
				// 合并所有PCM数据
				let offset = 0;
				for (const chunk of cloudICP.pcmChunksCaller) {
					pcmBuffer.set(chunk, offset);
					offset += chunk.length;
				}
						
				// 创建Blob并下载
				// 注意：这里直接使用pcmBuffer，保持16位整数格式
				const pcmBlob = new Blob([pcmBuffer.buffer], { type: 'audio/pcm' });
				const pcmUrl = URL.createObjectURL(pcmBlob);
				const pcmLink = document.createElement('a');
				pcmLink.href = pcmUrl;
				pcmLink.download = 'received_audio_caller' + `_${Date.now()}.pcm`;
				pcmLink.click();
				URL.revokeObjectURL(pcmUrl);
			}
			cloudICP.pcmChunksCaller = [];
		}
		{ // callee			
			// 计算总长度
			const totalLength = cloudICP.pcmChunksCallee.reduce(
				(acc, chunk) => acc + chunk.length,
				0
			);
			if ( 0 < totalLength) {
				// 创建一个新的Int16Array来存储所有数据
				const pcmBuffer = new Uint8Array(totalLength);
	
				// 合并所有PCM数据
				let offset = 0;
				for (const chunk of cloudICP.pcmChunksCallee) {
					pcmBuffer.set(chunk, offset);
					offset += chunk.length;
				}
						
				// 创建Blob并下载
				// 注意：这里直接使用pcmBuffer，保持16位整数格式
				const pcmBlob = new Blob([pcmBuffer.buffer], { type: 'audio/pcm' });
				const pcmUrl = URL.createObjectURL(pcmBlob);
				const pcmLink = document.createElement('a');
				pcmLink.href = pcmUrl;
				pcmLink.download = 'received_audio_callee' + `_${Date.now()}.pcm`;
				pcmLink.click();
				URL.revokeObjectURL(pcmUrl);
			}
			cloudICP.pcmChunksCallee = [];
		}
	}
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.WAVTRANSFERPCM, param);
}

ICP_Dispatch_Device.prototype.UpgradeMspVersion = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.UPGRADEMSPVERSION, param);
}

ICP_Dispatch_Device.prototype.DestoryTabPageResource = function (param) {
    sendMsg2ShareWorker(MessageType.LIFECYCLE, ReqEnum.LIFECYCLE.DESTRUCTPAGE, tabPageId);
}

ICP_Dispatch_Device.prototype.ChangeLanguage = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.CHANGELANGUAGE, param);
}

ICP_Dispatch_Device.prototype.subscribeEvent = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.SUBSCRIBEEVENT, param);
}

ICP_Dispatch_Device.prototype.deSubscribeEvent = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.DEVICE.DESUBSCRIBEEVENT, param);
}

ICP_Dispatch_Util.prototype.closeWssflowWindow = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.UTIL.CLOSEWSSFLOWWINDOW, param);
}

ICP_Dispatch_Util.prototype.restfulRequest = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.UTIL.RESTFULREQUEST, param);
    // var ajaxCfg = {
    //     "type": param.type,
    //     "url": param.url,
    //     "async": true,
    //     "data": param.data,
    //     "callback": param.callback
    // };
    // cloudICP.util.ajax(ajaxCfg);
}

ICP_Dispatch_Util.prototype.beforeUnloadSendMsg2ShareWorker = function (param) {
    sendMsg2ShareWorker(MessageType.LIFECYCLE, ReqEnum.LIFECYCLE.DESTRUCTPAGE, tabPageId);
}


ICP_Dispatch_Util.prototype.checkIp = function(ip) {
	if (undefined == ip) {
		return false;
	}
	var regex =
		/^(\d{1,2}|1\d\d|2[0-4]\d|25[0-5])\.(\d{1,2}|1\d\d|2[0-4]\d|25[0-5])\.(\d{1,2}|1\d\d|2[0-4]\d|25[0-5])\.(\d{1,2}|1\d\d|2[0-4]\d|25[0-5])$/;
	if (regex.test(ip)) {
		return true;
	}

	if (/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(ip)) {
		return true;
	}

	return false;
}

/**
 * get current date "yyyy-mm-dd HH:MM:SS.mmm"
 * @param {} 
 */
ICP_Dispatch_Util.prototype.getCurrentDate = function() {
	var date = new Date();
	var year = date.getFullYear();
	var month = date.getMonth() + 1;
	month = month < 10 ? "0" + month : month;
	var day = date.getDate();
	day = day < 10 ? "0" + day : day;
	var hour = date.getHours();
	hour = hour < 10 ? "0" + hour : hour;
	var minute = date.getMinutes();
	minute = minute < 10 ? "0" + minute : minute;
	var second = date.getSeconds();
	second = second < 10 ? "0" + second : second;
	var msecond = date.getMilliseconds();
	msecond = msecond < 10 ? "0" + msecond : msecond;
	var current = year + "-" + month + "-" + day + " " + hour + ":" + minute + ":" + second + "." + msecond;
	return current;
}

/**
 * logParam is json object
 * {
 *   "logLevel" : debug|info|warn|error
 *   "logMsg" : message
 * }
 */
ICP_Dispatch_Util.prototype.log = function(tabPageId, logParam) {
	var cutTime = cloudICP.dispatch.util.getCurrentDate(); //new Date().format("yyyy-MM-dd hh:mm:ss");
    logParam["date"] = cutTime;
    
	if (logParam["logLevel"] == "debug") {
		logParam["logLevelNum"] = 0;
	} else if (logParam["logLevel"] == "info") {
		logParam["logLevelNum"] = 1;
	} else if (logParam["logLevel"] == "warn") {
		logParam["logLevelNum"] = 2;
	} else if (logParam["logLevel"] == "error") {
		logParam["logLevelNum"] = 3;
	} else {
		logParam["logLevelNum"] = 0;
	}
	if (cloudICP.config.debugMode) {
		// F12控制台 日志打印
		switch (logParam["logLevelNum"]) {
			case 0:
				console.debug("[DEBUG][" + cutTime + "] " + logParam["logMsg"]);
				break;
			case 1:
				console.info("[INFO][" + cutTime + "] " + logParam["logMsg"]);
				break;
			case 2:
				console.warn("[WARN][" + cutTime + "] " + logParam["logMsg"]);
				break;
			case 3:
				console.error("[ERROR][" + cutTime + "] " + logParam["logMsg"]);
				break;
			default:
				console.debug("[DEFAULT][" + cutTime + "] " + logParam["logMsg"]);
				break;
		}
	}
};

/**
 * check port is valid
 * @param port
 */
ICP_Dispatch_Util.prototype.checkPort = function(port) {
	if (undefined == port) {
		return false;
	}
	var regex = /^([0-9]|[1-9]\d|[1-9]\d{2}|[1-9]\d{3}|[1-5]\d{4}|6[0-4]\d{3}|65[0-4]\d{2}|655[0-2]\d|6553[0-5])$/;
	if (regex.test(port)) {
		return true;
	}
	return false;
}

/**
 * includes implement
 * @param {string} fmt
 */
ICP_Dispatch_Util.prototype.includes = function(arr, element) {
	for (var index = 0; index < arr.length; index++) {
		if (arr[index] == element) {
			return true;
		}
	}

	return false;
};

/**
 * @param cfg {
 *  "type" : "POST|PUT|DELETE|GET"
 *  "url" : 
 *  "async" : 
 *  "timeout" : 
 *  "contentType" : 
 *  "data" : //post和put请求时设置
 *  "callback" : 
 * }
 */
ICP_Dispatch_Util.prototype.ajax = function (cfg) {
	var settings = {};
	settings.type = cfg.type;
	settings.timeout = parseInt(cloudICP.config["sdkServerHttpTimeout"]);
	settings.async = cfg.async != false;
    // if (cfg.xhrFields) settings.xhrFields = cfg.xhrFields;
    // settings.credentials = "include";
	var methodName = null;
	var moduleName = null;
	var user = "";
	if (cfg.data) {
		settings.data = JSON.stringify(cfg.data);
		user = cfg.data["loginUser"];

		// 打印接口发送日志
		var tmpStr;
		try {
			throw new Error();
		} catch (n) {
			tmpStr = n.stack.split("\n");
		}

		for (var index = 0; index < tmpStr.length; index++) {
			if (tmpStr[index].indexOf("ICPSDK_Dispatch") != -1) {
				methodName = tmpStr[index].split(/\W/)[6];
				moduleName = tmpStr[index].split(/\W/)[5];
				break;
			}
		}
	}

	settings.contentType = cfg.contentType || "application/json";
	if (typeof cfg.callback === "function") {
		settings.success = function (data) {
			var jsonObject = JSON.parse(data);
			if (undefined != jsonObject["cmd"]) {
				delete jsonObject.cmd;
			}
			if (undefined == jsonObject["desc"]) {
				jsonObject["desc"] = "";
			}

			if (undefined != jsonObject["list"] && jsonObject["list"] != null) {
				for (var index = 0; index < jsonObject["list"].length; index++) {
					if (undefined != jsonObject["list"][index]["vpnid"]) {
						delete jsonObject["list"][index]["vpnid"];
					}

					if (undefined != jsonObject["list"][index]["vpnin"]) {
						delete jsonObject["list"][index]["vpnin"];
					}

					if (undefined != jsonObject["list"][index]["vpnout"]) {
						delete jsonObject["list"][index]["vpnout"];
					}
				}
			}

			if (undefined != jsonObject["value"] && jsonObject["value"] != null) {
				if (undefined != jsonObject["value"]["vpnid"]) {
					delete jsonObject["value"]["vpnid"];
				}

				if (undefined != jsonObject["value"]["vpnin"]) {
					delete jsonObject["value"]["vpnin"];
				}

				if (undefined != jsonObject["value"]["vpnout"]) {
					delete jsonObject["value"]["vpnout"];
				}
			}

			// if (moduleName != null && moduleName != "ICPSDK_Dispatch_Event") {
			// 	cloudICP.util.sendLogOut({ "logLevelNum": 1, "logMsg": "ICPSDK request: " + "[interface: " + methodName + ", response: " + JSON.stringify(jsonObject) + " ]" });
			// }

			cfg.callback(jsonObject);
		}

		settings.error = function (data) {
			var result = {
				"rsp": "-1",
				"desc": "unkown exception when send request. See the brower's console."
			};
			cfg.callback(result);
			cloudICP.util.log(undefined, { "logLevel": "error", "logMsg": "unkown exception when send request. See the brower's console." + JSON.stringify(data) });
		}

	} else {
		settings.error = function (data) {
			cloudICP.util.log(undefined, { "logLevel": "error", "logMsg": "unkown exception when send request. See the brower's console." });
		}
	}


	settings.beforeSend = function (XMLHttpRequest) {
		var session = cloudICP.userInfo ? cloudICP.userInfo.session : "";
		if (session) {
			XMLHttpRequest.setRequestHeader("session", session);
		}
		if (user) {
			XMLHttpRequest.setRequestHeader("WS-CLIENT-ID", user);
		} else if ( cloudICP.userInfo && cloudICP.userInfo.isdn){
			XMLHttpRequest.setRequestHeader("WS-CLIENT-ID", cloudICP.userInfo.isdn);
		}
	};
	// settings.cache = false;
	$.ajax(cfg["url"], settings);
}

/**
 * Event module 
 * @param {Object} param {
 *  passInPrams: ,
 *  interface: 
 * }
 */
ICP_Dispatch_Event.prototype.register = function (param) { // 注册事件
    if (isInit != true) {
        return;
    }
    // 事件的回调函数funcId为字符串，值为"eventType" + "eventName"
    param["funcId"] = param["eventType"] + param["eventName"];
    // 如果workerJs已经初始化，不需要再向workJs注册，直接缓存，然后return
    funcMap[param["funcId"]] = param["callback"];

    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, param);
}

ICP_Dispatch_Ai.prototype.getAbstract = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.AI.GETABSTRACT, param);
}

ICP_Dispatch_Ai.prototype.audio2text = function (param) {
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "audio2text: param is invalid"
        });
        return;
    }
 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "audio2text: callback is not a function"
        });
        return;
    }

	var result = {
		"rsp": "-2",
		"desc": ""
	};
    if ((!param["fileUrl"] || typeof param["fileUrl"] !== "string") && !param["file"]) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "audio2text: file and fileUrl all invalid."
        });
        result["desc"] = "file and fileUrl all invalid.";
        param["callback"](result);
        return;
    }
    if ((param["fileUrl"] != undefined) && param["file"] != undefined) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "audio2text: file and fileUrl all get value."
        });
        result["desc"] = "file and fileUrl all get value.";
        param["callback"](result);
        return;
    }
    const validLanguages = ["en", "zh-CN", "ar"];
    if (!validLanguages.includes(param["targetLanguage"])) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "audio2text: targetLanguage is invalid."
        });
        result["desc"] = "targetLanguage is invalid.";
        param["callback"](result);
        return;
    }

    // 构建请求参数
    var url = cloudICP.getSdkServerUrl() + "/v1/ai/" + cloudICP.userInfo["isdn"] + "/audio2text";
    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "callback": function(data) {
            param["callback"](data);
        }
    };

    var formData = new FormData();
    if (param["targetLanguage"] !== undefined) {
        formData.append("targetLanguage", param["targetLanguage"]);
    }
    if (param["fileUrl"] !== undefined) {
        formData.append("fileUrl", param["fileUrl"]);
    }
    // 如果存在file参数(二进制数据),使用FormData和multipart/form-data
    if (param["file"] !== undefined) {
        formData.append("file", param["file"]);
    }
    
    var settings = {
        type: 'POST',
        data: formData,
        processData: false,
        contentType: false,
        beforeSend: function (XMLHttpRequest) {
            var session = cloudICP.userInfo ? cloudICP.userInfo.session : "";
            if (session) {
                XMLHttpRequest.setRequestHeader("session", session);
            } else {
                console.warn('session 为空，未设置 header');
            }
            if (cloudICP.userInfo && cloudICP.userInfo.isdn) {
                XMLHttpRequest.setRequestHeader("WS-CLIENT-ID", cloudICP.userInfo.isdn);
            }
        },
        success: function(data) {            
            var jsonObject = JSON.parse(data);
            if (undefined != jsonObject["cmd"]) {
                delete jsonObject.cmd;
            }
            if (undefined == jsonObject["desc"]) {
                jsonObject["desc"] = "";
            }
            
            ajaxCfg.callback(jsonObject);
        },
        error: function (data) {
            var result = {
                "rsp": "-1",
                "desc": "unkown exception when send request. See the brower's console."
            };
            ajaxCfg.callback(result);
            cloudICP.util.log(undefined, { "logLevel": "error", "logMsg": "unkown exception when send request. See the brower's console." + JSON.stringify(data) });
        }
    };

    $.ajax(ajaxCfg["url"], settings);
 
}

ICP_Dispatch_Ai.prototype.chat = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.AI.CHAT, param);
}

ICP_Dispatch_Ai.prototype.translate = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.AI.TRANSLATE, param);
}

ICP_Dispatch_Ai.prototype.conf2text = function (param) {
    sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.AI.CONF2TEXT, param);
}


