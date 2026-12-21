
var mainPageId = undefined;

function ICPSDK_Util() {
	this.callStatusMgr = new CALL_STATUS_MGR();
	this.sensitiveInfo = new SENSITIVE_INFOS();
};

ICPSDK_Util.prototype.strJsonParse = function(strJson) {
	try {
		var a = JSON.parse(strJson, function(k, v) {
			if (null != v && v.indexOf && v.indexOf('function') > -1) {
				return eval("(function(){return " + v + " })()")
			} else if (null != v && v.indexOf && v.indexOf('=>') > -1) { // 支持箭头函数的转换
				return eval("(function(){return " + v + " })()");
            }
			return v;
		});
		return a;
	} catch (e) {
        cloudICP.util.log(0, { "logLevel": "error", "logMsg": "strJsonParse error: " + strJson });
		return null;
	}
}

ICPSDK_Util.prototype.copyJsonObject = function(jsonObject) {
	try {
		var strJson = JSON.stringify(jsonObject, function(key, val) {
			if (typeof val === 'function') {
				return val + '';
			}
			return val;
		});
		var a = JSON.parse(strJson, function(k, v) {
			if (null != v && v.indexOf && v.indexOf('function') > -1) {
				return eval("(function(){return " + v + " })()")
			} else if (null != v && v.indexOf && v.indexOf('=>') > -1) { // 支持箭头函数的转换
				return eval("(function(){return " + v + " })()");
            }
			return v;
		});
		return a;
	} catch (e) {
		cloudICP.util.log(0, { "logLevel": "error", "logMsg": "copyJsonObject json failure !" });
		return null;
	}
}

/**
 * logParam is json object
 * {
 *   "logLevel" : debug|info|warn|error
 *   "logMsg" : message
 * }
 */
ICPSDK_Util.prototype.log = function(tabPageId, logParam) {
	var date = cloudICP.util.getCurrentDate(); //new Date().format("yyyy-MM-dd hh:mm:ss");

	logParam.date = date;

	// 多窗口版本WorkerJs需要将日志发送给Demo页签
	if (typeof tabPageId != 'undefined' || tabPageId != undefined) {
		sendMsg2Page(tabPageId, MessageType.LOG, JSON.stringify(logParam));
	}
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
				console.debug("[DEBUG][" + date + "] " + logParam["logMsg"]);
				break;
			case 1:
				console.info("[INFO][" + date + "] " + logParam["logMsg"]);
				break;
			case 2:
				console.warn("[WARN][" + date + "] " + logParam["logMsg"]);
				break;
			case 3:
				console.error("[ERROR][" + date + "] " + logParam["logMsg"]);
				break;
			default:
				console.debug("[DEFAULT][" + date + "] " + logParam["logMsg"]);
				break;
		}
		logParam.logType = "HuaweiICPSDK's Log";
		cloudICP.util.sendLogOut(logParam);
	}
};

/**
 * check str is or not json object strings
 * @param str 
 */
ICPSDK_Util.prototype.isJsonString = function(str) {
    try {
      if (typeof JSON.parse(str) == "object") {
        return true;
      }
    } catch(e) {}
    return false;
}

/**
 * check the string param is number
 * @param param 
 */
ICPSDK_Util.prototype.isNumber = function(param) {
    if (undefined == param || "" == param.toString()) {
        return false;
    }
    var regex = /^[1-9]+[0-9]*$/;
    if (regex.test(param) || /^0$/.test(param)) {
        return true;
    }
    return false;
}

/**
 * check the string param is only numeric string
 * @param param 
 */
ICPSDK_Util.prototype.isNumericString = function(param) {
    if (undefined == param || "" == param.toString()) {
        return false;
    }
    var regex = /^[0-9]*$/;
    if (regex.test(param) || /^0$/.test(param)) {
        return true;
    }
    return false;
}

/**
 * check the windowinfo param is valid
 * @param param 
 */
ICPSDK_Util.prototype.checkWindowParam = function(param) {
	
	if (false == cloudICP.util.isNumber(param)) {
		return false;
	}
	var iValue = parseInt(param);
	if (0 > iValue || 0x7FFFFFFF < iValue) {
		return false;
	}
	return true;
}

/**
 * check the struiing param is letter
 * @param param
 */
ICPSDK_Util.prototype.isLetter = function(param) {
	
	if (undefined == param) {
		return false;
	}
	var regex = /^[A-Za-z]+[A-Za-z]*$/
	if (regex.test(param)) {
		return true;
	}
	return false;
}

/**
 * check the string is one of str in array
 * @param array
 */
ICPSDK_Util.prototype.isStrInArray = function(str, array) {
	for (var type = 0; type < array.length; type++) {
		if (array[type] === str) {
			return true;
		}
	}
	return false;
}

/**
 * check encryptType is valid
 * @param encryptType: "E2EE" | "SRTP" | "" 
 */
ICPSDK_Util.prototype.checkEncryptType = function(encryptType) {
    if (undefined == encryptType || "" == encryptType) {
        return true;  // 可选参数，默认值为""
    }
    var validTypes = ["E2EE", "SRTP", ""];
    return this.isStrInArray(encryptType, validTypes);
}

/**
 * check encryptServer URL format: https://ip:port
 * @param encryptServer: 加密服务器 URL
 */
ICPSDK_Util.prototype.checkEncryptServer = function(encryptServer) {
    if (undefined == encryptServer || "" == encryptServer) {
        return true;  // 可选参数
    }
    // 验证URL格式: https://ip:port 或 https://domain:port（放宽支持域名）
    var pattern = /^https:\/\/((?:\d{1,3}\.){3}\d{1,3}|(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}):\d+$/;
    return pattern.test(encryptServer);
}

/**
 * check the string is legal: number or letter
 * @param param
 */
ICPSDK_Util.prototype.isStrLegal = function(param) {
	
	if (undefined == param) {
		return false;
	}
	var regex = /^[A-Za-z0-9]+[A-Za-z0-9]*$/
	if (regex.test(param)) {
		return true;
	}
	return false;
}

/**
 * check the string param is number(int or float)
 * @param param 
 */
ICPSDK_Util.prototype.checkRate = function(param) {
	
	if (undefined == param) {
		return false;
	}

	if (isNaN(parseInt(param)) || isNaN(parseFloat(param))) {
		return false;
	}

	return true;
}


/**
 * check the string param is bool
 * @param param 
 */
ICPSDK_Util.prototype.isBool = function(param) {
	
	if (undefined == param) {
		return false;
	}

	if (param == "true" || param == "false") {
		return true;
	}
	return false;
}

/**
 * check isdn is valid
 * @param isdn
 */
ICPSDK_Util.prototype.checkIsdn = function(isdn) {
	if (isdn && isdn.length <= 19) {
		return true;
	}
	return false;
}

/**
 * check conf member number is valid: require a non-empty string, no length limit
 * @param number
 */
ICPSDK_Util.prototype.checkConfMemberNumber = function(number) {
	if (typeof number !== "string" || "" === number) {
		return false;
	}
	return true;
}

/**
 * check file type is right
 * @param {*} isdn 
 */
 ICPSDK_Util.prototype.checkFileType=function(filePath, type){
    if(!filePath){
        return false;
    }
    var suffer = filePath.substring(filePath.lastIndexOf(".")+1);
    if(!suffer || suffer != type){
        return false;
    }
    return true;
}


ICPSDK_Util.prototype.checkCallNumber = function(isdn) {
	if (isdn && isdn.length <= 13 && this.isNumber(isdn)) {
		return true;
	}
	return false;
}

ICPSDK_Util.prototype.checkGroupID = function(grpid) {
	if (grpid && grpid.length <= 13 && this.isNumber(grpid)) {
		return true;
	}
	return false;
}

/**
 * check cid is valid
 * @param cid
 */
ICPSDK_Util.prototype.checkCid = function(cid) {
	if (cid && cid.length <= 32 && this.isNumber(cid) && (parseInt(cid, 10) <= 2147483647)) {
		return true;
	}
	return false;
}

/**
 * getUserWindowId
 * @param NULL
 */
ICPSDK_Util.prototype.getUserWindowId = function() {
	var userWindowId = 2000000001;
	var bIsContinue = false;
	for (; userWindowId <= 2000001000; userWindowId++) {
		if (undefined == cloudICP.util.callStatusMgr.videoMediaInfoBuf[userWindowId.toString()]) {
			Object.keys(cloudICP.util.callStatusMgr.windowInfos).forEach(function(key) {
				if (undefined != cloudICP.util.callStatusMgr.windowInfos[key]["userWindowId"] && cloudICP
					.util.callStatusMgr.windowInfos[key]["userWindowId"] == userWindowId) {
					bIsContinue = true;
					cloudICP.util.log(0, { 
						"logLevel": "warn", 
						"logMsg": "[getUserWindowId] userWindowId(" + userWindowId + ") is release, but server not return over event." 
					});
				}
			});
			if (false == bIsContinue) {
				return userWindowId;
			}
			bIsContinue = false;
		}
	}
	return userWindowId;
}

/**
 * get monitor repeats cid
 * @param NULL
 */
ICPSDK_Util.prototype.getMonitorRepeatsCid = function() {
	var monitorRepeatsCid = 2000001001;
	for (; monitorRepeatsCid <= 2000002000; monitorRepeatsCid++) {
		var bIsContinue = true;
		Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function(key) {
			if (key == monitorRepeatsCid) {
				bIsContinue = false;
				return;
			}
		});
		if (bIsContinue == true) {
			break;
		}
	}
	return monitorRepeatsCid;
}

/**
 * check userWindowId is valid
 * @param cid
 */
ICPSDK_Util.prototype.checkUserWindowId = function(userWindowId, type) {
	var iResult = 0;
	if (userWindowId && this.isNumber(userWindowId) && (parseInt(userWindowId, 10) <= 2000001000) && (parseInt(
			userWindowId, 10) >= 2000000001)) {
		iResult = 1;
		var bUserWindowIdIsUsed = false;
		Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function(key) {
			if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["windowId"] &&
				cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["windowId"] == userWindowId) {
				bUserWindowIdIsUsed = true;
			}
		});
		Object.keys(cloudICP.util.callStatusMgr.windowInfos).forEach(function(key) {
			if (undefined != cloudICP.util.callStatusMgr.windowInfos[key]["userWindowId"] && cloudICP.util
				.callStatusMgr.windowInfos[key]["userWindowId"] == userWindowId) {
				iResult = 2;
			}
		});
		if ("create" == type && true == bUserWindowIdIsUsed) {
			iResult = 2;
		} else if ("use" == type && false == bUserWindowIdIsUsed) {
			iResult = 2;
		} else if ("destroy" == type) {
			return iResult;
		}
	}
	return iResult;
}

/**
 * check User is Monitor
 * @param caller callee
 */
ICPSDK_Util.prototype.checkUserIsMonitor = function (caller, callee, jsonMediaValue) {
	var iResult = false;
	Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
		if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["caller"] && caller ==
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["caller"] &&
			undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["callee"] && callee ==
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["callee"]) {
			if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"][
				"repeatsMonitor"
			]) {
				jsonMediaValue["value"] = JSON.parse(JSON.stringify(cloudICP.util.callStatusMgr
					.videoMediaInfoBuf[key]["value"]));
				iResult = false;
				return;
			}
			iResult = true;
			jsonMediaValue["value"] = JSON.parse(JSON.stringify(cloudICP.util.callStatusMgr
				.videoMediaInfoBuf[key]["value"])); // 复制对象
		}
	});
	if ("" != jsonMediaValue["value"]) {
		return iResult;
	}
	Object.keys(cloudICP.util.callStatusMgr.windowInfos).forEach(function (key) {
		if (key == callee) {
			iResult = true;
		}
	});
	return iResult;
}

/**
 * 是否创建复制流
 * @param caller callee
 */
ICPSDK_Util.prototype.createNewCopyMonitor = function (caller, callee, jsonMediaValue) {
	var iResult = false;
	var activeStream = 0; // 判断创建时候的标记数，当前规格最大支持三路
	var bHasVideodialBusiness = false;

	// 如何监控对象已经有视频点呼业务，禁止视频监控
	Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
		if (cloudICP.util.callStatusMgr.videoMediaInfoBuf[key].value?.isVideoDial == "1"
			&& caller == cloudICP.util.callStatusMgr.videoMediaInfoBuf[key].value?.caller
			&& callee == cloudICP.util.callStatusMgr.videoMediaInfoBuf[key].value?.callee) {
			bHasVideodialBusiness = true;
		}
	});
	if (bHasVideodialBusiness == true) {
		jsonMediaValue["bHasVideodialBusiness"] = true;
		return iResult;
	}
	Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
		if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["caller"] && caller ==
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["caller"] &&
			undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["callee"] && callee ==
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["callee"]) {
			if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["repeatsMonitor"]) {
				activeStream = activeStream + 1;
			} else {
				// 创建流判断是否以释放 未释放时标记累加
				if (undefined == cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["releaseTag"] || false ==
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["releaseTag"]) {
					activeStream = activeStream + 1;
				}
				// 复制主叫流信息
				jsonMediaValue["value"] = JSON.parse(JSON.stringify(cloudICP.util.callStatusMgr
					.videoMediaInfoBuf[key]["value"]));
			}
		}
	});
	if (activeStream < 3 && activeStream > 0) {
		iResult = true;
	}
	if ("" != jsonMediaValue["value"]) {
		return iResult;
	}

	Object.keys(cloudICP.util.callStatusMgr.windowInfos).forEach(function (key) {
		if (key == callee) {
			iResult = true;
		}
	});
	return iResult;
}

/**
 * 更新主监控界面离开标志
 * @param caller callee
 */
ICPSDK_Util.prototype.updateCopyMonitorReleaseTag = function (caller, callee, cid) {
	Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
		if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["caller"] && caller ==
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["caller"] &&
			undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["callee"] && callee ==
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["callee"] &&
			undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["cid"] && cid ==
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["cid"]) {
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["releaseTag"] = true;
		}
	});
}

/**
 * 获取复制窗口结束标志
 * @param caller callee
 */
ICPSDK_Util.prototype.getCopyMonitorReleaseTag = function (caller, callee) {
	var recTag = false;
	var activeStream = 0;
	try {
		Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
			if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["caller"] && caller ==
				cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["caller"] &&
				undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["callee"] && callee ==
				cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["callee"]) {
				// 创建流存在
				if (undefined == cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["releaseTag"] ||
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["releaseTag"] == false) {
					activeStream = 0;
					throw new Error('首发视频监控业务运行中...');
				}
				if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["repeatsMonitor"]) {
					activeStream = activeStream + 1;
				}
			}
		});
	} catch (e) {		
		console.log('首发视频监控业务运行中...');
	}
	if (activeStream == 1) { // 该监控有且仅有一路时候释放
		recTag = true;
	}
	return recTag;
}

/**
 * clean repeats monitor Cache data
 * @param caller callee
 */
ICPSDK_Util.prototype.CleanThisRepeatsMonitor = function(caller, callee) {
	var strCids = [];
	Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function(key) {
		if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["caller"] && caller ==
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["caller"] &&
			undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["callee"] && callee ==
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["callee"]) {
			if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"][
					"repeatsMonitor"
				]) {
				strCids.push(key);
			}
		}
	});
	for (let i = 0; i < strCids.length; i++) {
		var tCid = strCids[i];
		if (undefined != tCid) {
			delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[tCid];
		}	
	}
}

/**
 * check ip is valid
 * @param ip
 */
ICPSDK_Util.prototype.checkIp = function(ip) {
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
 * check port is valid
 * @param port
 */
ICPSDK_Util.prototype.checkPort = function(port) {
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
 * check vpnid is valid
 * @param {int} vpnid
 */
ICPSDK_Util.prototype.checkVpnid = function(vpnid) {
	if (undefined == vpnid || vpnid == null) {
		return false;
	}

	if (typeof vpnid != "number") {
		return false;
	}

	if (vpnid < -1 || vpnid >= 65535) {
		return false;
	}

	return true;
}

/**
 * check the alias of group
 */
ICPSDK_Util.prototype.checkAliasOfGroup = function(alias) {
	if (undefined == alias) {
		return false;
	}
	if ("" == alias.trim()) {
		return false;
	}
	var realLength = 0;
	var encodeStr = encodeURI(alias);
	var len = encodeStr.length;
	var charCode = -1;
	for (var i = 0; i < len; i++) {
		charCode = encodeStr.charCodeAt(i);
		realLength += 3;
		if (charCode == 37) {
			i += 2;
		}
	}

	if (realLength > (3 * 32)) {
		return false;
	}

	//不能为空，字符串最大长度为32个字节，不能用中英文逗号、单引号、双引号、分号、/、\符号、&符号、<符号、>符号，不能有连续的空格及连续的百分号，3个字节对应1个中文字。
	if (!(/[,\/\&\'\"\;<>\\\uff1b\u2019\u2018\uff0c\u201d\u201c\u3008\u3009\uff1e\uff1c]/.test(alias)) && !(/\s{2}/
			.test(alias)) && !(/\%{2}/.test(alias))) {
		return true;
	}
	return false;
}


/**
 * check showToolbar is valid
 * @param {int} buttonIDs
 */
ICPSDK_Util.prototype.checkshowToolbar = function(showToolbar) {
	if (undefined == showToolbar || showToolbar == null) {
		return false;
	}

	if (typeof showToolbar != "number") {
		return false;
	}

	if (showToolbar < 0 || showToolbar > 1) {
		return false;
	}

	return true;
}


/**
 * check buttonIDs is valid
 * @param {int} buttonIDs
 */
ICPSDK_Util.prototype.checkbuttonIDs = function(buttonIDs) {
	if (undefined == buttonIDs || buttonIDs == null) {
		return false;
	}

	if (typeof buttonIDs != "number") {
		return false;
	}

	if (buttonIDs < 0) {
		return false;
	}

	return true;
}


/**
 * check mode is valid
 * @param {string} mode
 */
ICPSDK_Util.prototype.checkmode = function(mode) {
	if (undefined == mode || mode == null) {
		return false;
	}

	if (typeof mode != "string") {
		return false;
	}
	let modes = new Set(["window", "wssflow", "plugins"])
	if (!modes.has(mode)) {
		return false;
	}

	return true;
}

/**
 * check the user name
 */
ICPSDK_Util.prototype.checkUserName = function(user) {
	if (undefined == user) {
		return false;
	}

	if (user == "") {
		return false;
	}

	var clength = 0;
	for (var index = 0; index < user.length; index++) {
		if (encodeURI(user[index]).length > 1) {
			clength += 3;
		} else {
			clength += 1;
		}
	}

	if (clength >= 33) {
		return false;
	}

	if (!(/[,\/\&\'\"\;<>\\\uff1b\u2019\u2018\uff0c\u201d\u201c\u3008\u3009\uff1e\uff1c]/.test(user)) && !(/\s{2}/
			.test(user)) && !(/\%{2}/.test(user))) {
		return true;
	}
	return false;
}

/**
 * check IdList is valid
 * @param string IdList
 */
ICPSDK_Util.prototype.checkIdList = function(IdList) {
	if (undefined == IdList || "" == IdList) {
		return false;
	}
	var regex = /[0-9]/;
	for (var i = 0; i < IdList.length; i++) {
		let pChar = IdList.charAt(i);
		if (!regex.test(pChar) && ';' != pChar) {
			return false;
		}
	}
	return true;
}

/**
 * get current date "yyyy-mm-dd HH:MM:SS.mmm"
 * @param {} 
 */
ICPSDK_Util.prototype.getCurrentDate = function() {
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
 * delete cid of wssflow mode 
 * @param string cidStr 
 */
 ICPSDK_Util.prototype.deleteWssflowModeCid = function (cidStr) {
 
    // 删除内嵌窗口cid
    var wssflowModeCids = cloudICP.util.callStatusMgr.wssflowModeCids
    if (undefined != wssflowModeCids[cidStr] && "wssflow" == wssflowModeCids[cidStr]) {
        delete cloudICP.util.callStatusMgr.wssflowModeCids[cidStr];
    }
 
    return;
}

Date.prototype.format = function(fmt) {
	var o = {
		"M+": this.getMonth() + 1, //月份 
		"d+": this.getDate(), //日 
		"h+": this.getHours(), //小时 
		"m+": this.getMinutes(), //分 
		"s+": this.getSeconds(), //秒 
		"q+": Math.floor((this.getMonth() + 3) / 3), //季度 
		"S": this.getMilliseconds() //毫秒 
	};
	if (/(y+)/.test(fmt)) {
		fmt = fmt.replace(RegExp.$1, (this.getFullYear() + "").substr(4 - RegExp.$1.length));
	}

	for (var k = 0; k < o.length; k++) {
		if (new RegExp("(" + k + ")").test(fmt)) {
			fmt = fmt.replace(RegExp.$1, (RegExp.$1.length == 1) ? (o[k]) : (("00" + o[k]).substr(("" + o[k])
				.length)));
		}
	}
	return fmt;
};



String.prototype.trim = function() {
	return this.replace(/(^\s*)|(\s*$)/g, "");
}

ICPSDK_Util.prototype.generateUUID = function() {
	return new Date().setMilliseconds(0).toString();
};

/**
 * resolve fmt
 * @param {string} fmt
 */
ICPSDK_Util.prototype.resolveFmt = function(fmt) {
	var ret = "720P"
	var fmtNum = parseInt(fmt);

	if (((fmtNum >> 4 & 1) == 1) && ((cloudICP.config.cameraInfo >> 4 & 1) == 1)) {
		ret = "1080P";
	} else if (((fmtNum >> 3 & 1) == 1) && ((cloudICP.config.cameraInfo >> 3 & 1) == 1)) {
		ret = "720P";
	} else if (((fmtNum >> 2 & 1) == 1) && ((cloudICP.config.cameraInfo >> 2 & 1) == 1)) {
		ret = "D1";
	} else if (((fmtNum >> 1 & 1) == 1) && ((cloudICP.config.cameraInfo >> 1 & 1) == 1)) {
		ret = "CIF";
	} else if (((fmtNum & 1) == 1) && ((cloudICP.config.cameraInfo & 1) == 1)) {
		ret = "QCIF";
	}

	return ret;
};

/**
 * resolve fmt
 * @param {string} fmt
 */
ICPSDK_Util.prototype.checkFmt = function(fmt) {
	var fmts = {
		"QCIF": 0,
		"CIF": 1,
		"D1": 2,
		"720P": 3,
		"1080P": 4,
		"2K": 5,
		"4K": 6
	};

	if ((cloudICP.config.cameraInfo >> fmts[fmt] & 1) == 1) {
		return true;
	} else {
		false;
	}
};

/**
 * includes implement
 * @param {string} fmt
 */
ICPSDK_Util.prototype.includes = function(arr, element) {
	for (var index = 0; index < arr.length; index++) {

		if (arr[index] == element) {
			return true;
		}
	}

	return false;
};

/**
 * name: getDefaultFmt
 * function: get default fmt from camera capabilities.
 */
ICPSDK_Util.prototype.getDefaultFmt = function() {
	var fmtsValueJson = {		
		"1080P": 4,
		"720P": 3,
		"D1": 2,
		"CIF": 1,
		"QCIF": 0
	};	
	var fmtValue = "1080P";
	var fmts = ["1080P", "720P", "D1", "CIF", "QCIF"];

	for (let index = 0; index < fmts.length; index++) {
		var fmt = fmts[index];
		if ((cloudICP.config.cameraInfo >> fmtsValueJson[fmt] & 1) == 1) {
			return fmts[index];
		}
	}
	return fmtValue;
};

/**
 * save log message to msp log files
 * @param {string} fmt
 */
ICPSDK_Util.prototype.sendLogOut = function(msg) {
	if (cloudICP.dispatch.webSocket._medisServerWs &&
		cloudICP.dispatch.webSocket._medisServerWs.readyState == cloudICP.dispatch.webSocket._medisServerWs.OPEN
	) {
		var param = {
			"description": "msp_client_log_out",
			"cmd": 131074,
			"param": {
				"logLevel": msg.logLevelNum,
				"logMsg": msg.logMsg,
			}
		}
		var logStr = cloudICP.util.sensitiveInfo.moveSensitiveInfo(JSON.stringify(param));
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(logStr, false);
	}
};

ICPSDK_Util.prototype.findDuplicates = function(arr) {
	return arr.filter(function(item, index) {
		return arr.indexOf(item) != index
	})
};

/**
 * save log message to msp log files
 * @param {string} fmt
 */
ICPSDK_Util.prototype.checkConfId = function(param) {
	

	//SMC3.0开始ConfId是字符串，不再校验
	if (!param || "" == param || undefined == param) {
        return false;
    }
	return true;

	if (typeof param != "string") {
		return false;
	}

	if (!cloudICP.util.isNumber(param)) {
		return false;
	}

	if (parseInt(param) < 0) {
		return false;
	}

	if (param.length > cloudICP.dispatch.conf.MAX_CONF_ID.length) {
		return false;
	} else if (param.length < cloudICP.dispatch.conf.MAX_CONF_ID.length) {
		return true;
	} else {
		var index = 0;
		var i;
		var j;
		while (index < param.length) {
			i = param.charAt(index);
			j = cloudICP.dispatch.conf.MAX_CONF_ID.charAt(index);

			if (parseInt(i) > parseInt(j)) {
				return false;
			} else if (parseInt(i) < parseInt(j)) {
				return true;
			}

			index += 1
		}

		return true;
	}

	return true;
};

/*
* print jssdk interface input param.
* @param {} 
*/
ICPSDK_Util.prototype.LogInputParam = function(param) {	
	// 打印接口入参
	var tabPageId = param.tabPageId;
	var curTime = cloudICP.util.getCurrentDate();
	var methodName = null;
	var moduleName = null;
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
	var logStr = cloudICP.util.sensitiveInfo.moveSensitiveInfo(JSON.stringify(param));
	cloudICP.util.log(tabPageId, { "logLevel": "info", "logMsg": "Calling [ " + moduleName + "." + methodName + " ], input param: " + logStr + " ]" });
	return true;
};

function base64UrlToStandard(base64) {
    return base64.replace(/-/g, '+').replace(/_/g, '/');
}

function addBase64Padding(base64) {
    return base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
}

function decodeBase64(base64) {
    base64 = base64UrlToStandard(base64);    // 替换 URL 特殊字符
    base64 = addBase64Padding(base64);       // 补全 `=`
    return atob(base64);                     // 使用 atob 解码
}

function CALL_STATUS_MGR() {
	var _mthis = this;
	// 通话状态码
	this.IDLE = -1;
	this.NEW = 0;
	this.RINGING = 1;
	this.CONNECTING = 2;
	this.HOLD = 3;
	this.RELEASE = 4;

	// 通话类型 TODO
	this.VOICE = 0;
	this.VIDEO = 1;
	this.HALFVOICE = 2;
	this.DISCREET = 3;
	this.MONITOR = 4;
	this.VIDEODISPATCH = 5;
	this.AMBIENCE = 6;
	this.VOICECONF = 7;
	this.VIDEOCONF = 8;
	this.GROUP = 9;

	//
	this.callTypeStr = [
		"voice", // 0 voice
		"video", // 1 video
		"halfdial", // 2 halfvoice
		"discreenlisten", // 3 discreet
		"monitor", // 4 monitor
		"dispatch", // 5 videodispatch
		"ambience", // 6 ambience
		"voiceconf", // 7 voiceconf
		"videoconf", // 8 videoconf
		"group", // 8 group
	];

	// 当前存在的各个通话的数量
	this.numberOfCall = [
		0, // voice
		0, // video
		0, // halfvoice
		0, // discreet
		0, // monitor
		0, // videodispatch
		0, // ambience
		0, // voiceconf
		0, // videoconf
	];

	// 正在通话的call
	this.connectingCallMgr = [
		[], // voice
		[], // video
		[], // halfvoice
		[], // discreet
		[], // monitor
		[], // videodispatch
		[], // ambience
		[], // voiceconf
		[], // videoconf
	];

	// 视频媒体信息
	// 由于创建窗口到创建视频通道是由不同事件驱动的，所以维护该信息用于传输
	this.videoMediaInfoBuf = {};

	// 内嵌模式视频监控的数量
    this.wssflowModeCids = {};

	// 维护保持去保持接口调用的关系。
	this.holdMgr = [];

	// 保存组呼的cid用于与msp进行交互。
	// 主要是规避有些场景，只能获取group id不能获取组呼cid的问题。
	this.groupCallMgr = {};

	// 维护推送的会议状态信息
	this.confMgr = {
		"accessInfo": {}
	};

	// 当前用户通话状态信息
	this.userStatusMgr = {};

	// 当前正在接通的会议的cid
    this.currentGoingConfCid = 0;

	// 当前正在接通的会议，0表示无会议，其余value位会议id
	this.currentGoingConf = 0;

	// 当前订阅的会议
	this.confSubMgr = {};

	// 视频窗口信息
	this.windowInfos = [];

	this.broadcastFile = {};
	
	this.broadcastBase64 = {};

	// 广播音频的保存次数（每次 saveBroadcastFile 加 1），用于判断一段时间内是否有新的广播保存了音频
	this.broadcastSaveCount = 0;

	// 缓存视频监控业务，视频窗口信息
	this.videoMonitorWindowInfo = {};

	// 所有通话信息
	this.allCalls = {
		"-1": {
			// 通话状态
			callState: -1,

			// 通话接收时间
			startTime: new Date().getTime(),

			caller: "0",

			callee: "0",

			callType: 0,

			fmt: "0",

			grpid: "0",

			members: null
		}
	};

	// 正在呼叫通话
	this.callingCid = -1;

	// 当前通话状态
	this.currentCallState = this.IDLE;

	this.deleteBroadcastFile = function(isdn) {
		if (undefined != this.broadcastFile[isdn]) {
			delete this.broadcastFile[isdn];
			return;
		}

		var userName = "0" + isdn;
		if (undefined != this.broadcastFile[userName]) {
			delete this.broadcastFile[userName];
			return;
		}

		var userName1 = "00" + isdn;
		if (undefined != this.broadcastFile[userName1]) {
			delete this.broadcastFile[userName1];
			return;
		}
	}

	this.deleteBroadcastBase64 = function (isdn) {
        if (undefined != this.broadcastBase64[isdn]) {
            delete this.broadcastBase64[isdn];
            return;
        }
 
        var userName = "0" + isdn;
        if (undefined != this.broadcastBase64[userName]) {
            delete this.broadcastBase64[userName];
            return;
        }
 
        var userName1 = "00" + isdn;
        if (undefined != this.broadcastBase64[userName1]) {
            delete this.broadcastBase64[userName1];
            return;
        }
    }
	
	this.getBroadcastFile = function(isdn) {
		if (undefined != this.broadcastFile[isdn]) {
			return this.broadcastFile[isdn];
		}

		var userName = "0" + isdn;
		if (undefined != this.broadcastFile[userName]) {
			return this.broadcastFile[userName];
		}

		var userName1 = "00" + isdn;
		if (undefined != this.broadcastFile[userName1]) {
			return this.broadcastFile[userName1];
		}

		return null;
	}

    this.getBroadcastBase64 = function (isdn) {
        if (undefined != this.broadcastBase64[isdn]) {
            return this.broadcastBase64[isdn];
        }
 
        var userName = "0" + isdn;
        if (undefined != this.broadcastBase64[userName]) {
            return this.broadcastBase64[userName];
        }
 
        var userName1 = "00" + isdn;
        if (undefined != this.broadcastBase64[userName1]) {
            return this.broadcastBase64[userName1];
        }
 
        return null;
    }
 
    this.saveBroadcastFile = function (isdn, audioFile, audioBase64) {
        this.broadcastFile[isdn] = audioFile;
        this.broadcastBase64[isdn] = audioBase64;
        this.broadcastSaveCount += 1;
    }

	// 通话释放后延迟清理该路通话的残留记录：
	// 1. allCalls 中的呼叫记录（此前只在登出时整体清空）
	// 2. 语音广播保存的音频文件和 base64 数据（此前只在部分通知分支中删除）
	// 3. 会议呼叫对应的会议订阅标记 confSubMgr（此前从不删除；退订请求在释放后 500 ms 发出，需要读取该标记）
	// 延迟 10 秒执行，给释放通知的处理流程留出读取这些记录的时间。
	this.scheduleCallRecordCleanup = function(cid, call) {
		if (!call) {
			return;
		}
		var startTime = call.startTime;
		var confId = call.confId;
		var callee = call.callee;
		var isVoiceCall = call.callType == _mthis.VOICE;
		// 记下释放时的广播音频保存次数，用于判断这 10 秒内是否有新的广播保存了音频
		var broadcastSaveCount = _mthis.broadcastSaveCount;
		setTimeout(function() {
			// 记录仍处于释放状态才删除。同一个 cid 被新通话复用时沿用的是已有记录（startTime 不变，
			// 只有状态会更新），所以不能只按 startTime 判断
			var record = _mthis.allCalls[cid];
			if (record && record.startTime === startTime && record.callState == _mthis.RELEASE) {
				delete _mthis.allCalls[cid];
			}
			if (isVoiceCall && _mthis.broadcastSaveCount === broadcastSaveCount) {
				// 这 10 秒内如果有新的广播保存了音频（例如对同一号码再次发起广播），不删除，避免误删新广播的数据
				_mthis.deleteBroadcastFile(callee);
				_mthis.deleteBroadcastBase64(callee);
			}
			if (confId !== undefined && confId !== null) {
				// 该会议如果仍有未释放的通话，保留订阅标记
				var stillInConf = Object.keys(_mthis.allCalls).some(function(key) {
					var c = _mthis.allCalls[key];
					return c && c.confId === confId && c.callState != _mthis.RELEASE;
				});
				if (!stillInConf) {
					delete _mthis.confSubMgr[confId];
				}
			}
		}, 10000);
	}

	this.updateConfInfo = function(data, isSaveAccessInfo) {
		if (isSaveAccessInfo == true) {
			if (_mthis.confMgr["accessInfo"] == undefined) {
				_mthis.confMgr["accessInfo"] = {};
			}
			_mthis.confMgr["accessInfo"][data["confId"]] = data;
		} else {
			_mthis.confMgr[data["value"]["confId"]] = data;
		}
	}

	this.updateUserStatus = function(data) {
		_mthis.userStatusMgr[data["value"]["peerid"]] = data["statusvalue"];
		_mthis.userStatusMgr[data["value"]["isdn"]] = data["statusvalue"];

		// 用于规避问题
		// 当通话被转接或抢话的时候，caller和callee的信息会出错，需要icpsdk来矫正。
		if (cloudICP.util.callStatusMgr.connectingCallMgr[0].length != 0 && data["statusvalue"] == "4022") {
			// 4022 的 calltype=4 表示视频监控(UPLOADP2P)，避免把监控的双方号码写到当前语音通话记录上
			if (String(data["value"]["calltype"]) == "4") {
				return;
			}

			var cid = cloudICP.util.callStatusMgr
				.callingCid; //cloudICP.util.callStatusMgr.connectingCallMgr[0][cloudICP.util.callStatusMgr.connectingCallMgr[0].length - 1];

			var call = cloudICP.util.callStatusMgr.allCalls[cid];

            if (call) {
                if (data["value"]["isdn"] == cloudICP.userInfo["isdn"]) {
                    call["callee"] = data["value"]["isdn"];
                    call["caller"] = data["value"]["peerid"];
                } else {
                    call["callee"] = data["value"]["peerid"];
                    call["caller"] = data["value"]["isdn"];
                }
            } else {
                console.warn("通话对象为空，无法更新主被叫信息", { cid: cid});
            }
		}
	}

	this.updateCallStatus = function(callType, callState, data, confInfo, strDirection='out') {
		var cid = data["value"]["cid"];

		if (callType == _mthis.GROUP) {
			_mthis.groupCallMgr[data["grpid"]] = cid;
			_mthis.groupCallMgr[data["grpid"]]["direction"] = strDirection;
			return;
		}

		if (_mthis.allCalls[cid] == undefined) {
			_mthis.allCalls[cid] = {
				callType: callType,
				caller: data["value"]["caller"],
				callee: data["value"]["callee"],
				direction: strDirection,
				startTime: new Date().getTime(),
			};

			_mthis.numberOfCall[callType] += 1;
		}

		var call = {..._mthis.allCalls[cid]};

		call["callState"] = callState;

		if (callType == _mthis.VIDEOCONF) {
			call.callType = _mthis.VIDEOCONF;
		} else {
			callType = call.callType;
		}
		if (confInfo != undefined && confInfo["confInternalId"]) {
			call["confId"] = confInfo["confInternalId"];
		} else if (data["value"] && data["value"]["confInfo"] != undefined) {
			call["confId"] = data["value"]["confInfo"]["confInternalId"];
		} else if (data["value"] && data["value"]["confInternalId"] != undefined) {
			call["confId"] = data["value"]["confInternalId"];
		}

		_mthis.allCalls[cid] = call;

		switch (callState) {
			case _mthis.RINGING:
				if (call.callType != _mthis.MONITOR) {
					_mthis.callingCid = cid;
					_mthis.currentCallState = _mthis.RINGING;
				}
				break;
			case this.CONNECTING:
				// 对视频能力进行维护
				if (call.callType == _mthis.VIDEOCONF || call.callType == _mthis.VIDEO || call.callType == _mthis
					.MONITOR || call.callType == _mthis.VIDEODISPATCH) {
					call["fmt"] = data["value"]["fmt"];

					switch (data["value"]["fmt"]) {
						case "0":
							cloudICP.dispatch.video.currentVideoAbility += 0.5
							break;
						case "1":
							cloudICP.dispatch.video.currentVideoAbility += 0.5
							break;
						case "2":
							cloudICP.dispatch.video.currentVideoAbility += 1
							break;
						case "3":
							cloudICP.dispatch.video.currentVideoAbility += 2
							break;
						case "4":
							cloudICP.dispatch.video.currentVideoAbility += 4
							break;
						case "5":
							cloudICP.dispatch.video.currentVideoAbility += 8
							break;
						case "6":
							cloudICP.dispatch.video.currentVideoAbility += 16
							break;
						default:
							break;
					}
				}
				if (call.callType != _mthis.MONITOR) {
					_mthis.callingCid = cid;
					_mthis.currentCallState = _mthis.CONNECTING;
				}

				if (!cloudICP.util.includes(_mthis.connectingCallMgr[callType], cid)) {
					_mthis.connectingCallMgr[callType].push(cid);
				}

				if (call.callType == _mthis.VIDEOCONF || call.callType == _mthis.VOICECONF) {
                    _mthis.currentGoingConf = call["confId"];
                    _mthis.currentGoingConfCid = cid;
                }
				break;
			case _mthis.RELEASE:
				// 对视频能力进行维护
				if (call.callType == _mthis.VIDEOCONF || call.callType == _mthis.VIDEO || call.callType == _mthis
					.MONITOR || call.callType == _mthis.VIDEODISPATCH) {
					switch (call["fmt"]) {
						case "0":
							cloudICP.dispatch.video.currentVideoAbility -= 0.5
							break;
						case "1":
							cloudICP.dispatch.video.currentVideoAbility -= 0.5
							break;
						case "2":
							cloudICP.dispatch.video.currentVideoAbility -= 1
							break;
						case "3":
							cloudICP.dispatch.video.currentVideoAbility -= 2
							break;
						case "4":
							cloudICP.dispatch.video.currentVideoAbility -= 4
							break;
						case "5":
							cloudICP.dispatch.video.currentVideoAbility -= 8
							break;
						case "6":
							cloudICP.dispatch.video.currentVideoAbility -= 16
							break;
						default:
							break;
					}
				}
				if (_mthis.callingCid == cid) {
                    _mthis.callingCid = -1;
                    if (call.callType != _mthis.MONITOR) {
                    	_mthis.currentCallState = _mthis.IDLE;
                    }
                }
                _mthis.numberOfCall[callType] -=1;
                var index = _mthis.connectingCallMgr[callType].indexOf(cid);
                if (index != -1) {
                    _mthis.connectingCallMgr[callType].splice(index, 1);
                }
 
                if (call.callType == _mthis.VIDEOCONF || call.callType == _mthis.VOICECONF) {
                    if (_mthis.currentGoingConf == call["confId"]) {
                        _mthis.currentGoingConf = 0;
                        _mthis.currentGoingConfCid = cid;
                    }
                    if (undefined != cloudICP.util.callStatusMgr.windowInfos[2147483647]){
                        delete cloudICP.util.callStatusMgr.windowInfos[2147483647];
                    }
                }

                // 释放后清理该路通话的残留记录（呼叫记录、广播音频、会议订阅标记）
                _mthis.scheduleCallRecordCleanup(cid, call);
                break;
			case _mthis.HOLD:
				var index = _mthis.connectingCallMgr[callType].indexOf(cid);
				if (index != -1) {
					_mthis.connectingCallMgr[callType].splice(index, 1);
				}
				break;
			default:
				break;
		}

		return true;
	};

	// 保存加密信息到呼叫会话（不存在则创建）
	// mikey 由 MSP 端 KMC 创建后通过事件回调返回，此处做校验
	this.saveCallEncryptInfo = function(cid, callType, encryptType, mikey, caller, callee, direction) {
		if (!encryptType) return;
		// E2EE 场景下校验 mikey（从 MSP 获取后校验）
		if (encryptType === "E2EE") {
			if (!mikey || (typeof mikey === "string" && mikey.trim() === "")) {
				cloudICP.util.log({
					"logLevel": "error",
					"logMsg": "saveCallEncryptInfo: mikey is required for E2EE call, cid=" + cid
				});
				return;
			}
			if (typeof mikey !== "string") {
				cloudICP.util.log({
					"logLevel": "error",
					"logMsg": "saveCallEncryptInfo: invalid mikey type for E2EE call, cid=" + cid
				});
				return;
			}
		}
		if (_mthis.allCalls[cid] == undefined) {
			_mthis.allCalls[cid] = {
				callType: callType,
				caller: caller,
				callee: callee,
				direction: direction,
				startTime: new Date().getTime(),
			};
			_mthis.numberOfCall[callType] += 1;
		}
		_mthis.allCalls[cid].encryptType = encryptType;
		_mthis.allCalls[cid].mikey = mikey;
	};

	this.holdCall = function(cid, tabPageId) {
		var currentCall = _mthis.allCalls[cid];

		// 因为视频监控和视频分发可并发，所以不需要进行自动保持
		if (
			currentCall.callType == _mthis.MONITOR ||
			currentCall.callType == _mthis.VIDEODISPATCH
		) {
			return false;
		}

		if (currentCall.callType != _mthis.DISCREET &&
			currentCall.callType != _mthis.HALFVOICE &&
			currentCall.callType != _mthis.VIDEO &&
			currentCall.callType != _mthis.VIDEOCONF) {
			if (_mthis.connectingCallMgr[_mthis.VIDEO].length != 0 ||
				_mthis.connectingCallMgr[_mthis.DISCREET].length != 0 ||
				_mthis.connectingCallMgr[_mthis.HALFVOICE].length != 0 ||
				_mthis.connectingCallMgr[_mthis.VIDEOCONF].length != 0) {
				return _mthis.holdHelper(currentCall, cid, tabPageId);
			};
		}

		var toHoldCall;
		var checkArr = [_mthis.VOICE, _mthis.VOICECONF, _mthis.AMBIENCE];
		for (var i = 0; i < checkArr.length; i++) {
			var type = checkArr[i];

			for (var j = 0; j < _mthis.connectingCallMgr[type].length; j++) {
				if (_mthis.connectingCallMgr[type][j] != cid) {
					toHoldCall = _mthis.allCalls[_mthis.connectingCallMgr[type][j]];

					var ret = _mthis.holdHelper(toHoldCall, _mthis.connectingCallMgr[type][j], tabPageId);
					if (ret == true) {
						var index = _mthis.connectingCallMgr[type].indexOf(_mthis.connectingCallMgr[type][j]);
						if (index != -1) {
							_mthis.connectingCallMgr[type].splice(index, 1);
						}
					}

					return ret;
				}
			}
		}

		return false;
	};

	this.unholdCall = function(cid, tabPageId) {
		var currentCall = this.allCalls[cid];

		if (_mthis.connectingCallMgr[_mthis.VIDEO].length != 0 ||
			_mthis.connectingCallMgr[_mthis.DISCREET].length != 0 ||
			_mthis.connectingCallMgr[_mthis.HALFVOICE].length != 0 ||
			_mthis.connectingCallMgr[_mthis.VIDEOCONF].length != 0) {
			return false;
		};

		var toHoldCall;
		var checkArr = [_mthis.VOICE, _mthis.VOICECONF, _mthis.AMBIENCE];
		for (var i = 0; i < checkArr.length; i++) {
			var type = checkArr[i];

			for (var j = 0; j < _mthis.connectingCallMgr[type].length; j++) {
				if (_mthis.connectingCallMgr[type][j] != cid) {
					toHoldCall = _mthis.allCalls[_mthis.connectingCallMgr[type][j]];

					var ret = _mthis.holdHelper(toHoldCall, _mthis.connectingCallMgr[type][j], tabPageId);
					if (ret == true) {
						if (currentCall) {
							var type = currentCall.callType;
							_mthis.connectingCallMgr[type].push(cid);
						}

						var index = _mthis.connectingCallMgr[type].indexOf(_mthis.connectingCallMgr[type][j]);
						if (index != -1) {
							_mthis.connectingCallMgr[type].splice(index, 1);
						}
					}
					return ret;
				}
			}
		}
		return false;
	}

	this.holdHelper = function(call, cid, tabPageId) {
		if (call) {
			if (call["callee"] && call["callee"] == cloudICP.userInfo["isdn"]) {
				if (call.callType != _mthis.VOICECONF) {
					cloudICP.dispatch.voice.hold({
						"to": call["caller"],
						"cid": cid,
						"callback": function(data) {
							if (data["rsp"] != "0") {
								var retEvent = {
									"eventName": "OnHoldFailure",
									"rsp": data["rsp"],
									"value": {
										"peerid": "",
										"cid": ""
									}
								}
								cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnHoldFailure"].event = retEvent;
								sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnHoldFailure"]);
							}
						}
					});
				} else {
					cloudICP.dispatch.conf.holdConf({
						"to": call["caller"],
						"cid": cid,
						"callback": function(data) {
							if (data["rsp"] != "0") {
								var retEvent = {
									"eventName": "OnHoldFailure",
									"rsp": data["rsp"],
									"value": {
										"peerid": "",
										"cid": ""
									}
								}
								cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnHoldFailure"].event = retEvent;
								sendEvent2Page(0, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnHoldFailure"]);
							}
						}
					});
				}
				return true;
			} else if (call["caller"] && call["caller"] == cloudICP.userInfo["isdn"]) {
				if (call.callType != _mthis.VOICECONF) {
					cloudICP.dispatch.voice.hold({
						"to": call["callee"],
						"cid": cid,
						"callback": function(data) {
							if (data["rsp"] != "0") {
								var retEvent = {
									"eventName": "OnHoldFailure",
									"rsp": data["rsp"],
									"value": {
										"peerid": "",
										"cid": ""
									}
								}
								cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnHoldFailure"].event = retEvent;
								sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnHoldFailure"]);
							}
						}
					});
				} else {
					cloudICP.dispatch.conf.holdConf({
						"to": call["callee"],
						"cid": cid,
						"callback": function(data) {
							if (data["rsp"] != "0") {
								var retEvent = {
									"eventName": "OnHoldConfFailure",
									"rsp": data["rsp"],
									"value": {
										"confCode": "",
										"cid": ""
									}
								}
								cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnHoldConfFailure"].event = retEvent;
								sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnHoldConfFailure"]);
							}
						}
					});
				}
				return true;
			} else {
				return false;
			}
		} else {
			return false;
		}
	}

	// 确认是否有无法并发的通话存在
	this.isAnyCallExisted = function() {
		return (_mthis.connectingCallMgr[_mthis.VIDEO].length != 0 ||
			_mthis.connectingCallMgr[_mthis.DISCREET].length != 0 ||
			_mthis.connectingCallMgr[_mthis.HALFVOICE].length != 0 ||
			_mthis.connectingCallMgr[_mthis.VOICE].length != 0 ||
			_mthis.connectingCallMgr[_mthis.AMBIENCE].length != 0 ||
			_mthis.connectingCallMgr[_mthis.VOICECONF].length != 0 ||
			_mthis.connectingCallMgr[_mthis.VIDEOCONF].length != 0)
	}

	this.cleanUp = function() {
		_mthis.currentGoingConf = 0;
		_mthis.currentCallState = _mthis.IDLE;
		_mthis.callingCid = -1;
		_mthis.allCalls = {};


		_mthis.numberOfCall = [
			0, // voice
			0, // video
			0, // halfvoice
			0, // discreet
			0, // monitor
			0, // videodispatch
			0, // ambience
			0, // voiceconf
			0, // videoconf
		];

		_mthis.connectingCallMgr = [
			[], // voice
			[], // video
			[], // halfvoice
			[], // discreet
			[], // monitor
			[], // videodispatch
			[], // ambience
			[], // voiceconf
			[], // videoconf
		];

		_mthis.videoMediaInfoBuf = {

		}

		_mthis.holdMgr = [];

		_mthis.groupCallMgr = {};

		_mthis.confMgr = {};

		_mthis.userStatusMgr = {}
		_mthis.mediaModeMap.clear();
		// 以下几项原来不随登出重置，切换账号后仍会保留上一个账号的数据
		_mthis.confSubMgr = {};
		_mthis.broadcastFile = {};
		_mthis.broadcastBase64 = {};
		if (typeof cloudICP != "undefined" && cloudICP) {
			cloudICP.grpVolumeList = {};
		}
	}

	this.mediaModeMap = new Map();
	this.checkIsExist = function(param) {
		if (this.mediaModeMap.size === 0) {
			return true;
		} else {
			let mediaInfo = this.mediaModeMap.get(parseInt(param["cid"]));
			if (undefined == mediaInfo) {
				return false;
			}
			let switch_int = mediaInfo["switch"];
			if (switch_int == undefined || switch_int == parseInt(param["switch"])) {
				return false;
			} else {
				return true;
			}
		}
	};
	
	this.addMediaModeInfo = function(param) {
		let mediaInfo = {
			"type":  param["type"],
			"switch" : param["switch"]
		}
		// 写入时和读取、删除时统一使用数字作为键；原来写入用的是原始值，cid 为字符串时条目永远删不掉
		return this.mediaModeMap.set(parseInt(param["cid"]), mediaInfo);
	};
	
	this.delMediaModeInfo = function(cid) {
		return this.mediaModeMap.delete(parseInt(cid));
	};

	//	记录 内嵌窗口 相关信息 用来退出时 关闭内嵌窗口
	this.wssflowDemoMap = new Map();
	this.addWssflowDemoMap = function(cid , demo) {
		this.wssflowDemoMap.set(parseInt(cid), demo);
	}
	this.delWssflowDemoMap = function(cid) {
		var demo = this.wssflowDemoMap.get(parseInt(cid));
		if (demo != undefined && typeof demo.closeFunc === 'function') {
			demo.closeFunc();
		}
		this.wssflowDemoMap.delete(parseInt(cid));
	}

	this.cleanWssflowDemoMap = function() {
		this.wssflowDemoMap.forEach((item, key) => {
			if (item !== undefined && typeof item.closeFunc === 'function') {
				item.closeFunc();  // 调用 closeFunc 方法
			}
		});
		this.wssflowDemoMap.clear();
	}
};

function SENSITIVE_INFOS() {
	//敏感信息关键字,false表示部分保留，true便是全去敏
	this.infos = [
		["isdn", false], //成员号
		["seq", false], //序列号
		["session", true],
		["user", false],
		["localIP", false], //本地ip和端口
		["serverIP", false], //服务器ip和端口
		["remoteIP", false], //服务器ip和端口
		["password", true], //密码
		["serverip", false], //服务器ip和端口
		["ssotoken", true], //ssotoken
		["ipccserveripport", true], //服务器ip和端口
		//语音状态通知
		["callee", false], //主叫号
		["caller", false], //被叫号
		["targeter", false], //转接方
		["transfer", false], //被转接方
		["local", false], //本地ip和端口
		["server", false], //服务器ip和端口
		//视频状态通知
		["from", false], //主叫号
		["to", false], //被叫号
		["local_audio", false], //本地语音ip和端口
		["local_video", false], //本地视频ip和端口
		["server_audio", false], //服务器语音ip和端口
		["server_video", false], //服务器视频ip和端口
		//群组配置更新通知
		["departmentid", false], //部门id
		["group", false], //群组号
		["name", false], //群组名
		["setupdcid", false], //创建者用户号
		["rid", false], //接收方用户号，0：表示广播
		["dcpatchindex", false], //派接组序列号
		["grpnumber", false], //群组号
		["pgname", false], //群组名
		["groupnumber", false], //群组号
		["membergroup", false], //成员群组号
		["vpnid", false], //vpn号
		//短彩信更新通知
		["content", true], //消息内容
		["emerg_groupid", false], //紧急状态的群组ID
		["emerg_ueid", false], //紧急状态的终端ID
		["groupid", false], //群组号
		["attach", false], //彩信附件地址
		//GIS状态通知
		["cellname", false], //终端名称
		["location", false], //位置信息
		["cellid", false],

		//资源状态通知
		["speaker", false], //组呼状态通知，发言人
		["attaching", false], //注册状态通知,用户当前加入的组号
		["peerid", false],
		["speakid", false],
		["resid", false],
		["memberid", false],
		["localip", false],
		["newip", false],
		//创建会议通知
		["passcode", true], //密码
		["ObhId", false],
		["SpeakerId", false],
		//音视频会议通知
		["Number", false], //成员号码
		["Name", false], //成员名称
		["number", false],
		["owner", false], //上墙发起者名称
		["termName", false], //终端名称
	];

	/**
	 * 处理敏感信息
	 */
	this.moveSensitiveInfo = function(data) {
		var strReturn = ('' + data).slice(0);
		for (var i = 0; i < this.infos.length; i++) {
			var targetInfo = this.infos[i][0];
			var isSecret = this.infos[i][1];
			var patternStr = '"' + targetInfo + '[\\\\"]"?.?:.?[\\\\"]?"?([\\w\\.]*?)[\\\\"]?"?[,}]';
			var parten = new RegExp(patternStr);
			var resArr = strReturn.match(parten);
			for (var it in resArr) {
				var strReplace = resArr[it];
				var reg = /:.*?([\w\.]+).*?[,}]/;
				var texts = reg.exec(strReplace);
				if (!texts) {
					break;
				}
				var text = "";
				if (!isSecret) {
					text = '****' + texts[1].charAt(texts[1].length - 1);
				} else {
					text = '*****';
				}
				var strRes = strReplace.replace(texts[1], text);
				strReturn = strReturn.replace(strReplace, strRes);
			}
		}
		return strReturn;
	};
}

if (!String.prototype.format) {
	String.prototype.format = function() {
		var args = arguments;
		return this.replace(/{(\d+)}/g, function(match, number) {
			return typeof args[number] != 'undefined' ?
				args[number] :
				match;
		});
	};
}

ICPSDK_Util.prototype.parseMediaData = function(buf, data) {
    // 创建 DataView 用于解析二进制数据
    let view = new DataView(buf);

    // 读取 result（1 字节）
    let result = view.getUint32(0, true);
	data["result"] = result;
	// console.debug("result:" + result);

    // 读取 rsp（4 字节）
    let rsp = view.getUint32(4, true);  // 从第 1 字节开始读取 4 字节
	data["rsp"] = rsp;
	// console.debug("rsp:" + rsp);
	
    // 读取 format（16 字节）
    let format = '';
    for (let i = 8; i < 24; i++) {
    const charCode = view.getUint8(i);
		if (charCode === 0) break;  // 遇到填充字节 (null) 时停止
		format += String.fromCharCode(charCode);
	}
	data["format"] = format;
	// console.debug("format:" + format);

    // 读取 len（4 字节）
    let len = view.getUint32(24, true);
	data["len"] = len;
	// console.debug("len:" + len);

    // 读取 cid（4 字节）
    let cid = view.getUint32(28, true);
	data["cid"] = cid;
	// console.debug("cid:" + cid);

    // 读取 isdn（8 字节）
	let isdn = view.getBigUint64(32, true);
    data["isdn"] = isdn.toString();

    // 读取 buf（len 字节）
    let dataArray = new Uint8Array(buf, 40, len);
	data["data"] = dataArray;

    // 可以根据需要对 data 进行进一步的处理，例如解码 base64 数据等
}

ICPSDK_Util.prototype.convertTimezone = function (dateString, targetTimezone) {
	try {
		const formatter = new Intl.DateTimeFormat("en-US", {
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
			hour12: false,
			timeZone: targetTimezone,
		});

		const parts = formatter.formatToParts(new Date(dateString));
		const year = parts.find((part) => part.type === "year").value;
		const month = parts.find((part) => part.type === "month").value;
		const day = parts.find((part) => part.type === "day").value;
		const hour = parts.find((part) => part.type === "hour").value;
		const minute = parts.find((part) => part.type === "minute").value;
		const second = parts.find((part) => part.type === "second").value;
		const formattedDate = `${year}-${month}-${day} ${hour}:${minute}:${second}`;

		return formattedDate;
	} catch (error) {
		return null;
	}
}

/**
 * 异步发送日志数据到服务器
 * @param {string} logLevel - 日志级别 ('error', 'warn', 'info', 'debug')
 * @param {string} logContent - 日志内容
 * @returns {Promise<object>} - 服务器返回的数据
 */
ICPSDK_Util.prototype.serverLogger = async function (logLevel, logContent) {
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
};

/**
 * send restful request
 * @param {string} param.url: the dst url
 * @param {string} param.type: the request method
 * @param {object} param.data: the body data
 * @param {function} param.callback: handle response function
 */
ICPSDK_Util.prototype.restfulRequest = function (param) {
	if (param["value"] != undefined) {
		param = param.value;
	}
	if(param.ackflag) {
		if (cloudICP.util.callStatusMgr.videoMediaInfoBuf[param["cid"]]["ackSendFlag"]) {
			cloudICP.util.log(undefined, { "logLevel": "warn", "logMsg": "send ack flag to sdkserver(cid=" + param["cid"] + ") was done." });
			return;
		}
		cloudICP.util.callStatusMgr.videoMediaInfoBuf[param["cid"]]["ackSendFlag"] = true;
		cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "send ack flag to sdkserver(cid=" + param["cid"] + ")." });
	}
	var ajaxCfg = {
		"url": param.url,
		"type": param.type,
		"async": false,
		"data": param.data,
		"callback": param.callback
	};
	cloudICP.util.ajax(ajaxCfg);
}


ICPSDK_Util.prototype.xmlToJson = function (xml) {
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
                let childObj = cloudICP.util.xmlToJson(item);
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


