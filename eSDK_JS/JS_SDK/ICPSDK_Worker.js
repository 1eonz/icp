var portList = {};
// var isSupportimportScripts = false;
// if(Window.importScripts){
//   isSupportimportScripts = true;//WorkerGlobalScope.importScripts()
// }

// 将消息广播给每一个页面
broadcast = function(type, jsonMsg) {
	//return;
	Object.keys(portList).forEach(function(key) {
		sendMsg2Page(key, type, jsonMsg);
	});
}
function handleSendVideoInfoResult(recvEDataJsonMsg) {
    const tabPageId = recvEDataJsonMsg.tabPageId;
    const value = recvEDataJsonMsg.value;
    const resultVal = value.resultVal;

    var retEvent;
    if (resultVal && resultVal.videoInfo)  // 修改判断条件
    {
        retEvent = {
            "eventName": "OnQueryVideoInfoResult",
            "rsp": "0",
            "value": {
                "cid": resultVal.cid,
                "bitRate": resultVal.videoInfo.bitrate,
                "lossRate": resultVal.videoInfo.packetLossRate,
                "frameRate": resultVal.videoInfo.framerate,
                "fmt": resultVal.videoInfo.fmt
            }
        }
    }
    else
    {
        retEvent = {
            "eventName": "OnQueryVideoInfoResult",
            "rsp": "-1",
            "value": {  // 保持结构一致
                "cid": resultVal ? resultVal.cid : "",
            }
        }
    }
    cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnQueryVideoInfoResult"].event = retEvent;
    sendEvent2Page(tabPageId, cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnQueryVideoInfoResult"]);
}

function handleGetCloudICP(recvEDataJsonMsg) {
    const tabPageId = recvEDataJsonMsg.tabPageId;
    const value = recvEDataJsonMsg.value;
    const funcId = value.funcId;
 
    let result;
 
    try {
        if (!cloudICP) {
            result = {
                ret: -1,
                msg: "cloudICP is not initialized",
                funcId,
            };
        } else {
            // 支持访问属性或调用方法
            const { path = "", args = [] } = value;
 
            const target = path.split('.').reduce((obj, key) => obj?.[key], cloudICP);
            
            if (typeof target === "function") {
                result = {
                    ret: 0,
                    msg: "success",
                    data: target.apply(null, args),
                    funcId,
                };
            } else {
                result = {
                    ret: 0,
                    msg: "success",
                    data: target,
                    funcId,
                };
            }
        }
    } catch (err) {
        result = {
            ret: -1,
            msg: err.message,
            funcId,
        };
    }
 
    sendMsg2Page(tabPageId, MessageType.RESPONSE, result);
}

function handleSetCloudICP(recvEDataJsonMsg) {
    const tabPageId = recvEDataJsonMsg.tabPageId;
    const value = recvEDataJsonMsg.value;
    const funcId = value.funcId;
 
    let result;
 
    try {
        if (!cloudICP) {
            result = {
                ret: -1,
                msg: "cloudICP is not initialized",
                funcId,
            };
        } else {
            // 获取 path 和新的值
            const { path = "", newValue } = value;
            
            // 通过路径修改目标属性
            const pathArray = path.split('.');
            let target = cloudICP;
            for (let i = 0; i < pathArray.length - 1; i++) {
                target = target?.[pathArray[i]]; // 递归访问嵌套对象
                if (target === undefined) {
                    throw new Error(`Path not found: ${path}`);
                }
            }
            
            const lastKey = pathArray[pathArray.length - 1];
            if (target && lastKey in target) {
                target[lastKey] = newValue; // 修改最后一个属性
                result = {
                    ret: 0,
                    msg: "success",
                    funcId,
                };
            } else {
                throw new Error(`Property ${lastKey} does not exist`);
            }
        }
    } catch (err) {
        result = {
            ret: -1,
            msg: err.message,
            funcId,
        };
    }
 
    sendMsg2Page(tabPageId, MessageType.RESPONSE, result);
}

function sendMsg2Page(tabPageId, type, param) {
	if (tabPageId == 0) {
		broadcast(type, param)
		return false;
	}
	if (typeof param != "string") {
		param = json2String(param);
	}
	var toPageJsonMsg = {
		"type": type, // 消息的类型如：：log:日志、response:接口调用返回、event：异步事件、request:请求、lifecycle:生命周期
		"tabPageId": tabPageId, // 对应页面ID
		"value": param, // 回应的所有消息
	};
	console.log(tabPageId, "sendMsg2Page->", toPageJsonMsg)
	portList[tabPageId].postMessage(json2String(toPageJsonMsg));
	return true;
}

function isConfByCid(cid, bVideo) {
    if (!cid) {
        return false;
    }

    const call = cloudICP.util.callStatusMgr.allCalls[cid];
    if (!call) {
        return false;
    }

    const isVideo = Boolean(bVideo);
    if (isVideo) {
        return (call.callType === cloudICP.util.callStatusMgr.VIDEOCONF);
    } else {
        return (call.callType === cloudICP.util.callStatusMgr.VOICECONF);
    }
}

function setDefaultPageId(eventName, isConfByCid) {
    // 如果有单窗口订阅了事件，对于媒体面通道相关事件，发送消息到订阅窗口
    if (cloudICP.subscribeEventMap.size > 0) {
        let targetEventName = getDispatchEventName(eventName, isConfByCid);

        let singleSubscriber = null;
        let subscriberCount = 0;
        Object.keys(portList).forEach(function(pageId) {
            if (cloudICP.subscribeEventMap.has(pageId) && cloudICP.subscribeEventMap.get(pageId).has(targetEventName)) {
                subscriberCount++;
                singleSubscriber = pageId;
            }
        });

        if (subscriberCount === 1 && singleSubscriber) {
            return singleSubscriber;
        }
    }

    // 如果无窗口订阅关系/多窗口订阅，默认发送消息到主窗口
    return mainPageId;
}

// 获取事件在订阅关系判定时实际使用的事件名（会议呼叫时映射为OnConfXxx事件）
function getDispatchEventName(eventName, isConfByCid) {
    let targetEventName = eventName;
    if (isConfByCid) {
        const eventMapping = {
            'OnCallRelease': 'OnConfRelease',
            'OnDialInRinging': 'OnConfDialInRinging',
            'OnCallConnect': 'OnConfConnect',
            'OnDialOutFailure': 'OnConfFailure'
        };
        if (eventMapping[eventName]) {
            targetEventName = eventMapping[eventName];
        }
    }
    return targetEventName;
}

// 判断同一事件是否被多个窗口(>=2)同时订阅（此时提示音由上层应用自行决定在哪个窗口播放）
// 仅有单个窗口订阅时，SDK 仍自动播放提示音到该订阅窗口；无订阅时播放到主窗口
function isEventMultiSubscribed(eventName, isConfByCid) {
    if (cloudICP.subscribeEventMap.size == 0) {
        return false;
    }
    const targetEventName = getDispatchEventName(eventName, isConfByCid);
    let subscriberCount = 0;
    Object.keys(portList).forEach(function(pageId) {
        if (cloudICP.subscribeEventMap.has(pageId) && cloudICP.subscribeEventMap.get(pageId).has(targetEventName)) {
            subscriberCount++;
        }
    });
    return subscriberCount >= 2;
}

function sendEvent2Page(tabPageId, param) {
	// 如果是没有进行注册的事件则找不到回调函数和event对象，此时调用默认处理函数printEvent
	if (param.event == undefined || param.funcId == undefined) {
		cloudICP.dispatch.event.printEvent(param.event)
		return;
	}

	param["event"]["funcId"] = param.funcId;
	// 默认返回的窗口对象为主窗口
	var recvTabPageId = mainPageId;
    let useDefaultPageId = false;
    let bTabPageIdValid = false;
    if (param.event.extendParam) {
        useDefaultPageId = (param.event.extendParam.useDefaultPageId == true);
        delete param.event.extendParam;
    }

	if (tabPageId != "0" && tabPageId != 0) {
		Object.keys(portList).forEach(function(key) {
			// 如果tabPageId存在于portList中，recvTabPageId改变，结束循环
			if (key == tabPageId) {
				recvTabPageId = tabPageId;
                bTabPageIdValid = true;
			}
		});
	} else {
		recvTabPageId = 0;
	}

	var toPageJsonMsg = {
		"type": MessageType.EVENT, // 消息的类型如：：log:日志、response:接口调用返回、event：异步事件、request:请求、lifecycle:生命周期
		"tabPageId": recvTabPageId, // 对应页面ID
		"value": param.event, // 回应的所有消息
		"time": new Date().valueOf() + "-" + Math.ceil(Math.random() * 1000),
	};

    // 事件的原始目标窗口ID未指定/为0/无效：优先按照自定义订阅关系分发事件
    if (useDefaultPageId || recvTabPageId == 0 || !bTabPageIdValid) {
        let bSubscribeDispatch = false;
        if (cloudICP.subscribeEventMap.size > 0) {
            Object.keys(portList).forEach(function(key) {
                const eventName = param.event.eventName;
                if (cloudICP.subscribeEventMap.has(key) && cloudICP.subscribeEventMap.get(key).has(eventName)) {
                    toPageJsonMsg.dstTabPageId = recvTabPageId;
                    console.log(key, "sendEvent2Page(subscribed)->", toPageJsonMsg);
                    portList[key].postMessage(json2String(toPageJsonMsg));
                    bSubscribeDispatch = true;
                }
            });
        }
        if (bSubscribeDispatch) {
            return;
        }
    }

	console.log(recvTabPageId, "sendEvent2Page->", toPageJsonMsg)
	console.log(json2String(toPageJsonMsg))
	if (recvTabPageId == 0) {
		Object.keys(portList).forEach(function(key) {
			portList[key].postMessage(json2String(toPageJsonMsg));
		});
		return;
	}
	cloudICP.util.sendLogOut({"logLevelNum" : 1, "logMsg" : "ICPSDK event: " + JSON.stringify(toPageJsonMsg)});
	portList[recvTabPageId].postMessage(json2String(toPageJsonMsg));
}

var initFlag = false;
var cloudICPError = {
	"ret": -1,
	"msg": "cloudICP object is null."
};

var paramError = {
	"ret": -2,
	"msg": "not get type parameter."
};

string2Json = function(strJson) {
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
		//alert(e); // error in the above string (in this case, yes)!
		console.log('parse json error: ' + strJson);
		return null;
	}
};

json2String = function(jsonObject) {
	var jsonStrMsg = JSON.stringify(jsonObject, function(key, val) {
		if (typeof val === 'function') {
			return val + '';
		}
		return val;
	});
	return jsonStrMsg;
};

var loginUserId = undefined;
var sdkStatusFuncId = undefined;

onconnect = function(e) {
	var port = e.ports[0];
	var bExist = false;
	// late-joined window: push login context (session/ws/param/isdn) on connect
	if (undefined != cloudICP && true == cloudICP.loginFlag && cloudICP.userInfo) {
		var loginCtxMsg = {
			type: "loginContext",
			value: json2String({
				session: cloudICP.userInfo["session"] || "",
				ws: cloudICP.userInfo["ws"] || "",
				param: cloudICP.userInfo["param"] || "",
				isdn: cloudICP.userInfo["isdn"] || ""
			}),
		}
		port.postMessage(json2String(loginCtxMsg));
	}
	port.onmessage = function(e) {
		var jsonMsg = e.data[0];
		var recvEDataJsonMsg = string2Json(jsonMsg);
		console.log("recvEDataJsonMsg->", recvEDataJsonMsg)
		console.log(recvEDataJsonMsg)

		//过滤无效的请求消息
		if (undefined == recvEDataJsonMsg["type"] || undefined == recvEDataJsonMsg["value"]) {
			var msg = {
				type: MessageType.LIFECYCLE,
				tabPageId: recvEDataJsonMsg.tabPageId,
				value: json2String(paramError),
			}
			port.postMessage(json2String(msg));
			return;
		}

		if (recvEDataJsonMsg.type === "getCloudICP") {
			handleGetCloudICP(recvEDataJsonMsg);
		}

        if (recvEDataJsonMsg.type === "SendVideoInfoResult") {
            handleSendVideoInfoResult(recvEDataJsonMsg);
        }

		if (recvEDataJsonMsg.type === "setCloudICP") {
			handleSetCloudICP(recvEDataJsonMsg);
		}
		
		if (undefined == cloudICP && recvEDataJsonMsg["type"] != MessageType.LIFECYCLE) { 
			// 第一次初始化MSP插件
			var msg = {
				type: 1,
				jsonMsg: json2String(cloudICPError),
			}
			port.postMessage(json2String(msg));
			return;
		}
		var tabPageId = recvEDataJsonMsg.tabPageId;
		var operateId = recvEDataJsonMsg.operateId;		
		var originFuncId = recvEDataJsonMsg.value.funcId; // 把JSSDK传入worker的funcId设置到ajax的回调函数里面返回给JSSDK，JSSDK根据funcId调用对应的缓存函数
		recvEDataJsonMsg.value.callback = function(data) {
			data["funcId"] = originFuncId;
			sendMsg2Page(tabPageId, MessageType.RESPONSE, data);
		}
		if (operateId >= 0 && operateId < 100) {
			lifecycleTreatments(port, jsonMsg);
		} else if (operateId >= 100 && operateId < 200) {
			authenticationTreatments(recvEDataJsonMsg, originFuncId);
		} else if (operateId >= 200 && operateId < 300) {
			voiceTreatments(recvEDataJsonMsg);
		} else if (operateId >= 300 && operateId < 400) {
			videoTreaments(recvEDataJsonMsg);
		} else if (operateId >= 400 && operateId < 500) {
			groupTreatments(recvEDataJsonMsg);
		} else if (operateId >= 500 && operateId < 600) {
			confTreatments(recvEDataJsonMsg);
		} else if (operateId >= 600 && operateId < 700) {
			smsTreatments(recvEDataJsonMsg);
		} else if (operateId >= 700 && operateId < 800) {
			gisTreaments(recvEDataJsonMsg);
		} else if (operateId >= 800 && operateId < 900) {
			queryTreatments(recvEDataJsonMsg);
		} else if (operateId >= 900 && operateId < 1000) {
			deviceTreatments(recvEDataJsonMsg);
		} else if (operateId >= 1000 && operateId < 1100) {
			eventRegisterTreatments(recvEDataJsonMsg);
		} else if (operateId >= 1100 && operateId < 1200) {
			ModifyMdcIpTreatments(recvEDataJsonMsg);
		} else if (operateId >= 1200 && operateId < 1300) {
			UtilTreatments(recvEDataJsonMsg);
		} else if (operateId >= 1300 && operateId < 1400) {
			AiTreatments(recvEDataJsonMsg);
		}
	}
}


// 生命周期处理
function lifecycleTreatments(port, jsonMsg) {
	var recvEDataJsonMsg = string2Json(jsonMsg);
	var operateId = recvEDataJsonMsg.operateId;
	var tabPageId = recvEDataJsonMsg.tabPageId;
	if (!(operateId >= 0 && operateId < 100)) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	console.log("shareWork recv msg2:" + recvEDataJsonMsg);
	var bExist = false;
	switch (operateId) {
		case 1: // page第一次握手，分配tabPageId
		{
			var msg = {
				type: MessageType.LIFECYCLE,
				tabPageId: new Date().valueOf() + "-" + Math.ceil(Math.random() * 1000),
			}
			port.postMessage(json2String(msg));
		}
		break;
	case 2: // page第二次握手，检测连接是否存在，不存在则将连接放入列表
	{
		var recvEDataJsonMsgValue = recvEDataJsonMsg.value;
		// 若列表里面没有这个连接则将其放入列表，否则直接返回
		Object.keys(portList).forEach(function(key) {
			if (portList[key] === port) {
				bExist = true;
				return;
			}
		});
		if (false == bExist) {
			if (Object.keys(portList).length == 0) {
				mainPageId = recvEDataJsonMsg.tabPageId;
			}
			portList[recvEDataJsonMsg.tabPageId] = port; // 将连接放入列表
		}
		// 根据cloudICP是否存在来判断是否已经初始化MSP，如果已经初始化MSP就设置status为1并返回；
		// JSSDK根据status是否为1来决定是否注册事件；0：注册事件；1：JSSDK自行加载事件的funcId
		if (undefined != cloudICP) {
			recvEDataJsonMsgValue['status'] = "1";
		}
		if (undefined != cloudICP && true == cloudICP.loginFlag) {
			//sendMsg2Page(port, 1, "{\"msg\":\"cloudICP is Init, user is login!\"}");
			jsonMsg.msg = "cloudICP is Init, user is login!";
			recvEDataJsonMsgValue['rsp'] = "0";
			let msg = {
				isdn: loginUserId,
				type: MessageType.LIFECYCLE,
				tabPageId: recvEDataJsonMsg.tabPageId,
				value: recvEDataJsonMsgValue,
			}
			port.postMessage(json2String(msg));
			break;
		} else if (undefined != cloudICP) {
			//sendMsg2Page(port, 1, "{\"msg\":\"cloudICP is Init, user is logout!\"}");
			jsonMsg.msg = "cloudICP is Init, user is logout!";
			let msg = {
				type: MessageType.LIFECYCLE,
				tabPageId: recvEDataJsonMsg.tabPageId,
				value: recvEDataJsonMsgValue,
			}
			port.postMessage(json2String(msg));
			break;
		}
		console.log("start init icpsdk")
		cloudICP = new ICPSDK(recvEDataJsonMsgValue);
		// 第一次初始化时,记录下sdkStatusNotify的funcId,后续其他页面初始化时在reportDispatchSdkStatus()需要用到
		sdkStatusFuncId = recvEDataJsonMsgValue.funcId;
		console.log("end init icpsdk")
		//sendMsg2Page(port, 1, jsonMsg);
		let msg = {
			type: MessageType.LIFECYCLE,
			tabPageId: recvEDataJsonMsg.tabPageId,
			value: recvEDataJsonMsgValue,
		}
		port.postMessage(json2String(msg));
		if ( -1 !== cloudICP.config["mode"].indexOf("explore_more")) {		
			setTimeout(() => {
				cloudICP.reportDispatchSdkStatus({ "status": "0", "desc": "" });
			}, 100)
		} else if (false == initFlag) {	
			cloudICP.dispatch.webSocket.connectToLocalDeamon();
			initFlag = true;
		}
	}
	break;
	case 3: // page销毁自身请求
	{
		if (portList[recvEDataJsonMsg.tabPageId] != undefined) {
			// Terminates the worker.
			portList[recvEDataJsonMsg.tabPageId].close(); 
			delete portList[recvEDataJsonMsg.tabPageId];
			// Update mainPageId
			if (mainPageId == recvEDataJsonMsg.tabPageId) {
				mainPageId = Object.keys(portList)[0];			
				var param = "{\"description\":\"end_this_link_MSP_D\", \"cmd\": 196613}";
				this._localDeamonWs.send(param);
			}
			Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function(key) {
				if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["tabPageId"] && recvEDataJsonMsg.tabPageId ==
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["tabPageId"]) {
					// 结束该路会话
					var videoCid = cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["cid"];
					console.log("video media info buf cid: " + videoCid + " tabPageId: " + recvEDataJsonMsg.tabPageId);
					
					var requestParam = {
						"cid": String(videoCid),
						"tabPageId": recvEDataJsonMsg.tabPageId,
						"callback": function(data) {console.log(data);}
					};
					cloudICP.dispatch.video.release(requestParam);
				}
			});
            //结束音频
            var cid = cloudICP.util.callStatusMgr.connectingCallMgr[cloudICP.util.callStatusMgr.VOICE][0];
            var call = cloudICP.util.callStatusMgr.allCalls[cid];
            if (call && call["tabPageId"] == recvEDataJsonMsg.tabPageId){
                var requestParam = {
                    "cid": String(cid),
                    "tabPageId": recvEDataJsonMsg.tabPageId,
                    "callback": function(data) {console.log(data);}
                };
                cloudICP.dispatch.voice.release(requestParam);
            }

            // 删除自定义订阅事件列表
            cloudICP.subscribeEventMap.delete(recvEDataJsonMsg.tabPageId);
		}
	}
	break;
	default:
		break;
	}
	console.log("out portList:"+JSON.stringify(portList));
}


// // 100 鉴权处理
// function authenticationTreatments(recvEDataJsonMsg) {
// 	var operateId = recvEDataJsonMsg.operateId;
// 	var tabPageId = recvEDataJsonMsg.tabPageId;
// 	if (!(operateId >= 100 && operateId < 200) || operateId == undefined) {
// 		console.error("the operateId:", operateId, " is not query operate!")
// 		return;
// 	}
// 	recvEDataJsonMsg.value.callback = function(data) {
// 		//port.postMessage(json2String(data));
// 		sendMsg2Page(tabPageId, 1, json2String(data));
// 	}
// 	treatmentList.auth[operateId].action(recvEDataJsonMsg);
// }

// 100 鉴权处理
function authenticationTreatments(recvEDataJsonMsg, originFuncId) {
	var operateId = recvEDataJsonMsg.operateId;
	var tabPageId = recvEDataJsonMsg.tabPageId;
	
	if (mainPageId != tabPageId) {
		if (101 == operateId) {
			console.error("the unifiedlogin operate is not allowed, because the page is not main page!");
			return;
		} else if (102 == operateId) {
			console.error("the unifiedlogout operate is not allowed, because the page is not main page!");
			return;
		}
	}
	if (!(operateId >= 100 && operateId < 200) || operateId == undefined) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}	
	treatmentList.auth[operateId].action(recvEDataJsonMsg, originFuncId);
}

// 200语音的所有处理
function voiceTreatments(recvEDataJsonMsg) {
	var operateId = recvEDataJsonMsg.operateId;
	if (!(operateId >= 200 && operateId < 300) || operateId == undefined) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	treatmentList.voice[operateId].action(recvEDataJsonMsg);
}

// 300视频的所有处理
function videoTreaments(recvEDataJsonMsg) {
	var operateId = recvEDataJsonMsg.operateId;
	if (!(operateId >= 300 && operateId < 400) || operateId == undefined) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	treatmentList.video[operateId].action(recvEDataJsonMsg);
}

// 400群组的所有处理
function groupTreatments(recvEDataJsonMsg) {
	var operateId = recvEDataJsonMsg.operateId;
	if (!(operateId >= 400 && operateId < 500) || operateId == undefined) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	treatmentList.group[operateId].action(recvEDataJsonMsg);
}

// 500会议的所有处理
function confTreatments(recvEDataJsonMsg) {
	var operateId = recvEDataJsonMsg.operateId;
	if (!(operateId >= 500 && operateId < 600) || operateId == undefined) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	treatmentList.conf[operateId].action(recvEDataJsonMsg);
}

// 600 短彩信业务
function smsTreatments(recvEDataJsonMsg) {
	var operateId = recvEDataJsonMsg.operateId;
	if (!(operateId >= 600 && operateId < 700) || operateId == undefined) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	treatmentList.sms[operateId].action(recvEDataJsonMsg);
}

// 700 GIS业务
function gisTreaments(recvEDataJsonMsg) {
	var operateId = recvEDataJsonMsg.operateId;
	if (!(operateId >= 700 && operateId < 800) || operateId == undefined) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	treatmentList.gis[operateId].action(recvEDataJsonMsg);
}


// 800查询的所有处理
function queryTreatments(recvEDataJsonMsg) {
	var operateId = recvEDataJsonMsg.operateId;
	if (!(operateId >= 800 && operateId < 900) || operateId == undefined) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	treatmentList.query[operateId].action(recvEDataJsonMsg);
}

// 900媒体的所有处理
function deviceTreatments(recvEDataJsonMsg) {
	var operateId = recvEDataJsonMsg.operateId;
	if (!(operateId >= 900 && operateId < 1000) || operateId == undefined) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	treatmentList.device[operateId].action(recvEDataJsonMsg);
}

// 1001 事件注册
function eventRegisterTreatments(recvEDataJsonMsg) {
	var operateId = recvEDataJsonMsg.operateId;
	if (operateId != 1001) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	treatmentList.event[operateId].action(recvEDataJsonMsg);
}

// 1101 修改或设置mdcip
function ModifyMdcIpTreatments(recvEDataJsonMsg) {
	var operateId = recvEDataJsonMsg.operateId;
	if (!(operateId >= 1100 && operateId < 1200) || operateId == undefined) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	treatmentList.websocket[operateId].action(recvEDataJsonMsg);
}

// 1201 内置接口调用
function UtilTreatments(recvEDataJsonMsg) {
	var operateId = recvEDataJsonMsg.operateId;
	if (operateId < 1201) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	treatmentList.util[operateId].action(recvEDataJsonMsg);
}

// 1201 AI接口调用
function AiTreatments(recvEDataJsonMsg) {
	var operateId = recvEDataJsonMsg.operateId;
	if (operateId < 1301) {
		console.error("the operateId:", operateId, " is not query operate!")
		return;
	}
	treatmentList.ai[operateId].action(recvEDataJsonMsg);
}

var treatmentList = {
	auth: {
		"101": {
			interfaces: "unifiedLogin",
			comment: "统一登录",
			action: function(recvEDataJsonMsg, originFuncId) {
				// 【新增】加密能力注册结果补发：复用登录 funcId，不新增事件/接口
				recvEDataJsonMsg.value.encryptResultCallback = function(encryptInfo) {
					var extra = {
						"funcId": originFuncId,
						"rsp": "0",
						"encryptType": encryptInfo["encryptType"],
						"encryptRegisterResult": encryptInfo["encryptRegisterResult"]
					};
					var extraMsg = {
						type: MessageType.LIFECYCLE,
						tabPageId: recvEDataJsonMsg.tabPageId,
						value: extra,
						msg: "encrypt capability register result"
					};
					Object.keys(portList).forEach(function(key) {
						portList[key].postMessage(json2String(extraMsg));
					});
				};
				recvEDataJsonMsg.value.callback = function(data) {
					var tabPageId = recvEDataJsonMsg.tabPageId;
					if (data['rsp'] == 0) {
						loginUserId = recvEDataJsonMsg['value']['user']
					}
					var msg = {};
					data["funcId"] = originFuncId;
					if (undefined != cloudICP && true == cloudICP.loginFlag) {
						msg = {
							isdn: loginUserId,
							type: MessageType.LIFECYCLE,
							tabPageId: tabPageId,
							value: data,
							msg : "cloudICP is Init, user is login!"
						}
					} else if (undefined != cloudICP) {
						msg = {
							type: MessageType.LIFECYCLE,
							tabPageId: tabPageId,
							value: data,
							msg : "cloudICP is Init, user is logout!"
						}
					}
					Object.keys(portList).forEach(function(key) {
						portList[key].postMessage(json2String((msg)));
					});
					// sendMsg2Page(0, MessageType.RESPONSE, data);
				}
				cloudICP.dispatch.auth.unifiedLogin(recvEDataJsonMsg);
			}
		},
		"102": {
			interfaces: "unifiedLogout",
			comment: "统一登出",
			action: function(recvEDataJsonMsg, originFuncId) {
				recvEDataJsonMsg.value.callback = function(data) {
					var tabPageId = recvEDataJsonMsg.tabPageId;
					var msg = {};
					data["funcId"] = originFuncId;
					msg = {
						isdn: "",
						type: MessageType.LIFECYCLE,
						tabPageId: tabPageId,
						value: data,
						msg : "user is logout!"
					}
					Object.keys(portList).forEach(function(key) {
						portList[key].postMessage(json2String((msg)));
					});
				}
				cloudICP.dispatch.auth.unifiedLogout(recvEDataJsonMsg);
			}
		},
		"103": {
			interfaces: "unifiPasswordChange",
			comment: "统一修改密码",
			action: function(recvEDataJsonMsg, originFuncId) {
				recvEDataJsonMsg.value.callback = function(data) {
					var tabPageId = recvEDataJsonMsg.tabPageId;
					var msg = {};
					data["funcId"] = originFuncId;
					msg = {
						isdn: "",
						type: MessageType.LIFECYCLE,
						tabPageId: tabPageId,
						value: data,
						msg : "mod password success!"
					}
					Object.keys(portList).forEach(function(key) {
						portList[key].postMessage(json2String((msg)));
					});
				}
				cloudICP.dispatch.auth.unifiPasswordChange(recvEDataJsonMsg);
			}
		},
		"104": {
			interfaces: "GetLoginStatus",
			comment: "获取用户登录状态",
			action: function(recvEDataJsonMsg, originFuncId) {
				recvEDataJsonMsg.value.callback = function(data) {
					var tabPageId = recvEDataJsonMsg.tabPageId;
					var msg = {};
					data["funcId"] = originFuncId;
					msg = {
						isdn: "",
						type: MessageType.LIFECYCLE,
						tabPageId: tabPageId,
						value: data,
						msg : "GetLoginStatus success!"
					}
					portList[tabPageId].postMessage(json2String((msg)));
				}
				cloudICP.dispatch.auth.GetLoginStatus(recvEDataJsonMsg);
			}
		},
		"105": {
			interfaces: "configSdkserverDNS",
			comment: "配置sdkserver本地的域名服务器",
			action: function(recvEDataJsonMsg, originFuncId) {
				recvEDataJsonMsg.value.callback = function(data) {
					var tabPageId = recvEDataJsonMsg.tabPageId;
					var msg = {};
					data["funcId"] = originFuncId;
					msg = {
						isdn: "",
						type: MessageType.LIFECYCLE,
						tabPageId: tabPageId,
						value: data,
						msg : "configSdkserverDNS success!"
					}
					portList[tabPageId].postMessage(json2String((msg)));
				}
				cloudICP.dispatch.auth.configSdkserverDNS(recvEDataJsonMsg);
			}
		},
	},
	voice: {
		"201": {
			interfaces: "dial",
			comment: "语音点呼",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.dial(recvEDataJsonMsg);
			}
		},
		"202": {
			interfaces: "answer",
			comment: "语音接听",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.answer(recvEDataJsonMsg);
			}
		},
		"203": {
			interfaces: "reject",
			comment: "语音拒接",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.reject(recvEDataJsonMsg);
			}
		},
		"204": {
			interfaces: "release",
			comment: "语音挂断",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.release(recvEDataJsonMsg);
			}
		},
		"205": {
			interfaces: "intercept",
			comment: "语音抢话",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.intercept(recvEDataJsonMsg);
			}
		},
		"206": {
			interfaces: "hold",
			comment: "保持",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.hold(recvEDataJsonMsg);
			}
		},
		"207": {
			interfaces: "unhold",
			comment: "取保持",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.unhold(recvEDataJsonMsg);
			}
		},
		"208": {
			interfaces: "transfer",
			comment: "点呼人工转接",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.transfer(recvEDataJsonMsg);
			}
		},
		"209": {
			interfaces: "cancelTransfer",
			comment: "点呼人工转接取消",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.cancelTransfer(recvEDataJsonMsg);
			}
		},
		"210": {
			interfaces: "breakOff",
			comment: "点呼强拆",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.breakOff(recvEDataJsonMsg);
			}
		},
		"211": {
			interfaces: "halfDial",
			comment: "半双工点呼发起/抢话",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.halfDial(recvEDataJsonMsg);
			}
		},
		"212": {
			interfaces: "releaseHalfDial",
			comment: "半双工点呼释放",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.releaseHalfDial(recvEDataJsonMsg);
			}
		},
		"213": {
			interfaces: "closeHalfDial",
			comment: "半双工点呼挂断",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.closeHalfDial(recvEDataJsonMsg);
			}
		},
		"214": {
			interfaces: "discreetListen",
			comment: "开启/关闭缜密侦听",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.discreetListen(recvEDataJsonMsg);
			}
		},
		"215": {
			interfaces: "ambienceListen",
			comment: "开启环境侦听",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.ambienceListen(recvEDataJsonMsg);
			}
		},
		"216": {
			interfaces: "subscribeUserStatus",
			comment: "订阅用户",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.subscribeUserStatus(recvEDataJsonMsg);
			}
		},
		"217": {
			interfaces: "unsubscribeUserStatus",
			comment: "取消用户订阅",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.unsubscribeUserStatus(recvEDataJsonMsg);
			}
		},
		"218": {
			interfaces: "dialout",
			comment: "发起PSTN/PLMN 电话呼叫",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.dialout(recvEDataJsonMsg);
			}
		},
		"219": {
			interfaces: "releaseDialout",
			comment: "挂断PSTN/PLMN 电话呼叫",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.releaseDialout(recvEDataJsonMsg);
			}
		},
		"220": {
			interfaces: "voiceBroadcast",
			comment: "发起PSTN/PLMN电话呼叫广播",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.voice.voiceBroadcast(recvEDataJsonMsg);
			}
		},
		"221": {
			interfaces: "startBroadCast",
			comment: "发起广播命令",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.broadcastinfo.startBroadCast(recvEDataJsonMsg);
			}
		},
		"222": {
			interfaces: "stopBroadCast",
			comment: "停止广播命令",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.broadcastinfo.stopBroadCast(recvEDataJsonMsg);
			}
		},
		"223": {
			interfaces: "getBroadCastList",
			comment: "查询三方广播信息",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.broadcastinfo.getBroadCastList(recvEDataJsonMsg);
			}
		},
		"224": {
			interfaces: "speech2Text",
			comment: "语音识别",
			action: function (recvEDataJsonMsg) {
				cloudICP.dispatch.voice.speech2Text(recvEDataJsonMsg);
			}
		},
	},
	video: {
		"301": {
			interfaces: "monitorVideo",
			comment: "视频监控",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.monitorVideo(recvEDataJsonMsg);
			}
		},
		"302":{
			interfaces: "dialVideo",
			comment: "视频点呼",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.dialVideo(recvEDataJsonMsg);
			}
		},
		"303":{
			interfaces: "answerVideo",
			comment: "视频接听",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.answer(recvEDataJsonMsg);
			}
		},
		"304":{
			interfaces: "rejectVideo",
			comment: "视频拒接",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.reject(recvEDataJsonMsg);
			}
		},
		"305":{
			interfaces: "releaseVideo",
			comment: "视频挂断",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.release(recvEDataJsonMsg);
			}
		},
		"306":{
			interfaces: "dispatchVideo",
			comment: "视频分发",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.dispatchVideo(recvEDataJsonMsg);
			}
		},
		"307":{
			interfaces: "cancelVideoDispatch",
			comment: "视频分发取消",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.cancelVideoDispatch(recvEDataJsonMsg);
			}
		},
		"308":{
			interfaces: "startVideoUploadWall",
			comment: "视频上墙",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.startVideoUploadWall(recvEDataJsonMsg);
			}
		},
		"309":{
			interfaces: "stopVideoUploadWall",
			comment: "视频下墙",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.stopVideoUploadWall(recvEDataJsonMsg);
			}
		},
		"310":{
			interfaces: "ptzctrlCamera",
			comment: "PTZ操作",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.ptzctrlCamera(recvEDataJsonMsg);
			}
		},
		"311":{
			interfaces: "setWssflowWinFmttype",
			comment: "改变分辨率",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.setWssflowWinFmttype(recvEDataJsonMsg);
			}
		},
		"312":{
			interfaces: "rotate",
			comment: "画面旋转",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.rotate(recvEDataJsonMsg);
			}
		},
        "313":{
			interfaces: "queryVideoInfo",
			comment: "查询视频信息",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.queryVideoInfo(recvEDataJsonMsg);
			}
		},
		"314":{
			interfaces: "setVideoWindowMode",
			comment: "设置画面比例",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.setVideoWindowMode(recvEDataJsonMsg);
			}
		},
		"315":{
			interfaces: "switchWindow",
			comment: "视频窗口交换",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.video.switchWindow(recvEDataJsonMsg);
			}
		},
	},
	group: {
		"401": {
			interfaces: "addDynamicGroup",
			comment: "动态群组创建",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.addDynamicGroup(recvEDataJsonMsg);
			}
		},
		"402": {
			interfaces: "deleteDynamicGroup",
			comment: "动态群组删除",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.deleteDynamicGroup(recvEDataJsonMsg);
			}
		},
		"403": {
			interfaces: "modifyDynamicGroup",
			comment: "动态群组修改",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.modifyDynamicGroup(recvEDataJsonMsg);
			}
		},
		"404": {
			interfaces: "queryDynamicGroup",
			comment: "查询动态组（移动到了查询分组）",
			action: function(recvEDataJsonMsg) {
				sendMsg2Page(recvEDataJsonMsg.tabPageId, "log", "当前事件未定义")
				// cloudICP.dispatch.query.queryDynamicGroup(recvEDataJsonMsg);
			}
		},
		"405": {
			interfaces: "addPatchGroup",
			comment: "派接组创建",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.addPatchGroup(recvEDataJsonMsg);
			}
		},
		"406": {
			interfaces: "deletePatchGroup",
			comment: "派接组删除",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.deletePatchGroup(recvEDataJsonMsg);
			}
		},
		"407": {
			interfaces: "addPatchGroupMember",
			comment: "添加派接组成员",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.addPatchGroupMember(recvEDataJsonMsg);
			}
		},
		"408": {
			interfaces: "deletePatchGroupMember",
			comment: "删除派接组成员",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.deletePatchGroupMember(recvEDataJsonMsg);
			}
		},
		"409": {
			interfaces: "queryPatchGroup",
			comment: "查询派接组（移动到了查询分组）",
			action: function(recvEDataJsonMsg) {
				sendMsg2Page(recvEDataJsonMsg.tabPageId, "log", "当前事件未定义")
				// cloudICP.dispatch.query.queryPatchGroup(recvEDataJsonMsg);
			}
		},
		"410": {
			interfaces: "queryPatchGroupMembers",
			comment: "查询派接组成员（移动到了查询分组）",
			action: function(recvEDataJsonMsg) {
				sendMsg2Page(recvEDataJsonMsg.tabPageId, "log", "当前事件未定义")
				// cloudICP.dispatch.query.queryPatchGroupMembers(recvEDataJsonMsg);
			}
		},
		"411": {
			interfaces: "subscribeTalkingGroup",
			comment: "订阅群组",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.subscribeTalkingGroup(recvEDataJsonMsg);
			}
		},
		"412": {
			interfaces: "unsubscribeTalkingGroup",
			comment: "去订阅群组",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.unsubscribeTalkingGroup(recvEDataJsonMsg);
			}
		},
		"413": {
			interfaces: "joinTalkingGroup",
			comment: "加入组呼",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.joinTalkingGroup(recvEDataJsonMsg);
			}
		},
		"414": {
			interfaces: "subjoinTalkingGroup",
			comment: "订阅并自动加入组呼",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.subjoinTalkingGroup(recvEDataJsonMsg);
			}
		},
		"415": {
			interfaces: "pttTalkingGroup",
			comment: "组呼发起或抢权",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.pttTalkingGroup(recvEDataJsonMsg);
			}
		},
		"416": {
			interfaces: "pttreleaseTalkingGroup",
			comment: "组呼放权",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.pttreleaseTalkingGroup(recvEDataJsonMsg);
			}
		},
		"417": {
			interfaces: "leaveTalkingGroup",
			comment: "退出组呼",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.leaveTalkingGroup(recvEDataJsonMsg);
			}
		},
		"418": {
			interfaces: "pttTalkingGroupEmergencyCall",
			comment: "紧急组呼",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.pttTalkingGroupEmergencyCall(recvEDataJsonMsg);
			}
		},
		"419": {
			interfaces: "breakoffTalkingGroup",
			comment: "组呼强拆",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.breakoffTalkingGroup(recvEDataJsonMsg);
			}
		},
		"420": {
			interfaces: "addTalkingGroupTempUser",
			comment: "组呼添加临时用户",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.addTalkingGroupTempUser(recvEDataJsonMsg);
			}
		},
		"421": {
			interfaces: "breakinTalkingGroup",
			comment: "组呼强插",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.breakinTalkingGroup(recvEDataJsonMsg);
			}
		},
		"422": {
			interfaces: "getPDTGroupInfo",
			comment: "查询PDT用户当前组",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.getPDTGroupInfo(recvEDataJsonMsg);
			}
		},
		"423": {
			interfaces: "setListenGroup",
			comment: "设置监听组",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.group.setListenGroup(recvEDataJsonMsg);
			}
		},
	},
	conf: {
		"501": {
			interfaces: "createConf",
			comment: "创建音视频会议",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.createConf(recvEDataJsonMsg);
			}
		},
		"502": {
			interfaces: "joinConf",
			comment: "主动加入音视频会议",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.joinConf(recvEDataJsonMsg);
			}
		},
		"503": {
			interfaces: "acceptAudioConf",
			comment: "音频被动入会",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.acceptAudioConf(recvEDataJsonMsg);
			}
		},
		"504": {
			interfaces: "acceptVideoConf",
			comment: "视频被动入会",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.acceptVideoConf(recvEDataJsonMsg);
			}
		},
		"505": {
			interfaces: "rejectAudioConf",
			comment: "音频拒接入会",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.rejectAudioConf(recvEDataJsonMsg);
			}
		},
		"506": {
			interfaces: "rejectVideoConf",
			comment: "视频拒接入会",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.rejectVideoConf(recvEDataJsonMsg);
			}
		},
		"507": {
			interfaces: "exitAudioConf",
			comment: "离开音频会议",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.exitAudioConf(recvEDataJsonMsg);
			}
		},
		"508": {
			interfaces: "exitVideoConf",
			comment: "离开视频会议",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.exitVideoConf(recvEDataJsonMsg);
			}
		},
		"509": {
			interfaces: "addConfMembers",
			comment: "增加与会成员",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.addConfMembers(recvEDataJsonMsg);
			}
		},
		"510": {
			interfaces: "hangupConfMember",
			comment: "挂断成员",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.hangupConfMember(recvEDataJsonMsg);
			}
		},
		"511": {
			interfaces: "callConfMember",
			comment: "重呼成员",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.callConfMember(recvEDataJsonMsg);
			}
		},
		"512": {
			interfaces: "endConf",
			comment: "结束会议",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.endConf(recvEDataJsonMsg);
			}
		},
		"513": {
			interfaces: "muteConfMember",
			comment: "静音会议成员",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.muteConfMember(recvEDataJsonMsg);
			}
		},
		"514": {
			interfaces: "muteConf",
			comment: "静音会议",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.muteConf(recvEDataJsonMsg);
			}
		},
		"515": {
			interfaces: "holdConf",
			comment: "保持会议",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.holdConf(recvEDataJsonMsg);
			}
		},
		"516": {
			interfaces: "unholdConf",
			comment: "取消保持会议",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.unholdConf(recvEDataJsonMsg);
			}
		},
		"517": {
			interfaces: "watchConfMember",
			comment: "选看与会者",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.watchConfMember(recvEDataJsonMsg);
			}
		},
		"518": {
			interfaces: "watchMixPicture",
			comment: "选看多画面",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.watchMixPicture(recvEDataJsonMsg);
			}
		},
		"519": {
			interfaces: "broadcastConfMember",
			comment: "广播与会者",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.broadcastConfMember(recvEDataJsonMsg);
			}
		},
		"520": {
			interfaces: "broadcastMixPicture",
			comment: "广播多画面",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.broadcastMixPicture(recvEDataJsonMsg);
			}
		},
		"521": {
			interfaces: "cancelBroadcastConfMember",
			comment: "取消广播与会者",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.cancelBroadcastConfMember(recvEDataJsonMsg);
			}
		},
		"522": {
			interfaces: "cancelBroadcastMixPicture",
			comment: "取消广播多画面",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.cancelBroadcastMixPicture(recvEDataJsonMsg);
			}
		},
		"523": {
			interfaces: "startConfUploadWall",
			comment: "开始会议上墙",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.startConfUploadWall(recvEDataJsonMsg);
			}
		},
		"524": {
			interfaces: "stopConfUploadWall",
			comment: "停止会议上墙",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.stopConfUploadWall(recvEDataJsonMsg);
			}
		},
		"525": {
			interfaces: "queryConfListByAttendee",
			comment: "查看调度员所在的会议信息",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryConfListByAttendee(recvEDataJsonMsg);
			}
		},
		"526": {
			interfaces: "queryRecordURLByConfID",
			comment: "会议录制信息查询",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryRecordURLByConfID(recvEDataJsonMsg);
			}
		},
		"527": {
			interfaces: "queryVWallDisplayMatrixInfo",
			comment: "查询大屏上墙显示模式",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryVWallDisplayMatrixInfo(recvEDataJsonMsg);
			}
		},
		"528": {
			interfaces: "queryConfWallInfo",
			comment: "查询大屏上墙图层",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryConfWallInfo(recvEDataJsonMsg);
			}
		},
		"529": {
			interfaces: "setChairmanName",
			comment: "设置主席名字",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.setChairmanName(recvEDataJsonMsg);
			}
		},
		"530": {
			interfaces: "setSpokenMember",
			comment: "指定发言方",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.setSpokenMember(recvEDataJsonMsg);
			}
		},
		"531": {
			interfaces: "delConfMember",
			comment: "删除成员",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.delConfMember(recvEDataJsonMsg);
			}
		},
		"532": {
			interfaces: "proxyFloorGroup",
			comment: "群组用户话权代理",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.proxyFloorGroup(recvEDataJsonMsg);
			}
		},
		"533": {
			interfaces: "proxyFloorGateway",
			comment: "网关用户话权代理",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.proxyFloorGateway(recvEDataJsonMsg);
			}
		},
		"534": {
			interfaces: "queryContinuousPresenceInfo",
			comment: "查询多画面信息",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryContinuousPresenceInfo(recvEDataJsonMsg);
			}
		},
		"535": {
			interfaces: "acceptApplyFloor",
			comment: "接受举手申请",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.acceptApplyFloor(recvEDataJsonMsg);
			}
		},
		"536": {
			interfaces: "rejectApplyFloor",
			comment: "拒绝举手申请",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.rejectApplyFloor(recvEDataJsonMsg);
			}
		},
		"537": {
			interfaces: "applyFloor",
			comment: "举手申请",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.applyFloor(recvEDataJsonMsg);
			}
		},
		"538": {
			interfaces: "setChairman",
			comment: "切换会议主席",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.setChairman(recvEDataJsonMsg);
			}
		},
		"539": {
			interfaces: "prolongConfTime",
			comment: "延长会议时间",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.prolongConfTime(recvEDataJsonMsg);
			}
		},
		"540": {
			interfaces: "queryVDCAddressBook",
			comment: "查询VDC通讯录",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryVDCAddressBook(recvEDataJsonMsg);
			}
		},
		"541": {
			interfaces: "queryConferenceList",
			comment: "查询会议列表",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryConferenceList(recvEDataJsonMsg);
			}
		},
		"542": {
			interfaces: "queryConferenceInfo",
			comment: "查询指定会议ID信息",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryConferenceInfo(recvEDataJsonMsg);
			}
		},
		"543": {
			interfaces: "queryConfereeAddressBook",
			comment: "查询与会人通讯录",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryConfereeAddressBook(recvEDataJsonMsg);
			}
		},
		"544": {
			interfaces: "lockVideoSource",
			comment: "锁定视频源",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.lockVideoSource(recvEDataJsonMsg);
			}
		},
		"545": {
			interfaces: "lockConf",
			comment: "锁定会议",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.lockConf(recvEDataJsonMsg);
			}
		},
		"546": {
			interfaces: "queryConferenceById",
			comment: "根据外部会议ID查询内部会议ID",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryConferenceById(recvEDataJsonMsg);
			}
		},
		"547": {
			interfaces: "modConf",
			comment: "修改会议",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.modConf(recvEDataJsonMsg);
			}
		},
		"548": {
			interfaces: "delConf",
			comment: "取消预约会议",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.delConf(recvEDataJsonMsg);
			}
		},
        "549": {
			interfaces: "queryCasConfInfos",
			comment: "查询级联会议结构信息",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryCasConfInfos(recvEDataJsonMsg);
			}
		},
        "550": {
			interfaces: "queryOrgTree",
			comment: "查询组织树",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryOrgTree(recvEDataJsonMsg);
			}
		},
		"551": {
			interfaces: "queryAreaOrgInfo",
			comment: "查询SMC信息",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryAreaOrgInfo(recvEDataJsonMsg);
			}
		},
		"552": {
			interfaces: "queryConfURL",
			comment: "查询会议入会链接",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.queryConfURL(recvEDataJsonMsg);
			}
		},
		"553": {
			interfaces: "setTextTips",
			comment: "设置会议字幕横幅",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.setTextTips(recvEDataJsonMsg);
			}
		},
		"554": {
			interfaces: "closeConfMemberCamera",
			comment: "静音会议成员",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.conf.closeConfMemberCamera(recvEDataJsonMsg);
			}
		},
	},
	sms: {
		"601": {
			interfaces: "sendDispSMS",
			comment: "发送短信",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.sms.sendDispSMS(recvEDataJsonMsg.value);
			}
		},
		"602": {
			interfaces: "sendDispMMS",
			comment: "发送彩信",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.sms.sendDispMMS(recvEDataJsonMsg.value);
			}
		},
		"603": {
			interfaces: "smsACK",
			comment: "短彩信回执",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.sms.smsACK(recvEDataJsonMsg.value);
			}
		},
		"604": {
			interfaces: "batchsmsACK",
			comment: "批量短彩信回执",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.sms.batchsmsACK(recvEDataJsonMsg.value);
			}
		},
	},
	gis: {
		"701": {
			interfaces: "subscribeGIS",
			comment: "GIS订阅",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.gis.subscribeGIS(recvEDataJsonMsg);
			}
		},
		"702": {
			interfaces: "unsubscribeGIS",
			comment: "GIS取消订阅",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.gis.unsubscribeGIS(recvEDataJsonMsg);
			}
		},
		"703": {
			interfaces: "queryGISSubList",
			comment: "GIS订阅终端列表查询",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.gis.queryGISSubList(recvEDataJsonMsg);
			}
		},
	},
	query: {
		"801": {
			interfaces: "queryTalkingGroup",
			comment: "查询群组（过时）",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryTalkingGroup(recvEDataJsonMsg);
			}
		},
		"802": {
			interfaces: "queryTalkingGroupV1",
			comment: "查询群组",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryTalkingGroupV1(recvEDataJsonMsg);
			}
		},
		"803": {
			interfaces: "queryTalkingGroupMembers",
			comment: "查询群组成员（过时）",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryTalkingGroupMembers(recvEDataJsonMsg);
			}
		},
		"804": {
			interfaces: "queryTalkingGroupMembersV1",
			comment: "查询群组成员",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryTalkingGroupMembersV1(recvEDataJsonMsg);
			}
		},
		"805": {
			interfaces: "queryDynamicGroupMembers",
			comment: "查询动态组成员",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryDynamicGroupMembers(recvEDataJsonMsg);
			}
		},
		"806": {
			interfaces: "queryStaticGroup",
			comment: "查询静态组（过时）",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryStaticGroup(recvEDataJsonMsg);
			}
		},
		"807": {
			interfaces: "queryStaticGroupV1",
			comment: "查询静态组",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryStaticGroupV1(recvEDataJsonMsg);
			}
		},
		"808": {
			interfaces: "queryUserList",
			comment: "查询用户（过时）",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryUserList(recvEDataJsonMsg);
			}
		},
		"809": {
			interfaces: "queryUserListV1",
			comment: "查询用户",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryUserListV1(recvEDataJsonMsg);
			}
		},
		"810": {
			interfaces: "queryCameras",
			comment: "查询摄像头",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryCameras(recvEDataJsonMsg);
			}
		},
		"811": {
			interfaces: "querySpecifiedLevelCamera",
			comment: "查询指定层级的摄像头",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.querySpecifiedLevelCamera(recvEDataJsonMsg);
			}
		},
		"812": {
			interfaces: "queryDecoder",
			comment: "查询解码器",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryDecoder(recvEDataJsonMsg);
			}
		},
		"813": {
			interfaces: "queryDepartmentList",
			comment: "查询部门",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryDepartmentList(recvEDataJsonMsg);
			}
		},
		"814": {
			interfaces: "queryCameraLevel",
			comment: "查询摄像头层级",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryCameraLevel(recvEDataJsonMsg);
			}
		},
		"815": {
			interfaces: "queryCameraLevelPermission",
			comment: "查询摄像头层级权限",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryCameraLevelPermission(recvEDataJsonMsg);
			}
		},
		"816": {
			interfaces: "queryTalkingGroupInfo",
			comment: "查询群组属性",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryTalkingGroupInfo(recvEDataJsonMsg);
			}
		},
		"817": {
			interfaces: "queryPatchGroupInfo",
			comment: "查询派接组属性",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryPatchGroupInfo(recvEDataJsonMsg);
			}
		},
		"818": {
			interfaces: "queryTalkingGroupPatchedInfo",
			comment: "查询群组被派接属性",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryTalkingGroupPatchedInfo(recvEDataJsonMsg);
			}
		},
		"819": {
			interfaces: "queryUserInfo",
			comment: "查询用户属性",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryUserInfo(recvEDataJsonMsg);
			}
		},
		"820": {
			interfaces: "queryCameraInfo",
			comment: "查询摄像头属性",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryCameraInfo(recvEDataJsonMsg);
			}
		},
		"821": {
			interfaces: "queryCameraPermissionInfo",
			comment: "查询摄像头权限开关",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryCameraPermissionInfo(recvEDataJsonMsg);
			}
		},
		"822": {
			interfaces: "queryCallInfo",
			comment: "查询视频呼叫信息",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryCallInfo(recvEDataJsonMsg);
			}
		},
		"823": {
			interfaces: "queryDCInfo",
			comment: "查询调度员属性",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryDCInfo(recvEDataJsonMsg);
			}
		},
		"824": {
			interfaces: "queryUEInfo",
			comment: "查询终端属性",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryUEInfo(recvEDataJsonMsg);
			}
		},
		"825": {
			interfaces: "queryUEGisInfo",
			comment: "查询终端GIS配置",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryUEGisInfo(recvEDataJsonMsg);
			}
		},
		"826": {
			interfaces: "queryRecord",
			comment: "查询录音录像文件信息",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryRecord(recvEDataJsonMsg);
			}
		},
		"827": {
			interfaces: "queryCameraGPSInfo",
			comment: "获取所有摄像头GPS信息",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryCameraGPSInfo(recvEDataJsonMsg);
			}
		},
		"828": {
			interfaces: "queryMRS",
			comment: "查询录音录像服务器",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryMRS(recvEDataJsonMsg);
			}
		},
		"829": {
			interfaces: "queryDeviceIDRelationship",
			comment: "查询GBID和ISDN对应关系",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryDeviceIDRelationship(recvEDataJsonMsg);
			}
		},
		"830": {
			interfaces: "queryDynamicGroup",
			comment: "查询动态组",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryDynamicGroup(recvEDataJsonMsg);
			}
		},
		"831": {
			interfaces: "queryPatchGroup",
			comment: "查询派接组",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryPatchGroup(recvEDataJsonMsg);
			}
		},
		"832": {
			interfaces: "queryPatchGroupMembers",
			comment: "查询派接组成员",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryPatchGroupMembers(recvEDataJsonMsg);
			}
		},
		"833": {
			interfaces: "queryCameras",
			comment: "查询摄像头",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryCamerasV1(recvEDataJsonMsg);
			}
		},
		"834": {
			interfaces: "queryGISTrack",
			comment: "查询历史轨迹",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryGISTrack(recvEDataJsonMsg);
			}
		},
        "835": {
			interfaces: "querySubNetRange",
			comment: "查询所有的子网号段信息",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.querySubNetRange(recvEDataJsonMsg);
			}
		},
        "836": {
			interfaces: "queryDCManagerRange",
			comment: "查询调度员管理号段",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryDCManagerRange(recvEDataJsonMsg);
			}
		},
        "837": {
			interfaces: "queryManagerDepartmentList",
			comment: "批量查询调度员管理部门",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryManagerDepartmentList(recvEDataJsonMsg);
			}
		},
        "838": {
			interfaces: "queryAnonymousURL",
			comment: "查询匿名播放录音录像URL",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.queryAnonymousURL(recvEDataJsonMsg);
			}
		},
        "839": {
			interfaces: "getHLS",
			comment: "获取录音录像HLS地址",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.query.getHLS(recvEDataJsonMsg);
			}
		},
		"840": {
			interfaces: "queryAddressBookExt",
			comment: "查询扩展用户",
			action: function(recvEDataJsonMsg) {
			cloudICP.dispatch.query.queryAddressBookExt(recvEDataJsonMsg);
			}
		},
		"841": {
			interfaces: "queryFuzzUserExt",
			comment: "查询扩展用户",
			action: function(recvEDataJsonMsg) {
			cloudICP.dispatch.query.queryFuzzUserExt(recvEDataJsonMsg);
			}
		},
	},
	device: {
		"901": {
			interfaces: "getSoundDevice",
			comment: "查询扬声器和麦克风列表",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.getSoundDevice(recvEDataJsonMsg);
			}
		},
		"902": {
			interfaces: "getVolume",
			comment: "查询扬声器音量",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.getVolume(recvEDataJsonMsg);
			}
		},
		"903": {
			interfaces: "setVolume",
			comment: "设置扬声器音量",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.setVolume(recvEDataJsonMsg);
			}
		},
		"904": {
			interfaces: "muteSpeaker",
			comment: "静音扬声器",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.muteSpeaker(recvEDataJsonMsg);
			}
		},
		"905": {
			interfaces: "unmuteSpeaker",
			comment: "取消静音扬声器",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.unmuteSpeaker(recvEDataJsonMsg);
			}
		},
		"906": {
			interfaces: "muteMic",
			comment: "静音麦克风",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.muteMic(recvEDataJsonMsg);
			}
		},
		"907": {
			interfaces: "unmuteMic",
			comment: "取消静音麦克风",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.unmuteMic(recvEDataJsonMsg);
			}
		},
		"908": {
			interfaces: "querySoundDevice",
			comment: "查询声卡设备",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.querySoundDevice(recvEDataJsonMsg);
			}
		},
		"909": {
			interfaces: "assignSoundDevice",
			comment: "切换声卡设备",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.assignSoundDevice(recvEDataJsonMsg);
			}
		},
		"910": {
			interfaces: "sendDTMF",
			comment: "二次拨号",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.sendDTMF(recvEDataJsonMsg);
			}
		},
		"911": {
			interfaces: "queryCameraAbility",
			comment: "查询本地摄像头能力",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.queryCameraAbility(recvEDataJsonMsg);
			}
		},
		"912": {
			interfaces: "stopPlayTone",
			comment: "停止播放放音",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.stopPlayTone(recvEDataJsonMsg);
			}
		},
		"913": {
			interfaces: "getVersion",
			comment: "版本号查询",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.getVersion(recvEDataJsonMsg);
			}
		},
		"914": {
			interfaces: "initMRS",
			comment: "初始化录音录像服务器",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.initMRS(recvEDataJsonMsg);
			}
		},
		"915": {
			interfaces: "forceInitMSP",
			comment: "强制初始化MSP",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.forceInitMSP(recvEDataJsonMsg);
			}
		},
		"916": {
			interfaces: "hideVideoWindow",
			comment: "窗口隐藏",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.hideVideoWindow(recvEDataJsonMsg);
			}
		},
		"917": {
			interfaces: "windowOnTop",
			comment: "窗口置顶",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.windowOnTop(recvEDataJsonMsg);
			}
		},
		"918": {
			interfaces: "windowDragEnable",
			comment: "窗口可拖动",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.windowDragEnable(recvEDataJsonMsg);
			}
		},
		"919": {
			interfaces: "showWindowBorder",
			comment: "窗口显示标题栏",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.showWindowBorder(recvEDataJsonMsg);
			}
		},
		"920": {
			interfaces: "setWindowInfo",
			comment: "修改窗口位置和大小",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.setWindowInfo(recvEDataJsonMsg);
			}
		},
		"921": {
			interfaces: "getResolution",
			comment: "获取屏幕分辨率",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.getResolution(recvEDataJsonMsg);
			}
		},
		"922": {
			interfaces: "snapshot",
			comment: "截图",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.snapshot(recvEDataJsonMsg);
			}
		},
		"923": {
			interfaces: "startLocalRecord",
			comment: "开始本地录音录像",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.startLocalRecord(recvEDataJsonMsg);
			}
		},
		"924": {
			interfaces: "stopLocalRecord",
			comment: "关闭本地录音录像",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.stopLocalRecord(recvEDataJsonMsg);
			}
		},
		"925": {
			interfaces: "playAudioShortMsg",
			comment: "语音短消息生成amr文件",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.playAudioShortMsg(recvEDataJsonMsg);
			}
		},
		"926": {
			interfaces: "createWindow",
			comment: "创建用户视频窗口",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.createWindow(recvEDataJsonMsg);
			}
		},
		"927": {
			interfaces: "destroyWindow",
			comment: "释放用户视频窗口",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.destroyWindow(recvEDataJsonMsg);
			}
		},
		"928": {
			interfaces: "ringType",
			comment: "振铃开关",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.ringType(recvEDataJsonMsg);
			}
		},
		"929": {
			interfaces: "setLinkedPhone",
			comment: "绑定硬话机",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.setLinkedPhone(recvEDataJsonMsg);
			}
		},
		"930": {
			interfaces: "setRingVolume",
			comment: "设置振铃音量",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.setRingVolume(recvEDataJsonMsg);
			}
		},
		"931": {
			interfaces: "muteGroup",
			comment: "静音群组",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.muteGroup(recvEDataJsonMsg);
			}
		},
		"932": {
			interfaces: "unmuteGroup",
			comment: "取消静音群组",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.unmuteGroup(recvEDataJsonMsg);
			}
		},
		"933": {
			interfaces: "setGroupVolume",
			comment: "设置群组扬声器音量",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.setGroupVolume(recvEDataJsonMsg);
			}
		},
		"934": {
			interfaces: "getMspVersion",
			comment: "获取MSP版本号",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.getMspVersion(recvEDataJsonMsg);
			}
		},
		"935": {
			interfaces: "checkMSPIsInstall",
			comment: "获取MSP版本号",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.checkMSPIsInstall(recvEDataJsonMsg);
			}
		},
		"936": {
			interfaces: "setMediaMode",
			comment: "设置媒体透传开关",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.setMediaMode(recvEDataJsonMsg);
			}
		},
		"937": {
			interfaces: "UpgradeMspVersion",
			comment: "MSP版本升级或回退",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.UpgradeMspVersion(recvEDataJsonMsg);
			}
		},
		"938": {
			interfaces: "setLocalRecordParam",
			comment: "设置本地录音录像位置",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.setLocalRecordParam(recvEDataJsonMsg);
			}
		},
		"939": {
			interfaces: "startWindowShare",
			comment: "开始共享桌面",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.startWindowShare(recvEDataJsonMsg);
			}
		},
		"940": {
			interfaces: "stopWindowShare",
			comment: "停止共享桌面",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.stopWindowShare(recvEDataJsonMsg);
			}
		},
		"941": {
			interfaces: "wavTransferPcm",
			comment: "wav文件转pcm格式",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.wavTransferPcm(recvEDataJsonMsg);
			}
		},
		"942": {
			interfaces: "ChangeLanguage",
			comment: "修改语音提示音的语言",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.device.ChangeLanguage(recvEDataJsonMsg);
			}
		},
        "943": {
            interfaces: "subscribeEvent",
            comment: "订阅事件",
            action: function (recvEDataJsonMsg) {
                recvEDataJsonMsg.portList = portList;
                cloudICP.dispatch.device.subscribeEvent(recvEDataJsonMsg);
            }
        },
        "944": {
            interfaces: "deSubscribeEvent",
            comment: "取消订阅事件",
            action: function (recvEDataJsonMsg) {
                recvEDataJsonMsg.portList = portList;
                cloudICP.dispatch.device.deSubscribeEvent(recvEDataJsonMsg);
            }
        },
	},
	event: {
		"1001": {
			interfaces: "register",
			comment: "事件注册",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.event.register(recvEDataJsonMsg);
			}
		}
	},
	websocket: {	
		"1101": {
			interfaces: "ModifyMdcIp",
			comment: "修改或设置MDC的IP地址",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.webSocket.ModifyMdcIp(recvEDataJsonMsg);
			}
		},
		"1102": {
			interfaces: "getLocalIp",
			comment: "获取本地IP地址",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.webSocket.getLocalIp(recvEDataJsonMsg);
			}
		},
	},
	util: {	
		"1201": {
			interfaces: "closeWssflowWindow",
			comment: "关闭内嵌模式窗口",
			action: function(recvEDataJsonMsg) {
				cloudICP.util.closeWssflowWindow(recvEDataJsonMsg);
			}
		},
		"1202": {
			interfaces: "restfulRequest",
			comment: "发送restful请求",
			action: function(recvEDataJsonMsg) {
				cloudICP.util.restfulRequest(recvEDataJsonMsg);
			}
		},
	},
	ai: {
		"1301": {
			interfaces: "getAbstract",
			comment: "文本摘要",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.ai.getAbstract(recvEDataJsonMsg);
			}
		},
		"1302": {
			interfaces: "audio2text",
			comment: "离线语音文件转文字",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.ai.audio2text(recvEDataJsonMsg);
			}
		},
		"1303": {
			interfaces: "chat",
			comment: "交互式应答",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.ai.chat(recvEDataJsonMsg);
			}
		},
		"1304": {
			interfaces: "translate",
			comment: "文字翻译",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.ai.translate(recvEDataJsonMsg);
			}
		},
		"1305": {
			interfaces: "conf2text",
			comment: "会议文件转文字",
			action: function(recvEDataJsonMsg) {
				cloudICP.dispatch.ai.conf2text(recvEDataJsonMsg);
			}
		},
	},
}
