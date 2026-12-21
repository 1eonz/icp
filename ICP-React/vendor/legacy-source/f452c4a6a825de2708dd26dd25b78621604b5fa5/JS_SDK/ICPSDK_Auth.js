function ICPSDK_Dispatch_Auth() {
	this.USER_SEND_HEART_INTERVAL = 5000; 	// 心跳检测间隔时间5s
	this.WEBSOCKET_HEART_TIMEOUT_COUNT = 4; // websocket连接心跳超时时间20s(5 * 4)
	this.VDM_SESSION_TOKEN_INTERVAL = 600000; // 心跳间隔时间60s
	this.MAX_PASSWORD_LENGTH = 64; //最大密码长度
	this.errorHeartNumber = 0; //异常心跳次数
	this.USER_SEND_HEART_MAX_TRY = 3; //最大尝试次数
	this.sendHeartbeatTimeOutId = "";
	this.vdmtokenRefresh = "";

	this.sdkserverVersion = "";
};

/**
 * unifiedLogin() unified Login
 * @param {Object} param {
 *  user: ,
 *  password: ,
 *  force: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Auth.prototype.unifiedLogin = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unifiedLogin: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unifiedLogin: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (cloudICP.dispatchSdkStatus == "-1") {
		result["rsp"] = "-3";
		result["desc"] = "unifiedLogin: sdk is doing init. please wait";
		param["callback"](result);
		return;
	}

	if (-1 == cloudICP.config["mode"].indexOf("explore") && (undefined == cloudICP.config["localIP"] || "" == cloudICP.config["localIP"])) {
		result["rsp"] = "-4";
		result["desc"] = "unifiedLogin: sdk init failed. so cannot get localIP.";
		param["callback"](result);
		return;
	}

	if (undefined == cloudICP.config["cameraInfo"]) {
		result["rsp"] = "-5";
		result["desc"] = "unifiedLogin: sdk init failed. so cannot get cameraInfo.";
		param["callback"](result);
		return;
	}

	var loginParam = {};
	var result = {
		"rsp": "-2",
		"desc": ""
	};

	if (!cloudICP.util.checkUserName(param["user"])) {
		result["desc"] = "unifiedLogin: user is invalid";
		param["callback"](result);
		return;
	}

	if (!(param["password"] && param["password"].length >= 1 && param["password"].length <= this
			.MAX_PASSWORD_LENGTH)) {
		result["desc"] = "unifiedLogin: password is invalid";
		param["callback"](result);
		return;
	}

	loginParam["password"] = param["password"];
	loginParam["localip"] = cloudICP.config["localIP"];
	loginParam["sdkVersion"] = sdkVersion;
	loginParam["nomsp"] = -1 !== cloudICP.config["mode"].indexOf("explore") ? "true" : "false";

	if (undefined != param["logintype"]) {
		loginParam["logintype"] = param["logintype"];
	}	

	if (undefined != param["capability"]) {
		loginParam["capability"] = param["capability"];
	}

	if (undefined != cloudICP.config["encryptType"] && "" != cloudICP.config["encryptType"]) {
		if (!loginParam["param"]) {
			loginParam["param"] = {};
		}
		loginParam["param"]["encryptType"] = cloudICP.config["encryptType"];
	}

	if (undefined != param["type"]) {
		loginParam["type"] = param["type"];
	}

    if (undefined != param["ackflag"]) {
		loginParam["ackflag"] = param["ackflag"];
	}
    else{
        loginParam["ackflag"] = "true";
    }

	if (!loginParam["param"]) {
		loginParam["param"] = {};
	}
	loginParam["param"]["SMSACK"] = "true";

	// ICP-D多外网IP映射: 服务器NAT映射IP地址
	if (undefined != param["accessip"]) {
		loginParam["accessip"] = param["accessip"];
	}
    
	if (param["force"] && param["force"] == "true") {
		loginParam["force"] = param["force"];
	}

	loginParam["ringFlag"] = cloudICP.config["ringFlag"];

    // wespace通过jssdk接口登录--weline
    if (param["usertype"] && param["usertype"] === "0") { // 0--ptt用户
        loginParam["isdn"] = param["user"];
        if (param["ssoflag"]) {
            loginParam["ssoflag"] = param["ssoflag"]; // "false"
        }
        if (param["mediaAllocPolicy"]) {
            loginParam["mediaAllocPolicy"] = param["mediaAllocPolicy"]; // "client"
        }
        if (param["groupchat"]) {
            loginParam["groupchat"] = param["groupchat"]; // "true"
        }
        if (param["feature"]) {
            loginParam["feature"] = param["feature"];
        }
    }

	if (undefined != cloudICP.config["udcIP"] && undefined != cloudICP.config["udcPort"]) {
		loginParam["serverip"] = cloudICP.config["udcIP"];
		loginParam["serverport"] = cloudICP.config["udcPort"];
	} else {
		loginParam["serverip"] = "";
		loginParam["serverport"] = "";
	}

	param["user"] = encodeURIComponent(param["user"]);
	loginParam["reqId"] = tabPageId;
	loginParam["loginUser"] = param["user"];
	var url = cloudICP.getSdkServerUrl() + "/v1/register/" + param["user"] + "/unifilogin";

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(loginParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	// 在登录成功后，自动注册websocket的事件通知，故要对login的callbacl进行封装
	var ajaxCfg = {
		"type": "PUT",
		"url": url,
		"async": false,
		"data": loginParam,
		"callback": function(data) {
			if (data["rsp"] == "4011") {
				logoutCleanUp();
				data["rsp"] = "0";
				// 【新增】登录成功回显：生效的加密类型与注册结果（success=null 表示注册进行中）
				var effectiveEncryptType = (cloudICP.config && cloudICP.config["encryptType"]) ? cloudICP.config["encryptType"] : "";
				data["encryptType"] = effectiveEncryptType;
				data["encryptRegisterResult"] = (effectiveEncryptType === "E2EE")
					? { "success": null, "errMsg": "pending" }
					: { "success": false, "errMsg": "E2EE not enabled" };
				cloudICP.userInfo["encryptType"] = effectiveEncryptType;
				cloudICP.userInfo["encryptRegisterResult"] = data["encryptRegisterResult"];
				// login success, 保存session并删除，防止暴露给用户
				cloudICP.userInfo["session"] = data["session"];
                cloudICP.userInfo["ws"] = data["ws"];
				cloudICP.userInfo["param"] = data["param"];
				sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.GETSESSIONID, 'value': {"session": data.session, "isdn": data["isdn"], "ws":data["ws"], "param":data["param"], "encryptType": effectiveEncryptType, "encryptRegisterResult": data["encryptRegisterResult"]}});
				if (undefined != data["session"]) {
					delete data.session;
				}
				
				var urlArray = url.split("/");
				// cloudICP.userInfo["isdn"] = param["isdn"];
			cloudICP.userInfo["isdn"] = data["isdn"]
			cloudICP.userInfo["loginUserName"] = param["user"];
			// delete data["isdn"]
			cloudICP.userInfo["isUnified"] = true;

			cloudICP.userInfo["serverVersion"] = data["version"]
			if ('heartbeat' == data.capability) {
				cloudICP.config.websocketLinkCheckEnable = true;
			}

			// === E2EE: 登录成功后启动密钥材料下载（仅【插件模式】可用）===
			// 免插件模式(isPluginfreeUser=true)在初始化阶段已被强制降级 encryptType=""，不会创建 kmcClient，
			// 因此下方 encryptType + kmcClient 门控已隐含插件模式；显式补 isPluginfreeUser 校验以自说明。
			// 插件模式登录时若 KMC 尚未初始化(kmcInited !== true)，须先调用 kmcClient.init(encryptServer)
			// 完成 0x10080 kmc_init，成功后再调用 startDownloadKeyMaterial(0x10082) 下载密钥材料；
			// 若已初始化则直接下载。KMC 初始化与密钥材料下载统一由本登录分支负责，
			// MSP 连接（LoginSuccessful 事件）不再触发 kmc_init，避免两处并发 init 抢占同一响应回调导致下载不执行。
			// 调用为 fire-and-forget，不阻塞登录回调；下载/初始化失败仅日志，不降级通话。
			// 下载仅在线模式有意义，离线模式下 MSP 端按 online_mode 配置直接 no-op 返回 success。
			// 【新增】注册结果投递：登录回调未投递时先缓存，避免结果先于登录响应到达页面
				var loginResultSent = false;
				var pendingEncryptResult = null;

				var deliverEncryptResult = function(regResult) {
					var payload = { "rsp": "0", "encryptType": effectiveEncryptType, "encryptRegisterResult": regResult };
					if (typeof param["encryptResultCallback"] === "function") {
						param["encryptResultCallback"](payload);   // Worker 模式（ICPSDK_Worker.js treatment 注入）
					} else if (typeof param["callback"] === "function") {
						param["callback"](payload);                // 兜底
					}
				};

				var notifyEncryptResult = function(success, errMsg) {
					var regResult = { "success": success, "errMsg": errMsg || "" };
					cloudICP.userInfo["encryptRegisterResult"] = regResult;
					if (!loginResultSent) {
						pendingEncryptResult = regResult;
						return;
					}
					deliverEncryptResult(regResult);
				};

				// 【新增】E2EE 但 KmcClient 缺失：直接给出失败终态，避免页面永远 pending
				if (effectiveEncryptType === "E2EE" && !cloudICP.kmcClient) {
					notifyEncryptResult(false, "KmcClient not available");
				}

				if (cloudICP.config.isPluginfreeUser !== true && cloudICP.config.encryptType === "E2EE" && cloudICP.kmcClient) {
				var kmcClient = cloudICP.kmcClient;
				var isdn = cloudICP.userInfo.isdn;
				var session = cloudICP.userInfo.session;
					var initErrMsg = "";   // 【新增】暂存 init 错误，最终与下载错误合并

				// 确保 KMC 已初始化：已初始化直接 resolve；未初始化才 kmc_init（仅一次）；init 失败也 resolve（不阻断下载）。
				// 【严禁】因下载失败而再次 kmc_init 重试下载。
				var ensureKmcInited = function() {
					if (kmcClient.kmcInited === true) {
						return Promise.resolve();
					}
					return kmcClient.init(cloudICP.config.encryptServer).catch(function(err) {
						initErrMsg = "KMC init failed: " + err.message;   // 【新增】仅记录，不阻断下载
						cloudICP.util.log(tabPageId, { "logLevel": "warn", "logMsg": "KMC init failed before download: " + err.message });
					});
				};

				// 启动密钥材料下载（0x10082）；【只调用一次，失败不重试】。
				// KMC SDK 的 StartDownloadKeyMaterial 会启动后台 detached 周期线程持续刷新密钥；若下载失败后再次
				// kmc_init 并重试下载，会二次启动下载活动，与后台线程并发使用 SDK 单例 curl handle（违反 libcurl
				// 线程安全约束），导致原生层崩溃并拖垮 msp_s。故失败仅记 warn 日志，不重试、不降级通话。
				var startDownload = function() {
					cloudICP.util.log(tabPageId, { "logLevel": "info", "logMsg": "KMC startDownloadKeyMaterial invoked (after ensure init, single shot)" });
					return kmcClient.startDownloadKeyMaterial({
						"userUri": "tel:" + isdn,
						"token": session,
						"password": "",
						"clientID": "tel:" + isdn,
						"deviceID": ""   // 终端标识来源待确认，先传空
					}).then(function(res) {                        // 【新增】成功上报
						notifyEncryptResult(true, "");
						return res;
					}).catch(function(err) {
						cloudICP.util.log(tabPageId, { "logLevel": "warn", "logMsg": "KMC key material download failed (no retry to avoid msp_s crash): " + err.message });
						notifyEncryptResult(false,               // 【新增】失败上报
							(initErrMsg ? initErrMsg + "; " : "") + "KMC key material download failed: " + err.message);
					});
				};

				// 先确保初始化、再下载一次；整体失败仅日志、不降级通话（fire-and-forget，不阻塞登录回调）
				ensureKmcInited()
					.then(startDownload)
					.catch(function(err) {
						cloudICP.util.log(tabPageId, { "logLevel": "warn", "logMsg": "KMC key material download failed: " + err.message });
						notifyEncryptResult(false, (initErrMsg ? initErrMsg + "; " : "") + "KMC register failed: " + err.message);
					});
			}


				//登录成功, 启动心跳
				clearTimeout(cloudICP.dispatch.auth.sendHeartbeatTimeOutId);
				cloudICP.dispatch.auth.errorHeartNumber = 0;
				cloudICP.dispatch.auth.sendHeartbeatTimeOutId = setTimeout(function() {
					sendHeartbeat();
				}, cloudICP.dispatch.auth.USER_SEND_HEART_INTERVAL);

				//连接websocket
				cloudICP.dispatch.webSocket.connectToSDKServer();

				clearInterval(cloudICP.dispatch.auth.vdmtokenRefresh);

				cloudICP.dispatch.auth.vdmtokenRefresh = setInterval(function() {
					var murl = cloudICP.getSdkServerUrl() + "/v1/querylist/" + cloudICP.userInfo[
						"isdn"] + "/vmdsession";
					var majaxCfg = {
						"type": "GET",
						"url": murl,
						"data": null,
						"callback": function(mdata) {}
					}
					cloudICP.util.ajax(majaxCfg);
				}, cloudICP.dispatch.auth.VDM_SESSION_TOKEN_INTERVAL);
			} else if (data["rsp"] == "104") {
				cloudICP.userInfo["session"] = data["session"];
			}
			var checkSDKServerWebSocketIsConnectedFunc = function(callback, data) {
				var count = 4;
				var loginWaitTime = setInterval(function() {
					if (cloudICP.loginFlag) {
						cloudICP.util.log(tabPageId, { "logLevel": "info", "logMsg": 'SDKServer WebSocket is Connected return.' });
						clearInterval(loginWaitTime);
						//清理无效视频相关业务的缓存
						var iResult;
						Object.keys(cloudICP.util.callStatusMgr.windowInfos).forEach(function(keyWindowInfos) {
							iResult = false;
							if (undefined == cloudICP.util.callStatusMgr.windowInfos[keyWindowInfos]["cid"]) { //没有cid
								delete cloudICP.util.callStatusMgr.windowInfos[keyWindowInfos];
								if (cloudICP.util.callStatusMgr.videoMonitorWindowInfo[keyWindowInfos]) {
									delete cloudICP.util.callStatusMgr.videoMonitorWindowInfo[keyWindowInfos];
								}
							} else {
								if ("" == JSON.stringify(cloudICP.util.callStatusMgr
										.videoMediaInfoBuf) || "{}" == JSON.stringify(
										cloudICP.util.callStatusMgr.videoMediaInfoBuf
									)) {
									iResult = true;
								} else {
									Object.keys(cloudICP.util.callStatusMgr
										.videoMediaInfoBuf).forEach(function(key) {
										if (key == cloudICP.util.callStatusMgr
											.windowInfos[keyWindowInfos]["cid"]
										) {
											iResult = true;
											return;
										}
									});
								}
							}
							if (true == iResult) { //业务还没有成功
								delete cloudICP.util.callStatusMgr.windowInfos[keyWindowInfos];
								if (cloudICP.util.callStatusMgr.videoMonitorWindowInfo[keyWindowInfos]) {
									delete cloudICP.util.callStatusMgr.videoMonitorWindowInfo[keyWindowInfos];
								}
							}
						});
						callback(data);
						// 查询麦克风和摄像头信息
						if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
							cloudICP.dispatch.noplugin.getDeciveDetail();
						} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
							sendMsg2Page(0, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.GETDECIVEDETAIL});
                            // webcodecs 可能启用（显式 0，或 ARM 缺省未赋值）时才探测并通知上层
                            if (0 == cloudICP.config["decodeType"] || undefined == cloudICP.config["decodeType"]) {
                                sendMsg2Page(0, MessageType.WORKER_REQUEST, { 'funcId': FUNCID_ENUM.CHECKVIDEODECODESUPPORT});
                            }
						}
						// TODO 免插件查询摄像头信息
						return;
					} else {
						count--;
						cloudICP.util.log(tabPageId, { "logLevel": "info", "logMsg": "SDKServer WebSocket is not Connected, count=" + count.toString() });
						if (count <= 0) {
							clearInterval(loginWaitTime);
							callback(data);
							return;
						}
					}
				}, 1000);
			};
			// 【新增】先投递登录响应，再补发注册结果，避免 KMC 先完成造成乱序
				var originalLoginCallback = param["callback"];
				param["callback"] = function(respData) {
					loginResultSent = true;
					originalLoginCallback(respData);
					if (pendingEncryptResult) {
						var r = pendingEncryptResult;
						pendingEncryptResult = null;
						deliverEncryptResult(r);
					}
				};
				checkSDKServerWebSocketIsConnectedFunc(param["callback"], data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}

/**
 * unifiedLogout() unified logout
 * @param {Object} param {
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Auth.prototype.unifiedLogout = function(param) {
	cloudICP.util.LogInputParam(param);
	cloudICP.util.callStatusMgr.cleanWssflowDemoMap();
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unifiedLogout: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unifiedLogout: callback is not a function"
		});
		return;
	}

	var loginParam = {};
	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "unifiedLogout: User not logged.";
		param["callback"](result);
		return;
	}

	if (cloudICP.userInfo["isUnified"] && !cloudICP.userInfo["isUnified"]) {
		result["desc"] = "logoutFromMDC: User not logged by unifiedLogin.";
		param["callback"](result);
		return;
	}

	var url = cloudICP.getSdkServerUrl() + "/v1/register/" + cloudICP.userInfo["isdn"] + "/unifilogout";
	var logoutParam = {};
	logoutParam["reqId"] = tabPageId;

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(logoutParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "DELETE",
		"url": url,
		"async": false,
		"data": logoutParam,
		"callback": function(data) {
			//如果登出成功，清理用户信息
			delete data["user"]
			delete data["ipccserveripport"]
			if (data["rsp"] == "4012" || data["rsp"] == "4017") {
				data["rsp"] = "0";
				logoutCleanUp();
			}

			param["callback"](data);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
}

/**
 * unifiPasswordChange() change password of user
 * @param {Object} param {
 *  user: ,
 *  newPassword: ,
 *  oldPassword: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Auth.prototype.unifiPasswordChange = function(param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unifiPasswordChange: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "unifiPasswordChange: callback is not a function"
		});
		return;
	}

	var unifiPasswordChangeParam = {};
	var result = {
		"rsp": "-2",
		"desc": ""
	};

	if (!cloudICP.util.checkUserName(param["user"])) {
		result["desc"] = "unifiPasswordChange: user is invalid.";
		param["callback"](result);
		return;
	}

	if (!(param["newPassword"] && param["newPassword"].length >= 1 && param["newPassword"].length <= this
			.MAX_PASSWORD_LENGTH)) {
		result["desc"] = "unifiPasswordChange: newPassword is invalid";
		param["callback"](result);
		return;
	}

	if (!(param["oldPassword"] && param["oldPassword"].length >= 1 && param["oldPassword"].length <= this
			.MAX_PASSWORD_LENGTH)) {
		result["desc"] = "unifiPasswordChange: oldPassword is invalid";
		param["callback"](result);
		return;
	}

	unifiPasswordChangeParam["newPassword"] = param["newPassword"];
	unifiPasswordChangeParam["oldPassword"] = param["oldPassword"];
	unifiPasswordChangeParam["reqId"] = tabPageId;

	var url = cloudICP.getSdkServerUrl() + "/v1/register/" + param["user"] + "/unifipassword";

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(unifiPasswordChangeParam);
		cloudICP.util.serverLogger("info", logContent);
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"async": false,
		"data": unifiPasswordChangeParam,
		"callback": function(data) {
			delete data["externs"];
			delete data["isdn"];
			delete data["method"];
			delete data["user"];
			param["callback"](data);
		}
	}

	cloudICP.util.ajax(ajaxCfg);
}


ICPSDK_Dispatch_Auth.prototype.GetLoginStatus = function (param) {
	cloudICP.util.LogInputParam(param);
	var result = {
		"rsp": "0",
		"loginStatus":"1",
		"session":""
	};
	if (param["value"] != undefined) {
		param = param.value;
	}
	result["loginStatus"] = Boolean(cloudICP.userInfo["isUnified"])?"0":"1";
	if (undefined != cloudICP.userInfo["session"]){
		result["session"] = cloudICP.userInfo["session"];
	}
	param["callback"](result);
}

/**
 * 发送心跳
 */
function sendHeartbeat() {
	if (!cloudICP.userInfo["isdn"]) {
		cloudICP.util.log(0, {
			"logLevel": "error",
			"logMsg": "sendHeartbeat: User not logged."
		});
		return;
	}
	var url = cloudICP.getSdkServerUrl() + "/v1/heartbeat/" + cloudICP.userInfo["isdn"];

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + "sendHeartbeat";
		cloudICP.util.serverLogger("info", logContent);
	}
	
	if (cloudICP.config.websocketLinkCheckEnable) {
		var curTime = cloudICP.util.getCurrentDate();
		cloudICP.dispatch.webSocket.websocketHeartbeatNoResponseCount++;
		if (cloudICP.dispatch.webSocket.websocketHeartbeatNoResponseCount > cloudICP.dispatch.auth.WEBSOCKET_HEART_TIMEOUT_COUNT) {
			cloudICP.util.log(0, {
				"logLevel": "error",
				"logMsg": "[INFO][" + curTime + "] sendHeartbeat, websocket from jssdk to DS is disconnected."
			});
			cloudICP.dispatch.webSocket.connectToSDKServer();
		} else {
			var request = {
				cmd: 'heartbeat',
				isdn: cloudICP.userInfo.isdn
			}
			cloudICP.dispatch.webSocket.sendAuthToSDKServer(request);
		}
	}

	var ajaxCfg = {
		"type": "POST",
		"url": url,
		"callback": function(data) {
			if (data["rsp"] == "0") {
				cloudICP.dispatch.auth.errorHeartNumber = 0;
			} else if (data["rsp"] == "10000") {
				//鉴权失败
				cloudICP.userInfo["isdn"] = "";
				cloudICP.userInfo["session"] = "";
				cloudICP.util.log(0, {
					"logLevel": "error",
					"logMsg": "sendHeartbeat: send failed. the data is " + JSON.stringify(data)
				});

				logoutCleanUp();

				var event = {};
				event["eventName"] = "OnDisConnection";
				event["moduleType"] = "5";
				cloudICP.dispatch.event.EVENT_LIST["ModuleNotify"]["OnDisConnection"].event = event;
				sendEvent2Page(0, cloudICP.dispatch.event.EVENT_LIST["ModuleNotify"]["OnDisConnection"]);
				return;
			} else if (data["rsp"] == "-1"){
                logoutCleanUp();
                var event = {};
				event["eventName"] = "OnDisConnection";
				event["moduleType"] = "3";
                cloudICP.dispatch.event.EVENT_LIST["ModuleNotify"]["OnDisConnection"].event = event;
				sendEvent2Page(0, cloudICP.dispatch.event.EVENT_LIST["ModuleNotify"]["OnDisConnection"]);
            }
            else {
				cloudICP.dispatch.auth.errorHeartNumber++;
				cloudICP.util.log(0, {
					"logLevel": "error",
					"logMsg": "sendHeartbeat: send failed. the data is " + JSON.stringify(data)
				});
			}
			if (cloudICP.dispatch.auth.errorHeartNumber > cloudICP.dispatch.auth.USER_SEND_HEART_MAX_TRY) {
				logoutCleanUp();

				var event = {};
				event["eventName"] = "OnDisConnection";
				event["moduleType"] = "5";
				cloudICP.dispatch.event.EVENT_LIST["ModuleNotify"]["OnDisConnection"].event = event;
				sendEvent2Page(0, cloudICP.dispatch.event.EVENT_LIST["ModuleNotify"]["OnDisConnection"]);
				return;
			}
			cloudICP.dispatch.auth.sendHeartbeatTimeOutId = setTimeout(function() {
				sendHeartbeat();
			}, cloudICP.dispatch.auth.USER_SEND_HEART_INTERVAL);
		}
	}
	cloudICP.util.ajax(ajaxCfg);
};

async function downloadFile(url, result) {
	try {
		const response = await fetch(url);
		if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
		
		const blob = await response.blob();
		const blobUrl = URL.createObjectURL(blob);
		
		const a = document.createElement('a');
		a.href = blobUrl;
		a.download = url.split('/').pop();
		document.body.appendChild(a);
		a.click();
		
		// 清理内存
		URL.revokeObjectURL(blobUrl);
		document.body.removeChild(a);
		result.rsp = "0";
		result.desc = 'success';
	} catch (error) {
		result.rsp = "-3";
		result.desc = 'failure: ' + error;
	}
}

/**
 * configSdkserverDNS() configure sdkserver local dns
 * @param {Object} param {
 *  mdcip: ,
 *  callback: ,
 * }
 */
ICPSDK_Dispatch_Auth.prototype.configSdkserverDNS = function(param) {	
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}
    var result = {
        "rsp": "0",
        "desc": "success"
	};
	
	if (undefined == param) {
		console.error('configSdkserverDNS: param is not invalid.');
        result["rsp"] = "-2";
		result["desc"] = "configSdkserverDNS: param is not invalid.";
		param["callback"](result);
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		console.error('configSdkserverDNS: callback is not a function.');
        result["rsp"] = "-2";
		result["desc"] = "configSdkserverDNS: callback is not a function.";
		param["callback"](result);
		return;
	}

	if (!cloudICP.util.checkIp(param["mdcip"])) {
        result["rsp"] = "-2";
		result["desc"] = "configSdkserverDNS: param'mdcip is invalid";
		param["callback"](result);
		return;
	}

    var url = "";
    var loginUser = Date.now();
    var strUrl = "";
    if (!param["checkDNS"]) { // 如果不是判断是否dns是否已经配置并且是正确的，而是下载请求
        strUrl = "http://" + param["mdcip"] + ":8002/sdkserver/v1/nocertrequest/" + loginUser + "/getSdkserverLocalDNS?mdcip="
         + param["mdcip"] + "&checkDNS=false" + "&systemType=" + cloudICP.config.systemType;
        const strTempUrl = strUrl.replace("https://", "http://");
        url = strTempUrl.replace("8002", "8001");
    } else { // 判断本地sdkserver的DNS是否正确使用域名发送请求
        strUrl = cloudICP.getSdkServerUrl() + "/v1/nocertrequest/" + loginUser + "/getSdkserverLocalDNS?mdcip="
         + param["mdcip"] + "&checkDNS=true" + "&systemType=" + cloudICP.config.systemType;
        url = strUrl;
    }

    var loginParam = { "loginUser": loginUser.toString()};

	if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
		let logContent = url + " " + JSON.stringify(loginParam);
		cloudICP.util.serverLogger("info", logContent);
	}

    var ajaxCfg = {
        "type": "GET",
        "url": url,
        "async": true,
        "data": loginParam,
        "callback": function(data) {
            if (data["rsp"] == "-1") { // https请求发送失败，需要bat脚本重新配置sdkserver本地DNS，如果是网络问题，暂且统一重新配置。
                result.desc = 'The https request for the "' + url + '" failed.';
                result.rsp = "-1";
                param["callback"](result);
            } else if ("-6" == data["rsp"]) {
                result["rsp"] = data["rsp"];
                var strDownloadUrl = "http://" + param["mdcip"] + ":8009/" + data.downloadId + "_confSdkDNS.exe";
                if (cloudICP.config.systemType.includes('arm')) {
                    strDownloadUrl = "http://" + param["mdcip"] + ":8009/" + data.downloadId + "_installcertsdns_arm64.deb";
                } else if (cloudICP.config.systemType.includes('amd')) {
                    strDownloadUrl = "http://" + param["mdcip"] + ":8009/" + data.downloadId + "_installcertsdns_amd64.deb";
                }
                if (!!data["downloadId"]) {
                    result["downloadUrl"] = strDownloadUrl;	
                    if (param["isDownload"]) {
                        downloadFile(strDownloadUrl, result);	
                    }	
                }
                result["desc"] = "configSdkserverDNS: Failed to obtain real-time mdcip value.";				
                param["callback"](result);			
            } else if (data["rsp"] == "0") {
                if (!param["checkDNS"]) { // 如果不是判断是否dns是否已经配置并且是正确的，而是下载请求
                    var strDownloadUrl = "http://" + param["mdcip"] + ":8009/" + data.downloadId + "_confSdkDNS.exe";
                    // var strDownloadUrl = "https://" + param["mdcip"] + ":8010/" + data.downloadId + "_confSdkDNS.exe";
                    if (cloudICP.config.systemType.includes('arm')) {
                        strDownloadUrl = "http://" + param["mdcip"] + ":8009/" + data.downloadId + "_installcertsdns_arm64.deb";
                    } else if (cloudICP.config.systemType.includes('amd')) {
						strDownloadUrl = "http://" + param["mdcip"] + ":8009/" + data.downloadId + "_installcertsdns_amd64.deb";
					}
                    result.desc = "link is downloading...";
                    result["downloadUrl"] = strDownloadUrl;	
                    param["callback"](result);	
                    if (param["isDownload"]) {
                        downloadFile(strDownloadUrl, result);	
                    }		
                } else { // 如果是判断dns是否正确
                    if (data.mdcip.includes(param["mdcip"])) {
                        result["desc"] = "The local DNS of the SDK server has been configured successfully. You do not need to download the intall.exe again to reconfigure it.";
                        param["callback"](result);
                    } else { // 需要下载脚本更新dns，因为mdcip地址与目标环境不匹配
                        result.desc = "The domain name address of the local SDK server is inconsistent with the MDCIP address of the target environment server.";
                        result.rsp = "-1";
                        param["callback"](result);
                    }
                }
            } else {
                result["rsp"] = "-7";
                result["desc"] = "configSdkserverDNS: get download url of confSdkDNS.exe failure.";
                if (cloudICP.config.systemType.includes('arm')) {
                    result["desc"] = "configSdkserverDNS: get download url of installcertsdns_arm64.deb failure.";
                } else if (cloudICP.config.systemType.includes('amd')) {
                    result["desc"] = "configSdkserverDNS: get download url of installcertsdns_amd64.deb failure.";
                }
                param["callback"](result);
            }
        }
	}
	
	cloudICP.util.ajax(ajaxCfg);	
};

function logoutCleanUp() {
	var isdn = cloudICP.userInfo["isdn"];   // 缓存，用于 KMC 停止/去初始化参数（下方会删除 userInfo.isdn）
	delete cloudICP.userInfo["isdn"];
	cloudICP.userInfo["session"] = "";
	delete cloudICP.userInfo["isUnified"];
	delete cloudICP.userInfo["encryptType"];              // 【新增】清理加密类型缓存
	delete cloudICP.userInfo["encryptRegisterResult"];    // 【新增】清理注册结果缓存
	clearTimeout(cloudICP.dispatch.auth.sendHeartbeatTimeOutId);
	clearInterval(cloudICP.dispatch.auth.vdmtokenRefresh);

	// === E2EE: 登出时停止密钥材料下载 + 去初始化 KMC（与登录时 init/downloadKeyMaterial 配对）===
	// 加密（及 KMC 密钥材料下载）仅在【插件模式】下启用：免插件模式(isPluginfreeUser=true)
	// 在初始化阶段已被强制降级 encryptType=""，不会创建 kmcClient，也不会启动下载；
	// 故此处显式以 isPluginfreeUser !== true 门控，与「加密仅插件模式可用」的范围严格一致。
	// 若不停止，MSP 端会持续下载并堆积密钥材料，且存在密钥泄漏风险。
	// 注意：必须调用 finalize() 将 kmcInited 复位为 false，否则下次登录时 JS 侧仍认为已初始化，
	//       会跳过 kmc_init 直接下载，而 MSP 侧 g_kmcInited 可能已丢失（如 WebSocket 重连），
	//       导致下载返回 "KMC not initialized"。（MSP OnKmcFinalize 在未初始化时亦安全返回 success）
	if (cloudICP.config.isPluginfreeUser !== true && cloudICP.config.encryptType === "E2EE" && cloudICP.kmcClient && cloudICP.kmcClient.kmcInited) {
		var kmcClient = cloudICP.kmcClient;
		// 1) 停止 MSP 侧密钥材料下载（带 userUri，避免空 param 导致停止失败）
		kmcClient.stopDownloadKeyMaterial("tel:" + (isdn || "")).catch(function(err) {
			cloudICP.util.log(undefined, {
				"logLevel": "warn",
				"logMsg": "KMC stopDownloadKeyMaterial failed: " + err.message
			});
		});
		// 2) 去初始化 KMC SDK 并复位 kmcInited，确保下次登录重新 kmc_init
		kmcClient.finalize().catch(function(err) {
			cloudICP.util.log(undefined, {
				"logLevel": "warn",
				"logMsg": "KMC finalize failed: " + err.message
			});
		});
	}

	var callStatusMgr = cloudICP.util.callStatusMgr;

	if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
		// TODO 停止所有振铃
		ringingList.forEach(item => {
			cloudICP.noplugin.closeRingtone(item.cid);
		})
		// 删除所有ws连接
		_mediaWssMap.forEach((value, key) => {
			value["connect"].close();
		});
	} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
		sendMsg2Page(0, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.STOPALLRINGANDCLOSECONNECTIONS});
	} else {
		if (cloudICP.dispatch.webSocket.isMSPConflicted != true) {
			// 停止振铃音
			var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}}".format(
				parseInt(callStatusMgr.callingCid)
			);
	
			cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
	
			// 删除所有振铃
			var param = "{\"description\":\"msp_clean_tone\", \"cmd\": 131076}";
	
			cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
	
			// 删除所有通道
			var param = "{\"description\":\"msp_clean_channel\", \"cmd\": 65550}";
	
			cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
		} else {
			cloudICP.dispatch.webSocket.isMSPConflicted = false;
		}
	}

	callStatusMgr.cleanUp();
	cloudICP.dispatch.conf.chairName = "chairman";
	cloudICP.dispatch.gis.subList = [];
	cloudICP.dispatch.device.isDTMFDone = true;

	cloudICP.dispatch.group.current_groupcall_num = 0;
	cloudICP.dispatch.group.isCurrentPtt = {
		"grpid": "-1",
		"isPtt": false
	};

	cloudICP.dispatch.video.currentVideoAbility = 0;
};
