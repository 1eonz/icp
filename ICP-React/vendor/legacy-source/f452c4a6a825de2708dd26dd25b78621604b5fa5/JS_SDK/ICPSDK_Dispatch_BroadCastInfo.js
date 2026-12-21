function ICPSDK_Dispatch_BroadCastInfo() {

};

/**
 * startBroadCast
 * @param {
 *  "text" :
 *  "toNumber" :
 *  callback :
 * }
 */
 ICPSDK_Dispatch_BroadCastInfo.prototype.startBroadCast = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "startBroadCast: param is invalid" });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "startBroadCast: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "startBroadCast: The user does not logined";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "startBroadCast",
        "to" : "1",
        "param": {
            "text" : param["text"],
            "toNumber" : param["toNumber"]
        }
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/broadcastInfo/" + cloudICP.userInfo["isdn"] + "/start";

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
 * stopBroadCast
 * @param {
 *  "callGroup" :
 *  callback :
 * }
 */
 ICPSDK_Dispatch_BroadCastInfo.prototype.stopBroadCast = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "stopBroadCast: param is invalid" });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "stopBroadCast: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "stopBroadCast: The user does not logined";
        param["callback"](result);
        return;
    }
    
    var requestParam = {
        "opt": "stopBroadCast",
        "to" : "1",
        "param": {
            "callGroup" : param["callGroup"]
        }
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/broadcastInfo/" + cloudICP.userInfo["isdn"] + "/stop";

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
 * getBroadCastList
 * @param {
 *  callback :
 * }
 */
 ICPSDK_Dispatch_BroadCastInfo.prototype.getBroadCastList = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "getBroadCastList: param is invalid" });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "getBroadCastList: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "getBroadCastList: The user does not logined";
        param["callback"](result);
        return;
    }

    var url = cloudICP.getSdkServerUrl() + "/v1/broadcastInfo/" + cloudICP.userInfo["isdn"] + "/getInfo";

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