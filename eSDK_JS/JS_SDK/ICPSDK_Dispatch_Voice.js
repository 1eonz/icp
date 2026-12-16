function ICPSDK_Dispatch_Voice() {
	this.MAX_SUB_LIST = 200;

	this.MAX_AMBIENCE_NUM = 1;
	this.MAX_HALF_DIAL_NUM = 1;
	this.MAX_VOICE_NUM = 30;
};

/**
 * subscribeUserStatus() subscribe users
 * @param {Object} param {
 *  reslist: [
 *      {isdn: ""},
 *  ],
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.subscribeUserStatus = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "subscribeUserStatus: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "subscribeUserStatus: callback is not a function"
		});
		return;
	}


	var subUserParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "subscribeUserStatus: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!(Array.isArray(param["reslist"]) && param["reslist"].length > 0 && param["reslist"].length <= this
			.MAX_SUB_LIST)) {
		result["desc"] = "subscribeUserStatus: reslist is invalid";
		param["callback"](result);
		return;
	}

	for (var item = 0; item < param["reslist"].length; item++) {
		if (!cloudICP.util.checkIsdn(param["reslist"][item]["isdn"])) {
			cloudICP.util.log(tabPageId, {
				"logLevel": "error",
				"logMsg": "subscribeUserStatus: isdn is invalid."
			});
			result["desc"] = "subscribeUserStatus: reslist is invalid";
			param["callback"](result);
			return;
		}
	}

	subUserParam["type"] = "sub";
	subUserParam["reslist"] = param["reslist"];
	var url = cloudICP.getSdkServerUrl() + "/v1/person/" + cloudICP.userInfo["isdn"];
	subUserParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(subUserParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": subUserParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * unsubscribeUserStatus() unsubUser users
 * @param {Object} param {
 *  reslist: [
 *      {isdn: ""},
 *  ],
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.unsubscribeUserStatus = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unsubscribeUserStatus: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unsubscribeUserStatus: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "unsubscribeUserStatus: The user does not logined";
		param["callback"](result);
		return;
	}

	//check param valid
	result["rsp"] = "-2";
	if (!(Array.isArray(param["reslist"]) && param["reslist"].length > 0 && param["reslist"].length <= this
			.MAX_SUB_LIST)) {
		result["desc"] = "unsubscribeUserStatus: reslist is is invalid";
		param["callback"](result);
		return;
	}

	for (var item = 0; item < param["reslist"].length; item++) {
		if (!cloudICP.util.checkIsdn(param["reslist"][item]["isdn"])) {
			cloudICP.util.log(tabPageId, {
				"logLevel": "error",
				"logMsg": "unsubscribeUserStatus: isdn is invalid."
			});
			result["desc"] = "unsubscribeUserStatus: isdn is invalid";
			param["callback"](result);
			return;
		}
	}

	var unsubUserParam = {};

	unsubUserParam["type"] = "unsub";
	unsubUserParam["reslist"] = param["reslist"];
	var url = cloudICP.getSdkServerUrl() + "/v1/person/" + cloudICP.userInfo["isdn"];
	unsubUserParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(unsubUserParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": unsubUserParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
}


/**
 * dial
 * @param {Object} param {
 *  to: 
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.dial = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "dial: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "dial: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "dial: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "dial: The to is invalid";
		param["callback"](result);
		return;
	}

	var callStatusMgr = cloudICP.util.callStatusMgr;
	if (callStatusMgr.currentCallState == callStatusMgr.RINGING) {
		result["rsp"] = "-4";
		result["desc"] = "dial: There is a call is ringing."
		param["callback"](result);
		return;
	}

	if (callStatusMgr.numberOfCall[callStatusMgr.VOICE] + callStatusMgr.numberOfCall[callStatusMgr.VOICECONF] >
		cloudICP.dispatch.voice.MAX_VOICE_NUM) {
		result["rsp"] = "-5";
		result["desc"] = "dial: The number of voice call is limited to " + cloudICP.dispatch.voice.MAX_VOICE_NUM;
		param["callback"](result);
		return;
	}

	if (callStatusMgr.isAnyCallExisted()) {
		result["rsp"] = "-6";
		result["desc"] = "dial: The voice dial is conflicted with other calls";
		param["callback"](result);
		return;
	}

	// 确定加密类型（仅从用户显式传入的 param.encryptType 获取，不设默认值）
	// 用户不传加密参数时 encryptType 为空字符串，发起明文呼叫
	var encryptType = "";
	if (param["encryptType"]) {
		encryptType = param["encryptType"];
	}

	// 验证 encryptType 合法性
	var validEncryptTypes = ["", "E2EE", "SRTP"];
	if (validEncryptTypes.indexOf(encryptType) === -1) {
		result["rsp"] = "-2";
		result["desc"] = "dial: encryptType is invalid, must be E2EE/SRTP/empty";
		param["callback"](result);
		return;
	}

	// 麦克风权限检查：denied 时通过 callback 提示(rsp:-9)，不阻断业务流程
	checkMicPermissionSafe('dial', param);

	// E2EE 加密场景：mikey 由 JS SDK 经 KMC 自动从 MSP 获取，不读取用户传入
	// 通过 KMC SDK 获取 mikey（异步），然后发起呼叫
	var mikey = null;
	var kmcSessionId = null;

	var self = this;
	function doDialRequest() {
		var requestParam = {
			"opt": "dial",
			"to": param["to"],
			"Answer-Mode": param["Answer-Mode"],
			"reqId": tabPageId,
			"param": {
				"encryptType": encryptType,
				"mikey": mikey,
				// 双发：兼容只解析 param 节点的存量服务端；undefined 时 JSON.stringify 自动省略该字段
				"Answer-Mode": param["Answer-Mode"],
				"reqId": tabPageId
			}
		};

		// 保存 kmcSessionId 到 cloudICP 上下文，供 CallConnect 事件时媒体通道创建使用（不传入 requestParam 传给 C++，避免 C++ 收到后忽略加密参数）
		if (kmcSessionId !== null) {
			cloudICP["_currentKmcSessionId"] = kmcSessionId;
		}

		var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];

		if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
			var logContent = url + " " + JSON.stringify(requestParam);
			cloudICP.util.serverLogger("info", logContent);
		}

		var ajaxCfg = {
			"type": "PUT",
			"url": url,
			"data": requestParam,
			"callback": function(data) {
				param["callback"](data);
			}
		};
		cloudICP.util.ajax(ajaxCfg);
	}

	if (encryptType === "E2EE" && cloudICP.kmcClient && cloudICP.kmcClient.kmcInited) {
		// kmsUri/iKmsUri/rKmsUri 由 MSP 端从 kmc_init 缓存的 KMS 连接参数自动填充
		// cloudICP.kmcClient.init(cloudICP.config.encryptServer);
		cloudICP.kmcClient.createSession({
			"userUri": "tel:" + cloudICP.userInfo["isdn"],
			"type": 0,              // PTT (语音)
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
				"logMsg": "dial: KMC createSession success, sessionId=" + kmcSessionId
			});
			return cloudICP.kmcClient.getMikey(kmcSessionId);
		}).then(function(mikeyPair) {
			mikey = mikeyPair["mikey"];
			doDialRequest();
		}).catch(function(err) {
			cloudICP.util.log(tabPageId, {
				"logLevel": "warn",
				"logMsg": "dial: KMC createSession/getMikey failed, degrade to non-encryption: " + err.message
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
			doDialRequest();
		});
	} else {
		// 非 E2EE 或 KMC 未就绪，直接发起呼叫
		doDialRequest();
	}
}

/**
 * answer
 * @param {Object} param {
 *  cid: 
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.answer = function(param) {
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

	var calls = cloudICP.util.callStatusMgr.allCalls;
	if (calls[param["cid"]] && calls[param["cid"]]["callState"] >= cloudICP.util.callStatusMgr.CONNECTING) {
		result["rsp"] = "-40002";
		result["desc"] = "";
		param["callback"](result);
		return;
	}

	var callStatusMgr = cloudICP.util.callStatusMgr;
	if (callStatusMgr.connectingCallMgr[callStatusMgr.VIDEO].length != 0 ||
		callStatusMgr.connectingCallMgr[callStatusMgr.DISCREET].length != 0 ||
		callStatusMgr.connectingCallMgr[callStatusMgr.HALFVOICE].length != 0 ||
		callStatusMgr.connectingCallMgr[callStatusMgr.VIDEOCONF].length != 0) {
		result["rsp"] = "-5";
		result["desc"] = "answer: The call is conflicted with other calls"
		param["callback"](result);
		return;
	};

	var call = calls[param["cid"]];
	var callStatusMgr = cloudICP.util.callStatusMgr;
	if (call) {
		var callType = call.callType;

		switch (callType) {
			case callStatusMgr.AMBIENCE:
				break;
			case callStatusMgr.VOICE:
				if (callStatusMgr.numberOfCall[callStatusMgr.VOICE] + callStatusMgr.numberOfCall[callStatusMgr
						.VOICECONF] > cloudICP.dispatch.voice.MAX_VOICE_NUM) {
					result["rsp"] = "-4";
					result["desc"] = "answer: The number of voice call is limited to " + cloudICP.dispatch.voice
						.MAX_VOICE_NUM;
					param["callback"](result);
					return;
				}
				break;
			case callStatusMgr.HALFVOICE:
				if (callStatusMgr.numberOfCall[callStatusMgr.HALFVOICE] >= cloudICP.dispatch.voice
					.MAX_HALF_DIAL_NUM) {
					result["rsp"] = "-4";
					result["desc"] = "answer: The number of halfDial is limited to " + cloudICP.dispatch.voice
						.MAX_HALF_DIAL_NUM;
					param["callback"](result);
					return;
				}
				break;
			default:
				break;
		}
	}

	var requestParam = {
		"opt": "recv",
		"cid": param["cid"]
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];
	requestParam["reqId"] = tabPageId;

	// 麦克风权限检查：denied 时通过 callback 提示(rsp:-9)，不阻断业务流程
	checkMicPermissionSafe('answer', param);

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	// ===== [新增] 被叫 E2EE：创建自身 KMC 会话（填入 INVITE SDP 中的 mikey） =====
	// 入呼 INVITE SDP 由主讲（主叫）申请并携带 mikey；被叫不生成 mikey（不调用 getMikey），
	// 而是在 createSession 时填入该 mikey 创建自身会话，获取自身 kmcSessionId，
	// 供接通时 msp_create_audio_channel 建立 E2EE 媒体通道复用。
	// 被叫向 BCC 发送 200 OK 时 SDP 不修改（不携带 mikey、不改 RTP/AVP→RTP/SAVP），媒体加密由 BCC 使用本会话完成。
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
			"type": 0,              // PTT (语音)
			"scopeType": 0,         // P2P
			"p2pInfo": {
				// 被叫（响应方）：initiator 为主叫（主讲），receiver 为被叫自身
				"initiatorUri": "tel:" + ((callSessionE2EE && callSessionE2EE["caller"]) ? callSessionE2EE["caller"] : ""),
				"receiverUri": "tel:" + cloudICP.userInfo["isdn"]
			},
			"groupInfo": null,
			"mikey": mikey,         // 被叫(响应方)填入 INVITE SDP 解析出的 mikey（发起方 mikey 为空字符串）
			"ssrcv": 0,
			"reqId": tabPageId
		}).then(function (sessionResult) {
			// createSession 成功：sessionResult 为 {sessionId, iKmsUri, rKmsUri, partialEncrypt}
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
ICPSDK_Dispatch_Voice.prototype.reject = function(param) {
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

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": function(data) {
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
				callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.RELEASE, {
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
 *  cid: 
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.release = function(param) {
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
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "release: The cid is invalid";
		param["callback"](result);
		return;
	}

	var call = cloudICP.util.callStatusMgr.allCalls[param["cid"]];
	if (call && call["caller"] != cloudICP.userInfo["isdn"] && call.callState == cloudICP.util.callStatusMgr
		.RINGING) {
		result["rsp"] = "-4";
		result["desc"] = "release: The callee can't release a ringing call.";
		param["callback"](result);
		return;
	}

	// 停止提示音
	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) { 
		cloudICP.noplugin.closeRingtone(param["cid"]);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		if (!isEventMultiSubscribed("OnCallRelease")) {
			sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE,value:param["cid"]});
		}
	} else {
		var stopRingParam = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}}".format(
			parseInt(param["cid"])
		);
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(stopRingParam, true);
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

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"] + "/close/" + param["cid"];
	var requestParam = {};
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "DELETE",
		"url": url,
		"data": requestParam,
		"callback": function(data) {
			if (data["rsp"] == "1") {
				data["rsp"] = "0";
			}
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * transfer
 * @param {Object} param {
 *  to:,
 *  speaker:
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.transfer = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "transfer: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "transfer: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "transfer: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "transfer: The to is invalid";
		param["callback"](result);
		return;
	}

	if (!cloudICP.util.checkIsdn(param["speaker"])) {
		result["desc"] = "transfer: The speaker is invalid";
		param["callback"](result);
		return;
	}

	var requestParam = {
		"opt": "transfer",
		"to": param["to"],
		"speaker": param["speaker"]
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": function(data) {
			param["callback"](data);

			if (data["rsp"] != 0) {
				var retEvent = {
					"eventName": "OnTransferFailure",
					"rsp": "0"
				}
				cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnTransferFailure"].event = retEvent;
				sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"][
					"OnTransferFailure"]);
			}
		}
	}
	cloudICP.util.ajax(ajaxCfg);
}


/**
 * cancelTransfer
 * @param {Object} param {
 *  to:,
 *  speaker:
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.cancelTransfer = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "cancelTransfer: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "cancelTransfer: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "cancelTransfer: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "cancelTransfer: The to is invalid";
		param["callback"](result);
		return;
	}

	if (!cloudICP.util.checkIsdn(param["speaker"])) {
		result["desc"] = "cancelTransfer: The speaker is invalid";
		param["callback"](result);
		return;
	}

	var requestParam = {
		"opt": "transfercancel",
		"to": param["to"],
		"speaker": param["speaker"]
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];
	requestParam["reqId"] = tabPageId;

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
 * breakOff
 * @param {Object} param {
 *  to:,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.breakOff = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "breakOff: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "breakOff: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "breakOff: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "breakOff: The to is invalid";
		param["callback"](result);
		return;
	}

	var requestParam = {
		"opt": "P2P",
		"to": param["to"]
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"] + "/breakoff";
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": function(data) {
			param["callback"](data);

			if (data["rsp"] != 0) {
				var retEvent = {
					"eventName": "OnBreakOffFailure",
					"rsp": "0"
				}
				cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnBreakOffFailure"].event = retEvent;
                sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnBreakOffFailure"])
			}
		}
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * halfDial
 * @param {Object} param {
 *  to:,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.halfDial = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "halfDial: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "halfDial: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "halfDial: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "halfDial: The to is invalid";
		param["callback"](result);
		return;
	}

	var callStatusMgr = cloudICP.util.callStatusMgr;
	if (callStatusMgr.currentCallState == callStatusMgr.RINGING) {
		result["rsp"] = "-4";
		result["desc"] = "halfDial: There is a call is ringing."
		param["callback"](result);
		return;
	}


	if (callStatusMgr.numberOfCall[callStatusMgr.HALFVOICE] >= cloudICP.dispatch.voice.MAX_HALF_DIAL_NUM) {
		var cid = callStatusMgr.connectingCallMgr[callStatusMgr.HALFVOICE][0];
		var call = callStatusMgr.allCalls[cid];
		if (call["callee"] != param["to"] && call["caller"] != param["to"]) {
			result["rsp"] = "-5";
			result["desc"] = "halfDial: The number of halfDial is limited to " + cloudICP.dispatch.voice
				.MAX_HALF_DIAL_NUM;
			param["callback"](result);
			return;
		}
	}

	if (callStatusMgr.connectingCallMgr[callStatusMgr.VIDEO].length != 0 ||
		callStatusMgr.connectingCallMgr[callStatusMgr.DISCREET].length != 0 ||
		callStatusMgr.connectingCallMgr[callStatusMgr.HALFVOICE].length != 0 ||
		callStatusMgr.connectingCallMgr[callStatusMgr.VIDEOCONF].length != 0) {

		if (callStatusMgr.connectingCallMgr[callStatusMgr.HALFVOICE].length != 0) {
			var cid = callStatusMgr.connectingCallMgr[callStatusMgr.HALFVOICE][0];
			var call = callStatusMgr.allCalls[cid];
			if (call["callee"] != param["to"] && call["caller"] != param["to"]) {
				result["rsp"] = "-6";
				result["desc"] = "halfDial: The voice call is conflicted with other calls";
				param["callback"](result);
				return;
			}
		}
	}

	if (callStatusMgr.isAnyCallExisted()) {
		if (callStatusMgr.connectingCallMgr[callStatusMgr.HALFVOICE].length != 0) {
			var cid = callStatusMgr.connectingCallMgr[callStatusMgr.HALFVOICE][0];
			var call = callStatusMgr.allCalls[cid];
			if (call["callee"] != param["to"] && call["caller"] != param["to"]) {
				result["rsp"] = "-6";
				result["desc"] = "halfDial: The voice call is conflicted with other calls";
				param["callback"](result);
				return;
			}
		} else {
			result["rsp"] = "-6";
			result["desc"] = "halfDial: The voice call is conflicted with other calls";
			param["callback"](result);
			return;
		}
	}

	if (cloudICP.dispatch.group.isCurrentPtt["isPtt"]) {
		result["rsp"] = "-6";
		result["desc"] = "halfDial: The The voice call is conflicted with other calls.";
		param["callback"](result);
		return;
	}

	// 麦克风权限检查：denied 时通过 callback 提示(rsp:-9)，不阻断业务流程
	checkMicPermissionSafe('halfDial', param);

	var requestParam = {
		"opt": "halfDial",
		"to": param["to"]
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];
	requestParam["reqId"] = tabPageId;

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
 * releaseHalfDial
 * @param {Object} param {
 *  cid:,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.releaseHalfDial = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "releaseHalfDial: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "releaseHalfDial: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "releaseHalfDial: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "releaseHalfDial: The cid is invalid";
		param["callback"](result);
		return;
	}

	var requestParam = {
		"opt": "halfDialRelease",
		"cid": param["cid"]
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": function(data) {
			if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
				if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["capture"]) {
					let obj = _mediaWssMap.get(param["cid"]);
					obj["capture"].stop();
					obj["capture"] = null;
				}
			} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
				sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
					funcId: FUNCID_ENUM.STOPCAPTUREBYCID,
					value: param["cid"],
				});
			} else {
				// 关闭麦克风
				var mediaParam =
					"{\"description\":\"msp_mute_audio_channel\", \"cmd\": 65549, \"param\":{\"resID\": {0}, \"mute\":true}}"
					.format(
						parseInt(param["cid"])
					);
	
				cloudICP.dispatch.webSocket.sendDataToMediaSDK(mediaParam, true);
			}

			param["callback"](data)
		}
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * closeHalfDial
 * @param {Object} param {
 *  cid:,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.closeHalfDial = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "closeHalfDial: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "closeHalfDial: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "closeHalfDial: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "closeHalfDial: The cid is invalid";
		param["callback"](result);
		return;
	}

	var requestParam = {
		"opt": "close",
		"cid": param["cid"]
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": function(data) {
			param["callback"](data)
		}
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * discreetListen
 * @param {Object} param {
 *  opType :  start|stop
 *  to:,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.discreetListen = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "discreetListen: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "discreetListen: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "discreetListen: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if ("start" != param["opType"] && "stop" != param["opType"]) {
		result["opType"] = "discreetListen: opType is invalid";
		param["callback"](result);
		return;
	}

	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "discreetListen: The to is invalid";
		param["callback"](result);
		return;
	}

	// 麦克风权限检查：denied 时通过 callback 提示(rsp:-9)，不阻断业务流程
	checkMicPermissionSafe('discreetListen', param);

	var requestParam = {
		"opt": param["opType"],
		"to": param["to"]
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"] + "/discreetlisten";
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": function(data) {
			param["callback"](data);

			if (param["opType"] == "start") {
				if (data["rsp"] == 0) {
					var retEvent = {
						"eventName": "OnStartDiscreetlistenSuccess",
						"rsp": "0",
					}
					cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnStartDiscreetlistenSuccess"].event = retEvent;
					sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"][
						"OnStartDiscreetlistenSuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnStartDiscreetlistenFailure",
						"rsp": "0",
					}
					cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnStartDiscreetlistenFailure"].event = retEvent;
					sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"][
						"OnStartDiscreetlistenFailure"]);
				}
			} else {
				if (data["rsp"] == 0) {
					var retEvent = {
						"eventName": "OnStopDiscreetlistenSuccess",
						"rsp": "0",
					}
					cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnStopDiscreetlistenSuccess"].event = retEvent;
					sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"][
						"OnStopDiscreetlistenSuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnStopDiscreetlistenFailure",
						"rsp": "0",
					}
					cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnStopDiscreetlistenFailure"].event = retEvent;
					sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"][
						"OnStopDiscreetlistenFailure"]);
				}
			}
		}
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * ambienceListen
 * @param {Object} param {
 *  to:,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.ambienceListen = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "ambienceListen: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "ambienceListen: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "ambienceListen: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "ambienceListen: The to is invalid";
		param["callback"](result);
		return;
	}

	var callStatusMgr = cloudICP.util.callStatusMgr;
	if (callStatusMgr.currentCallState == callStatusMgr.RINGING) {
		result["rsp"] = "-4";
		result["desc"] = "ambienceListen: There is a call is ringing."
		param["callback"](result);
		return;
	}

	if (callStatusMgr.isAnyCallExisted()) {
		result["rsp"] = "-6";
		result["desc"] = "ambienceListen: The voice dial is conflicted with other calls";
		param["callback"](result);
		return;
	}

	var requestParam = {
		"to": param["to"]
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"] + "/ambiencelisten";
	requestParam["reqId"] = tabPageId;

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
 * dialout
 * @param {Object} param {
 *  to: 
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.dialout = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "dialout: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "dialout: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "dialout: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "dialout: The to is invalid";
		param["callback"](result);
		return;
	}

	var callStatusMgr = cloudICP.util.callStatusMgr;
	if (callStatusMgr.currentCallState == callStatusMgr.RINGING) {
		result["rsp"] = "-4";
		result["desc"] = "dialout: There is a call is ringing."
		param["callback"](result);
		return;
	}

	if (callStatusMgr.numberOfCall[callStatusMgr.VOICE] + callStatusMgr.numberOfCall[callStatusMgr.VOICECONF] >
		cloudICP.dispatch.voice.MAX_VOICE_NUM) {
		result["rsp"] = "-5";
		result["desc"] = "dialout: The number of voice call is limited to " + cloudICP.dispatch.voice.MAX_VOICE_NUM;
		param["callback"](result);
		return;
	}

	if (callStatusMgr.isAnyCallExisted()) {
		result["rsp"] = "-6";
		result["desc"] = "dialout: The voice dial is conflicted with other calls";
		param["callback"](result);
		return;
	}

	// 麦克风权限检查：denied 时通过 callback 提示(rsp:-9)，不阻断业务流程
	checkMicPermissionSafe('dialout', param);

	var requestParam = {
		"opt": "ticDial",
		"to": param["to"]
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "PUT",
		"url": url,
		"data": requestParam,
		"callback": param["callback"]
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * voiceBroadcast
 * @param {Object} param {
 *  to: 
 *  audioFile:
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.voiceBroadcast = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "dial: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || (undefined == param["audioFile"] && undefined == param["audioBase64"]) || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "dial: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "dial: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "dial: The to is invalid";
		param["callback"](result);
		return;
	}

	if (undefined != param["audioFile"] && !cloudICP.util.checkFileType(param["audioFile"],"wav")) {
        result["desc"] = "dial: The audioFile is invalid";
        param["callback"](result);
        return;
    }

	// 麦克风权限检查：denied 时通过 callback 提示(rsp:-9)，不阻断业务流程
	checkMicPermissionSafe('voiceBroadcast', param);

	var requestParam = {
		"opt": "ticDial",
		"to": param["to"]
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "PUT",
		"url": url,
		"data": requestParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	var callStatusMgr = cloudICP.util.callStatusMgr;
	callStatusMgr.saveBroadcastFile(param["to"], param["audioFile"], param["audioBase64"]);
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * releaseDialout
 * @param {Object} param {
 *  cid: 
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.releaseDialout = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "releaseDialout: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "releaseDialout: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "releaseDialout: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "releaseDialout: The cid is invalid";
		param["callback"](result);
		return;
	}

	var call = cloudICP.util.callStatusMgr.allCalls[param["cid"]];
	if (call && call["caller"] != cloudICP.userInfo["isdn"] && call.callState == cloudICP.util.callStatusMgr
		.RINGING) {
		result["rsp"] = "-4";
		result["desc"] = "releaseDialout: The callee can't release a ringing call.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"] + "/ticclose/" + param[
		"cid"];
	var requestParam = {};
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "DELETE",
		"url": url,
		"data": requestParam,
		"callback": function(data) {
			if (data["rsp"] == "1") {
				data["rsp"] = "0";
			}
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * intercept
 * @param {Object} param {
 *  to: 
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Voice.prototype.intercept = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "intercept: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "intercept: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "intercept: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["to"])) {
		result["desc"] = "intercept: The to is invalid";
		param["callback"](result);
		return;
	}

	var callStatusMgr = cloudICP.util.callStatusMgr;
	if (callStatusMgr.currentCallState == callStatusMgr.RINGING) {
		result["rsp"] = "-4";
		result["desc"] = "intercept: There is a call is ringing."
		param["callback"](result);
		return;
	}

	if (callStatusMgr.numberOfCall[callStatusMgr.VOICE] + callStatusMgr.numberOfCall[callStatusMgr.VOICECONF] >
		cloudICP.dispatch.voice.MAX_VOICE_NUM) {
		result["rsp"] = "-5";
		result["desc"] = "intercept: The number of voice call is limited to " + cloudICP.dispatch.voice
			.MAX_VOICE_NUM;
		param["callback"](result);
		return;
	}

	if (callStatusMgr.isAnyCallExisted()) {
		result["rsp"] = "-6";
		result["desc"] = "intercept: The voice dial is conflicted with other calls";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"] + "/breakin/" + param["to"];
	var requestParam = {};
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "PUT",
		"url": url,
		"data": requestParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * hold
 * @param {
 *  cid:
 *  callback:
 * }
 */
ICPSDK_Dispatch_Voice.prototype.hold = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "hold: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "hold: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "hold: The user does not logined";
		param["callback"](result);
		return;
	}
	//check param valid
	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "hold: The cid is invalid";
		param["callback"](result);
		return;
	}

	var call = cloudICP.util.callStatusMgr.allCalls[param["cid"]];
	if (!call) {
		result["rsp"] = "-4";
		result["desc"] = "hold: The call is not existed";
		param["callback"](result);
		return;
	} else if (call["callState"] != cloudICP.util.callStatusMgr.CONNECTING) {
		result["rsp"] = "-4";
		result["desc"] = "hold: The call is not existed";
		param["callback"](result);
		return;
	}

	var requestParam = {
		"opt": "hold",
		"param": {
			type: "0",
			cid: param["cid"]
		}
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];
	requestParam["param"]["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": function(data) {
			if (data["rsp"] == "0") {
				cloudICP.util.callStatusMgr.holdMgr.push(param["cid"]);
			}
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * unhold
 * @param {
 *  cid:
 *  callback:
 * }
 */
ICPSDK_Dispatch_Voice.prototype.unhold = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unhold: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unhold: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "unhold: The user does not logined";
		param["callback"](result);
		return;
	}
	//check param valid
	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "unhold: The cid is invalid";
		param["callback"](result);
		return;
	}

	var call = cloudICP.util.callStatusMgr.allCalls[param["cid"]];
	if (!call) {
		result["rsp"] = "-4";
		result["desc"] = "unhold: The call is not existed";
		param["callback"](result);
		return;
	} else if (call["callState"] != cloudICP.util.callStatusMgr.HOLD) {
		result["rsp"] = "-2";
		result["desc"] = "unhold: The cid is not holded";
		param["callback"](result);
		return;
	}

	var callStatusMgr = cloudICP.util.callStatusMgr;
	if (cloudICP.util.callStatusMgr.numberOfCall[callStatusMgr.VIDEO] + cloudICP.util.callStatusMgr.numberOfCall[
			callStatusMgr.VIDEOCONF] > 0) {
		result["rsp"] = "-7";
		result["desc"] = "unhold: There is a video existed";
		param["callback"](result);
		return;
	}

	var callStatusMgr = cloudICP.util.callStatusMgr;
	if (cloudICP.util.callStatusMgr.numberOfCall[callStatusMgr.DISCREET] + cloudICP.util.callStatusMgr.numberOfCall[
			callStatusMgr.HALFVOICE] > 0) {
		result["rsp"] = "-8";
		result["desc"] = "unhold: There is a discreet or halfdial existed";
		param["callback"](result);
		return;
	}

	var requestParam = {
		"opt": "unhold",
		"param": {
			type: "0",
			cid: param["cid"]
		}
	};

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];
	requestParam["param"]["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"data": requestParam,
		"callback": function(data) {
			if (data["rsp"] == "0") {
				cloudICP.util.callStatusMgr.holdMgr.push(param["cid"]);
			}
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};
/**
 * 语音识别
 * @param {Object} param {
 *  id: string,       // 语音识别唯一标识
 *  audio: string,    // base64编码的PCM音频
 *  seq: string,      // 语音分片的序号
 *  end: string,      // 是否为最后一片
 *  param: object,    // 可选参数
 *  callback: function // 结果回调
 * }
 */
ICPSDK_Dispatch_Voice.prototype.speech2Text = function(param) {
    cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
 
    if (param["value"] != undefined) {
        param = param.value;
    }
 
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "speech2Text: param is invalid"
        });
        return;
    }
 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "speech2Text: callback is not a function"
        });
        return;
    }

	var result = {
		"rsp": "-2",
		"desc": ""
	};
    if (!param["id"] || typeof param["id"] !== "string") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "speech2Text: id is invalid"
        });
        result["desc"] = "id is invalid";
        param["callback"](result);
        return;
    }
 
    if (!param["audio"] || typeof param["audio"] !== "string") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "speech2Text: audio is invalid"
        });
        result["desc"] = "audio is invalid";
        param["callback"](result);
        return;
    }

    if (!param["seq"] || typeof param["seq"] !== "string" || !cloudICP.util.isNumber(param["seq"])) {
        cloudICP.util.log(tabPageId, {"logLevel": "error", "logMsg": "speech2Text: seq is invalid"});
        result["desc"] = "seq is invalid";
        param["callback"](result);
        return;
    }
    if (!param["end"] || typeof param["end"] !== "string" || !cloudICP.util.isNumber(param["end"])) {
        cloudICP.util.log(tabPageId, {"logLevel": "error", "logMsg": "speech2Text: end is invalid"});
        result["desc"] = "end is invalid";
        param["callback"](result);
        return;
    }
    var seq = parseInt(param["seq"], 10);
    var end = parseInt(param["end"], 10);
	if (isNaN(seq) || isNaN(end)) {
        cloudICP.util.log(tabPageId, {"logLevel": "error", "logMsg": "speech2Text: seq or end isNaN"});
        result["desc"] = "parseInt seq or end is isNaN";
        param["callback"](result);
        return;
    }

	// 构建请求参数
	var requestParam = {
		"voice_format": (function () {
			var formatStr = param && typeof param["format"] === 'string' ? param["format"].trim() : '';
			var formatInt = parseInt(formatStr, 10);
			if (isNaN(formatInt)) {
				if (typeof logger !== 'undefined') {
					logger.warn(`[requestParam] format error: ${param["format"]}，use 1 (PCM)`);
				}
				formatInt = 1; // 兜底默认值
			}
			return formatInt;
		})(),
		"seq": seq,
		"end": end,
		"voice_id": param["id"],
		"voice_data": param["audio"]
	};
	if (param["param"]) {
		if (param["param"]["filterDirty"] !== undefined) {
			requestParam["filter_dirty"] = param["param"]["filterDirty"];
		}
		if (param["param"]["filterModal"] !== undefined) {
			requestParam["filter_modal"] = param["param"]["filterModal"];
		}
		if (param["param"]["filterPunc"] !== undefined) {
			requestParam["filter_punc"] = param["param"]["filterPunc"];
		}
		if (param["param"]["convertNumMode"] !== undefined) {
			requestParam["convert_num_mode"] = param["param"]["convertNumMode"];
		}
		if (param["param"]["wordInfo"] !== undefined) {
			requestParam["word_info"] = param["param"]["wordInfo"];
		}
		if (param["param"]["customizationId"] !== undefined) {
			requestParam["customization_id"] = param["param"]["customizationId"];
		}
	}

    // 构建URL
    var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"] + "/speech2text";
    // 发送请求
    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "data": requestParam,
        "callback": function(data) {
            param["callback"](data);
        }
    };
 
    cloudICP.util.ajax(ajaxCfg);
};