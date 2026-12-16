function ICPSDK_Dispatch_WebSocket() {
	this._sdkServerWs = null;
	this._sdkServerLastWs = null;
	this._localDeamonWs = null;
	this._medisServerWs = null;
	this._mediaSdkRspFuncs = {};
	this._mediaDataServerWs = null;

	this.reconnectMediaServiceId = -1;
	this.reconnectMediaDataServiceId = -1;
	this.reconnectLocalDeamonId = -1;

	this.isMSPConflicted = false;
	this.needRecontMediaServer = true;
	this.needRecontMediaDataServer = true;
	this.needRecontLocalDeamonServer = true;
	this.websocketHeartbeatNoResponseCount = 0;
};



/**
 * 连接本地Deamon线程
 */
ICPSDK_Dispatch_WebSocket.prototype.connectToLocalDeamon = function() {
	if (this._localDeamonWs) {
		return;
	}

	var curTime = cloudICP.util.getCurrentDate();
	if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToLocalDeamon: WebSocket connection begin.")) {
		console.log("[INFO][" + curTime + "] connectToLocalDeamon: WebSocket connection begin.");
	};

	if (typeof MozWebSocket != "undefined") {
		this._localDeamonWs = new MozWebSocket(cloudICP.getLocalDeamonUrl());
	} else {
		this._localDeamonWs = new WebSocket(cloudICP.getLocalDeamonUrl());
	}

	// 监听sdkserver websocket建立事件
	this._localDeamonWs.onopen = function(event) {
		clearInterval(cloudICP.dispatch.webSocket.reconnectLocalDeamonId);
		cloudICP.dispatch.webSocket.reconnectLocalDeamonId = -1;
		clearInterval(cloudICP.dispatch.webSocket.reconnectMediaServiceId);
		cloudICP.dispatch.webSocket.reconnectMediaServiceId = -1;

		var curTime = cloudICP.util.getCurrentDate();
		if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToLocalDeamon: WebSocket connection open.")) {
			console.log("[INFO][" + curTime + "] connectToLocalDeamon: WebSocket connection open.");
		};
	};

	this._localDeamonWs.onclose = function(event) {
		var curTime = cloudICP.util.getCurrentDate();
		if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToLocalDeamon: WebSocket connection closed.")) {
			console.log("[INFO][" + curTime + "] connectToLocalDeamon: WebSocket connection closed.");
		};
		cloudICP.dispatch.webSocket._localDeamonWs = null;
		clearInterval(cloudICP.dispatch.webSocket.reconnectMediaServiceId);
		cloudICP.dispatch.webSocket.reconnectMediaServiceId = -1;

		if (cloudICP.dispatch.webSocket.reconnectLocalDeamonId == -1 && cloudICP.dispatch.webSocket.needRecontLocalDeamonServer) {
			cloudICP.dispatch.webSocket.reconnectLocalDeamonId = setInterval(function() {
				if (cloudICP.dispatch.webSocket._localDeamonWs == null ) {
					cloudICP.dispatch.webSocket.connectToLocalDeamon();
				}
			}, 5000);
		}

		cloudICP.reportDispatchSdkStatus({
			"status": "1",
			"desc": "connect to deamon thread failed."
		});
	};

	// 监听sdkserver websocket错误事件
	this._localDeamonWs.onerror = function(event) {
		var curTime = cloudICP.util.getCurrentDate();
		if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToLocalDeamon: WebSocket error observed.")) {
			console.error("[INFO][" + curTime + "] connectToLocalDeamon: WebSocket error observed.");
		};
	};

	// 监听sdkserver websocket消息事件
	this._localDeamonWs.onmessage = function(event) {
		if (event.data == "this session has been downgraded") {
			cloudICP.dispatch.webSocket.needRecontLocalDeamonServer = false;
			var param = "{\"description\":\"end_this_link_MSP_D\", \"cmd\": 196613}";
			this._localDeamonWs.send(param);
		}
		var data = JSON.parse(event.data);
		cloudICP.dispatch.webSocket.connectToMediaServer();
		cloudICP.dispatch.webSocket.connectToMediaDataServer();
		if (data["rsp"] != "131074") {
			setTimeout(function() {
				cloudICP.util.log(0, { "logLevel": "info", "logMsg": "recv Deamon msg:" + event.data });
			}, 0);
		}
		if (data["msgType"] == "MspServiceStartUp") {
			cloudICP.userInfo["mspVersion"] = data["version"];
		}
		cloudICP.dispatch.event.delMSPNotify(data);
	};
}

/**
 * 连接本地媒体线程
 */
ICPSDK_Dispatch_WebSocket.prototype.connectToMediaServer = function() {
	if (this._medisServerWs) {
		return;
	}
	var curTime = cloudICP.util.getCurrentDate();
	if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToMediaServer: WebSocket connection begin.")) {
		console.log("[INFO][" + curTime + "] connectToMediaServer: WebSocket connection begin.");
	};

	if (typeof MozWebSocket != "undefined") {
		this._medisServerWs = new MozWebSocket(cloudICP.getMediaServerUrl());
	} else {
		this._medisServerWs = new WebSocket(cloudICP.getMediaServerUrl());
	}
	// 监听sdkserver websocket建立事件
	this._medisServerWs.onopen = function(event) {
		clearInterval(cloudICP.dispatch.webSocket.reconnectMediaServiceId);
		cloudICP.dispatch.webSocket.reconnectMediaServiceId = -1;

		var curTime = cloudICP.util.getCurrentDate();
		if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToMediaServer: WebSocket connection open.")) {
			console.log("[INFO][" + curTime + "] connectToMediaServer: WebSocket connection open.");
		};

		//this._medisServerWs.send("Login");
		this._medisServerWs.send("ForceLogin");
	}.bind(this);

	this._medisServerWs.onclose = function(event) {
		var curTime = cloudICP.util.getCurrentDate();
		if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToMediaServer: WebSocket connection closed.")) {
			console.log("[INFO][" + curTime + "] connectToMediaServer: WebSocket connection closed.");
		};

		cloudICP.dispatch.webSocket._medisServerWs = null;

		if (cloudICP.dispatch.webSocket.reconnectMediaServiceId == -1 && cloudICP.dispatch.webSocket
			.reconnectLocalDeamonId == -1 && cloudICP.dispatch.webSocket.needRecontMediaServer) {
			cloudICP.dispatch.webSocket.reconnectMediaServiceId = setInterval(function() {
				if (cloudICP.dispatch.webSocket._medisServerWs == null ) {
					cloudICP.dispatch.webSocket.connectToMediaServer();
				}
			}, 5000);
		}

		cloudICP.reportDispatchSdkStatus({
			"status": "2",
			"desc": "connect to media server failed."
		});
	};

	// 监听sdkserver websocket错误事件
	this._medisServerWs.onerror = function(event) {
		var curTime = cloudICP.util.getCurrentDate();
		if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToMediaServer: WebSocket error observed.")) {
			console.error("[INFO][" + curTime + "] connectToMediaServer: WebSocket error observed.");
		};
	};

	// 监听sdkserver websocket消息事件
	this._medisServerWs.onmessage = function(event) {
		var data = {};
		if (cloudICP.util.isJsonString(event.data)) {
			data = JSON.parse(event.data);
			if (data && data["rsp"] != "131074") {
				setTimeout(function() {
					cloudICP.util.log(0, { "logLevel": "debug", "logMsg": "recv mediaServer msg:" + event.data });
				}, 0);
			}
		} else {
			setTimeout(function() {
				console.log("recv mediaServer msg:" + event.data);
			}, 0);
		}
		var ret = this.dealMSPEvent(event);
		if (ret == true) {
			return;
		}
		var cmd = data["rsp"] + "";
		if (typeof this._mediaSdkRspFuncs[cmd] == "function") {
			this._mediaSdkRspFuncs[cmd](data);
		} else {
			cloudICP.dispatch.event.delMSPNotify(data);
		}
	}.bind(this);
}

/**
 * 连接本地媒体数据透传线程
 */
ICPSDK_Dispatch_WebSocket.prototype.connectToMediaDataServer = function() {
	if (this._mediaDataServerWs) {
		return;
	}
	var curTime = cloudICP.util.getCurrentDate();
	if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToMediaDataServer: WebSocket connection begin.")) {
		console.log("[INFO][" + curTime + "] connectToMediaDataServer: WebSocket connection begin.");
	};

	if (typeof MozWebSocket != "undefined") {
		this._mediaDataServerWs = new MozWebSocket(cloudICP.getMediaDataServerUrl());
	} else {
		this._mediaDataServerWs = new WebSocket(cloudICP.getMediaDataServerUrl());
	}
	this._mediaDataServerWs.binaryType = 'arraybuffer';
	// 监听透传数据 websocket建立事件
	this._mediaDataServerWs.onopen = function(event) {
		clearInterval(cloudICP.dispatch.webSocket.reconnectMediaDataServiceId);
		cloudICP.dispatch.webSocket.reconnectMediaDataServiceId = -1;

		var curTime = cloudICP.util.getCurrentDate();
		if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToMediaDataServer: WebSocket connection open.")) {
			console.log("[INFO][" + curTime + "] connectToMediaDataServer: WebSocket connection open.");
		};
	}.bind(this);

	this._mediaDataServerWs.onclose = function(event) {
		var curTime = cloudICP.util.getCurrentDate();
		if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToMediaDataServer: WebSocket connection closed.")) {
			console.log("[INFO][" + curTime + "] connectToMediaDataServer: WebSocket connection closed.");
		};

		cloudICP.dispatch.webSocket._mediaDataServerWs = null;

		// 先清除可能还在运行的旧定时器，再按“当前没有定时器”判断是否需要新建；
		// 原来的判断把比较写成了赋值（= -1），条件恒成立，每次连接关闭都会多出一个定时器
		if (cloudICP.dispatch.webSocket.reconnectMediaDataServiceId != -1) {
			clearInterval(cloudICP.dispatch.webSocket.reconnectMediaDataServiceId);
			cloudICP.dispatch.webSocket.reconnectMediaDataServiceId = -1;
		}
		if (cloudICP.dispatch.webSocket.reconnectMediaDataServiceId == -1 && cloudICP.dispatch.webSocket.needRecontMediaDataServer) {
			cloudICP.dispatch.webSocket.reconnectMediaDataServiceId = setInterval(function() {
				if (cloudICP.dispatch.webSocket._mediaDataServerWs == null ) {
					cloudICP.dispatch.webSocket.connectToMediaDataServer();
				}
			}, 5000);
		}

		cloudICP.reportDispatchSdkStatus({
			"status": "2",
			"desc": "connect to media data server failed."
		});
	};

	// 监听透传数据 websocket错误事件
	this._mediaDataServerWs.onerror = function(event) {
		var curTime = cloudICP.util.getCurrentDate();
		if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToMediaDataServer: WebSocket error observed.")) {
			console.error("[INFO][" + curTime + "] connectToMediaDataServer: WebSocket error observed.");
		};
	};

	// 监听透传数据 websocket消息事件
	this._mediaDataServerWs.onmessage = function(event) {
		var data = {};
		if (event.data instanceof ArrayBuffer) {
			const decoder = new TextDecoder("utf-8");
            const textData = decoder.decode(event.data);
			
			cloudICP.util.parseMediaData(event.data, data);
		}

		cloudICP.dispatch.event.delMSPNotify(data);
	}.bind(this);
}


/**
 * 发送消息给本地媒体
 */
ICPSDK_Dispatch_WebSocket.prototype.sendDataToMediaSDK = function(data, isLog) {
	var sendStr;
	if (isLog == true) {
		setTimeout(function() {
			if (undefined != data["param"] && undefined != data["param"]["mediaInfo"] && undefined != data["param"]["mediaInfo"]["audioBase64"]) {
			} else {
				cloudICP.util.log(0, { "logLevel": "debug", "logMsg": "send mediaServer msg:" + JSON.stringify(data) });
			}
		}, 0);
	}
	if (undefined != data["cmd"]) {
		sendStr = JSON.stringify(data);
	} else {
		sendStr = "" + data;
	}
	if (!this._medisServerWs) {
		return;
	}
	this._medisServerWs.send(sendStr);
}

/**
 * 发送消息给本地媒体
 */
ICPSDK_Dispatch_WebSocket.prototype.sendDataToDeamonSDK = function(data, isLog) {
	if (isLog == true) {
		setTimeout(function() {
			cloudICP.util.log(0, { "logLevel": "info", "logMsg": "send Deamon msg:" + JSON.stringify(data) });
		}, 0);
	}
	if (!this._localDeamonWs) {
		return;
	}
	if (undefined != data["cmd"]) {
		var sendStr = JSON.stringify(data);

		this._localDeamonWs.send(sendStr);

	} else {
		this._localDeamonWs.send(data);
	}
}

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
 * 获取ip
 * @param param {
 * callback : 
 * }
 */
ICPSDK_Dispatch_WebSocket.prototype.getLocalIp = function(param) {
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	var msg = {
		"description": "msp_get_local_ip",
		"cmd": 0x20001,
		"param": {
			"server": cloudICP.config["serverAddress"],
			"serverDomain": cloudICP.config["serverDomain"]
		}
	};

	if (undefined == param) {
		cloudICP.util.log(undefined, { "logLevel": "warn", "logMsg": "getLocalIp: param is invalid."});
	}
	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(undefined, { "logLevel": "warn", "logMsg": "getLocalIp: callback is not a function."});
	}
	if ((undefined != param) && (undefined != param["callback"]) && (typeof param["callback"] == "function")) {
		this._mediaSdkRspFuncs[msg.cmd + ""] = param["callback"];
	} else {
		this._mediaSdkRspFuncs[msg.cmd + ""] = this.getLocalIpCallBack;
	}
	cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "send getLocalIp."});
	this.sendDataToMediaSDK(msg, true);
}

/**
 * 修改mdc ip
 * @param param {
 * callback :
 * }
 */
ICPSDK_Dispatch_WebSocket.prototype.ModifyMdcIp = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "ModifyMdcIp: mdcip is null"
		});
		return;
	}
	if (!cloudICP.util.checkIp(param["mdcip"])) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "ModifyMdcIp: mdcip is invalid"
		});
		return;
	}

	var msg = {
		"description": "modify_mdcip",
		"cmd": 0x20008,
		"param": {
			"mdcip": param["mdcip"],
			"serverDomain": cloudICP.config["serverDomain"]
		},
		"reqId": tabPageId
	};

	this._mediaSdkRspFuncs[msg.cmd + ""] = this.getModifyMdcip.bind(this);
	
	this.sendDataToMediaSDK(msg, true);
}
/**
 * 获取摄像头信息
 * @param param {
 * callback : 
 * }
 */
ICPSDK_Dispatch_WebSocket.prototype.getCameraInfo = function(param) {
	var msg = {
		"description": "msp_get_video_support",
		"cmd": 0x20007
	};
	this._mediaSdkRspFuncs[msg.cmd + ""] = this.getCameraInfoCallBack;
	this.sendDataToMediaSDK(msg, true);
}

/**
 * 处理获取IP的结果
 */
ICPSDK_Dispatch_WebSocket.prototype.getCameraInfoCallBack = function(data) {
	var reqId = 0;
	if (0 == data["result"]) {
		if (data["support"] == 0) {
			data["support"] = 127;
		}
		cloudICP.config["cameraInfo"] = data["support"];
		if (cloudICP.config["cameraInfo"] && cloudICP.config["localIP"]) {
			cloudICP.reportDispatchSdkStatus({
				"status": "0",
				"desc": "get localip and cameraInfo success.",
				"mdcip": cloudICP.config["mdcip"]
			});
		}
		if ("begin" == cloudICP.config["installMspStatus"] || true == data["msp_first_use"]) {	// 提示MSP刚安装好，首次使用		
			var retEvent = {
				"eventName": "OnInstallMspEvent",
				"status": "end"
			}
			delete cloudICP.config.installMspStatus;
			cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnInstallMspEvent"].event = retEvent;
			sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnInstallMspEvent"]);
			cloudICP.dispatch.webSocket.ModifyMdcIp({ mdcip: cloudICP.config["mdcip"],callback: cloudICP.dispatch.webSocket.getModifyMdcip });
		}
		if (true == data["msp_first_use"]) {// 刷新MSP状态，不再是首次使用
			var updateMspUseStatus = "{\"description\":\"msp_use_status_update\", \"cmd\": 131085}".format();
			cloudICP.dispatch.webSocket.sendDataToMediaSDK(updateMspUseStatus, true);
		}
		cloudICP.dispatch.webSocket.getLocalIp({
			callback: cloudICP.dispatch.webSocket.getLocalIpCallBack
		});
		
	} else {
		cloudICP.reportDispatchSdkStatus({
			"status": "4",
			"desc": "get cameraInfo failed !"
		});
	}
}

ICPSDK_Dispatch_WebSocket.prototype.getLocalIpCallBack = function(data) {
	var reqId = data.reqId;
	reqId = 0;
	if (0 == data["result"]) {
		cloudICP.config["localIP"] = data["localIP"];
		cloudICP.config["mdcip"] = data["mdcip"];
		if (0 == data["log_level"]) {
			cloudICP.config.debugMode = true;
		}
		if (cloudICP.config["mspVersion"] != data["mspVersion"]) {
			var event = {};
			event["eventName"] = "OnUpdateMsp";
			event["moduleType"] = "1";
			event["mspVersion"] = data["mspVersion"];
			event["desc"] = "msp版本(" + data["mspVersion"] + ")与jssdk版本(" + cloudICP.config["mspVersion"] +
				")不同，请安装对应版本msp";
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
			event["downloadUrl"] = strUrl;
			cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnUpdateMsp"].event = event;
			sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnUpdateMsp"]);
			try {
				if (undefined != typeof(document)) {				
					var messageElement = document.getElementById('open-msp-result-message');
					if (messageElement) {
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
						messageElement.innerHTML = '<b id="checkmsp-message" style="text-align:left;color:#0000FF;font-size:18px">检测结果：</b>' 
						+ '<b style="text-align:left;font-size:18px"> MSP 插件已运行安装版本：</b>' 
						+ '<b style="color:blue;font-size:14px">MSP_V' + data["mspVersion"] + '.zip</b>'
						+ '<b style="text-align:left;font-size:18px">，目标版本下载链接: </b>' 
						+ '<a style="color:red;font-size:16px" href="' + strUrl + '">' + strVersion + '</a>';
					}
				}
			} catch(e) {}
		}
		cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "{\"localIP\":\"" + data["localIP"] + "\", mdcip:\"" + data["mdcip"] +
		"\", mspVersion:\"" + data["mspVersion"] + "\"}" });
		// $('#msp-version').html("[mspVersion:" + cloudICP.config["mspVersion"] + "]");
		if (cloudICP.config["cameraInfo"] && cloudICP.config["localIP"]) {
			cloudICP.reportDispatchSdkStatus({
				"status": "0",
				"desc": "get localip and cameraInfo success."
			});
		}
	} else {
		cloudICP.reportDispatchSdkStatus({
			"status": "3",
			"desc": "get localIP failed."
		});
	}
}

/**
 * connectToSDKServer()
 */
ICPSDK_Dispatch_WebSocket.prototype.connectToSDKServer = function() {
	if (this._sdkServerWs) {
		if (this._sdkServerLastWs) {
			cloudICP.util.log(undefined, { "logLevel": "warn", "logMsg": "connectToSDKServer: this._sdkServerWs is exist."});
			this._sdkServerLastWs.close();
			this._sdkServerLastWs = null;
		}
		this._sdkServerLastWs = this._sdkServerWs;
		this._sdkServerWs = null;
	}
	this.websocketHeartbeatNoResponseCount = 0;
	var curTime = cloudICP.util.getCurrentDate();
	if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToSDKServer: WebSocket connection begin.")) {
		console.log("[INFO][" + curTime + "] connectToSDKServer: WebSocket connection begin.");
	};
	if (typeof MozWebSocket != "undefined") {
		this._sdkServerWs = new MozWebSocket(cloudICP.getSdkServerWssUrl());
	} else {
		this._sdkServerWs = new WebSocket(cloudICP.getSdkServerWssUrl());
	}
	// 监听sdkserver websocket建立事件
	this._sdkServerWs.onopen = function(event) {
		var curTime = cloudICP.util.getCurrentDate();
		var request = {
			cmd: 'registerEvents',
			isdn: cloudICP.userInfo.isdn,
			session: cloudICP.userInfo.session
		}
		if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToSDKServer: WebSocket connection opened.")) {
			console.log("[INFO][" + curTime + "] connectToSDKServer: WebSocket connection opened.");
		};
		// 新连接建立后立即关闭上一条连接；原来要等到下一次重连才关闭，其间旧连接一直保持打开
		var lastWs = cloudICP.dispatch.webSocket._sdkServerLastWs;
		if (lastWs) {
			try {
				lastWs.onopen = lastWs.onclose = lastWs.onerror = lastWs.onmessage = null;
				lastWs.close();
			} catch (e) {}
			cloudICP.dispatch.webSocket._sdkServerLastWs = null;
		}
		this.sendAuthToSDKServer(request);
	}.bind(this);

	this._sdkServerWs.onclose = function(event) {
		var curTime = cloudICP.util.getCurrentDate();
		if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToSDKServer: WebSocket connection closed.")) {
			console.log("[INFO][" + curTime + "] connectToSDKServer: WebSocket connection closed.");
		};
	};

	// 监听sdkserver websocket错误事件
	this._sdkServerWs.onerror = function(event) {
		var curTime = cloudICP.util.getCurrentDate();
		if (!sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToSDKServer: WebSocket error observed.")) {
			console.error("[INFO][" + curTime + "] connectToSDKServer: WebSocket error observed.");
		};
	};

	// 监听sdkserver websocket消息事件
	this._sdkServerWs.onmessage = function(event) {	
		setTimeout(function() {
			cloudICP.util.log(0, { "logLevel": "info", "logMsg": "recv sdkServer msg:" + event.data });
		}, 0);
		this.dealMessage(event.data);
	}.bind(this);
}

/**
 * handle the websocket event
 */
ICPSDK_Dispatch_WebSocket.prototype.dealMessage = function(event) {
	var jsonObject = JSON.parse(event);
	var cmd = jsonObject["cmd"];
	var rid = jsonObject["rid"];
	if (undefined == cmd) {
		cloudICP.util.log(undefined, { "logLevel": "warn", "logMsg": "dealMessage: cmd is invalid." });
		return;
	} else if ('heartbeat' == cmd) {
		cloudICP.dispatch.webSocket.websocketHeartbeatNoResponseCount--;
		return;
	}
	if (undefined != jsonObject["rid"]) {
		delete jsonObject.rid;
	}
	if (undefined != jsonObject["seq"]) {
		delete jsonObject.seq;
	}
	delete jsonObject.cmd;
	switch (cmd) {
		case "voiceNotify": //语音状态通知处理
			cloudICP.dispatch.event.delVoiceNotify(jsonObject);
			break;
		case "videoNotify": //视频状态通知处理
			cloudICP.dispatch.event.delVideoNotify(jsonObject);
		case "groupCallNotify": //组呼状态通知处理
			cloudICP.dispatch.event.delGroupCallNotify(jsonObject);
			break;
		case "commonNotify": //群组更新通知处理
			cloudICP.dispatch.event.delCommonNotify(jsonObject);
			break;
		case "msNotify": //短彩信更新通知处理
			cloudICP.dispatch.event.delMsNotify(jsonObject);
			break;
		case "gisNotify": //gis状态通知处理
			cloudICP.dispatch.event.delGisNotify(jsonObject);
			break;
		case "resourceNotify": //资源状态通知处理
			jsonObject["rid"] = rid;
			cloudICP.dispatch.event.delResourceNotify(jsonObject);
			break;
		case "moduleNotify": //模块状态通知处理
			cloudICP.dispatch.event.delModuleNotify(jsonObject);
			break;
		case "phoneConfNotify": //音视频会议通知
			break;
		case "200006": //组呼音频通知
			cloudICP.dispatch.event.delResourceNotify(JSON.parse(event));
			break;
		case "registerEvents": //websocket连接建立成功通知
			cloudICP.loginFlag = true;
			break;
		case "broadcastInfoEvents": //处理三方广播通知消息
			cloudICP.dispatch.event.delBroadcastInfoNotify(jsonObject);
			break;
		case "aiNotify": // AI消息处理
			cloudICP.dispatch.event.delAINotify(jsonObject);
			break;
		default:
			cloudICP.util.log(undefined, { "logLevel": "warn", "logMsg": "dealMessage: unknow event. The event is " + JSON.stringify(event) });
	}
}

/**
 * send() send request by websocket
 * @param {Object} req request
 */
ICPSDK_Dispatch_WebSocket.prototype.sendAuthToSDKServer = function(req) {
	this._sdkServerWs.send(JSON.stringify(req));
};

ICPSDK_Dispatch_WebSocket.prototype.dealMSPEvent = function(event) {
	var reqId = event.reqId;
	reqId = 0;
	if (event != undefined && event.data != undefined) {
		if (event.data == "LoginSuccessful") {			
			var mspStatusEvent = {};
			mspStatusEvent["eventName"] = "OnMspInstallRunStatus";
			mspStatusEvent["moduleType"] = "1";
			mspStatusEvent["status"] = 4;//1: 未安装 2:已安装 3:未运行 4:运行中
			cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnMspInstallRunStatus"].event = mspStatusEvent;
			sendEvent2Page(0, cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["OnMspInstallRunStatus"]);
			if (true == cloudICP.config["hasExeCheckMsp"]) {
				cloudICP.dispatch.webSocket.ModifyMdcIp({ mdcip: cloudICP.config.setMDCIP, callback: cloudICP.dispatch.webSocket.getModifyMdcip });
			}
			this.getCameraInfo();

			cloudICP.dispatch.webSocket.isMSPConflicted = false;
			return true;
		} else if (event.data == "LoginFailed") {
			var event = {};
			event["eventName"] = "OnDisConnection";
			event["moduleType"] = "4";
			cloudICP.dispatch.event.EVENT_LIST["ModuleNotify"]["OnDisConnection"].event = event;
			sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["ModuleNotify"]["OnDisConnection"]);

			cloudICP.dispatch.webSocket.isMSPConflicted = true;
			delete cloudICP.config["localIP"];
			delete cloudICP.config["cameraInfo"];

			return true;
		} else if (event.data == "this session has been downgraded") {
			cloudICP.dispatch.webSocket.needRecontMediaServer = false;
			cloudICP.dispatch.webSocket.needRecontMediaDataServer = false;
			var param = "end_this_link_MSP_S";
			this._medisServerWs.send(param);
			var event = {};
			event["eventName"] = "OnDisConnection";
			event["moduleType"] = "4";
			cloudICP.dispatch.event.EVENT_LIST["ModuleNotify"]["OnDisConnection"].event = event;
			sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["ModuleNotify"]["OnDisConnection"]);

			cloudICP.dispatch.webSocket.isMSPConflicted = true;
			delete cloudICP.config["localIP"];
			delete cloudICP.config["cameraInfo"];

			cloudICP.dispatch.auth.unifiedLogout({
				"callback": function(data) {
					// Do nothing
				}
			});

			return true;
		} else if (event.data == "this session has been downgraded, cannot make any process") {
			delete cloudICP.config["localIP"];
			delete cloudICP.config["cameraInfo"];
			return true;
		}

		return false;
	} else {
		return false;
	}
};

