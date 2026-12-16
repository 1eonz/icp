/* eslint-disable no-undef */

/**
 * E2EE 加密参数校验模块
 * 提供 encryptType / encryptServer / mikey 等加密相关参数的校验函数
 * 在 ICPSDK.js 构造函数和点呼接口（dial/dialVideo）中调用
 */
function ICPSDK_Validator() {}

/**
 * 验证 encryptType 参数
 * @param {string} encryptType - 加密类型
 * @returns {{valid: boolean, value?: string, error?: string}}
 */
ICPSDK_Validator.prototype.validateEncryptType = function(encryptType) {
	var VALID_TYPES = ["E2EE", "SRTP", ""];

	// 未传递或为null，使用默认值
	if (encryptType === undefined || encryptType === null) {
		return { valid: true, value: "" };
	}

	// 类型检查
	if (typeof encryptType !== "string") {
		return {
			valid: false,
			error: "Invalid encryptType type: expected string, got " + typeof encryptType
		};
	}

	// 枚举值检查
	if (VALID_TYPES.indexOf(encryptType) === -1) {
		return {
			valid: false,
			error: 'Invalid encryptType "' + encryptType + '", must be one of ["E2EE", "SRTP", ""]'
		};
	}

	return { valid: true, value: encryptType };
};

/**
 * 验证 encryptServer 参数
 * @param {string} encryptServer - 加密服务器URL
 * @param {string} encryptType - 加密类型（预留，当前未使用）
 * @returns {{valid: boolean, value?: string, error?: string}}
 */
ICPSDK_Validator.prototype.validateEncryptServer = function(encryptServer, encryptType) {
	// 空值直接返回
	if (!encryptServer || encryptServer.trim() === "") {
		return { valid: true, value: encryptServer || "" };
	}

	// 类型检查
	if (typeof encryptServer !== "string") {
		return {
			valid: false,
			error: "Invalid encryptServer type: expected string, got " + typeof encryptServer
		};
	}

	// 格式验证：https://ip:port 或 https://domain:port（放宽支持域名）
	var urlPattern = /^https:\/\/([a-zA-Z0-9.\-]+):(\d+)$/;
	var match = encryptServer.match(urlPattern);

	if (!match) {
		return {
			valid: false,
			error: "Invalid encryptServer URL format: " + encryptServer + ", expected: https://ip:port or https://domain:port"
		};
	}

	// 校验主机：IPv4 或合法域名均可
	var host = match[1];
	if (!this._isValidIPv4(host) && !this._isValidDomain(host)) {
		return { valid: false, error: "Invalid host in encryptServer: " + host + ", expected IPv4 or domain name" };
	}

	// 验证端口
	var port = parseInt(match[2], 10);
	if (port < 1 || port > 65535) {
		return {
			valid: false,
			error: "Invalid port in encryptServer: " + port + ", must be between 1 and 65535"
		};
	}

	return { valid: true, value: encryptServer };
};

/**
 * 验证 IPv4 地址合法性（辅助函数）
 * @param {string} ip - IP 地址字符串
 * @returns {boolean}
 */
ICPSDK_Validator.prototype._isValidIPv4 = function(ip) {
	var parts = ip.split(".");
	if (parts.length !== 4) return false;
	for (var i = 0; i < 4; i++) {
		var num = parseInt(parts[i], 10);
		if (isNaN(num) || num < 0 || num > 255) return false;
		// 检查前导零（如 "01"）
		if (parts[i].length > 1 && parts[i][0] === "0") return false;
	}
	return true;
};

/**
 * 验证域名合法性（辅助函数）
 * 允许点分隔标签（字母数字或连字符），末级至少 2 个字母；整体需含字母以区别于纯 IPv4
 * @param {string} host - 域名字符串
 * @returns {boolean}
 */
ICPSDK_Validator.prototype._isValidDomain = function(host) {
	if (typeof host !== "string" || host.length === 0 || host.length > 253) return false;
	var domainPattern = /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;
	if (!domainPattern.test(host)) return false;
	if (!/[a-zA-Z]/.test(host)) return false; // 必须含字母，避免与纯 IPv4 误判
	return true;
};

/**
 * 验证 mikey 参数
 * 校验时机：从 MSP 端 KMC 获取 mikey 后（事件回调中），点呼接口无需传入
 * @param {string} mikey - 密钥材料字符串
 * @param {string} encryptType - 加密类型
 * @returns {{valid: boolean, value?: string, error?: string}}
 */
ICPSDK_Validator.prototype.validateMikey = function(mikey, encryptType) {
	// 非E2EE加密，mikey 直接返回
	if (encryptType !== "E2EE") {
		return { valid: true, value: mikey || null };
	}

	// E2EE 场景：mikey 由 MSP 创建后返回，必填且必须为字符串
	if (!mikey || (typeof mikey === "string" && mikey.trim() === "")) {
		return {
			valid: false,
			error: "mikey is required when encryptType is E2EE (MSP should provide it)"
		};
	}

	// 类型检查
	if (typeof mikey !== "string") {
		return {
			valid: false,
			error: "Invalid mikey type: expected string, got " + typeof mikey
		};
	}

	return { valid: true, value: mikey };
};

/**
 * 综合校验：ICPSDK 初始化参数中的加密配置
 * 包含 isPluginfreeUser 前置检查和 encryptType/encryptServer 校验
 * @param {object} config - ICPSDK 构造函数配置对象
 * @returns {{valid: boolean, errors?: string[]}}
 */
ICPSDK_Validator.prototype.validateInitEncryptParams = function(config) {
	var errors = [];

	// 0. 免插件模式前置检查（最优先）
	if (config["isPluginfreeUser"] === true) {
		if (config["encryptType"] === "E2EE" || config["encryptType"] === "SRTP") {
			errors.push("isPluginfreeUser=true, " + config["encryptType"] +
				" not supported in plugin-free mode (WARN: fallback to unencrypted)");
		}
		config["encryptType"] = "";
		config["encryptServer"] = "";
		return {
			valid: true,  // 不阻塞初始化，仅降级
			errors: errors.length > 0 ? errors : undefined
		};
	}

	// 1. encryptType 校验
	var encryptTypeResult = this.validateEncryptType(config["encryptType"]);
	if (!encryptTypeResult.valid) {
		errors.push(encryptTypeResult.error);
	}
	config["encryptType"] = encryptTypeResult.value;

	// 2. encryptServer 格式校验
	var encryptServerResult = this.validateEncryptServer(
		config["encryptServer"], config["encryptType"]
	);
	if (!encryptServerResult.valid) {
		errors.push(encryptServerResult.error);
	}
	config["encryptServer"] = encryptServerResult.value;

	return {
		valid: errors.length === 0,
		errors: errors.length > 0 ? errors : undefined
	};
};

/**
 * 综合校验：点呼参数中的加密字段
 * @param {object} param - 点呼参数（voice.dial / video.dialVideo）
 * @param {string} encryptType - 从 ICPSDK config 中获取
 * @returns {{valid: boolean, errors?: string[]}}
 */
ICPSDK_Validator.prototype.validateDialEncryptParams = function(param, encryptType) {
	var errors = [];
	var mikeyResult = this.validateMikey(param["mikey"], encryptType);
	if (!mikeyResult.valid) {
		errors.push(mikeyResult.error);
	}
	param["mikey"] = mikeyResult.value;

	return {
		valid: errors.length === 0,
		errors: errors.length > 0 ? errors : undefined
	};
};
