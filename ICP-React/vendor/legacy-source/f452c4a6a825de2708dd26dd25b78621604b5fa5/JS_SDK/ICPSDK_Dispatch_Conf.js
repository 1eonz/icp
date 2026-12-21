function ICPSDK_Dispatch_Conf() {
    this.MAX_CONF_ID = "9223372036854775807";

    this.chairName = "chairman";

    this.MAX_CONF_NUM = 1;

    this.MAX_MEMBER_NUM = 244;
};

/**
 * createConf
 * @param {
    *  isVideo :
    *  memberInfos : [
    *   {
    *       "number": 
    *       "name":
    *       "isCamera":
    *       "isWatchOnly"
    *       "h265"
    *   }
    *  ]
    *  callback:
    * }
*/
ICPSDK_Dispatch_Conf.prototype.createConf = function(param) {
    cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (param["value"] != undefined) {
        param = param.value;
    }
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "createConf: param is invalid"
        });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "createConf: callback is not a function"
        });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };
    if (!param["fmt"])
    {
        cloudICP.util.callStatusMgr.fmt = "1080P";
    }
    else
    {
        cloudICP.util.callStatusMgr.fmt = param["fmt"];
    }
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "createConf: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (cloudICP.util.callStatusMgr.currentCallState == cloudICP.util.callStatusMgr.RINGING && undefined == param["time"] && undefined == param["timeZone"]) {
        result["rsp"] = "-4";
        result["desc"] = "createConf: There is a call is ringing."
        param["callback"](result);
        return;
    }

    if (-1 !== cloudICP.config["mode"].indexOf("explore") && JSON.parse(param["isVideo"])) {
        if (!param["playerContainerID"]) {
            result["desc"] = "createConf: The playerContainerID is invalid";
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
            result["desc"] = "createConf: The playerContainerID is invalid";
            param["callback"](result);
            return;
        }	
    }

    var strWindowinfo = {};
    if (param["windowInfo"] == undefined || undefined == param["windowInfo"]["mode"] || !cloudICP.util.checkmode(
            param["windowInfo"]["mode"])) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "warn",
            "logMsg": "createConf: The mode is invalid, use defult value " + cloudICP.config["mode"]
        });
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
        if (-1 !== cloudICP.config["mode"].indexOf("explore") && param["isVideo"]) {
            strWindowinfo["playerContainerID"] = param["playerContainerID"];
        }
        if (-1 == cloudICP.config["mode"].indexOf("explore")) {
            if ("wssflow" == strWindowinfo["mode"]) { //推流模式
                if (undefined !=cloudICP.util.callStatusMgr.wssflowModeCids &&
                            Object.keys(cloudICP.util.callStatusMgr.wssflowModeCids).length >= 16) {
        
                            result["desc"] = "createConf: the number of window in wssflow mode is greater than 16.";
                            param["callback"](result);
                            return;
                        }
                if (undefined == param["windowInfo"]["width"] || !cloudICP.util.isNumber(param["windowInfo"][
                        "width"
                    ]) || param["windowInfo"]["width"] > 2147483647 || param["windowInfo"]["width"] < 0) {
                    result["desc"] = "createConf: The width is invalid.";
                    param["callback"](result);
                    return;
                }
                if (undefined == param["windowInfo"]["height"] || !cloudICP.util.isNumber(param["windowInfo"][
                        "height"
                    ]) || param["windowInfo"]["height"] > 2147483647 || param["windowInfo"]["height"] < 0) {
                    result["desc"] = "createConf: The height is invalid.";
                    param["callback"](result);
                    return;
                }
            } else if ("window" == strWindowinfo["mode"]) { //弹窗模式
                if (!cloudICP.util.checkWindowParam(param["windowInfo"]["posX"])) {
                    result["desc"] += "createConf: The posX is invalid, use defult value 400; ";
                    strWindowinfo["posX"] = 400;
                }
                if (!cloudICP.util.checkWindowParam(param["windowInfo"]["posY"])) {
                    result["desc"] += "createConf: The posY is invalid, use defult value 400; ";
                    strWindowinfo["posY"] = 400;
                }
                if (!cloudICP.util.checkWindowParam(param["windowInfo"]["width"])) {
                    result["desc"] += "createConf: The width is invalid, use defult value 640; ";
                    strWindowinfo["width"] = 640;
                }
                if (!cloudICP.util.checkWindowParam(param["windowInfo"]["height"])) {
                    result["desc"] += "createConf: The height is invalid, use defult value 480; ";
                    strWindowinfo["height"] = 480;
                }
                if (undefined == param["windowInfo"]["showToolbar"] || !cloudICP.util.checkshowToolbar(param[
                        "windowInfo"]["showToolbar"])) {
                    result["desc"] += "createConf: The showToolbar is invalid, use defult value 1; ";
                    strWindowinfo["showToolbar"] = 1;
                }
                if (undefined == param["windowInfo"]["buttonIDs"] || !cloudICP.util.checkbuttonIDs(param["windowInfo"][
                        "buttonIDs"
                    ])) {
                    result["desc"] += "createConf: The buttonIDs is invalid, use defult value 0; ";
                    strWindowinfo["buttonIDs"] = 0;
                }
            } else {
                result["desc"] = "createConf: The mode is invalid.";
                param["callback"](result);
                return;
            }
        }
    } else {
        strWindowinfo["showToolbar"] = 1;
        strWindowinfo["buttonIDs"] = 0;
        strWindowinfo["width"] = 800;
        strWindowinfo["height"] = 450;
    }
    if (undefined == param["time"] && undefined == param["timeZone"]) {
        cloudICP.util.callStatusMgr.windowInfos[2147483647] = strWindowinfo;
    }

    var callStatusMgr = cloudICP.util.callStatusMgr;

    if (callStatusMgr.currentGoingConf != 0 && undefined == param["time"] && undefined == param["timeZone"]) {
        result["rsp"] = "-5";
        result["desc"] = "createConf: The number of conf is limited to " + this.MAX_CONF_NUM;
        param["callback"](result);
        return;
    }

    if (param["isVideo"] != "false" && undefined == param["time"] && undefined == param["timeZone"]) {
        if (callStatusMgr.numberOfCall[callStatusMgr.VIDEO] + callStatusMgr.numberOfCall[callStatusMgr.VIDEOCONF] >= cloudICP.dispatch.video.MAX_VIDEO_DIAL_NUM || 
            cloudICP.dispatch.video.currentVideoAbility >= cloudICP.dispatch.video.MAX_VIDEO_ABILITY) {
            result["rsp"] = "-7";
            result["desc"] = "createConf: The ability of video conf is limited";
            param["callback"](result);
            return;
        }
    }


    if (callStatusMgr.isAnyCallExisted() && undefined == param["time"] && undefined == param["timeZone"]) {
        result["rsp"] = "-6";
        result["desc"] = "createConf: This call is conflicted with other calls";
        param["callback"](result);
        return;
    }

    var tmpMemberInfos = param["memberInfos"].slice();

    var tmpArr = []
    var isHaveChairMan = false;

    for (var index = 0; index < tmpMemberInfos.length; index++) {
        if (tmpMemberInfos[index]["number"] == cloudICP.userInfo["isdn"]) {
            isHaveChairMan = true;
        } else {
            if (tmpMemberInfos[index]["isWatchOnly"] == "true") {
                result["rsp"] = "-2";
                result["desc"] = "createConf: memberInfos is invalid";
                param["callback"](result);
                return;
            }
        }
    }

    if (!isHaveChairMan) {
        tmpMemberInfos.push({
            "number": cloudICP.userInfo["isdn"],
            "name": cloudICP.dispatch.conf.chairName,
            "isCamera": "false",
            "isWatchOnly": "false",
            "h265": "false"
        });
    }

    for (var index = 0; index < tmpMemberInfos.length; index++) {
        tmpArr.push(tmpMemberInfos[index]["number"]);
    }

    var retArr = cloudICP.util.findDuplicates(tmpArr);

    if (retArr.length != 0) {
        result["rsp"] = "-2";
        result["desc"] = "createConf: memberInfos is invalid";
        param["callback"](result);
        return;
    }

    if (tmpMemberInfos.length > cloudICP.dispatch.conf.MAX_MEMBER_NUM) {
        result["rsp"] = "-8";
        result["desc"] = "createConf: memberInfos is out of size";
        param["callback"](result);
        return;
    }

    var confInfo = {
        "isVideo": param["isVideo"],
        "isRecorded": "false",
        "confrate": param["confRate"]
    };
    if (param["subject"] != undefined) {
        confInfo["subject"] = param["subject"];
    }
    
    var requestParam = {
        "opt": "create",
        "param": {
            "confInfo": confInfo,
            "memberInfos": tmpMemberInfos
        }
    };

    if (undefined != param["time"]) {
        requestParam["param"]["confInfo"]["time"] = param["time"];
    }
    if (undefined != param["timeZone"]) {
        requestParam["param"]["confInfo"]["timeZone"] = param["timeZone"];
    }
    if (undefined != param["timeZoneName"]) {
        requestParam["param"]["confInfo"]["timeZoneName"] = param["timeZoneName"];
    }
    if (undefined != param["casConfParam"]) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
            param["callback"](data);
        }
    }
    cloudICP.util.ajax(ajaxCfg);
    };

/**
 * joinConf
 * @param {
 *  confId : ,
 *  fmt : ,
 *  unifiedAccessCode: ,
 *  passcode: ,
 *  isVideo: 
 *  callback :
 * }
 */
ICPSDK_Dispatch_Conf.prototype.joinConf = function(param) {
    cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (param["value"] != undefined) {
        param = param.value;
    }
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "joinConf: param is invalid"
        });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "joinConf: callback is not a function"
        });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "joinConf: The user does not logined";
        param["callback"](result);
        return;
    }

    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "joinConf: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.isNumericString(param["unifiedAccessCode"])) {
        result["desc"] = "joinConf: unifiedAccessCode is invalid";
        param["callback"](result);
        return;
    }

    if (param["passcode"] != "" && !cloudICP.util.isNumber(param["passcode"])) {
        result["desc"] = "joinConf: passcode is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.isBool(param["isVideo"])) {
        result["desc"] = "joinConf: isVideo is invalid";
        param["callback"](result);
        return;
    }

    if (!param["fmt"]) {
        param["fmt"] = "1080P";
    }

    var fmts = ["4K","2K","1080P", "720P", "D1", "CIF", "QCIF", "GCIF"];
    if (param["fmt"] && !cloudICP.util.includes(fmts, param["fmt"])) {
        result["desc"] = "joinConf: The fmt is invalid";
        param["callback"](result);
        return;
    }

    if (-1 !== cloudICP.config["mode"].indexOf("explore") && param["isVideo"]) {
        if (!param["playerContainerID"]) {
            result["desc"] = "joinConf: The playerContainerID is invalid";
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
            result["desc"] = "joinConf: The playerContainerID is invalid";
            param["callback"](result);
            return;
        }
    }

    var strWindowinfo = {};
    if (param["windowInfo"] == undefined || undefined == param["windowInfo"]["mode"] || !cloudICP.util.checkmode(
            param["windowInfo"]["mode"])) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "warn",
            "logMsg": "joinConf: The mode is invalid, use defult value " + cloudICP.config["mode"]
        });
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
                    result["desc"] = "joinConf: The width is invalid.";
                    param["callback"](result);
                    return;
                }
                if (undefined == param["windowInfo"]["height"] || !cloudICP.util.isNumber(param["windowInfo"][
                        "height"
                    ]) || param["windowInfo"]["height"] > 2147483647 || param["windowInfo"]["height"] < 0) {
                    result["desc"] = "joinConf: The height is invalid.";
                    param["callback"](result);
                    return;
                }
            } else if ("window" == strWindowinfo["mode"]) { //弹窗模式
                if (!cloudICP.util.checkWindowParam(param["windowInfo"]["posX"])) {
                    result["desc"] += "joinConf: The posX is invalid, use defult value 400; ";
                    strWindowinfo["posX"] = 400;
                }
                if (!cloudICP.util.checkWindowParam(param["windowInfo"]["posY"])) {
                    result["desc"] += "joinConf: The posY is invalid, use defult value 400; ";
                    strWindowinfo["posY"] = 400;
                }
                if (!cloudICP.util.checkWindowParam(param["windowInfo"]["width"])) {
                    result["desc"] += "joinConf: The width is invalid, use defult value 640; ";
                    strWindowinfo["width"] = 640;
                }
                if (!cloudICP.util.checkWindowParam(param["windowInfo"]["height"])) {
                    result["desc"] += "joinConf: The height is invalid, use defult value 480; ";
                    strWindowinfo["height"] = 480;
                }
                if (undefined == param["windowInfo"]["showToolbar"] || !cloudICP.util.checkshowToolbar(param[
                        "windowInfo"]["showToolbar"])) {
                    result["desc"] += "joinConf: The showToolbar is invalid, use defult value 1; ";
                    strWindowinfo["showToolbar"] = 1;
                }
                if (undefined == param["windowInfo"]["buttonIDs"] || !cloudICP.util.checkbuttonIDs(param["windowInfo"][
                        "buttonIDs"
                    ])) {
                    result["desc"] += "joinConf: The buttonIDs is invalid, use defult value 0; ";
                    strWindowinfo["buttonIDs"] = 0;
                }
            } else {
                result["desc"] = "joinConf: The mode is invalid.";
                param["callback"](result);
                return;
            }
        }
    }

    if (cloudICP.util.callStatusMgr.currentCallState == cloudICP.util.callStatusMgr.RINGING) {
        result["rsp"] = "-4";
        result["desc"] = "joinConf: There is a call is ringing."
        param["callback"](result);
        return;
    }

    var callStatusMgr = cloudICP.util.callStatusMgr;

    callStatusMgr.windowInfos[param["unifiedAccessCode"]] = strWindowinfo;
    if (callStatusMgr.currentGoingConf != 0) {
        result["rsp"] = "-5";
        result["desc"] = "joinConf: The number of conf is limited to " + this.MAX_CONF_NUM;
        param["callback"](result);
        return;
    }

    if (param["isVideo"] != "false") {
        if (callStatusMgr.numberOfCall[callStatusMgr.VIDEO] + callStatusMgr.numberOfCall[callStatusMgr.VIDEOCONF] >= cloudICP.dispatch.video.MAX_VIDEO_DIAL_NUM || 
            cloudICP.dispatch.video.currentVideoAbility >= cloudICP.dispatch.video.MAX_VIDEO_ABILITY) {
            result["rsp"] = "-7";
            result["desc"] = "joinConf: The ability of video conf is limited";
            param["callback"](result);
            return;
        }
    }


    if (callStatusMgr.isAnyCallExisted()) {
        result["rsp"] = "-6";
        result["desc"] = "joinConf: This call is conflicted with other calls";
        param["callback"](result);
        return;
    }

    // 麦克风权限检查：denied 时通过 callback 提示(rsp:-9)，不阻断业务流程
    checkMicPermissionSafe('joinConf', param);

    var requestParam = {
        "opt": "join",
        "param": {
            "confId": param["confId"],
            "fmt": param["fmt"],
            "video_format": cloudICP.config.cameraInfo.toString(),
            "audio_format": "1",
            "unifiedAccessCode": param["unifiedAccessCode"],
            "passcode": param["passcode"],
            "isVideo": param["isVideo"]
        }
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
            param["callback"](data);
        }
    }
    cloudICP.util.ajax(ajaxCfg);
};

/**
 * acceptAudioConf
 * @param {
    *  cid :
    *  callback :
    * }
*/
ICPSDK_Dispatch_Conf.prototype.acceptAudioConf = function(param) {
    cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (param["value"] != undefined) {
        param = param.value;
    }
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "acceptAudioConf: param is invalid"
        });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "acceptAudioConf: callback is not a function"
        });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "acceptAudioConf: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkCid(param["cid"])) {
        result["desc"] = "acceptAudioConf: cid is invalid";
        param["callback"](result);
        return;
    }

    var calls =  cloudICP.util.callStatusMgr.allCalls;
    if (calls[param["cid"]] && calls[param["cid"]]["callState"] >=  cloudICP.util.callStatusMgr.CONNECTING) {
        result["rsp"] = "-40002";
        result["desc"] = "";
        param["callback"](result);
        return;
    }

    var callStatusMgr =  cloudICP.util.callStatusMgr;

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        var strWindowinfo = {};
        strWindowinfo["opt"] = "audioAccept";
        strWindowinfo["cid"] = param["cid"];
        callStatusMgr.windowInfos[param["cid"]] = strWindowinfo;
    }

    if (callStatusMgr.currentGoingConf != 0) {
        result["rsp"] = "-5";
        result["desc"] = "acceptAudioConf: The number of conf is limited to " + this.MAX_CONF_NUM;
        param["callback"](result);
        return;
    }
    if (callStatusMgr.connectingCallMgr[callStatusMgr.VIDEO].length != 0 ||
        callStatusMgr.connectingCallMgr[callStatusMgr.DISCREET].length != 0 ||
        callStatusMgr.connectingCallMgr[callStatusMgr.HALFVOICE].length != 0 ||
        callStatusMgr.connectingCallMgr[callStatusMgr.VIDEOCONF].length != 0 ) {
        result["rsp"] = "-4";
        result["desc"] = "acceptAudioConf: The call is conflicted with other calls"
        param["callback"](result);
        return;  
    };

    var requestParam = {
        "opt": "audioAccept",
        "cid": param["cid"],
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
        }
    }
    cloudICP.util.ajax(ajaxCfg);
};

/**
 * acceptVideoConf
 * @param {
    *  cid :
    *  windowInfo: {
    *      width:
    *      height:
    *      posX:
    *      posY:
    *  }
    *  callback :
    * }
*/
ICPSDK_Dispatch_Conf.prototype.acceptVideoConf = function(param) {
    cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (param["value"] != undefined) {
        param = param.value;
    }
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "acceptVideoConf: param is invalid"
        });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "acceptVideoConf: callback is not a function"
        });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "acceptVideoConf: The user does not logined";
        param["callback"](result);
        return;
    }

    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkCid(param["cid"])) {
        result["desc"] = "acceptVideoConf: cid is invalid";
        param["callback"](result);
        return;
    }

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        if (!param["playerContainerID"]) {
            result["desc"] = "acceptVideoConf: The playerContainerID is invalid";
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
            result["desc"] = "acceptVideoConf: The playerContainerID is invalid";
            param["callback"](result);
            return;
        }
    }

    var strWindowinfo = {};
    if (param["windowInfo"] == undefined || undefined == param["windowInfo"]["mode"] || !cloudICP.util.checkmode(
            param["windowInfo"]["mode"])) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "warn",
            "logMsg": "acceptVideoConf: The mode is invalid, use defult value " + cloudICP.config["mode"]
        });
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
        }else {
            if ("wssflow" == strWindowinfo["mode"]) { //推流模式
                if (undefined == param["windowInfo"]["width"] || !cloudICP.util.isNumber(param["windowInfo"][
                        "width"
                    ]) || param["windowInfo"]["width"] > 2147483647 || param["windowInfo"]["width"] < 0) {
                    result["desc"] = "acceptVideoConf: The width is invalid.";
                    param["callback"](result);
                    return;
                }

                if (undefined == param["windowInfo"]["height"] || !cloudICP.util.isNumber(param["windowInfo"]["height"]) || param["windowInfo"]["height"] > 2147483647 || param["windowInfo"]["height"] < 0) {
                    result["desc"] = "acceptVideoConf: The height is invalid.";
                    param["callback"](result);
                    return;
                }
            } else if ("window" == strWindowinfo["mode"]) {//弹窗模式
                if (!cloudICP.util.checkWindowParam(param["windowInfo"]["posX"])) {
                    result["desc"] += "acceptVideoConf: The posX is invalid, use defult value 400; ";
                    strWindowinfo["posX"] = 400;
                }
                if (!cloudICP.util.checkWindowParam(param["windowInfo"]["posY"])) {
                    result["desc"] += "acceptVideoConf: The posY is invalid, use defult value 400; ";
                    strWindowinfo["posY"] = 400;
                }
                if (!cloudICP.util.checkWindowParam(param["windowInfo"]["width"])) {
                    result["desc"] += "acceptVideoConf: The width is invalid, use defult value 640; ";
                    strWindowinfo["width"] = 640;
                }
                if (!cloudICP.util.checkWindowParam(param["windowInfo"]["height"])) {
                    result["desc"] += "acceptVideoConf: The height is invalid, use defult value 480; ";
                    strWindowinfo["height"] = 480;
                }
                if (undefined == param["windowInfo"]["showToolbar"] || !cloudICP.util.checkshowToolbar(param["windowInfo"]["showToolbar"])) {
                    result["desc"] += "acceptVideoConf: The showToolbar is invalid, use defult value 1; ";
                    strWindowinfo["showToolbar"] = 1;
                }
                if (undefined == param["windowInfo"]["buttonIDs"] || !cloudICP.util.checkbuttonIDs(param["windowInfo"]["buttonIDs"])) {
                    result["desc"] += "acceptVideoConf: The buttonIDs is invalid, use defult value 0; ";
                    strWindowinfo["buttonIDs"] = 0;
                }
            } else {
                result["desc"] = "acceptVideoConf: The mode is invalid.";
                param["callback"](result);
                return;
            }
        }
        strWindowinfo["iCid"] = param["cid"];
    } else {
        strWindowinfo["showToolbar"] = 1;
        strWindowinfo["buttonIDs"] = 0;
        strWindowinfo["iCid"] = param["cid"];
        strWindowinfo["width"] = 1280;
        strWindowinfo["height"] = 720;
    }

    var calls =  cloudICP.util.callStatusMgr.allCalls;
    if (calls[param["cid"]] && calls[param["cid"]]["callState"] >=  cloudICP.util.callStatusMgr.CONNECTING) {
        result["rsp"] = "-40002";
        result["desc"] = "";
        param["callback"](result);
        return;
    }

    var callStatusMgr = cloudICP.util.callStatusMgr;
    callStatusMgr.windowInfos[param["cid"]] = strWindowinfo;
    if (callStatusMgr.currentGoingConf != 0) {
        result["rsp"] = "-5";
        result["desc"] = "acceptVideoConf: The number of conf is limited to " + this.MAX_CONF_NUM;
        param["callback"](result);
        return;
    }
    if (callStatusMgr.connectingCallMgr[callStatusMgr.VIDEO].length != 0 ||
        callStatusMgr.connectingCallMgr[callStatusMgr.DISCREET].length != 0 ||
        callStatusMgr.connectingCallMgr[callStatusMgr.HALFVOICE].length != 0 ||
        callStatusMgr.connectingCallMgr[callStatusMgr.VIDEOCONF].length != 0 ) {
        result["rsp"] = "-4";
        result["desc"] = "acceptVideoConf: The call is conflicted with other calls"
        param["callback"](result);
        return;  
    };

    var requestParam = {
        "opt": "videoAccept",
        "cid": param["cid"],
        "param": {
            "video_format": cloudICP.config.cameraInfo.toString(16),
            "audio_format": "1"
        }
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
            param["callback"](data);
        }
    }
    cloudICP.util.ajax(ajaxCfg);
};

/**
 * rejectAudioConf
 * @param {
    *  cid :
    *  callback :
    * }
*/
ICPSDK_Dispatch_Conf.prototype.rejectAudioConf = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "rejectAudioConf: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "rejectAudioConf: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "rejectAudioConf: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkCid(param["cid"])) {
        result["desc"] = "rejectAudioConf: cid is invalid";
        param["callback"](result);
        return;
    }

    var calls =  cloudICP.util.callStatusMgr.allCalls;
    if (calls[param["cid"]] && calls[param["cid"]]["callState"] >= cloudICP.util.callStatusMgr.CONNECTING) {
        var str;
        if (calls[param["cid"]]["callState"] == cloudICP.util.callStatusMgr.CONNECTING) {
            str = "rejectAudioConf: The cid is answered";
        } else if (calls[param["cid"]]["callState"] == cloudICP.util.callStatusMgr.HOLD) {
            str = "rejectAudioConf: The cid is holded";
        } else if (calls[param["cid"]]["callState"] == cloudICP.util.callStatusMgr.RELEASE) {
            str = "rejectAudioConf: The cid is ended";
        } else {
            str = "rejectAudioConf: The cid is invalid";
        }
        result["rsp"] = "-4";
        result["desc"] = str;
        param["callback"](result);
        return;
    }
    
    var requestParam = {
        "opt": "audioReject",
        "cid": param["cid"],
    };

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
                        sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE,'value': param["cid"]});
                    }
                } else {
                    var mediaParam =
                        "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}}".format(
                            parseInt(param["cid"])
                        );
    
                    cloudICP.dispatch.webSocket.sendDataToMediaSDK(mediaParam, true);
                }

                var callStatusMgr = cloudICP.util.callStatusMgr;
                callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.RELEASE,  {"value": {"cid": param["cid"]}});
            }

            param["callback"](data);
        }
    }
    cloudICP.util.ajax(ajaxCfg);
};

/**
 * rejectVideoConf
 * @param {
    *  cid :
    *  callback :
    * }
*/
ICPSDK_Dispatch_Conf.prototype.rejectVideoConf = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "rejectVideoConf: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "rejectVideoConf: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "rejectVideoConf: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkCid(param["cid"])) {
        result["desc"] = "rejectVideoConf: cid is invalid";
        param["callback"](result);
        return;
    }

    var calls =  cloudICP.util.callStatusMgr.allCalls;
    if (calls[param["cid"]] && calls[param["cid"]]["callState"] >= cloudICP.util.callStatusMgr.CONNECTING) {
        var str;
        if (calls[param["cid"]]["callState"] == cloudICP.util.callStatusMgr.CONNECTING) {
            str = "rejectVideoConf: The cid is answered";
        } else if (calls[param["cid"]]["callState"] == cloudICP.util.callStatusMgr.HOLD) {
            str = "rejectVideoConf: The cid is holded";
        } else if (calls[param["cid"]]["callState"] == cloudICP.util.callStatusMgr.RELEASE) {
            str = "rejectVideoConf: The cid is ended";
        } else {
            str = "rejectVideoConf: The cid is invalid";
        }
        result["rsp"] = "-4";
        result["desc"] = str;
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "videoReject",
        "cid": param["cid"],
    };

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
                        sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE,'value': param["cid"]});
                    }
                } else {
                    var mediaParam =
                        "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}}".format(
                            parseInt(param["cid"])
                        );
    
                    cloudICP.dispatch.webSocket.sendDataToMediaSDK(mediaParam, true);
                }

                var callStatusMgr = cloudICP.util.callStatusMgr;
                callStatusMgr.updateCallStatus(callStatusMgr.VIDEOCONF, callStatusMgr.RELEASE,  {"value": {"cid": param["cid"]}});
            }

            param["callback"](data);
        }
    }
    cloudICP.util.ajax(ajaxCfg);
};

/**
 * addConfMembers @param {
 *  confId :
 *  memberInfos : [
 *   {
 *       "number": 
 *       "name":
 *       "isCamera":
 *       "isWatchOnly":
 *       "h265":
 *   }
 *  ]
 *  callback :
 * }
 */
ICPSDK_Dispatch_Conf.prototype.addConfMembers = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "addConfMembers: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "addConfMembers: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "addConfMembers: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "addConfMembers: confId is invalid";
        param["callback"](result);
        return;
    }

    // TODO: 会议人数规格需要确认。
    if (!(param["memberInfos"] && Array.isArray(param["memberInfos"]) && param["memberInfos"].length > 0)) {
        result["desc"] = "addConfMembers: memberInfos is invalid";
        param["callback"](result);
        return;
    }

    var length = param["memberInfos"].length;
    for (var i = 0; i < length; i++) {
        var user = param["memberInfos"][i];
        if (!cloudICP.util.checkConfMemberNumber(user["number"])) {
            result["desc"] = "addConfMembers: number is invalid";
            param["callback"](result);
            return;
        }

        if (!user["name"]) {
            result["desc"] = "addConfMembers: name is invalid";
            param["callback"](result);
            return;
        }

        if (!cloudICP.util.isBool(user["isCamera"])) {
            result["desc"] = "addConfMembers: isCamera is invalid";
            param["callback"](result);
            return;
        }

        if (!cloudICP.util.isBool(user["isWatchOnly"])) {
            result["desc"] = "addConfMembers: isWatchOnly is invalid";
            param["callback"](result);
            return;
        }

        if (!cloudICP.util.isBool(user["h265"])) {
            result["desc"] = "addConfMembers: h265 is invalid";
            param["callback"](result);
            return;
        }
    }

    var tmpArr = []
    var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];

    // 检查当前会议状态
    if (confInfo != undefined) {
        if (cloudICP.userInfo["isdn"] != confInfo["value"]["confStatus"]["chair"]) {
            result["rsp"] = "-5";
            result["desc"] = "addConfMembers: The permission of chairman is required.";
            param["callback"](result);
            return;
        }

        if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
            result["rsp"] = "-6";
            result["desc"] = "addConfMembers: The chairman is leaved.";
            param["callback"](result);
            return;
        }

        if (confInfo["confMembersStatus"] && param["memberInfos"].length + confInfo["confMembersStatus"].length > cloudICP.dispatch.conf.MAX_MEMBER_NUM) {
            result["rsp"] = "-9";
            result["desc"] = "addConfMembers: memberInfos is out of size";
            param["callback"](result);
            return;
        }
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "addConfMembers: The member is leaved.";
        param["callback"](result);
        return;
    }

    for (var index = 0; index < param["memberInfos"].length; index++) {
        if (param["memberInfos"][index]["number"] == cloudICP.userInfo["isdn"]) {
            result["rsp"] = "-2";
            result["desc"] = "addConfMembers: memberInfos is invalid";
            param["callback"](result);
            return;
        } else {
            if (param["memberInfos"][index]["isWatchOnly"] == "true") {
                result["rsp"] = "-2";
                result["desc"] = "addConfMembers: memberInfos is invalid";
                param["callback"](result);
                return;
            }
        }
        tmpArr.push(param["memberInfos"][index]["number"]);


        var userStatus = cloudICP.util.callStatusMgr.userStatusMgr[param["memberInfos"][index]["number"]];
        if (userStatus != undefined && userStatus == "4021") {
            result["rsp"] = "-8";
            result["desc"] = "addConfMembers: The member is rigning.";
            param["callback"](result);
            return;
        }
    }
    var retArr = cloudICP.util.findDuplicates(tmpArr);

    if (retArr.length != 0) {
        result["rsp"] = "-2";
        result["desc"] = "addConfMembers: memberInfos is invalid";
        param["callback"](result);
        return;
    }

    if (param["memberInfos"].length> cloudICP.dispatch.conf.MAX_MEMBER_NUM) {
        result["rsp"] = "-9";
        result["desc"] = "addConfMembers: memberInfos is out of size";
        param["callback"](result);
        return;
    }
   
    var requestParam = {
        "opt": "addMembers",
        "param": {
            "confId": param["confId"],
            "memberInfos": param["memberInfos"]
        }
    };

    if (param["casConfParam"] != undefined) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * hangupConfMember @param {
*  confId :
*  memberInfo : {
*       "number":
*   }
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.hangupConfMember = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "hangupConfMember: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "hangupConfMember: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "hangupConfMember: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "hangupConfMember: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["memberInfo"]["number"])) {
        result["desc"] = "hangupConfMember: number is invalid";
        param["callback"](result);
        return;
    }

    var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];
    if (confInfo != undefined) {
        if (cloudICP.userInfo["isdn"] != confInfo["value"]["confStatus"]["chair"]) {
            result["rsp"] = "-5";
            result["desc"] = "hangupConfMember: The permission of chairman is required.";
            param["callback"](result);
            return;
        }

        if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
            result["rsp"] = "-6";
            result["desc"] = "hangupConfMember: The chairman is leaved.";
            param["callback"](result);
            return;
        }

        for (var index = 0; index < confInfo["value"]["confMembersStatus"].length; index++) {
            var confMember = confInfo["value"]["confMembersStatus"][index];

            if (confMember["number"] == param["memberInfo"]["number"] && (confMember["participantStatus"] == "Disconnected" || 
            confMember["participantStatus"] == "Connecting")) {
                result["rsp"] = "-7";
                result["desc"] = "hangupConfMember: The member is disconnected or connecting.";
                param["callback"](result);
                return;
            }
        }
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "hangupConfMember: The member is leaved.";
        param["callback"](result);
        return;
    }

    if (param["memberInfo"]["number"] == cloudICP.userInfo["isdn"]) {
        result["rsp"] = "-2";
        result["desc"] = "hangupConfMember: number is invalid";
        param["callback"](result);
        return;
    }
    
    var requestParam = {
        "opt": "hangupMember",
        "param": {
            "confId": param["confId"],
            "memberInfo": param["memberInfo"]
        }
    };

    if (param["casConfParam"] != undefined) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * callConfMember @param {
*  confId :
*  memberInfo : 
*   {
*       "number":
*   }
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.callConfMember = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "callConfMember: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "callConfMember: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "callConfMember: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "callConfMember: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["memberInfo"]["number"])) {
        result["desc"] = "callConfMember: number is invalid";
        param["callback"](result);
        return;
    }

    var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];
    if (confInfo != undefined) {
        if (cloudICP.userInfo["isdn"] != confInfo["value"]["confStatus"]["chair"]) {
            result["rsp"] = "-5";
            result["desc"] = "callConfMember: The permission of chairman is required.";
            param["callback"](result);
            return;
        }

        if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
            result["rsp"] = "-8";
            result["desc"] = "callConfMember: The chairman is leaved.";
            param["callback"](result);
            return;
        }

        for (var index = 0; index < confInfo["value"]["confMembersStatus"].length; index++) {
            var confMember = confInfo["value"]["confMembersStatus"][index];
            if (confMember["number"] == param["memberInfo"]["number"] && (confMember["participantStatus"] == "Connected" 
            || confMember["participantStatus"] == "Connecting")) {
                result["rsp"] = "-7";
                result["desc"] = "callConfMember: The member is connected or connecting.";
                param["callback"](result);
                return;
            }
        }
    }

    var userStatus = cloudICP.util.callStatusMgr.userStatusMgr[param["memberInfo"]["number"]];
    if (userStatus != undefined && userStatus == "4021") {
        result["rsp"] = "-6";
        result["desc"] = "callConfMember: The member is already conference member or is ringing conference member.";
        param["callback"](result);
        return;
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-8";
        result["desc"] = "callConfMember: The member is leaved.";
        param["callback"](result);
        return;
    }
    
    var requestParam = {
        "opt": "recallMember",
        "param": {
            "confId": param["confId"],
            "memberInfo": param["memberInfo"]
        }
    };

    if (param["casConfParam"] != undefined) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
* endConf @param {
*  confId :
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.endConf = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "endConf: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "endConf: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "endConf: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "endConf: confId is invalid";
        param["callback"](result);
        return;
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"] + "/close/" + param["confId"];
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
			if (data["rsp"] == "0") {
				var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];
				if (confInfo) {
					confInfo["isEnding"] = true;
				}
			}
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * exitAudioConf
 * @param {
    *  cid :
    *  callback :
    * }
*/
ICPSDK_Dispatch_Conf.prototype.exitAudioConf = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "exitAudioConf: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "exitAudioConf: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "exitAudioConf: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkCid(param["cid"])) {
        result["desc"] = "exitAudioConf: cid is invalid";
        param["callback"](result);
        return;
    }

    var call = cloudICP.util.callStatusMgr.allCalls[param["cid"]];
    if (call && call["caller"] != cloudICP.userInfo["isdn"] && call.callState == cloudICP.util.callStatusMgr.RINGING) {
        result["rsp"] = "-4";
        result["desc"] = "exitAudioConf: The callee can't release a ringing call.";
        param["callback"](result);
        return;
    }

    var confInfo = cloudICP.util.callStatusMgr.confMgr[cloudICP.util.callStatusMgr.currentGoingConf];
    if (confInfo != undefined) {
        if (cloudICP.userInfo["isdn"] == confInfo["value"]["confStatus"]["chair"]) {
            result["rsp"] = "-5";
            result["desc"] = "exitAudioConf: The chairman can't leave conf.";
            param["callback"](result);
            return;
        }
    }

    var requestParam = {
        "opt": "audioLeave",
        "cid": param["cid"],
    };

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			if (data["rsp"] == "1") {
				data["rsp"] = "0";
			}
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * exitVideoConf
 * @param {
    *  cid :
    *  callback :
    * }
*/
ICPSDK_Dispatch_Conf.prototype.exitVideoConf = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "exitVideoConf: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "exitVideoConf: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "exitVideoConf: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkCid(param["cid"])) {
        result["desc"] = "exitVideoConf: cid is invalid";
        param["callback"](result);
        return;
    }

    var call = cloudICP.util.callStatusMgr.allCalls[param["cid"]];
    if (call && call["caller"] != cloudICP.userInfo["isdn"] && call.callState == cloudICP.util.callStatusMgr.RINGING) {
        result["rsp"] = "-4";
        result["desc"] = "exitVideoConf: The callee can't release a ringing call.";
        param["callback"](result);
        return;
    }

    var confInfo = cloudICP.util.callStatusMgr.confMgr[cloudICP.util.callStatusMgr.currentGoingConf];
    if (confInfo != undefined) {
        if (cloudICP.userInfo["isdn"] == confInfo["value"]["confStatus"]["chair"]) {
            result["rsp"] = "-5";
            result["desc"] = "exitVideoConf: The chairman can't leave conf.";
            param["callback"](result);
            return;
        }
    }

    var requestParam = {
        "opt": "videoLeave",
        "cid": param["cid"],
    };

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			if (data["rsp"] == "1") {
				data["rsp"] = "0";
			}
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
* closeConfMemberCamera @param {
*  confId :
*  isMuteVideo :
*  number :
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.closeConfMemberCamera = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "closeConfMemberCamera: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "closeConfMemberCamera: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "closeConfMemberCamera: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "closeConfMemberCamera: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.isBool(param["isMuteVideo"])) {
        result["desc"] = "closeConfMemberCamera: isMuteVideo is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["number"])) {
        result["desc"] = "closeConfMemberCamera: number is invalid";
        param["callback"](result);
        return;
    }

    var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];
    if (confInfo != undefined) {
        if ((cloudICP.userInfo["isdn"] != param["number"]) && (cloudICP.userInfo["isdn"] != confInfo["value"]["confStatus"]["chair"])) {
            result["rsp"] = "-5";
            result["desc"] = "closeConfMemberCamera: The permission of chairman is required.";
            param["callback"](result);
            return;
        }

        if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
            result["rsp"] = "-6";
            result["desc"] = "closeConfMemberCamera: The current member is leaved.";
            param["callback"](result);
            return;
        }
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "closeConfMemberCamera: The member is leaved.";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "mgrMemberMicSpkCamera",
        "param": {
            "confId": param["confId"],
            "isMuteVideo":param["isMuteVideo"],
            "number": param["number"]
        }
    };

    if (param["casConfParam"] != undefined) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
* muteConfMember @param {
*  confId :
*  isMute :
*  isQuiet :
*  number :
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.muteConfMember = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "muteConfMember: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "muteConfMember: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "muteConfMember: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "muteConfMember: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.isBool(param["isMute"])) {
        result["desc"] = "muteConfMember: isMute is invalid";
        param["callback"](result);
        return;
    }

    // 判断 param["isQuiet"] 是否为空,为空通过，不为空检查其值
    if (param["isQuiet"] === undefined || param["isQuiet"] === null) {
    } else if (!cloudICP.util.isBool(param["isQuiet"])) {
        // 如果 param["isQuiet"] 有值，则判断是否为布尔值
        result["desc"] = "muteConfMember: isQuiet is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["number"])) {
        result["desc"] = "muteConfMember: number is invalid";
        param["callback"](result);
        return;
    }

    var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];
    if (confInfo != undefined) {
        if ((cloudICP.userInfo["isdn"] != param["number"]) && (cloudICP.userInfo["isdn"] != confInfo["value"]["confStatus"]["chair"])) {
            result["rsp"] = "-5";
            result["desc"] = "muteConfMember: The permission of chairman is required.";
            param["callback"](result);
            return;
        }

        if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
            result["rsp"] = "-6";
            result["desc"] = "muteConfMember: The current member is leaved.";
            param["callback"](result);
            return;
        }
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "muteConfMember: The member is leaved.";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "muteMember",
        "param": {
            "confId": param["confId"],
            "isMute": param["isMute"],
            "isQuiet":param["isQuiet"],
            "number": param["number"]
        }
    };

    if (param["casConfParam"] != undefined) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
* muteConf @param {
*  confId :
*  isMute :
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.muteConf = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "muteConf: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "muteConf: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "muteConf: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "muteConf: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.isBool(param["isMute"])) {
        result["desc"] = "muteConf: isMute is invalid";
        param["callback"](result);
        return;
    }

    // 判断 param["isQuiet"] 是否为空,为空通过，不为空检查其值
    if (param["isQuiet"] === undefined || param["isQuiet"] === null) {
    } else if (!cloudICP.util.isBool(param["isQuiet"])) {
        // 如果 param["isQuiet"] 有值，则判断是否为布尔值
        result["desc"] = "muteConf: isQuiet is invalid";
        param["callback"](result);
        return;
    }

    var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];
    if (confInfo != undefined) {
        if (cloudICP.userInfo["isdn"] != confInfo["value"]["confStatus"]["chair"]) {
            result["rsp"] = "-5";
            result["desc"] = "muteConf: The permission of chairman is required.";
            param["callback"](result);
            return;
        }

        if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
            result["rsp"] = "-6";
            result["desc"] = "muteConf: The chairman is leaved.";
            param["callback"](result);
            return;
        }
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "muteConf: The member is leaved.";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "muteConf",
        "param": {
            "confId": param["confId"],
            "isMute": param["isMute"],
            "isQuiet":param["isQuiet"]
        }
    };
    if (undefined != param["casConfParam"]) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }
    
	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
* watchConfMember @param {
*  confId :
*  number :
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.watchConfMember = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "watchConfMember: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "watchConfMember: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "watchConfMember: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "watchConfMember: confId is invalid";
        param["callback"](result);
        return;
    }
    if (!cloudICP.util.checkConfMemberNumber(param["number"])) {
        result["desc"] = "watchConfMember: number is invalid";
        param["callback"](result);
        return;
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "watchConfMember: The member is leaved.";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "watchMember",
        "param": {
            "confId": param["confId"],
            "number": param["number"]
        }
    };
    if (undefined != param["casConfParam"]) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * broadcastMixPicture @param {
*  confId :
*  mixPictureType :
*  memberInfos : [
*   {
*       "number": 
*   }
*  ]
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.broadcastMixPicture = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "broadcastMixPicture: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "broadcastMixPicture: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "broadcastMixPicture: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "broadcastMixPicture: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!param["mixPictureType"]) {
        result["desc"] = "broadcastMixPicture: The mixPictureType is invalid";
        param["callback"](result);
        return;
    }

    // TODO: 会议人数规格需要确认。
    if (!(param["memberInfos"] && Array.isArray(param["memberInfos"]) && param["memberInfos"].length > 0)) {
        result["desc"] = "broadcastMixPicture: memberInfos is invalid";
        param["callback"](result);
        return;
    }

    var length = param["memberInfos"].length;
    for (var i = 0; i < length; i++) {
        var user = param["memberInfos"][i];
        if (!cloudICP.util.checkConfMemberNumber(user["number"])) {
            result["desc"] = "broadcastMixPicture: number is invalid";
            param["callback"](result);
            return;
        }
    }

    var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];
    if (confInfo != undefined) {
        if (cloudICP.userInfo["isdn"] != confInfo["value"]["confStatus"]["chair"]) {
            result["rsp"] = "-5";
            result["desc"] = "broadcastMixPicture: The permission of chairman is required.";
            param["callback"](result);
            return;
        }
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "broadcastMixPicture: The member is leaved.";
        param["callback"](result);
        return;
    }
    
    var requestParam = {
        "opt": "broadcastMix",
        "param": {
            "confId": param["confId"],
            "mixPictureType": param["mixPictureType"],
            "memberInfos": param["memberInfos"]
        }
    };
    if (undefined != param["casConfParam"]) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * watchMixPicture @param {
*  confId :
*  mixPictureType :
*  memberInfos : [
*   {
*       "number": 
*   }
*  ]
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.watchMixPicture = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "watchMixPicture: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "watchMixPicture: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "watchMixPicture: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "watchMixPicture: confId is invalid";
        param["callback"](result);
        return;
    }

    
    if (!param["mixPictureType"]) {
        result["desc"] = "watchMixPicture: The mixPictureType is invalid";
        param["callback"](result);
        return;
    }

    // TODO: 会议人数规格需要确认。
    if (!(param["memberInfos"] && Array.isArray(param["memberInfos"]) && param["memberInfos"].length > 0)) {
        result["desc"] = "watchMixPicture: memberInfos is invalid";
        param["callback"](result);
        return;
    }

    var length = param["memberInfos"].length;
    for (var i = 0; i < length; i++) {
        var user = param["memberInfos"][i];
        if (!cloudICP.util.checkConfMemberNumber(user["number"])) {
            result["desc"] = "watchMixPicture: number is invalid";
            param["callback"](result);
            return;
        }
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "watchMixPicture: The member is leaved.";
        param["callback"](result);
        return;
    }

    //  2.0会议系统进入，限制非主席调用选看多画面；3.0会议系统则放开，非主席也能调用选看多画面
    if (cloudICP.util.isNumber(param["confId"])) {
        var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];
        if (confInfo != undefined) {
            if (cloudICP.userInfo["isdn"] != confInfo["value"]["confStatus"]["chair"]) {
                result["rsp"] = "-5";
                result["desc"] = "watchMixPicture: The permission of chairman is required.";
                param["callback"](result);
                return;
            }
        }
    }
    
    var requestParam = {
        "opt": "watchMix",
        "param": {
            "confId": param["confId"],
            "mixPictureType": param["mixPictureType"],
            "memberInfos": param["memberInfos"]
        }
    };
    if (undefined != param["casConfParam"]) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
* broadcastConfMember @param {
*  confId :
*  number :
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.broadcastConfMember = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "broadcastConfMember: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "broadcastConfMember: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "broadcastConfMember: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "broadcastConfMember: confId is invalid";
        param["callback"](result);
        return;
    }

    var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];
    if (confInfo != undefined) {
        if (cloudICP.userInfo["isdn"] != confInfo["value"]["confStatus"]["chair"]) {
            result["rsp"] = "-5";
            result["desc"] = "broadcastConfMember: The permission of chairman is required.";
            param["callback"](result);
            return;
        }
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "broadcastConfMember: The member is leaved.";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "broadcastMember",
        "param": {
            "confId": param["confId"],
            "number": param["number"]
        }
    };
    if (undefined != param["casConfParam"]) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }
	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
* cancelBroadcastConfMember @param {
*  confId :
*  number :
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.cancelBroadcastConfMember = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "cancelBroadcastConfMember: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "cancelBroadcastConfMember: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "cancelBroadcastConfMember: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "cancelBroadcastConfMember: confId is invalid";
        param["callback"](result);
        return;
    }

    var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];
    if (confInfo != undefined) {
        if (cloudICP.userInfo["isdn"] != confInfo["value"]["confStatus"]["chair"]) {
            result["rsp"] = "-5";
            result["desc"] = "cancelBroadcastConfMember: The permission of chairman is required.";
            param["callback"](result);
            return;
        }

        if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
            result["rsp"] = "-6";
            result["desc"] = "cancelBroadcastConfMember: The chairman is leaved.";
            param["callback"](result);
            return;
        }

        // 限制只能取消广播正在广播中的成员
        if (confInfo["value"]["confStatus"]["broadcast"] != param["number"]) {
            result["rsp"] = "-7";
            result["desc"] = "cancelBroadcastConfMember: The member is not broadcasting.";
            param["callback"](result);
            return;
        }
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "cancelBroadcastConfMember: The member is leaved.";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "cancelBroadcastMember",
        "param": {
            "confId": param["confId"],
            "number": param["number"]
        }
    };
    if (undefined != param["casConfParam"]) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
* cancelBroadcastMixPicture @param {
*  confId :
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.cancelBroadcastMixPicture = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "cancelBroadcastMixPicture: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "cancelBroadcastMixPicture: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "cancelBroadcastMixPicture: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "cancelBroadcastMixPicture: confId is invalid";
        param["callback"](result);
        return;
    }

    var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];
    if (confInfo != undefined) {
        if (cloudICP.userInfo["isdn"] != confInfo["value"]["confStatus"]["chair"]) {
            result["rsp"] = "-5";
            result["desc"] = "cancelBroadcastMixPicture: The permission of chairman is required.";
            param["callback"](result);
            return;
        }

        if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
            result["rsp"] = "-6";
            result["desc"] = "cancelBroadcastMixPicture: The chairman is leaved.";
            param["callback"](result);
            return;
        }
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "cancelBroadcastMixPicture: The member is leaved.";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "cancelBroadcastMix",
        "param": {
            "confId": param["confId"]
        }
    };
    if (undefined != param["casConfParam"]) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * startConfUploadWall
 * @param {
    *  confId :
    *  number :
    *  layerInfo : 
    *   {
    *       "xPos":
    *       "yPos":
    *       "width":
    *       "height":
    *       "decoder":
    *       "termType":
    *       "termName":
    *   }
    *  
    *  callback:
    * }
*/
ICPSDK_Dispatch_Conf.prototype.startConfUploadWall = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "startConfUploadWall: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "startConfUploadWall: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "startConfUploadWall: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "startConfUploadWall: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["number"])) {
        result["desc"] = "startConfUploadWall: number is invalid";
        param["callback"](result);
        return;
    }

    if (!param["layerInfo"]) {
        result["desc"] = "startConfUploadWall: layerInfo is invalid";
        param["callback"](result);
        return;
    }

    var layerInfo = param["layerInfo"];

    if (!layerInfo["xPos"] || !cloudICP.util.isNumber(layerInfo["xPos"])) {
        result["desc"] = "startConfUploadWall: xPos is invalid";
        param["callback"](result);
        return;
    }

    if (!layerInfo["yPos"] || !cloudICP.util.isNumber(layerInfo["yPos"])) {
        result["desc"] = "startConfUploadWall: yPos is invalid";
        param["callback"](result);
        return;
    }

    if (!layerInfo["width"] || !cloudICP.util.isNumber(layerInfo["width"])) {
        result["desc"] = "startConfUploadWall: width is invalid";
        param["callback"](result);
        return;
    }

    if (!layerInfo["height"] || !cloudICP.util.isNumber(layerInfo["height"])) {
        result["desc"] = "startConfUploadWall: height is invalid";
        param["callback"](result);
        return;
    }

    if (undefined == layerInfo["decoder"] || !cloudICP.util.isStrInArray(layerInfo["decoder"], ["ivs", "elte", "te", "dec", "custom"])) {
        result["desc"] = "startConfUploadWall: decoder is invalid";
        param["callback"](result);
        return;
    }

    if (!layerInfo["termType"] || !cloudICP.util.isStrInArray(layerInfo["termType"], ["ivs_camera", "elte_phone", "voip", "pc", "dec_site"])) {
        result["desc"] = "startConfUploadWall: termType is invalid";
        param["callback"](result);
        return;
    }

    if (!layerInfo["termName"] || !cloudICP.util.checkIsdn(layerInfo["termName"])) {
        result["desc"] = "startConfUploadWall: termName is invalid";
        param["callback"](result);
        return;
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "startConfUploadWall: The current member is leaved.";
        param["callback"](result);
        return;
    }

    var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];
    if (confInfo != undefined) {
        if (cloudICP.userInfo["isdn"] != confInfo["value"]["confStatus"]["chair"]) {
            result["rsp"] = "-7";
            result["desc"] = "startConfUploadWall: The permission of chairman is required.";
            param["callback"](result);
            return;
        }
    }

    var murl = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/vmdsession";

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = murl;
		cloudICP.util.serverLogger("info", logContent);
	}

    var majaxCfg = {
        "type": "GET",
        "url": murl,
        "data": null,
        "callback": function(mdata) {
            if (mdata["rsp"] == "0") {
                var requestParam = {
                    "opt": "wallStart",
                    "param": {
                        "confId": param["confId"],
                        "number": param["number"],
                        "layerInfo": param["layerInfo"]
                    }
                };
            
                var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
                var ajaxCfg = {
                    "type": "POST",
                    "url": url,
                    "data": requestParam,
                    "callback": function(data) {
                        param["callback"](data);
                    }
                }
                cloudICP.util.ajax(ajaxCfg);
            } else {
                param["callback"]({"rsp": "-1", "desc": ""});
            }
        }
    }
    cloudICP.util.ajax(majaxCfg);
};

/**
 * stopConfUploadWall
 * @param {
    *  layerID:
    *  termName:
    *  owner: 
    *  callback:
    * }
*/
ICPSDK_Dispatch_Conf.prototype.stopConfUploadWall = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "stopConfUploadWall: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "stopConfUploadWall: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "stopConfUploadWall: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!param["layerID"]) {
        result["desc"] = "stopConfUploadWall: layerID is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkIsdn(param["owner"])) {
        result["desc"] = "stopConfUploadWall: owner is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkIsdn(param["termName"])) {
        result["desc"] = "stopConfUploadWall: termName is invalid";
        param["callback"](result);
        return;
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "stopConfUploadWall: The member is leaved.";
        param["callback"](result);
        return;
    }

    var murl = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/vmdsession";

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = murl;
		cloudICP.util.serverLogger("info", logContent);
	}

    var majaxCfg = {
        "type": "GET",
        "url": murl,
        "data": null,
        "callback": function(mdata) {
            if (mdata["rsp"] == "0") {
                var requestParam = {
                    "opt": "wallStop",
                    "param": {
                        "layerID": param["layerID"],
                        "owner": param["owner"],
                        "termName": param["termName"]
                    }
                };
            
                var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
                var ajaxCfg = {
                    "type": "POST",
                    "url": url,
                    "data": requestParam,
                    "callback": function(data) {
                        param["callback"](data);
                    }
                }
                cloudICP.util.ajax(ajaxCfg);
            } else {
                param["callback"]({"rsp": "-1", "desc": ""});
            }
        }
    }
    cloudICP.util.ajax(majaxCfg);
};

/**
 * holdConf
 * @param {
    *  cid:
    *  callback:
    * }
*/
ICPSDK_Dispatch_Conf.prototype.holdConf = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "holdConf: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "holdConf: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "holdConf: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";
    if (!cloudICP.util.checkCid(param["cid"])) {
        result["desc"] = "holdConf: The cid is invalid";
        param["callback"](result);
        return;
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "holdConf: The current member is leaved.";
        param["callback"](result);
        return;
    }

	var requestParam = {
		"opt": "hold",
		"param": {
			type: "1",
			cid: param["cid"],
			reqId: tabPageId
		}
	};

    var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"];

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
 * unholdConf
 * @param {
    *  cid:
    *  callback:
    * }
*/
ICPSDK_Dispatch_Conf.prototype.unholdConf = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unholdConf: param is invalid"
		});
		return;
	}

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "unholdConf: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "unholdConf: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";
    if (!cloudICP.util.checkCid(param["cid"])) {
        result["desc"] = "unholdConf: The cid is invalid";
        param["callback"](result);
        return;
    }

    if (cloudICP.util.callStatusMgr.currentGoingConf == 0) {
        result["rsp"] = "-6";
        result["desc"] = "unholdConf: The current member is leaved.";
        param["callback"](result);
        return;
    }

    var callStatusMgr = cloudICP.util.callStatusMgr;
    if (callStatusMgr.numberOfCall[callStatusMgr.VIDEO] + callStatusMgr.numberOfCall[callStatusMgr.VIDEOCONF] > 0) {
        result["rsp"] = "-7";
        result["desc"] = "unholdConf: There is a video existed";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "unhold",
        "param": {
            type: "1",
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
 * queryRecordURLByConfID
 * @param {
    *  confId:
    *  callback:
    * }
*/
ICPSDK_Dispatch_Conf.prototype.queryRecordURLByConfID = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryRecordURLByConfID: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryRecordURLByConfID: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryRecordURLByConfID: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";
    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "queryRecordURLByConfID: The confId is invalid";
        param["callback"](result);
        return;
    }


    var requestParam = {
        "opt": "queryRecord",
        "param": {
            confId: param["confId"],
        }
    };

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * queryConfListByAttendee
 * @param {
    *  number:
    *  callback:
    * }
*/
ICPSDK_Dispatch_Conf.prototype.queryConfListByAttendee = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryConfListByAttendee: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryConfListByAttendee: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryConfListByAttendee: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    //result["rsp"] = "-2";
    // if (!cloudICP.util.checkIsdn(param["number"])) {
    //     result["desc"] = "queryConfListByAttendee: The number is invalid";
    //     param["callback"](result);
    //     return;
    // }

    var requestParam = {
        "opt": "queryByAttendee",
        "param": {
            number: cloudICP.userInfo["isdn"]
        }
    };

    if (undefined != param["confID"]) {
        requestParam["param"]["confID"] = param["confID"];
    }

    if (undefined != param["queryType"]) {
        requestParam["param"]["queryType"] = param["queryType"];
    }
    
	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * queryVWallDisplayMatrixInfo
 * @param {
    *  callback:
    * }
*/
ICPSDK_Dispatch_Conf.prototype.queryVWallDisplayMatrixInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryVWallDisplayMatrixInfo: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryVWallDisplayMatrixInfo: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryVWallDisplayMatrixInfo: The user does not logined";
        param["callback"](result);
        return;
    }

	var murl = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/vmdsession" + "?reqId=" + tabPageId;

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = murl;
        cloudICP.util.serverLogger("info", logContent);
    }

	var majaxCfg = {
		"type": "GET",
		"url": murl,
		"data": null,
		"callback": function(mdata) {
			if (mdata["rsp"] == "0") {
				var requestParam = {
					"opt": "queryVwallDisplay",
				};

				var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
				requestParam["reqId"] = tabPageId;
				var ajaxCfg = {
					"type": "POST",
					"url": url,
					"data": requestParam,
					"callback": function(data) {
						param["callback"](data);
					}
				}
				cloudICP.util.ajax(ajaxCfg);
			} else {
				param["callback"]({
					"rsp": "-1",
					"desc": ""
				});
			}
		}
	}
	cloudICP.util.ajax(majaxCfg);
};

/**
 * queryConfWallInfo
 * @param {
    *  callback:
    * }
*/
ICPSDK_Dispatch_Conf.prototype.queryConfWallInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryConfWallInfo: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryConfWallInfo: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryConfWallInfo: The user does not logined";
        param["callback"](result);
        return;
    }

	var murl = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo["isdn"] + "/vmdsession" + "?reqId=" + tabPageId;

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = murl;
        cloudICP.util.serverLogger("info", logContent);
    }

	var majaxCfg = {
		"type": "GET",
		"url": murl,
		"data": null,
		"callback": function(mdata) {
			if (mdata["rsp"] == "0") {
				var requestParam = {
					"opt": "queryVwallLayer",
				};

				var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
				requestParam["reqId"] = tabPageId;
				var ajaxCfg = {
					"type": "POST",
					"url": url,
					"data": requestParam,
					"callback": function(data) {
						param["callback"](data);
					}
				}
				cloudICP.util.ajax(ajaxCfg);
			} else {
				param["callback"]({
					"rsp": "-1",
					"desc": ""
				});
			}
		}
	}
	cloudICP.util.ajax(majaxCfg);
};

/**
 * setChairmanName
 * @param {
    *  name: ,
    *  callback: ,
    * }
*/
ICPSDK_Dispatch_Conf.prototype.setChairmanName = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setChairmanName: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setChairmanName: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "setChairmanName: The user does not logined";
        param["callback"](result);
        return;
    }

    result["rsp"] = "-2";
    if (!param["name"] || typeof(param["name"]) != "string" || param["name"].length > 32) {
        result["desc"] = "setChairmanName: The name is invalid";
        param["callback"](result);
        return;
    }

    cloudICP.dispatch.conf.chairName = param["name"];

    param["callback"]({"rsp": "0", "desc": ""});
};

/**
 * setSpokenMember
 * @param {
    *  confId: ,
    *  member: ,
    * }
*/
ICPSDK_Dispatch_Conf.prototype.setSpokenMember = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setSpokenMember: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setSpokenMember: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "setSpokenMember: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "setSpokenMember: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["member"])) {
        result["desc"] = "setSpokenMember: member is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.isBool(param["isSpoken"])) {
        result["desc"] = "setSpokenMember: isSpoken is invalid";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "SetSpokenMember",
        "param": {
            "confId": param["confId"],
            "member": param["member"],
            "isSpoken": param["isSpoken"]
        }
    };
    if (undefined != param["casConfParam"]) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

/**
 * delConfMember @param {
*  confId :
*  memberInfo : {
*       "number":
*   }
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.delConfMember = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "delConfMember: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "delConfMember: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "delConfMember: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "delConfMember: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["memberInfo"]["number"])) {
        result["desc"] = "delConfMember: number is invalid";
        param["callback"](result);
        return;
    }
    
    var requestParam = {
        "opt": "delMember",
        "param": {
            "confId": param["confId"],
            "memberInfo": param["memberInfo"]
        }
    };

    if (param["casConfParam"] != undefined) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};


/**
 * proxyFloorGroup
 * @param {
 *  confId: ,
 *  member: ,
 * }
 */
ICPSDK_Dispatch_Conf.prototype.proxyFloorGroup = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
    
	if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "proxyFloorGroup: param is invalid" });
        return;
    }

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "proxyFloorGroup: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    param["type"] = "0";

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "proxyFloorGroup: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "proxyFloorGroup: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["member"])) {
        result["desc"] = "proxyFloorGroup: member is invalid";
        param["callback"](result);
        return;
    }

    if (!param["operation"] || typeof param["operation"] != "string") {
        result["desc"] = "proxyFloorGroup: operation is invalid";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "proxyFloor",
        "param": param
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
            param["callback"](data);
        }
    }
    
    cloudICP.util.ajax(ajaxCfg);
};

/**
 * proxyFloorGateway
 * @param {
 *  confId: ,
 *  member: ,
 * }
*/
ICPSDK_Dispatch_Conf.prototype.proxyFloorGateway = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}

    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "proxyFloorGateway: param is invalid" });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "proxyFloorGateway: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    param["type"] = "1";

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "proxyFloorGateway: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "proxyFloorGateway: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["member"])) {
        result["desc"] = "proxyFloorGateway: member is invalid";
        param["callback"](result);
        return;
    }

    if (!param["operation"] || typeof param["operation"] != "string") {
        result["desc"] = "proxyFloorGateway: operation is invalid";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "proxyFloor",
        "param": param
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
            param["callback"](data);
        }
    }

    cloudICP.util.ajax(ajaxCfg);
};

/**
 * queryContinuousPresenceInfo
 * @param {
    *  confId: ,
    *  member: ,
    * }
*/
ICPSDK_Dispatch_Conf.prototype.queryContinuousPresenceInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryContinuousPresenceInfo: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryContinuousPresenceInfo: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryContinuousPresenceInfo: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "queryContinuousPresenceInfo: confId is invalid";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "queryContinuousPresenceInfo",
        "param": param
    };

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
};

/**
 * AcceptApplyFloor
 * @param {
    *  confId: ,
    *  applier: ,
    * }
*/
ICPSDK_Dispatch_Conf.prototype.acceptApplyFloor = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "AcceptApplyFloor: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "AcceptApplyFloor: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "AcceptApplyFloor: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "AcceptApplyFloor: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["applier"])) {
        result["desc"] = "AcceptApplyFloor: applier is invalid";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "acceptApplyFloor",
        "param": param
    };

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
};

/**
 * RejectApplyFloor
 * @param {
    *  confId: ,
    *  applier: ,
    * }
*/
ICPSDK_Dispatch_Conf.prototype.rejectApplyFloor = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "rejectApplyFloor: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "rejectApplyFloor: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "rejectApplyFloor: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "rejectApplyFloor: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["applier"])) {
        result["desc"] = "rejectApplyFloor: applier is invalid";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "rejectApplyFloor",
        "param": param
    };

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
};

/**
 * applyFloor
 * @param {
    *  confId: ,
    *  applier: ,
    * }
*/
ICPSDK_Dispatch_Conf.prototype.applyFloor = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "applyFloor: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "applyFloor: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "applyFloor: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "applyFloor: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["applier"])) {
        result["desc"] = "applyFloor: applier is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkIsdn(param["floorType"])) {
        result["desc"] = "applyFloor: floorType is invalid";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "applyFloor",
        "param": param
    };

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
};

/**
 * setChairman 切换会议主席
 * @param {
 *  confId: ,
 *  applier: ,
 * }
 */
ICPSDK_Dispatch_Conf.prototype.setChairman = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setChairman: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setChairman: callback is not a function"
		});
		return;
	}

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "setChairman: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "applyFloor: confId is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkConfMemberNumber(param["applier"])) {
        result["desc"] = "applyFloor: applier is invalid";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "setChairman",
        "param": param
    };

	var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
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
			param["callback"](data);
		}
	}

    cloudICP.util.ajax(ajaxCfg);
};

/**
 * prolongConfTime 延长会议时间
 * @param {
    *  confId: ,
    *  applier: ,
    * }
*/
ICPSDK_Dispatch_Conf.prototype.prolongConfTime = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "prolongConfTime: param is invalid" });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "prolongConfTime: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "prolongConfTime: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";

    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "applyFloor: confId is invalid";
        param["callback"](result);
        return;
    }
    var body = {};
    Object.keys(param).forEach(function (key) {
        if ("callback" != key) {
            body[key] = param[key];
        }
    });
    var requestParam = {
        "opt": "prolongConf",
        "param": body
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/prolong/" + cloudICP.userInfo["isdn"];
    requestParam["param"]["reqId"] = tabPageId;
    
    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
        cloudICP.util.serverLogger("info", logContent);
    }

    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "data": requestParam,
        "callback": function (data) {
            param["callback"](data);
        }
    }

    cloudICP.util.ajax(ajaxCfg);
};
/**
 * queryVDCAddressBook 查询VDC通讯录
 * @param {
 *  currentPage: ,
 * }
*/
ICPSDK_Dispatch_Conf.prototype.queryVDCAddressBook = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "queryVDCAddressBook: param is invalid" });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "queryVDCAddressBook: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryVDCAddressBook: The user does not logined";
        param["callback"](result);
        return;
    }
    
    var requestParam = {
        "opt": "vdcaddressbook",
        "param": param
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"]+ "/vdcaddressbook";
    requestParam["param"]["reqId"] = tabPageId;

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
        cloudICP.util.serverLogger("info", logContent);
    }

    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "data": requestParam,
        "callback": function (data) {
            param["callback"](data);
        }
    }

    cloudICP.util.ajax(ajaxCfg);
};

/**
 * queryConfereeAddressBook 查询与会通讯录
 * @param {
 *  querytype: ,
 * }
*/
ICPSDK_Dispatch_Conf.prototype.queryConfereeAddressBook = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "queryConfereeAddressBook: param is invalid" });
        return;
    }
 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "queryConfereeAddressBook: callback is not a function" });
        return;
    }
    var result = {
        "rsp": "-3",
        "desc": ""
    };
 
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryConfereeAddressBook: The user does not logined";
        param["callback"](result);
        return;
    }
 
    if (undefined == param["querytype"]) {
        param["querytype"] = "users";
    }
    
    var requestParam = {
        "opt": "queryaddressbook",
        "param": param
    };
 
    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
    requestParam["param"]["reqId"] = tabPageId;

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
        cloudICP.util.serverLogger("info", logContent);
    }

    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "data": requestParam,
        "callback": function (data) {
            param["callback"](data);
        }
    }
 
    cloudICP.util.ajax(ajaxCfg);
};

/**
 * queryConferenceList() query Conference list
 * @param {Object} param {
 *  "callback": ,
 * }
 */
 ICPSDK_Dispatch_Conf.prototype.queryConferenceList = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "queryConferenceList": "param is invalid" });
        return;
    }
 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "queryConferenceList": "callback is not a function" });
        return;
    }
 
    var result = {
        "rsp": "-3",
        "desc": ""
    };
 
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryConferenceList: User not logged.";
        param["callback"](result);
        return;
    }
 
    result["rsp"] = "-2";
 
    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];

    //active默认为true查询正在进行的会议,为false查询预约会议
    var active;
    if (cloudICP.util.isBool(param["active"])) {
        active = param["active"];
    } else {
        active = "true"
    }

    var requestParam = {
        "opt": "queryConferenceList",
        "param": {
            "active": active
        }
    };
    requestParam["param"]["reqId"] = tabPageId;

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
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
 * queryConferenceInfo() query Conference list
 * @param {Object} param {
 *  "confId": ,
 *  "callback": ,
 * }
 */
 ICPSDK_Dispatch_Conf.prototype.queryConferenceInfo = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "queryConferenceInfo": "param is invalid" });
        return;
    }
 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "queryConferenceInfo": "callback is not a function" });
        return;
    }
 
    var result = {
        "rsp": "-3",
        "desc": ""
    };
 
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryConferenceInfo: User not logged.";
        param["callback"](result);
        return;
    }

    if ("" == param["confId"] || undefined == param["confId"]) {
        result["desc"] = "queryConferenceInfo: confId is null.";
        param["callback"](result);
        return;
    }
 
    result["rsp"] = "-2";
 
    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
    var body = {};
    Object.keys(param).forEach(function (key) {
        if ("callback" != key) {
            body[key] = param[key];
        }
    });
    var requestParam = {
        "opt": "queryConferenceInfo",
        "param": body
    };
    requestParam["param"]["reqId"] = tabPageId;

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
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
 * lockVideoSource 锁定视频源
 * @param {
 *  confId: ,
 *  memberInfos: {
 *      number: ,
 *      isLock: ,
 *  }
 * }
*/
ICPSDK_Dispatch_Conf.prototype.lockVideoSource = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "lockVideoSource: param is invalid" });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "lockVideoSource: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "lockVideoSource: The user does not logined";
        param["callback"](result);
        return;
    }
    
    var requestParam = {
        "opt": "lockVideoSource",
        "param": param
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
    requestParam["param"]["reqId"] = tabPageId;

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
        cloudICP.util.serverLogger("info", logContent);
    }

    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "data": requestParam,
        "callback": function (data) {
            param["callback"](data);
        }
    }

    cloudICP.util.ajax(ajaxCfg);
};

/**
 * lockConf 锁定会议
 * @param {
 *  confId: ,
 *  isLock: ,
 *  }
 * }
*/
ICPSDK_Dispatch_Conf.prototype.lockConf = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "lockConf: param is invalid" });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "lockConf: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "lockConf: The user does not logined";
        param["callback"](result);
        return;
    }
    
    var requestParam = {
        "opt": "lockConf",
        "param": param
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
    requestParam["param"]["reqId"] = tabPageId;

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
        cloudICP.util.serverLogger("info", logContent);
    }

    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "data": requestParam,
        "callback": function (data) {
            param["callback"](data);
        }
    }

    cloudICP.util.ajax(ajaxCfg);
};

/**
 * queryConferenceById 根据外部会议ID查询内部会议ID
 * @param {
 *  confCode: ,
 *  requireConfCtrl: ,
 *  }
 * }
*/
ICPSDK_Dispatch_Conf.prototype.queryConferenceById = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "queryConferenceById: param is invalid" });
        return;
    }

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "queryConferenceById: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryConferenceById: The user does not logined";
        param["callback"](result);
        return;
    }

    var requestParam = {
        "opt": "queryConferenceById",
        "param": param
    };

    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
    requestParam["param"]["reqId"] = tabPageId;

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
        cloudICP.util.serverLogger("info", logContent);
    }

    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "data": requestParam,
        "callback": function (data) {
            param["callback"](data);
        }
    }

    cloudICP.util.ajax(ajaxCfg);
};

/**
 * modConf 修改会议
 * @param {
 *  confID: ,
 *  time: 预约会议时间,
 *  timeZone: 时区ID,
 *  timeZoneName: 时区名
 *  }
 * @returns 
 */
 ICPSDK_Dispatch_Conf.prototype.modConf = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (param["value"] != undefined) {
        param = param.value;
    }
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "modConf: param is invalid"
        });
        return;
    }
    
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "modConf: callback is not a function"
        });
        return;
    }
    
    var result = {
        "rsp": "-3",
        "desc": ""
    };
    
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "modConf: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";
    
    if (!cloudICP.util.checkConfId(param["confInfo"]["confID"])) {
        result["desc"] = "modConf: confId is invalid";
        param["callback"](result);
        return;
    }

    if (undefined == param["confInfo"]["time"] || undefined == param["confInfo"]["timeZone"]
        || undefined == param["confInfo"]["timeZoneName"]) {
        result["desc"] = "modConf: time/timeZone/timeZoneName is invalid";
        param["callback"](result);
        return;
    }
    
    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
    var tmpMemberInfos = param["memberInfos"].slice();

    var confInfo = {
        "isVideo": param["confInfo"]["isVideo"],
        "isRecorded": "false",
        "confrate": param["confInfo"]["confRate"],
        "confID" : param["confInfo"]["confID"]
    };
    
    if (param["confInfo"]["subject"] != undefined) {
        confInfo["subject"] = param["confInfo"]["subject"];
    }

    var requestParam = {
        "opt": "modify",
        "param": {
            "confInfo":confInfo,
            "memberInfos": tmpMemberInfos
        }
    };
    if (undefined != param["confInfo"]["time"]) {
        requestParam["param"]["confInfo"]["time"] = param["confInfo"]["time"];
    }
    if (undefined != param["confInfo"]["timeZone"]) {
        requestParam["param"]["confInfo"]["timeZone"] = param["confInfo"]["timeZone"];
    }
    if (undefined != param["confInfo"]["timeZoneName"]) {
        requestParam["param"]["confInfo"]["timeZoneName"] = param["confInfo"]["timeZoneName"];
    }
    if (undefined != param["casConfParam"]) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }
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
            param["callback"](data);
        }
    };
    cloudICP.util.ajax(ajaxCfg);
};

/**
* delConf 
* @param {
*  confId :
*  callback :
* }
*/
ICPSDK_Dispatch_Conf.prototype.delConf = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (param["value"] != undefined) {
        param = param.value;
    }
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "delConf: param is invalid"
        });
        return;
    }
    
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "delConf: callback is not a function"
        });
        return;
    }
    
    var result = {
        "rsp": "-3",
        "desc": ""
    };
    
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "delConf: The user does not logined";
        param["callback"](result);
        return;
    }
    //check param valid
    result["rsp"] = "-2";
    
    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "delConf: confId is invalid";
        param["callback"](result);
        return;
    }
    
    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
    var requestParam = {
        "opt": "delete",
        "param": param
    };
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
                var confInfo = cloudICP.util.callStatusMgr.confMgr[param["confId"]];  // TODO
                if (confInfo) {
                    confInfo["isEnding"] = true;
                }
            }
            param["callback"](data);
        }
    }
    cloudICP.util.ajax(ajaxCfg);
};

/**
 * query cas conferences information 查询级联会议信息
 * @param {*} param 
 * @returns 
 */
 ICPSDK_Dispatch_Conf.prototype.queryCasConfInfos = function(param) {
    if (param["value"] != undefined) {
        param = param.value;
    }
    if (undefined == param) {
        cloudICP.util.log({ "logLevel": "error", "queryCasConfInfos": "param is invalid" });
        return;
    } 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log({ "logLevel": "error", "queryCasConfInfos": "callback is not a function" });
        return;
    }
    var result = {
        "rsp": "-3",
        "desc": ""
    };
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryCasConfInfos: User not logged.";
        param["callback"](result);
        return;
    }
 
    result["rsp"] = "-2";
    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
    var requestParam = {
        "opt": "queryCasConfInfos",
        "param":{
            "confId": param["confId"]
        }
    };

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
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
 * Querying the link for joining a conference 查询会议的入会链接
 * @param {*} param 
 * @returns 
 */
ICPSDK_Dispatch_Conf.prototype.queryConfURL = function(param) {
    if (param["value"] != undefined) {
        param = param.value;
    }
    if (undefined == param) {
        cloudICP.util.log({ "logLevel": "error", "queryConfURL": "param is invalid" });
        return;
    } 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log({ "logLevel": "error", "queryConfURL": "callback is not a function" });
        return;
    }
    var result = {
        "rsp": "-3",
        "desc": ""
    };
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryConfURL: User not logged.";
        param["callback"](result);
        return;
    }
 
    result["rsp"] = "-2";
    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "joinConf: confId is invalid";
        param["callback"](result);
        return;
    }
    
    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
    var requestParam = {
        "opt": "queryConfURL",
        "param":{
            "confId": param["confId"]
        }
    };

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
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
 * queryOrgTree 查询组织树
 * @param {*} param 
 * @returns 
 */
 ICPSDK_Dispatch_Conf.prototype.queryOrgTree = function(param) {
    if (param["value"] != undefined) {
        param = param.value;
    }
    if (undefined == param) {
        cloudICP.util.log({ "logLevel": "error", "queryOrgTree": "param is invalid" });
        return;
    } 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log({ "logLevel": "error", "queryOrgTree": "callback is not a function" });
        return;
    }
    var result = {
        "rsp": "-3",
        "desc": ""
    };
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryOrgTree: User not logged.";
        param["callback"](result);
        return;
    }
 
    result["rsp"] = "-2";
    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
    var requestParam = {
        "opt": "queryOrgTree",
        "param":{
            "placeholder": "no param needed"
        }
    };

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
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
 * queryAreaOrgInfo 查询SMC信息
 * @param {*} param 
 * @returns 
 */
 ICPSDK_Dispatch_Conf.prototype.queryAreaOrgInfo = function(param) {
    if (param["value"] != undefined) {
        param = param.value;
    }
    if (undefined == param) {
        cloudICP.util.log({ "logLevel": "error", "queryAreaOrgInfo": "param is invalid" });
        return;
    } 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log({ "logLevel": "error", "queryAreaOrgInfo": "callback is not a function" });
        return;
    }
    var result = {
        "rsp": "-3",
        "desc": ""
    };
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "queryAreaOrgInfo: User not logged.";
        param["callback"](result);
        return;
    }
 
    result["rsp"] = "-2";
    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
    var requestParam = {
        "opt": "queryAreaOrgInfo",
        "param": param
    };

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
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


function ICPSDK_Dispatch_Device() {
    this.isDTMFDone = true;
};

/* 
 *  设置会议字幕、横幅或短消息
 * {
 *      "opt": "setTextTips",
        "param": {
            "confId",
            "content", 
            "type",
            "opType",
            "disPosition",
            "displayType"
        }
 * }
*/
ICPSDK_Dispatch_Conf.prototype.setTextTips = function(param) {
    cloudICP.util.LogInputParam(param);  // 记录输入参数

    var tabPageId = param.tabPageId;
    
    // 处理传入的参数，若 `param["value"]` 存在则赋值给 `param`
    if (param["value"] != undefined) {
        param = param.value;
    }
    
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "setTextTips: param is invalid"
        });
        return;
    }

    // 验证 callback 是否为函数
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "setTextTips: callback is not a function"
        });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    // 检查用户是否已登录
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "setTextTips: The user is not logged in";
        param["callback"](result);
        return;
    }

    // 验证 confId 是否有效
    result["rsp"] = "-2";
    if (!cloudICP.util.checkConfId(param["confId"])) {
        result["desc"] = "setTextTips: confId is invalid";
        param["callback"](result);
        return;
    }

    // 验证 content 字段的长度是否合规
    if (!param["content"] || param["content"].length > 2048) {
        result["desc"] = "setTextTips: content is invalid or too long";
        param["callback"](result);
        return;
    }

    // 构建请求参数
    var requestParam = {
        "opt": "setTextTips",
        "param": {
            "confId": param["confId"],
            "content": param["content"],  // 设置的字幕或横幅内容
            "type": param["type"] || "0",  // 类型：字幕（0），横幅（1），短消息（2），默认0
            "opType": param["opType"] || "SET",   // 操作类型，枚举 SAVE,SET,CANCEL
            "disPosition": param["disPosition"] || "1",  // 位置：顶部（1），中部（2），底部（3），默认1
            "displayType": param["displayType"] || "1"  // 显示方式，默认从下向上
        }
    };

    // 若有其他参数则附加
    if (undefined != param["casConfParam"]) {
        requestParam["param"]["casConfParam"] = param["casConfParam"];
    }

    // 构建请求的 URL
    var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
    requestParam["param"]["reqId"] = tabPageId;  // 添加请求ID

    if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
        let logContent = url + " " + JSON.stringify(requestParam);
        cloudICP.util.serverLogger("info", logContent);
    }

    // 配置 AJAX 请求
    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "data": requestParam,
        "callback": function(data) {
            param["callback"](data);
        }
    };

    // 发送请求
    cloudICP.util.ajax(ajaxCfg);
};
