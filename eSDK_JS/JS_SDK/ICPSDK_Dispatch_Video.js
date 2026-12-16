function ICPSDK_Dispatch_Video() {
	this.MAX_DISPATCH_LIST = 100;

	// 目前默认最大支持130个单位的视频能力。
	this.MAX_VIDEO_ABILITY = 130;

	// 当前视频能力。
	this.currentVideoAbility = 0;

	this.MAX_VIDEO_DIAL_NUM = 1;
};

/**
 * monitorVideo
 * @param {Object} param {
 *  to: ,
 *  monitorParam: {
 *      fmt: ,
 *      mute: ,
 *      confirm: ,
 *      camera: ,
 *      videooffer: ,
 *  }
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Video.prototype.monitorVideo = async function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	cloudICP.util.log(tabPageId, {
		"logLevel": "INFO",
		"logMsg": "monitorVideo entry"
	});
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "monitorVideo: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "monitorVideo: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "monitorVideo: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "monitorVideo: The to is invalid";
		param["callback"](result);
		return;
	}

	if (!param["monitorParam"]) {
		result["desc"] = "monitorVideo: The monitorParam is invalid";
		param["callback"](result);
		return;
	}

	if (!param["monitorParam"]["fmt"]) {
		param["monitorParam"]["fmt"] = "4K";
	}

	var fmts = ["4K", "2K", "1080P", "720P", "D1", "CIF", "QCIF", "GCIF"];
	if (!param["monitorParam"]["fmt"] || !cloudICP.util.includes(fmts, param["monitorParam"]["fmt"])) {
		result["desc"] = "monitorVideo: The fmt is invalid";
		param["callback"](result);
		return;
	}

	var mutes = ["0", "1"];
	if (!param["monitorParam"]["mute"] || !cloudICP.util.includes(mutes, param["monitorParam"]["mute"])) {
		result["desc"] = "monitorVideo: The mute is invalid";
		param["callback"](result);
		return;
	}

	var confirms = ["0", "1"];
	if (!param["monitorParam"]["confirm"] || !cloudICP.util.includes(confirms, param["monitorParam"]["confirm"])) {
		result["desc"] = "monitorVideo: The confirm is invalid";
		param["callback"](result);
		return;
	}

	var cameras = ["0", "1", "2"];
	if (!param["monitorParam"]["camera"] || !cloudICP.util.includes(cameras, param["monitorParam"]["camera"])) {
		result["desc"] = "monitorVideo: The camera is invalid";
		param["callback"](result);
		return;
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		if (!param["playerContainerID"]) {
			result["desc"] = "monitorVideo: The playerContainerID is invalid";
			param["callback"](result);
			return;
		}
	}
	
    if (-1 !== cloudICP.config["mode"].indexOf("explore_one")){
		var isPlayerContaineridRepeat = false;
		_mediaWssMap.forEach((value, key) => {
			if(undefined != value && value.playerContainerID == param.playerContainerID) {
				isPlayerContaineridRepeat = true;
			}
		});
		if (isPlayerContaineridRepeat) {
			result["desc"] = "monitorVideo: The playerContainerID is invalid";
			param["callback"](result);
			return;
		}
    }

	var strWindowinfo = {};
	if (undefined != param["monitorParam"]) {
		strWindowinfo["fmt"] = param["monitorParam"]["fmt"];
		strWindowinfo["mute"] = param["monitorParam"]["mute"];
		strWindowinfo["confirm"] = param["monitorParam"]["confirm"];
		strWindowinfo["camera"] = param["monitorParam"]["camera"];
		strWindowinfo["videooffer"] = param["monitorParam"]["mode"];
		strWindowinfo["mode"] = param["monitorParam"]["mode"];
		strWindowinfo["showToolbar"] = param["monitorParam"]["showToolbar"];
		strWindowinfo["buttonIDs"] = param["monitorParam"]["buttonIDs"];
		strWindowinfo["posX"] = param["monitorParam"]["posX"];
		strWindowinfo["posY"] = param["monitorParam"]["posY"];
		strWindowinfo["width"] = param["monitorParam"]["width"];
		strWindowinfo["height"] = param["monitorParam"]["height"];
		strWindowinfo["hide"] = param["monitorParam"]["hide"];
		strWindowinfo["enableDrag"] = param["monitorParam"]["enableDrag"];
		strWindowinfo["videoResizeMode"] = param["monitorParam"]["videoResizeMode"];
	}
	strWindowinfo["playerContainerID"] = param["playerContainerID"];
	if (undefined == param["monitorParam"]["mode"] || !cloudICP.util.checkmode(param["monitorParam"]["mode"])) {
		result["desc"] += "monitorVideo: The mode is invalid, use defult value " + cloudICP.config["mode"] + "; ";
		strWindowinfo["mode"] = cloudICP.config["mode"];
	}

	if (-1 == cloudICP.config["mode"].indexOf("explore")) {
		if ("wssflow" == strWindowinfo["mode"]) { //推流模式
			if (undefined == param["monitorParam"]["width"] || !cloudICP.util.isNumber(param["monitorParam"][
				"width"
			]) || param["monitorParam"]["width"] > 2147483647 || param["monitorParam"]["width"] < 0) {
				result["desc"] = "monitorVideo: The width is invalid.";
				param["callback"](result);
				return;
			}
			if (undefined == param["monitorParam"]["height"] || !cloudICP.util.isNumber(param["monitorParam"][
				"height"
			]) || param["monitorParam"]["height"] > 2147483647 || param["monitorParam"]["height"] < 0) {
				result["desc"] = "monitorVideo: The height is invalid.";
				param["callback"](result);
				return;
			}
			delete strWindowinfo["userWindowId"];
		} else if ("window" == strWindowinfo["mode"]) { //弹窗模式
			if (!cloudICP.util.checkWindowParam(param["monitorParam"]["posX"])) {
				result["desc"] += "monitorVideo: The posX is invalid, use defult value 400; ";
				strWindowinfo["posX"] = 400;
			}
			if (!cloudICP.util.checkWindowParam(param["monitorParam"]["posY"])) {
				result["desc"] += "monitorVideo: The posY is invalid, use defult value 400; ";
				strWindowinfo["posY"] = 400;
			}
			if (!cloudICP.util.checkWindowParam(param["monitorParam"]["width"])) {
				result["desc"] += "monitorVideo: The width is invalid, use defult value 640; ";
				strWindowinfo["width"] = 640;
			}
			if (!cloudICP.util.checkWindowParam(param["monitorParam"]["height"])) {
				result["desc"] += "monitorVideo: The height is invalid, use defult value 480; ";
				strWindowinfo["height"] = 480;
			}
			if (undefined == param["monitorParam"]["showToolbar"] || !cloudICP.util.checkshowToolbar(param[
				"monitorParam"]["showToolbar"])) {
				result["desc"] += "monitorVideo: The showToolbar is invalid, use defult value 1; ";
				strWindowinfo["showToolbar"] = 1;
			}
			if (undefined == param["monitorParam"]["buttonIDs"] || !cloudICP.util.checkbuttonIDs(param["monitorParam"][
				"buttonIDs"
			])) {
				result["desc"] += "monitorVideo: The buttonIDs is invalid, use defult value 0; ";
				strWindowinfo["buttonIDs"] = 0;
			}
			if (undefined == param["monitorParam"]["hide"]) {
				result["desc"] += "monitorVideo: The hide is invalid, use defult value false; ";
				strWindowinfo["hide"] = false;
			}
			if (undefined == param["monitorParam"]["enableDrag"]) {
				result["desc"] += "monitorVideo: The enableDrag is invalid, use defult value true; ";
				strWindowinfo["enableDrag"] = true;
			}
			if (undefined != param["monitorParam"]["userWindowId"]) { //检测userWindowId是否被占用、值是否有效
				var iResult = cloudICP.util.checkUserWindowId(param["monitorParam"]["userWindowId"], "use");
				if (0 == iResult) {
					result["desc"] = "monitorVideo: The userWindowId is invalid.";
					param["callback"](result);
					return;
				} else if (2 == iResult) {
					result["desc"] = "monitorVideo: The userWindowId not create window or used in other video operate.";
					param["callback"](result);
					return;
				}
			}
		} else {
			result["desc"] = "monitorVideo: The mode is invalid.";
			param["callback"](result);
			return;
		}
	}

	//监控相同摄像头的视频流   不支持用户窗口
	var jsonMediaValue = {
		"value": ""
	};
	var videoResizeMode = cloudICP.config["videoResizeMode"];
	if (cloudICP.util.createNewCopyMonitor(cloudICP.userInfo["isdn"], param["to"], jsonMediaValue)) { // 目标设备是否已经被视频监控 返回true: 为存在
		if ("" == jsonMediaValue["value"]) { // 上一次视频监控，还未收到信令面接通的消息
			result["desc"] = "monitorVideo: The " + param["to"] + " is not get video stream, please wait a minute.";
			result["rsp"] = "-5";
			param["callback"](result);
			return;
		}
		var repeatsId = jsonMediaValue["value"]["cid"];
		// V1204.03：新增入参 runPolling。仅当 runPolling === true（轮巡场景）时，先停止已在监控中的摄像头再返回；
		// 未携带 runPolling 或 runPolling != true 时，保持原有逻辑，支持摄像头重复视频监控。
		var runPolling = (true === param["runPolling"]);
		if (true === runPolling) {
			// 日志落 MSP_S 日志文件，确认进入了该流程
			cloudICP.util.sendLogOut({
				"logLevelNum": 1,
				"logMsg": "monitorVideo: enter runPolling flow, " + param["to"] + " is still monitoring, release first. cid: " + repeatsId
			});
			cloudICP.dispatch.video.release({
				'cid':repeatsId, 
				"callback": function() {
					cloudICP.util.log(tabPageId, {
						"logLevel": "INFO",
						"logMsg": "monitorVideo: find Double monitorVideo, release video stream again, cid: " + repeatsId
					});
				}
			});
			result["rsp"] = "0";
			param["callback"](result);
			return;
		}
		// runPolling 未携带或不等于 true：走原有逻辑，支持摄像头重复视频监控
		var value = (undefined != jsonMediaValue["value"] && null != jsonMediaValue["value"]) ? jsonMediaValue["value"] : {};
		var monitorRepeatsCid = cloudICP.util.getMonitorRepeatsCid();
		if (undefined == cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]) {
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()] = {};
		}
		if (undefined != strWindowinfo["videoResizeMode"]) {
			videoResizeMode = strWindowinfo["videoResizeMode"];
		}

		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"] = jsonMediaValue["value"];
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["videoResizeMode"] = videoResizeMode;
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["cid"] = monitorRepeatsCid;
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["tabPageId"] = tabPageId;
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["repeatsMonitor"] = true;
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["createId"] = repeatsId; // 创建流监控cid
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["releaseTag"] = false; // 创建流监控是否释放
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["winMode"] = strWindowinfo["mode"];
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["posX"] = strWindowinfo["posX"];
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["posY"] = strWindowinfo["posY"];
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["width"] = strWindowinfo["width"];
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["height"] = strWindowinfo["height"];
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["buttonIDs"] = strWindowinfo["buttonIDs"];
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["showToolbar"] = strWindowinfo["showToolbar"];
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["enableDrag"] = strWindowinfo["enableDrag"];
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["hide"] = strWindowinfo["hide"];
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[monitorRepeatsCid.toString()]["value"]["repeats"] = true;
		var params;
		if (undefined != param["monitorParam"]["userWindowId"]) {
			params =
				"{\"description\":\"msp_create_video_window\", \"cmd\": 196610, \"param\":{\"resID\":{0}, \"windowName\": \"{1}\", \"mode\": \"{2}\", \"width\": {3}, \"height\": {4}, \"x\": {5}, \"y\":{6}, \"hide\": {7}, \"enableDrag\":{8}, \"scrollX\": {9}, \"scrollY\":{10}, \"showToolbar\": {11}, \"buttonIDs\": {12}, \"userWindowId\": {13}, \"repeatsMonitor\": {14}, \"videoResizeMode\": {15}, \"createId\": {16} }}"
					.format(
						monitorRepeatsCid, monitorRepeatsCid, strWindowinfo["mode"], strWindowinfo["width"],
						strWindowinfo["height"], strWindowinfo["posX"], strWindowinfo["posY"], strWindowinfo["hide"],
						strWindowinfo["enableDrag"], 0, 0, strWindowinfo["showToolbar"], strWindowinfo["buttonIDs"],
						param["monitorParam"]["userWindowId"], true, videoResizeMode, repeatsId
					);
		} else if (strWindowinfo["mode"] != 'wssflow') {
			params =
				"{\"description\":\"msp_create_video_window\", \"cmd\": 196610, \"param\":{\"resID\":{0}, \"windowName\": \"{1}\", \"mode\": \"{2}\", \"width\": {3}, \"height\": {4}, \"x\": {5}, \"y\":{6}, \"hide\": {7}, \"enableDrag\":{8}, \"scrollX\": {9}, \"scrollY\":{10}, \"showToolbar\": {11}, \"buttonIDs\": {12}, \"repeatsMonitor\": {13}, \"reqId\": \"{14}\", \"videoResizeMode\": {16}, \"createId\": {17} }, \"reqId\": \"{15}\" }"
					.format(
						monitorRepeatsCid, monitorRepeatsCid, strWindowinfo["mode"], strWindowinfo["width"],
						strWindowinfo["height"], strWindowinfo["posX"], strWindowinfo["posY"], strWindowinfo["hide"],
						strWindowinfo["enableDrag"], 0, 0, strWindowinfo["showToolbar"], strWindowinfo["buttonIDs"],
						true, tabPageId, tabPageId, videoResizeMode, repeatsId
					);
		} else { // 内嵌模式重复视频监控
			params =
				"{\"description\":\"msp_create_video_window\", \"cmd\": 196610, \"param\":{\"resID\":{0}, \"windowName\": \"{1}\", \"mode\": \"{2}\", \"width\": {3}, \"height\": {4}, \"repeatsMonitor\": {5} , \"reqId\": \"{6}\", \"videoResizeMode\": {8}, \"createId\": {9} }, \"reqId\": \"{7}\" }"
					.format(
						monitorRepeatsCid, monitorRepeatsCid, strWindowinfo["mode"], strWindowinfo["width"],
						strWindowinfo["height"],
						true, tabPageId, tabPageId, videoResizeMode, repeatsId
					);
		}
		if (-1 == cloudICP.config["mode"].indexOf("explore")) {
			cloudICP.dispatch.webSocket.sendDataToMediaSDK(params, true);
		} else if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) { 
			var callStatusMgr = cloudICP.util.callStatusMgr;
			var call = callStatusMgr.allCalls[repeatsId];
			var windowToolbarInfo = cloudICP.util.callStatusMgr.windowInfos[jsonMediaValue["value"]["callee"]]; // 视频点呼、视频监控、主动入会
			let hanndleData = async function hanndleData(_mediaSDKServerWs, mspPlayConfig) {
				let MspPlayer = null;
				let playerContainerID = strWindowinfo["playerContainerID"];
				// 确定本端和对端的窗口的大小
				const { width, height } = cloudICP.noplugin.getFmt(jsonMediaValue["value"]["fmt"]);

				mspPlayConfig.containerBox = playerContainerID;
				mspPlayConfig.canvasWidth = width;
				mspPlayConfig.canvasHeight = height;
				mspPlayConfig.showControls = false; // 传入参数决定是否显示播放控制栏
				mspPlayConfig.rtpConfig = { cid: monitorRepeatsCid.toString() };
				mspPlayConfig.videoFormat = jsonMediaValue["value"]["videopttype"] == '102' ? 'h264' : 'h265'; // h264 或 h265，目前仅支持这两个
				mspPlayConfig.videoPtType = parseInt(jsonMediaValue["value"]["videopttype"]);
				mspPlayConfig.playerDebug = {
					isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false
				};
                		mspPlayConfig.demo_wssflow_enable = cloudICP.config["demo_wssflow_enable"];
				mspPlayConfig.playerConfig = {
					audioConfig: {
						inputCodec: 'Int16',
						channels: 1,
						sampleRate: 8000,
						flushTime: 20,
						audioVolume: 0.5
					},
					playConfig: {
						decodeType: resolveDecodeType(cloudICP.config.decodeType),
						systemType : cloudICP.config.systemType,
					},
					mediaMode: {
						video: true,
						audio: true
					}
				};
				await cloudICP.dispatch.noplugin.checkVideoDecodeSupport(mspPlayConfig); // 浏览器不支持 webcodecs 时回退 wasm 解码
				MspPlayer = new window.MspPlayer(mspPlayConfig);
				delete mspPlayConfig.containerBox;
				mspPlayConfig.decodeMode = MspPlayer.decodeMode;
				mspPlayConfig.useWebcodecs = MspPlayer.useWebcodecs;
				const wssObj = {
					"cid": repeatsId,
					"connect": _mediaSDKServerWs,
					"player": MspPlayer,
					"capture": null,
					"type": "audioAndVideo",
					"monitorRepeatsCid": monitorRepeatsCid.toString(),
				};
				_mediaWssMap.set(monitorRepeatsCid.toString(), wssObj);
				return MspPlayer;
			}	
			var tmpMspPlayConfig= {};		
			if (_mediaWssMap.has(repeatsId) && _mediaWssMap.get(repeatsId)?.connect?.readyState === 1) { // 能找到上一次视频监控的websocket对象
				let obj = _mediaWssMap.get(repeatsId)["connect"];
				let player = await hanndleData(obj,tmpMspPlayConfig);				
				console.log("video player mount start, time:\t", Date.now());
				if (player !== null) player.mount();
				console.log("video player mount over, time:\t", Date.now());
				obj.videoPlayers.push(player);	// 一个websocket绑定了两个MspPlayer，视频流推送给两个MspPlayer
				var newEvent = {
					"eventName": "",
					"rsp": "3003",
					"value": {
						"callee": jsonMediaValue["value"]["callee"],
						"caller": jsonMediaValue["value"]["caller"],
						"cid": String(jsonMediaValue["value"]["cid"]),
						"fmt": jsonMediaValue["value"]["fmt"]
					}
				}
				newEvent["value"]["calltype"] = "monitor";
				newEvent["value"]["src"] = "";
				newEvent["value"]["direction"] = value["direction"];
				newEvent["value"]["ptz"] = value["ptz"];
				newEvent["value"]["mute"] = value["mute"];
				newEvent["eventName"] = "OnCallConnect";
				cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
				sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
			} else {
				result["desc"] = "monitorVideo: The " + param["to"] + " is not get video stream, please wait a minute.";
				result["rsp"] = "-5";
				param["callback"](result);
				return;
			}
		} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug 免插件 多窗口模式 重复视频监控的处理
			// ********** 多窗口分析不能支持重复视频监控业务 ********** //
			result["desc"] = "monitorVideo: Multiple windows do not support repeated video surveillance services.";
			result["rsp"] = "-5";
			param["callback"](result);
			return;
		}

		result["desc"] = "monitorVideo: the same camera success.";
		result["rsp"] = "0";
		param["callback"](result);
		return;
	} else if ("" != jsonMediaValue["value"]) {// 目标设备已经被重复视频监控，并且重复监控摄像头次数超上限。
		result["desc"] = "monitorVideo: The object(" + param["to"] +
			") is exist three monitor, can't monitor again.";
		result["rsp"] = "-5";
		param["callback"](result);
		return;
	} else if (true == jsonMediaValue["bHasVideodialBusiness"]){
		result["rsp"] = "-8";
		result["desc"] = "monitorVideo: There is a video call service for " + param["to"];
		param["callback"](result);
		return;
	}
	// 目标设备被首次调用视频监控业务
	if (cloudICP.dispatch.video.currentVideoAbility >= cloudICP.dispatch.video.MAX_VIDEO_ABILITY) {
		result["rsp"] = "-5";
		result["desc"] = "monitorVideo: The ability of monitorVideo is limited";
		param["callback"](result);
		return;
	}

	var videoOffers = ["0", "1", "2", "3"];
	if (param["monitorParam"]["videooffer"]) {
		if (!cloudICP.util.includes(videoOffers, param["monitorParam"]["videooffer"])) {
			result["desc"] = "monitorVideo: The videooffer is invalid";
			param["callback"](result);
			return;
		}
	}
	else {
		param["monitorParam"]["videooffer"] = "2";
	}

	var requestParam = {
		"opt": "monitor",
		"to": param["to"],
		"param": {
			"fmt": param["monitorParam"]["fmt"],
			"mute": param["monitorParam"]["mute"],
			"confirm": param["monitorParam"]["confirm"],
			"camera": param["monitorParam"]["camera"],
			"videooffer": param["monitorParam"]["videooffer"]
		}
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/video/" + cloudICP.userInfo["isdn"];
	requestParam["param"]["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}
	cloudICP.util.callStatusMgr.videoMonitorWindowInfo[param["to"]] = strWindowinfo;
	var ajaxCfg = {
		"type": "PUT",
		"url": url,
		"data": requestParam,
		"callback": function (data) {
			if (undefined != data["rsp"] && "0" == data["rsp"].toString()) {
				if (undefined != param["monitorParam"]["userWindowId"] && undefined != cloudICP.util
					.callStatusMgr.videoMediaInfoBuf[param["monitorParam"]["userWindowId"].toString()]) {
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[param["monitorParam"]["userWindowId"]
						.toString()]["value"]["to"] = parseInt(param["to"]);
				}
			}
			param["callback"](data)
		}
	}
	cloudICP.util.log(tabPageId, {
		"logLevel": "INFO",
		"logMsg": requestParam
	});
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * dialVideo
 * @param {Object} param {
 *  to: ,
 *  dialVideoParam: {
 *      fmt: ,
 *  }
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Video.prototype.dialVideo = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "dialVideo: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "dialVideo: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "dialVideo: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "dialVideo: The to is invalid";
		param["callback"](result);
		return;
	}

	if (!param["dialVideoParam"]) {
		result["desc"] = "dialVideo: The dialVideoParam is invalid";
		param["callback"](result);
		return;
	}

	if (!param["dialVideoParam"]["fmt"]) {
		param["dialVideoParam"]["fmt"] = cloudICP.util.getDefaultFmt();
	}

	var fmts = ["4K", "2K", "1080P", "720P", "D1", "CIF", "QCIF", "GCIF"];
	if (!param["dialVideoParam"]["fmt"] || !cloudICP.util.includes(fmts, param["dialVideoParam"]["fmt"])) {
		result["desc"] = "dialVideo: The fmt is invalid";
		param["callback"](result);
		return;
	}

	if (cloudICP.config.cameraInfo == 0) {
		result["rsp"] = "-6";
		result["desc"] = "dialVideo: The camera is unavailable."
		param["callback"](result);
		return;
	}

	var bHasVideomonitorBusiness = false;
	// 如何监控对象已经有视频监控业务，禁止视频点呼
	Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
		if (param["to"] == cloudICP.util.callStatusMgr.videoMediaInfoBuf[key].value?.callee) {
				bHasVideomonitorBusiness = true;
		}
	});

	if (bHasVideomonitorBusiness == true) {
		result["rsp"] = "-8";
		result["desc"] = "dialVideo: There is a video monitor service for " + param["to"];
		param["callback"](result);
		return;
	}

	if (cloudICP.util.callStatusMgr.currentCallState == cloudICP.util.callStatusMgr.RINGING) {
		result["rsp"] = "-4";
		result["desc"] = "dialVideo: There is a call is ringing."
		param["callback"](result);
		return;
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		if (!param["playerContainerID"]) {
			result["desc"] = "dialVideo: The playerContainerID is invalid";
			param["callback"](result);
			return;
		}	
	}

    if (-1 !== cloudICP.config["mode"].indexOf("explore_one")){
		var isPlayerContaineridRepeat = false;
		_mediaWssMap.forEach((value, key) => {
			if(undefined != value && value.playerContainerID == param.playerContainerID) {
				isPlayerContaineridRepeat = true;
			}
		});
		if (isPlayerContaineridRepeat) {
			result["desc"] = "dialVideo: The playerContainerID is invalid";
			param["callback"](result);
			return;
		}	
    }
	var strWindowinfo = {};
	if (undefined != param["dialVideoParam"]) {
		strWindowinfo["fmt"] = param["dialVideoParam"]["fmt"];
		strWindowinfo["mode"] = param["dialVideoParam"]["mode"];
		strWindowinfo["showToolbar"] = param["dialVideoParam"]["showToolbar"];
		strWindowinfo["buttonIDs"] = param["dialVideoParam"]["buttonIDs"];
		strWindowinfo["posX"] = param["dialVideoParam"]["posX"];
		strWindowinfo["posY"] = param["dialVideoParam"]["posY"];
		strWindowinfo["width"] = param["dialVideoParam"]["width"];
		strWindowinfo["height"] = param["dialVideoParam"]["height"];
		strWindowinfo["videoResizeMode"] = param["dialVideoParam"]["videoResizeMode"];
	}
	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		strWindowinfo["playerContainerID"] = param["playerContainerID"];
	}
	if (undefined == param["dialVideoParam"]["mode"] || !cloudICP.util.checkmode(param["dialVideoParam"]["mode"])) {
		cloudICP.util.log(tabPageId, { "logLevel": "info", "logMsg": "dialVideo: The mode is invalid, use defult value " + cloudICP.config["mode"] });
		strWindowinfo["mode"] = cloudICP.config["mode"];
	}

	if (-1 == cloudICP.config["mode"].indexOf("explore")) {
		if ("wssflow" == strWindowinfo["mode"]) { //推流模式
			if (undefined == param["dialVideoParam"]["width"] || !cloudICP.util.isNumber(param["dialVideoParam"][
				"width"
			]) || param["dialVideoParam"]["width"] > 2147483647 || param["dialVideoParam"]["width"] <
				0) {
				result["desc"] = "dialVideo: The width is invalid.";
				param["callback"](result);
				return;
			}
			if (undefined == param["dialVideoParam"]["height"] || !cloudICP.util.isNumber(param["dialVideoParam"][
				"height"
			]) || param["dialVideoParam"]["height"] > 2147483647 || param["dialVideoParam"]["height"] < 0) {
				result["desc"] = "dialVideo: The height is invalid.";
				param["callback"](result);
				return;
			}
		} else if ("window" == strWindowinfo["mode"]) { //弹窗模式
			if (!cloudICP.util.checkWindowParam(param["dialVideoParam"]["posX"])) {
				result["desc"] += "dialVideo: The posX is invalid, use defult value 400; ";
				strWindowinfo["posX"] = 400;
			}
			if (!cloudICP.util.checkWindowParam(param["dialVideoParam"]["posY"])) {
				result["desc"] += "dialVideo: The posY is invalid, use defult value 400; ";
				strWindowinfo["posY"] = 400;
			}
			if (!cloudICP.util.checkWindowParam(param["dialVideoParam"]["width"])) {
				result["desc"] += "dialVideo: The width is invalid, use defult value 640; ";
				strWindowinfo["width"] = 640;
			}
			if (!cloudICP.util.checkWindowParam(param["dialVideoParam"]["height"])) {
				result["desc"] += "dialVideo: The height is invalid, use defult value 480; ";
				strWindowinfo["height"] = 480;
			}
			if (undefined == param["dialVideoParam"]["showToolbar"] || !cloudICP.util.checkshowToolbar(param[
				"dialVideoParam"]["showToolbar"])) {
				result["desc"] += "dialVideo: The showToolbar is invalid, use defult value 1; ";
				strWindowinfo["showToolbar"] = 1;
			}
			if (undefined == param["dialVideoParam"]["buttonIDs"] || !cloudICP.util.checkbuttonIDs(param[
				"dialVideoParam"]["buttonIDs"])) {
				result["desc"] += "dialVideo: The buttonIDs is invalid, use defult value 0; ";
				strWindowinfo["buttonIDs"] = 0;
			}
		} else {
			result["desc"] = "dialVideo: The mode is invalid.";
			param["callback"](result);
			return;
		}
	}


	var callStatusMgr = cloudICP.util.callStatusMgr;
	//strWindowinfo["to"] = param["to"];
	if (callStatusMgr.numberOfCall[callStatusMgr.VIDEO] + callStatusMgr.numberOfCall[callStatusMgr.VIDEOCONF] >=
		cloudICP.dispatch.video.MAX_VIDEO_DIAL_NUM ||
		cloudICP.dispatch.video.currentVideoAbility >= cloudICP.dispatch.video.MAX_VIDEO_ABILITY) {
		result["rsp"] = "-7";
		result["desc"] = "dialVideo: The ability of video call is limited";
		param["callback"](result);
		return;
	}

	if (callStatusMgr.isAnyCallExisted()) {
		result["rsp"] = "-8";
		result["desc"] = "dialVideo: The voice dial is conflicted with other calls";
		param["callback"](result);
		return;
	}

	// 麦克风权限检查：denied 时通过 callback 提示(rsp:-9)，不阻断业务流程
	checkMicPermissionSafe('dialVideo', param);

	callStatusMgr.windowInfos[param["to"]] = strWindowinfo;

	// 1. 确定加密类型（仅从用户显式传入的 dialVideoParam.encryptType 获取，不设默认值）
	var encryptType = "";
	if (param["dialVideoParam"] && param["dialVideoParam"]["encryptType"]) {
		encryptType = param["dialVideoParam"]["encryptType"];
	}

	// 2. 验证 encryptType 合法性
	var validEncryptTypes = ["", "E2EE"];
	if (validEncryptTypes.indexOf(encryptType) === -1) {
		result["rsp"] = "-2";
		result["desc"] = "dialVideo: encryptType is invalid, must be E2EE/empty";
		param["callback"](result);
		return;
	}

	// 3. E2EE 场景：mikey 由 JS SDK 经 KMC 自动从 MSP 获取，不读取用户传入
	// 通过 KMC SDK 获取 mikey
	var mikey = null;
	var kmcSessionId = null;

	var self = this;
	function doVideoDialRequest() {
		var requestParam = {
			"opt": "dial",
			"to": param["to"],
			"param": {
				"fmt": param["dialVideoParam"]["fmt"],
				"video_format": cloudICP.config.cameraInfo.toString(),
				"audio_format": "1",
				"encryptType": encryptType,
				"mikey": mikey
			}
		};

		// 保存 kmcSessionId 供媒体通道创建时使用
		if (kmcSessionId !== null) {
			requestParam["param"]["kmcSessionId"] = kmcSessionId;
			cloudICP["_currentKmcSessionId"] = kmcSessionId;
		}

		var url = cloudICP.getSdkServerUrl() + "/v1/video/" + cloudICP.userInfo["isdn"];
		requestParam["param"]["reqId"] = tabPageId;

		if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
			var logContent = url + " " + JSON.stringify(requestParam);
			cloudICP.util.serverLogger("info", logContent);
		}

		var ajaxCfg = {
			"type": "PUT",
			"url": url,
			"data": requestParam,
			"callback": param["callback"]
		};
		cloudICP.util.ajax(ajaxCfg);
	}

	if (encryptType === "E2EE" && cloudICP.kmcClient && cloudICP.kmcClient.kmcInited) {
		// kmsUri/iKmsUri/rKmsUri 由 MSP 端从 kmc_init 缓存的 KMS 连接参数自动填充
		cloudICP.kmcClient.createSession({
			"userUri": "tel:" + cloudICP.userInfo["isdn"],
			"type": 1,              // VIDEO
			"scopeType": 0,         // P2P
			"p2pInfo": {
				"initiatorUri": "tel:" + cloudICP.userInfo["isdn"],
				"receiverUri": "tel:" + param["to"]
			},
			"groupInfo": null,
			"mikey": "",
			"ssrcv": 0,
			"reqId": tabPageId
		}).then(function(sessionResult) {
			kmcSessionId = sessionResult["sessionId"];
			cloudICP.util.log(tabPageId, {
				"logLevel": "info",
				"logMsg": "dialVideo: KMC createSession success, sessionId=" + kmcSessionId
			});
			return cloudICP.kmcClient.getMikey(kmcSessionId);
		}).then(function(mikeyPair) {
			mikey = mikeyPair["mikey"];
			doVideoDialRequest();
		}).catch(function(err) {
			cloudICP.util.log(tabPageId, {
				"logLevel": "warn",
				"logMsg": "dialVideo: KMC createSession/getMikey failed, degrade to non-encryption: " + err.message
			});
			// 若 createSession 已成功但 getMikey 失败，需释放已创建的 KMC 会话
			if (kmcSessionId !== null) {
				cloudICP.kmcClient.releaseSession(kmcSessionId).catch(function() {
					// 释放失败仅记录日志，不影响降级流程
				});
			}
			encryptType = "";
			mikey = null;
			kmcSessionId = null;
			cloudICP["_currentKmcSessionId"] = null; // 回落明文：确保媒体通道不注入加密
			doVideoDialRequest();
		});
	} else {
		// 非 E2EE 或 KMC 未就绪，直接发起呼叫
		doVideoDialRequest();
	}
}

/**
 * answer
 * @param {Object} param {
 *  cid: ,
 *  windowInfo: {
 *      width:
 *      height:
 *      posX:
 *      posY:
 *  }
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Video.prototype.answer = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "answer: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "answer: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "answer: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "answer: The cid is invalid";
		param["callback"](result);
		return;
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		if (!param["playerContainerID"]) {
			result["desc"] = "answer: The playerContainerID is invalid";
			param["callback"](result);
			return;
		}	
	}

    if (-1 !== cloudICP.config["mode"].indexOf("explore_one")){
		var isPlayerContaineridRepeat = false;
		_mediaWssMap.forEach((value, key) => {
			if(undefined != value && value.playerContainerID == param.playerContainerID) {
				isPlayerContaineridRepeat = true;
			}
		});
		if (isPlayerContaineridRepeat) {
			result["desc"] = "answer: The playerContainerID is invalid";
			param["callback"](result);
			return;
		}	
    }

	var strWindowinfo = {};
	if (param["windowInfo"] == undefined || undefined == param["windowInfo"]["mode"] || !cloudICP.util.checkmode(param["windowInfo"]["mode"])) {
		cloudICP.util.log(tabPageId, { "logLevel": "info", "logMsg": "answer: The mode is invalid, use defult value " + cloudICP.config["mode"] });
		strWindowinfo["mode"] = cloudICP.config["mode"];
	}
	if (param["windowInfo"] != undefined) {
		strWindowinfo["mode"] = param["windowInfo"]["mode"];
		strWindowinfo["showToolbar"] = param["windowInfo"]["showToolbar"];
		strWindowinfo["buttonIDs"] = param["windowInfo"]["buttonIDs"];
		strWindowinfo["posX"] = param["windowInfo"]["posX"];
		strWindowinfo["posY"] = param["windowInfo"]["posY"];
		strWindowinfo["width"] = param["windowInfo"]["width"];
		strWindowinfo["height"] = param["windowInfo"]["height"];
		strWindowinfo["videoResizeMode"] = param["windowInfo"]["videoResizeMode"];
		if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
			strWindowinfo["playerContainerID"] = param["playerContainerID"];
		}
		if (-1 == cloudICP.config["mode"].indexOf("explore")) {
			if ("wssflow" == strWindowinfo["mode"]) { //推流模式
				if (undefined == param["windowInfo"]["width"] || !cloudICP.util.isNumber(param["windowInfo"][
					"width"
				]) || param["windowInfo"]["width"] > 2147483647 || param["windowInfo"]["width"] < 0) {
					result["desc"] = "answer: The width is invalid.";
					param["callback"](result);
					return;
				}
				if (undefined == param["windowInfo"]["height"] || !cloudICP.util.isNumber(param["windowInfo"][
					"height"
				]) || param["windowInfo"]["height"] > 2147483647 || param["windowInfo"]["height"] < 0) {
					result["desc"] = "answer: The height is invalid.";
					param["callback"](result);
					return;
				}
			} else if ("window" == strWindowinfo["mode"]) { //弹窗模式
				if (!cloudICP.util.checkWindowParam(param["windowInfo"]["posX"])) {
					result["desc"] += "answer: The posX is invalid, use defult value 400; ";
					strWindowinfo["posX"] = 400;
				}
				if (!cloudICP.util.checkWindowParam(param["windowInfo"]["posY"])) {
					result["desc"] += "answer: The posY is invalid, use defult value 400; ";
					strWindowinfo["posY"] = 400;
				}
				if (!cloudICP.util.checkWindowParam(param["windowInfo"]["width"])) {
					result["desc"] += "answer: The width is invalid, use defult value 640; ";
					strWindowinfo["width"] = 640;
				}
				if (!cloudICP.util.checkWindowParam(param["windowInfo"]["height"])) {
					result["desc"] += "answer: The height is invalid, use defult value 480; ";
					strWindowinfo["height"] = 480;
				}
				if (undefined == param["windowInfo"]["showToolbar"] || !cloudICP.util.checkshowToolbar(param[
					"windowInfo"]["showToolbar"])) {
					result["desc"] += "answer: The showToolbar is invalid, use defult value 1; ";
					strWindowinfo["showToolbar"] = 1;
				}
				if (undefined == param["windowInfo"]["buttonIDs"] || !cloudICP.util.checkbuttonIDs(param["windowInfo"][
					"buttonIDs"
				])) {
					result["desc"] += "answer: The buttonIDs is invalid, use defult value 0; ";
					strWindowinfo["buttonIDs"] = 0;
				}
			} else {
				result["desc"] = "answer: The mode is invalid.";
				param["callback"](result);
				return;
			}
		}
		strWindowinfo["iCid"] = param["cid"];
	} else {
		strWindowinfo["showToolbar"] = 1;
		strWindowinfo["buttonIDs"] = 0;
		strWindowinfo["iCid"] = param["cid"];
		strWindowinfo["width"] = 640;
		strWindowinfo["height"] = 480;
	}
	var callStatusMgr = cloudICP.util.callStatusMgr;
	callStatusMgr.windowInfos[param["cid"]] = strWindowinfo;

	var calls = cloudICP.util.callStatusMgr.allCalls;
	if (calls[param["cid"]] && calls[param["cid"]]["callState"] >= cloudICP.util.callStatusMgr.CONNECTING) {
		var str;
		if (calls[param["cid"]]["callState"] == cloudICP.util.callStatusMgr.CONNECTING) {
			str = "answer: The cid is answered";
		} else if (calls[param["cid"]]["callState"] == cloudICP.util.callStatusMgr.HOLD) {
			str = "answer: The cid is holded";
		} else if (calls[param["cid"]]["callState"] == cloudICP.util.callStatusMgr.RELEASE) {
			str = "answer: The cid is ended";
		} else {
			str = "answer: The cid is invalid";
		}
		result["rsp"] = "-4";
		result["desc"] = str;
		param["callback"](result);
		return;
	}

	var call = calls[param["cid"]];
	if (call && call["callType"] == cloudICP.util.callStatusMgr.VIDEODISPATCH) {
		// current do nothing
	} else {
		if (cloudICP.config.cameraInfo == 0) {
			result["rsp"] = "-5";
			result["desc"] = "answer: The camera is unavailable."
			param["callback"](result);
			return;
		};

		var callStatusMgr = cloudICP.util.callStatusMgr;
		if (callStatusMgr.connectingCallMgr[callStatusMgr.VIDEO].length != 0 ||
			callStatusMgr.connectingCallMgr[callStatusMgr.DISCREET].length != 0 ||
			callStatusMgr.connectingCallMgr[callStatusMgr.HALFVOICE].length != 0 ||
			callStatusMgr.connectingCallMgr[callStatusMgr.VIDEOCONF].length != 0) {
			result["rsp"] = "-6";
			result["desc"] = "answer: The call is conflicted with other calls"
			param["callback"](result);
			return;
		};
	}

	var callStatusMgr = cloudICP.util.callStatusMgr;
	if (cloudICP.dispatch.video.currentVideoAbility >= cloudICP.dispatch.video.MAX_VIDEO_ABILITY) {
		result["rsp"] = "-7";
		result["desc"] = "answer: The ability of video is limited";
		param["callback"](result);
		return;
	}

	// 麦克风权限检查：denied 时通过 callback 提示(rsp:-9)，不阻断业务流程
	checkMicPermissionSafe('answer', param);

	var requestParam = {
		"opt": "recv",
		"cid": param["cid"],
		"param": {
			"video_format": cloudICP.config.cameraInfo.toString(),
			"audio_format": "1"
		}
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/video/" + cloudICP.userInfo["isdn"];
	requestParam["param"]["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	// ===== [新增] 被叫 E2EE：创建自身 KMC 会话（填入 INVITE SDP 中的 mikey） =====
	// 入呼 INVITE SDP 由主叫申请并携带 mikey；被叫不生成 mikey（不调用 getMikey），
	// 而是在 createSession 时填入该 mikey 创建自身会话，获取自身 kmcSessionId，
	// 供接通时 msp_create_video_channel 建立 E2EE 媒体通道复用。
	// 被叫向 BCC 发送 200 OK 时 SDP 不修改（不携带 mikey、不改 RTP/AVP→RTP/SAVP），
	// 媒体加密由 BCC 使用本会话（基于 INVITE mikey）完成，与语音点呼被叫处理一致。
	var callSessionE2EE = calls[param["cid"]];
	var encryptType = callSessionE2EE ? callSessionE2EE.encryptType : "";
	var mikey = callSessionE2EE ? callSessionE2EE.mikey : "";
	var kmcClient = cloudICP.kmcClient;

	var doAnswer = function () {
		var ajaxCfg = {
			"type": "POST",
			"url": url,
			"data": requestParam,
			"callback": param["callback"]
		}
		cloudICP.util.ajax(ajaxCfg);
	};

	if (encryptType === "E2EE" && mikey && kmcClient && kmcClient.kmcInited) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "info",
			"logMsg": "answer(E2EE): 被叫创建 KMC 会话并填入 mikey, cid=" + param["cid"]
		});
		kmcClient.createSession({
			"userUri": "tel:" + cloudICP.userInfo["isdn"],
			"type": 1,              // VIDEO
			"scopeType": 0,         // P2P
			"p2pInfo": {
				// 被叫（响应方）：initiator 为主叫，receiver 为被叫自身
				"initiatorUri": "tel:" + ((callSessionE2EE && callSessionE2EE["caller"]) ? callSessionE2EE["caller"] : ""),
				"receiverUri": "tel:" + cloudICP.userInfo["isdn"]
			},
			"groupInfo": null,
			"mikey": mikey,         // 被叫(响应方)填入 INVITE SDP 解析出的 mikey
			"ssrcv": 0,
			"reqId": tabPageId
		}).then(function (sessionResult) {
			if (sessionResult && sessionResult["sessionId"]) {
				cloudICP["_currentKmcSessionId"] = sessionResult["sessionId"];
				if (calls[param["cid"]]) {
					calls[param["cid"]]["kmcSessionId"] = sessionResult["sessionId"];
				}
				cloudICP.util.log(tabPageId, {
					"logLevel": "info",
					"logMsg": "answer(E2EE): createSession 成功, kmcSessionId=" + sessionResult["sessionId"] + ", cid=" + param["cid"]
				});
			} else {
				cloudICP.util.log(tabPageId, {
					"logLevel": "warn",
					"logMsg": "answer(E2EE): createSession 返回为空，降级为非加密接听, cid=" + param["cid"]
				});
			}
			doAnswer();
		}).catch(function (err) {
			cloudICP.util.log(tabPageId, {
				"logLevel": "error",
				"logMsg": "answer(E2EE): createSession 失败，降级为非加密接听, cid=" + param["cid"] + ", err=" + err
			});
			doAnswer();
		});
	} else {
		// 非 E2EE 或 KMC 未初始化：直接接听（200 OK SDP 不修改）
		doAnswer();
	}
}

/**
 * reject
 * @param {Object} param {
 *  cid: 
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Video.prototype.reject = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "reject: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "reject: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "reject: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "reject: The cid is invalid";
		param["callback"](result);
		return;
	}

	var calls = cloudICP.util.callStatusMgr.allCalls;
	if (calls[param["cid"]] && calls[param["cid"]]["callState"] >= cloudICP.util.callStatusMgr.CONNECTING) {
		var str;
		if (calls[param["cid"]]["callState"] == cloudICP.util.callStatusMgr.CONNECTING) {
			str = "reject: The cid is answered";
		} else if (calls[param["cid"]]["callState"] == cloudICP.util.callStatusMgr.HOLD) {
			str = "reject: The cid is holded";
		} else if (calls[param["cid"]]["callState"] == cloudICP.util.callStatusMgr.RELEASE) {
			str = "reject: The cid is ended";
		} else {
			str = "reject: The cid is invalid";
		}
		result["rsp"] = "-4";
		result["desc"] = str;
		param["callback"](result);
		return;
	}
	var requestParam = {
		"opt": "reject",
		"cid": param["cid"]
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/video/" + cloudICP.userInfo["isdn"];
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": function (data) {
			if (data["rsp"] == "0") {
				// 停止振铃音
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) { 
					cloudICP.noplugin.closeRingtone(param["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
					if (!isEventMultiSubscribed("OnCallRelease")) {
						sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE,value:param["cid"]});
					}
				} else {
					var mediaParam =
						"{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}}".format(
							parseInt(param["cid"])
						);

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(mediaParam, true);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.VIDEO, callStatusMgr.RELEASE, {
					"value": {
						"cid": param["cid"]
					}
				});
			}

			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * release
 * @param {Object} param {
 *  cid: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Video.prototype.release = function (param) {
	cloudICP.util.callStatusMgr.delWssflowDemoMap(param["cid"]);
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "release: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "release: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "release: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
    param["cid"] = String(param["cid"]);
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "release: The cid is invalid";
		param["callback"](result);
		return;
	}
	var cid = param["cid"];
	var callee = 0;
	Object.keys(cloudICP.util.callStatusMgr.windowInfos).forEach(function (key) {
		if (undefined != cloudICP.util.callStatusMgr.windowInfos[key]["userWindowId"] && cloudICP.util
			.callStatusMgr.windowInfos[key]["userWindowId"] == param["cid"]) {
			callee = key;
		}
	});
	if (0 != callee) {
		var bRuning = false;
		Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
			if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"] && cloudICP.util
				.callStatusMgr.videoMediaInfoBuf[key]["value"]["userWindowId"] == param["cid"]) {
				bRuning = true;
				cid = key;
			}
		});
		if (false == bRuning) {
			delete cloudICP.util.callStatusMgr.windowInfos[callee.toString()];
			if (cloudICP.util.callStatusMgr.videoMonitorWindowInfo[callee.toString()]) {
				delete cloudICP.util.callStatusMgr.videoMonitorWindowInfo[callee.toString()];
			}
			result["rsp"] = "-2";
			result["desc"] = "release: The userWindowId(" + param["cid"] + ") is release.";
			param["callback"](result);
			return;
		}
	}

	var call = cloudICP.util.callStatusMgr.allCalls[cid];
	if (call && call["caller"] != cloudICP.userInfo["isdn"] && call.callState == cloudICP.util.callStatusMgr
		.RINGING) {
		result["rsp"] = "-4";
		result["desc"] = "release: The callee can't release a ringing call.";
		param["callback"](result);
		return;
	}
	var repeats;
	//判断监控对象是否被多次监控
	var jsonMediaValue = {
		"value": ""
	};
	var bExistRepeatsMonitor = false;
	var callee;
	if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]) {
		callee = cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["callee"];
	}
	if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !cloudICP.util.checkUserIsMonitor(cloudICP.userInfo["isdn"], callee, jsonMediaValue)) { // 只有存在重复视频监控的场景、无监控业务的场景 返回false
		if ("" != jsonMediaValue["value"]) { // 只有存在重复视频监控的场景，checkUserIsMonitor返回false且jsonMediaValue["value"]为非空
			repeats = true;
		}
	}
	if (undefined != repeats && true == repeats && undefined == cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid][
		"value"
	]["repeats"]) {
		bExistRepeatsMonitor = true;// 结束首次视频监控业务，同时还有重复视频监控业务在运行
	}
	var createReleaseTag = true;
	//重复视频监控的业务需要释放
	if (undefined != repeats && repeats == true) {
		var newEvent = {
			"eventName": "",
			"rsp": "3009",
			"value": {}
		}
		if (true == bExistRepeatsMonitor) { //结束首次监控该对象发起的业务，还有重复监控业务在运行

			var params = "{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
				.format(
					parseInt(cid), tabPageId
				);
			if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
				cloudICP.dispatch.noplugin.closeMspPlayerAndDom(cid);
			} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
				sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value: cid});
			} else {
				cloudICP.dispatch.webSocket.sendDataToMediaSDK(params, true);
			}

			//通知上层OnCallRelease消息
			newEvent["value"]["caller"] = cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["caller"];
			newEvent["value"]["callee"] = cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["callee"];
			newEvent["value"]["cid"] = cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["cid"];
			newEvent["value"]["fmt"] = cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["fmt"];
			newEvent["value"]["calltype"] = "monitor";
			newEvent["value"]["releasetype"] = "self";
			newEvent["value"]["src"] = "";
			newEvent["value"]["direction"] = "out";
			newEvent["eventName"] = "OnCallRelease";
			cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
			sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
			cloudICP.util.callStatusMgr.delMediaModeInfo(newEvent["value"]["cid"]);
			// 创建流被释放

			cloudICP.util.updateCopyMonitorReleaseTag(cloudICP.userInfo["isdn"], callee, cid);
			createReleaseTag = false;
		} else { //只关闭重复监控的业务
			// 删除视频媒体通道
			var params = "{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
				.format(
					parseInt(cid), tabPageId
				);
			if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
				cloudICP.dispatch.noplugin.closeMspPlayerAndDom(cid);
			} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
				sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value: cid});
			} else {
				cloudICP.dispatch.webSocket.sendDataToMediaSDK(params, true);
			}
			// aaron_debug 释放流程使用到的中间缓存数据，多窗口模式先是否也可以延用
			//通知上层OnCallRelease消息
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
			sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
			cloudICP.util.callStatusMgr.delMediaModeInfo(newEvent["value"]["cid"]);
			var createId;
			if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["createId"]) {
				createId = cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["createId"];
			}
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]["value"]["releaseTag"] = true; 	// 更新当前重复监控业务的释放标记为true
			// 查看是否除了首次监控，只剩一路重复监控业务; createReleaseTag为true表示只剩一路重复视频监控
			createReleaseTag = cloudICP.util.getCopyMonitorReleaseTag(newEvent["value"]["caller"],
				newEvent["value"]["callee"]);

			if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid]) { //该视频窗口有业务正在使用
				delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[cid];
			}


			result["rsp"] = "0";
			result["desc"] = "release: repeats monitor success.";
			param["callback"](result);
			if (createReleaseTag) { // 原视频流已经被释放场景，将cid赋值为创建视频流id 走释放场景
				cid = createId;
			}
		}
	}

	cloudICP.util.log(undefined, {
		"logLevel": "info",
		"logMsg": "bExistRepeatsMonitor: " + bExistRepeatsMonitor + " createReleaseTag: " + createReleaseTag + " cid: " + cid
	});
	if (!bExistRepeatsMonitor && createReleaseTag) {
		if (undefined == repeats || false == repeats) { // 不存在复制流时
			// 停止提示音
			if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
				cloudICP.noplugin.closeRingtone(parseInt(cid));
			} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
				if (!isEventMultiSubscribed("OnCallRelease")) {
					sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE,value:cid});
				}
			} else {
				var stopRingParam = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}}".format(
					parseInt(cid)
				);
				cloudICP.dispatch.webSocket.sendDataToMediaSDK(stopRingParam, true);
			}
		}

		// 释放 KMC 加密会话（仅加密业务需清理）
		if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited && cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
			var kmcSid = cloudICP["_currentKmcSessionId"];
			cloudICP.util.log(tabPageId, {
				"logLevel": "info",
				"logMsg": "release: releasing KMC session, sessionId=" + kmcSid
			});
			cloudICP.kmcClient.releaseSession(kmcSid).catch(function() {
				// 释放失败仅记录日志，不影响正常挂断流程
			});
			cloudICP["_currentKmcSessionId"] = null;
		}

		var requestParam = {
			"opt": "close",
			"cid": cid
		};
		var url = cloudICP.getSdkServerUrl() + "/v1/video/" + cloudICP.userInfo["isdn"] + "/close/" + cid;
		requestParam["reqId"] = tabPageId;

		if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
			let logContent = url + " " + JSON.stringify(requestParam);
			cloudICP.util.serverLogger("info", logContent);
		}

		var ajaxCfg = {
			"type": "DELETE",
			"url": url,
			"data": requestParam,
			"retry": 3,           // V1204.02：幂等操作（DELETE + opt=close），失败自动重发 3 次
			"retryInterval": 300, // 退避基数：300ms / 600ms / 1200ms
			"timeout": 10000,     // 单次请求超时 10s，避免连接挂住时回调永不触发
			"callback": function (data) {
				if (data["rsp"] == "1") {
					data["rsp"] = "0";
				}
				param["callback"](data);
			}
		}
		cloudICP.util.ajax(ajaxCfg);
	}

}

/**
 * dispatchVideo
 * @param {Object} param {
 *  src: ,
 *  fmt: ,
 *  dest: [
 *      {"isdn": ,}
 *  ]
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Video.prototype.dispatchVideo = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "dispatchVideo: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "dispatchVideo: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "dispatchVideo: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["src"])) {
		result["desc"] = "dispatchVideo: The src is invalid";
		param["callback"](result);
		return;
	}

	if (!param["fmt"]) {
		param["fmt"] = "720P";
	}

	var fmts = ["1080P", "720P", "D1", "CIF", "NO"];
	if (!param["fmt"] || !cloudICP.util.includes(fmts, param["fmt"])) {
		result["desc"] = "dispatchVideo: The fmt is invalid";
		param["callback"](result);
		return;
	}

	if (param["dest"] != undefined) {
		for (var item = 0; item < param["dest"].length; item++) {
			if (!cloudICP.util.checkCallNumber(param["dest"][item]["isdn"])) {
				result["desc"] = "dispatchVideo: reslist is invalid";
				param["callback"](result);
				return;
			}
		}
	}

	if (param["destGroups"] != undefined) {
		for (var item = 0; item < param["destGroups"].length; item++) {
			if (!cloudICP.util.checkCallNumber(param["destGroups"][item]["isdn"])) {
				result["desc"] = "dispatchVideo: destGroups is invalid";
				param["callback"](result);
				return;
			}
		}
	}

	var requestParam = {
		"opt": "dispatch",
		"param": {
			"src": param["src"],
			"fmt": param["fmt"],
			"dest": param["dest"],
			"destGroups": param["destGroups"]
		}
	};
	var url = cloudICP.getSdkServerUrl() + "/v1/video/" + cloudICP.userInfo["isdn"];
	requestParam["param"]["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": param["callback"]
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * cancelVideoDispatch
 * @param {Object} param {
 *  src: ,
 *  dest: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Video.prototype.cancelVideoDispatch = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "cancelVideoDispatch: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "cancelVideoDispatch: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "cancelVideoDispatch: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["src"])) {
		result["desc"] = "cancelVideoDispatch: The src is invalid";
		param["callback"](result);
		return;
	}

	if (!cloudICP.util.checkIsdn(param["dest"]) && !cloudICP.util.checkIsdn(param["destGroup"])) {
		result["desc"] = "cancelVideoDispatch: The dest and destGroup is invalid";
		param["callback"](result);
		return;
	}


	var requestParam = {
		"opt": "dispatchDelete",
		"param": {
			"src": param["src"],
			"dest": param["dest"],
			"destGroup": param["destGroup"]
		}
	};
	var url = cloudICP.getSdkServerUrl() + "/v1/video/" + cloudICP.userInfo["isdn"];
	requestParam["param"]["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": param["callback"]
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * startVideoUploadWall
 * @param {Object} param {
 *  src: ,
 *  channel: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Video.prototype.startVideoUploadWall = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "startVideoUploadWall: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "startVideoUploadWall: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "startVideoUploadWall: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["src"])) {
		result["desc"] = "startVideoUploadWall: The src is invalid";
		param["callback"](result);
		return;
	}

	if (!param["channel"] || !cloudICP.util.isNumber(param["channel"])) {
		result["desc"] = "startVideoUploadWall: The channel is invalid";
		param["callback"](result);
		return;
	}

	var requestParam = {
		"opt": "start",
		"param": {
			"src": param["src"],
			"channel": param["channel"]
		}
	};
	var url = cloudICP.getSdkServerUrl() + "/v1/video/" + cloudICP.userInfo["isdn"] + "/videowall";
	requestParam["param"]["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": param["callback"]
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * stopVideoUploadWall
 * @param {Object} param {
 *  src: ,
 *  channel: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Video.prototype.stopVideoUploadWall = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "stopVideoUploadWall: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "stopVideoUploadWall: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "stopVideoUploadWall: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["src"])) {
		result["desc"] = "stopVideoUploadWall: The src is invalid";
		param["callback"](result);
		return;
	}

	if (!param["channel"] || !cloudICP.util.isNumber(param["channel"])) {
		result["desc"] = "stopVideoUploadWall: The channel is invalid";
		param["callback"](result);
		return;
	}

	var requestParam = {
		"opt": "stop",
		"param": {
			"src": param["src"],
			"channel": param["channel"]
		}
	};
	var url = cloudICP.getSdkServerUrl() + "/v1/video/" + cloudICP.userInfo["isdn"] + "/videowall";
	requestParam["param"]["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": param["callback"]
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * ptzctrlCamera
 * @param {Object} param {
 *  to: ,
 *  act: ,
 *  value: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Video.prototype.ptzctrlCamera = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param == undefined || typeof param == 'undefined') {
		return;
	}

	if (typeof param["tabPageId"] != 'undefined' && param["tabPageId"] != undefined) {
		var param = param["value"];
	}

	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "ptzctrlCamera: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "ptzctrlCamera: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "ptzctrlCamera: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "ptzctrlCamera: The to is invalid";
		param["callback"](result);
		return;
	}

	if (!param["act"] || !cloudICP.util.isNumber(param["act"]) || parseInt(param["act"]) < 1 || parseInt(param["act"]) > 21) {
		result["desc"] = "ptzctrlCamera: The act is invalid";
		param["callback"](result);
		return;
	}

	if (!param["value"] || !cloudICP.util.isNumber(param["value"]) || parseInt(param["value"]) < 1 || parseInt(param["value"]) > 10) {
		result["desc"] = "ptzctrlCamera: The value is invalid";
		param["callback"](result);
		return;
	}

	var requestParam = {
		"to": param["to"],
		"param": {
			"act": param["act"],
			"value": param["value"]
		}
	};
    if (undefined != param["body"]) {
        requestParam.param.body = param["body"];
    }
	var url = cloudICP.getSdkServerUrl() + "/v1/video/" + cloudICP.userInfo["isdn"] + "/ptzcontrol";
	requestParam["param"]["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": param["callback"]
	}
	cloudICP.util.ajax(ajaxCfg);
};

 /**
 * rotate() will start rotate video
 * @param {Object} param {
 *      cid:
 *      direction:
 * }
 */
 ICPSDK_Dispatch_Video.prototype.rotate = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "param is invalid"
		});
		return;
	}
 
	if (param["value"] != undefined) {
		param = param.value;
	}

    // 免插件旋转
    if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
        const player = _mediaWssMap.get(param["cid"])["player"];
        player.setRotationAngle(parseInt(param["direction"], 10));
        param["callback"]({
            "rsp": "0",
            "desc": ""
        });
        return;
    }
    else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
        sendMsg2Page(0, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.ROTATE, param});
        return;
    } 

    var meidaSDKparam =
		"{\"description\":\"video_rotate\", \"cmd\": 65562, \"param\":{\"cid\":{0}, \"direction\":\"{1}\"}, \"reqId\":\"{2}\"}".format(
		    parseInt(param["cid"]), param["direction"], tabPageId
		);
 
	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
    param["callback"]({
		"rsp": "0",
		"desc": ""
	});
 };

  /**
 * setVideoWindowMode() will start setVideoWindowMode video
 * @param {Object} param {
 *      cid:
 *      mode:
 * }
 */
 ICPSDK_Dispatch_Video.prototype.setVideoWindowMode = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "param is invalid"
		});
		return;
	}
 
	if (param["value"] != undefined) {
		param = param.value;
	}

    if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
        const player = _mediaWssMap.get(param["cid"])["player"];
        player.setVideoWindowMode(param["mode"]);
        param["callback"]({
            "rsp": "0",
            "desc": ""
        });
        return;
    }
    else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
        sendMsg2Page(0, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.SETVIDEOWINDOWMODE, param});
        return;
    } 

    var meidaSDKparam =
    "{\"description\":\"set_videoresizemode\", \"cmd\": 65564, \"param\":{\"cid\":{0}, \"mode\":\"{1}\"}, \"reqId\":\"{2}\"}".format(
        parseInt(param["cid"]), param["mode"], tabPageId
    );

    cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);

    param["callback"]({
		"rsp": "0",
		"desc": ""
	});
 };
 
 /**
 * queryVideoInfo() will query video info
 * @param {Object} param {
 *      cid:
 * }
 */
 ICPSDK_Dispatch_Video.prototype.queryVideoInfo = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

    if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
        const mediaItem = _mediaWssMap.get(param["cid"]);
        if (!mediaItem) {
            console.error("queryVideoInfo: 未找到 cid 对应的媒体项, cid=", param["cid"]);
            var retEvent;
            retEvent = {
                "eventName": "OnQueryVideoInfoResult",
                "rsp": "-1",
                "value": {  // 保持结构一致
                    "cid": param["cid"],
                }
            }
            
            cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnQueryVideoInfoResult"].event = retEvent;
            sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnQueryVideoInfoResult"]);
            param["callback"]({
                "rsp": "0",
                "desc": ""
            });
            return;
        }
        const videoPlayWorker = mediaItem.videoPlayWorker;
        if (!videoPlayWorker) {
            console.error("queryVideoInfo: 未找到 videoPlayWorker, cid=", param["cid"]);
            return;
        }
        
        // 向 worker 发送查询视频信息的消息
        console.log("[主线程] 向 worker 发送查询视频信息请求, cid=", param["cid"]);
        videoPlayWorker.postMessage({ 
            type: 120, 
            cid: param["cid"] 
        });

        param["callback"]({
            "rsp": "0",
            "desc": ""
        });
        return;
    }
    else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
        sendMsg2Page(0, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.QUERYVIDEOINFO, param});
    } 
    else {
        var meidaSDKparam =
            "{\"description\":\"queryVideoInfo\", \"cmd\": 65563, \"param\":{\"cid\":{0}}, \"reqId\":\"{1}\"}".format(
                parseInt(param["cid"]), tabPageId
            );

        cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
    }
    param["callback"]({
		"rsp": "0",
		"desc": ""
	});
 };
 
/**
 * switchWindow() 视频电呼、视频会议业务中本地窗口和远端窗口的位置交换，每次交互一次；视频监控业务不支持该接口
 * 接口无需入参cid：视频电呼、视频会议业务仅一路并发，自动从缓存中获取当前活跃业务的cid
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Video.prototype.switchWindow = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	// 入参校验：回调函数必传，未传时打印错误并返回
	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "switchWindow: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "0",
		"desc": ""
	};

	// 自动获取业务cid：视频电呼、视频会议仅一路并发，从缓存connectingCallMgr中取当前活跃的视频电呼/视频会议业务cid
	// connectingCallMgr仅缓存已接通且未释放、未保持的呼叫（振铃、已释放、已保持、视频监控均不在其中），视频监控业务天然被过滤
	var callStatusMgr = cloudICP.util.callStatusMgr;
	var connectingCalls = callStatusMgr.connectingCallMgr[callStatusMgr.VIDEO]
		.concat(callStatusMgr.connectingCallMgr[callStatusMgr.VIDEOCONF]);
	if (0 == connectingCalls.length) {
		result["rsp"] = "-3";
		result["desc"] = "switchWindow: The video call or video conference does not exist";
	} else {
		param["cid"] = connectingCalls[0];
	}

	if ("0" != result["rsp"]) {
		if (param["callback"]) {
			param["callback"](result);
		}
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": result["desc"]
		});
		return;
	}

	// 免插件模式(explore_one/explore_more)：窗口位置交换是页面DOM操作，转页面由noplugin.switchWindow执行
	if (-1 !== cloudICP.config["mode"].indexOf("explore_one") || -1 !== cloudICP.config["mode"].indexOf("explore_more")) {
		sendMsg2Page(0, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.SWITCHWINDOW, param});
		return;
	}

	// 插件模式：将携带业务cid的switchWindow请求发送到msp插件，msp收到后交换该业务中本地窗口和远端窗口的位置
	var meidaSDKparam =
		"{\"description\":\"video_switchWindow\", \"cmd\": 65567, \"param\":{\"cid\":\"{1}\"}, \"reqId\":\"{0}\"}".format(
			tabPageId, param["cid"]
		);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	if (param["callback"]) {
		param["callback"]({
			"rsp": "0",
			"desc": ""
		});
	}
};

/**
 * setWssflowWinFmttype
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Video.prototype.setWssflowWinFmttype = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	var msg = {
		"description": "msp_set_wssflow_window_fmttype",
		"cmd": 0x10014,
		"param": {}
	};
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setWssflowWinFmttype: param is invalid"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["resID"].toString())) {
		result["desc"] = "setWssflowWindowFmttype: The resID is invalid";
		if (!!param["callback"]) {
			param["callback"](result);
		}
		return;
	}
	msg["param"]["resID"] = parseInt(param["resID"]);
	msg["param"]["width"] = parseInt(param["width"]);
	msg["param"]["height"] = parseInt(param["height"]);
	cloudICP.dispatch.webSocket._mediaSdkRspFuncs[msg.cmd.toString()] = param["callback"];
	var curTime = cloudICP.util.getCurrentDate();
	cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "setWssflowWinFmttype send msg=" + JSON.stringify(msg) });
	cloudICP.dispatch.webSocket.sendDataToMediaSDK(msg, true);
};
