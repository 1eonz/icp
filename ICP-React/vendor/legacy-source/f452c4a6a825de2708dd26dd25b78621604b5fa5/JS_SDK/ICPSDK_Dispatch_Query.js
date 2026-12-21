function ICPSDK_Dispatch_Query() {};
var PAGE_QUERY_LIMIT_MAX = 5000;
/**
 * queryTalkingGroup() query talking group
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryTalkingGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryTalkingGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryTalkingGroup": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryTalkingGroup: User not logged.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/group/-1" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryTalkingGroupV1() query talking group
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryTalkingGroupV1 = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryTalkingGroupV1": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryTalkingGroupV1": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryTalkingGroupV1: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";

	if (undefined == param["offset"]) {
		param["offset"] = "0";
	}

	if (undefined == param["limit"]) {
		param["limit"] = "1000";
	}
	
	if (!(cloudICP.util.isNumber(param["category"])) ) {
        param["category"] = "10";  
    }

	if (!(cloudICP.util.isNumber(param["offset"]))) {
		result["desc"] = "queryTalkingGroupV1: offset invalid.";
		param["callback"](result);
		return;
	}

	if (!(cloudICP.util.isNumber(param["limit"])) || param["limit"] > PAGE_QUERY_LIMIT_MAX) {
		result["desc"] = "queryTalkingGroupV1: limit invalid.";
		param["callback"](result);
		return;
	}

	let onlyln = "";
	if ((undefined != param["onlyln"]) && param["onlyln"] != "") {
		if (param["onlyln"] == "true") {
			onlyln = "true";
		} else {
			onlyln = "false";
		}
	} else {
		onlyln = "false";
	}

	var url = cloudICP.getSdkServerUrl() + "/v2/" + cloudICP.userInfo["isdn"] + "/group?offset={0}&limit={1}&reqId={2}&category={3}&onlyln={4}"
		.format(param["offset"], param["limit"], tabPageId, param["category"], onlyln);

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true, 
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

ICPSDK_Dispatch_Query.prototype.querySubNetRange = function(param) {
    cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"querySubNetRange": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"querySubNetRange": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "querySubNetRange: User not logged.";
		param["callback"](result);
		return;
	}
	
	if (undefined == param["name"]) {
        param["name"] = "";
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/subnetrange" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": param,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}
/**
 * queryTalkingGroupMembers() query talking group members
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryTalkingGroupMembers = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryTalkingGroupMembers": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryTalkingGroupMembers": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryTalkingGroupMembers: User not logged.";
		param["callback"](result);
		return;
	};

	result["rsp"] = "-2";
	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["desc"] = "queryTalkingGroupMembers: grpid is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/" + param["grpid"] + "/groupmember/-1" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryTalkingGroupMembersV1() query talking group members
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryTalkingGroupMembersV1 = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryTalkingGroupMembersV1": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryTalkingGroupMembersV1": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryTalkingGroupMembersV1: User not logged.";
		param["callback"](result);
		return;
	};

	result["rsp"] = "-2";
	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["desc"] = "queryTalkingGroupMembersV1: grpid is invalid.";
		param["callback"](result);
		return;
	}

	if (undefined == param["offset"]) {
		param["offset"] = "0";
	}

	if (undefined == param["limit"]) {
		param["limit"] = "1000";
	}

	if (!(cloudICP.util.isNumber(param["offset"]))) {
		result["desc"] = "queryTalkingGroupMembersV1: offset is invalid.";
		param["callback"](result);
		return;
	}

	if (!(cloudICP.util.isNumber(param["limit"])) || param["limit"] > PAGE_QUERY_LIMIT_MAX) {
		result["desc"] = "queryTalkingGroupMembersV1: limit is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v2/" + cloudICP.userInfo["isdn"] +
		"/groupmember?number={0}&offset={1}&limit={2}&reqId={3}".format(
			param["grpid"], param["offset"], param["limit"], tabPageId);

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryDynamicGroupMembers() query talking group members
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryDynamicGroupMembers = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryDynamicGroupMembers": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryDynamicGroupMembers": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryDynamicGroupMembers: User not logged.";
		param["callback"](result);
		return;
	};

	result["rsp"] = "-2";
	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["desc"] = "queryDynamicGroupMembers: grpid is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/" + param["grpid"] +
		"/dynamicgroupmember/-1" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}


/**
 * queryDynamicGroup() query dynamic group
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryDynamicGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryDynamicGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryDynamicGroup": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryDynamicGroup: User not logged.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/dynamicgroup/-1" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			if (undefined != data["list"] && data["list"] != null) {
				var index = 0;
				for (var index = 0; index < data["list"].length; index++) {
					if (undefined != data["list"][index]["speakerfixed"]) {
						delete data["list"][index]["speakerfixed"];
					}
				}
			}

			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryStaticGroup() query static group
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryStaticGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryStaticGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryStaticGroup": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryStaticGroup: User not logged.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/staticgroup/-1" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryStaticGroupV1() query static group
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryStaticGroupV1 = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryStaticGroupV1": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryStaticGroupV1": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryStaticGroupV1: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";

	if (undefined == param["offset"]) {
		param["offset"] = "0";
	}

	if (undefined == param["limit"]) {
		param["limit"] = "1000";
	}

	if (!(cloudICP.util.isNumber(param["offset"]))) {
		result["desc"] = "queryStaticGroupV1: offset invalid.";
		param["callback"](result);
		return;
	}

	if (!(cloudICP.util.isNumber(param["limit"])) || param["limit"] > PAGE_QUERY_LIMIT_MAX ) {
		result["desc"] = "queryStaticGroupV1: limit invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v2/" + cloudICP.userInfo["isdn"] + "/staticgroup?offset={0}&limit={1}&reqId={2}"
		.format(
			param["offset"], param["limit"], tabPageId);

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryPatchGroup() query patch group
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryPatchGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryPatchGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryPatchGroup": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryPatchGroup: User not logged.";
		param["callback"](result);
		return;
	}

    //check option param : queryId
    if (undefined !== param["queryId"])
    {
        result["rsp"] = "-2";
        if (typeof param["queryId"] !== "string")
        {
            result["desc"] = "queryPatchGroup: queryId is not string";
            param["callback"](result);
            return;
        }
        // -1:查询所有信息
        if (param["queryId"] != "-1" && !(cloudICP.util.isNumber(param["queryId"]) && cloudICP.util.checkIsdn(param["queryId"]))) {
            result["desc"] = "queryPatchGroup: queryId is invalid";
            param["callback"](result);
            return;
        }
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/patchgroup/-1" + "?reqId=" + tabPageId;
    if (undefined !== param["queryId"])
    {
        url += "&queryId=" + param["queryId"];
    }

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryPatchGroupMembers() query patch group members
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryPatchGroupMembers = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryPatchGroupMembers": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryPatchGroupMembers": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryPatchGroupMembers: User not logged.";
		param["callback"](result);
		return;
	};

	if (param["grpid"] === "" || param["grpid"] === "0") {
		param["grpid"] = "0";
	} else {
		if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
				.MIN_DYNAMICGROUP_ID &&
				parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
			result["desc"] = "queryPatchGroupMembers: grpid is invalid.";
			result["rsp"] = "-2";
			param["callback"](result);
			return;
		}
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/" + param["grpid"] +
		"/patchgroupmember/-1" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryUserList() query user
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryUserList = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryUserList": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryUserList": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryUserList: User not logged.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/user/-1" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryUserListV1() query user
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryUserListV1 = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryUserListV1": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryUserListV1": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryUserListV1: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";

	if (undefined == param["offset"]) {
		param["offset"] = "0";
	}

	if (undefined == param["limit"]) {
		param["limit"] = "1000";
	}
	
	if ( !(cloudICP.util.isNumber(param["category"])) ) {
        param["category"] = "-1";
    }

	if (!(cloudICP.util.isNumber(param["offset"]))) {
		result["desc"] = "queryUserListV1: offset invalid.";
		param["callback"](result);
		return;
	}

	if (!(cloudICP.util.isNumber(param["limit"])) || param["limit"] > PAGE_QUERY_LIMIT_MAX) {
		result["desc"] = "queryUserListV1: limit invalid.";
		param["callback"](result);
		return;
	}
	let departmentId = "";
	if ((undefined != param["departmentid"]) && param["departmentid"] != "") {
		if (!(cloudICP.util.isNumber(param["departmentid"]))|| param["departmentid"].length > 18) {
			result["desc"] = "queryUserListV1: departmentid invalid.";
			param["callback"](result);
			return;
		} else {
			departmentId = param["departmentid"];
		}
	} 

	var url = cloudICP.getSdkServerUrl() + "/v2/" + cloudICP.userInfo["isdn"] + "/user?offset={0}&limit={1}&reqId={2}&category={3}&departmentid={4}".format(
		param["offset"], param["limit"], tabPageId, param["category"], departmentId);

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryAddressBookExt() query addressBookExt
 * @param {Object} param {
 *  "callback": ,
 * }
 */
 
ICPSDK_Dispatch_Query.prototype.queryAddressBookExt = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryAddressBookExt": "param is invalid"
		});
		return;
	}
 
	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryAddressBookExt": "callback is not a function"
		});
		return;
	}
 
	var result = {
		"rsp": "-3",
		"desc": ""
	};
 
	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryAddressBookExt: User not logged.";
		param["callback"](result);
		return;
	}
 
	result["rsp"] = "-2";
 
	if (undefined == param["offset"]) {
		param["offset"] = "0";
	}
 
	if (undefined == param["limit"]) {
		param["limit"] = "1000";
	}
	
	if (!(cloudICP.util.isNumber(param["offset"]))) {
		result["desc"] = "queryAddressBookExt: offset invalid.";
		param["callback"](result);
		return;
	}
 
	if (!(cloudICP.util.isNumber(param["limit"])) || param["limit"] > PAGE_QUERY_LIMIT_MAX) {
		result["desc"] = "queryAddressBookExt: limit invalid.";
		param["callback"](result);
		return;
	}

	let departmentId = "";
	if ((undefined != param["departmentid"]) && param["departmentid"] != "") {
		if (!(cloudICP.util.isNumber(param["departmentid"]))|| param["departmentid"].length > 18) {
			result["desc"] = "queryUserListV1: departmentid invalid.";
			param["callback"](result);
			return;
		} else {
			departmentId = param["departmentid"];
		}
	} 
 
	var url = cloudICP.getSdkServerUrl() + "/v2/" + cloudICP.userInfo["isdn"] + "/addressbook?offset={0}&limit={1}&reqId={2}&departmentid={3}".format(
		param["offset"], param["limit"], tabPageId, departmentId);
 
	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}
 
	cloudICP.util.ajax(ajaxCfg);
}

ICPSDK_Dispatch_Query.prototype.queryFuzzUserExt = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryFuzzUserExt": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryFuzzUserExt": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryRecord: User not logged.";
		param["callback"](result);
		return;
	}

    const url = 'https://sdkserver.cloudicp.huawei.com:8002/tis/addressbook/1.0/contacts';
	const requestBody = `<Conditions>
	<SearchConditions>
		<SearchCondition>${param["searchCondition"]}</SearchCondition>
	</SearchConditions>
	</Conditions>`;

    fetch(url, {
        method: 'POST',
        headers: {
            'X-HTTP-Method-Override': 'GET',
            'Content-Type': 'application/xml',
            'aasToken': 'sdhj'
        },
        body: requestBody
    })
    .then(response => {
        if (!response.ok) {
			result["rsp"] = "-4";
			result["desc"] = "status message error.";
			param["callback"](result);
			return;
        }
        return response.text();
    })
    .then(data => {
        // const parser = new DOMParser();
        // const xmlDoc = parser.parseFromString(data, "text/xml");
        // const json = cloudICP.util.xmlToJson(xmlDoc.documentElement);
		// param["callback"](json);

		result["rsp"] = "0";
		result["desc"] = "success";
		result["xml"] = data;
		param["callback"](result);
    })
}

/**
 * queryCameras() query cameras
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryCameras = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCameras": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCameras": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryCameras: User not logged.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/camera/-1" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

ICPSDK_Dispatch_Query.prototype.queryCamerasV1 = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;

	if (param["value"]) {
		var param = param["value"];
	}

    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "queryCamerasV1": "param is invalid" });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "queryCamerasV1": "callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryCamerasV1: User not logged.";
        param["callback"](result);
        return;
    }
	
	result["rsp"] = "-2";

	if (undefined == param["offset"]) {
		param["offset"] = "0";
	}

	if (undefined == param["limit"]) {
		param["limit"] = "1000";
	}

    if ( !(cloudICP.util.isNumber(param["offset"])) ) {
        result["desc"] = "queryCamerasV1: offset invalid.";
		param["callback"](result);
		return;
    }
    
    if ( !(cloudICP.util.isNumber(param["limit"])) || param["limit"] > PAGE_QUERY_LIMIT_MAX) {
        result["desc"] = "queryCamerasV1: limit invalid.";
		param["callback"](result);
		return;
    }

    var url = cloudICP.getSdkServerUrl() + "/v2/" + cloudICP.userInfo["isdn"] + "/camera?offset={0}&limit={1}&reqId={2}".format(
        param["offset"], param["limit"], tabPageId);

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

    var ajaxCfg = {
        "type": "GET",
        "url": url,
        "async": true,
        "data": null,
        "callback": function(data) {
            param["callback"](data);
        }
    }

    cloudICP.util.ajax(ajaxCfg);
}

/**
 * query cameras at a specified level.
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.querySpecifiedLevelCamera = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"querySpecifiedLevelCamera": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"querySpecifiedLevelCamera": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "querySpecifiedLevelCamera: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!(cloudICP.util.isNumber(param["levelnumber"]))) {
		result["desc"] = "querySpecifiedLevelCamera: levelnumber is invalid.";
		param["callback"](result);
		return;
	}

	if (undefined == param["offset"]) {
		param["offset"] = "0";
	}

	if (!(cloudICP.util.isNumber(param["offset"]))) {
		result["desc"] += " querySpecifiedLevelCamera: offset is invalid";
		param["callback"](result);
		return;
	}

	if (undefined == param["limit"]) {
		param["limit"] = "1000";
	}

	if (!(cloudICP.util.isNumber(param["limit"]))) {
		result["desc"] += " querySpecifiedLevelCamera: limit is invalid";
		param["callback"](result);
		return;
	} else {
		var iLimit = parseInt(param["limit"]);
		if (1 > iLimit || 5000 < iLimit) {
			result["desc"] += " querySpecifiedLevelCamera: limit not in [1,5000]";
			param["callback"](result);
			return;
		}
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] +
		"/querylevelcameras";

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": true,
		"data": param,
		"callback": function(data) {
			data["desc"] += result["desc"];
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
}


/**
 * queryDecoder() query decoder
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryDecoder = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryDecoder": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryDecoder": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryDecoder: User not logged.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/decoder/-1" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryDepartmentList() query department list
 * @param {Object} param {
 *  "callback": ,
 *  "Thirdid": (optional),
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryDepartmentList = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryDepartmentList": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryDepartmentList": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryDepartmentList: User not logged.";
		param["callback"](result);
		return;
	}
	
	if (undefined == param["name"]) {
        param["name"] = "";
    }

	if (undefined == param["Thirdid"]) {
        param["Thirdid"] = "";
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/department" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": param,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryCameraLevel() query camera level
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryCameraLevel = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCameraLevel": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCameraLevel": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryCameraLevel: User not logged.";
		param["callback"](result);
		return;
	}
	
	if (undefined == param["name"]) {
        param["name"] = "";
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/cameralevel" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": param,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryCameraLevelPermission() query camera level permission
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryCameraLevelPermission = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCameraLevelPermission": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCameraLevelPermission": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryCameraLevelPermission: User not logged.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/cameralevelpermission/-1" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryTalkingGroupInfo() query talking group info
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryTalkingGroupInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryTalkingGroupInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryTalkingGroupInfo": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryTalkingGroupInfo: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["desc"] = "queryTalkingGroupInfo: grpid is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/queryattribute/" + cloudICP.userInfo["isdn"] + "/group/" + param["grpid"] + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryPatchGroupInfo() query patch group info
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryPatchGroupInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryPatchGroupInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryPatchGroupInfo": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryPatchGroupInfo: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["desc"] = "queryPatchGroupInfo: grpid is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/queryattribute/" + cloudICP.userInfo["isdn"] + "/patchgroup/" + param["grpid"] + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryTalkingGroupPatchedInfo() query patched info
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryTalkingGroupPatchedInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryTalkingGroupPatchedInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryTalkingGroupPatchedInfo": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryTalkingGroupPatchedInfo: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["desc"] = "queryTalkingGroupPatchedInfo: grpid is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/queryattribute/" + cloudICP.userInfo["isdn"] + "/patched/" + param["grpid"] + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryUserInfo() query user info
 * @param {Object} param {
 *  "isdn": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryUserInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryUserInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryUserInfo": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryUserInfo: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["isdn"])) {
		result["desc"] = "queryUserInfo: isdn is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/queryattribute/" + cloudICP.userInfo["isdn"] + "/user/" + param["isdn"] + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryCameraInfo() query camera info
 * @param {Object} param {
 *  "isdn": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryCameraInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCameraInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCameraInfo": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryCameraInfo: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["isdn"])) {
		result["desc"] = "queryCameraInfo: isdn is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/queryattribute/" + cloudICP.userInfo["isdn"] + "/camera/" + param["isdn"] + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryCameraPermissionInfo() query camera permission info
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryCameraPermissionInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCameraPermissionInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCameraPermissionInfo": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryCameraPermissionInfo: User not logged.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/queryattribute/" + cloudICP.userInfo["isdn"] + "/camerapermission" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryCallInfo() query decoder info
 * @param {Object} param {
 *  "isdn": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryCallInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCallInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCallInfo": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryCallInfo: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["isdn"])) {
		result["desc"] = "queryCallInfo: isdn is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/queryattribute/" + cloudICP.userInfo["isdn"] + "/decoder/" + param["isdn"] + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryDCInfo() query DC info
 * @param {Object} param {
 *  "isdn": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryDCInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryDCInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryDCInfo": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryDCInfo: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["isdn"])) {
		result["desc"] = "queryDCInfo: isdn is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/queryattribute/" + cloudICP.userInfo["isdn"] + "/dc/" + param[
		"isdn"] + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryUEInfo() query UE info
 * @param {Object} param {
 *  "isdn": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryUEInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryUEInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryUEInfo": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryUEInfo: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["isdn"])) {
		result["desc"] = "queryUEInfo: isdn is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/queryattribute/" + cloudICP.userInfo["isdn"] + "/ue/" + param[
		"isdn"] + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryUEGisInfo() query UE gis info
 * @param {Object} param {
 *  "isdn": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryUEGisInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryUEGisInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryUEGisInfo": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryUEGisInfo: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["isdn"])) {
		result["desc"] = "queryUEGisInfo: isdn is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/queryattribute/" + cloudICP.userInfo["isdn"] + "/uegis/" + param[
		"isdn"] + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
};

/**
 * queryGISTrack() query department list
 * @param {Object} param {
 *  "ueId": ,
 *  "start_sec": ,
 *  "end_sec": ,
 *  "offset",
 *  "limit",
 *  "policy",
 *  "maxNum",
 *  "callback": ,
 * }
 */
 ICPSDK_Dispatch_Query.prototype.queryGISTrack = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
    /**检查是不是合法年月日输入 */
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "queryGISTrack": "param is invalid" });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "queryGISTrack": "callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryGISTrack: User not logged.";
        param["callback"](result);
        return;
    }

    result["rsp"] = "-2";
    if (!(cloudICP.util.isNumber(param["ueid"]))) {
        result["desc"] += " queryGISTrack: ueid is invalid";
        param["callback"](result);
        return;
    }

    var tmpBeginStr;
    if (!(dateStrIsValid(param["begintime"])) || (undefined == param["begintime"])) {
        result["desc"] = "queryGISTrack: begintime is invalid";
        param["callback"](result);
        return;
    } else {
        tmpBeginStr = param["begintime"].replace(/-/g,"/");
        if (isNaN(Date.parse(tmpBeginStr))) {
            result["desc"] = "queryGISTrack: begintime is invalid";
            param["callback"](result);
            return;
        }
    }

    var tmpEndStr;

    if (!(dateStrIsValid(param["endtime"])) || (undefined == param["endtime"])) {
        result["desc"] = "queryGISTrack: endtime is invalid";
        param["callback"](result);
        return;
    } else {
        tmpEndStr = param["endtime"].replace(/-/g,"/");
        if (isNaN(Date.parse(tmpEndStr))) {
            result["desc"] = "queryGISTrack: endtime is invalid";
            param["callback"](result);
            return;
        }
    }

    if (((Date.parse(tmpEndStr) - Date.parse(tmpBeginStr))/1000) > 604800 ||
            ((Date.parse(tmpEndStr) - Date.parse(tmpBeginStr))/1000) < 0) {//604,800 为 7天的 s数 3600*24*7
        result["desc"] = "The start time must be earlier than the end time and The difference between the start time and end time cannot exceed 7 days.";
        param["callback"](result);
        return;
    }

    if (undefined == param["offset"]) {
        param["offset"] = "0";
    } else if (!(cloudICP.util.isNumber(param["offset"]))) {
        result["desc"] += " queryGISTrack: offset is invalid..";
        param["callback"](result);
        return;
    }

    if (undefined == param["limit"]) {
        param["limit"] = "1000";
    } else if (!(cloudICP.util.isNumber(param["limit"]))) {
        result["desc"] += " queryGISTrack: limit is error or null.";
        param["callback"](result);
        return;
    } else {
        var iLimit = parseInt(param["limit"]);
        if (1 > iLimit || 2000 < iLimit) {
            result["desc"] += " queryGISTrack: limit not in [1,2000]";
            param["callback"](result);
            return;
        }
    }

    if (undefined == param["policy"]) {
        param["policy"] = "1";
    } else if (!(cloudICP.util.isNumber(param["policy"]))) {
        result["desc"] += " queryGISTrack: policy is invalid, policy not in [0,1]";
        param["callback"](result);
        return;
    }

    if (undefined == param["maxnum"]) {
        param["maxnum"] = "2147483647";
    } else if (!(cloudICP.util.isNumber(param["maxnum"]))) {
        result["desc"] += " queryGISTrack: maxnum is invalid";
        param["callback"](result);
        return;
    }

    var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/gistrack";

    var requestParam = {
        "ueid": param["ueid"],
        "begintime": param["begintime"],
        "endtime": param["endtime"],
        "offset": param["offset"],
        "limit": param["limit"],
        "policy": param["policy"],
        "maxnum": param["maxnum"]
    };

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "async": true,
        "data": requestParam,
        "callback": function(data) {
            param["callback"](data);
        }
    }

    cloudICP.util.ajax(ajaxCfg);
};

/**
 * queryConfWallInfo() query department list
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryConfWallInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryConfWallInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryConfWallInfo": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryDepartmentList: User not logged.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"] + "/querywallinfo";
	requestParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": true,
		"data": requestParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
};

/**
 * queryRecord() query department list
 * @param {Object} param {
 *  "call_type": ,
 *  "callee": ,
 *  "caller": ,
 *  "resource_id": ,
 *  "start_sec": ,
 *  "end_sec": ,
 *  "call_id": ,  (optional) string
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryRecord = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryRecord": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryRecord": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryRecord: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	var types = ["0", "1", "2", "3", "5", "6", "7", "8"];
	if (!param["call_type"] || !cloudICP.util.includes(types, param["call_type"])) {
		result["desc"] = "queryRecord: The call_type is invalid";
		param["callback"](result);
		return;
	}

	if (param["caller"] != "" && !cloudICP.util.checkIsdn(param["caller"])) {
		result["desc"] = "queryRecord: caller is invalid";
		param["callback"](result);
		return;
	}

	if (param["callee"] != "" && !cloudICP.util.checkIsdn(param["callee"])) {
		result["desc"] = "queryRecord: callee is invalid";
		param["callback"](result);
		return;
	}

	if (!(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(param["end_sec"]))) {
		result["desc"] = "queryRecord: end_sec is invalid";
		param["callback"](result);
		return;
	} else {
		var tmpStr = param["end_sec"].replace(/-/g, "/")

		if (isNaN(Date.parse(tmpStr))) {
			result["desc"] = "queryRecord: end_sec is invalid";
			param["callback"](result);
			return;
		}
	}

	if (!(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(param["start_sec"]))) {
		result["desc"] = "queryRecord: start_sec is invalid";
		param["callback"](result);
		return;
	} else {
		var tmpStr = param["start_sec"].replace(/-/g, "/")

		if (isNaN(Date.parse(tmpStr))) {
			result["desc"] = "queryRecord: start_sec is invalid";
			param["callback"](result);
			return;
		}
	}

    if (undefined == param["offset"]) {
        param["offset"] = "0";
    } else if (!(cloudICP.util.isNumber(param["offset"]))) {
        result["desc"] += " queryRecord: offset is invalid";
        param["callback"](result);
        return;
    }
 
    if (undefined == param["limit"]) {
        param["limit"] = "100";
    } else if (!(cloudICP.util.isNumber(param["limit"]))) {
        result["desc"] += " queryRecord: limit is error or null.";
        param["callback"](result);
        return;
    } else {
        var iLimit = parseInt(param["limit"]);
        if (1 > iLimit || 1000 < iLimit) {
            result["desc"] += " queryRecord: limit not in [1,1000].";
            param["callback"](result);
            return;
        }
    }

	var convert = false;
	if (param["timezone"]) {
		const startTime = cloudICP.util.convertTimezone(param["start_sec"], param["timezone"]);
		const endTime = cloudICP.util.convertTimezone(param["end_sec"], param["timezone"]);
		if ((!startTime) || (!endTime)) {
			result["rsp"] = "-4";
			result["desc"] += "invalid time zone, please check";
			param["callback"](result);
			return;
		} else {
			convert = true;
		}
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/recfileinfo";

	var requestParam = {
		"call_type": param["call_type"],
		"callee": param["callee"],
		"caller": param["caller"],
		"resource_id": param["resource_id"],
		"start_sec": param["start_sec"],
		"end_sec": param["end_sec"],
		"offset": param["offset"],
        "fileNum": param["limit"]
	};

	if (param["call_id"] != undefined && param["call_id"] !== "") {
		requestParam["call_id"] = param["call_id"];
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(requestParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	requestParam["reqId"] = tabPageId;
	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": true,
		"data": requestParam,
		"callback": function(data) {
			if (data.list && convert) {
				data.list.forEach(item => {
					item.start_sec = cloudICP.util.convertTimezone(item.start_sec, param["timezone"]);
					item.end_sec = cloudICP.util.convertTimezone(item.end_sec, param["timezone"]);
				});
			}
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * queryCameraGPSInfo() query department list
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryCameraGPSInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCameraGPSInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryCameraGPSInfo": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryCameraGPSInfo: User not logged.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/gisipc" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
};

/**
 * queryMRS() query department list
 * @param {Object} param {
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryMRS = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryMRS": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryMRS": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryMRS: User not logged.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/mrsnodes" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "GET",
		"url": url,
		"async": true,
		"data": null,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
};

/**
 * query ralationship of GBID and ISDN
 * @param {Object} param {
 *  "callback": ,
 * }
 */
 ICPSDK_Dispatch_Query.prototype.queryDeviceIDRelationship = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryDeviceIDRelationship": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"queryDeviceIDRelationship": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryDeviceIDRelationship: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (undefined == param["Type"] || ('0' != param["Type"] && '2' != param["Type"] && '1' != param["Type"])) {
		result["desc"] = " queryDeviceIDRelationship: Type is invalid.";
		param["callback"](result);
		return;
	}

	if (!cloudICP.util.checkIdList(param["IDList"]) && '0' == param["Type"]) {
		result["desc"] = " queryDeviceIDRelationship: IDList is invalid.";
		param["callback"](result);
		return;
	}

    if (param["Method"] != 'async' && param["Method"] != 'sync' && param["Method"] != '') {
        result["desc"] = " queryDeviceIDRelationship: Method is invalid.";
        param["callback"](result);
        return;
    }

	if (undefined == param["OffSet"] && '2' == param["Type"]) {
        param["OffSet"] = "0";
    } else if (!(cloudICP.util.isNumber(param["OffSet"])) && '2' == param["Type"]) {
        result["desc"] += " queryDeviceIDRelationship: OffSet is error or null.";
        param["callback"](result);
        return;
    } else if ('2' == param["Type"]) {
        var iLimit = parseInt(param["OffSet"]);
        if (0 > iLimit || 1000000 < iLimit) {
            result["desc"] += " queryDeviceIDRelationship: OffSet not in [1,1000].";
            param["callback"](result);
            return;
        }
    }

	if (undefined == param["Limit"] && '2' == param["Type"]) {
        param["Limit"] = "10000";
    } else if (!(cloudICP.util.isNumber(param["Limit"])) && '2' == param["Type"]) {
        result["desc"] += " queryDeviceIDRelationship: Limit is error or null.";
        param["callback"](result);
        return;
    }


	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/deviceidelationship";

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(param);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": true,
		"data": param,
		"callback": function(data) {
			data["desc"] += result["desc"];
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

dateStrIsValid = function(dateStr) {
    var regStr = "^(?:(?!0000)[0-9]{4}-(?:(?:0[1-9]|1[0-2])-(?:0[1-9]|1[0-9]|2[0-8])|(?:0[13-9]|1[0-2])-(?:29|30)"
                +"|(?:0[13578]|1[02])-31)|(?:[0-9]{2}(?:0[48]|[2468][048]|[13579][26])|(?:0[48]|[2468][048]|[13579]"
                +"[26])00)-02-29)\\s+([0-1]?[0-9]|2[0-3]):([0-5][0-9]):([0-5][0-9])$";
    return new RegExp(regStr).test(dateStr);
};

/**
 * queryDCManagerRange() query dc manage range list
 * @param {Object} param {
 *  "isdn":"123", // -1:查询所有DC的管理号段；真实DC号码：查询指定DC号码的管理号段
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryDCManagerRange = function(param) {
    if (undefined == param) {
        cloudICP.util.log({ "logLevel": "error", "queryDCManagerRange": "param is invalid" });
        return;
    }

    var tabPageId = param.tabPageId;
    if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {"logLevel": "error","queryDCManagerRange": "param is invalid"});
		return;
	}

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log({ "logLevel": "error", "queryDCManagerRange": "callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryDCManagerRange: User not logged.";
        param["callback"](result);
        return;
    }

    //check required param valid
    result["rsp"] = "-2";
    if (typeof param["isdn"] !== "string")
    {
        result["desc"] = "queryDCManagerRange: isdn is not string";
        param["callback"](result);
        return;
    }
    if (param["isdn"] != "-1" && !(cloudICP.util.isNumber(param["isdn"]) && cloudICP.util.checkIsdn(param["isdn"]))) {
        result["desc"] = "queryDCManagerRange: isdn is invalid";
        param["callback"](result);
        return;
    }

    var requestBody = {
        "isdn": param["isdn"]
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/consolerange?reqId=" + tabPageId;

    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "async": true,
        "data": requestBody,
        "callback": function(data) {
            param["callback"](data);
        }
    }

    cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryManagerDepartmentList() query dc manage department list
 * @param {Object} param {
 *  "list":[{"dcid:":"1462001"}], 
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryManagerDepartmentList = function(param) {
    if (undefined == param) {
        cloudICP.util.log({ "logLevel": "error", "queryManagerDepartmentList": "param is invalid" });
        return;
    }

    var tabPageId = param.tabPageId;
    if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {"logLevel": "error","queryManagerDepartmentList": "param is invalid"});
		return;
	}

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log({ "logLevel": "error", "queryManagerDepartmentList": "callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryManagerDepartmentList: User not logged.";
        param["callback"](result);
        return;
    }

    //check param valid
    result["rsp"] = "-2";
    var requestBody = {};
    if (param["list"]) {
        requestBody.list = param["list"]
    }

    var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/consoledepartmentExt?reqId=" + tabPageId;

    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "async": true,
        "data": requestBody,
        "callback": function(data) {
            param["callback"](data);
        }
    }

    cloudICP.util.ajax(ajaxCfg);
}

/**
 * queryAnonymousURL() query anonymous URL for recording playback
 * @param {Object} param {
 *  "callType": ,
 *  "sessionId": ,
 *  "fileId": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Query.prototype.queryAnonymousURL = function (param) {
    // 参数验证
    if (undefined == param) {
        cloudICP.util.log({ "logLevel": "error", "queryAnonymousURL": "param is invalid" });
        return;
    }

    var tabPageId = param.tabPageId;
    if (param["value"] != undefined) {
        param = param.value;
        param.reqId = tabPageId;
    }

    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "queryAnonymousURL": "param is invalid" });
        return;
    }

    // 回调函数验证
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log({ "logLevel": "error", "queryAnonymousURL": "callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    // 用户登录验证
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryAnonymousURL: User not logged.";
        param["callback"](result);
        return;
    }

    result["rsp"] = "-2";

    // callType 参数验证（必选）
    if (!param["callType"]) {
        result["desc"] = "queryAnonymousURL: callType is required";
        param["callback"](result);
        return;
    }

    // sessionId 参数验证（必选）
    if (!param["sessionId"]) {
        result["desc"] = "queryAnonymousURL: sessionId is required";
        param["callback"](result);
        return;
    }

    // 构建请求 URL
    var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/anonymousurl";

    // 构建请求参数
    var requestBody = {
        "callType": param["callType"],
        "sessionId": param["sessionId"]
    };

    // fileId 是可选参数
    if (param["fileId"]) {
        requestBody["fileId"] = param["fileId"];
    }

    // 发送 AJAX 请求
    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "async": true,
        "data": requestBody,
        "callback": function (data) {
            param["callback"](data);
        }
    }

    cloudICP.util.ajax(ajaxCfg);
};

/**
 * getHLS() get HLS URL from RTSP URL
 * @param {Object} param {
 *  "id": string, required, request sequence number for matching event response
 *  "url": string, required, RTSP URL
 *  "callback": function, required, result callback handler
 * }
 */
ICPSDK_Dispatch_Query.prototype.getHLS = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
		param.reqId = tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"getHLS": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"getHLS": "callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "getHLS: User not logged.";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (undefined == param["id"] || typeof param["id"] != "string" || param["id"] === "") {
		result["desc"] = "getHLS: id is invalid";
		param["callback"](result);
		return;
	}

	if (undefined == param["url"] || typeof param["url"] != "string" || param["url"] === "") {
		result["desc"] = "getHLS: url is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/gethls" + "?reqId=" + tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url;
		cloudICP.util.serverLogger("info", logContent);
	}

	var requestParam = {
		"id": param["id"],
		"url": param["url"]
	};

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": true,
		"data": requestParam,
		"callback": function(data) {
			setTimeout(function () {
				param["callback"](data);
			}, 2000);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

