function ICPSDK_Dispatch_Group() {
	this.MAX_DYNAMICGROUP_ID = 9999999999999;
	this.MIN_DYNAMICGROUP_ID = 1;
	this.MAX_DYNAMICGROUP_MAXPERIOD = 65535;
	this.MAX_DYNAMICGROUP_PRIORITY = 255;
	this.MAX_DYNAMICGROUP_GROUPLIST_LENGTH = 8;
	this.MAX_DYNAMICGROUP_USERLIST_LENGTH = 200;
	this.MAX_PATCHGROUP_NAME_LENGTH = 32;
	this.MAX_PATCHGROUP_USERLIST_LENGTH = 20;
	// 最大支持组呼并发数
	this.MAX_GROUP_CALL_NUM = 30;

	// 当前组呼数量
	this.current_groupcall_num = 0;

	this.isCurrentPtt = {
		"grpid": "-1",
		"isPtt": false
	};
};

/**
 * 新增动态群组
 * @param param {
 *  "alias" : ,
 *  "grpid" : ,
 *  "maxperiod":,
 *  "priority" : ,
 *  "grouplist" : 
 *  "uelist" :
 *  "callback"
 * }
 */
ICPSDK_Dispatch_Group.prototype.addDynamicGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "addDynamicGroup: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "addDynamicGroup: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "addDynamicGroup: The user does not logined";
		param["callback"](result);
		return;
	}
	//check param valid
	result["rsp"] = "-2";
	var requestParam = {
		"opt": "create",
		"param": {}
	};
	if (!cloudICP.util.checkAliasOfGroup(param["alias"])) {
		result["desc"] = "addDynamicGroup: The alias is invalid";
		param["callback"](result);
		return;
	}
	requestParam["param"]["alias"] = param["alias"];
	requestParam["param"]["dcid"] = cloudICP.userInfo["isdn"];
	if (!(cloudICP.util.isNumber(param["grpid"]) &&
			(parseInt(param["grpid"]) == 0 || (parseInt(param["grpid"]) >= this.MIN_DYNAMICGROUP_ID &&
				parseInt(param["grpid"]) <= this.MAX_DYNAMICGROUP_ID)))) {
		result["desc"] = "addDynamicGroup: The grpid is invalid";
		param["callback"](result);
		return;
	}
	requestParam["param"]["grpid"] = param["grpid"];

	if (!(cloudICP.util.isNumber(param["maxperiod"]) &&
			(parseInt(param["maxperiod"]) >= 1 && parseInt(param["maxperiod"]) <= this.MAX_DYNAMICGROUP_MAXPERIOD)
		)) {
		result["desc"] = "addDynamicGroup: The maxperiod is invalid";
		param["callback"](result);
		return;
	}
	requestParam["param"]["maxperiod"] = param["maxperiod"];

	if (!(cloudICP.util.isNumber(param["priority"]) &&
			(parseInt(param["priority"]) >= 1 && parseInt(param["priority"]) <= this.MAX_DYNAMICGROUP_PRIORITY))) {
		result["desc"] = "addDynamicGroup: The priority is invalid";
		param["callback"](result);
		return;
	}
	requestParam["param"]["priority"] = param["priority"];

	if (undefined !== param["groupAttribute"]) {
		if (!(cloudICP.util.isNumber(param["groupAttribute"]) &&
				(parseInt(param["groupAttribute"]) === 1 || 
				 parseInt(param["groupAttribute"]) === 2))) {
			result["desc"] = "addDynamicGroup: The groupAttribute is invalid, must be 1 or 2";
			param["callback"](result);
			return;
		}
		requestParam["param"]["groupAttribute"] = param["groupAttribute"];
	}

	if (!Array.isArray(param["grouplist"]) || !Array.isArray(param["uelist"])) {
		result["desc"] = "addDynamicGroup: The grouplist or uelist is not array";
		param["callback"](result);
		return;
	}

	if (param["grouplist"].length == 0 && param["uelist"].length == 0) {
		result["desc"] = "addDynamicGroup: The grouplist or uelist must have one isdn at least";
		param["callback"](result);
		return;
	}

	if (param["grouplist"].length > this.MAX_DYNAMICGROUP_GROUPLIST_LENGTH) {
		result["desc"] = "addDynamicGroup: grouplist is invalid";
		param["callback"](result);
		return;
	}
	var length = param["grouplist"].length;
	for (var i = 0; i < length; i++) {
		var group = param["grouplist"][i];
		if (!cloudICP.util.checkGroupID(group["isdn"])) {
			result["desc"] = "addDynamicGroup: isdn is invalid in grouplist";
			param["callback"](result);
			return;
		}
	}
	requestParam["param"]["grouplist"] = param["grouplist"];

	if (param["uelist"].length > this.MAX_DYNAMICGROUP_USERLIST_LENGTH) {
		result["desc"] = "addDynamicGroup: grouplist is invalid";
		param["callback"](result);
		return;
	}
	var length = param["uelist"].length;
	for (var i = 0; i < length; i++) {
		var user = param["uelist"][i];
		if (!cloudICP.util.checkIsdn(user["isdn"])) {
			result["desc"] = "addDynamicGroup: isdn is invalid in uelist";
			param["callback"](result);
			return;
		}
	}
	requestParam["param"]["uelist"] = param["uelist"];
	requestParam["param"]["reqId"] = tabPageId;

	var url = cloudICP.getSdkServerUrl() + "/v1/group/" + cloudICP.userInfo["isdn"] + "/dynamicgroup";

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
}

/**
 * 删除动态群组
 * @param param {
 *  "grpid" : ,
 *  "callback"
 * }
 */
ICPSDK_Dispatch_Group.prototype.deleteDynamicGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "deleteDynamicGroup: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "deleteDynamicGroup: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "deleteDynamicGroup: The user does not logined";
		param["callback"](result);
		return;
	}
	//check param valid
	result["rsp"] = "-2";

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= this.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= this.MAX_DYNAMICGROUP_ID))) {
		result["desc"] = "deleteDynamicGroup: The grpid is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/group/" + cloudICP.userInfo["isdn"] + "/dynamicgroup/cancel/" + param["grpid"];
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
		"callback": param["callback"]
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * 修改动态群组
 * @param param {
 *  "alias" : ,
 *  "grpid" : ,
 *  "maxperiod":,
 *  "priority" : ,
 *  "grouplist" : 
 *  "uelist" :
 *  "callback"
 * }
 */
ICPSDK_Dispatch_Group.prototype.modifyDynamicGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "modifyDynamicGroup: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "modifyDynamicGroup: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "modifyDynamicGroup: The user does not logined";
		param["callback"](result);
		return;
	}
	//check param valid
	result["rsp"] = "-2";
	var requestParam = {
		"opt": "modify",
		"param": {}
	};
	requestParam["param"]["dcid"] = cloudICP.userInfo["isdn"];
	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= this.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= this.MAX_DYNAMICGROUP_ID))) {
		result["desc"] = "modifyDynamicGroup: The grpid is invalid";
		param["callback"](result);
		return;
	}
	requestParam["param"]["grpid"] = param["grpid"];

	if (!Array.isArray(param["addlist"]) || !Array.isArray(param["dellist"])) {
		result["desc"] = "modifyDynamicGroup: The addlist or dellist is not array";
		param["callback"](result);
		return;
	}

	if (param["dellist"].length == 0 && param["addlist"].length == 0) {
		result["desc"] = "modifyDynamicGroup: The addlist or dellist must have one isdn at least";
		param["callback"](result);
		return;
	}

	if (param["addlist"].length > this.MAX_DYNAMICGROUP_USERLIST_LENGTH) {
		result["desc"] = "modifyDynamicGroup: addlist is invalid";
		param["callback"](result);
		return;
	}
	var length = param["addlist"].length;
	for (var i = 0; i < length; i++) {
		var user = param["addlist"][i];
		if (!cloudICP.util.checkIsdn(user["isdn"])) {
			result["desc"] = "modifyDynamicGroup: isdn is invalid in grouplist in addlist";
			param["callback"](result);
			return;
		}
	}
	requestParam["param"]["addlist"] = param["addlist"];

	if (param["dellist"].length > this.MAX_DYNAMICGROUP_USERLIST_LENGTH) {
		result["desc"] = "modifyDynamicGroup: dellist is invalid";
		param["callback"](result);
		return;
	}
	var length = param["dellist"].length;
	for (var i = 0; i < length; i++) {
		var user = param["dellist"][i];
		if (!cloudICP.util.checkIsdn(user["isdn"])) {
			result["desc"] = "modifyDynamicGroup: isdn is invalid in dellist";
			param["callback"](result);
			return;
		}
	}
	requestParam["param"]["dellist"] = param["dellist"];

	cloudICP.dispatch.query.queryDynamicGroupMembers({
		"grpid": requestParam["param"]["grpid"],
		"callback": function(data) {
			if (data["rsp"] != "-1" && data["list"] != null) {
				var memberlist = data["list"];
				var members = [];
				for (var index = 0; index < memberlist.length; index++) {
					members.push(memberlist[index]["isdn"]);
				}

				for (var index = 0; index < requestParam["param"]["dellist"].length; index++) {
					var isdn = requestParam["param"]["dellist"][index]["isdn"];

					if (!cloudICP.util.includes(members, isdn)) {
						result["rsp"] = "-2";
						result["desc"] = "modifyDynamicGroup: dellist is invalid.";
						param["callback"](result);
						return;
					}
				}

				for (var index = 0; index < requestParam["param"]["addlist"].length; index++) {
					var isdn = requestParam["param"]["addlist"][index]["isdn"];

					if (cloudICP.util.includes(members, isdn)) {
						result["rsp"] = "-2";
						result["desc"] = "modifyDynamicGroup: addlist is invalid.";
						param["callback"](result);
						return;
					}
				}

				var url = cloudICP.getSdkServerUrl() + "/v1/group/" + cloudICP.userInfo["isdn"] + "/dynamicgroup";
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

			} else {
				result["rsp"] = "-2";
				result["desc"] = "modifyDynamicGroup: grpid is invalid";
				param["callback"](result);
				return;
			}
		}
	})
}

/**
 * 新增派接组
 */
ICPSDK_Dispatch_Group.prototype.addPatchGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "addPatchGroup: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "addPatchGroup: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "addPatchGroup: The user does not logined";
		param["callback"](result);
		return;
	}
	//check param valid
	result["rsp"] = "-2";
	var requestParam = {
		"opt": "create",
		"param": {}
	};

	if (param["name"] == undefined || param["name"] == null) {
		result["desc"] = "addPatchGroup: name is invalid";
		param["callback"](result);
		return;
	}

	if (param["name"].length > this.MAX_PATCHGROUP_NAME_LENGTH) {
		result["desc"] = "addPatchGroup: name is invalid";
		param["callback"](result);
		return;
	}

	var regex = /^[\u4e00-\u9fa5_0-9A-Za-z]+$/;
	if (param["name"] != "" && !regex.test(param["name"])) {
		result["desc"] = "addPatchGroup: name is invalid";
		param["callback"](result);
		return;
	}
	requestParam["param"]["name"] = param["name"];

	var url = cloudICP.getSdkServerUrl() + "/v1/group/" + cloudICP.userInfo["isdn"] + "/patchgroup";
	requestParam["param"]["reqId"] = tabPageId;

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
}

/**
 * 删除派接组
 * @param param {
 *  "grpid" : ,
 *  "callback"
 * }
 */
ICPSDK_Dispatch_Group.prototype.deletePatchGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "deletePatchGroup: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "deletePatchGroup: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "deletePatchGroup: The user does not logined";
		param["callback"](result);
		return;
	}
	//check param valid
	result["rsp"] = "-2";

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= this.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= this.MAX_DYNAMICGROUP_ID))) {
		result["desc"] = "deletePatchGroup: The grpid is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/group/" + cloudICP.userInfo["isdn"] + "/patchgroup/cancel/" + param["grpid"];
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
		"callback": param["callback"]
	}
	cloudICP.util.ajax(ajaxCfg);
}


/**
 * 新增派接组成员
 * @param param {
 *  "grpid" : ,
 *  "callback"
 * }
 */
ICPSDK_Dispatch_Group.prototype.addPatchGroupMember = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "addPatchGroupMember: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "addPatchGroupMember: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "addPatchGroupMember: The user does not logined";
		param["callback"](result);
		return;
	}
	//check param valid
	result["rsp"] = "-2";

	var requestParam = {
		"opt": "add",
		"param": {}
	};
	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= this.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= this.MAX_DYNAMICGROUP_ID))) {
		result["desc"] = "addPatchGroupMember: The grpid is invalid";
		param["callback"](result);
		return;
	}
	requestParam["param"]["grpid"] = param["grpid"];

	if (!Array.isArray(param["memberlist"]) ||
		param["memberlist"].length == 0 || param["memberlist"].length > this.MAX_PATCHGROUP_USERLIST_LENGTH) {
		result["desc"] = "addPatchGroupMember: memberlist is invalid";
		param["callback"](result);
		return;
	}
	var length = param["memberlist"].length;
	for (var i = 0; i < length; i++) {
		var user = param["memberlist"][i];
		if (!cloudICP.util.checkGroupID(user["isdn"])) {
			result["desc"] = "addPatchGroupMember: isdn is invalid in memberlist";
			param["callback"](result);
			return;
		}
	}
	requestParam["param"]["memberlist"] = param["memberlist"];

	var url = cloudICP.getSdkServerUrl() + "/v1/group/" + cloudICP.userInfo["isdn"] + "/patchgroup";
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
 * 删除派接组成员
 * @param param {
 *  "grpid" : ,
 *  "callback"
 * }
 */
ICPSDK_Dispatch_Group.prototype.deletePatchGroupMember = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "deletePatchGroupMember: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "deletePatchGroupMember: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "deletePatchGroupMember: The user does not logined";
		param["callback"](result);
		return;
	}
	//check param valid
	result["rsp"] = "-2";

	var requestParam = {
		"opt": "del",
		"param": {}
	};
	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= this.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= this.MAX_DYNAMICGROUP_ID))) {
		result["desc"] = "deletePatchGroupMember: The grpid is invalid";
		param["callback"](result);
		return;
	}
	requestParam["param"]["grpid"] = param["grpid"];

	if (!Array.isArray(param["memberlist"]) ||
		param["memberlist"].length == 0 || param["memberlist"].length > this.MAX_PATCHGROUP_USERLIST_LENGTH) {
		result["desc"] = "deletePatchGroupMember: memberlist is invalid";
		param["callback"](result);
		return;
	}
	var length = param["memberlist"].length;
	for (var i = 0; i < length; i++) {
		var user = param["memberlist"][i];
		if (!cloudICP.util.checkGroupID(user["isdn"])) {
			result["desc"] = "deletePatchGroupMember: isdn is invalid in memberlist";
			param["callback"](result);
			return;
		}
	}
	requestParam["param"]["memberlist"] = param["memberlist"];

	var url = cloudICP.getSdkServerUrl() + "/v1/group/" + cloudICP.userInfo["isdn"] + "/patchgroup";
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
 * subscribeTalkingGroup() subscribe talking group
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.subscribeTalkingGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"subscribeTalkingGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"subscribeTalkingGroup": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "subscribeTalkingGroup: User not logged.";
		param["callback"](result);
		return;
	};

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["rsp"] = "-2";
		result["desc"] = "subscribeTalkingGroup: grpid is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"];
	resParam["opt"] = "sub";
	resParam["to"] = param["grpid"];
	resParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}


/**
 * unsubscribeTalkingGroup() unsubscribe talking group
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.unsubscribeTalkingGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"unsubscribeTalkingGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"unsubscribeTalkingGroup": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "unsubscribeTalkingGroup: User not logged.";
		param["callback"](result);
		return;
	};

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["rsp"] = "-2";
		result["desc"] = "unsubscribeTalkingGroup: grpid is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"];
	resParam["opt"] = "unsub";
	resParam["to"] = param["grpid"];
	resParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * subjoinTalkingGroup() subjoin talking group
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.subjoinTalkingGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"subjoinTalkingGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"subjoinTalkingGroup": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "subjoinTalkingGroup: User not logged.";
		param["callback"](result);
		return;
	};

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["rsp"] = "-2";
		result["desc"] = "subjoinTalkingGroup: grpid is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"];
	resParam["opt"] = "subjoin";
	resParam["to"] = param["grpid"];
	resParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * joinTalkingGroup() subjoin talking group
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.joinTalkingGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"joinTalkingGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"joinTalkingGroup": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "joinTalkingGroup: User not logged.";
		param["callback"](result);
		return;
	};

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["rsp"] = "-2";
		result["desc"] = "joinTalkingGroup: grpid is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"];
	resParam["opt"] = "join";
	resParam["to"] = param["grpid"];
	resParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * pttTalkingGroup() ptt talking group
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.pttTalkingGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"pttTalkingGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"pttTalkingGroup": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "pttTalkingGroup: User not logged.";
		param["callback"](result);
		return;
	};

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["rsp"] = "-2";
		result["desc"] = "pttTalkingGroup: grpid is invalid.";
		param["callback"](result);
		return;
	}

	if (cloudICP.dispatch.group.current_groupcall_num >= cloudICP.dispatch.group.MAX_GROUP_CALL_NUM) {
		result["rsp"] = "-4";
		result["desc"] = "pttTalkingGroup: Exceeded the maximum number of group calls.";
		param["callback"](result);
		return;
	}

	if (cloudICP.dispatch.group.isCurrentPtt["isPtt"]) {
		result["rsp"] = "-5";
		result["desc"] = "pttTalkingGroup: The number of ptt is limited to 1.";
		param["callback"](result);
		return;
	}

	var callStatusMgr = cloudICP.util.callStatusMgr;
	if (callStatusMgr.connectingCallMgr[callStatusMgr.HALFVOICE].length != 0) {
		result["rsp"] = "-6";
		result["desc"] = "pttTalkingGroup: The group call ptt is confliced with halfdial.";
		param["callback"](result);
		return;
	}

	// 麦克风权限检查：denied 时通过 callback 提示(rsp:-9)，不阻断业务流程
	checkMicPermissionSafe('pttTalkingGroup', param);

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"];
	resParam["opt"] = "snatch";
	resParam["to"] = param["grpid"];
	resParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * pttreleaseTalkingGroup() ptt release talking group
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.pttreleaseTalkingGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"pttreleaseTalkingGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"pttreleaseTalkingGroup": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "pttreleaseTalkingGroup: User not logged.";
		param["callback"](result);
		return;
	};

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["rsp"] = "-2";
		result["desc"] = "pttreleaseTalkingGroup: grpid is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"];
	resParam["opt"] = "release";
	resParam["to"] = param["grpid"];
	resParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * leaveTalkingGroup() ptt release talking group
 * @param {Object} param {
 *  "cid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.leaveTalkingGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"leaveTalkingGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"leaveTalkingGroup": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "leaveTalkingGroup: User not logged.";
		param["callback"](result);
		return;
	};

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "leaveTalkingGroup: The cid is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"];
	resParam["opt"] = "hangup";
	resParam["cid"] = param["cid"];
	resParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * pttTalkingGroupEmergencyCall() ptt talking group emergency call
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.pttTalkingGroupEmergencyCall = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"pttTalkingGroupEmergencyCall": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"pttTalkingGroupEmergencyCall": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "pttTalkingGroupEmergencyCall: User not logged.";
		param["callback"](result);
		return;
	};

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["rsp"] = "-2";
		result["desc"] = "pttTalkingGroupEmergencyCall: grpid is invalid.";
		param["callback"](result);
		return;
	}

	// 麦克风权限检查：denied 时通过 callback 提示(rsp:-9)，不阻断业务流程
	checkMicPermissionSafe('pttTalkingGroupEmergencyCall', param);

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"];
	resParam["opt"] = "emergency";
	resParam["to"] = param["grpid"];
	resParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * breakoffTalkingGroup() break off talking group
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.breakoffTalkingGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"breakoffTalkingGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"breakoffTalkingGroup": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "breakoffTalkingGroup: User not logged.";
		param["callback"](result);
		return;
	};

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["rsp"] = "-2";
		result["desc"] = "breakoffTalkingGroup: grpid is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"] + "/breakoff";
	resParam["opt"] = "group";
	resParam["to"] = param["grpid"];
	resParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * addTalkingGroupTempUser() add talking group temp user
 * @param {Object} param {
 *  "grpid": ,
 *  "userid" ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.addTalkingGroupTempUser = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"addTalkingGroupTempUser": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"addTalkingGroupTempUser": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "addTalkingGroupTempUser: User not logged.";
		param["callback"](result);
		return;
	};

	if (!cloudICP.util.checkIsdn(param["userid"])) {
		result["rsp"] = "-2";
		result["desc"] = "addTalkingGroupTempUser: userid is invalid";
		param["callback"](result);
		return;
	}

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["rsp"] = "-2";
		result["desc"] = "addTalkingGroupTempUser: grpid is invalid.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"];
	resParam["opt"] = "adduser";
	resParam["to"] = param["grpid"];
	resParam["userid"] = param["userid"];
	resParam["reqId"] = tabPageId;

	if (undefined != param["waitcallresult"] && "0" != param["waitcallresult"]) {
        resParam["waitcallresult"] = "1";
    } else {
        resParam["waitcallresult"] = "0";
    }

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * breakinTalkingGroup() break in talking group
 * @param {Object} param {
 *  "grpid": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.breakinTalkingGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"breakinTalkingGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"breakinTalkingGroup": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "breakinTalkingGroup: User not logged.";
		param["callback"](result);
		return;
	};

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["rsp"] = "-2";
		result["desc"] = "breakinTalkingGroup: grpid is invalid.";
		param["callback"](result);
		return;
	}

	// 麦克风权限检查：denied 时通过 callback 提示(rsp:-9)，不阻断业务流程
	checkMicPermissionSafe('breakinTalkingGroup', param);

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"];
	resParam["opt"] = "breakin";
	resParam["to"] = param["grpid"];
	resParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * getPDTGroupInfo() get pdt group info
 * @param {Object} param {
 *  "operation": ,
 *  "userid" ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.getPDTGroupInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"getPDTGroupInfo": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"getPDTGroupInfo": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "getPDTGroupInfo: User not logged.";
		param["callback"](result);
		return;
	};

	if (!cloudICP.util.checkIsdn(param["userid"])) {
		result["rsp"] = "-2";
		result["desc"] = "getPDTGroupInfo: userid is invalid";
		param["callback"](result);
		return;
	}

	if (!param["operation"] || typeof param["operation"] != "string") {
		result["desc"] = "getPDTGroupInfo: operation is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"];
	resParam["opt"] = "pdt_query";
	resParam["operation"] = param["operation"];
	resParam["userId"] = param["userid"];
	resParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * setListenGroup() get pdt group info
 * @param {Object} param {
 *  "operation": ,
 *  "userid" ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Group.prototype.setListenGroup = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"setListenGroup": "param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"setListenGroup": "callback is not a function"
		});
		return;
	}

	var resParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "setListenGroup: User not logged.";
		param["callback"](result);
		return;
	};

	if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group
			.MIN_DYNAMICGROUP_ID &&
			parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
		result["rsp"] = "-2";
		result["desc"] = "setListenGroup: grpid is invalid.";
		param["callback"](result);
		return;
	}

	if (!param["operation"] || typeof param["operation"] != "string") {
		result["desc"] = "setListenGroup: operation is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/groupcall/" + cloudICP.userInfo["isdn"];
	resParam["opt"] = "set_listen";
	resParam["operation"] = param["operation"];
	resParam["grpid"] = param["grpid"];
	resParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(resParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": resParam,
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
};
