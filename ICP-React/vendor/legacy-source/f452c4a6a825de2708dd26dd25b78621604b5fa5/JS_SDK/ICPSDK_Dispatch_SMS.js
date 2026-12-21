function ICPSDK_Dispatch_Sms() {
	this.MAX_MESSAGE_CONTENT = 10000;
	this.MAX_DEST_COUNT = 200;

	this.lastSendTime = 0;
	this.MAX_AUDIOCONTENT_LENGTH = 633 * 1024;
};

/**
 * sendDispSMS() send short message
 * @param {Object} param {
 *  "dest": ,
 *  "content": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Sms.prototype.sendDispSMS = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"sendDispSMS": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"sendDispSMS": "callback is not a function"
		});
		return;
	}

	var sendDispSMSParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	var oldTime = this.lastSendTime;
	this.lastSendTime = new Date().getTime();

	if (this.lastSendTime - oldTime <= 1000) {
		result["rsp"] = "-4";
		result["desc"] = "sendDispSMS: The interval of sending message should be larger than 1 second.";
		param["callback"](result);
		return;
	}

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "sendDispSMS: User not logged.";
		param["callback"](result);
		return;
	}

	if (!param["content"]) {
		result["rsp"] = "-2";
		result["desc"] = "sendDispSMS: content is invalid.";
		param["callback"](result);
		return;
	} else {
		var clength = 0;
		for (var index = 0; index < param["content"].length; index++) {
			if (encodeURI(param["content"][index]).length > 1) {
				clength += 3;
			} else {
				clength += 1;
			}
		}

		if (clength > this.MAX_MESSAGE_CONTENT) {
			result["rsp"] = "-2";
			result["desc"] = "sendDispSMS: content is invalid.";
			param["callback"](result);
			return;
		}
	}

	if ((!param["dest"]) || cloudICP.util.includes(param["dest"], " ") || !(/^(([1-9]+[0-9]*)+;)*(([1-9]+[0-9]*)+)$/
			.test(param["dest"]))) {
		result["rsp"] = "-2";
		result["desc"] = "sendDispSMS: dest is invalid.";
		param["callback"](result);
		return;
	}

	if (param["dest"].split(";").length > this.MAX_DEST_COUNT) {
		result["rsp"] = "-2";
		result["desc"] = "sendDispSMS: dest is invalid.";
		param["callback"](result);
		return;
	}

	sendDispSMSParam["param"] = {};
	sendDispSMSParam["param"]["msgid"] = "";
	sendDispSMSParam["param"]["content"] = param["content"];
	sendDispSMSParam["param"]["dest"] = param["dest"];
	sendDispSMSParam["param"]["locationshare"] = param["locationshare"];
	if (undefined != param["msgid"]) {
		sendDispSMSParam["param"]["msgid"] = param["msgid"];
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/sds/" + cloudICP.userInfo["isdn"] + "/sms";
	sendDispSMSParam["param"]["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(sendDispSMSParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": sendDispSMSParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * sendDispMMS() send multi media message
 * @param {Object} param {
 *  "dest": [
 *   {
 *     "isdn": "",
 *     "msgid": "",
 *   }
 *  ],
 *  "content": ,
 *  "attach": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Sms.prototype.sendDispMMS = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"sendDispMMS": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"sendDispMMS": "callback is not a function"
		});
		return;
	}

	var sendDispMMSParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "sendDispMMS: User not logged.";
		param["callback"](result);
		return;
	}

	if (!(param["dest"] && Array.isArray(param["dest"])) || param["dest"].length > this.MAX_DEST_COUNT || param[
			"dest"].length <= 0) {
		result["rsp"] = "-2";
		result["desc"] = "sendDispMMS: dest is invalid";
		param["callback"](result);
		return;
	}

	var dests = param["dest"];
	for (var item = 0; item < dests.length; item++) {
		if (!cloudICP.util.isNumber(dests[item]["msgid"])) {
			result["rsp"] = "-2";
			result["desc"] = "sendDispMMS: msgid is invalid";
			param["callback"](result);
			return;
		}
	}

	if (undefined != param["audioinfo"]) {
		if (!cloudICP.util.isNumber(param["audioinfo"])) {
			result["rsp"] = "-2";
			result["desc"] = "sendDispMMS: audioinfo is invalid";
			param["callback"](result);
			return;
		} else if ("" == param["audiocontent"]) {
			result["rsp"] = "-2";
			result["desc"] = "sendDispMMS: audioinfo is valid, audiocontent is invalid";
			param["callback"](result);
			return;
		}
	}
	if (undefined != param["audiocontent"]) {
		if ("" == param["audiocontent"]) {
			result["rsp"] = "-2";
			result["desc"] = "sendDispMMS: audiocontent is invalid";
			param["callback"](result);
			return;
		} else if (!param["audiocontent"]) {
			result["rsp"] = "-2";
			result["desc"] = "sendDispMMS: audiocontent is valid, audioinfo is invalid";
			param["callback"](result);
			return;
		}
	}

	sendDispMMSParam["param"] = {};
	sendDispMMSParam["param"]["msgid"] = "";
	sendDispMMSParam["param"]["dest"] = "";

	if (undefined !=param["attach"]) {
		sendDispMMSParam["param"]["attach"] = param["attach"];
	}

	if (undefined !=param["attach_thumb"]) {
		sendDispMMSParam["param"]["attach_thumb"] = param["attach_thumb"];
	}

	if (undefined !=param["original_image"]) {
		sendDispMMSParam["param"]["original_image"] = param["original_image"];
	}

	var length = param["dest"].length;
	for (var i = 0; i < length; i++) {
		var user = param["dest"][i];

		if (!cloudICP.util.checkIsdn(user["isdn"])) {
			result["rsp"] = "-2";
			result["desc"] = "sendDispMMS: isdn is invalid";
			param["callback"](result);
			return;
		}

		if (user["msgid"] == undefined || !user["msgid"]) {
			result["rsp"] = "-2";
			result["desc"] = "sendDispMMS: msgid is invalid";
			param["callback"](result);
			return;
		}

		if (i == length - 1) {
			sendDispMMSParam["param"]["msgid"] += user["msgid"];
			sendDispMMSParam["param"]["dest"] += user["isdn"];
		} else {
			sendDispMMSParam["param"]["msgid"] += user["msgid"] + ";";
			sendDispMMSParam["param"]["dest"] += user["isdn"] + ";";
		}
	}

	if (param["audiocontent"] || param["audioinfo"]) {
		if (param["audiocontent"] && param["audioinfo"]) {
			sendDispMMSParam["param"]["audiocontent"] = param["audiocontent"];
			sendDispMMSParam["param"]["audioinfo"] = param["audioinfo"];
		}
		else {
			result["rsp"] = "-2";
			result["desc"] = "sendDispMMS: audio msg must has audiocontent and audioinfo";
			param["callback"](result);
			return;
		}

		if (param["audiocontent"].length > this.MAX_AUDIOCONTENT_LENGTH) {
			result["rsp"] = "-2";
			result["desc"] = "sendDispMMS: audio msg audiocontent more than max length";
			param["callback"](result);
			return;
		} 
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/sds/" + cloudICP.userInfo["isdn"] + "/mms";
	sendDispMMSParam["param"]["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(sendDispMMSParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": sendDispMMSParam,
		"callback": function(data) {

			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
};

/**
 * checkSmsAckItem() 校验回执参数对象
 * @param {Object} item {"msgid": string必选, "state": "receive"|"read", "replyTo": string必选}
 * @return {boolean} true-合法
 */
ICPSDK_Dispatch_Sms.prototype.checkSmsAckItem = function(item) {
	return item != null && typeof item == "object"
		&& item["msgid"] != undefined && typeof item["msgid"] == "string" && "" != item["msgid"]
		&& item["state"] != undefined && typeof item["state"] == "string"
		&& ("receive" == item["state"] || "read" == item["state"])
		&& item["replyTo"] != undefined && typeof item["replyTo"] == "string" && "" != item["replyTo"];
}

/**
 * smsACK() 短彩信回执
 * @param {Object} param {
 *  "msgid": string 必选 短彩信消息ID
 *  "state": string 必选 短彩信阅读状态 receive/read
 *  "replyTo": string 必选 回执目标
 *  "callback": function
 * }
 */
ICPSDK_Dispatch_Sms.prototype.smsACK = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"smsACK": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"smsACK": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "smsACK: User not logged.";
		param["callback"](result);
		return;
	}

	if (!this.checkSmsAckItem(param)) {
		result["rsp"] = "-2";
		result["desc"] = "smsACK: param is invalid. msgid(string, required), state(receive|read, required), replyTo(string, required).";
		param["callback"](result);
		return;
	}

	var smsACKParam = {};
	smsACKParam["param"] = {};
	smsACKParam["param"]["msgid"] = param["msgid"];
	smsACKParam["param"]["replyTo"] = param["replyTo"];
	smsACKParam["param"]["state"] = param["state"];

	var url = cloudICP.getSdkServerUrl() + "/v1/sds/" + cloudICP.userInfo["isdn"] + "/smsACK";

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(smsACKParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": smsACKParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * batchsmsACK() 批量短彩信回执
 * @param {Object} param {
 *  "acklist": [{msgid, state, replyTo}, ...] 必选 回执列表，元素内replyTo必选
 *  "callback": function
 * }
 */
ICPSDK_Dispatch_Sms.prototype.batchsmsACK = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"batchsmsACK": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"batchsmsACK": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "batchsmsACK: User not logged.";
		param["callback"](result);
		return;
	}

	if (!Array.isArray(param["acklist"]) || param["acklist"].length <= 0) {
		result["rsp"] = "-2";
		result["desc"] = "batchsmsACK: acklist must be a non-empty array.";
		param["callback"](result);
		return;
	}

	for (var i = 0; i < param["acklist"].length; i++) {
		if (!this.checkSmsAckItem(param["acklist"][i])) {
			result["rsp"] = "-2";
			result["desc"] = "batchsmsACK: acklist[" + i + "] is invalid. msgid(string, required), state(receive|read, required), replyTo(string, required).";
			param["callback"](result);
			return;
		}
	}

	var batchsmsACKParam = {};
	batchsmsACKParam["param"] = param["acklist"];

	var url = cloudICP.getSdkServerUrl() + "/v1/sds/" + cloudICP.userInfo["isdn"] + "/batchsmsACK";

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(batchsmsACKParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": batchsmsACKParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}
