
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
	let timeout = setTimeout(function () {
		failCb();
		handler.remove();
	}, timeoutDuration);

	let target = window;
	while (target !== target.parent) {
		target = target.parent;
	}

	let handler = _registerEvent(target, 'blur', onBlur);

	function onBlur() {
		clearTimeout(timeout);
		handler.remove();
		successCb();
	}

var iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    document.body.appendChild(iframe);
    iframe.src = uri;

}

window.addEventListener('beforeunload', function () {
    sendMsg2ShareWorker(MessageType.LIFECYCLE, ReqEnum.LIFECYCLE.DESTRUCTPAGE, tabPageId);
});

var jsonObject = undefined;
var tabPageId = undefined;

// funcId有两种函数类型：1.数字：JSSDK接口请求的回调函数；2.字符串eventName + envetType:事件的回调函数
var funcId = 1000;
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
        if (messageType == MessageType.EVENT && operateId == ReqEnum.REGISTER.EVENTREGISTER) {
            eventCallbackFuncIds[funcId] = true;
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

                if (config["isDemo"] && !config["isRegister"]) {
                    console.log("demo page start register event")
                    registerEvent();
                    config["isRegister"] = true;
                }

                if (isInit != true) {
                    isInit = true;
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
                        if ('number' == typeof tempFuncId && tempFuncId >= 1000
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
                    cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["onMediaNotify"](retEvent);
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
    mspPlayConfig.videoResizeMode = parseInt(value.windowInfos["videoResizeMode"]);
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
function ICPSDK_Dispatch_NoPlugin() {
	;
};

// webcodecs 探测用 codec 串（与实际解码配置保持一致）
const WEBCODECS_CODEC_H264 = 'avc1.640028';    // H.264 High Profile Level 4.0
const WEBCODECS_CODEC_H265 = 'hev1.1.6.L93.B0'; // H.265 HEVC Main Profile Level 3.1

// 铃声文件（语音包目录按 config.language 切换：cn-中文（默认） en-英文，对齐插件版 MSP_Config.ini [LAN] language 配置）
var buildStoneList = function () {
	var audioLang = 'cn';
	if (cloudICP && cloudICP.config && 'en' == cloudICP.config['language']) {
		audioLang = 'en';
	}
	return {
		'183': '../../assets/audio/' + audioLang + '/183.wav',
		'403': '../../assets/audio/' + audioLang + '/403.wav',
		'404': '../../assets/audio/' + audioLang + '/404.wav',
		'451': '../../assets/audio/' + audioLang + '/451.wav',
		'452': '../../assets/audio/' + audioLang + '/452.wav',
		'480': '../../assets/audio/' + audioLang + '/480.wav',
		'486': '../../assets/audio/' + audioLang + '/486.wav',
		'488': '../../assets/audio/' + audioLang + '/488.wav',
		'In': '../../assets/audio/In.wav',
		'ringback': '../../assets/audio/ringback.wav',
		'note': '../../assets/audio/note.wav'
	};
};

var ACTION_MSG_TYPE = {
	LOADING: {
		START: 'LOADING_START',
		SUCCESS: 'LOADING_SUCCESS',
		FAILED: 'LOADING_FAILED'
	},
	DATA_TYPE: {
		INIT_WORKER_VIDEO_DECODER: 1,
		INIT_CAMERA_VIDEO_ENCODER: 2,
		INIT_MESSAGE_CHANNEL: 3,
		CREATE_WEBSOCKET_TO_BDC: 4,
		WEBSOCKET_TO_BDC_GET_ONPEN: 5,
		WEBSOCKET_TO_BDC_GET_MESSAGE: 6,
		WEBSOCKET_TO_BDC_GET_CLOSE: 7,
		WEBSOCKET_TO_BDC_GET_ERROR: 8,
		DECODE_CHANNEL_INIT_START: 9,
		DECODE_CHANNEL_INIT_OVER: 10,
		DECODE_WORKER_INIT_WASM_OVER: 11,
		RSP_MSG: 100,
		CMD_STOP: 101,	
		WORKER_RECV_RTP_IS_READY: 102,	
		RECV_RTP_DATA: 110,
		SEND_RTP_DATA: 111,
		YUV_DATA: 112,
		FRAME_DATA: 113,
		AUDIO_DATA: 114,
		DEMUX_DATA: 115,
		CAMERA_H264_DATA: 116,
		CAMERA_YUV_DATA: 117,
		CAMERA_MJPEG_DATA: 118,
		H264_H265_DATA: 119,
		QUERY_VIDEO_INFO: 120,
		VIDEO_INFO_RESULT: 121,
		PROVIDE_MEDIA_DATA_REQUEST: 122,
		CALLBACK_AUDIO_STREAM_DATA: 123,
		CALLBACK_VIDEO_STREAM_DATA: 124,
		ONLY_AUDIO_RTP_PACKET: 125,
		REQUEST_WASM_FALLBACK: 128,	// 解码 worker 请求切换 wasm 软解（重建 video.play.worker）
		DEGRADE_LOG: 129,	// 解码 worker 的降级诊断日志（worker console 不进 serverLogger，需主线程落盘）
		YUV_DATA_ACK: 130,	// 主线程已消费一帧 YUV，通知解码 worker 解除在途帧限流
	},
	ACTION_TYPE: {
		STOP_WASM: 'STOP_WASM'
	}
};

var ringingList = [];

/**
 * scanVideo
 * @param {Object} param {
 *  cid: ,
 * 	videoParam: ,
 * callback: ,
 * }
 */
ICPSDK_Dispatch_NoPlugin.prototype.scanVideo = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "scanVideo: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "scanVideo: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "scanVideo: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "scanVideo: The cid is invalid";
		param["callback"](result);
		return;
	}

	if (!param["videoParam"]) {
		result["desc"] = "scanVideo: videoParam is invalid";
		param["callback"](result);
		return;
	}

	if (!param["videoParam"]["width"]) {
		result["desc"] = "scanVideo: width is invalid";
		param["callback"](result);
		return;
	}

	if (!param["videoParam"]["height"]) {
		result["desc"] = "scanVideo: height is invalid";
		param["callback"](result);
		return;
	}

	const wssObj = _mediaWssMap.get(param["cid"]);
	if (!wssObj) {
		result["rsp"] = "-7";
		result["desc"] = "scanVideo: The call does not exist";
		param["callback"](result);
		return;
	} else {
		if (wssObj["player"]) {
			wssObj["player"].scan(Number(param["videoParam"]["width"]), Number(param["videoParam"]["height"]));
			result["rsp"] = "0";
			result["desc"] = "";
			param["callback"](result);
		} else {
			result["rsp"] = "-7";
			result["desc"] = "scanVideo: The video does not exist";
			param["callback"](result);
			return;
		}
	}
};

// 获取上行视频编码格式：浏览器不支持 WebCodecs(MediaStreamTrackProcessor/VideoEncoder)时
// (如 Firefox 桌面版)，H264 硬编码不可用，回退为 YUV(wasm 软编码)，保证对端能看到本端摄像头画面
ICPSDK_Dispatch_NoPlugin.prototype.getUploadEncodeFormat = function () {
	if (typeof MediaStreamTrackProcessor == 'undefined' || typeof VideoEncoder == 'undefined') {
		console.warn('[getUploadEncodeFormat] WebCodecs not supported, fallback upload encode format to YUV.');
		return 'YUV';
	}
	// 页面未设置 encodeType（如演示页初始化未执行/时序异常）时默认 H264；
	// 否则返回 null 会使 VideoCapture 的 H264/YUV 两条编码分支都不进入，导致完全不编码、对端无画面
	return sessionStorage.getItem('encodeType') || 'H264';
}

ICPSDK_Dispatch_NoPlugin.prototype.getDeciveDetail = async function () {
   if (!window.VideoCapture) {
	   console.warn('[getDeciveDetail] window.VideoCapture is undefined, time:\t', Date.now());
	   let logContent = '[getDeciveDetail] window.VideoCapture is undefined, time:\t'+ Date.now()
	   serverLogger("warn", logContent);
	   return;
   }
   const deviceList = await window.VideoCapture.getDevices();
   const { audioDevices, videoDevices } = deviceList;
   cloudICP.dispatch.device.audioDevices = audioDevices;
   cloudICP.dispatch.device.videoDevices = videoDevices;
   // 用于videoCapture中videoConstraints的参数
   const supportedConstraints = await window.VideoCapture.getSupportedConstraints();
   cloudICP.dispatch.device.frameRate = supportedConstraints?.frameRate?.max;
   cloudICP.dispatch.device.width = supportedConstraints?.width?.max;
   cloudICP.dispatch.device.height = supportedConstraints?.height?.max;
   console.log('getDeciveDetail, audioDevices=', cloudICP.dispatch.device.audioDevices, ', videoDevices=', cloudICP.dispatch.device.videoDevices,
   ', camera.frameRate=', cloudICP.dispatch.device.frameRate, ', camera.maxWidth=', cloudICP.dispatch.device.width, ', camera.maxHeight=', cloudICP.dispatch.device.height, ', time:\t', Date.now()
   );

	let logContent = 'getDeciveDetail, audioDevices=' + cloudICP.dispatch.device.audioDevices + ', videoDevices=' + cloudICP.dispatch.device.videoDevices+
   ', camera.frameRate='+ cloudICP.dispatch.device.frameRate+ ', camera.maxWidth='+ cloudICP.dispatch.device.width+ ', camera.maxHeight='
	serverLogger("info", logContent);

	// 查询并初始化麦克风权限全局状态（granted/denied/prompt/unknown），并监听浏览器权限变更
	cloudICP.dispatch.noplugin.initMicPermission();
	// 关键：getDevices 内部的 gUM 可能刚弹过权限框（用户首次选择允许/阻止）或刚被浏览器记住的拒绝决定直接拒绝，
	// 此时权限状态相对 initMicPermission 的查询时点已发生变化，必须重新刷新一次，
	// 否则用户在登录弹框中点"阻止"后 micPermission 仍停留在 prompt，业务侧无法感知 denied。
	cloudICP.dispatch.noplugin.refreshMicPermissionAfterGum();
}

/**
 * refreshMicPermissionAfterGum: getDeciveDetail 内 getDevices 的 gUM 执行后刷新麦克风权限状态。
 * 用户刚在权限弹框中做出选择（或浏览器记忆的拒绝决定刚生效）时，重新查询真实状态并同步 worker。
 * 场景：登录时权限为 prompt → getDevices 弹框 → 用户点"阻止" → 此处刷新为 denied。
 */
ICPSDK_Dispatch_NoPlugin.prototype.refreshMicPermissionAfterGum = function () {
	try {
		if (!navigator.permissions || !navigator.permissions.query) {
			return;
		}
		navigator.permissions.query({ name: 'microphone' }).then((status) => {
			if (cloudICP.dispatch.device.micPermission !== status.state) {
				console.log('[micPermission] refresh after gUM: ' + cloudICP.dispatch.device.micPermission + ' -> ' + status.state);
				cloudICP.dispatch.device.micPermission = status.state;
				this.syncMicPermissionToWorker(status.state);
			}
		}).catch(() => {
			// 不支持时静默忽略，保持现有状态
		});
	} catch (error) {
		// 刷新失败不影响业务流程
	}
};

/**
 * initMicPermission: 初始化/刷新麦克风权限全局状态 cloudICP.dispatch.device.micPermission。
 * - 优先通过 navigator.permissions.query 获取初值（Chrome/Edge/Firefox 125+）；
 * - Permissions API 不可用或 microphone 查询不被支持时（旧版 Firefox/Safari 等），
 *   降级用一次轻量 getUserMedia({audio:true}) 探测真实权限（成功立即 stop 音轨，
 *   与登录时 getDeciveDetail 拿设备 label 的既有 gUM 行为一致，不新增权限弹框）；
 * - 挂 onchange 监听（支持时），用户在浏览器地址栏权限设置中修改后实时刷新，无需刷新页面；
 * - explore_more（多窗口 worker）模式下，通过 setCloudICP 消息将状态同步到 worker 侧 cloudICP，
 *   供 worker 侧业务接口(checkMicPermissionSafe/getMicAudioConstraintsSafe，定义于 ICPSDK_Common.js)使用。
 */
ICPSDK_Dispatch_NoPlugin.prototype.initMicPermission = function () {
	var self = this;
	try {
		if (!navigator.permissions || !navigator.permissions.query) {
			// 浏览器不支持 Permissions API：降级 getUserMedia 探测
			this.probeMicPermissionByGum();
			return;
		}
		navigator.permissions.query({ name: 'microphone' }).then((status) => {
			cloudICP.dispatch.device.micPermission = status.state;
			console.log('[micPermission] init state: ' + status.state);
			self.syncMicPermissionToWorker(status.state);
			status.onchange = function () {
				cloudICP.dispatch.device.micPermission = status.state;
				console.log('[micPermission] state changed to: ' + status.state);
				self.syncMicPermissionToWorker(status.state);
			};
		}).catch((error) => {
			// 部分浏览器(如旧版 Firefox/Safari)不支持 microphone 权限查询：降级 getUserMedia 探测
			console.warn('[micPermission] query failed, fallback to getUserMedia probe:', error);
			self.probeMicPermissionByGum();
		});
	} catch (error) {
		console.warn('[micPermission] init error, keep unknown:', error);
	}
};

/**
 * probeMicPermissionByGum: Permissions API 不可用时的麦克风权限探测兜底。
 * 用一次轻量 getUserMedia({audio:true}) 判断真实权限（granted/denied），成功后立即停止音轨。
 * - granted：gUM 成功；
 * - denied：NotAllowedError/SecurityError（用户曾拒绝，浏览器记住决定后不再弹框，直接抛错）；
 * - 其他错误（如 NotFoundError 无麦克风设备）：保持 'unknown'，不提示不拦截。
 */
ICPSDK_Dispatch_NoPlugin.prototype.probeMicPermissionByGum = function () {
	var self = this;
	try {
		if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
			return;
		}
		navigator.mediaDevices.getUserMedia({ audio: true, video: false }).then((stream) => {
			try { stream.getTracks().forEach(function (track) { track.stop(); }); } catch (e) { }
			cloudICP.dispatch.device.micPermission = 'granted';
			console.log('[micPermission] probe(gUM) state: granted');
			self.syncMicPermissionToWorker('granted');
		}).catch((error) => {
			if (error && ('NotAllowedError' === error.name || 'SecurityError' === error.name)) {
				cloudICP.dispatch.device.micPermission = 'denied';
				console.log('[micPermission] probe(gUM) state: denied');
				self.syncMicPermissionToWorker('denied');
				return;
			}
			console.warn('[micPermission] probe(gUM) failed, keep unknown:', error);
		});
	} catch (error) {
		console.warn('[micPermission] probe error, keep unknown:', error);
	}
};

/**
 * syncMicPermissionToWorker: explore_more 模式下把 micPermission 状态同步到 worker 侧 cloudICP。
 */
ICPSDK_Dispatch_NoPlugin.prototype.syncMicPermissionToWorker = function (state) {
	try {
		if (cloudICP && cloudICP.config && -1 !== cloudICP.config["mode"].indexOf("explore_more")
			&& cloudICP.dispatch && cloudICP.dispatch.noplugin && cloudICP.dispatch.noplugin.setCloudICP) {
			cloudICP.dispatch.noplugin.setCloudICP('dispatch.device.micPermission', state);
		}
	} catch (error) {
		// 同步失败不影响页面侧状态
	}
};

/**
 * pauseMonitorVideo
 * @param {Object} param {
 *  cid: ,
 * 	opType: 
 * }
 */
ICPSDK_Dispatch_NoPlugin.prototype.pauseMonitorVideo = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "pauseMonitorVideo: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "pauseMonitorVideo: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "pauseMonitorVideo: The user does not logined";
		param["callback"](result);
		return;
	}

	if (-1 == cloudICP.config["mode"].indexOf("explore")) {
		result["desc"] = "pauseMonitorVideo: This API is not supported in this mode";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "pauseMonitorVideo: The cid is invalid";
		param["callback"](result);
		return;
	}
	if ("play" != param["opType"] && "pause" != param["opType"]) {
		result["desc"] = "pauseMonitorVideo: opType is invalid";
		param["callback"](result);
		return;
	}

	const videoPlayer = _mediaWssMap.get(param["cid"]);
	if (!videoPlayer) {
		result["rsp"] = "-7";
		result["desc"] = "pauseMonitorVideo: The monitor does not exist";
		param["callback"](result);
		return;
	}
	if (videoPlayer && videoPlayer["player"]) {
		if (param["opType"] === "pause") {
			if (videoPlayer["player"].pauseStatus) {
				result["desc"] = "pauseMonitorVideo: The monitoring video has been paused";
				param["callback"](result);
				return;
			} else {
				videoPlayer["player"].pause();
				result["rsp"] = "0";
				result["desc"] = "";
				param["callback"](result);
			}
		}
		if (param["opType"] === "play") {
			if (videoPlayer["player"].pauseStatus) {
				videoPlayer["player"].pause();
				result["rsp"] = "0";
				result["desc"] = "";
				param["callback"](result);
			} else {
				result["desc"] = "pauseMonitorVideo: The monitoring video is playing";
				param["callback"](result);
				return;
			}
		}
	}
};

function releaseMediaSdkServerWs(_mediaWs) {
	if(!_mediaWs) 
		return;

	_mediaWs.closedByRelease = true;
	if (_mediaWs.rtpHandleWorker) {	
		_mediaWs.rtpHandleWorker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP });		
		_mediaWs.rtpHandleWorker.terminate();
		_mediaWs.rtpHandleWorker = null;
	}
	if (_mediaWs.videoDecodeWorker) {		
		_mediaWs.videoDecodeWorker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP });		
		_mediaWs.videoDecodeWorker.terminate();
		_mediaWs.videoDecodeWorker = null;
	}
	if (_mediaWs.channel) {
		_mediaWs.channel.port1.close();
		_mediaWs.channel.port2.close();
		_mediaWs.channel = null;
	}
}

function ipToDomainCustom(ip) {
    // 直接将IP的每个部分拼接成字符串
    const ipParts = ip.split('.');
    const hexString = ipParts.join('');

    return `bdc${hexString}.eapp610.huawei.com:`;
}

const _monitorReconnectCounts = new Map();
// 监控媒体重建：每个摄像头连续“重建成功后不久又断开”的次数，超过上限后不再只重建媒体连接，改为挂断后重新发起监控
const _monitorRebuildCounts = new Map();
// 上次重连后的连接保持打开超过该时长，视为已经稳定，重连次数重新累计
const MONITOR_RECONNECT_STABLE_MS = 60000;
// 重建媒体连接后，在该时长内没有解出画面，视为本次重建失败
const MONITOR_MEDIA_REBUILD_TIMEOUT_MS = 15000;
// 呼叫类型和通话状态：取值与 SDK 工作线程里 callStatusMgr 的 MONITOR、"通话中"状态值一致
const SDK_CALL_TYPE_MONITOR = 4;
const SDK_CALL_STATE_IN_CALL = 2;
function getMonitorReconnectConfig() {
	const config = cloudICP.config || {};
	const isPositiveNumber = value => typeof value === 'number' && value > 0;
	const isCount = value => typeof value === 'number' && value >= 0 && Number.isFinite(value);
	return {
		// 默认开启；页面可设置 cloudICP.config.monitorAutoReconnect = false 关闭
		enabled: config.monitorAutoReconnect !== false,
		maxRetries: isCount(config.monitorReconnectMaxRetries) ? config.monitorReconnectMaxRetries : 3,
		delayMs: isPositiveNumber(config.monitorReconnectDelayMs) ? config.monitorReconnectDelayMs : 2000
	};
}
// 媒体连接异常断开（连接打开之后被对端或网络关闭，不是页面结束业务造成的）。
// 只做清理的话页面不知道这路业务已经中断，呼叫记录也一直停留在"通话中"；
// 监控场景下之后再对同一个摄像头发起监控会被当成重复监控而失败。
// 处理：监控类呼叫先只重建媒体连接（呼叫编号不变，页面无感知，见 rebuildMonitorMedia）；
// 重建没有恢复画面时，再按标准挂断流程结束该呼叫（平台侧释放、清理呼叫记录、页面收到 OnCallRelease），
// 并按配置用原来的参数自动重新发起监控（此时呼叫编号会变）。
// 非监控类音视频连接只做挂断，保持原有行为之外不自动重新发起业务。
function handleAbnormalMediaClose(connect, event) {
	const cid = event["cid"];
	const request = connect.monitorRequest;
	// 记下断开时的播放容器元素：等待期间页面把容器换成了别的元素（例如视频墙槽位复用）时不再重新发起
	const containerEl = request ? document.getElementById(request.playerContainerID) : null;
	const logWarn = logMsg => {
		cloudICP.util.log(typeof tabPageId === 'undefined' ? undefined : tabPageId, { "logLevel": "warn", "logMsg": 'cid=' + cid + ' ' + logMsg });
		console.warn('[abnormal media close] cid:', cid, logMsg);
	};
	const releaseAndReconnect = () => {
		const video = cloudICP.dispatch && cloudICP.dispatch.video;
		if (!video || typeof video.release !== 'function') {
			logWarn('release interface is unavailable, skip release and reconnect.');
			return;
		}
		let settled = false;
		new Promise(resolve => {
			// 工作线程里的释放请求最多重试 4 次、每次超时 10 秒，这里的等待时间要覆盖最坏情况
			const timer = setTimeout(() => { settled = true; resolve(null); }, 45000);
			try {
				video.release({ cid: cid, callback: data => {
					if (settled) return;
					settled = true;
					clearTimeout(timer);
					resolve(data);
				} });
			} catch (e) {
				settled = true;
				clearTimeout(timer);
				resolve(null);
			}
		}).then(data => {
			if (String(data && data["rsp"]) !== "0") {
				logWarn('release request failed, rsp: ' + (data ? data["rsp"] : 'none') + ', skip reconnect.');
				return;
			}
			const cfg = getMonitorReconnectConfig();
			if (!request || !cfg.enabled) return;

			let retries = _monitorReconnectCounts.get(request.to) || 0;
			if (Date.now() - connect.openedAt > MONITOR_RECONNECT_STABLE_MS) {
				retries = 0;
			}
			retries++;
			if (retries > cfg.maxRetries) {
				_monitorReconnectCounts.delete(request.to);
				logWarn('reconnect limit reached (' + cfg.maxRetries + '), stop reconnecting, camera: ' + request.to + '.');
				return;
			}
			_monitorReconnectCounts.set(request.to, retries);
			logWarn('reconnect monitor ' + retries + '/' + cfg.maxRetries + ' in ' + cfg.delayMs + 'ms, camera: ' + request.to + '.');
			setTimeout(() => {
				// 页面在等待期间已经移除或替换了播放容器：不再重新发起
				if (document.getElementById(request.playerContainerID) !== containerEl) {
					logWarn('player container is gone, skip reconnect, camera: ' + request.to + '.');
					return;
				}
				try {
					video.monitorVideo(Object.assign({}, request, { callback: result => {
						if (String(result && result["rsp"]) !== "0") {
							logWarn('reconnect monitor failed, rsp: ' + (result ? result["rsp"] : 'none') + ', desc: ' + (result && result["desc"]));
						}
					} }));
				} catch (e) {
					logWarn('reconnect monitor error: ' + (e && e.message));
				}
			}, cfg.delayMs);
		});
	};

	logWarn('media websocket closed unexpectedly, code: ' + event["code"] + ', reason: ' + (event["reason"] || ''));
	// 只有音视频连接走挂断流程；纯音频连接（语音、组呼等）不属于视频挂断接口的处理范围，保持原有行为
	if (connect.busnessType !== "audioAndVideo") return;

	// 稍等片刻再确认：如果这路呼叫已经被释放（页面或对端刚结束了业务，释放通知先于关闭事件到达），不再处理
	setTimeout(() => {
		getCallRecord(cid).then(record => {
			if (!record || record.callState != SDK_CALL_STATE_IN_CALL) {
				logWarn('call is not in progress any more, skip release and reconnect.');
				return;
			}
			const cfg = getMonitorReconnectConfig();
			const rebuilt = (request && cfg.enabled) ? rebuildMonitorMedia(connect, cfg, logWarn) : null;
			if (rebuilt) {
				// 'ok'（已恢复）和 'cancel'（呼叫或这路监控已结束）到此为止；'fail' 时改走挂断流程
				rebuilt.then(result => {
					if (result === 'fail') releaseAndReconnect();
				});
				return;
			}
			releaseAndReconnect();
		});
	}, 1000);
	}

	// 只重建媒体连接：呼叫和呼叫编号保持不变，页面不会收到挂断和新呼叫事件。
	// 重新建连使用和首次建连时相同的参数，走页面收到 STARTMEDIA 时的同一段建连代码，媒体服务器按视频、音频流标识认出原来的呼叫并继续发数据。
	// 返回一个 Promise，结果为 'ok'（已恢复出图）、'fail'（多次重建都没有恢复画面，需要改走挂断流程）或 'cancel'（呼叫已结束或页面已结束这路监控）。
	// 不适用时返回 null：同一条媒体连接上挂了多个播放器（重复监控）时，只重建这一个播放器不能恢复其余窗口。
	function rebuildMonitorMedia(connect, cfg, logWarn) {
	const cid = connect.cid;
	const param = connect.startParam;
	const hanndleData = connect.hanndleData;
	if (!param || typeof hanndleData !== 'function' || (connect.videoPlayers && connect.videoPlayers.length > 1)) return null;

	// 重建成功后不久又断开的情况连续出现：不再只重建媒体连接，交给挂断后重新发起监控处理
	let rounds = _monitorRebuildCounts.get(connect.monitorRequest.to) || 0;
	if (connect.openedAt && Date.now() - connect.openedAt > MONITOR_RECONNECT_STABLE_MS) {
		rounds = 0;
	}
	if (rounds >= cfg.maxRetries) {
		logWarn('media connection dropped shortly after the last rebuild ' + rounds + ' times (limit ' + cfg.maxRetries + '), skip media rebuild.');
		return null;
	}
	_monitorRebuildCounts.set(connect.monitorRequest.to, rounds + 1);

	const maxAttempts = Math.max(1, cfg.maxRetries);
	return new Promise(resolve => {
		let attempt = 0;
		let done = false;
		// 当前这次重建出来的连接；它关闭或解出画面的结果通过 mediaRebuildProbe 回调到这里
		let current = null;
		let timer = null;
		const finish = result => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			if (current) current.mediaRebuildProbe = null;
			resolve(result);
		};
		// 结束当前这次尝试：之后的关闭事件不再回调到这里。按页面结束业务的方式关闭这条连接，
		// 让原有的关闭处理停掉播放器、回收 worker 并清理登记，避免残留的播放器和登记影响之后的重新发起监控
		const dropCurrent = () => {
			clearTimeout(timer);
			if (current) {
				current.mediaRebuildProbe = null;
				current.closedByRelease = true;
				current.onclose({ code: 0, cid: cid });
				current = null;
			}
		};
		const tryOnce = () => {
			if (done) return;
			attempt++;
			let rebuilt = null;
			try {
				rebuilt = cloudICP.dispatch.noplugin.buildWebsocketCon(param, connect.busnessType, hanndleData);
			} catch (e) {
				logWarn('media rebuild error: ' + (e && e.message));
			}
			if (done) {
				// 等待建连期间页面结束了这路监控：直接回收刚建出来的连接
				if (rebuilt) releaseMediaSdkServerWs(rebuilt);
				return;
			}
			if (!rebuilt) {
				next();
				return;
			}
			current = rebuilt;
			const probe = {
				closed: byRelease => {
					if (current && current.mediaRebuildProbe === probe) {
						current = null;
						if (byRelease) {
							logWarn('media rebuild was released, stop rebuild.');
							finish('cancel');
						} else {
							logWarn('media rebuild attempt ' + attempt + ' failed: websocket closed.');
							next();
						}
					}
				},
				firstFrame: () => {
					if (done || !current || current.mediaRebuildProbe !== probe) return;
					// 建连期间这路呼叫可能已经被页面结束：恢复出图后再确认一次呼叫仍在通话中
					current.mediaRebuildProbe = null;
					getCallRecord(cid).then(record => {
						if (done) return;
						if (!record || record.callState != SDK_CALL_STATE_IN_CALL) {
							dropCurrent();
							finish('cancel');
							return;
						}
						clearTimeout(timer);
						current = null;
						logWarn('media rebuilt and video recovered on attempt ' + attempt + ', call id unchanged.');
						finish('ok');
					});
				}
			};
			current.mediaRebuildProbe = probe;
			// 连接打不开，或打开后迟迟没有解出画面：按本次失败处理
			timer = setTimeout(() => {
				if (done || !current || current.mediaRebuildProbe !== probe) return;
				logWarn('media rebuild attempt ' + attempt + ' failed: no video in ' + MONITOR_MEDIA_REBUILD_TIMEOUT_MS + 'ms.');
				dropCurrent();
				next();
			}, MONITOR_MEDIA_REBUILD_TIMEOUT_MS);
		};
		const next = () => {
			if (done) return;
			if (attempt >= maxAttempts) {
				finish('fail');
				return;
			}
			setTimeout(tryOnce, cfg.delayMs);
		};
		tryOnce();
	});
	}

// 读取 SDK 里的呼叫记录。多窗口模式下记录保存在工作线程里，单窗口模式下直接在本页面的 cloudICP.util 中
function getCallRecord(cid) {
	return new Promise(resolve => {
		const manager = cloudICP.util && cloudICP.util.callStatusMgr;
		if (manager && manager.allCalls) {
			resolve(manager.allCalls[cid]);
			return;
		}
		const noplugin = cloudICP.dispatch && cloudICP.dispatch.noplugin;
		if (!noplugin || typeof noplugin.callCloudICP !== 'function' || typeof cid === 'undefined') {
			resolve(null);
			return;
		}
		let settled = false;
		const timer = setTimeout(() => { settled = true; resolve(null); }, 5000);
		try {
			noplugin.callCloudICP('util.callStatusMgr.allCalls', [], data => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				resolve(data && data.data ? data.data[cid] : null);
			});
		} catch (e) {
			settled = true;
			clearTimeout(timer);
			resolve(null);
		}
	});
}
ICPSDK_Dispatch_NoPlugin.prototype.buildWebsocketCon = function (param, type, hanndleData) {
	let _mediaSDKServerWs = {};
	// let isScan = false;
	let MspPlayer = null;
	let videoCapture = null;
	let videoDecodeWorker = null;
	let rtpHandleWorker = null;
	let channel = null;
	var videoArr = null;
	var videoSsrc = null;
	var audioArr = null;
	var audioSsrc = null;
	var wssUrl = null;
	var tabPageId;
	var bccDomain = "eapp610.huawei.com:";
	var mdcip = null;
	var supportBdcDomain = cloudICP.userInfo["param"] === "bdc" ? true : false;
	if (cloudICP.userInfo["ws"]) {
		wsAddr = cloudICP.userInfo["ws"].split(",");
		mdcip = wsAddr[0];
	}

	if (type == "audioAndVideo") {
		videoArr = param["server_video"].split(",");
		if (supportBdcDomain && videoArr[0] != "0.0.0.0" && videoArr[0] != mdcip) {
			bccDomain = ipToDomainCustom(videoArr[0]);
		}
		videoSsrc = param["video_ssrc"];
		audioSsrc = param["audio_ssrc"];
		wssUrl = "wss://"+ bccDomain + videoArr[1];
		rtpHandleWorker = new Worker('js/worker/rtp.handle.worker.js'); //, {type : 'module'}
		videoDecodeWorker = new Worker('js/worker/video.play.worker.js', {type : 'module'}); //, {type : 'module'}
		channel = new MessageChannel();
	} else if (type == "audio") {
		audioArr = param["server"].split(",");
		if (supportBdcDomain && audioArr[0] != "0.0.0.0" && audioArr[0] != mdcip) {
			bccDomain = ipToDomainCustom(audioArr[0]);
		}
		audioSsrc = param["audio_ssrc"];
		wssUrl = "wss://"+ bccDomain + audioArr[1];
		rtpHandleWorker = new Worker('js/worker/rtp.handle.worker.js'); //, {type : 'module'}
	}
	var curTime = cloudICP.util.getCurrentDate();
	if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToMediaSDKServer: WebSocket connect begin.")) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "info",
			"logMsg": 'connectToMediaSDKServer: WebSocket connect begin.'
		});
	};
	cloudICP.util.log(tabPageId, {
		"logLevel": "info",
		"logMsg": 'cid=' + param["cid"] + ' start new websocket for recv rtp data.'
	});

	_mediaSDKServerWs.channel = channel;	
	_mediaSDKServerWs.rtpHandleWorker = rtpHandleWorker;
	_mediaSDKServerWs.videoDecodeWorker = videoDecodeWorker;
	_mediaSDKServerWs.cid = param["cid"];
	_mediaSDKServerWs.wssUrl = wssUrl;
	_mediaSDKServerWs.busnessType = type;
	// 记下本次建连的参数和播放器创建函数：监控媒体连接异常断开后，用同样的参数重建媒体连接（呼叫编号不变）
	_mediaSDKServerWs.startParam = param;
	_mediaSDKServerWs.hanndleData = hanndleData;
	// 由监控媒体重建流程创建的连接上会设置回调对象（rebuildMonitorMedia），用来判定这次重建是否成功
	_mediaSDKServerWs.mediaRebuildProbe = null;
	// 监控类连接：记下发起监控时使用的参数，媒体连接异常断开后按同样的参数重新发起。
	// 只处理视频监控这一类呼叫，视频点呼、视频分发、视频会议等不会重新发起
	if (param.call && param.call.callType == SDK_CALL_TYPE_MONITOR && param.windowInfos && param.windowInfos["playerContainerID"]) {
		const windowInfo = param.windowInfos;
		const monitorParam = {};
		for (const key of ["fmt", "mute", "confirm", "camera"]) {
			if (undefined !== windowInfo[key]) monitorParam[key] = windowInfo[key];
		}
		_mediaSDKServerWs.monitorRequest = {
			to: param["callee"],
			playerContainerID: windowInfo["playerContainerID"],
			monitorParam: monitorParam
		};
	}
	_mediaSDKServerWs.renderingFlag = false;
	_mediaSDKServerWs.bitmap = null;
	_mediaSDKServerWs.cutdownCount = 0;
	_mediaSDKServerWs.renderCountTotal = 0;
	_mediaSDKServerWs.renderTimeTotal = 0;
	if (typeof MozWebSocket == "undefined") {
		_mediaSDKServerWs.binaryType = 'arraybuffer';
	}
	
	// 主线程创建管道
	cloudICP.util.log(tabPageId, {
		"logLevel": "info",
		"logMsg": 'created rtp.handle.worker.js'
	});

	if(!rtpHandleWorker) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": 'cid=' + param["cid"] + ' create rtpHandleWorker failure.'
		});
		if (channel) {
			channel.port1.close();
			channel.port2.close();
			channel = null;
		}
		if (videoDecodeWorker) {			
			videoDecodeWorker.terminate();
			videoDecodeWorker = null;
		}
		return;
	}	

	// 关闭websocket连接
	_mediaSDKServerWs.onclose = function (event) {
		// 连接打开之后、又不是页面结束业务造成的关闭：属于异常断开，需要结束呼叫并（监控类）尝试恢复
		const abnormal = this.erroredWhileOpen || (this.readyState === 1 && !this.closedByRelease);
		// 标记连接已关闭：hanndleData 等待播放容器期间断连时，据此终止创建采集和播放器
		this.readyState = 0;
		cloudICP.util.log(tabPageId, {
			"logLevel": "info",
			"logMsg": 'cid=' + event["cid"] + ' websocket status: close.'
		});	
		if (_mediaWssMap.has(event["cid"])) {
			let mediaItem = _mediaWssMap.get(event["cid"]);
			if (mediaItem["player"]) {
				mediaItem["player"].stop();
				mediaItem["player"] = null;
				MspPlayer = null;
			}
			if (mediaItem["capture"]) {
				mediaItem["capture"].stop();
				mediaItem["capture"] = null;
			}
			if (mediaItem["connect"]) {
				releaseMediaSdkServerWs(mediaItem["connect"]);
			}
			_mediaWssMap.delete(event["cid"]);
		} else {
			// 建连阶段（cid 尚未入 _mediaWssMap）就断开：直接回收本连接的 worker、channel
			releaseMediaSdkServerWs(this);
		}

		var curTime = cloudICP.util.getCurrentDate();
		if (event.code === 1000) {
			if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "]" + " The connection is closed.")) {
				console.log("[INFO][" + curTime + "]" + "The connection is closed.");
				let logContent = "[INFO][" + curTime + "]" + "The connection is closed.";
				serverLogger("info", logContent);
			}
		} else if (event.code === 1002) {
			if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] code:" + event.code + " reason: The protocol is wrong and the connection is closed.")) {
				console.error("[INFO][" + curTime + "] code:" + event.code + " reason: The protocol is wrong and the connection is closed.");

				let logContent = "[INFO][" + curTime + "] code:" + event.code + " reason: The protocol is wrong and the connection is closed.";
				serverLogger("info", logContent);
			}
		} else if (event.code === 1006) {
			if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] code:" + event.code + " reason: The connection is closed and the connection cannot be established.")) {
				console.error("[INFO][" + curTime + "] code:" + event.code + " reason: The connection is closed and the connection cannot be established.");
			let logContent = "[INFO][" + curTime + "] code:" + event.code + " reason: The connection is closed and the connection cannot be established.";
			serverLogger("info", logContent);
			}
		} else if (event.code === 1011) {
			if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] code:" + event.code + " reason: The server is wrong and the request could not be completed.")) {
				console.error("[INFO][" + curTime + "] code:" + event.code + " reason: The server is wrong and the request could not be completed.");

			let logContent = "[INFO][" + curTime + "] code:" + event.code + " reason: The server is wrong and the request could not be completed.";
			serverLogger("info", logContent);
			
			}
		} else {
			if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] code:" + event.code + " The connection is closed.")) {
				console.error("[INFO][" + curTime + "] code:" + event.code + " The connection is closed.");
				let logContent = "[INFO][" + curTime + "] code:" + event.code + " The connection is closed.";
				serverLogger("info", logContent);
			}
		}

		if (this.mediaRebuildProbe) {
			// 由监控媒体重建流程创建的连接：关闭结果交给重建流程判定，不再进入异常断开处理
			this.mediaRebuildProbe.closed(this.releasedByPage === true);
		} else if (abnormal) {
			handleAbnormalMediaClose(this, event);
		}
		_mediaSDKServerWs = null;
		cloudICP.util.log(tabPageId, {
			"logLevel": "info",
			"logMsg": '已经关闭ws.'
		});
	};
	

	_mediaSDKServerWs.send = function (value) {
		if (_mediaSDKServerWs.rtpHandleWorker) {
			_mediaSDKServerWs.rtpHandleWorker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.SEND_RTP_DATA, data: value });
		}
	}

	// 监听sdkserver ws错误事件
	_mediaSDKServerWs.onerror = function (event) {
		// 连接出错后一定还会收到关闭事件：记下出错时连接是否已打开，随后的 onclose 据此识别异常断开
		this.erroredWhileOpen = (this.readyState === 1 || this.erroredWhileOpen) && !this.closedByRelease;
		// 标记连接已关闭：hanndleData 等待播放容器期间断连时，据此终止创建采集和播放器
		this.readyState = 0;
		cloudICP.util.log(tabPageId, {
			"logLevel": "info",
			"logMsg": 'cid=' + event["cid"] + ' websocket status: error.'
		});
		if (_mediaWssMap.has(event["cid"])) {
			let mediaItem = _mediaWssMap.get(event["cid"]);
			if (mediaItem["player"]) {
				mediaItem["player"].stop();
				mediaItem["player"] = null;
				MspPlayer = null;
			}
			if (mediaItem["capture"]) {
				mediaItem["capture"].stop();
				mediaItem["capture"] = null;
			}
			if (mediaItem["connect"]) {
				releaseMediaSdkServerWs(mediaItem["connect"]);
			}
			_mediaWssMap.delete(event["cid"]);
		}

		// 清除画面
		const domName = `playDom-${event["cid"]}`;
		const container = document.getElementById(domName);
		if (container) {
			container.remove();
		}

		var curTime = cloudICP.util.getCurrentDate();
		if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] code:" + event.code + " connectToMediaSDKServer: WebSocket error observed.")) {
			console.error("[INFO][" + curTime + "] connectToMediaSDKServer: WebSocket error observed.");
			let logContent = "[INFO][" + curTime + "] connectToMediaSDKServer: WebSocket error observed.";
			serverLogger("info", logContent);
		};
	};

	// 将端口传递给两个Worker，启动worker间的channel message 通道。
	if (type == 'audioAndVideo') {
		rtpHandleWorker.postMessage({ 
			type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL, 
			port: channel.port1 
		}, [channel.port1]);
	}
	
	if (videoDecodeWorker) {
		videoDecodeWorker.postMessage({ 
			type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL, 
			port: channel.port2 
		}, [channel.port2]);

		// 在途帧限流：一帧被丢弃或渲染完成后通知解码 worker，允许其发送下一帧
		function ackYuvDataConsumed(worker, seq) {
			try {
				if (worker) {
					worker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA_ACK, seq: seq });
				}
			} catch (e) {
				// 发送失败时 worker 侧只能等超时放行，会周期性掉帧，必须留痕
				cloudICP.util.log(tabPageId, {
					"logLevel": "warn",
					"logMsg": 'ack yuv consumed failed: ' + (e && e.message)
				});
			}
		}
		// 音视频流数据，解码worker，接收decoder worker发来的消息
		videoDecodeWorker.onmessage = function (event) {
			const resultVal = event.data;
			switch(resultVal.type){
				case ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA:
				// 重建的媒体连接第一次解出画面：通知重建流程本次重建成功
				if (_mediaSDKServerWs.mediaRebuildProbe) {
				_mediaSDKServerWs.mediaRebuildProbe.firstFrame();
				}
				if(true == videoDecodeWorker.firstYuvdata) {
						cloudICP.util.log(tabPageId, {
							"logLevel": "info",
							"logMsg": 'decode over, render pic now.'
						});
						videoDecodeWorker.firstYuvdata = false;
					}
					if (!resultVal.data) {
						ackYuvDataConsumed(event.target, resultVal.seq);
						return;
					}
					if(_mediaSDKServerWs.renderingFlag) {
						_mediaSDKServerWs.cutdownCount++;
						cloudICP.util.log(tabPageId, {
								"logLevel": "info",
								"logMsg": 'afterDecode render pic cutdown:' + _mediaSDKServerWs.cutdownCount
						});
						delete event.data.data;
						ackYuvDataConsumed(event.target, resultVal.seq);
						return;
					}
					_mediaSDKServerWs.renderingFlag = true;
					_mediaSDKServerWs.bitmap = resultVal;
					_mediaSDKServerWs.renderCountTotal++;
						_mediaSDKServerWs.renderStartTime = performance.now();
						setTimeout(() => {
							// 渲染回调需保证 releasing 标志一定复位，避免单帧异常导致后续全部被 cutdown 丢弃（画面冻结）
							try {
								// 挂断清理可能已把 ws 置 null，渲染回调需判空防护
								if (_mediaSDKServerWs && _mediaSDKServerWs.bitmap) {
								for(let i = 0; i < _mediaSDKServerWs.videoPlayers.length; i++ ) {
									let Obj = _mediaWssMap.get(_mediaSDKServerWs.videoPlayers[i].rtpCID);
									if (Obj) {
										Obj.width = _mediaSDKServerWs.bitmap.width;
										Obj.height = _mediaSDKServerWs.bitmap.height;
										_mediaWssMap.set(_mediaSDKServerWs.videoPlayers[i].rtpCID, Obj);
									}
									let player = _mediaSDKServerWs.videoPlayers[i];
									// 解码降级兼容：播放器按 webcodecs 创建时是 2D canvas 渲染器（gl 为 null），
									// wasm 输出的紧凑 YUV420P 无法走 gl.renderImg，转成 VideoFrame 复用其 2D 渲染通路
									if (null == player.gl && player.canvasCtx && typeof VideoFrame !== 'undefined') {
										let frame = null;
										try {
											frame = new VideoFrame(_mediaSDKServerWs.bitmap.data, {
												format: 'I420',
												codedWidth: _mediaSDKServerWs.bitmap.width,
												codedHeight: _mediaSDKServerWs.bitmap.height,
												timestamp: Number(_mediaSDKServerWs.bitmap.pts) || 0
											});
											player.handleFrame(frame, true);
											frame = null;
										} catch (e) {
											if (frame) { try { frame.close(); } catch (e2) { } }
											if (!_mediaSDKServerWs.yuvRenderErrorLogged) {
												_mediaSDKServerWs.yuvRenderErrorLogged = true;
												console.error('[video.render] wasm YUV->VideoFrame render failed, cid:', _mediaSDKServerWs.cid, e);
											}
										}
									} else {
										player.handleYUVData(_mediaSDKServerWs.bitmap.data, _mediaSDKServerWs.bitmap.size, 
											_mediaSDKServerWs.bitmap.pts, _mediaSDKServerWs.bitmap.width, _mediaSDKServerWs.bitmap.height, 0, 1);
									}
								}
								_mediaSDKServerWs.renderTimeTotal += (performance.now() - _mediaSDKServerWs.renderStartTime);
								if (0 == _mediaSDKServerWs.renderCountTotal % 100) {
									cloudICP.util.log(tabPageId, {
											"logLevel": "info",
											"logMsg": '[Efficiency_Statistics][video.render] cid: ' + _mediaSDKServerWs.cid + ' , afterDecode render one pic use time:' + (_mediaSDKServerWs.renderTimeTotal / 100) + 'ms'
									});
									_mediaSDKServerWs.renderTimeTotal = 0;
									_mediaSDKServerWs.renderCountTotal = 0;
								}	
							}
							} finally {
								if (_mediaSDKServerWs) {
									_mediaSDKServerWs.bitmap = null;
									_mediaSDKServerWs.renderingFlag = false;
								}
								ackYuvDataConsumed(event.target, resultVal.seq);
							}
						}, 0);
					break;
				case ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA:
				// 重建的媒体连接第一次解出画面：通知重建流程本次重建成功
				if (_mediaSDKServerWs.mediaRebuildProbe) {
				_mediaSDKServerWs.mediaRebuildProbe.firstFrame();
				}
				if(true == videoDecodeWorker.firstDemuxdata) {
						cloudICP.util.log(tabPageId, {
							"logLevel": "info",
							"logMsg": 'webcodecs over, render pic now.'
						});
						videoDecodeWorker.firstDemuxdata = false;
					}
					if (!resultVal.frameDecData || typeof resultVal.frameDecData.close !== 'function') {
						return;
					}
					if(_mediaSDKServerWs.renderingFlag) {
						_mediaSDKServerWs.cutdownCount++;
						cloudICP.util.log(tabPageId, {
								"logLevel": "info",
								"logMsg": 'afterDecode render pic cutdown:' + _mediaSDKServerWs.cutdownCount
						});
						resultVal.frameDecData.close();
						delete event.data.frameDecData;
						return;
					}
					_mediaSDKServerWs.renderingFlag = true;
					_mediaSDKServerWs.bitmap = resultVal;
					_mediaSDKServerWs.renderCountTotal++;
						_mediaSDKServerWs.renderStartTime = performance.now();
						setTimeout(() => {
							// 挂断清理可能已把 ws 置 null，渲染回调需判空防护
							if (_mediaSDKServerWs && _mediaSDKServerWs.bitmap && _mediaSDKServerWs.bitmap.frameDecData) {
							for(let i = 0; i < _mediaSDKServerWs.videoPlayers.length; i++ ) {
								let Obj = _mediaWssMap.get(_mediaSDKServerWs.videoPlayers[i].rtpCID);
								if (Obj) {
									Obj.width = _mediaSDKServerWs.bitmap.frameDecData.displayWidth;
									Obj.height = _mediaSDKServerWs.bitmap.frameDecData.displayHeight;
									_mediaWssMap.set(_mediaSDKServerWs.videoPlayers[i].rtpCID, Obj);
								}
								_mediaSDKServerWs.videoPlayers[i].handleFrame(_mediaSDKServerWs.bitmap.frameDecData, true);
							}
							_mediaSDKServerWs.bitmap = null;
							_mediaSDKServerWs.renderingFlag = false;
							_mediaSDKServerWs.renderTimeTotal += (performance.now() - _mediaSDKServerWs.renderStartTime);
							if (0 == _mediaSDKServerWs.renderCountTotal % 100) {
								cloudICP.util.log(tabPageId, {
										"logLevel": "info",
										"logMsg": '[Efficiency_Statistics][video.render] cid: ' + _mediaSDKServerWs.cid + ' , afterDecode render one pic use time:' + (_mediaSDKServerWs.renderTimeTotal / 100) + 'ms'
								});
								_mediaSDKServerWs.renderTimeTotal = 0;
								_mediaSDKServerWs.renderCountTotal = 0;
							}
						}
					}, 0);	
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.AUDIO_DATA:
					if (resultVal.cid) {							
						var retEvent = {
							"eventName": "onMediaNotify",
							"rsp": "0",
							"value": {
								"cid": resultVal["cid"],
								"format": 'PCM',
								"data": new Uint8Array(resultVal.start)
							}
						}
						if ((-1 !== cloudICP.config["mode"].indexOf("explore_more")) && typeof funcMap[mediadataFuncId] === 'function') {
							funcMap[mediadataFuncId](retEvent);
						} else {
							cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["onMediaNotify"](retEvent);
						}
					}
					for(let i = 0; i < _mediaSDKServerWs.videoPlayers.length; i++ ) {
						_mediaSDKServerWs.videoPlayers[i].handleAudioData(resultVal.start, resultVal.size, resultVal.pts, 1);
					}
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.SEND_RTP_DATA:
					videoCapture.handleRtpData(resultVal.start, resultVal.size, 1);
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.RSP_MSG:
						cloudICP.util.log(tabPageId, {
							"logLevel": "info",
							"logMsg": 'Recv Worker interface response message:' + event.data
						});
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.WORKER_RECV_RTP_IS_READY:
						cloudICP.util.log(tabPageId, {
							"logLevel": "info",
							"logMsg": 'worker is ready recv rtp data.'
						});
					_mediaSDKServerWs.workerIsReady = true;
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.H264_H265_DATA:
					for(let i = 0; i < _mediaSDKServerWs.videoPlayers.length; i++ ) {
						_mediaSDKServerWs.videoPlayers[i].saveDemuxData(resultVal.videodata, resultVal.frametype);
					}
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.REQUEST_WASM_FALLBACK:
					// 解码降级：webcodecs 硬解/软解均无画面时，重建解码 worker，切 wasm 软解
					rebuildVideoDecodeWorkerToWasm(resultVal.reason);
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.DEGRADE_LOG:
					// 解码 worker 的降级诊断日志落盘（worker console 不进入 serverLogger 文件）
					cloudICP.util.log(tabPageId, {
						"logLevel": "warn",
						"logMsg": '[video.worker][degrade] cid=' + resultVal.cid + ' ' + resultVal.msg
					});
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.VIDEO_INFO_RESULT:
					let Obj = _mediaWssMap.get(resultVal.cid);  
					const width = Obj ? Obj.width : 640;
					const height = Obj ? Obj.height : 480;
	
					const getFmtByWidthAndHeight = (width, height) => {
						const fmt = {
							"0": { width: 176, height: 144 },
							"1": { width: 352, height: 288 },
							"2": { width: 640, height: 480 },
							"3": { width: 1280, height: 720 },
							"4": { width: 1920, height: 1080 },
							"5": { width: 2560, height: 1440 },
							"6": { width: 4096, height: 2160 },
						}
						//按宽乘以高进行大小比较 考虑宽高是竖屏的情况
						const widthHeight = width * height;
						let matchedKey = "2"; // 默认返回640x480
						for(let key in fmt) {
							//找到最大的满足条件的fmt（即小于等于输入分辨率的最大分辨率）
							if(fmt[key].width * fmt[key].height <= widthHeight) {
								matchedKey = key;
							} else {
								// 一旦超过输入分辨率就停止，返回上一个匹配的
								break;
							}
						}
						return matchedKey;
					}
	
					if (resultVal.videoInfo && typeof resultVal.videoInfo === 'object') {
						resultVal.videoInfo.fmt = getFmtByWidthAndHeight(width, height);
					} else {
						console.warn("OnQueryVideoInfoResult: videoInfo is null (wasm not ready or info invalid), cid=", resultVal.cid);
					}
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						var retEvent;
						if (resultVal && resultVal.videoInfo && typeof resultVal.videoInfo === 'object')  // 修改判断条件
						{
							retEvent = {
								"eventName": "OnQueryVideoInfoResult",
								"rsp": "0",
								"value": {
									"cid": resultVal.cid,
									"bitRate": resultVal.videoInfo.bitrate,
									"lossRate": resultVal.videoInfo.packetLossRate,
									"frameRate": resultVal.videoInfo.framerate,
									"fmt": resultVal.videoInfo.fmt
								}
							}
						}
						else
						{
							retEvent = {
								"eventName": "OnQueryVideoInfoResult",
								"rsp": "-1",
								"value": {  // 保持结构一致
									"cid": resultVal ? resultVal.cid : "",
								}
							}
						}
						cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnQueryVideoInfoResult"].event = retEvent;
						sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnQueryVideoInfoResult"]); 
					}
					else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) {
						const funcId = `func_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
						const message = {
							type: "SendVideoInfoResult",
							tabPageId: tabPageId,
							value: {
								funcId,
								resultVal: resultVal
							},
						};
					
						window.myWorker.port.postMessage([json2String(message)]);
					}
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.CALLBACK_AUDIO_STREAM_DATA:
				case ACTION_MSG_TYPE.DATA_TYPE.CALLBACK_VIDEO_STREAM_DATA:
				{												
					var retEvent = {
						"eventName": "onMediaNotify",
						"rsp": "0",
						"value": {
							"cid": resultVal["cid"],
							"format": resultVal["format"],
							"data": resultVal["data"]
						}
					}
					if ( (-1 !== cloudICP.config["mode"].indexOf("explore_more")) && typeof funcMap[mediadataFuncId] === 'function') {
						funcMap[mediadataFuncId](retEvent);
					} else {
						cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["onMediaNotify"](retEvent);
					}
				}
				break;
				default:
				break;
			}
		};
	}
	
	// 解码降级：重建 video.play.worker，按 wasm 软解继续。
	// 仅重建解码侧 worker/channel，websocket 与 rtp.handle.worker 保持不动；重建期间 rtp 包由 rtp worker 缓存，解码初始化完成后恢复。
	async function rebuildVideoDecodeWorkerToWasm(reason) {
		if (!_mediaSDKServerWs || !videoDecodeWorker || _mediaSDKServerWs.videoDecodeWorker !== videoDecodeWorker) {
			return;
		}
		const cid = param["cid"];
		cloudICP.util.log(tabPageId, {
			"logLevel": "warn",
			"logMsg": 'cid=' + cid + ' decode degrade: rebuild video worker to wasm, reason: ' + reason
		});
		console.warn('[rebuildVideoDecodeWorkerToWasm] cid:', cid, ', reason:', reason, ', tier -> wasm');
		// 复用旧 worker 的消息回调（其闭包引用外层 videoDecodeWorker 变量，重建后自动指向新 worker）
		const oldHandler = videoDecodeWorker.onmessage;
		try {
			videoDecodeWorker.onmessage = null;
			videoDecodeWorker.terminate();
		} catch (e) {
			console.warn('[rebuildVideoDecodeWorkerToWasm] terminate old worker failed, cid:', cid, e);
		}
		// 旧通道随旧 worker 一起废弃
		if (channel) {
			try { channel.port1.close(); } catch (e) { }
			try { channel.port2.close(); } catch (e) { }
		}

		try {
			const newWorker = new Worker('js/worker/video.play.worker.js', {type : 'module'});
			const newChannel = new MessageChannel();
			videoDecodeWorker = newWorker;
			channel = newChannel;
			_mediaSDKServerWs.videoDecodeWorker = newWorker;
			_mediaSDKServerWs.channel = newChannel;
			newWorker.onmessage = oldHandler;

			// 先更新 rtp.handle.worker 的解码通道：其内部会重置就绪标志并缓存新收到的 RTP，
			// 等新解码 worker 初始化完成（DECODE_WORKER_INIT_WASM_OVER）后再放行
			rtpHandleWorker.postMessage({
				type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL,
				port: newChannel.port1
			}, [newChannel.port1]);
			newWorker.postMessage({
				type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL,
				port: newChannel.port2
			}, [newChannel.port2]);

			// 采集器（摄像头/麦克风上行）重新绑定新的解码 worker
			const wssObj = _mediaWssMap.get(cid);
			if (wssObj && wssObj.capture) {
				videoCapture = wssObj.capture;
				videoCapture.setVideoWorker(newWorker);
			}
			if (wssObj) {
				wssObj.videoDecodeWorker = newWorker;
				_mediaWssMap.set(cid, wssObj);
			}

			// 强制 wasm 软解模式重新初始化：新 worker 内为全新 wasm 实例，_InitDecoder 首次调用
			const wasmCfg = Object.assign({}, (_mediaSDKServerWs.mspPlayConfig || {}));
			wasmCfg.decodeMode = 0;        // 0--wasm解码  1--webcodecs解码
			wasmCfg.useWebcodecs = false;
			wasmCfg.systemType = cloudICP.config.systemType;
			_mediaSDKServerWs.mspPlayConfig = wasmCfg;
			newWorker.firstDemuxdata = true;
			newWorker.firstYuvdata = true;
			newWorker.postMessage({
				type: ACTION_MSG_TYPE.DATA_TYPE.INIT_WORKER_VIDEO_DECODER,
				mspPlayConfig: wasmCfg,
				cid: cid,
				debug: sessionStorage.getItem('isDebug') == 1 ? true : false
			});
			console.warn('[rebuildVideoDecodeWorkerToWasm] rebuild done, cid:', cid);
		} catch (e) {
			console.error('[rebuildVideoDecodeWorkerToWasm] rebuild failed, cid:', cid, e);
		}
	}

	// 通知 rtp worker 创建与bdc之间的websocket链接	
	var websocketParam = {
		wssUrl: wssUrl,
		videoArr: videoArr,
		videoSsrc: videoSsrc,
		audioArr: audioArr,
		audioSsrc: audioSsrc,
		type: type,
		cid: param.cid,
	};
	rtpHandleWorker.postMessage({ 
		type: ACTION_MSG_TYPE.DATA_TYPE.CREATE_WEBSOCKET_TO_BDC, 
		websocketParam: websocketParam 
	});
	cloudICP.util.log(tabPageId, {
		"logLevel": "info",
		"logMsg": 'rtp.handle.worker开始建立连接：' + wssUrl
	});
	
	// rtp包收发处理worker，接收rtp handle worker发来的消息
	let audioPlayErrorLogTime = 0; // 音频包送播放器异常的日志限流时间戳
	rtpHandleWorker.onmessage = async function (event) {
		const resultVal = event.data;
		switch(resultVal.type){
			case ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ONPEN: {//websocket接通 收到onpen事件
				cloudICP.util.log(tabPageId, {
					"logLevel": "info",
					"logMsg": 'cid=' + resultVal.cid + ' websocket status: open.'
				});
				
				// 发送ackflag
				if (param.ackReplyParam) {
					param.ackReplyParam["callback"] = function (data) {
						cloudICP.util.log(tabPageId, {
							"logLevel": "info",
							"logMsg": "send ack reply sdkserver rsp: " + JSON.stringify(data)
						});
					}
					param.ackReplyParam.cid = param.cid;
					param.ackReplyParam.ackflag = true;
					cloudICP.util.restfulRequest(param.ackReplyParam);	
				}
		
				var mspPlayConfig= {};
				_mediaSDKServerWs.videoPlayers = [];
				_mediaSDKServerWs.curFlag = 'opening';
				_mediaSDKServerWs.readyState = 1;
				_mediaSDKServerWs.openedAt = Date.now();
				// 创建capture和player，并返回player
				MspPlayer = await hanndleData(_mediaSDKServerWs, param, mspPlayConfig);
				// 组呼(1006)本端为讲话人时只建上行采集、不建播放器，会合法返回 null；此时该 cid 已登记
				// 本次连接的 capture，属正常情况，必须保留媒体通道，否则本端放权后对方抢权(1011)收不到下行音频。
				// 仅当没有本次连接创建的采集（如 3003/3006 播放容器超时未渲染、或等待期间建连中断）才判定失败。
				const mediaItem = _mediaWssMap.get(param["cid"]);
				// 连接存活要用 map 中登记的连接判断：onclose 会把外层 _mediaSDKServerWs 置 null，届时取不到 readyState
				const keepCaptureOnly = MspPlayer === null && mediaItem && mediaItem.connect &&
					mediaItem.connect === _mediaSDKServerWs && mediaItem.capture &&
					mediaItem.connect.readyState === 1;
				if (MspPlayer === null && !keepCaptureOnly) {
					// 等待期间断链时 hanndleData 仍会登记死连接的 capture 与 map 条目，需一并回收，
					// 避免麦克风常开、cid 被永久占用导致后续无法重建媒体面
					if (mediaItem && (!mediaItem.connect || mediaItem.connect.readyState !== 1)) {
						if (mediaItem.capture) {
							mediaItem.capture.stop();
							mediaItem.capture = null;
						}
						_mediaWssMap.delete(param["cid"]);
					}
					// 媒体面创建失败：回收 worker、channel，不再往下走
					cloudICP.util.log(tabPageId, {
						"logLevel": "error",
						"logMsg": 'cid=' + param["cid"] + ' create capture/player failed, release media websocket resources.'
					});
					releaseMediaSdkServerWs(_mediaSDKServerWs);
					break;
				}
				if (MspPlayer !== null) {
					_mediaSDKServerWs.videoPlayers.push(MspPlayer);
				}
				_mediaSDKServerWs.MspPlayer = MspPlayer;
				if (_mediaSDKServerWs.busnessType == "audioAndVideo") {					
					// 保存本路播放配置，解码降级重建 worker 时复用（保持分辨率/payload 等参数不变）
					_mediaSDKServerWs.mspPlayConfig = mspPlayConfig;
					// 初始化videoDecodeWorker：创建解码器、启动wasm
					videoDecodeWorker.firstDemuxdata = true;
					videoDecodeWorker.firstYuvdata = true;
					var params = {};
					params.type = ACTION_MSG_TYPE.DATA_TYPE.INIT_WORKER_VIDEO_DECODER;
					mspPlayConfig.systemType = cloudICP.config.systemType;
					params.mspPlayConfig = mspPlayConfig;
					params.cid = param["cid"];
					params.debug = sessionStorage.getItem('isDebug') == 1 ? true : false;
					videoDecodeWorker.postMessage(params);

					// 摄像头、麦克风采集器， 配置解码器worker
					let wssObj = _mediaWssMap.get(param["cid"]);
					if (wssObj && wssObj.capture) {
						videoCapture = wssObj.capture;
						videoCapture.setVideoWorker(videoDecodeWorker);
					}
					// 更新wssOject对象，添加解码器对象
					if(wssObj){
						wssObj.videoDecodeWorker = videoDecodeWorker;
						_mediaWssMap.set(param["cid"], wssObj);
					}
					
				}
		
				cloudICP.util.log(tabPageId, {
					"logLevel": "info",
					"logMsg": 'video player mount start.'
				});
		
				if (MspPlayer !== null) MspPlayer.mount();
				cloudICP.util.log(tabPageId, {
					"logLevel": "info",
					"logMsg": 'video player mount over.'
				});
		
				var curTime = cloudICP.util.getCurrentDate();
				if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToMediaSDKServer: WebSocket connection open.")) {
					cloudICP.util.log(tabPageId, {
						"logLevel": "info",
						"logMsg": 'connectToMediaSDKServer: WebSocket connection open.'
					});
				}
		
				_mediaSDKServerWs.workerIsReady = false;
				_mediaSDKServerWs.getFirstMarker = false;
				_mediaSDKServerWs.recvRtpMarkerCount = 0;
				cloudICP.util.log(tabPageId, {
					"logLevel": "info",
					"logMsg": '_mediaSDKServerWs.onopen handle over.'
				});
				break;
			}
			case ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_CLOSE: {
				if(typeof _mediaSDKServerWs.onclose === 'function') {
					_mediaSDKServerWs.onclose(resultVal.data);
				}
				break;				
			}
			case ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ERROR: {
				if(typeof _mediaSDKServerWs.onerror === 'function') {
					_mediaSDKServerWs.onerror(resultVal.data);
				}
				break;				
			}
			case ACTION_MSG_TYPE.DATA_TYPE.ONLY_AUDIO_RTP_PACKET: {
				// onclose 会把 _mediaSDKServerWs 置 null；该 handler 是 async 函数，抛异常会成为未捕获的 promise 拒绝
				if(_mediaSDKServerWs && _mediaSDKServerWs.MspPlayer) {
					try {
						_mediaSDKServerWs.MspPlayer.play(resultVal.data);
					} catch (e) {
						// 异常若持续发生约 50 条/秒，会刷屏并拖慢 DevTools，限流为每 5 秒一条
						const now = Date.now();
						if (now - audioPlayErrorLogTime > 5000) {
							audioPlayErrorLogTime = now;
							console.error('[rtpHandleWorker] push audio rtp to MspPlayer failed, cid:', resultVal.cid, e);
						}
					}
				}
			}
		}
	}

	return _mediaSDKServerWs;
}

ICPSDK_Dispatch_NoPlugin.prototype.receiveRTPData = function (cid) {
}

ICPSDK_Dispatch_NoPlugin.prototype.closeMspPlayerAndDom = function (cid) {
	let mediaItem = _mediaWssMap.get(cid);
	let bussWebsocket = mediaItem?.connect;
	let videoDecodeWorker = mediaItem?.videoDecodeWorker;
	if (!mediaItem || !bussWebsocket) {
		console.warn('[closeMspPlayerAndDom] entry, not find bussWebsocket for cid=', cid);
		return;
	}
	console.log('[closeMspPlayerAndDom] entry, cid:', cid);
	if (mediaItem && mediaItem["connect"] && undefined != mediaItem["monitorRepeatsCid"]) { // 如果是结束重复视频监控业务
			for (let i = 0; i < bussWebsocket.videoPlayers.length; i++) {
				if (cid == bussWebsocket.videoPlayers[i].rtpCID) {
					bussWebsocket.videoPlayers[i].stop();
					bussWebsocket.videoPlayers.splice(i, 1);
					console.log('[closeMspPlayerAndDom] websocket release MspPlayer cid:', cid);
				}
			}
			_mediaWssMap.delete(cid);
			// 若该 ws 上已无任何 player（首发监控此前已结束、ws 处于 waitclose 状态），
			// 立即释放 worker 与通道，不再等待服务器侧断链（旧逻辑 waitclose 期间 worker/wasm 堆持续收流耗内存）
			if (1 > bussWebsocket.videoPlayers.length) {
				console.log('[' + 'closeMspPlayerAndDom] no player left on websocket, release workers now, cid:', cid);
				releaseMediaSdkServerWs(bussWebsocket);
				// 清理仍指向该 ws 的残留 map 条目（如首发监控的条目），避免后续误复用已释放的 ws
				const staleKeys = [];
				for (const [key, item] of _mediaWssMap) {
					if (item && item["connect"] === bussWebsocket) {
						staleKeys.push(key);
					}
				}
				for (const key of staleKeys) {
					_mediaWssMap.get(key)["connect"] = null;
					_mediaWssMap.delete(key);
				}
			}
		} else if (mediaItem && mediaItem["connect"] && mediaItem["connect"].readyState == 1) { // 如果是结束首发视频监控业务
			if ( 1 < bussWebsocket.videoPlayers.length) { // 存在重复视频监控的场景
				bussWebsocket.curFlag = 'waitclose'; // 首次视频监控业务的websocket，状态修改为待释放 'waitclose'
				for (let i = 0; i < bussWebsocket.videoPlayers.length; i++) {
					if (cid == bussWebsocket.videoPlayers[i].rtpCID) {
						bussWebsocket.videoPlayers[i].stop();
						bussWebsocket.videoPlayers.splice(i, 1);
						console.log('[closeMspPlayerAndDom] websocket release MspPlayer cid:', cid);
					}
				}
				return;
			}
		if (mediaItem["connect"]) {
			cloudICP.util.log(tabPageId, {
				"logLevel": "info",
				"logMsg": 'release rtp.handle.worker decode.worker, cid=' + cid,
			});
			// 页面主动结束了这路监控：它的连续重连次数重新累计
			if (mediaItem["connect"].monitorRequest) {
				_monitorReconnectCounts.delete(mediaItem["connect"].monitorRequest.to);
				_monitorRebuildCounts.delete(mediaItem["connect"].monitorRequest.to);
			}
			// 页面结束业务专用的标记：SDK 内部清理连接时也会设置 closedByRelease，不能用它判断是否页面发起的结束
			mediaItem["connect"].releasedByPage = true;
			mediaItem["connect"].closedByRelease = true;
			mediaItem["connect"].onclose({code: 0, cid: cid});
		}
	}
}

ICPSDK_Dispatch_NoPlugin.prototype.setVideoWindowMode = function (param) {
    console.log("setVideoWindowMode window, cid=", param["param"]["cid"]);
    const player = _mediaWssMap.get(param["param"]["cid"])["player"];
    player.setVideoWindowMode(param["param"]["mode"]);
}

ICPSDK_Dispatch_NoPlugin.prototype.rotate = function (param) {
    console.log("rotate window, cid=", param["param"]["cid"]);
    // 通话结束后仍可能收到 rotate 请求，判空避免空引用异常
    const mediaItem = _mediaWssMap.get(param["param"]["cid"]);
    const player = mediaItem && mediaItem["player"];
    if (!player) {
        console.warn("rotate: media or player not found, cid=", param["param"]["cid"]);
        return;
    }
    player.setRotationAngle(parseInt(param["param"]["direction"], 10));
}

ICPSDK_Dispatch_NoPlugin.prototype.queryVideoInfo = function (param) {
    console.log("queryVideoInfo, cid=", param["param"]["cid"]);
    const cid = param["param"]["cid"];
    
    // 从 _mediaWssMap 中获取对应的 worker
    const mediaItem = _mediaWssMap.get(cid);
    if (!mediaItem) {
        console.error("queryVideoInfo: 未找到 cid 对应的媒体项, cid=", cid);
		let logContent = "queryVideoInfo: 未找到 cid 对应的媒体项, cid=" + cid;
		serverLogger("info", logContent);
        const funcId = `func_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        funcMap[funcId] = callback;
        let resultVal = {};
		resultVal.cid = cid;
        const message = {
            type: "SendVideoInfoResult",
            tabPageId: tabPageId,
            value: {
                funcId,
                resultVal: resultVal
            },
        };
    
        window.myWorker.port.postMessage([json2String(message)]);
        return;
    }
    
    const videoDecodeWorker = mediaItem.videoDecodeWorker;
    if (!videoDecodeWorker) {
        console.error("queryVideoInfo: 未找到 videoDecodeWorker, cid=", cid);
		let logContent = "queryVideoInfo: 未找到 videoDecodeWorker, cid=" + cid;
		serverLogger("info", logContent);
        return;
    }
    
    // 向 worker 发送查询视频信息的消息
    console.log("[主线程] 向 worker 发送查询视频信息请求, cid=", cid);
	let logContent = "[主线程] 向 worker 发送查询视频信息请求, cid=" + cid;
	serverLogger("info", logContent);
    videoDecodeWorker.postMessage({ 
        type: ACTION_MSG_TYPE.DATA_TYPE.QUERY_VIDEO_INFO, 
        cid: cid 
    });
}

ICPSDK_Dispatch_NoPlugin.prototype.setMediaMode = function (param) {
	if (!param.value) {
		console.error("setMediaMode, param is null.");
		return;
	}
	param = param.value;
    console.log("setMediaMode, cid=", param["cid"]);
	const cid = param["cid"];

    // 从 _mediaWssMap 中获取对应的 worker
    const mediaItem = _mediaWssMap.get(cid);
	let videoDecodeWorker = mediaItem?.videoDecodeWorker;
    if (!videoDecodeWorker) {
		if ('1' == param.type) {
			return;
		}
		let mspPlayer = mediaItem?.player;
		if (mspPlayer) {
			var retEvent = {
				"eventName": "onMediaNotify",
				"rsp": "0",
				"value": {
					"cid": cid
				}
			}
			cloudICP.pcmChunksCaller = [];
			if (param.switch == '0') {
				mspPlayer.setMediaMode(null, null);
			} else {			
				mspPlayer.setMediaMode(retEvent, funcMap[mediadataFuncId]);
			}
		} else {
			console.warn("setMediaMode: 请求上传语音业务的对端音频数据， 没有找到业务对应的mspPlayer, cid=", cid);
		}
    } else {
		// 向 worker 请求上传业务音视频数据，必须是视频相关业务（视频监控、视频点呼、视频会议等），如果业务中含所有音频，可以获取音频数据
		console.log("setMediaMode 请求上传业务音视频数据，必须是视频相关业务（视频监控、视频点呼、视频会议等）, cid=", cid);
		videoDecodeWorker.postMessage({ 
			type: ACTION_MSG_TYPE.DATA_TYPE.PROVIDE_MEDIA_DATA_REQUEST, 
			cid: cid,
			dataType: param.type,
			switch: param.switch
		});
	}
    
}

ICPSDK_Dispatch_NoPlugin.prototype.createDom = function (parentDomId) {
	let width = null;
	let height = null;
	const parentDom = document.getElementById(parentDomId);
	const parentStyle = window.getComputedStyle(parentDom);
	let parentWidth = parentStyle.width;
	let parentHeight = parentStyle.height;
	let parentPosition = parentStyle.position;
	parentWidth = parentWidth.slice(0, parentWidth.length - 2);
	parentHeight = parentHeight.slice(0, parentHeight.length - 2);
	if (parentHeight > 1080) {
		width = parentWidth / 4;
		height = parentHeight / 4;
	} else {
		width = parentWidth / 3;
		height = parentHeight / 3;
	}
	const containerId = `captureContainer_${parentDomId}`;
	let existing = document.getElementById(containerId);
	if (existing) return containerId;
	const dom = document.createElement("div");
	dom.id = containerId;
	dom.style.width = width + "px";
	dom.style.height = height + "px";
	dom.style.position = "absolute";
	dom.style.bottom = 0;
	dom.style.right = 0;
	dom.style.zIndex = 9999;
	// 本地摄像头窗口初始化为黑色窗口，采集到首帧前默认保持黑色
	dom.style.background = '#000';
	parentDom.appendChild(dom)
	return dom.id;
}

/**
 * waitForDom: 等待指定 id 的容器渲染出来（应用晚于媒体面建连才渲染容器的场景）。
 * @returns {Element|null} 容器 Element；超时仍拿不到返回 null
 */
ICPSDK_Dispatch_NoPlugin.prototype.waitForDom = async function (parentDomId, timeoutMs = 3000, intervalMs = 100) {
	let parentDom = document.getElementById(parentDomId);
	if (parentDom) {
		return parentDom;
	}
	const startTime = Date.now();
	while (!(parentDom = document.getElementById(parentDomId)) && (Date.now() - startTime) < timeoutMs) {
		await new Promise(resolve => setTimeout(resolve, intervalMs));
	}
	if (parentDom) {
		console.warn('[waitForDom] playerContainerID dom found after waiting: ' + parentDomId + ', cost: ' + (Date.now() - startTime) + 'ms');
	}
	return parentDom;
};

ICPSDK_Dispatch_NoPlugin.prototype.createRtp = function (sequenceNumber, timestamp, ssrc) {
	console.log("ssrc" + ssrc)
	let logContent = "ssrc" + ssrc;
	serverLogger("info", logContent);
	const version = 2; // RTP版本号
	const padding = 0; // 填充
	const extension = 0; // 扩展
	const cc = 0; // 负载类型
	const marker = 0; // 标记位
	const payloadType = 96; // 负载类型（知识携带的媒体数据类型）

	// RTP头部长度为12字节
	const rtpHeaderLength = 12;

	// 创建一个ArrayBuffer以存储RTP包
	const buffer = new ArrayBuffer(rtpHeaderLength);
	const rtpPacket = new Uint8Array(buffer);

	// 设置RTP头部字段
	rtpPacket[0] = (version << 6) | (padding << 5) | (extension << 4) | cc; // 第一个字节
	rtpPacket[1] = (marker << 7) | payloadType; // 第二个字节
	rtpPacket[2] = (sequenceNumber >> 8) & 0xFF; // 第三和第四个字节
	rtpPacket[3] = sequenceNumber & 0xFF;
	rtpPacket[4] = (timestamp >> 24) & 0xFF; // 第五到第八个字节
	rtpPacket[5] = (timestamp >> 16) & 0xFF;
	rtpPacket[6] = (timestamp >> 8) & 0xFF;
	rtpPacket[7] = timestamp & 0xFF;

	rtpPacket[8] = (ssrc >> 24) & 0xFF; // 第九到第十二个字节
	rtpPacket[9] = (ssrc >> 16) & 0xFF;
	rtpPacket[10] = (ssrc >> 8) & 0xFF;
	rtpPacket[11] = ssrc & 0xFF;

	return rtpPacket;
}

// 归一化上层 decodeType 配置：0→false(webcodecs)、1→true(wasm)、缺省→undefined（按浏览器能力自动决策）
function resolveDecodeType(decodeTypeCfg) {
	if (0 == decodeTypeCfg) return false;
	if (undefined == decodeTypeCfg) return undefined;
	return true;
}

// 检测浏览器 webcodecs 解码能力并决策解码方式（H264/H265 通用）：
// - decodeType=true（强制 wasm）→ 不探测
// - 其余（缺省或显式 webcodecs）→ 探测：支持则用 webcodecs，不支持回退 wasm
//   （未探测直接走 webcodecs 时，解码 worker 初始化失败会导致黑屏）
ICPSDK_Dispatch_NoPlugin.prototype.checkVideoDecodeSupport = async function (mspPlayConfig) {
	if (undefined == mspPlayConfig || null == mspPlayConfig
		|| undefined == mspPlayConfig.videoFormat || undefined == mspPlayConfig.playerConfig) {
		return;
	}
	const playConfig = mspPlayConfig.playerConfig.playConfig;
	if (undefined == playConfig || null == playConfig) {
		return;
	}
	const isH265 = ('h265' == mspPlayConfig.videoFormat);
	// 上层已强制指定 wasm 解码(decodeType=true)时无需探测
	if (true == playConfig.decodeType) {
		return;
	}
	// Firefox 的 isConfigSupported 对 H265 误报支持，实际解码必失败并陷入 error→重建死循环，故直接走 wasm 软解。
	// 必须在播放器创建前决策：页面侧 WebGL YUV 渲染器只在 wasm 模式下才会创建。
	if (isH265 && navigator.userAgent.toLowerCase().includes('firefox')) {
		playConfig.decodeType = true;
		cloudICP.h265WebcodecsSupported = false;
		return;
	}
	// 探测结果缓存：同一浏览器能力不变，避免多路视频重复探测
	const codecStr = isH265 ? WEBCODECS_CODEC_H265 : WEBCODECS_CODEC_H264;
	const cacheKey = isH265 ? 'h265WebcodecsSupported' : 'h264WebcodecsSupported';
	if (undefined == cloudICP[cacheKey]) {
		let supported = false;
		try {
			const probeSw = await VideoDecoder.isConfigSupported({ codec: codecStr });
			supported = probeSw && probeSw.supported;
		} catch (e) {
			supported = false;
		}
		if (!supported) {
			try {
				const probeHw = await VideoDecoder.isConfigSupported({ codec: codecStr, hardwareAcceleration: 'prefer-hardware' });
				supported = probeHw && probeHw.supported;
			} catch (e) {
				supported = false;
			}
		}
		cloudICP[cacheKey] = supported;
	}
	if (!cloudICP[cacheKey]) {
		// 当前浏览器 webcodecs 不支持该格式解码，强制 wasm 解码(页面侧 MspPlayer 会自动创建 WebGL YUV 渲染器)
		playConfig.decodeType = true;
	} else if (undefined == playConfig.decodeType) {
		// 缺省且 webcodecs 可用 → 显式落为 webcodecs，避免下游对 undefined 的二次解释
		playConfig.decodeType = false;
	}
}

ICPSDK_Dispatch_NoPlugin.prototype.playRingtone = function (param) {
	if (undefined == param || null == param) {
		cloudICP.util.log(
			{ "logLevel": "error", "playStone": "param is invalid" }
		);
		return;
	}
	if (undefined == param["cid"]) {
		cloudICP.util.log(
			{ "logLevel": "error", "playStone": "cid is invalid" }
		)
		return;
	}
	if (undefined == param["stoneType"]) {
		cloudICP.util.log(
			{ "logLevel": "error", "playStone": "stoneType is invalid" }
		)
		return;
	}
	// 同 cid 重复播放前，先清理旧条目
	this.closeRingtone(param.cid);
	// 创建音频上下文
	const AudioContext = window.AudioContext || window.webkitAudioContext;
	const audioContext = new AudioContext();

	// 创建音频元素
	const audioElement = document.createElement('audio');
	audioElement.id = 'audio' + param.cid;
	audioElement.src = buildStoneList()[param.stoneType];
	audioElement.loop = true;
	audioElement.dataset.cid = param.cid;
	if (cloudICP.ringVolume == undefined || isNaN(Number(cloudICP.ringVolume)) || cloudICP.ringVolume == '' || cloudICP.ringVolume == null) {
		cloudICP.ringVolume = 50;
	}
	audioElement.volume = cloudICP.ringVolume / 100;

	// 连接声源
	const source = audioContext.createMediaElementSource(audioElement);
	// 连接到扬声器
	source.connect(audioContext.destination);

	// 播放
	// isRinging = true
	if (audioContext.state == 'suspended') {
		audioContext.resume();
	}
	audioElement.play();
	const ringstoneObj = {
		cid: param.cid,
		audioElement: audioElement,
		audioContext: audioContext
	};
	ringingList.push(ringstoneObj)

	// 非振铃音和回铃音，循环播放两遍后挂断
	if (param.stoneType != "In" && param.stoneType != "ringback") {
		const loopCount = 2;
		let duration = null;
		audioElement.addEventListener("loadedmetadata", () => {
			duration = audioElement.duration;
			// console.log('音频时长:', duration * loopCount * 1000); // 输出时长（秒）
			let timeoutId = setTimeout(() => {
				cloudICP.dispatch.noplugin.closeRingtone(param.cid.toString());
				clearTimeout(timeoutId);
			}, duration * loopCount * 1000);
		});
	}
}

// 删除提示音
ICPSDK_Dispatch_NoPlugin.prototype.closeRingtone = function (cid) {
	if (undefined == cid || null == cid) {
		cloudICP.util.log(
			{ "logLevel": "error", "closeRingtone": "cid is invalid" }
		);
		return;
	}
	// 停止并清理该 cid 的所有条目（先同步收集再逐个关闭，避免异步清理导致的死循环）
	const targets = ringingList.filter(e => e.cid == cid);
	targets.forEach(item => {
		// 暂停播放，销毁音频上下文
		item.audioElement.pause();
		item.audioContext.close().then(() => {
			item.audioElement.remove();
			const index = ringingList.indexOf(item);
			if (index > -1) {
				ringingList.splice(index, 1);
			}
		}).catch(err => {
			item.audioElement.remove();
			const index = ringingList.indexOf(item);
			if (index > -1) {
				ringingList.splice(index, 1);
			}
			cloudICP.util.log(
				{ "logLevel": "error", "closeRingtone": "Failed to stop ringing" }
			);
		})
	})
}

/**
 * 设置振铃音量
 * @param {String} cid 
 * @param {String} volume 
 * @returns 
 */
ICPSDK_Dispatch_NoPlugin.prototype.setStoneVolume = function (volume) {
	if (undefined == volume || null == volume) {
		cloudICP.util.log(
			{ "logLevel": "error", "setStoneVolume": "volume is invalid" }
		);
		return;
	}
	if (Number(volume) <= 100 && Number(volume) >= 0) {
		ringingList.forEach(item => {
			item.audioElement.volume = Number(volume) / 100;
		})
	}
	else {
		cloudICP.util.log(
			{ "logLevel": "error", "closeRingtone": "The volume setting is not within the correct range." }
		);
	}
}

ICPSDK_Dispatch_NoPlugin.prototype.getFmt = function (fmt) {
	const rMaps = {
		"0": { width: 176, height: 144 },
		"1": { width: 352, height: 288 },
		"2": { width: 640, height: 480 },
		"3": { width: 1280, height: 720 },
		"4": { width: 1920, height: 1080 },
		"5": { width: 2560, height: 1440 },
		"6": { width: 4096, height: 2160 },
		"7": { width: 640, height: 480 },
	};
	return rMaps[fmt];
}

ICPSDK_Dispatch_NoPlugin.prototype.callCloudICP = function (path, args = [], callback) {
	const funcId = `func_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
	funcMap[funcId] = callback;
 
	const message = {
		type: "getCloudICP",
		tabPageId: tabPageId,
		value: {
			funcId,
			path,
			args,
		},
	};
 
	window.myWorker.port.postMessage([json2String(message)]);
}
 
ICPSDK_Dispatch_NoPlugin.prototype.setCloudICP = function (path, newValue, callback) {
	const funcId = `func_${Date.now()}_${Math.floor(Math.random() * 1000)}`; // 生成唯一的 funcId
	funcMap[funcId] = callback; // 存储回调函数
 
	const message = {
		type: "setCloudICP", // 设置消息类型
		tabPageId: tabPageId,
		value: {
			funcId,
			path,
			newValue, // 需要设置的新值
		},
	};
 
	window.myWorker.port.postMessage([json2String(message)]); // 发送消息
}

ICPSDK_Dispatch_NoPlugin.prototype.switchWindow = function () {
  const handleWindowInfos = function (windowInfos) {
    if (!Array.isArray(windowInfos)) return;

    windowInfos = windowInfos.filter((v) => v && v.playerContainerID);
    if (!windowInfos.length) return;

    // 交换样式用“类 + 样式表 !important”实现：canvas 缩为右下角 1/3 小窗，本地预览铺满容器。
    // 不改内联样式，播放器 handleResize 写入的非 important 尺寸压不过它；还原只需移除类，切换期间写入的旋转、尺寸全部保留
    const STYLE_ID = "icp-sdk-switch-window-style";
    const CLASS_MAIN = "icp-sdk-switch-main";
    const CLASS_CAPTURE = "icp-sdk-switch-capture";
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent =
        "." + CLASS_MAIN + "{position:absolute!important;left:auto!important;top:auto!important;right:0!important;" +
        "bottom:0!important;width:33.33%!important;height:33.33%!important;z-index:9999!important;" +
        "object-fit:contain!important;background:#000!important}" +
        "." + CLASS_CAPTURE + "{position:absolute!important;left:0!important;top:0!important;width:100%!important;" +
        "height:100%!important;z-index:1!important;overflow:hidden!important;background:#000!important}";
      (document.head || document.documentElement).appendChild(style);
    }

    windowInfos.forEach((info) => {
      const parent = document.getElementById(info.playerContainerID);
      if (!parent) return;

      // 只交换两个元素的布局样式，不移动 canvas/video（搬移 DOM 会导致 querySelector 误抓废弃画布、定位体系错乱）。
      // 主画面 canvas 是播放容器的直接子元素，用 :scope > 精确定位，避免误抓小窗内部元素。
      const mainEl = parent.querySelector(":scope > canvas");
      const captureDiv = parent.querySelector(':scope > [id^="captureContainer_"]');
      if (!mainEl || !captureDiv) return;

      // 切换状态记在预览元素自身：通话结束后容器会被清空重建，挂在 parent 上的旧状态会把新 DOM 误判为“已切换”
      if (captureDiv.classList.contains(CLASS_CAPTURE)) {
        mainEl.classList.remove(CLASS_MAIN);
        captureDiv.classList.remove(CLASS_CAPTURE);
      } else {
        mainEl.classList.add(CLASS_MAIN);
        captureDiv.classList.add(CLASS_CAPTURE);
      }
    });
  };

  const containers = document.querySelectorAll(".video-box");
  const windowInfos = Array.from(containers).map((p) => ({
    playerContainerID: p.id,
  }));
  console.log("windowInfos:", windowInfos);
  let logContent = "windowInfos:" + windowInfos;
  serverLogger("info", logContent);
  handleWindowInfos(windowInfos);
};

/**
 * 全量探测浏览器 webcodecs 硬解能力并通知上层（OnWebcodecsSupport / OnWebcodecsNotSupport 事件）。
 * 只探测+发事件不改配置；建流时单路决策见 checkVideoDecodeSupport。
 *
 * @returns {Promise<void | string[]>}
 *   - 都支持 → 返回 undefined
 *   - 有不支持 → 返回不支持的 codec 列表，如 ["h265"]
 */
ICPSDK_Dispatch_NoPlugin.prototype.probeWebcodecsSupport = async function () {
  // 1. 检查环境是否支持 WebCodecs
  if (!('VideoDecoder' in window)) {
    return ['VideoDecoder API not supported'];
  }
  if (!('EncodedVideoChunk' in window)) {
    return ['EncodedVideoChunk API not supported'];
  }

  // 2. codec 配置
  const codecMap = {
    h264: WEBCODECS_CODEC_H264,
    h265: WEBCODECS_CODEC_H265
  };

  const unsupportedCodecs = [];

  // 3. 遍历检测每个 codec
  for (const [name, codecStr] of Object.entries(codecMap)) {
    try {
      const support = await VideoDecoder.isConfigSupported({ codec: codecStr });
      if (!support || !support.supported) {
        unsupportedCodecs.push(name);
      }
    } catch (e) {
        unsupportedCodecs.push(name);
    }
  }

  // 4. 返回通知事件
  var funcId;
  var event = {};
  if (unsupportedCodecs.length > 0) {
    event["eventName"]  = "OnWebcodecsNotSupport";
    event["desc"] = "Using webcodecs technology for encoding and decoding is unavailable!";
    funcId = webcodecsNotSupportFuncId;
  } else {
    event["eventName"] = "OnWebcodecsSupport";
    event["desc"] = "Using webcodecs technology for encoding and decoding is available.";
    funcId = webcodecsSupportFuncId;
  }

  if (cloudICP.config.mode.includes("explore_more") && typeof funcMap[funcId] === 'function') {
    funcMap[funcId](event);
  }

  if (unsupportedCodecs.length > 0) {
    console.warn(`Unsupported codecs: ${unsupportedCodecs.join(', ')}`);
  }
}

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

