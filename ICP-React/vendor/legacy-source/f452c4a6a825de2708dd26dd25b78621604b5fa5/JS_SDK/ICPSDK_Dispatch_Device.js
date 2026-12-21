function ICPSDK_Dispatch_Device() {
	this.isDTMFDone = true;
	this.recordsArr = [];
	this.audioDevices = [];
	this.videoDevices = [];
	this.frameRate = null;
	this.width = null;
	this.height = null;
};


/**
 * muteSpeaker
 * @param {Object} param {
 *  cid: 
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.muteSpeaker = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "muteSpeaker: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "muteSpeaker: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "muteSpeaker: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (param["cid"] != "-1") {
		if (!cloudICP.util.checkCid(param["cid"])) {
			result["desc"] = "muteSpeaker: The cid is invalid";
			param["callback"](result);
			return;
		};
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		let rsp = 0;
		if (param["cid"] == "-1") {
			for (const value of _mediaWssMap.values()) {
				if (value["player"] && !value["player"].pauseStatus) {
					value["player"].pause();
					if (!value["player"].pauseStatus) {
						break;
					}
				}
			}
		} else {
			if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["player"]) {
				const player = _mediaWssMap.get(param["cid"])["player"];
				if (!player.pauseStatus) {
					player.pause();
					if (!player.pauseStatus) {
						result["desc"] = "muteSpeaker: Failed to mute the speaker";
						param["callback"](result);
						rsp = -1;
					}
				}
			} else {
				result["desc"] = "muteSpeaker: Failed to mute the speaker";
				param["callback"](result);
				rsp = -1;
			}
		}

		var meidaSDKparam = {
			"rsp": 65543,
			"result": rsp,
			"resID": param["cid"],
			"quiet": true
		}
		cloudICP.dispatch.event.delMSPNotify(meidaSDKparam);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};		
		value.eventName = 'OnMuteSpeakerResult';	
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnMuteSpeakerResult"].funcId;
		value.reqId = tabPageId.toString();
		value.cid = param.cid;
		value.callbackFuncId = param.funcId;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.MUTESPEAKER, 'value': value});
		return;
	} else {
		var meidaSDKparam =
			"{\"description\":\"msp_quite_audio_channel\", \"cmd\": 65543, \"param\":{\"resID\": {0}, \"quiet\":true}, \"reqId\":\"{1}\"}"
			.format(
				parseInt(param["cid"]), tabPageId
			);
	
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	}

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
	
}


/**
 * unmuteSpeaker
 * @param {Object} param {
 *  cid: 
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.unmuteSpeaker = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unmuteSpeaker: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unmuteSpeaker: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "unmuteSpeaker: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (param["cid"] != "-1") {
		if (!cloudICP.util.checkCid(param["cid"])) {
			result["desc"] = "unmuteSpeaker: The cid is invalid";
			param["callback"](result);
			return;
		};
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		let rsp = 0;
		if (param["cid"] == "-1") {
			for (const value of _mediaWssMap.values()) {
				if (value["player"] && value["player"].pauseStatus) {
					value["player"].pause();
					if (value["player"].pauseStatus) {
						break;
					}
				}
			}
		} else {
			if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["player"]) {
				const player = _mediaWssMap.get(param["cid"])["player"];
				if (player.pauseStatus) {
					player.pause();
					if (player.pauseStatus) {
						result["desc"] = "muteSpeaker: Failed to unmute the speaker";
						param["callback"](result);
						return;
					}
				}
			} else {
				result["desc"] = "muteSpeaker: Failed to mute the speaker";
				param["callback"](result);
				rsp = -1;
			}
		}

		var meidaSDKparam = {
			"rsp": 65543,
			"result": rsp,
			"resID": param["cid"],
			"quiet": false
		}
		cloudICP.dispatch.event.delMSPNotify(meidaSDKparam);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};		
		value.eventName = 'OnUnmuteSpeakerResult';	
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnUnmuteSpeakerResult"].funcId;
		value.reqId = tabPageId.toString();
		value.cid = param.cid;
		value.callbackFuncId = param.funcId
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.UNMUTESPEAKER, 'value': value});
		return
	} else {
		var meidaSDKparam =
			"{\"description\":\"msp_quite_audio_channel\", \"cmd\": 65543, \"param\":{\"resID\": {0}, \"quiet\":false}, \"reqId\":\"{1}\"}"
			.format(
				parseInt(param["cid"]), tabPageId
			);
	
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	}

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});

}

/**
 * muteGroup
 * @param {Object} param {
 *  cid: 
 *  callback: ,
 * }
 */
 ICPSDK_Dispatch_Device.prototype.muteGroup = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "muteGroup: param is invalid" });
        return;
	}
	
	if (param["value"] != undefined) {
		param = param.value;
	}

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "muteGroup: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "muteGroup: The user does not logined";
        param["callback"](result);
        return;
    }

    result["rsp"] = "-2";
    if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group.MIN_DYNAMICGROUP_ID &&
        parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
        result["rsp"] = "-2";
        result["desc"] = "muteGroup: grpid is invalid.";
        param["callback"](result);
        return;
    }

    if(cloudICP.util.includes(cloudICP.grpList, param["grpid"])){
        result["rsp"] = "-4";
        result["desc"] = "muteGroup: This group has been muted.";
        param["callback"](result);
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "muteGroup: This group has been muted" });
        return;
    }

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		// 组呼发起前静音
		if (![..._mediaWssMap.values()].some(value => value["grpid"] == param["grpid"])) {
			cloudICP.grpList.push(param["grpid"]);
		}
		for (const value of _mediaWssMap.values()) {
			// 组呼发起后静音
			if (value["grpid"] == param["grpid"]) {
				if (value["player"] && !value["player"].pauseStatus) {
					value["player"].pause();
					if (!value["player"].pauseStatus) {
						result["desc"] = "muteGroup: Failed to mute the group speaker";
						param["callback"](result);
						return;
					}
					cloudICP.grpList.push(param["grpid"]);
				}
				break;
			}
		}

		var meidaSDKparam = {
			"rsp": 65543,
			"result": 0,
			"resID": param["grpid"],
			"quiet": true
		}
		cloudICP.dispatch.event.delMSPNotify(meidaSDKparam);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};		
		value.eventName = 'OnMuteSpeakerResult';
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnMuteSpeakerResult"].funcId;
		value.reqId = tabPageId.toString();
		value.grpid = param.grpid;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, { funcId: FUNCID_ENUM.MUTEGROUP, 'value': value });
	}
    if(undefined != cloudICP.grpCidList[param["grpid"]]){
        if(cloudICP.grpCidList[param["grpid"]] != "-1" && -1 == cloudICP.config["mode"].indexOf("explore")){
            var meidaSDKparam = "{\"description\":\"msp_quite_audio_channel\", \"cmd\": 65543, \"param\":{\"resID\": {0}, \"peerID\": {0}, \"quiet\":true}}".format(
                parseInt(cloudICP.grpCidList[param["grpid"]]), parseInt(param["grpid"])
            );

            cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
            cloudICP.grpList.push(param["grpid"]);
        } 
    }


    param["callback"]({"rsp": "0", "desc": ""});

}


/**
 * unmuteGroup
 * @param {Object} param {
 *  cid: 
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.unmuteGroup = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "unmuteGroup: param is invalid" });
        return;
	}
	
	if (param["value"] != undefined) {
		param = param.value;
	}

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "unmuteGroup: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "unmuteGroup: The user does not logined";
        param["callback"](result);
        return;
    }

    result["rsp"] = "-2";
    if (!(cloudICP.util.isNumber(param["grpid"]) && (parseInt(param["grpid"]) >= cloudICP.dispatch.group.MIN_DYNAMICGROUP_ID &&
        parseInt(param["grpid"]) <= cloudICP.dispatch.group.MAX_DYNAMICGROUP_ID))) {
        result["rsp"] = "-2";
        result["desc"] = "unmuteGroup: grpid is invalid.";
        param["callback"](result);
        return;
    }

    if(!cloudICP.util.includes(cloudICP.grpList, param["grpid"])){
        result["rsp"] = "-4";
        result["desc"] = "unmuteGroup: The Group does not muted.";
        param["callback"](result);
        cloudICP.util.log(tabPageId, { "logLevel": "info", "logMsg": "unmuteGroup: The Group does not muted" });
        return;
    }

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		let rsp = 0;
		for (const value of _mediaWssMap.values()) {
			if (value["grpid"] == param["grpid"]) {
				if (value["player"] && value["player"].pauseStatus) {
					value["player"].pause();
					if (value["player"].pauseStatus) {
						result["desc"] = "muteGroup: Failed to unmute the group speaker";
						param["callback"](result);
						rsp = -1;
					}
				}
			}
		}
		var meidaSDKparam = {
			"rsp": 65543,
			"result": rsp,
			"resID": param["grpid"],
			"quiet": false
		}
		cloudICP.dispatch.event.delMSPNotify(meidaSDKparam);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};		
		value.eventName = 'OnUnmuteSpeakerResult';
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnUnmuteSpeakerResult"].funcId;
		value.reqId = tabPageId.toString();
		value.grpid = param.grpid;
		value.callbackFuncId = param.funcId;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, { funcId: FUNCID_ENUM.UNMUTEGROUP, 'value': value });
		return;
	}
    if(undefined != cloudICP.grpCidList[param["grpid"]]){
        if(cloudICP.grpCidList[param["grpid"]] != "-1" && -1 == cloudICP.config["mode"].indexOf("explore")){
            var meidaSDKparam = "{\"description\":\"msp_quite_audio_channel\", \"cmd\": 65543, \"param\":{\"resID\": {0}, \"peerID\": {0}, \"quiet\":false}}".format(
                parseInt(cloudICP.grpCidList[param["grpid"]]), parseInt(param["grpid"])
            );
        
            cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
        }
    }

    for (var index = 0; index < cloudICP.grpList.length; index++) {

        if (cloudICP.grpList[index] == param["grpid"]) {
            cloudICP.grpList.splice(index);
            index--;
        }
    }

    param["callback"]({"rsp": "0", "desc": ""});

}


/**
 * setGroupVolume
 * @param {Object} param {
 *  cid: ,
 *  volume: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.setGroupVolume = function (param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "setGroupVolume: param is invalid" });
        return;
    }

	if (param["value"] != undefined) {
		param = param.value;
	}

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "setGroupVolume: callback is not a function" });
        return;
    }

    var result = {
        "rsp": "-3",
        "desc": ""
    };

    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "setGroupVolume: The user does not logined";
        param["callback"](result);
        return;
    }

    result["rsp"] = "-2";
    if (!param["grpid"]) {
        result["desc"] = "setGroupVolume: The grpid is invalid";
        param["callback"](result);
        return;
    }

    if (param["grpid"] != "-1") {
        if (!cloudICP.util.checkGroupID(param["grpid"])) {
            result["desc"] = "setGroupVolume: The grpid is invalid";
            param["callback"](result);
            return;
        };
    }

    if (!param["volume"]) {
        result["desc"] = "setGroupVolume: The volume is invalid";
        param["callback"](result);
        return;
    }

    if (!cloudICP.util.checkRate(param["volume"])) {
        result["desc"] = "setGroupVolume: The volume is not number";
        param["callback"](result);
        return;
    }

    if (parseInt(param["volume"]).toString() != param['volume']) {
        result["desc"] = "setGroupVolume: The volume is not Integer";
        param["callback"](result);
        return;
    }

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) { 
		cloudICP.grpVolumeList[param["grpid"]] = param["volume"].toString();
		for (const value of _mediaWssMap.values()) {
			if (value["grpid"] == param["grpid"]) {
				if (value["player"]) value["player"].volume(Number(param["volume"]) / 100);
			}
		}
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};			
		value.eventName = 'OnSetVolumeResult';
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnSetVolumeResult"].funcId;
		value.reqId = tabPageId.toString();
		value.grpid = param.grpid;
		value.volume = param.volume;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
			funcId: FUNCID_ENUM.SETGROUPVOLUME,
			'value': value
		});
	} else {
		var meidaSDKparam = "{\"description\":\"msp_set_audio_Volume\", \"cmd\": 65545, \"param\":{\"resID\": -1, \"peerID\": {0}, \"newVolume\": {1} }}".format(
			parseInt(param["grpid"]), parseFloat(param["volume"])
		);
	
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	}

    param["callback"]({ "rsp": "0", "desc": "" });
};


/**
 * muteMic
 * @param {Object} param {
 *  cid: 
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.muteMic = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "muteMic: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "muteMic: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "muteMic: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (param["cid"] != "-1") {
		if (!cloudICP.util.checkCid(param["cid"])) {
			result["desc"] = "muteMic: The cid is invalid";
			param["callback"](result);
			return;
		};

	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		let rsp = 0;
		if (param["cid"] == "-1") {
			for (const value of _mediaWssMap.values()) {
				value["capture"] && value["capture"].pauseAudio(0);
			}
		} else {
			if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["player"]) _mediaWssMap.get(param["cid"])["capture"].pauseAudio(0);
			else rsp = -1;
		}

		var meidaSDKparam = {
			"rsp": 65542,
			"result": rsp,
			"resID": param["cid"],
			"mute": true
		}
		cloudICP.dispatch.event.delMSPNotify(meidaSDKparam);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};		
		value.eventName = 'OnMuteMicResult';	
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnMuteMicResult"].funcId;
		value.reqId = tabPageId.toString();
		value.cid = param.cid;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
	            funcId: FUNCID_ENUM.MUTEMIC,
	            'value': value
	        });
	} else {
		var meidaSDKparam =
			"{\"description\":\"msp_mute_audio_channel\", \"cmd\": 65542, \"param\":{\"resID\": {0}, \"mute\":true}, \"reqId\":\"{1}\"}"
			.format(
				parseInt(param["cid"]), tabPageId
			);
	
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	}

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});

}

/**
 * unmuteMic
 * @param {Object} param {
 *  cid: 
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.unmuteMic = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unmuteMic: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unmuteMic: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "unmuteMic: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (param["cid"] != "-1") {
		if (!cloudICP.util.checkCid(param["cid"])) {
			result["desc"] = "unmuteMic: The cid is invalid";
			param["callback"](result);
			return;
		};
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		let rsp = 0;
		if (param["cid"] == "-1") {
			for (const value of _mediaWssMap.values()) {
				value["capture"] && value["capture"].pauseAudio(1);
			}
		} else {
			if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["player"]) _mediaWssMap.get(param["cid"])["capture"].pauseAudio(1);
			else rsp = -1;
		}

		var meidaSDKparam = {
			"rsp": 65542,
			"result": rsp,
			"resID": param["cid"],
			"mute": false
		}
		cloudICP.dispatch.event.delMSPNotify(meidaSDKparam);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};		
		value.eventName = 'OnUnmuteMicResult';	
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnUnmuteMicResult"].funcId;
		value.reqId = tabPageId.toString();
		value.cid = param.cid;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
			funcId: FUNCID_ENUM.UNMUTEMIC,
			'value': value,
		});
	} else {
		var meidaSDKparam =
			"{\"description\":\"msp_mute_audio_channel\", \"cmd\": 65542, \"param\":{\"resID\": {0}, \"mute\":false}, \"reqId\":\"{1}\"}"
			.format(
				parseInt(param["cid"]), tabPageId
			);
	
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	}

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});

}

/**
 * 二次拨号
 */
ICPSDK_Dispatch_Device.prototype.sendDTMF = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "sendDTMF: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "sendDTMF: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "sendDTMF: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "sendDTMF: The cid is invalid";
		param["callback"](result);
		return;
	};

	if (!param["function"]) {
		result["desc"] = "sendDTMF: The function is not exist";
		param["callback"](result);
		return;
	}

	if (!cloudICP.dispatch.device.isDTMFDone) {
		result["rsp"] = "-4";
		result["desc"] = "sendDTMF: last operation is not finished";
		param["callback"](result);
		return;
	} else {
		cloudICP.dispatch.device.isDTMFDone = false;
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["capture"]) {
			const audiovideoCapture = _mediaWssMap.get(param["cid"])["capture"];
			let ret = audiovideoCapture.send_dtmf(param["function"]);
			if (-1 == ret) {
				result["rsp"] = "-4";
				result["desc"] = "sendDTMF: function value is invalid";
				param["callback"](result);
				return;
			} else if (-2 == ret) {
				result["rsp"] = "-4";
				result["desc"] = "sendDTMF: send failure, recorder not ready.";
				param["callback"](result);
				return;
			}
		}
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};			
		value.eventName = 'OnSendToDTMFResult';		
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnSendToDTMFResult"].funcId;
		value.reqId = tabPageId.toString();
		value.cid = param.cid;
		value.function = param.function;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
			funcId: FUNCID_ENUM.SENDDTMF,
			'value': value
		});
	} else {
		var meidaSDKparam =
			"{\"description\":\"msp_dial_again\", \"cmd\": 65548, \"param\":{\"resID\": {0}, \"functionCode\":\"{1}\"}, \"reqId\":\"{2}\"}"
			.format(
				parseInt(param["cid"]), param["function"], tabPageId
			);
	
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	}


	param["callback"]({
		"rsp": "0",
		"desc": ""
	});

}


/**
 * getSoundDevice
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.getSoundDevice = async function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "getSoundDevice: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "getSoundDevice: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "getSoundDevice: The user does not logined";
		param["callback"](result);
		return;
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		const deviceList = await VideoCapture.getDevices();
		function swapIdAndLabel(device) {
			return {
				...device,
				label: device.deviceId,
				deviceId: device.label,
			};
		}
		const input = [];
		const output = [];
		deviceList.audioDevices.forEach((device) => {
			const swapped = swapIdAndLabel(device);
			if (device.kind === "audioinput") {
				input.push(swapped);
			} else if (device.kind === "audiooutput") {
				output.push(swapped);
			}
		});
		const meidaSDKparam = {
			rsp: 131077,
			input,
			output,
		};
		cloudICP.dispatch.event.delMSPNotify(meidaSDKparam);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};	
		value.eventName = 'OnGetSoundDeviceResult';		
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnGetSoundDeviceResult"].funcId;
		value.reqId = tabPageId.toString();
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.GETSOUNDDEVICE, 'value': value});
	} else {
		var meidaSDKparam = "{\"description\":\"msp_get_audio_dev\", \"cmd\": 131077, \"reqId\": \"{0}\"}"
		.format(
			tabPageId
		);	
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	}

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};

/**
 * getVolume
 * @param {Object} param {
 *  cid: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.getVolume = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "getVolume: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "getVolume: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "getVolume: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (param["cid"] != "-1") {
		if (!cloudICP.util.checkCid(param["cid"])) {
			result["desc"] = "getVolume: The cid is invalid";
			param["callback"](result);
			return;
		};
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		let rsp = 0;
		let AudioVolume = [];
		if (param["cid"] == "-1") {
			let obj = {
				"default": 0,
				"number": "",
				"resID": -1
			};
			AudioVolume.push(obj);
			_mediaWssMap.forEach(item => {
				if (item["player"]) {
					let obj = {};
					obj["resID"] = item["cid"];
					obj["Volume"] = Number(item["player"].getVolume() * 100);
					obj["number"] = "";
					AudioVolume.push(obj);
				}
			})
		} else {
			if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["player"]) {
				let obj = {};
				obj["resID"] = param["cid"];
				obj["Volume"] = Number(_mediaWssMap.get(param["cid"])["player"].getVolume() * 100);
				obj["number"] = "";
				AudioVolume.push(obj);
			}
			else if (!_mediaWssMap.has(param["cid"])) {
				rsp = -1
				result["rsp"] = -1;
				result["desc"] = "getVolume: The current cid is not exist";
				param["callback"](result);
			}
		}

		var meidaSDKparam = {
			"rsp": 65544,
			"result": rsp,
			"VolumeDesc": AudioVolume,
			"resID": param["cid"]
		}
		cloudICP.dispatch.event.delMSPNotify(meidaSDKparam);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};			
		value.eventName = 'OnGetVolumeResult';		
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnGetVolumeResult"].funcId;
		value.reqId = tabPageId.toString();
		value.cid = param.cid;		
		value.callbackFuncId = param.funcId;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
			funcId: FUNCID_ENUM.GETVOLUME,
			'value': value
		});
		return;
	} else {
		var meidaSDKparam = "{\"description\":\"msp_get_audio_volume\", \"cmd\": 65544, \"param\":{\"resID\": {0} }, \"reqId\":\"{1}\"}"
			.format(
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
 * setVolume
 * @param {Object} param {
 *  cid: ,
 *  volume: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.setVolume = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setVolume: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setVolume: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "setVolume: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (param["cid"] != "-1") {
		if (!cloudICP.util.checkCid(param["cid"])) {
			result["desc"] = "setVolume: The cid is invalid";
			param["callback"](result);
			return;
		};
	}

	if (!param["volume"]) {
		result["desc"] = "setVolume: The volume is invalid";
		param["callback"](result);
		return;
	}

	if (!cloudICP.util.checkRate(param["volume"])) {
		result["desc"] = "setVolume: The volume is not number";
		param["callback"](result);
		return;
	}

	if (parseInt(param["volume"]).toString() != param['volume']) {
		result["desc"] = "setVolume: The volume is not Integer";
		param["callback"](result);
		return;
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) { 
		let rsp = 0;
		// 设置全场音量
		if (param["cid"] == "-1") {
			for (const value of _mediaWssMap.values()) {
				value["player"] && value["player"].volume(Number(param["volume"]) / 100);
			}
		} else {
			if (_mediaWssMap.has(param["cid"]) && _mediaWssMap.get(param["cid"])["player"]) _mediaWssMap.get(param["cid"])["player"].volume(Number(param["volume"]) / 100);
			else rsp = -1;
		}

		var meidaSDKparam = {
			"rsp": 65545,
			"result": rsp,
			"newVolume": param["Volume"],
			"resID": param["cid"]
		}
		cloudICP.dispatch.event.delMSPNotify(meidaSDKparam);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};			
		value.eventName = 'OnSetVolumeResult';
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnSetVolumeResult"].funcId;
		value.reqId = tabPageId.toString();
		value.cid = param.cid;
		value.volume = param.volume;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
			funcId: FUNCID_ENUM.SETVOLUME,
			'value': value
		});
	} else {
		var meidaSDKparam =
			"{\"description\":\"msp_set_audio_Volume\", \"cmd\": 65545, \"param\":{\"resID\": {0}, \"newVolume\": {1} }, \"reqId\":\"{2}\"}"
			.format(
				parseInt(param["cid"]), parseFloat(param["volume"]), tabPageId
			);
	
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	}

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};

/**
 * setRingVolume
 * @param {Object} param {
 *  cid: ,
 *  volume: ,
 *  callback: ,
 * }
 */
 ICPSDK_Dispatch_Device.prototype.setRingVolume = function(param) {
	cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (undefined == param) {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "setRingVolume: param is invalid" });
        return;
    }
 
	if (param["value"] != undefined) {
		param = param.value;
	}

    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, { "logLevel": "error", "logMsg": "setRingVolume: callback is not a function" });
        return;
    }
 
    var result = {
        "rsp": "-3",
        "desc": ""
    };
 
    if (!cloudICP.userInfo["isdn"]) {
        result["desc"] = "setRingVolume: The user does not logined";
        param["callback"](result);
        return;
    }
 
    result["rsp"] = "-2";
 
    if (!param["volume"]) {
        result["desc"] = "setRingVolume: The volume is invalid";
        param["callback"](result);
        return;
    }
 
    if(!cloudICP.util.checkRate(param["volume"])){
        result["desc"] = "setRingVolume: The volume is not number";
        param["callback"](result);
        return;
    }
 
    if(parseInt(param["volume"]).toString() != param['volume']){
        result["desc"] = "setRingVolume: The volume is not Integer";
        param["callback"](result);
        return;
    }
 
	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		if (param["volume"] > 100) param["volume"] = 100;
		cloudICP.noplugin.setStoneVolume(param["volume"]);
		cloudICP.ringVolume = param["volume"];

		var meidaSDKparam = {
			"rsp": 131082,
			"result": 0,
			"newVolume": param["Volume"],
		}
		cloudICP.dispatch.event.delMSPNotify(meidaSDKparam);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};		
		value.eventName = 'OnSetRingVolumeResult';	
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnSetRingVolumeResult"].funcId;
		value.reqId = tabPageId.toString();
		value.volume = param.volume;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
			funcId: FUNCID_ENUM.SETRINGVOLUME,
			value: value
		});
	} else {
		var meidaSDKparam = "{\"description\":\"msp_set_ring_Volume\", \"cmd\": 131082, \"param\":{\"newVolume\": {0} }}".format(
			parseFloat(param["volume"])
		);
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	}

    param["callback"]({"rsp": "0", "desc": ""});
};

/**
 * assignSoundDevice
 * @param {Object} param {
 *  cid: ,
 *  number:,
 *  outputDev: ,
 *  inputDev: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.assignSoundDevice = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "assignSoundDevice: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "assignSoundDevice: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "assignSoundDevice: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (param["cid"] != "-1") {
		if (!cloudICP.util.checkCid(param["cid"])) {
			result["desc"] = "assignSoundDevice: The cid is invalid";
			param["callback"](result);
			return;
		};

		// var call =  cloudICP.util.callStatusMgr.allCalls[param["cid"]];
		// if (!call || call.callState != cloudICP.util.callStatusMgr.CONNECTING) {
		//     result["desc"] = "assignSoundDevice: The cid is invalid";
		//     param["callback"](result);
		//     return;
		// }
	}

	if (param["number"] != "conference") {
		if (!cloudICP.util.checkIsdn(param["number"])) {
			result["desc"] = "assignSoundDevice: The number is invalid";
			param["callback"](result);
			return;
		}
	}

	if (!param["outputDev"] && !param["inputDev"]) {
		result["desc"] = "assignSoundDevice: The inputDev or outputDev is invalid";
		param["callback"](result);
		return;
	} else if (!param["outputDev"]) {
		param["outputDev"] = "";
	} else if (!param["inputDev"]) {
		param["inputDev"] = "";
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		if(param["cid"] != -1){
			const bindInfo = {
				cid: param["cid"],
				number: param["number"],
				audioDevice: {
				  inputDev: param["inputDev"],
				  outputDev: param["outputDev"],
				  isValid: true,
				},
			  };
			  const mediaWssMap = _mediaWssMap.get(param["cid"]);
			  const handleDeviceSwitch = (deviceType, deviceId, switchFunction) => {
				if (mediaWssMap && mediaWssMap[deviceType]) {
				  const timer = setTimeout(() => {
					const device = mediaWssMap[deviceType];
					device[switchFunction](deviceId);
		  
					const oldInfo = _mediaWssMap.get(param["cid"]) || {};
					_mediaWssMap.set(param["cid"], {
					  ...oldInfo,
					  devInfo: {
						micId:
						  deviceType === "capture" ? deviceId : oldInfo?.devInfo?.micId,
						speakerId:
						  deviceType === "player"
							? deviceId
							: oldInfo?.devInfo?.speakerId,
					  },
					});
		  
					clearTimeout(timer);
				  }, 100);
				  console.log(`${deviceType} 切换成功: ${deviceId}`);
				  param["callback"]({
					"rsp": "0",
					"desc": ""
				});
				} else {
				  console.log(`无法找到 ${deviceType}`);
				  param["callback"]({
					"rsp": "-2",
					"desc": ""
				});
				}
			  };
			  handleDeviceSwitch("player", param["outputDev"], "switchSpeaker");
			  handleDeviceSwitch("capture", param["inputDev"], "switchMicrophone");
			  cloudICP.dispatch.event.delMSPNotify(bindInfo);
		}else{
			const bindInfo = {
				cid: param["cid"],
				number: param["number"],
				audioDevice: {
				  inputDev: param["inputDev"],
				  outputDev: param["outputDev"],
				  isValid: true,
				},
			};
			cloudICP.config['devInfo']={
				micId:param["inputDev"],
				speakerId:param["outputDev"]
			}
			cloudICP.dispatch.event.delMSPNotify(bindInfo);

		}
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};			
		value.eventName = 'OnAssignSoundDeviceResult';
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnAssignSoundDeviceResult"].funcId;
		value.reqId = tabPageId.toString();
		value.cid = param.cid;
		value.number = param.number;
		value.outputDev = param.outputDev;
		value.inputDev = param.inputDev;
		value.callbackFuncId = param.funcId;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
			funcId: FUNCID_ENUM.SWITCHAUDIODEVICE,
			'value': value,
		});
		return
	} else {
		var meidaSDKparam =
		  '{"description":"msp_assign_sound_device", "cmd": 65546, "param":{"resID": {0}, "number": "{1}", "mediaInfo":{"outputDev":"{2}", "inputDev": "{3}" }}, "reqId":"{4}"}'.format(
			parseInt(param["cid"]),
			param["number"],
			param["outputDev"],
			param["inputDev"],
			tabPageId
		  );
	
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
		param["callback"]({
			"rsp": "0",
			"desc": ""
		});
	  }


};

/**
 * querySoundDevice
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.querySoundDevice = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "querySoundDevice: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "querySoundDevice: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "querySoundDevice: The user does not logined";
		param["callback"](result);
		return;
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		console.log("免插件模式：查询声卡设备");
		let rsp = 0;
		const devices = [];
		_mediaWssMap.forEach((value, key) => {
			if (value.devInfo) {
				devices.push({
				  mediaInfo: {
					inputDev: value.devInfo.micId || [],
					outputDev: value.devInfo.speakerId || [],
				  },
				  number: value.number,
				});
			}
		});
		if (devices.length === 0 && cloudICP.config["devInfo"]) {
		  devices.push({
			mediaInfo: {
			  inputDev: cloudICP.config["devInfo"].micId || [],
			  outputDev: cloudICP.config["devInfo"].speakerId || [],
			},
			number: "",
		  });
		}
		const meidaSDKparam = {
		  rsp: 65547,
		  result: rsp,
		  assignList: devices,
		};
		cloudICP.dispatch.event.delMSPNotify(meidaSDKparam);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};	
		value.eventName = 'OnQuerySoundDeviceResult';		
		value.funcId = cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnQuerySoundDeviceResult"].funcId;
		value.reqId = tabPageId.toString();
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
			funcId: FUNCID_ENUM.QUERYSOUNDDEVICE,
			'value': value
		});
	} else {
		var meidaSDKparam =
		  '{"description":"msp_query_sound_device", "cmd": 65547 , "reqId": "{0}"}'.format(
			tabPageId
		  );
	
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	  }

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};

/**
 * queryCameraAbility
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.queryCameraAbility = async function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryCameraAbility: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "queryCameraAbility: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "queryCameraAbility: The user does not logined";
		param["callback"](result);
		return;
	}

	if (undefined == cloudICP.config["cameraInfo"]) {
		result["rsp"] = "-4";
		result["desc"] = "queryCameraAbility: The camera info is lost.";
		param["callback"](result);
		return;
	}

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) { //aaron_debug work.js sendmessage() 需要在多窗口获取到cameraInfo后，再将cameraInfo传给work.js
		const rMaps = {
			"1": { width: 176, height: 144, ability: 1 },
			"0": { width: 352, height: 288, ability: 2 },
			"2": { width: 640, height: 480, ability: 4 },
			"3": { width: 1280, height: 720, ability: 8 },
			"4": { width: 1920, height: 1080, ability: 16 },
			"5": { width: 2560, height: 1440, ability: 32 },
			"6": { width: 4096, height: 2160, ability: 64 }
		};
		const supportedConstraints = await window.VideoCapture.getSupportedConstraints();
		if (supportedConstraints && supportedConstraints.width && supportedConstraints.height) {
			const maxWidth = supportedConstraints.width.max;
			const minWidth = supportedConstraints.width.min;
			const maxHeight = supportedConstraints.height.max;
			const minHeight = supportedConstraints.height.min;
			let cameraInfo = 0;
			for (const [key, value] of Object.entries(rMaps)) {
				if (value.width >= minWidth &&
					value.width <= maxWidth &&
					value.height >= minHeight &&
					value.height <= maxHeight) {
					cameraInfo += value.ability;
				}
			}
			cloudICP.config["cameraInfo"] = cameraInfo;
			param["callback"]({
				"rsp": "0",
				"desc": "",
				"camera_ability": cloudICP.config["cameraInfo"]
			});
		} else {
			param["callback"]({
				"rsp": "-4",
				"desc": "Failed to get supported constraints",
				"camera_ability": ""
			});
		}
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		var value = {};
		value.funcId = param.funcId
		value.reqId = tabPageId.toString();
		value.cid = param.cid;
		value.callbackFuncId = param.funcId;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
			funcId: FUNCID_ENUM.CAMERAABILITY,
			value: param,
		});
	}  else {
		param["callback"]({
			"rsp": "0",
			"desc": "",
			"camera_ability": cloudICP.config["cameraInfo"]
		});
	}
};

/**
 * stopPlayTone
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.stopPlayTone = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "stopPlayTone: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "stopPlayTone: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "stopPlayTone: The user does not logined";
		param["callback"](result);
		return;
	}

	// 停止振铃
	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) { 
		ringingList.forEach(item => {
			cloudICP.noplugin.closeRingtone(item.cid);
		})
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //BUG20261116410019 fix: forward stop-tone to the page (funcId 35, tone-only) instead of STOPALLRINGANDCLOSECONNECTIONS(20) which closed all monitor players
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
			funcId: FUNCID_ENUM.STOPALLRINGTONES,
		});
	} else {
        var reqParam;
        if (param["cid"] == undefined) {
            reqParam = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\":\"{1}\"}".format(
                parseInt("0"), tabPageId
            );
        }
        else {
            if (param["cid"] != "-1") {
                if (!cloudICP.util.checkCid(param["cid"])) {
                    result["desc"] = "stopPlayTone: The cid is invalid";
                    param["callback"](result);
                    return;
                };
            }
            reqParam = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\":\"{1}\"}".format(
                parseInt(param["cid"]), tabPageId
            );
        }
	
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(reqParam, true);
	}

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};

/**
 * getVersion
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.getVersion = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "getVersion: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "getVersion: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		param["callback"]({
			"rsp": "0",
			"desc": "",
			"versions": {
				"sdkVersion": cloudICP.userInfo["sdkVersion"],
				"serverVersion": cloudICP.userInfo["serverVersion"]
			}
		});
	} else {
		param["callback"]({
			"rsp": "0",
			"desc": "",
			"versions": {
				"mspVersion": cloudICP.userInfo["mspVersion"],
				"sdkVersion": cloudICP.userInfo["sdkVersion"],
				"serverVersion": cloudICP.userInfo["serverVersion"]
			}
		});
	}
};

/**
 * getMspVersion
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.getMspVersion = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "getMspVersion: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "getMspVersion: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	param["callback"]({
		"rsp": "0",
		"desc": "",
		"versions": {
			"mspVersion": cloudICP.userInfo["mspVersion"]
		}
	});
};

/**
 * initMRS
 * @param {Object} param {
 *  mrsIp: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.initMRS = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "initMRS: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "initMRS: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "initMRS: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";

	if (!cloudICP.util.checkIp(param["mrsIp"])) {
		result["desc"] = "initMRS: The mrsIp is invalid";
		param["callback"](result);
		return;
	}

	// 初始化录音录像查询
	var ajaxReq = {
		"type": "PUT",
		"url": cloudICP.getSdkServerUrl() + "/v1/register/" + cloudICP.userInfo["isdn"] + "/initmrs",
		"async": false,
		"data": {
			"mrsServerIP": param["mrsIp"],
		},
		"callback": function(data) {
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxReq);
};

/**
 * forceInit
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.forceInitMSP = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "forceInitMSP: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "forceInitMSP: callback is not a function"
		});
		return;
	}

	cloudICP.dispatch.webSocket._medisServerWs.send('ForceLogin');

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};


/**
 * hideVideoWindow
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.hideVideoWindow = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "hideVideoWindow: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "hideVideoWindow: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (param["cid"] != "-1") {
		if (!cloudICP.util.checkCid(param["cid"])) {
			result["desc"] = "hideVideoWindow: The cid is invalid";
			param["callback"](result);
			return;
		};
	}


	var meidaSDKparam = "{\"description\":\"hide_video_window\", \"cmd\": 196616, \"cmd_cover\": 65565, \"param\":{\"cid\": {0}}, \"reqId\":\"{1}\"}".format(
		parseInt(param["cid"]), tabPageId
	);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};


/**
 * windowOnTop
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.windowOnTop = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "windowOnTop: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "windowOnTop: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (param["cid"] != "-1") {
		if (!cloudICP.util.checkCid(param["cid"])) {
			result["desc"] = "windowOnTop: The cid is invalid";
			param["callback"](result);
			return;
		};
	}


	var meidaSDKparam =
		"{\"description\":\"msp_window_top\", \"cmd\": 196614, \"param\":{\"cid\": {0}, \"isOnTop\":  {1}}, \"reqId\":\"{1}\"}".format(
			parseInt(param["cid"]), param["isOnTop"], tabPageId
		);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};


/**
 * windowDragEnable
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.windowDragEnable = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "windowDragEnable: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "windowDragEnable: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (param["cid"] != "-1") {
		if (!cloudICP.util.checkCid(param["cid"])) {
			result["desc"] = "windowDragEnable: The cid is invalid";
			param["callback"](result);
			return;
		};
	}

	var meidaSDKparam =
		"{\"description\":\"msp_window_set_enable_drag\", \"cmd\": 196615, \"param\":{\"cid\": {0}, \"isDrag\":  {1}}, \"reqId\":\"{2}\"}"
		.format(
			parseInt(param["cid"]), param["isDrag"], tabPageId
		);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};


/**
 * showWindowBorder
 * @param {Object} param {
 *  resID: ,
 *  border: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.showWindowBorder = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "getResolution: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "getResolution: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "initMRS: The user does not logined";
		param["callback"](result);
		return;
	}

	if (!param["resID"] && !param["cid"]) {
		result["desc"] = "monitorVideo: The resID is invalid";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";

	var meidaSDKparam = {
		"description": "show_window_border",
		"cmd": 196617,
		"param": param
	}

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};


/**
 * setWindowInfo
 * @param {Object} param {
 *  cid:,
 *  windowInfo: {
 *      width:
 *      height:
 *      posX:
 *      posY:
 *  },
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.setWindowInfo = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setWindowInfo: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setWindowInfo: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "initMRS: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";

	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "setWindowInfo: The cid is invalid";
		param["callback"](result);
		return;
	}

	var call = cloudICP.util.callStatusMgr.allCalls[param["cid"]];
	if (call && call.callState != cloudICP.util.callStatusMgr.CONNECTING) {
		result["desc"] = "setWindowInfo: The cid is invalid";
		param["callback"](result);
		return;
	}

	var videoInfo = cloudICP.util.callStatusMgr.videoMediaInfoBuf[param["cid"]];

	if (videoInfo == undefined) {
		result["desc"] = "setWindowInfo: The cid is invalid";
		param["callback"](result);
		return;
	}

	if (param["windowInfo"] != undefined) {
		if (!cloudICP.util.isNumber(param["windowInfo"]["width"]) || param["windowInfo"]["width"] > 2147483647) {
			result["desc"] = "setWindowInfo: The width is invalid";
			param["callback"](result);
			return;
		}

		if (!cloudICP.util.isNumber(param["windowInfo"]["height"]) || param["windowInfo"]["width"] > 2147483647) {
			result["desc"] = "setWindowInfo: The height is invalid";
			param["callback"](result);
			return;
		}

		if (!cloudICP.util.isNumber(param["windowInfo"]["posX"]) || param["windowInfo"]["width"] > 2147483647) {
			result["desc"] = "setWindowInfo: The posX is invalid";
			param["callback"](result);
			return;
		}

		if (!cloudICP.util.isNumber(param["windowInfo"]["posY"]) || param["windowInfo"]["width"] > 2147483647) {
			result["desc"] = "setWindowInfo: The posY is invalid";
			param["callback"](result);
			return;
		}

		var callStatusMgr = cloudICP.util.callStatusMgr;
		if (undefined != callStatusMgr.windowInfos[param["cid"]]) {
			callStatusMgr.windowInfos[param["cid"]]["width"] = param["windowInfo"]["width"];
			callStatusMgr.windowInfos[param["cid"]]["height"] = param["windowInfo"]["height"];
			callStatusMgr.windowInfos[param["cid"]]["posX"] = param["windowInfo"]["posX"];
			callStatusMgr.windowInfos[param["cid"]]["posY"] = param["windowInfo"]["posY"];
		}
		var windowInfo = param["windowInfo"];
	}

	var meidaSDKparam =
		"{\"description\":\"modify_window\", \"cmd\": 196611, \"cmd_cover\": 65564, \"param\":{\"cid\": {0}, \"width\": {1}, \"height\": {2}, \"x\": {3}, \"y\": {4}}, \"reqId\":\"{5}\"}"
		.format(
			parseInt(param["cid"]), parseInt(windowInfo["width"]), parseInt(windowInfo["height"]), parseInt(
				windowInfo["posX"]), parseInt(windowInfo["posY"]), tabPageId
		);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};

/**
 * getResolution
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.getResolution = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "getResolution: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "getResolution: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "initMRS: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";

	var meidaSDKparam = "{\"description\":\"get_screen_resolution\", \"cmd\": 196612, \"param\":{}, \"reqId\": \"{0}\"}"
	.format(
		tabPageId
	);

	cloudICP.dispatch.webSocket.sendDataToDeamonSDK(meidaSDKparam, true);

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};

/**
 * 截图
 */
ICPSDK_Dispatch_Device.prototype.snapshot = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "snapshot: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "snapshot: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "snapshot: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "snapshot: The cid is invalid";
		param["callback"](result);
		return;
	};

	if (!param["SnapshotPath"]) {
		result["desc"] = "snapshot: The SnapshotPath is not exist";
		param["callback"](result);
		return;
	}

	if (!param["SnapshotFormat"]) {
		param["SnapshotFormat"] = "bmp"
	}

	// 截图
	var meidaSDKparam =
		"{\"description\":\"msp_snapshot\", \"cmd\": 65552, \"param\":{\"cid\": {0}, \"SnapshotPath\": \"{1}\", \"SnapshotFormat\":\"{2}\"}, \"reqId\":\"{3}\"}"
		.format(
			parseInt(param["cid"]), param["SnapshotPath"], param["SnapshotFormat"], tabPageId
		);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});

}

/**
 * 设置本地录音录像存储路径
 */
 ICPSDK_Dispatch_Device.prototype.setLocalRecordParam = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId;
	if (undefined == param.tabPageId){
		tabPageId = 0;
	} else {
		tabPageId = param.tabPageId;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setLocalRecordParam: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setLocalRecordParam: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "setLocalRecordParam: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	var localRecordPath = "";
	var localRecordMinDiskCap;
	if (undefined != param["localRecordPath"]) {
		localRecordPath = param["localRecordPath"];
	} else {
		localRecordPath = cloudICP.config["localRecordPath"];
	}

	if (undefined != param["localRecordMinDiskCap"]) {
		localRecordMinDiskCap = param["localRecordMinDiskCap"];
	} else {
		localRecordMinDiskCap = cloudICP.config["localRecordMinDiskCap"];
	}
	localRecordPath = localRecordPath.replaceAll('\\','/');
	// 设置本地录音录像存储路径
	var meidaSDKparam =
		"{\"description\":\"set_LocalRecordParam\", \"cmd\": 65558, \"param\":{\"localRecordPath\":\"{0}\",\"localRecordMinDiskCap\":{1}, \"userId\":\"{2}\"},  \"reqId\":\"{3}\"}"
		.format( localRecordPath, localRecordMinDiskCap, cloudICP.userInfo["isdn"], tabPageId);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);

	function handleSetLocalRecordCallbackMsg(data) {
		var backMsg = {};
		backMsg["rsp"] = data["result"];
		backMsg["desc"] = "";
		if (5 == data["result"]) {
			backMsg["desc"] = "setRecordMinDiskCap failed: Actual free disk space is insufficient.";
		}
		else if(0 == data["result"]) {
			backMsg["desc"] = "";
		}
		param["callback"](backMsg);
	}
	cloudICP.dispatch.webSocket._mediaSdkRspFuncs["65558"] = handleSetLocalRecordCallbackMsg;

}

/**
 * 开始录音录像
 */
ICPSDK_Dispatch_Device.prototype.startLocalRecord = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId;
	if (undefined == param.tabPageId){
		tabPageId = 0;
	} else {
		tabPageId = param.tabPageId;
	}

	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "startLocalRecord: param is invalid"
		});
		return;
	}
	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "startLocalRecord: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "startLocalRecord: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "startLocalRecord: The cid is invalid";
		param["callback"](result);
		return;
	};

	if (-1 < cloudICP.dispatch.device.recordsArr.indexOf(param["cid"])) {
		result["rsp"] = "3";
		result["desc"] = "startLocalRecord: The current recording task is in progress.";
		param["callback"](result);
		return;
	}

	if (!param["Type"]) {
		result["desc"] = "startLocalRecord: The Type is not exist";
		param["callback"](result);
		return;
	}
	
	// 开始录像
	var meidaSDKparam =
		"{\"description\":\"start_LocalRecord\", \"cmd\": 65553, \"param\":{\"cid\": {0}, \"Type\": {1}, \"autoDelete\": {2}, \"userId\":\"{3}\"}, \"reqId\":\"{3}\"}"
		.format(
			parseInt(param["cid"]), param["Type"], param["autoDelete"], cloudICP.userInfo["isdn"],tabPageId
		);

	function handleStartLocalRecordCallbackMsg(data) {
		var backMsg = {};
		var iNum = cloudICP.dispatch.device.recordsArr.indexOf(param["cid"]);
		backMsg["rsp"] = data["result"];
		backMsg["desc"] = "";
		if (3 == data["result"]) {
			backMsg["desc"] = "The business conversation does not exist.";
			cloudICP.dispatch.device.recordsArr.splice(iNum,1);
		}else if(8 == data["result"]){
			backMsg["desc"] = "Insufficient partition space of the local hard disk.";
			cloudICP.dispatch.device.recordsArr.splice(iNum,1);
		}
		param["callback"](backMsg);
	}
	cloudICP.dispatch.webSocket._mediaSdkRspFuncs["65553"] = handleStartLocalRecordCallbackMsg;
	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	cloudICP.dispatch.device.recordsArr.push(param["cid"]);
}

/**
 * 关闭录音录像
 */
ICPSDK_Dispatch_Device.prototype.stopLocalRecord = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId;
	if (undefined == param.tabPageId){
		tabPageId = 0;
	} else {
		tabPageId = param.tabPageId;
	}

	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "stopLocalRecord: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "stopLocalRecord: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "stopLocalRecord: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "stopLocalRecord: The cid is invalid";
		param["callback"](result);
		return;
	};

	var iNum = cloudICP.dispatch.device.recordsArr.indexOf(param["cid"]);
	if (-1 == iNum) {
		result["rsp"] = "3";
		result["desc"] = "stopLocalRecord: Not recording task of this cid in progress.";
		param["callback"](result);
		return;
	}

	var meidaSDKparam =
		"{\"description\":\"stop_LocalRecord\", \"cmd\": 65554, \"param\":{\"cid\": {0}}, \"reqId\":\"{1}\"}".format(
			parseInt(param["cid"]), tabPageId
		);
	
	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	cloudICP.dispatch.device.recordsArr.splice(iNum,1);
	
	param["callback"]({
		"rsp": "0",
		"desc": ""
	});

}


/**
 * playAudioShortMsg
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.playAudioShortMsg = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "playAudioShortMsg: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "playAudioShortMsg: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	result["rsp"] = "-2";
	if (!param["audioMsg"]) {
		result["desc"] = "The audioMsg is invalid";
		param["callback"](result);
		return;
	}

	var meidaSDKparam =
		"{\"description\":\"msp_play_audio_shortMsg\", \"cmd\": 131081, \"param\":{\"audioMsg\": \"{0}\"}, \"reqId\":\"{1}\"}".format(
			param["audioMsg"], tabPageId
		);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};


/**
 * createWindow 创建用户视频窗口
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.createWindow = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param || undefined == param["windowInfo"]) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "createWindow: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "createWindow: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] += "The user does not logined";
		param["callback"](result);
		return;
	}

	if (undefined == param["windowInfo"]["width"] || !cloudICP.util.isNumber(param["windowInfo"]["width"]) || param[
			"windowInfo"]["width"] > 2147483647) {
		result["desc"] += "createWindow: The width is invalid, use defult value 400; ";
		param["windowInfo"]["width"] = 400;
	}
	if (undefined == param["windowInfo"]["height"] || !cloudICP.util.isNumber(param["windowInfo"]["height"]) ||
		param["windowInfo"]["height"] > 2147483647) {
		result["desc"] += "createWindow: The height is invalid, use defult value 225; ";
		param["windowInfo"]["height"] = 225;
	}
	if (undefined == param["windowInfo"]["posX"] || !cloudICP.util.isNumber(param["windowInfo"]["posX"]) || param[
			"windowInfo"]["posX"] > 2147483647) {
		result["desc"] += "createWindow: The posX is invalid, use defult value 400; ";
		param["windowInfo"]["posX"] = 400;
	}
	if (undefined == param["windowInfo"]["posY"] || !cloudICP.util.isNumber(param["windowInfo"]["posY"]) || param[
			"windowInfo"]["posY"] > 2147483647) {
		result["desc"] += "createWindow: The posY is invalid, use defult value 400; ";
		param["windowInfo"]["posY"] = 400;
	}
	if (undefined == param["windowInfo"]["showToolbar"] || !cloudICP.util.isNumber(param["windowInfo"][
			"showToolbar"
		]) || param["windowInfo"]["showToolbar"] > 255) {
		result["desc"] += "createWindow: The showToolbar is invalid, use defult value 1; ";
		param["windowInfo"]["showToolbar"] = 1;
	}
	if (undefined == param["windowInfo"]["buttonIDs"] || !cloudICP.util.isNumber(param["windowInfo"][
			"buttonIDs"
		]) || param["windowInfo"]["buttonIDs"] > 255) {
		result["desc"] += "createWindow: The buttonIDs is invalid, use defult value 0; ";
		param["windowInfo"]["buttonIDs"] = 0;
	}
	if (undefined == param["windowInfo"]["hide"]) {
		result["desc"] += "createWindow: The hide is invalid, use defult value false; ";
		param["windowInfo"]["hide"] = false;
	}
	if (undefined == param["windowInfo"]["enableDrag"]) {
		result["desc"] += "createWindow: The enableDrag is invalid, use defult value true; ";
		param["windowInfo"]["enableDrag"] = true;
	}

	result["rsp"] = "-2";
	var userWindowId = cloudICP.util.getUserWindowId();
	var userWindowName = "";
	if (!param["windowInfo"]["windowName"]) {
		userWindowName = userWindowId.toString();
	}
	var iResult = cloudICP.util.checkUserWindowId(userWindowId, "create");
	if (0 == iResult) {
		result["desc"] = "createWindow: The userWindowId is invalid";
		param["callback"](result);
		return;
	} else if (2 == iResult) {
		result["desc"] = "createWindow: The userWindowId is used, created user window.";
		param["callback"](result);
		return;
	}
	var videoResizeMode = cloudICP.config["videoResizeMode"];
	if (undefined != param["windowInfo"]["videoResizeMode"]) {
		videoResizeMode = param["windowInfo"]["videoResizeMode"];
	}
	var meidaSDKparam =
		"{\"description\":\"msp_create_video_window\", \"cmd\": 196610, \"param\":{\"userWindowId\":{0}, \"windowName\": \"{1}\", \"mode\": \"{2}\", \"width\": {3}, \"height\": {4}, \"x\": {5}, \"y\":{6}, \"showToolbar\": {7}, \"buttonIDs\": {8}, \"hide\":{9}, \"enableDrag\":{10} }, \"reqId\": \"{11}\", \"videoResizeMode\": {12} }"
		.format(
			userWindowId, userWindowName, "window", param["windowInfo"]["width"], param["windowInfo"]["height"],
			param["windowInfo"]["posX"], param["windowInfo"]["posY"],
			param["windowInfo"]["showToolbar"], param["windowInfo"]["buttonIDs"], param["windowInfo"]["hide"],
			param["windowInfo"]["enableDrag"], tabPageId, videoResizeMode
		)
	result["rsp"] = 0;
	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	param["callback"](result);
};


/**
 * destroyWindow 释放用户创建的视频窗口
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.destroyWindow = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param && undefined == param["userWindowId"]) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "destroyWindow: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "destroyWindow: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	var iResult = cloudICP.util.checkUserWindowId(param["userWindowId"], "destroy");
	if (0 == iResult) {
		result["desc"] = "destroyWindow: The userWindowId is invalid";
		param["callback"](result);
		return;
	}
	var resID = undefined;
	Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function(key) {
		if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["userWindowId"] &&
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["userWindowId"] == param[
				"userWindowId"]) {
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["isNeedDestroyWindow"] = true;
			resID = key;
		}
	});
	if (resID == undefined) { //用户窗口还没有建立媒体面
		if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[param["userWindowId"].toString()]) {
			if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[param["userWindowId"].toString()][
					"value"
				]["cid"]) {
				var cid = cloudICP.util.callStatusMgr.videoMediaInfoBuf[param["userWindowId"].toString()]["value"][
					"cid"
				];
				if (undefined != cloudICP.util.callStatusMgr.windowInfos[cid.toString()]) {
					delete cloudICP.util.callStatusMgr.windowInfos[cid.toString()];
				}
			}
			if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[param["userWindowId"].toString()]["value"]["to"]) {
				var to = cloudICP.util.callStatusMgr.videoMediaInfoBuf[param["userWindowId"].toString()]["value"]["to"];
				if (undefined != cloudICP.util.callStatusMgr.windowInfos[to.toString()]) {
					delete cloudICP.util.callStatusMgr.windowInfos[to.toString()];
					if (cloudICP.util.callStatusMgr.videoMonitorWindowInfo[to.toString()]) {
						delete cloudICP.util.callStatusMgr.videoMonitorWindowInfo[to.toString()];
					}
				}
			}
		}
		var meidaSDKparam =
			"{\"description\":\"msp_delete_close_userWindow\", \"cmd\": 196613, \"param\":{\"userWindowId\":{0}}, \"reqId\": \"{1}\"}"
			.format(
				parseInt(param["userWindowId"]), tabPageId
			);
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
		param["callback"]({
			"rsp": "0",
			"desc": ""
		});
		return;
	};
	//关闭窗口上的业务
	var callStatusMgr = cloudICP.util.callStatusMgr;
	var call = callStatusMgr.allCalls[resID];
	if (call) {
		var param = {
			cid: resID,
			callback: function(data) {
				setTimeout(function() {
					cloudICP.util.log(tabPageId, { "logLevel": "info", "logMsg": "close [" + resID + "] window rsp: " + JSON.stringify(data) });
				}, 0);
			}
		}
		if (call.callType == callStatusMgr.VIDEO || call.callType == callStatusMgr.MONITOR || call.callType ==
			callStatusMgr.VIDEODISPATCH) {
			cloudICP.dispatch.video.release(param);
			return;
		}
		if (call.callType == callStatusMgr.VIDEOCONF) {
			var confInfo = cloudICP.util.callStatusMgr.confMgr[cloudICP.util.callStatusMgr.currentGoingConf];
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
	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
};

/**
 * ringType
 * @param {
 *  ringType: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.ringType = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "ringType: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "ringType: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "ringType: User not logged.";
		param["callback"](result);
		return;
	};

	var result = {
		"rsp": "-2",
		"desc": ""
	};

	if (!param["ringType"] || typeof(param["ringType"]) != "string" || (param["ringType"] != "0" && param[
			"ringType"] != "1")) {
		result["desc"] = "ringType: The ringType is invalid";
		param["callback"](result);
		return;
	}

	cloudICP.util.ringType = param["ringType"];

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
}


/**
 * setLinkedPhone() set linked phone isnd
 * @param {Object} param {
 *  "phoneIsdn": ,
 *  "linkMode": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.setLinkedPhone = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"setLinkedPhone": "param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"setLinkedPhone": "callback is not a function"
		});
		return;
	}


	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "setLinkedPhone: User not logged.";
		param["callback"](result);
		return;
	};

	result["rsp"] = "-2";
	if (!cloudICP.util.checkIsdn(param["phoneIsdn"])) {
		result["desc"] = "setLinkedPhone: The phoneIsdn is invalid";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/voicecall/" + cloudICP.userInfo["isdn"] + "/linkphone";

	var resParam = {
		"opt": "set",
		"param": {
			"phoneISDN": param["phoneIsdn"],
			"linkedMode": param["linkMode"]
		}
	};

	resParam["param"]["reqId"] = tabPageId;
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

/**
 * setMediaMode() set isMediaDataPassthrough 
 * @param {Object} param {
 *  "cid": ,
 *  "type": ,
 *  "switch": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.setMediaMode = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setMediaMode: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setMediaMode: callback is not a function"
		});
		return;
	}
	var result = {
		"rsp": "-2",
		"desc": ""
	};

	if (undefined == param["type"] || ("0" != param["type"] && "1" != param["type"] && "2" != param["type"] && "3" != param["type"]) ) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setMediaMode: param'type is invalid !"
		});
		result["desc"] = "setMediaMode: param'type is invalid.";
		param["callback"](result);
		return;
	}
	
	if (undefined != param["destAudio"] && (0 != param["destAudio"] && 1 != param["destAudio"]) ) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setMediaMode: param'destAudio is invalid !"
		});
		result["desc"] = "setMediaMode: param'destAudio is invalid.";
		param["callback"](result);
		return;
	}
	
	if (undefined != param["bitDepth"] && (16 != param["bitDepth"] && 32 != param["bitDepth"]) ) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setMediaMode: param'bitDepth is invalid !"
		});
		result["desc"] = "setMediaMode: param'bitDepth is invalid.";
		param["callback"](result);
		return;
	}
 
	if (undefined != param["direction"] && ("0" != param["direction"] && "1" != param["direction"] && "2" != param["direction"]) ) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setMediaMode: param'direction is invalid !"
		});
		result["desc"] = "setMediaMode: param'direction is invalid.";
		param["callback"](result);
		return;
	}

	var call = cloudICP.util.callStatusMgr.allCalls[param["cid"]];
	var caller = "";
	var callee = "";
	var direction = "";
	Object.keys(cloudICP.util.callStatusMgr.groupCallMgr).forEach(function (key) {
		if (cloudICP.util.callStatusMgr.groupCallMgr[key] == param["cid"]) {
			callee = key;
			caller = cloudICP.userInfo["isdn"];
			direction = cloudICP.util.callStatusMgr.groupCallMgr[key]["direction"]
			return;
		}
	});

	if (call) {
		caller = call.caller;
		callee = call.callee;
		direction = call.direction;
	}

	if (!call && (caller == "" || callee == "" || direction == "")) {
		result["rsp"] = "-4";
		result["desc"] = "setMediaMode: The call cid(" + param["cid"] + ") is not exist.";
		param["callback"](result);
		return;
	}
	
	if (!cloudICP.util.callStatusMgr.checkIsExist(param)) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "setMediaMode :A resource already exists."
		});
		result["desc"] = "A resource already exists.";
		param["callback"](result);
		return;
	}
	
	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		var tempParam = JSON.parse(JSON.stringify(param));
		tempParam.caller = caller;
		tempParam.callee = callee;
		var nopluginParam = {value: tempParam};
		cloudICP.dispatch.noplugin.setMediaMode(nopluginParam);
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "info",
			"logMsg": '[worker_request] setMediaMode funcId:' + FUNCID_ENUM.SETMEDIAMODE
		});
		var value = JSON.parse(JSON.stringify(param));
		value.caller = caller;
		value.callee = callee;
		sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.SETMEDIAMODE, value});
	} else {
		var meidaSDKparam =
			"{\"description\":\"setMediaMode\", \"cmd\": 65561, \"reqId\":\"{0}\", \"param\":{\"cid\":{1}, \"type\":{2}, \"switch\":{3}, \"caller\":{4}, \"callee\":{5}, \"destAudio\":{6}, \"direction\":{7}, \"bitDepth\":{8}}, \"call_direction\":{9} }".format(
				tabPageId, parseInt(param["cid"]), parseInt(param["type"]), parseInt(param["switch"]), Number(caller), Number(callee),
				param["destAudio"] != undefined ? param["destAudio"] : 1, param["direction"] != undefined ? param["direction"] : 0 /* 0: 收  1: 发  2: 收发 */ , 
				param["bitDepth"] != undefined ? param["bitDepth"] : 16, direction == "in" ? 0 : 1, /* 0: 呼入  1: 呼出 */
			);	
		cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	}

	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
 };

 

/**
 * wavTransferPcm() set wav file transform pcm data 
 * @param {Object} param {
 *  "fileDir": ,
 *  "callback": ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.wavTransferPcm = function(param) {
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

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "callback is not a function"
		});
		return;
	}
	var result = {
		"rsp": "-2",
		"desc": ""
	};

	if (!param["fileDir"]) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "wavTransferPcm: param'fileDir is invalid !"
		});
		result["desc"] = "wavTransferPcm: param'fileDir is invalid.";
		param["callback"](result);
		return;
	}

	var meidaSDKparam =
		"{\"description\":\"wav_transfer_pcm\", \"cmd\": 65565, \"param\":{\"fileDir\":\"{0}\", \"Big\":{1}, \"switch\":{2}} }".format(
			param.fileDir, param.Big ? true : false, param.switch == '1' ? true : false);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
 };

/**
 * getAllWindowName() get all visible window name
 * @param {Object} param {
 *      no param needed
 * }
 */
 ICPSDK_Dispatch_Device.prototype.getAllWindowName = function(param) {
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
	var meidaSDKparam =
		"{\"description\":\"get_all_window_name\", \"cmd\": 196619, \"param\":{}, \"reqId\":\"{0}\"}".format(
		    tabPageId
		);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
 };

 /**
 * startWindowShare() will start share the window
 * @param {Object} param {
 *      cid:
 *      windowName:
 * }
 */
  ICPSDK_Dispatch_Device.prototype.startWindowShare = function(param) {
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

	if (!cloudICP.config.systemType.includes("window")) {
		param["callback"]({
			"rsp": "-4",
			"desc": "The system of the current computer does not support this service."
		});
		return;
	}
	var meidaSDKparam =
		"{\"description\":\"start_window_share\", \"cmd\": 65559, \"param\":{\"cid\":{0}, \"windowName\":\"{1}\"}, \"reqId\":\"{2}\"}".format(
		    parseInt(param["cid"]), param["windowName"], tabPageId
		);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
 };

  /**
 * stopWindowShare() will stop share the window
 * @param {Object} param {
 *      cid:
 * }
 */
   ICPSDK_Dispatch_Device.prototype.stopWindowShare = function(param) {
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
	
	if (!cloudICP.config.systemType.includes("window")) {
		param["callback"]({
			"rsp": "-4",
			"desc": "The system of the current computer does not support this service."
		});
		return;
	}
	var meidaSDKparam =
		"{\"description\":\"stop_window_share\", \"cmd\": 65560, \"param\":{\"cid\":{0}}, \"reqId\":\"{1}\"}".format(
		    parseInt(param["cid"]), tabPageId
		);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	param["callback"]({
		"rsp": "0",
		"desc": ""
	});
 };
 
function getDecodeTypeByArch() {
    const ua = navigator.userAgent.toLowerCase();
    const platform = navigator.platform.toLowerCase();
    var iRet = 0;
  
    // 判断是否为 ARM 架构（包含 aarch64/arm64）      
    const isARM =
      ua.includes("aarch64") ||
      ua.includes("arm64") ||
      platform.includes("aarch64") ||
      ua.includes("arm") ||
      platform.includes("arm");

    // 判断是否为 linux X86_64 架构      
    const is_Linux_X86_64 =
      (ua.includes("x86_64") && ua.includes("linux")) ||
      (platform.includes("x86_64") && platform.includes("linux"))

    // 判断是否为 window 系统      
    const is_Win_X86_64 =
      ua.includes("win32") || 
      ua.includes("win64") ||
      platform.includes("win32") || 
      platform.includes("win64")
    
    if (is_Win_X86_64) {
        iRet = 0;
    } else if (isARM) {
        iRet = 1;
    } else if (is_Linux_X86_64) {
        iRet = 2;
    }
  
    return iRet; // 0:window（硬解码）  1:arm（软解码）  2:Linux_X86_64（软解码）     
}

/**
 * checkMSPIsInstall() check msp is install
 * @param {Object} param {
 *  "mdcip": ,
 *  "callback": ,
 * }
 */
 ICPSDK_Dispatch_Device.prototype.checkMSPIsInstall = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param || undefined == param.mdcip || !cloudICP.util.checkIp(param.mdcip)) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"checkMSPIsInstall": "param is invalid"
		});
		return;
	}
	
	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"checkMSPIsInstall": "callback is not a function"
		});
		return;
	}

    // 1:（ARM），0:（x86/x64）
    var iSystemType = getDecodeTypeByArch();
    var strUrl;
    if (iSystemType == 0) { // window
        strUrl = "https://" + cloudICP.config.serverDomain + ":8010/" + cloudICP.config.mspVersion 
        + "/msp_" + cloudICP.config.mspVersion + "_x64.zip";
    } else if (iSystemType == 1) { // linux aarch64
        strUrl = "https://" + cloudICP.config.serverDomain + ":8010/" + cloudICP.config.mspVersion 
        + "/msp_" + cloudICP.config.mspVersion + "_arm64.deb";
    } else if (iSystemType == 2) { // linux x86_64
        strUrl = "https://" + cloudICP.config.serverDomain + ":8010/" + cloudICP.config.mspVersion 
        + "/msp_" + cloudICP.config.mspVersion + "_amd64.deb";
    }

	var strVersion = "MSP_V" + cloudICP.config.mspVersion + ".zip";
	cloudICP.config.hasExeCheckMsp = true;
	cloudICP.config.setMDCIP = param.mdcip;
	try {
		setTimeout(() => {
			openUriWithTimeoutHack(//检测视频插件MSP是否安装、运行
				'myapp://',  //myapp 是已注册的自定义协议
				() => {
					var checkMspBtnObj = document.getElementById("check-msp-btn-msg");
					var messageElement = document.getElementById('open-msp-result-message');
					if (checkMspBtnObj) {
						$("#check-msp-btn-msg").text("MSP插件未安装");
					}
					if (messageElement) {
						messageElement.innerHTML = '<b id="checkmsp-message" style="text-align:left;color:#0000FF;font-size:18px">检测结果：</b>' 
						+ '<b style="text-align:left;font-size:18px"> MSP 插件未安装。请下载、安装MSP插件: </b>' + '<a style="color:red;font-size:16px" href="' 
						+ strUrl + '">' + strVersion + '</a>';
					}
					param.callback({
						"isInstall" : false,
						"downloadUrl" : strUrl
					});
				},
				() => {
					var checkMspBtnObj = document.getElementById("check-msp-btn-msg");
					var messageElement = document.getElementById('open-msp-result-message');
					if (checkMspBtnObj) {
						$("#check-msp-btn-msg").text("MSP插件已安装");
					}
					if (messageElement) {
						messageElement.innerHTML = '<b id="checkmsp-message" style="text-align:left;color:#0000FF;font-size:18px">检测结果：</b>' + '<font>MSP 插件已安装。</font>';
					}
					param.callback({
						"isInstall" : true
					});
				},
				2000
			);
		}, 100);
	} catch(e) {}
};

  /**
 * UpgradeMspVersion will Upgrading the MSP Version
 * @param {Object} param {
 *      downloadUrl:
 * }
 */
ICPSDK_Dispatch_Device.prototype.UpgradeMspVersion = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "UpgradeMspVersion: param is invalid"
		});
		return;
	}

	if (undefined == param["downloadUrl"] || "" == param["downloadUrl"]) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "UpgradeMspVersion: downloadUrl is invalid."
		});
		result["desc"] = "UpgradeMspVersion: downloadUrl is invalid.";
		param["callback"](result);
		return;
	}

	if (undefined == param["downloadDir"] || "" == param["downloadDir"]) {
		param["downloadDir"] = "C:\\\\dc_temp"
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "UpgradeMspVersion: callback is not a function."
		});
		return;
	}
    var meidaSDKparam =
		"{\"description\":\"upgrade_msp_version\", \"cmd\": {0}, \"param\":{\"downloadUrl\":\"{1}\", \"reqId\":\"{2}\", \"downloadDir\":\"{3}\", \"local_ip\":\"{4}\"}}".format(
		    0x2000C, param["downloadUrl"], tabPageId, param["downloadDir"], cloudICP.config["localIP"]
		);
		
	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
    param["callback"]({
		"rsp": "0",
		"desc": ""
	});
 };

  /**
 * name: ChangeLanguage () 
 * function: Changing the language of the voice prompt tone 
 * @param {Object} param {
 *      language: english-
 * }
 */
ICPSDK_Dispatch_Device.prototype.ChangeLanguage = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "ChangeLanguage: param is invalid"
		});
		return;
	}

	if (undefined == param["language"] || ('english' != param["language"].toLowerCase() && 'chinese' != param["language"].toLowerCase())) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "ChangeLanguage: language is invalid."
		});
		if (typeof param["callback"] == "function") {
			var langErrResult = {};
			langErrResult["rsp"] = "1";
			langErrResult["desc"] = "ChangeLanguage: language is invalid.";
			param["callback"](langErrResult);
		}
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "ChangeLanguage: callback is not a function."
		});
		return;
	}

	// 免插件模式：提示音由页面侧播放（stoneList 按 config.language 选目录），直接更新配置即可生效
	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		cloudICP.config["language"] = ('english' == param["language"].toLowerCase()) ? "en" : "cn";
		// 多窗口模式：worker 侧实例与页面侧实例是两个独立对象，需广播通知页面侧同步 config.language
		if ("function" == typeof sendMsg2Page) {
			sendMsg2Page(0, MessageType.WORKER_REQUEST, { 'funcId': FUNCID_ENUM.SETLANGUAGE, 'value': cloudICP.config["language"] });
		}
		var langResult = {};
		langResult["rsp"] = "0";
		langResult["desc"] = "ChangeLanguage success.";
		param["callback"](langResult);
		return;
	}

    var meidaSDKparam =
		"{\"description\":\"change_msp_tone_language\", \"cmd\": {0}, \"param\":{\"language\":\"{1}\", \"reqId\":\"{2}\"}}".format(
		    0x2000E, param["language"], tabPageId
		);
		
	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
	function ChangeLanguageCallbackMsg(data) {
		var backMsg = {};
		backMsg["rsp"] = data["result"];
		backMsg["desc"] = data["desc"];
		param["callback"](backMsg);
	}
	cloudICP.dispatch.webSocket._mediaSdkRspFuncs["131086"] = ChangeLanguageCallbackMsg;
 };



/**
 * callMpvInterface() call mpv interface  
 * @param {Object} param {
 *  "cid": ,
 *  "type": ,
 *  "value": ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.callMpvInterface = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "callMpvInterface: param is invalid"
		});
		return;
	}

	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "callMpvInterface: callback is not a function"
		});
		return;
	}
	var result = {
		"rsp": "-2",
		"desc": ""
	};

	if (undefined == param["type"] || undefined == param["cid"] || undefined == param["input"] ) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "callMpvInterface: param'type or cid or input is invalid !"
		});
		result["desc"] = "callMpvInterface: param'type or cid or input is invalid.";
		param["callback"](result);
		return;
	}
	var call = cloudICP.util.callStatusMgr.allCalls[param["cid"]];
	if (!call) {
		result["rsp"] = "-4";
		result["desc"] = "callMpvInterface: The call cid(" + param["cid"] + ") is not exist.";
		param["callback"](result);
		return;
	}	

	var meidaSDKparam =
		"{\"description\":\"callMpvInterface\", \"cmd\": 65566, \"param\":{\"cid\":{0}, \"type\":{1}, \"value\":\"{2}\", \"reqId\":\"{3}\"}}".format(
		    parseInt(param["cid"]), parseInt(param["type"]), param["input"], tabPageId,
		);

	cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
    param["callback"]({
		"rsp": "0",
		"desc": ""
	});
 };

function createEventSet(EVENT_LIST) {
    var eventSet = new Set();
    
    for (var level1 in EVENT_LIST) {
        if (level1 === "MSPNotify") {
            continue;
        }
        for (var level2 in EVENT_LIST[level1]) {
            eventSet.add(level2);
        }
    }
    
    return eventSet;
}

/**
 * subscribeEvent() subscribe event for window
 * @param {Object} param {
    "tabPageId": "123",
    "eventList":[
        "OnRecvGISNotify",
        "OnRecvGISTrackNotify"
    ],
    "callback": function(data) {console.log(data);}
 */
ICPSDK_Dispatch_Device.prototype.subscribeEvent = function (param) {
    cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (param["value"] != undefined) {
        param = param.value;
    }
    var result = {
        "rsp": "0",
        "desc": "success",
        "failedEventList": []
    };

    if (undefined == param) {
        console.error('subscribeEvent: param is invalid.');
        result["rsp"] = "-2";
        result["desc"] = "subscribeEvent: param is invalid.";
        param["callback"](result);
        return;
    }

    if (undefined == param.dstTabPageId) {
        console.error('subscribeEvent: tabPageId is required.');
        result["rsp"] = "-2";
        result["desc"] = "subscribeEvent: tabPageId is required.";
        param["callback"](result);
        return;
    }
    const dstTabPageId = param.dstTabPageId;

    if (!Array.isArray(param.eventList)) {
        console.error('subscribeEvent: eventList is not array.');
        result["rsp"] = "-2";
        result["desc"] = "subscribeEvent: eventList is not array.";
        param["callback"](result);
        return;
    }

    if (!(portList && portList[dstTabPageId] != undefined)) {
        console.error('subscribeEvent: dstTabPageId is invalid.');
        result["rsp"] = "-2";
        result["desc"] = "subscribeEvent: dstTabPageId is invalid.";
        param["callback"](result);
        return;
    }

    // 支持插件多窗口模式(window/wssflow)与免插件多窗口模式(explore_more)
    if (cloudICP.config["mode"] != "window" && cloudICP.config["mode"] != "wssflow" && cloudICP.config["mode"].indexOf("explore_more") == -1) {
        console.error('subscribeEvent: config.mode is invalid, not window/wssflow/explore_more');
        result["rsp"] = "-2";
        result["desc"] = "subscribeEvent: config.mode is invalid, not window/wssflow/explore_more";
        param["callback"](result);
        return;
    }

    // subscribeEventMap 按照std::map<std::string, std::set<std::string>> 的格式保存

    // 不存在则创建
    if (!cloudICP.subscribeEventMap.has(dstTabPageId)) {
        cloudICP.subscribeEventMap.set(dstTabPageId, new Set());
    }
    const eventSet = cloudICP.subscribeEventMap.get(dstTabPageId);
    let failedEventList = new Set();

	// sdkserver事件列表全集
	var SDK_SERVER_EVENT_FULL_SET = createEventSet(cloudICP.dispatch.event.EVENT_LIST);
    // 处理事件列表
    param.eventList.forEach(event => {
        // 事件有效性校验
        if (typeof event === 'string' && event.trim()) {
            if (SDK_SERVER_EVENT_FULL_SET.has(event)) {
                eventSet.add(event);
            } else {
                failedEventList.add(event);
            }
        }
    });
    cloudICP.subscribeEventMap.set(dstTabPageId, eventSet);

    result["failedEventList"] = Array.from(failedEventList); // 字符串数组

    console.log('subscribeEvent: subscribe success. dstTabPageId=' + dstTabPageId);
    param["callback"](result);
    return ;
};

/**
 * deSubscribeEvent() unsubscribe event for window
 * @param {Object} param {
 *  windowId: ,
 *  eventId: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Device.prototype.deSubscribeEvent = function (param) {
    cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
    if (param["value"] != undefined) {
        param = param.value;
    }
    var result = {
        "rsp": "0",
        "desc": "success",
        "failedEventList": []
    };

    if (undefined == param) {
        console.error('subscribeEvent: param is invalid.');
        result["rsp"] = "-2";
        result["desc"] = "subscribeEvent: param is invalid.";
        param["callback"](result);
        return;
    }

    if (undefined == param.dstTabPageId) {
        console.error('subscribeEvent: tabPageId is required.');
        result["rsp"] = "-2";
        result["desc"] = "subscribeEvent: tabPageId is required.";
        param["callback"](result);
        return;
    }
    const dstTabPageId = param.dstTabPageId;

    if (!Array.isArray(param.eventList)) {
        console.error('subscribeEvent: eventList is not array.');
        result["rsp"] = "-2";
        result["desc"] = "subscribeEvent: eventList is not array.";
        param["callback"](result);
        return;
    }

    if (!(portList && portList[dstTabPageId] != undefined)) {
        console.error('subscribeEvent: tabPageId is invalid.');
        result["rsp"] = "-2";
        result["desc"] = "subscribeEvent: tabPageId is invalid.";
        param["callback"](result);
        return;
    }

    if (!cloudICP.subscribeEventMap.has(dstTabPageId)) {
        console.warn('deSubscribeEvent: subscription not found. windowId=' + dstTabPageId);
        result["rsp"] = "-2";
        result["desc"] = "deSubscribeEvent: subscription not found.";
        param["callback"](result);
        return;
    }

    // 支持插件多窗口模式(window/wssflow)与免插件多窗口模式(explore_more)
    if (cloudICP.config["mode"] != "window" && cloudICP.config["mode"] != "wssflow" && cloudICP.config["mode"].indexOf("explore_more") == -1) {
        console.error('deSubscribeEvent: config.mode is invalid, not window/wssflow/explore_more');
        result["rsp"] = "-2";
        result["desc"] = "deSubscribeEvent: config.mode is invalid, not window/wssflow/explore_more";
        param["callback"](result);
        return;
    }

    // subscribeEventMap 按照std::map<std::string, std::set<std::string>> 的格式保存

    const eventSet = cloudICP.subscribeEventMap.get(dstTabPageId);
    let failedEventList = new Set();

	// sdkserver事件列表全集
	var SDK_SERVER_EVENT_FULL_SET = createEventSet(cloudICP.dispatch.event.EVENT_LIST);
    // 处理事件列表
    param.eventList.forEach(event => {
        // 事件有效性校验
        if (typeof event === 'string' && event.trim()) {
            if (SDK_SERVER_EVENT_FULL_SET.has(event)) {
                eventSet.delete(event);
            } else {
                failedEventList.add(event);
            }
        }
    });
    cloudICP.subscribeEventMap.set(dstTabPageId, eventSet);
    // 如果空了，可选择删掉整个key
    if (eventSet.size === 0) {
        cloudICP.subscribeEventMap.delete(dstTabPageId);
    }
    result["failedEventList"] = Array.from(failedEventList); // 字符串数组

    console.log('subscribeEvent: desubscribe success. dstTabPageId=' + dstTabPageId);
    param["callback"](result);
    return result;
};
