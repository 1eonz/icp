/* eslint-disable no-undef */

/**
 * KMC SDK 客户端封装
 * 通过 WebSocket 消息通道与 MSP 中的 KMC SDK（kmcsdk.dll）交互
 *
 * KMC 命令号定义（高16位=0x0001 MspServiceFlag，与媒体通道同通道按 description="kmc_command" 路由）：
 *   【重要】原 0x10001~0x1000B 与媒体命令表（MEDIA_CMD_* 与 DEVICE_CMD_* 占低16位 0~0x1D）低位重叠，
 *   导致 JS 响应路由 _mediaSdkRspFuncs 以 rsp(=cmd) 为 key 时 KMC 响应与媒体通道响应互相覆盖。
 *   现统一迁移至低16位 0x0080 起的专用区间，彻底避开媒体命令表。
 *   0x10080 kmc_init           初始化 KMC SDK
 *   0x10081 kmc_finalize       去初始化 KMC SDK
 *   0x10082 kmc_start_download 启动密钥材料下载
 *   0x10083 kmc_stop_download  停止密钥材料下载
 *   0x10084 kmc_create_session 创建加解密会话
 *   0x10085 kmc_release_session 释放加解密会话
 *   0x10086 kmc_get_mikey      获取 MIKEY
 *   0x10089 kmc_cert_refresh   证书刷新轮询开关
 *   0x1008A kmc_set_gmk        存储群组 GMK
 */

function ICPSDK_KmcClient() {
    this.kmcInited = false;
    // KMS 连接参数（kmsIP/kmsPort）由 JSSDK 从 config.encryptServer（https://ip:port）解析后传入 MSP
    // onlineMode 和 cipherType 由 MSP 端从 MSP_Config.ini 读取并管理
    // JS SDK 不存储、不传递 onlineMode/cipherType 等 ini 配置参数

    this.sessionMap = {};        // sessionId → sessionInfo 映射
    this.pendingRequests = {};   // cmd → {resolve, reject} Promise 映射（用于 kmc_init 等单次操作）
    this.reqIdCounter = 0;       // 请求ID计数器
    this.kmcInitStub = false;    // 打桩测试开关：为 true 时即便 kmc_init 返回失败也视为成功，用于绕过 KMC 初始化验证后续流程
}

/**
 * 发送 KMC 命令到 MSP 并返回 Promise
 * @param {number} cmd - KMC 命令号（如 0x10084）
 * @param {object} param - 命令参数
 * @param {string} reqId - 请求ID（可选，默认自动生成）
 * @returns {Promise<object>} MSP 响应中的 data 字段
 */
ICPSDK_KmcClient.prototype.sendKmcCommand = function(cmd, param, reqId) {
    var self = this;
    reqId = reqId || ("kmc_" + (++this.reqIdCounter));

    return new Promise(function(resolve, reject) {
        var msg = {
            "description": "kmc_command",
            "cmd": cmd,
            "param": param || {},
            "reqId": reqId
        };

        // 设置超时定时器（30秒）
        var timeoutId = setTimeout(function() {
            delete cloudICP.dispatch.webSocket._mediaSdkRspFuncs[cmd + ""];
            reject(new Error("KMC command timeout: 0x" + cmd.toString(16)));
        }, 30000);

        // 注册响应回调（使用 cmd 数值字符串作为 key）
        cloudICP.dispatch.webSocket._mediaSdkRspFuncs[cmd + ""] = function(data) {
            clearTimeout(timeoutId);
            if (data["success"]) {
                resolve(data["data"]);
            } else {
                reject(new Error(data["errorMessage"] || "KMC command failed: 0x" + cmd.toString(16)));
            }
        };

        // 发送到 MSP 媒体服务 WebSocket 通道
        cloudICP.dispatch.webSocket.sendDataToMediaSDK(msg, true);
    });
};

/**
 * 初始化 KMC SDK
 * KMS 连接参数（kmsIP/kmsPort）由 JSSDK 从 config.encryptServer（https://ip:port）解析后传入 MSP
 * onlineMode 和 cipherType 由 MSP 从 MSP_Config.ini 读取
 * @param {string} encryptServer - 加密服务器URL，格式: https://ip:port
 * @returns {Promise<object>}
 */
ICPSDK_KmcClient.prototype.init = function(encryptServer) {
    var self = this;

    // 从加密服务器 URL（https://ip:port）解析 IP 和端口
    var kmsIP = "";
    var kmsPort = 8026;
    if (encryptServer) {
        // 放宽匹配：主机部分支持 IPv4 或域名
        var match = encryptServer.match(/^https:\/\/([a-zA-Z0-9.\-]+):(\d+)$/);
        if (match) {
            kmsIP = match[1];
            kmsPort = parseInt(match[2], 10);
        }
    }

    return this.sendKmcCommand(0x10080, {
        "teeType": 0,               // 0=不支持TEE
        "teeSwitch": false,          // 是否启用TEE
        "kmsIP": kmsIP,             // KMS 服务器 IP（从 encryptServer 解析）
        "kmsPort": kmsPort          // KMS 服务器端口（从 encryptServer 解析）
    }).then(function(result) {
        self.kmcInited = true;
        cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "KMC SDK inited successfully, kmsIP=" + kmsIP + ":" + kmsPort });
        return result;
    }).catch(function(err) {
        if (self.kmcInitStub) {
            // 打桩测试：kmc_init 返回失败时也视为成功，便于验证后续流程
            self.kmcInited = true;
            cloudICP.util.log(undefined, { "logLevel": "warn", "logMsg": "KMC SDK init stubbed as success (kmcInitStub=true), ignore error: " + err.message });
            return { "stub": true };
        }
        cloudICP.util.log(undefined, { "logLevel": "error", "logMsg": "KMC SDK init failed: " + err.message });
        throw err;
    });
};

/**
 * 去初始化 KMC SDK
 * @returns {Promise<void>}
 */
ICPSDK_KmcClient.prototype.finalize = function() {
    var self = this;
    // 登出意图即为去初始化：先【同步】复位 JS 侧缓存，确保即便 MSP 不可达（登出时连接已断）
    // 导致 sendKmcCommand(0x10081) 失败/超时、其 .then 不执行，下次登录仍会因 kmcInited===false
    // 重新 kmc_init，而非跳过 init 直接下载（否则若 MSP 侧 g_kmcInited 已丢失会返回 "KMC not initialized"，
    // 只能靠下载重试路径补救）。登出本就是单向拆除，JS 缓存应立即反映为未初始化。
    self.kmcInited = false;
    self.sessionMap = {};
    return this.sendKmcCommand(0x10081, {}).then(function() {
        cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "KMC SDK finalized" });
    }).catch(function(err) {
        cloudICP.util.log(undefined, { "logLevel": "error", "logMsg": "KMC SDK finalize failed: " + err.message });
        throw err;
    });
};

/**
 * 启动密钥材料下载（通常在 unifiedLogin 成功后调用）
 * kmsUri/kmsIP/kmsPort 由 MSP 端从 kmc_init 缓存的 KMS 连接参数自动填充，JS SDK 无需传递
 * @param {object} params - 下载参数
 * @param {string} params.userUri - 用户 URI，如 "tel:2241003"
 * @param {string} params.token - 认证 token
 * @param {string} [params.password] - 用户密码（与 token 二选一）
 * @param {string} [params.clientID] - MCX client ID
 * @param {string} [params.deviceID] - 终端标识（MSP 原样透传，来源待确认时可传空）
 * @returns {Promise<object>}
 */
ICPSDK_KmcClient.prototype.startDownloadKeyMaterial = function(params) {
    var self = this;

    // kmsUri/kmsIP/kmsPort 由 MSP 端从 kmc_init 缓存的 KMS 连接参数自动填充，JS SDK 不传递
    var downloadParam = {
        "userUri": params["userUri"] || "",
        "token": params["token"] || "",
        "password": params["password"] || "",
        "clientID": params["clientID"] || params["userUri"] || "",
        "deviceID": params["deviceID"] || ""
    };

    // kmc_init 由 unifiedLogin 登录成功分支统一触发（见 ICPSDK_Auth.js 的 ensureKmcInited），此处直接发送下载命令即可；
    // 【严禁重试】下载失败（含 "not initialized"、超时等任何错误）一律仅记日志、向上抛出，调用方不得再次 kmc_init 后重试下载：
    // KMC SDK 的 StartDownloadKeyMaterial 会启动后台 detached 周期线程，二次启动下载活动会与该线程并发使用 SDK 单例
    // curl handle（违反 libcurl 线程安全约束），导致原生层崩溃并拖垮 msp_s。密钥后续刷新依赖 SDK 后台周期线程，无需重试。
    return self.sendKmcCommand(0x10082, downloadParam).then(function(result) {
        cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "KMC key material download started" });
        return result;
    }).catch(function(err) {
        cloudICP.util.log(undefined, { "logLevel": "error", "logMsg": "KMC key material download failed: " + err.message });
        throw err;
    });
};

/**
 * 停止密钥材料下载
 * @param {string} [userUri] - 用户 URI，如 "tel:2241003"，用于 MSP 定位需停止的下载活动；缺省为空
 * @returns {Promise<void>}
 */
ICPSDK_KmcClient.prototype.stopDownloadKeyMaterial = function(userUri) {
    return this.sendKmcCommand(0x10083, { "userUri": userUri || "" });
};

/**
 * 创建加解密会话
 * kmsUri 由 MSP 端从 kmc_init 缓存的 KMS 连接参数自动填充，JS SDK 无需传递
 * @param {object} params - 会话参数
 * @param {string} params.userUri - 用户 URI，如 "tel:2241003"
 * @param {number} params.type - SessionType: 0=PTT(语音), 1=VIDEO, 2=DATA, 3=GIS
 * @param {number} params.scopeType - ScopeType: 0=P2P, 1=GROUP
 * @param {object} [params.p2pInfo] - P2P 会话信息（iKmsUri/rKmsUri 由 MSP 端自行填充）
 * @param {string} params.p2pInfo.initiatorUri - 主叫 URI
 * @param {string} params.p2pInfo.receiverUri - 被叫 URI
 * @param {object} [params.groupInfo] - 群组会话信息（scopeType=GROUP 时）
 * @param {string} [params.mikey] - 接收方传入收到的 mikey（发起方为空）
 * @param {number} [params.ssrcv] - 音视频 SSRC
 * @param {string} [params.reqId] - 请求ID
 * @returns {Promise<SessionResult>} {sessionId, iKmsUri, rKmsUri, partialEncrypt}
 */
ICPSDK_KmcClient.prototype.createSession = function(params) {
    var self = this;
    // kmsUri 由 MSP 端从 kmc_init 缓存的 KMS 连接参数自动填充，JS SDK 不传递
    var createParam = {
        "userUri": params["userUri"] || "",
        "type": params["type"] || 0,
        "scopeType": params["scopeType"] || 0,
        "p2pInfo": params["p2pInfo"] || null,
        "groupInfo": params["groupInfo"] || null,
        "mikey": params["mikey"] || "",
        "ssrcv": params["ssrcv"] || 0
    };

    return this.sendKmcCommand(0x10084, createParam, params["reqId"]).then(function(sessionResult) {
        // 保存会话信息
        self.sessionMap[sessionResult["sessionId"]] = {
            "userUri": createParam["userUri"],
            "type": createParam["type"],
            "scopeType": createParam["scopeType"],
            "iKmsUri": sessionResult["iKmsUri"],
            "rKmsUri": sessionResult["rKmsUri"],
            "partialEncrypt": sessionResult["partialEncrypt"]
        };
        cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "KMC session created: sessionId=" + sessionResult["sessionId"] });
        return sessionResult;
    }).catch(function(err) {
        cloudICP.util.log(undefined, { "logLevel": "error", "logMsg": "KMC createSession failed: " + err.message });
        throw err;
    });
};

/**
 * 获取 MIKEY（发起方获取用于写入 SDP）
 * @param {number} sessionId - CreateSession 返回的 sessionId
 * @returns {Promise<MikeyPair>} {mikey, mikey2}
 */
ICPSDK_KmcClient.prototype.getMikey = function(sessionId) {
    return this.sendKmcCommand(0x10086, {
        "sessionId": sessionId
    }).then(function(mikeyPair) {
        cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "KMC getMikey success: sessionId=" + sessionId });
        return mikeyPair;  // {mikey: "AQAFgM0...", mikey2: ""}
    }).catch(function(err) {
        cloudICP.util.log(undefined, { "logLevel": "error", "logMsg": "KMC getMikey failed: sessionId=" + sessionId + ", err=" + err.message });
        throw err;
    });
};

/**
 * 释放加解密会话
 * @param {number} sessionId - 要释放的会话 ID
 * @returns {Promise<void>}
 */
ICPSDK_KmcClient.prototype.releaseSession = function(sessionId) {
    var self = this;
    var sessionInfo = self.sessionMap[sessionId] || {};
    return this.sendKmcCommand(0x10085, {
        "sessionId": sessionId,
        "userUri": sessionInfo["userUri"] || ""
    }).then(function() {
        delete self.sessionMap[sessionId];
        cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "KMC session released: sessionId=" + sessionId });
    }).catch(function(err) {
        cloudICP.util.log(undefined, { "logLevel": "warn", "logMsg": "KMC releaseSession failed: sessionId=" + sessionId + ", err=" + err.message });
        // 释放失败也清理本地映射
        delete self.sessionMap[sessionId];
        throw err;
    });
};

/**
 * 证书刷新轮询开关
 * @param {boolean} enable - true=开启轮询, false=停止轮询
 * @param {string} [userUri] - 用户 URI，如 "tel:2241003"，缺省取当前登录号码
 * @param {number} [certUpdatePeriod] - 证书刷新周期（分钟），最小值15，默认15
 * @returns {Promise<void>}
 */
ICPSDK_KmcClient.prototype.certRefreshToggle = function(enable, userUri, certUpdatePeriod) {
    var certParam = {
        "enable": enable === true,
        "userUri": userUri || ("tel:" + (cloudICP.userInfo ? cloudICP.userInfo["isdn"] : "")),
        "certUpdatePeriod": certUpdatePeriod || 15
    };
    return this.sendKmcCommand(0x10089, certParam);
};

/**
 * 存储群组 GMK
 * @param {Array} gmkList - GMK 列表
 * @returns {Promise<void>}
 */
ICPSDK_KmcClient.prototype.setGmk = function(gmkList) {
    return this.sendKmcCommand(0x1008A, {
        "gmkList": gmkList || []
    });
};

/**
 * 获取会话信息
 * @param {number} sessionId - 会话 ID
 * @returns {object|null} 会话信息
 */
ICPSDK_KmcClient.prototype.getSessionInfo = function(sessionId) {
    return this.sessionMap[sessionId] || null;
};

/**
 * 释放所有会话（通常在退出登录或页面卸载时调用）
 * @returns {Promise<void>}
 */
ICPSDK_KmcClient.prototype.releaseAllSessions = function() {
    var self = this;
    var sessionIds = Object.keys(this.sessionMap);
    if (sessionIds.length === 0) {
        return Promise.resolve();
    }

    var releasePromises = sessionIds.map(function(sid) {
        return self.releaseSession(parseInt(sid)).catch(function() {
            // 单个释放失败不阻塞其他
        });
    });

    return Promise.all(releasePromises).then(function() {
        self.sessionMap = {};
        cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "All KMC sessions released" });
    });
};
