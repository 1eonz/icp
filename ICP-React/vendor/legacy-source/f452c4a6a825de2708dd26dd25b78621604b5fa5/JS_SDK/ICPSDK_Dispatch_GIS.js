function ICPSDK_Dispatch_GIS() {
	this.MAX_SUB_LIST = 200;
	this.MAX_ERPRIED_TIME = 120;

	this.MAX_SUB_NUMBER = 8000;

	// 保持订阅参数
	this.DEFAULT_EXPIRE_TIME = "90";
	this.INTERVAL_TIME = 3000000;

	this.subList = [];

	var me = this;

	// 由于gis订阅过期后不会立马刷新，经过讨论决定通过重复订阅的方式，将之保持订阅，直到被取消订阅
	setInterval(function() {
		var uelist = []
		for (var index = 0; index < me.subList.length; index++) {
			if (uelist.length < 190) {
				uelist.push({
					"isdn": me.subList[index]
				});
			} else {
				me.subscribeGIS({
					"uelist": uelist,
					"callback": function() {}
				});

				uelist = [];
			}
		}

		if (uelist.length != 0) {
			me.subscribeGIS({
				"uelist": uelist,
				"callback": function() {}
			});

			uelist = [];
		}
	}, me.INTERVAL_TIME);
};

/**
 * subscribeGIS
 * @param {
 *  uelist :
 *  callback :
 * }
 */
ICPSDK_Dispatch_GIS.prototype.subscribeGIS = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "subscribeGIS: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "subscribeGIS: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "subscribeGIS: The user does not logined";
		param["callback"](result);
		return;
	}
	//check param valid
	result["rsp"] = "-2";
	var requestParam = {};
	if (!(param["uelist"] && Array.isArray(param["uelist"]) && param["uelist"].length > 0 && param["uelist"]
			.length <= this.MAX_SUB_LIST)) {
		result["desc"] = "subscribeGIS: uelist is invalid";
		param["callback"](result);
		return;
	}

	var length = param["uelist"].length;

	if (length + this.subList.length > this.MAX_SUB_NUMBER) {
		result["rsp"] = "-4";
		result["desc"] = "subscribeGIS: The number of usbscribe user is limited to " + this.MAX_SUB_NUMBER;
		param["callback"](result);
		return;
	}

	for (var i = 0; i < length; i++) {
		var user = param["uelist"][i];
		if (!cloudICP.util.checkIsdn(user["isdn"])) {
			result["desc"] = "subscribeGIS: isdn is invalid";
			param["callback"](result);
			return;
		}
	}

	requestParam["expiredtime"] = this.DEFAULT_EXPIRE_TIME;
	requestParam["uelist"] = param["uelist"];
	requestParam["reqId"] = tabPageId;

	var url = cloudICP.getSdkServerUrl() + "/v1/gis/" + cloudICP.userInfo["isdn"] + "/sub";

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
		}
	}
	cloudICP.util.ajax(ajaxCfg);

}

/**
 * unsubscribeGIS
 * @param {
 *  uelist :
 *  callback :
 * }
 */
ICPSDK_Dispatch_GIS.prototype.unsubscribeGIS = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unsubscribeGIS: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unsubscribeGIS: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "unsubscribeGIS: The user does not logined";
		param["callback"](result);
		return;
	}
	//check param valid
	result["rsp"] = "-2";
	var requestParam = {};
	if (!(param["uelist"] && Array.isArray(param["uelist"]) && param["uelist"].length > 0 && param["uelist"]
			.length <= this.MAX_SUB_LIST)) {
		result["desc"] = "unsubscribeGIS: uelist is invalid";
		param["callback"](result);
		return;
	}

	var length = param["uelist"].length;
	for (var i = 0; i < length; i++) {
		var user = param["uelist"][i];
		if (!cloudICP.util.checkIsdn(user["isdn"])) {
			result["desc"] = "unsubscribeGIS: isdn is invalid";
			param["callback"](result);
			return;
		}
	}

	requestParam["uelist"] = param["uelist"];
	requestParam["reqId"] = tabPageId;

	var url = cloudICP.getSdkServerUrl() + "/v1/gis/" + cloudICP.userInfo["isdn"] + "/unsub";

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
 * query GIS SubList
 * @param {
 *  callback :
 * }
 */
ICPSDK_Dispatch_GIS.prototype.queryGISSubList = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryGISSubList: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryGISSubList: allback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryGISSubList: The user does not logined";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/gis/" + cloudICP.userInfo["isdn"] + "/sublist" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"callback": param["callback"]
	}
	cloudICP.util.ajax(ajaxCfg);
};
