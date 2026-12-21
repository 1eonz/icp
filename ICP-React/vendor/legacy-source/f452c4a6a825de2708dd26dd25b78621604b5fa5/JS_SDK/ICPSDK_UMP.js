/* eslint-disable no-undef */

/**
 * CloudICP 22.0
 * version: ICP eAPP610_TD V100R022C00SPC620
 */
var sdkVersion = "026.100.090";
var cloudICP;

(function (root, factory) {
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
}(this, function () {
	/**
	 * 
	 * @param {*} config {
	 *  serverAddress: "", //eg: 
	 *  serverWSPort: "8015", //
	 *  serverHttpPort : "9898",
	 *  debugMode: "false",
	 *  localMediaServiceAudioPort : ""，
	 *  localMediaServiceVideoPort : "",
	 *  localMediaServiceWSPort : "",
	 *  localMediaDataServiceWSPort : "",
	 *  localDeamonServiceWSPort : "",
	 *  sdkStatusNotify:
	 * }
	 */
	function ICPSDK(config) {

		this.util = new ICPSDK_Util();
		if (!config["serverAddress"] || !this.util.checkIp(config["serverAddress"])) {
			this.util.log({ "logLevel": "error", "logMsg": "serverAddress is invalid" });
			throw new Error("serverAddress is invalid");
			return;
		}

		if (-1 !== config["mode"].indexOf("explore")) {
			config["cameraInfo"] = 0x7F;//默认支持"QCIF", "CIF", "D1", "720P", "1080P", "2K", "4K"
		}

		if (!config["serverDomain"]) {
			config["serverDomain"] = "sdkserver.cloudicp.huawei.com";
		}

		// ===== E2EE 加密参数校验（统一入口） =====
		this.validator = new ICPSDK_Validator();
		var encryptParamResult = this.validator.validateInitEncryptParams(config);
		if (encryptParamResult.errors) {
			for (var ei = 0; ei < encryptParamResult.errors.length; ei++) {
				console.warn("[ICPSDK] " + encryptParamResult.errors[ei]);
			}
		}
		if (!encryptParamResult.valid) {
			console.error("[ICPSDK] E2EE init encrypt params validation failed");
			throw new Error("E2EE init encrypt params validation failed");
			return;
		}
		// ===== E2EE 加密参数校验结束 =====

		// 创建 KMC 客户端实例
		if (config["encryptType"] === "E2EE") {
			try {
				this.kmcClient = new ICPSDK_KmcClient();
				console.info("[ICPSDK] KmcClient created, pending unifiedLogin success to trigger kmc_init");
			} catch (err) {
				console.error("[ICPSDK] Create KmcClient failed: " + err.message);
				config["encryptType"] = "";
			}
		}

		if (undefined == config["videoConfLocalWindow"]) {
			config["videoConfLocalWindow"] = true;
		} else {
			config["videoConfLocalWindow"] = config["videoConfLocalWindow"];
		}

		if (undefined == config["videoResizeMode"]) {
			config["videoResizeMode"] = 0;
		} else {
			config["videoResizeMode"] = config["videoResizeMode"];
		}

		if (undefined == config["demo_wssflow_enable"]) {
			config["demo_wssflow_enable"] = false;
		} else {
			config["demo_wssflow_enable"] = config["demo_wssflow_enable"];
		}

		if (undefined == config["websocketLinkCheckEnable"]) {
			config["websocketLinkCheckEnable"] = false;
		}

		if (!config["serverWSPort"] || !this.util.checkPort(config["serverWSPort"])) {
			config["serverWSPort"] = "8015";
		}

		if (!config["serverHttpPort"] || !this.util.checkPort(config["serverHttpPort"])) {
			config["serverHttpPort"] = "8015";
		}

		if (!config["debugMode"] || (config["debugMode"] != "true" && config["debugMode"] != "false") || config["debugMode"] == "false") {
			config["debugMode"] = false;
		} else {
			config["debugMode"] = true;
		}

		if (!config["localMediaServiceAudioPort"] || !this.util.checkPort(config["localMediaServiceAudioPort"])) {
			config["localMediaServiceAudioPort"] = "8002";
		}

		if (!config["localMediaServiceVideoPort"] || !this.util.checkPort(config["localMediaServiceVideoPort"])) {
			config["localMediaServiceVideoPort"] = "8002";
		}

		if (!config["localMediaServiceWSPort"] || !this.util.checkPort(config["localMediaServiceWSPort"])) {
			config["localMediaServiceWSPort"] = "17802";
		}

		if (!config["localDeamonServiceWSPort"] || !this.util.checkPort(config["localDeamonServiceWSPort"])) {
			config["localDeamonServiceWSPort"] = "17801";
		}

		if (!config["mrsServerIP"] || !this.util.checkIp(config["mrsServerIP"])) {
			config["mrsServerIP"] = "";
		}

		if (!config["mode"]) {
			config["mode"] = "window";
		}

		if (!config["ringFlag"]) {
			config["ringFlag"] = "0";
		}

		if (!config["HDVideoMode"]) {
			config["HDVideoMode"] = false;
		}

		// 录音录像路径 默认为： MSP安装目录下的\data\rec目录中
		if (undefined == config["localRecordPath"]) {
			config["localRecordPath"] = "";
		} else {
			config["localRecordPath"] = config["localRecordPath"];
		}

		// 本地录音录像文件所在的硬盘的最小空间大小 单位 GB；
		if (undefined == config["localRecordMinDiskCap"]) {
			config["localRecordMinDiskCap"] = 5;
		} else {
			config["localRecordMinDiskCap"] = config["localRecordMinDiskCap"];
		}

		config["mspVersion"] = sdkVersion;
		config["sdkServerHttpTimeout"] = "60000";

		this.config = config;
		this.loginFlag = false;
		this.dispatch = {};
		this.grpList = [];
		this.grpCidList = {};
		this.grpVolumeList = {};
		this.dispatch.auth = new ICPSDK_Dispatch_Auth();
		this.dispatch.event = new ICPSDK_Dispatch_Event();
		this.dispatch.gis = new ICPSDK_Dispatch_GIS();
		this.dispatch.sms = new ICPSDK_Dispatch_Sms();
		this.dispatch.voice = new ICPSDK_Dispatch_Voice();
		this.dispatch.video = new ICPSDK_Dispatch_Video();
		this.dispatch.group = new ICPSDK_Dispatch_Group();
		this.dispatch.webSocket = new ICPSDK_Dispatch_WebSocket();
		this.dispatch.device = new ICPSDK_Dispatch_Device();
		// 麦克风权限全局状态：granted/denied/prompt/unknown，由页面侧 initMicPermission 经 setCloudICP 同步
		this.dispatch.device.micPermission = 'unknown';
		this.dispatch.query = new ICPSDK_Dispatch_Query();
		this.dispatch.conf = new ICPSDK_Dispatch_Conf();
		this.dispatch.ai = new ICPSDK_Dispatch_Ai();
		this.userInfo = {
			"session": "",
			"isdn": "",
			"sdkVersion": sdkVersion
		};
		this.dispatchSdkStatus = "-1";
		this.subscribeEventMap = new Map(); // std::map<tabPageId, std::set<eventName>>
		cloudICP = this;

		// 建立一个定时器，监控是否离线
		setInterval(function () {
			if (!navigator.onLine) {
				logoutCleanUp();
				var event = {};
				event["eventName"] = "OnDisConnection";
				event["moduleType"] = "3";
				cloudICP.dispatch.event.EVENT_LIST["ModuleNotify"]["OnDisConnection"](event);
			}
		}, 10 * 1000);

		return this;
	};

	/**
	 * @param data {
	 *  "status" : "" 0//sdk初始化成功; 1: sdk连接mediaserver的守护进程失败；2: sdk连接mediaserver的业务进程失败；3: sdk获取本地ip失败
	 *  "desc" : ""
	 * }
	 */
	ICPSDK.prototype.reportDispatchSdkStatus = function (data) {
		cloudICP.util.sendLogOut("sdkStatusNotify: sdkstatus is " + JSON.stringify(data));
		this.dispatchSdkStatus = data["status"];
		data["funcId"] = sdkStatusFuncId;
		sendMsg2Page(mainPageId, MessageType.RESPONSE, data);
	}

	ICPSDK.prototype.getSdkServerUrl = function () {
		return "https://" + this.config["serverDomain"] + ":" + this.config["serverHttpPort"] + "/sdkserver";
	}

	ICPSDK.prototype.getSdkServerWssUrl = function () {
		return "wss://" + this.config["serverDomain"] + ":" + this.config["serverWSPort"] + "/sdkserver?agentVersion=2.0&wsClientID=" + cloudICP.userInfo["loginUserName"];
	}

	ICPSDK.prototype.getMediaServerUrl = function () {
		if ((undefined == cloudICP.config["ssl_enable"]) || (cloudICP.config.ssl_enable == true)) {
			return "wss://localhost.cloudicp.huawei.com:" + this.config["localMediaServiceWSPort"];
		} else {
			return "ws://localhost.cloudicp.huawei.com:" + this.config["localMediaServiceWSPort"];
		}
	}

	ICPSDK.prototype.getMediaDataServerUrl = function () {
		if ((undefined == cloudICP.config["ssl_enable"]) || (cloudICP.config.ssl_enable == true)) {
			return "wss://localhost.cloudicp.huawei.com:" + this.config["localMediaDataServiceWSPort"];
		} else {
			return "ws://localhost.cloudicp.huawei.com:" + this.config["localMediaDataServiceWSPort"];
		}
	}

	ICPSDK.prototype.getLocalDeamonUrl = function () {
		if ((undefined == cloudICP.config["ssl_enable"]) || (cloudICP.config.ssl_enable == true)) {
			return "wss://localhost.cloudicp.huawei.com:" + this.config["localDeamonServiceWSPort"];
		} else {
			if (-1 !== cloudICP.config["mode"].indexOf("explore"))
				return "ws://localhost.cloudicp.huawei.com:" + this.config["localDeamonServiceWSPort"];
		}
	}

	return ICPSDK;
}));

/**
 * msp返回事件通知，UMP多窗口版本注释196610事件的创建内嵌窗口
 */
ICPSDK_Dispatch_Event.prototype.delMSPNotify = function (event) {
	var reqId = event.reqId;
	if (reqId == null || reqId == undefined) { reqId = "0"; }

	switch (event["rsp"]) {
		case 0x10100: // mpv 云台基础操作事件
			event.callback = function(data) {console.log(data);}
			cloudICP.dispatch.video.ptzctrlCamera(event);
			break;
		case 0x10101: // mpv 视频分发事件			
			var newEvent = {
				"eventName": "OnMspVideoMpvWindowRequest",
				"act": event["act"],
				"rsp": 0,
				"value": {
					"src": event["src"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnMspVideoMpvWindowRequest"].event = newEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnMspVideoMpvWindowRequest"]);
			break;
		case 0x10102: // mpv 3D云台操控事件
			var newEvent = {
				"eventName": "OnMspVideoMpvWindowRequest",
				"rsp": 0,
				"act": event["act"],
				"value": {
					"to": event["to"],
					"win_w": event["win_w"],
					"win_h": event["win_h"],
					"center_x": event["center_x"],
					"center_y": event["center_y"],
					"zoom_w": event["zoom_w"],
					"zoom_h": event["zoom_h"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnMspVideoMpvWindowRequest"].event = newEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnMspVideoMpvWindowRequest"]);
			break;
		case 0x10103: // mpv 云台预置点操作事件
			var newEvent = {
				"eventName": "OnMspVideoMpvWindowRequest",
				"rsp": 0,
				"act": event["act"],
				"value": {
					"to": event["to"],
					"act": event["act"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnMspVideoMpvWindowRequest"].event = newEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnMspVideoMpvWindowRequest"]);
			break;
		case 0x10104: // mpv 视频上墙、下墙事件
			var newEvent = {
				"eventName": "OnMspVideoMpvWindowRequest",
				"rsp": 0,
				"act": event["act"],
				"value": {
					"src": event["src"],
					"type": event["type"],
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnMspVideoMpvWindowRequest"].event = newEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnMspVideoMpvWindowRequest"]);
			break;
		case 0x10105: // mpv 视频旋转事件
			var newEvent = {
				"eventName": "OnMspVideoMpvWindowRequest",
				"rsp": 0,
				"act": event["act"],
				"value": {
					"cid": event["cid"],
					"direction": event["direction"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnMspVideoMpvWindowRequest"].event = newEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnMspVideoMpvWindowRequest"]);
			break;
		case 0x10106: // mpv 视频截图事件
			var newEvent = {
				"eventName": "OnMspVideoMpvWindowRequest",
				"rsp": 0,
				"act": event["act"],
				"value": {
					"src": event["src"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnMspVideoMpvWindowRequest"].event = newEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnMspVideoMpvWindowRequest"]);
			event.callback = function(data) {console.log(data);}
			event.cid = parseInt(event["cid"]);
			event.type = MpvCallType.SCREENSHOT;
			event.input = "";
			event.tabPageId = 0;
			cloudICP.dispatch.device.callMpvInterface(event);			
			break;
		case 0x10107: // mpv 静音
			event.callback = function(data) {console.log(data);}
			if (event["mute"]) {
				cloudICP.dispatch.device.muteSpeaker(event)
			} else {
				cloudICP.dispatch.device.unmuteSpeaker(event)
			}
			break;
		case 196612:
			var retEvent = {
				"eventName": "OnGetResolutionResult",
				"rsp": event["result"],
				"value": {
					"mainScreen": event["mainScreen"],
					"totalScreen": event["totalScreen"],
					"screenNum": event["screenNum"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnGetResolutionResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnGetResolutionResult"]);
			break;
		case 196610:
			//窗口创建成功
			var videoEvent = cloudICP.util.callStatusMgr.videoMediaInfoBuf[event["resID"].toString()];
			if (undefined == videoEvent) {
				if (undefined != event["userWindowId"]) { //创建用户窗口成功
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[event["userWindowId"].toString()] = {};
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[event["userWindowId"].toString()]["value"] = {};
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[event["userWindowId"].toString()]["value"][
						"windowHandle"
					] = event["windowHandle"];
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[event["userWindowId"].toString()]["value"][
						"windowId"
					] = event["userWindowId"];
					var retEvent = {
						"eventName": "OnCreateWindowResult",
						"rsp": event["result"].toString(),
						"value": {
							"userWindowId": event["userWindowId"],
							"windowHandle": event["windowHandle"],
							"width": event["width"],
							"height": event["height"],
							"posX": event["posX"],
							"posY": event["posY"],
							"showToolbar": event["showToolbar"],
							"buttonIDs": event["buttonIDs"],
							"hide": event["hide"],
							"enableDrag": event["enableDrag"]
						}
					}
					this.EVENT_LIST["MSPNotify"]["OnCreateWindowResult"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnCreateWindowResult"]);
				}
				return;
			}

			var value = videoEvent["value"];
			//通知上层OnCallConnect事件
			var callStatusMgr = cloudICP.util.callStatusMgr;
			var call = callStatusMgr.allCalls[value["cid"]];

			// 处理二次视频监控时call为NULL，导致返回给二开的calltype被设置为video的问题，应设置为monitor
			var isRepeatMonitor = false;
			if (parseInt(value["cid"]) >= 2000001001 && parseInt(value["cid"]) <= 2000002000) {
				if (typeof value["cild"] == 'number') {
					value["cid"] = value["cid"].toString();
				}
				isRepeatMonitor = true;
			}
			var newEvent = {
				"eventName": "",
				"rsp": value["rsp"],
				"value": {
					"callee": value["callee"],
					"caller": value["caller"],
					"cid": value["cid"],
					"fmt": value["fmt"],
					"width": event["width"],
					"height": event["height"]
				}
			}
			var strWssUrl = "";
			var strFmtType = value["fmtType"];
			if ((value["winMode"] == "wssflow") && (undefined != event["wssflowSslEnable"])) {
				if (event["wssflowSslEnable"] == true) {
					strWssUrl = "wss://localhost.cloudicp.huawei.com:" + event["wssflowPort"].toString();
					newEvent["value"]["wssUrl"] = strWssUrl;
				} else {
					strWssUrl = "ws://localhost.cloudicp.huawei.com:" + event["wssflowPort"].toString();
					newEvent["value"]["wssUrl"] = strWssUrl;
				}
			}
			var bNeedNotify = true;
			if ((call && call.callType == callStatusMgr.MONITOR) || isRepeatMonitor) {
				newEvent["value"]["calltype"] = "monitor";
				if (undefined != value["userWindowId"]) {
					newEvent["value"]["userWindowId"] = value["userWindowId"];
				}
			} else if (call && call.callType == callStatusMgr.VIDEOCONF) {
				newEvent["value"]["confId"] = call["confId"];
				newEvent["value"]["isVideo"] = "true";
				newEvent["eventName"] = "OnConfConnect";
				this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"]);

				var ajaxCfg = {
					"type": "POST",
					"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
					"data": {
						"opt": "sub",
						"reqId": reqId,
						"confId": call["confId"]
					},
					"callback": function (data) {
						if (data["rsp"] != "0") {
							var retEvent = {
								"eventName": "OnSubscribeConfFailure",
								"rsp": data["rsp"],
							}
							this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"].event = retEvent;
							sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"]);

						} else {
							cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] = true;
						}
					}
				}
				cloudICP.util.ajax(ajaxCfg);
				bNeedNotify = false;
			} else if (call && call.callType == callStatusMgr.VIDEODISPATCH) {
				newEvent["value"]["calltype"] = "dispatch";
				newEvent["value"]["src"] = value["uri"];
				newEvent["value"]["direction"] = "in";
				newEvent["value"]["ptz"] = value["ptz"];
				newEvent["value"]["mute"] = value["mute"];
				newEvent["eventName"] = "OnCallConnect";
				this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
				bNeedNotify = false;
			} else {
				newEvent["value"]["calltype"] = "video";
				newEvent["value"]["encryptType"] = (call && call.encryptType) ? call.encryptType : "";
			}
			if (true == bNeedNotify) {
				newEvent["value"]["src"] = "";
				newEvent["value"]["direction"] = value["direction"];
				newEvent["value"]["ptz"] = value["ptz"];
				newEvent["value"]["mute"] = value["mute"];
				newEvent["eventName"] = "OnCallConnect";
				this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);

			}
			//完成通知

			var user = cloudICP.userInfo["isdn"];
			var peerUser = value["callee"];
			if (user == peerUser) {
				peerUser = value["caller"];
			}

			var recvOnly = false;
			if (videoEvent["value"]["camera"] != "-1" &&
				videoEvent["value"]["camera"] != "0") {
				recvOnly = true;
			}

			var iPort = -1;
			var iWidth = 176;
			var iHeight = 144;
			if ((event["mode"] == "wssflow") && (event["wssflowPort"] != undefined)) {
				iPort = parseInt(event["wssflowPort"]);
				iWidth = parseInt(event["width"]);
				iHeight = parseInt(event["height"]);
				// ----/////////////////////////////////// 调用——start
				// if (!!cloudICP.config["demo_wssflow_enable"]) {
				//     if (!window.yuvIndex) {
				//         window.yuvIndex = 1;
				//     } else {
				//         window.yuvIndex++;
				//         window.yuvIndex %= 17;
				//         window.yuvIndex = window.yuvIndex == 0 ? 1 : window.yuvIndex;
				//     }
				//     const notifyMSP = function () {
				//         console.info("调用改变分辨率接口");
				//     };
				//     const box = document.getElementById(`yuv-player-00${window.yuvIndex}`);
				//     console.info('box---------', box)
				//     var baseWidth = 16;
				//     var baseHeight = 9;
				//     var baseWidthHeight = parseInt(iWidth * 9 / 16);
				//     var baseHeightWidth = parseInt(iHeight * 16 / 9);
				//     if (baseWidthHeight <= iHeight) {
				//         baseWidth = iWidth;
				//         baseHeight = baseWidthHeight;
				//     } else if (baseHeightWidth <= iWidth) {
				//         baseWidth = baseHeightWidth;
				//         baseHeight = iHeight;
				//     }
				//     box.style.width = baseWidth + 'px';
				//     box.style.height = baseHeight + 'px';
				//     new CREATE_PLAYER_DEMO({
				//         wsUrl: strWssUrl,
				//         port: iPort,
				//         box,
				//         sharpType: {
				//             width: iWidth,
				//             height: iHeight
				//         },
				//         cid: value["cid"],
				//         changeCB: notifyMSP,
				//     });
				// }
				// ----///////////////////////////////////——end
			}

			if (value && value["cid"] != undefined) {
				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[value["cid"]];

				if (call && call.callType == callStatusMgr.VIDEOCONF) {
					recvOnly = false;
				}

				if (call && (call.callType == callStatusMgr.MONITOR || call.callType == callStatusMgr
					.VIDEODISPATCH)) {
					recvOnly = true;
				}
			}

			cloudICP.util.callStatusMgr.videoMediaInfoBuf[event["resID"].toString()]["hwnd"] = event[
				"windowHandle"];
			var bHide = false;
			if (undefined != event["hide"]) {
				bHide = event["hide"];
			}
			let localArr = value["local_video"].split(",");
			let serverArr = value["server_video"].split(",");
			var videoConfLocalWindow = true;
			if (undefined != value["videoConfLocalWindow"]) {
				videoConfLocalWindow = value["videoConfLocalWindow"];
			}
			if (value["rtx_ssrc"] != undefined) {
				if (undefined != event["repeatsMonitor"]) {
					param =
						"{\"description\":\"msp_create_video_channel\", \"cmd\": 65557,  \"param\":{\"resID\":{0}, \"winHandle\":{9}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"fmt\":\"{7}\", \"recvOnly\":{8}, \"rtsSSrc\": {10}, \"user\":\"{11}\", \"peerUser\":\"{12}\", \"mode\":\"{13}\", \"port\":{14}, \"fmtType\":\"{15}\", \"width\": {16}, \"height\": {17}, \"videoConfLocalWindow\": {18}, \"videoResizeMode\": {19}, \"HDVideoMode\": {20}  }}}"
							.format(
								parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0], serverArr[
							1], parseInt(value["video"]), parseInt(value["video_ssrc"]), value["fmt"], recvOnly,
								parseInt(event["windowHandle"]), value["rtx_ssrc"], user, peerUser, event["mode"],
								iPort, strFmtType, iWidth, iHeight, videoConfLocalWindow, event["videoResizeMode"], cloudICP.config["HDVideoMode"]
							);
				} else if (undefined != event["userWindowId"]) {
					param =
						"{\"description\":\"msp_create_video_channel\", \"cmd\": 65539,  \"param\":{\"resID\":{0}, \"winHandle\":{9}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"fmt\":\"{7}\", \"recvOnly\":{8}, \"rtsSSrc\": {10}, \"user\":\"{11}\", \"peerUser\":\"{12}\", \"mode\":\"{13}\", \"port\":{14}, \"fmtType\":\"{15}\", \"width\": {16}, \"height\": {17}, \"videoConfLocalWindow\": {18}, \"userWindowId\":{19}, \"videoResizeMode\": {20}, \"HDVideoMode\": {21}  }}}"
							.format(
								parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0], serverArr[
							1], parseInt(value["video"]), parseInt(value["video_ssrc"]), value["fmt"], recvOnly,
								parseInt(event["windowHandle"]), value["rtx_ssrc"], user, peerUser, event["mode"],
								iPort, strFmtType, iWidth, iHeight, videoConfLocalWindow, event["userWindowId"], event["videoResizeMode"], cloudICP.config["HDVideoMode"]
							);
				} else {
					param =
						"{\"description\":\"msp_create_video_channel\", \"cmd\": 65539,  \"param\":{\"resID\":{0}, \"winHandle\":{9}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"fmt\":\"{7}\", \"recvOnly\":{8}, \"rtsSSrc\": {10}, \"user\":\"{11}\", \"peerUser\":\"{12}\", \"mode\":\"{13}\", \"port\":{14}, \"fmtType\":\"{15}\", \"width\": {16}, \"height\": {17}, \"videoConfLocalWindow\": {18}, \"videoResizeMode\": {19}, \"HDVideoMode\": {20}  }}}"
							.format(
								parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0], serverArr[
							1], parseInt(value["video"]), parseInt(value["video_ssrc"]), value["fmt"], recvOnly,
								parseInt(event["windowHandle"]), value["rtx_ssrc"], user, peerUser, event["mode"],
								iPort, strFmtType, iWidth, iHeight, videoConfLocalWindow, event["videoResizeMode"], cloudICP.config["HDVideoMode"]
							);
				}
			} else {
				if (undefined != event["repeatsMonitor"]) {
					param =
						"{\"description\":\"msp_create_video_channel\", \"cmd\": 65557,  \"param\":{\"resID\":{0}, \"winHandle\":{9}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"fmt\":\"{7}\", \"recvOnly\":{8}, \"user\":\"{10}\", \"peerUser\":\"{11}\", \"mode\":\"{12}\", \"port\":{13}, \"fmtType\":\"{14}\", \"width\": {15}, \"height\": {16}, \"videoConfLocalWindow\": {17}, \"videoResizeMode\": {18}, \"HDVideoMode\": {19}  }}}"
							.format(
								parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0], serverArr[
							1], parseInt(value["video"]), parseInt(value["video_ssrc"]), value["fmt"], recvOnly,
								parseInt(event["windowHandle"]), user, peerUser, event["mode"], iPort, strFmtType,
								iWidth, iHeight, videoConfLocalWindow, event["videoResizeMode"], cloudICP.config["HDVideoMode"]
							);
				} else if (undefined != event["userWindowId"]) {
					param =
						"{\"description\":\"msp_create_video_channel\", \"cmd\": 65539,  \"param\":{\"resID\":{0}, \"winHandle\":{9}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"fmt\":\"{7}\", \"recvOnly\":{8}, \"user\":\"{10}\", \"peerUser\":\"{11}\", \"mode\":\"{12}\", \"port\":{13}, \"fmtType\":\"{14}\", \"width\": {15}, \"height\": {16}, \"videoConfLocalWindow\": {17}, \"userWindowId\":{18}, \"videoResizeMode\": {19}, \"HDVideoMode\": {20}  }}}"
							.format(
								parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0], serverArr[
							1], parseInt(value["video"]), parseInt(value["video_ssrc"]), value["fmt"], recvOnly,
								parseInt(event["windowHandle"]), user, peerUser, event["mode"], iPort, strFmtType,
								iWidth, iHeight, videoConfLocalWindow, event["userWindowId"], event["videoResizeMode"], cloudICP.config["HDVideoMode"]
							);
				} else {
					param =
						"{\"description\":\"msp_create_video_channel\", \"cmd\": 65539,  \"param\":{\"resID\":{0}, \"winHandle\":{9}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"fmt\":\"{7}\", \"recvOnly\":{8}, \"user\":\"{10}\", \"peerUser\":\"{11}\", \"mode\":\"{12}\", \"port\":{13}, \"fmtType\":\"{14}\", \"width\": {15}, \"height\": {16}, \"videoConfLocalWindow\": {17}, \"videoResizeMode\": {18}, \"HDVideoMode\": {19}  }}}"
							.format(
								parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0], serverArr[
							1], parseInt(value["video"]), parseInt(value["video_ssrc"]), value["fmt"], recvOnly,
								parseInt(event["windowHandle"]), user, peerUser, event["mode"], iPort, strFmtType,
								iWidth, iHeight, videoConfLocalWindow, event["videoResizeMode"], cloudICP.config["HDVideoMode"]
							);
				}
			}

			// 注入 KMC 会话参数到视频媒体通道创建参数（仅 E2EE 加密视频点呼，不触碰监视/会议）
			// C++ msp_service_media.cpp 从 param["mediaInfo"] 读取，且只有 encType==2(FROMKMC) 才读取 kmcSessionId
			// [修复] 增加 call.encryptType === "E2EE" 门控：仅当本呼叫确认为 E2EE（3003/入呼事件已 saveCallEncryptInfo 落库）才注入；
			// 回落明文场景（被叫不支持加密，3003 无加密参数）allCalls 中无 E2EE 标记，即使 _currentKmcSessionId 残留也不注入，
			// 避免回落后媒体流仍按加密建流。
			if (call && call.callType == callStatusMgr.VIDEO && call.encryptType === "E2EE" && cloudICP.kmcClient && cloudICP.kmcClient.kmcInited) {
				var kmcSid = cloudICP["_currentKmcSessionId"];
				if (kmcSid !== null && kmcSid !== undefined) {
					try {
						var paramObj = JSON.parse(param);
						if (!paramObj.param.mediaInfo) paramObj.param.mediaInfo = {};
						paramObj.param.mediaInfo.isEncrypt = true;
						paramObj.param.mediaInfo.encType = 2; // ENCRYPTION_GETKEY_FROMKMC
						paramObj.param.mediaInfo.kmcSessionId = kmcSid;
						param = JSON.stringify(paramObj);
					} catch(e) {
						// JSON解析失败保持原param，不影响主流程
					}
				}
			}

			cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[event["resID"].toString()]["isCreateWindowComplete"] = true;
			break;
		case 196618:
			if (undefined != event["userWindowId"]) {
				var meidaSDKparam =
					"{\"description\":\"msp_stop_use_userWindow\", \"cmd\": 196618, \"param\":{\"userWindowId\":{0}}}"
						.format(
							parseInt(event["userWindowId"])
						);
				cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
				if ("-1" == event["userWindowId"].toString()) { //清除全部媒体面时触发
					Object.keys(cloudICP.util.callStatusMgr.windowInfos).forEach(function (key) {
						if (cloudICP.util.callStatusMgr.windowInfos[key]["userWindowId"] != undefined) {
							delete cloudICP.util.callStatusMgr.windowInfos[key];
							if (cloudICP.util.callStatusMgr.videoMonitorWindowInfo[key]) {
								delete cloudICP.util.callStatusMgr.videoMonitorWindowInfo[key];
							}
						}
					});
				}
			}
			break;
		case 131077:
			var retEvent = {
				"eventName": "OnGetSoundDeviceResult",
				"rsp": "0",
				"value": {
					"speaker": event["output"],
					"mic": event["input"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnGetSoundDeviceResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnGetSoundDeviceResult"]);
			break;
		case 131082:
			var retEvent = {
				"eventName": "OnSetRingVolumeResult",
				"rsp": "0",
				"value": {
					"volume": event["newVolume"],
				}
			}

			this.EVENT_LIST["MSPNotify"]["OnSetRingVolumeResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnSetRingVolumeResult"]);
			break;
		case 65556:
			var retEvent = {
				"eventName": "OnVideoStreamSPSEvent",
				"value": {
					"width": event["width"].toString(),
					"height": event["height"].toString(),
					"video": event["video"].toString()
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnVideoStreamSPSEvent"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnVideoStreamSPSEvent"]);
			break;
		case 65555:
			var retEvent = {
				"eventName": "PSTNBroadcastOnceSendOverNotify",
				"value": {
					"cid": event["cid"].toString()
				}
			}
			this.EVENT_LIST["VoiceNotify"]["PSTNBroadcastOnceSendOverNotify"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["PSTNBroadcastOnceSendOverNotify"]);
			break;
		case 65554:
			var retEvent = {
				"eventName": "stop_LocalRecord",
				"rsp": event["result"],
				"value": {
					"cid": event["cid"].toString()
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnStopLocalRecordEvent"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnStopLocalRecordEvent"]);

			break;
		case 65553:
			var retEvent = {
				"eventName": "start_LocalRecord",
				"rsp": event["result"],
				"value": {
					"cid": event["cid"].toString()
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnStartLocalRecordEvent"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnStartLocalRecordEvent"]);

			break;
		case 65544:
			var retEvent = {
				"eventName": "OnGetVolumeResult",
				"rsp": event["result"] == 0 ? "0" : "-1",
				"value": {
					"VolumeDesc": event["AudioVolume"],
					"cid": event["resID"].toString()
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnGetVolumeResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnGetVolumeResult"]);

			break;
		case 65545:
			var retEvent = {
				"eventName": "OnSetVolumeResult",
				"rsp": event["result"] == 0 ? "0" : "-1",
				"value": {
					"cid": event["resID"].toString(),
					"Volume": event["newVolume"].toString(),
				}
			}
			if (event["result"] == 0) {
				cloudICP.grpVolumeList[event["peerID"]] = event["newVolume"].toString();
			}
			this.EVENT_LIST["MSPNotify"]["OnSetVolumeResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnSetVolumeResult"]);
			break;
		case 65543:
			if (event["quiet"] && event["quiet"] == true) {
				var retEvent = {
					"eventName": "OnMuteSpeakerResult",
					"rsp": event["result"] == 0 ? "0" : "-1",
					"value": {
						"cid": event["resID"].toString()
					}
				}
				this.EVENT_LIST["MSPNotify"]["OnMuteSpeakerResult"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnMuteSpeakerResult"]);
			} else {
				var retEvent = {
					"eventName": "OnUnmuteSpeakerResult",
					"rsp": event["result"] == 0 ? "0" : "-1",
					"value": {
						"cid": event["resID"].toString()
					}
				}
				this.EVENT_LIST["MSPNotify"]["OnUnmuteSpeakerResult"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnUnmuteSpeakerResult"]);
			}

			break;
		case 65546:
			var retEvent = {
				"eventName": "OnAssignSoundDeviceResult",
				"rsp": event["result"] == 0 ? "0" : "-1",
				"value": {
					"outputDev": event["mediaInfo"]["outputDev"],
					"inputDev": event["mediaInfo"]["inputDev"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnAssignSoundDeviceResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnAssignSoundDeviceResult"]);
			break;
		case 65547:
			var retEvent = {
				"eventName": "OnQuerySoundDeviceResult",
				"rsp": event["result"] == 0 ? "0" : "-1",
				"value": {
					"devices": event["assignList"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnQuerySoundDeviceResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnQuerySoundDeviceResult"]);
			break;
		case 65542:
			if (event["mute"] != undefined && event["mute"] == false) {
				var retEvent = {
					"eventName": "OnUnmuteMicResult",
					"rsp": event["result"] == 0 ? "0" : "-1",
					"value": {
						"cid": event["resID"].toString()
					}
				}
				this.EVENT_LIST["MSPNotify"]["OnUnmuteMicResult"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnUnmuteMicResult"]);
			} else {
				var retEvent = {
					"eventName": "OnMuteMicResult",
					"rsp": event["result"] == 0 ? "0" : "-1",
					"value": {
						"cid": event["resID"].toString()
					}
				}
				this.EVENT_LIST["MSPNotify"]["OnMuteMicResult"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnMuteMicResult"]);
			}

			break;

		case 65548:
			cloudICP.dispatch.device.isDTMFDone = true;
			var retEvent = {
				"eventName": "OnSendToDTMFResult",
				"rsp": event["result"] == 0 ? "0" : "-1",
				"value": {
					"cid": event["resID"].toString(),
					"function": event["functionCode"].toString()
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnSendToDTMFResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnSendToDTMFResult"]);

			break;
		case 16384: //0x4000
			if (event["resID"] == undefined) return;

			//不检查组呼
			//其它
			var callStatusMgr = cloudICP.util.callStatusMgr;
			var call = callStatusMgr.allCalls[event["resID"]];
			if (call) {
				if (call.callType == callStatusMgr.VOICE ||
					call.callType == callStatusMgr.VIDEO ||
					call.callType == callStatusMgr.HALFVOICE ||
					call.callType == callStatusMgr.DISCREET ||
					call.callType == callStatusMgr.MONITOR ||
					call.callType == callStatusMgr.AMBIENCE) {

					var retEvent = {
						"eventName": "OnCallException",
						"rsp": "20000",
						"value": {
							"callee": call["callee"],
							"caller": call["caller"],
							"cid": event["resID"].toString(),
							"calltype": callStatusMgr.callTypeStr[call.callType]
						}
					}
					this.EVENT_LIST["VoiceNotify"]["OnCallException"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallException"]);

				}


				if (call.callType == callStatusMgr.VOICECONF ||
					call.callType == callStatusMgr.VIDEOCONF) {

					var retEvent = {
						"eventName": "OnConfException",
						"rsp": "20000",
						"value": {
							"cid": event["resID"].toString(),
							"confId": call["confId"]
						}
					}
					this.EVENT_LIST["PhoneConfNotify"]["OnConfException"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfException"]);

				}
			}
			break;
		case 20480: //收到点击窗口关闭按键事件
			var mediaParam = cloudICP.util.callStatusMgr.mediaModeMap.get(parseInt(event["cid"]))
			if (undefined != mediaParam) {
				var meidaSDKparam =
					"{\"description\":\"setMediaMode\", \"cmd\": 65561, \"param\":{\"cid\":{0}, \"type\":{1}, \"switch\":0}}".format(
						parseInt(event["cid"]), parseInt(mediaParam["type"])
					);
				cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
			}

			var resID;
			Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
				if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"][
					"repeatsMonitor"
				] &&
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[key].hwnd == event["windowHandle"]) {
					resID = key;
				}
			});
			if (undefined != resID) { //如果释放的是重复视频监控的业务 不支持用户窗口
				if (cloudICP.util.callStatusMgr.videoMediaInfoBuf[resID]["value"]["repeatsMonitor"] == true) {
					// 删除视频媒体通道
					var cid = cloudICP.util.callStatusMgr.videoMediaInfoBuf[resID]["value"]["cid"];
					var createReleaseTag = false;
					var createId;
					// 20480是JSSDK登陆时MSP返回的事件，因为是MSP主动推送的，reqId为undefined，此处设置为0
					if (reqId == undefined || typeof reqId == 'undefined') {
						reqId = 0;
					}
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
							.format(
								parseInt(resID), reqId
							);
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					//通知上层OnCallRelease消息
					var newEvent = {
						"eventName": "",
						"rsp": "3009",
						"value": {}
					}
					newEvent["value"]["caller"] = cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["caller"];
					newEvent["value"]["callee"] = cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["callee"];
					newEvent["value"]["cid"] = cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["cid"];
					newEvent["value"]["fmt"] = cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["fmt"];
					newEvent["value"]["calltype"] = "monitor";
					newEvent["value"]["releasetype"] = "other";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "out";
					newEvent["eventName"] = "OnCallRelease";
					cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
					sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
					cloudICP.util.callStatusMgr.delMediaModeInfo(newEvent["value"]["cid"]);
					if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["createId"]) {
						createId = cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["createId"];
					}
					createReleaseTag = cloudICP.util.getCopyMonitorReleaseTag(newEvent["value"]["caller"],
						newEvent["value"]["callee"]);
					var videoMediaWorkingInfo = cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid];
					if (undefined != videoMediaWorkingInfo) { // 该视频窗口有业务正在使用
						delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid];
					}

					if (createReleaseTag && undefined != createId) {
						cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "createId : " + createId + " createReleaseTag: " + createReleaseTag });
						var requestParam = {
							"cid": String(createId),
							"callback": function (data) { ; }
						};

						cloudICP.dispatch.video.release(requestParam);
					}
				}
				return;
			}
			Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
				if (cloudICP.util.callStatusMgr.videoMediaInfoBuf[key].hwnd == event["windowHandle"]) {
					resID = key;
				}
			});
			if (resID == undefined) {
				if (undefined != event["userWindowId"] && undefined != event["isNeedDestroyWindow"] && true ==
					event["isNeedDestroyWindow"]) {
					// 20480是JSSDK登陆时MSP返回的事件，因为是MSP主动推送的，reqId为undefined，此处设置为0
					if (reqId == undefined || typeof 'undefined') {
						reqId = 0;
					}
					var meidaSDKparam =
						"{\"description\":\"msp_delete_close_userWindow\", \"cmd\": 196613, \"param\":{\"userWindowId\":{0}}, \"reqId\": \"{1}\"}"
							.format(
								parseInt(event["userWindowId"]), reqId
							);
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);

					if ("-1" == event["userWindowId"].toString()) { //去除用户窗被业务使用，但未创建媒体面的标记
						Object.keys(cloudICP.util.callStatusMgr.windowInfos).forEach(function (key) {
							if (cloudICP.util.callStatusMgr.windowInfos[key]["userWindowId"] != undefined) {
								delete cloudICP.util.callStatusMgr.windowInfos[key];
								if (cloudICP.util.callStatusMgr.videoMonitorWindowInfo[key]) {
									delete cloudICP.util.callStatusMgr.videoMonitorWindowInfo[key];
								}
							}
						});
					}
				}
				return;
			}
			var callStatusMgr = cloudICP.util.callStatusMgr;
			var call = callStatusMgr.allCalls[resID];
			if (call) {
				var param = {
					cid: resID,
					tabPageId: reqId,
					callback: function (data) {
						setTimeout(function () {
							cloudICP.util.sendLogOut({ "logLevelNum": 1, "logMsg": "close [" + resID + "] window rsp: " + JSON.stringify(data) });
						}, 0);
					}
				}
				if (call.callType == callStatusMgr.VIDEO || call.callType == callStatusMgr.MONITOR || call
					.callType == callStatusMgr.VIDEODISPATCH) {
					cloudICP.dispatch.video.release(param);
					return;
				}
				if (call.callType == callStatusMgr.VIDEOCONF) {
					var confInfo = cloudICP.util.callStatusMgr.confMgr[cloudICP.util.callStatusMgr
						.currentGoingConf];
					if (confInfo != undefined) {
						if (cloudICP.userInfo["isdn"] == confInfo["value"]["confStatus"]["chair"]) {
							param.confId = cloudICP.util.callStatusMgr.currentGoingConf;
							cloudICP.dispatch.conf.endConf(param);
							return;
						}
					}
					cloudICP.dispatch.conf.exitVideoConf(param);
				}
			}
			break;
		case 20481:
			delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[event["userWindowId"].toString()];
			var retEvent = {
				"eventName": "OnDestroyWindowResult",
				"rsp": event["result"].toString(),
				"value": {
					"windowHandle": event["windowHandle"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnDestroyWindowResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnDestroyWindowResult"]);
			break;
		case 20483:
			var retEvent = {
				"eventName": "OnMspFilterLimit",
				"rsp": event["result"].toString(),
				"value": {
					"mem": event["mem"],
					"mem_threshold_kb": event["mem_threshold_kb"],
				    "cpu": event["cpu"],
					"cpu_threshold": event["cpu_threshold"],
					"openfilter": event["openfilter"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnMspFilterLimit"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnMspFilterLimit"]);
			break;
		case 196614:
			var retEvent = {
				"eventName": "OnWindowOnTopResult",
				"rsp": event["result"],
				"value": {
					"cid": event["cid"],
					"isOnTop": event["isOnTop"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnWindowOnTopResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnWindowOnTopResult"]);
			break;
		case 131084:
			var retEvent = {
				"eventName": "OnUpgradeMspVersionResult",
				"rsp": event["result"],
				"value": event["deamonResultParams"]
			}
			this.EVENT_LIST["MSPNotify"]["OnUpgradeMspVersionResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnUpgradeMspVersionResult"]);
			break;
		case 196615:
			var retEvent = {
				"eventName": "OnWindowDragEnableResult",
				"rsp": event["result"],
				"value": {
					"cid": event["cid"],
					"isDrag": event["isDrag"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnWindowDragEnableResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnWindowDragEnableResult"]);
			break;
		case 196616:
			var retEvent = {
				"eventName": "OnHideVideoWindowResult",
				"rsp": event["result"],
				"value": {
					"cid": event["cid"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnHideVideoWindowResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnHideVideoWindowResult"]);
			break;
		case 196617:
			var retEvent = {
				"eventName": "OnWindowShowBorderResult",
				"rsp": event["result"],
				"value": {
					"resID": event["resID"],
					"border": event["border"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnWindowShowBorderResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnWindowShowBorderResult"]);
			break;
		case 258049:
			var retEvent = {
				"eventName": "OnWindowOperateNotify",
				"rsp": event["result"],
				"value": {
					"cid": event["param"]["cid"],
					"eventID": event["param"]["eventID"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnWindowOperateNotify"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnWindowOperateNotify"]);
			break;
		case 258050:
			var retEvent = {
				"eventName": "OnDownloadProgressEvent",
				"rsp": event["result"],
				"value": event["param"]
			}
			this.EVENT_LIST["MSPNotify"]["OnDownloadProgressEvent"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnDownloadProgressEvent"]);
			break;
		case 258051:
			var retEvent = {
				"eventName": "OnDownloadProgressEvent",
				"rsp": event["result"],
				"value": event["param"]
			}
			this.EVENT_LIST["MSPNotify"]["OnDownloadProgressEvent"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnDownloadProgressEvent"]);
			var retEvent = {
				"eventName": "OnInstallMspEvent",
				"status": "begin"
			}
			cloudICP.config["installMspStatus"] = "begin";
			this.EVENT_LIST["MSPNotify"]["OnInstallMspEvent"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnInstallMspEvent"]);
			break;
		case 65559:
			var infostr;
			if (event["result"] == 0)
				infostr = "Success";
			else if (event["result"] == 6)
				infostr = "Can not find windowName";
			else if (event["result"] == 3)
				infostr = "Can't find cid";
			else if (event["result"] == 1)
				infostr = "Failed,local camera not detected";
			else if (event["result"] == 4)
				infostr = "Failed,windowName is not visible";
			var retEvent = {
				"eventName": "OnStartWindowShare",
				"rsp": event["result"].toString(),
				"value": {
					"cid": event["cid"].toString(),
					"info": infostr
				}
			}
			this.EVENT_LIST["MSPNotify"]["OnStartWindowShare"](retEvent);
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnStartWindowShare"]);
			break;
		case 65561:
			if (event["result"] == 0) {
				if (event["switch"] == 1) {
					cloudICP.util.callStatusMgr.addMediaModeInfo(event);
				} else {
					cloudICP.util.callStatusMgr.delMediaModeInfo(event['cid']);
				}
			}
			var retEvent = {
				"eventName": "OnSetMediaModeResult",
				"rsp": event["result"] == 0 ? "0" : "-1"
			}
			this.EVENT_LIST["MSPNotify"]["OnSetMediaModeResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnSetMediaModeResult"]);
			break;
		case 65562:
			var retEvent = {
				"eventName": "OnVideoRotate",
				"rsp": event["result"] == 0 ? "0" : "-1"
			}
			this.EVENT_LIST["MSPNotify"]["OnVideoRotate"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnVideoRotate"]);
			break;
        case 65563:
            var retEvent;
            if (event["result"] == 0)
            {
                retEvent = {
                    "eventName": "OnQueryVideoInfoResult",
                    "rsp": event["result"] == 0 ? "0" : "-1",
                    "value": {
                        "cid": event["cid"].toString(),
                        "bitRate": event["VideoBitrate"].toString(),
                        "lossRate": event["VideoLossRate"].toString(),
                        "frameRate": event["FrameRate"].toString(),
                        "fmt": event["fmt"].toString(),
                    }
                }
            }
            else
            {
                retEvent = {
                    "eventName": "OnQueryVideoInfoResult",
                    "cid": event["cid"].toString(),
                    "rsp": event["result"] == 0 ? "0" : "-1",
                }
            }
            this.EVENT_LIST["MSPNotify"]["OnQueryVideoInfoResult"].event = retEvent;
            sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnQueryVideoInfoResult"]);
            break;
		case 655611:
			var retEvent = {
				"eventName": "onMediaNotify",
				"rsp": event["result"] == 0 ? "0" : "-1",
				"value": {
					"cid": event["cid"],
					"format": event["format"],
					"isdn": event["isdn"],
					"data": event["data"]
				}
			}
			this.EVENT_LIST["MSPNotify"]["onMediaNotify"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["onMediaNotify"]);
			break;
        case 65539:
            var ackflag = cloudICP.util.callStatusMgr.videoMediaInfoBuf[event["resID"].toString()]["ackflag"];
			if (ackflag != "true" ) {
                break;
            }
            var requestParam = {
                "opt": "sendack",
                "cid": event["resID"]
            };
            var url = cloudICP.getSdkServerUrl() + "/v1/video/" + cloudICP.userInfo["isdn"] + "/sendack/" + event["resID"];
            requestParam["reqId"] = reqId;

            var param = {
                cid: resID,
                tabPageId: reqId,
                callback: function (data) {
                    setTimeout(function () {
                        cloudICP.util.sendLogOut({ "logLevelNum": 1, "logMsg": "sendack [" + resID + "] window rsp: " + JSON.stringify(data) });
                    }, 0);
                }
            }
            var ajaxCfg = {
                "type": "POST",
                "url": url,
                "data": requestParam,
                "callback": function (data) {
                    if (data["rsp"] == "1") {
                        data["rsp"] = "0";
                    }
                    param["callback"](data);
                }
            }
            cloudICP.util.ajax(ajaxCfg);
            break;
		default:
			break;
	}
};

/**
 * @param {
 * eventType:
 * eventName:
 * callback:
 * }
 */
ICPSDK_Dispatch_Event.prototype.register = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;

	if (param["value"] != undefined) {
		param = param.value;
	}

	var eventType = param["eventType"];
	var eventName = param["eventName"];
	var eventFuncId = param.funcId;

	if (!eventType) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "register: register failed. Because eventType is invalid."
		});
		return;
	}
	if (!eventName) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "register: register failed. Because eventName is invalid."
		});
		return;
	}

	var eventTypeObject = this.EVENT_LIST[eventType];
	if (undefined == eventTypeObject) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "register: register failed. Because eventType is invalid."
		});
		return;
	}
	var eventObject = eventTypeObject[eventName];
	if (undefined == eventObject) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "register: register failed. Because eventName is invalid"
		});
		return;
	}

	this.EVENT_LIST[eventType][eventName] = {
		funcId: eventFuncId,
		event: null,
	}

}

ICPSDK_Dispatch_Event.prototype.printEvent = function (data) {
	try {
		var newJson = JSON.parse(JSON.stringify(data));
		newJson.logType = "ICPSDK event";
		cloudICP.util.sendLogOut({ "logLevelNum": 1, "logMsg": JSON.stringify(newJson) });
	} catch (e) {
		//alert(e); // error in the above string (in this case, yes)!
		cloudICP.util.sendLogOut({ "logLevelNum": 1, "logMsg": "ICPSDK event: " + JSON.stringify(newJson) });
	}
}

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

ICPSDK_Util.prototype.ajax = function (cfg) {
	function alter(data) {
		var arr = []
		for (var k in data) {
			var str = k + '=' + data[k]
			arr.push(str)
		}
		return arr.join('&')
	}

	function ajaxSendData(option) {
		var xhr = null;
		var qs = "{}"
		cloudICP.util.log(0, {
			"logMsg": "ajax 1"
		});
		if (undefined != option.data && null != option.data) {
			qs = JSON.stringify(option.data); //alter(option.data)
		}
		var session = cloudICP.userInfo["session"];

		var methodName = null;
		var moduleName = null;
		var user = "";
		if (cfg.data) {
			// 打印接口发送日志
			var tmpStr;
			user = cfg.data["loginUser"];
			try {
				throw new Error();
			} catch (n) {
				tmpStr = n.stack.split("\n");
			}
			for (var index = 0; index < tmpStr.length; index++) {
				if (tmpStr[index].indexOf("ICPSDK_Dispatch") != -1) {
					methodName = tmpStr[index].split(/\W/)[6];
					moduleName = tmpStr[index].split(/\W/)[5];
					if (moduleName != "ICPSDK_Dispatch_Event") {
						cloudICP.util.sendLogOut({
							"logLevelNum": 1, "logMsg": "ICPSDK request: " + "[interface: " + methodName + ", param: " +
								qs + " ]"
						});
					}
					break;
				}
			}
		}
		cloudICP.util.log(0, {
			"logMsg": "ajax 2" + option.url
		});

		var strMethod = option.method.toUpperCase();

		// ==== V1204.02 优化：超时、错误识别、失败无条件落 MSP_S 日志、幂等请求失败自动重发 ====
		var retryTimes = (undefined != option.retry) ? parseInt(option.retry) : 0;
		if (isNaN(retryTimes) || retryTimes < 0) {
			retryTimes = 0;
		}
		var retryInterval = (undefined != option.retryInterval) ? parseInt(option.retryInterval) : 300;
		if (isNaN(retryInterval) || retryInterval <= 0) {
			retryInterval = 300;
		}
		var reqTimeout = (undefined != option.timeout) ? parseInt(option.timeout) : 10000;
		if (isNaN(reqTimeout) || reqTimeout <= 0) {
			reqTimeout = 10000;
		}
		var sendAttempt = 0;
		var completeHandler = null;

		// 失败识别与上报：无论是否 debugMode，都通过 sendLogOut 落 MSP_S 客户端日志
		function reportFail(reason) {
			var status = 0;
			var statusText = "";
			var readyState = 0;
			try {
				if (xhr) {
					status = xhr.status;
					statusText = xhr.statusText;
					readyState = xhr.readyState;
				}
			} catch (e) {}
			var failMsg = "ICPSDK request failed: [interface: " + (methodName || "unknown") +
				", status: " + status + ", statusText: " + statusText +
				", readyState: " + readyState + ", reason: " + reason +
				", attempt: " + (sendAttempt + 1) + "/" + (retryTimes + 1) +
				", url: " + option.url + ", param: " + qs + " ]";
			cloudICP.util.sendLogOut({
				"logLevelNum": 3,
				"logMsg": failMsg
			});
			cloudICP.util.log(0, {
				"logLevel": "error",
				"logMsg": failMsg
			});
		}

		function finishFail(reason) {
			reportFail(reason);
			if (sendAttempt < retryTimes) {
				sendAttempt++;
				var delay = retryInterval * Math.pow(2, sendAttempt - 1);
				cloudICP.util.sendLogOut({
					"logLevelNum": 3,
					"logMsg": "ICPSDK request retry: [interface: " + (methodName || "unknown") +
						", nextAttempt: " + (sendAttempt + 1) + "/" + (retryTimes + 1) +
						", delay: " + delay + "ms, url: " + option.url + ", param: " + qs + " ]"
				});
				setTimeout(function () {
					doSend();
				}, delay);
			} else {
				cfg.callback({
					"rsp": "-1",
					"desc": "unkown exception when send request. reason: " + reason
				});
			}
		}

		// 真正发送：每次重发都重建 xhr，并在 send() 之前注册所有回调
		function doSend() {
			xhr = new XMLHttpRequest();
			xhr.timeout = reqTimeout;
			if (completeHandler) {
				xhr.onreadystatechange = completeHandler;
			}
			xhr.onerror = function () {
				finishFail("network_error");
			};
			xhr.ontimeout = function () {
				finishFail("timeout");
			};
			xhr.onabort = function () {
				finishFail("abort");
			};
			if (strMethod === 'GET' || strMethod === 'POST' || strMethod === 'PUT' || strMethod === 'DELETE') {
				xhr.open(option.method, option.url);
				if (user) {
					xhr.setRequestHeader("WS-CLIENT-ID", user);
				} else {
					xhr.setRequestHeader("WS-CLIENT-ID", cloudICP.userInfo["loginUserName"]);
				}
			}
			if (strMethod === 'GET') {
				if (session) {
					xhr.setRequestHeader("session", session);
				}
				xhr.send();
			} else if (strMethod === 'POST' || strMethod === 'PUT' || strMethod === 'DELETE') {
				if (session) {
					xhr.setRequestHeader("session", session);
				}
				xhr.setRequestHeader("Content-Type", "application/json");
				xhr.send(qs);
			} else {
				return;
			}
			cloudICP.util.log(0, {
				"logMsg": "ajax 3 attempt " + (sendAttempt + 1)
			});
		}

		completeHandler = function () {
			if (xhr.readyState === 4) {
				var data = xhr.responseText
				if (xhr.status === 200) {
					var jsonObject = null;
					try {
						jsonObject = JSON.parse(data);
					} catch (e) {
						// 200 但响应体非法/为空：视为失败，走失败处理并可按需重发
						finishFail("parse_error: " + String(data).substring(0, 200));
						return;
					}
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

					if (moduleName != null && moduleName != "ICPSDK_Dispatch_Event") {
						cloudICP.util.sendLogOut({
							"logLevelNum": 1, "logMsg": "ICPSDK request: " + "[interface: " + methodName +
								", response: " + JSON.stringify(jsonObject) + " ]"
						});
					}
					cfg.callback(jsonObject);
				} else {
					// 非 200：识别失败原因（status=0 网络错误 / 4xx / 5xx），统一走失败处理并按需重发
					var body = "";
					try {
						body = String(data).substring(0, 200);
					} catch (e) {}
					finishFail("http_" + xhr.status + (body ? ", body: " + body : ""));
				}
			}
		}
		doSend();
	}
	cfg.method = cfg.type;
	ajaxSendData(cfg);
}

ICPSDK_Util.prototype.closeWssflowWindow = function (param) {

	if (undefined == param) {
		return;
	}

	var param = param["value"];

	if (undefined == param["param1"] || undefined == param["param2"]) {
		return;
	}

	param["param1"]["callback"] = param["callback"];
	param["param2"]["callback"] = param["callback"];

	var param1 = param["param1"];
	var param2 = param["param2"];

	if (param2["confId"] == "cloudICP.util.callStatusMgr.currentGoingConf") {
		param2["confId"] = cloudICP.util.callStatusMgr.currentGoingConf;
	}

	if (param2["cid"] == "cloudICP.util.callStatusMgr.currentGoingConfCid") {
		param2["cid"] = cloudICP.util.callStatusMgr.currentGoingConfCid;
	}

	var _cloudICP$dispatch, _cloudICP$dispatch$vi, _cloudICP$dispatch$vi2;
	var _cloudICP$dispatch$conf;

	// 挂断的是会议呼叫时，结束会议或退出会议
	if (param1["cid"] != undefined && param1["cid"] == param2["cid"]) {
		if (undefined != cloudICP.util.callStatusMgr.windowInfos[2147483647]) {
			(_cloudICP$dispatch = cloudICP.dispatch) === null || _cloudICP$dispatch === void 0 ? void 0 : (_cloudICP$dispatch$conf = cloudICP.dispatch.conf) === null || _cloudICP$dispatch$conf === void 0 ? void 0 : _cloudICP$dispatch$conf.endConf(param2);
		} else {
			(_cloudICP$dispatch = cloudICP.dispatch) === null || _cloudICP$dispatch === void 0 ? void 0 : (_cloudICP$dispatch$conf = cloudICP.dispatch.conf) === null || _cloudICP$dispatch$conf === void 0 ? void 0 : _cloudICP$dispatch$conf.exitVideoConf(param2);
		};
	} else {
		(_cloudICP$dispatch = cloudICP.dispatch) === null || _cloudICP$dispatch === void 0 ? void 0 : (_cloudICP$dispatch$vi = _cloudICP$dispatch.video) === null || _cloudICP$dispatch$vi === void 0 ? void 0 : (_cloudICP$dispatch$vi2 = _cloudICP$dispatch$vi.release) === null || _cloudICP$dispatch$vi2 === void 0 ? void 0 : _cloudICP$dispatch$vi2.call(_cloudICP$dispatch$vi, param1);
	}
}

ICPSDK_Dispatch_WebSocket.prototype.getModifyMdcip = function (data) {
	cloudICP.util.LogInputParam(data);
	if (0 == data["mdc_result"]) {
		cloudICP.config["mdcip"] = data["mdcip"];
		var event = {
			"status": "0",
			"desc": "modify mdcip success !",
			"mdcip": data["mdcip"]
		}
		sendMsg2Page(0, MessageType.EVENT, event);
	} else {
		var event = {
			"status": "3",
			"desc": "modify mdcip failure !"
		}
		sendMsg2Page(0, MessageType.EVENT, event);
	}
}

