function ICPSDK_Dispatch_Ai() {
	;
};


/**
 * 文本摘要接口
 * @param {Object} param {
 *  State: string,  		// Start：开始文本摘要 Stop：停止文本摘要
 *  Content: string,		// 当State为Start时必选，供AI进行处理的文本
 *  ConversationId: string, // 当需基于上一次摘要基础上继续追加时携带
 *  TaskID: string, 		// 当State为Stop时必选，指定中断对应的AI处理任务
 *  callback: function 		// 结果回调
 * }
 */
ICPSDK_Dispatch_Ai.prototype.getAbstract = function(param) {
    cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
 
    if (param["value"] != undefined) {
        param = param.value;
    }
 
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "getAbstract: param is invalid"
        });
        return;
    }
 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "getAbstract: callback is not a function"
        });
        return;
    }

	var result = {
		"rsp": "-2",
		"desc": ""
	};
    if ("Start" != param["State"] && "Stop" != param["State"]) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "getAbstract: State is invalid."
        });
        result["desc"] = "State is invalid.";
        param["callback"](result);
        return;
    }
    if (("Start" == param["State"] && (!param["Content"] || typeof param["Content"] !== "string"))) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "getAbstract: Content is invalid."
        });
        result["desc"] = "Content is invalid.";
        param["callback"](result);
        return;
    }
    if (("Stop" == param["State"] && (!param["TaskID"] || typeof param["TaskID"] !== "string"))) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "getAbstract: TaskID is invalid."
        });
        result["desc"] = "TaskID is invalid.";
        param["callback"](result);
        return;
    }
    if (undefined != param["ConversationId"] && typeof param["ConversationId"] !== "string") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "getAbstract: ConversationId is invalid."
        });
        result["desc"] = "ConversationId is invalid.";
        param["callback"](result);
        return;
    }

	// 构建请求参数
	var requestParam = {};
	if (param["State"] !== undefined) {
		requestParam["State"] = param["State"];
	}
	if (param["Content"] !== undefined) {
		requestParam["Content"] = param["Content"];
	}
	if (param["ConversationId"] !== undefined) {
		requestParam["ConversationId"] = param["ConversationId"];
	}
	if (param["TaskID"] !== undefined) {
		requestParam["TaskID"] = param["TaskID"];
	}

    // 构建URL
    var url = cloudICP.getSdkServerUrl() + "/v1/ai/" + cloudICP.userInfo["isdn"] + "/getAbstract";
    // 发送请求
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
 * 离线语音文件转文字接口
 * @param {Object} param {
 *  fileUrl: string,  	// 语音文件URL，与file二选一，用于集群回放摘要场景
 *  file: file,     	// 二进制音频数据，与file二选一，用于语音文件转文字场景，文件格式支持：'amr','mp3','mp4','aac', 'wma', 'm4a', 'wav', 'webm','pcm'
 *  targetLanguage: string,      // en：英语 zh-CN：中文 ar：阿拉伯语 默认中文
 *  callback: function // 结果回调
 * }
 */
ICPSDK_Dispatch_Ai.prototype.audio2text = function(param) {
    cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
 
    if (param["value"] != undefined) {
        param = param.value;
    }
 
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "audio2text: param is invalid"
        });
        return;
    }
 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "audio2text: callback is not a function"
        });
        return;
    }

	var result = {
		"rsp": "-2",
		"desc": ""
	};
    if ((!param["fileUrl"] || typeof param["fileUrl"] !== "string") && !param["file"]) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "audio2text: file and fileUrl all invalid."
        });
        result["desc"] = "file and fileUrl all invalid.";
        param["callback"](result);
        return;
    }
    if (!param["targetLanguage"] || typeof param["targetLanguage"] !== "string") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "audio2text: targetLanguage is invalid."
        });
        result["desc"] = "targetLanguage is invalid.";
        param["callback"](result);
        return;
    }

	// 构建请求参数
    var url = cloudICP.getSdkServerUrl() + "/v1/ai/" + cloudICP.userInfo["isdn"] + "/audio2text";
    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "callback": function(data) {
            param["callback"](data);
        }
    };

    // 如果存在file参数(二进制数据),使用FormData和multipart/form-data
    if (param["file"] !== undefined) {
        var formData = new FormData();
        formData.append("file", param["file"]);
        if (param["targetLanguage"] !== undefined) {
            formData.append("targetLanguage", param["targetLanguage"]);
        }
        ajaxCfg["data"] = formData;
        ajaxCfg["contentType"] = false;
        ajaxCfg["processData"] = false;
    } else {
        var requestParam = {};
        if (param["fileUrl"] !== undefined) {
            requestParam["fileUrl"] = param["fileUrl"];
        }
        if (param["targetLanguage"] !== undefined) {
            requestParam["targetLanguage"] = param["targetLanguage"];
        }
        ajaxCfg["data"] = requestParam;
    }
 
    cloudICP.util.ajax(ajaxCfg);
};


/**
 * 交互式应答接口
 * @param {Object} param {
 *  State: string,  		// Start：开始问答 Stop：停止问答
 *  Content: string,		// 当State为Start时必选，供AI进行处理的文本
 *  ConversationId: string, // 当需基于上一次摘要基础上继续追加时携带
 *  TaskID: string, 		// 当State为Stop时必选，指定中断对应的AI处理任务
 *  callback: function 		// 结果回调
 * }
 */
ICPSDK_Dispatch_Ai.prototype.chat = function(param) {
    cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
 
    if (param["value"] != undefined) {
        param = param.value;
    }
 
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "chat: param is invalid"
        });
        return;
    }
 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "chat: callback is not a function"
        });
        return;
    }

	var result = {
		"rsp": "-2",
		"desc": ""
	};
    if ("Start" != param["State"] && "Stop" != param["State"]) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "chat: State is invalid."
        });
        result["desc"] = "State is invalid.";
        param["callback"](result);
        return;
    }
    if (("Start" == param["State"] && (!param["Content"] || typeof param["Content"] !== "string"))) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "chat: Content is invalid."
        });
        result["desc"] = "Content is invalid.";
        param["callback"](result);
        return;
    }
    if (("Stop" == param["State"] && (!param["TaskID"] || typeof param["TaskID"] !== "string"))) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "chat: TaskID is invalid."
        });
        result["desc"] = "TaskID is invalid.";
        param["callback"](result);
        return;
    }
    if (undefined != param["ConversationId"] && typeof param["ConversationId"] !== "string") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "chat: ConversationId is invalid."
        });
        result["desc"] = "ConversationId is invalid.";
        param["callback"](result);
        return;
    }

	// 构建请求参数
	var requestParam = {};
	if (param["State"] !== undefined) {
		requestParam["State"] = param["State"];
	}
	if (param["Content"] !== undefined) {
		requestParam["Content"] = param["Content"];
	}
	if (param["ConversationId"] !== undefined) {
		requestParam["ConversationId"] = param["ConversationId"];
	}
	if (param["TaskID"] !== undefined) {
		requestParam["TaskID"] = param["TaskID"];
	}

    // 构建URL
    var url = cloudICP.getSdkServerUrl() + "/v1/ai/" + cloudICP.userInfo["isdn"] + "/chat";
    // 发送请求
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
 * 文字翻译接口
 * @param {Object} param {
 *  text: string,          // 待翻译文本，UTF-8 编码
 *  source_lang: string,   // 源语言。zh：中文；en-US：英文；ar：阿拉伯语。默认 zh
 *  target_lang: string,   // 目标语言。zh：中文；en：英文；ar：阿拉伯语。默认 en-US
 *  callback: function     // 结果回调
 * }
 */
ICPSDK_Dispatch_Ai.prototype.translate = function(param) {
    cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
 
    if (param["value"] != undefined) {
        param = param.value;
    }
 
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "translate: param is invalid"
        });
        return;
    }
 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "translate: callback is not a function"
        });
        return;
    }

	var result = {
		"rsp": "-2",
		"desc": ""
	};
    if (!param["text"] || typeof param["text"] !== "string") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "translate: text is invalid."
        });
        result["desc"] = "text is invalid.";
        param["callback"](result);
        return;
    }
    // 简写 → 规范值映射表
    var langMap = {
        "zh": "zh-CN", "en": "en-US", "ar": "ar-SA", "ja": "ja-JP",
        "ko": "ko-KR", "fr": "fr-FR", "de": "de-DE", "ru": "ru-RU"
    };
    var validLangs = ["zh", "zh-CN", "en", "en-US", "ar", "ar-SA", "ja", "ja-JP",
                      "ko", "ko-KR", "fr", "fr-FR", "de", "de-DE", "ru", "ru-RU"];
    if (undefined != param["source_lang"] && !validLangs.includes(param["source_lang"])) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "translate: source_lang is invalid."
        });
        result["desc"] = "source_lang is invalid.";
        param["callback"](result);
        return;
    }
    if (undefined != param["target_lang"] && !validLangs.includes(param["target_lang"])) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "translate: target_lang is invalid."
        });
        result["desc"] = "target_lang is invalid.";
        param["callback"](result);
        return;
    }

	// 构建请求参数，简写语言自动映射为规范值
	var requestParam = {};
	requestParam["text"] = param["text"];
	var sourceLang = param["source_lang"] !== undefined ? param["source_lang"] : "zh-CN";
	var targetLang = param["target_lang"] !== undefined ? param["target_lang"] : "en-US";
	requestParam["sourceLang"] = langMap[sourceLang] || sourceLang;
	requestParam["targetLang"] = langMap[targetLang] || targetLang;

    // 构建URL
    var url = cloudICP.getSdkServerUrl() + "/v1/ai/" + cloudICP.userInfo["isdn"] + "/translate";
    // Send request. Use a dedicated 50s timeout because long-text translate may take 10~30s on the AI platform.
    // 50s is still below the 60s proxy_read_timeout of the 8002 SDK gateway nginx.
    var ajaxCfg = {
        "type": "POST",
        "url": url,
        "timeout": 50000,
        "data": requestParam,
        "callback": function(data) {
            param["callback"](data);
        }
    };
 
    cloudICP.util.ajax(ajaxCfg);
};


/**
 * 会议文件转文字接口
 * @param {Object} param {
 *  fileUrl: string,      // 语音文件 URL
 *  type: string,         // 文件类型：audio-语音文件；video-视频文件。默认 audio
 *  callback: function    // 结果回调
 * }
 */
ICPSDK_Dispatch_Ai.prototype.conf2text = function(param) {
    cloudICP.util.LogInputParam(param);
    var tabPageId = param.tabPageId;
 
    if (param["value"] != undefined) {
        param = param.value;
    }
 
    if (undefined == param) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "conf2text: param is invalid"
        });
        return;
    }
 
    if (undefined == param["callback"] || typeof param["callback"] != "function") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "conf2text: callback is not a function"
        });
        return;
    }

	var result = {
		"rsp": "-2",
		"desc": ""
	};
    if (!param["fileUrl"] || typeof param["fileUrl"] !== "string") {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "conf2text: fileUrl is invalid."
        });
        result["desc"] = "fileUrl is invalid.";
        param["callback"](result);
        return;
    }
    var validTypes = ["audio", "video"];
    if (undefined != param["type"] && !validTypes.includes(param["type"])) {
        cloudICP.util.log(tabPageId, {
            "logLevel": "error",
            "logMsg": "conf2text: type is invalid."
        });
        result["desc"] = "type is invalid.";
        param["callback"](result);
        return;
    }

	// 构建请求参数
	var requestParam = {};
	requestParam["fileUrl"] = param["fileUrl"];
	requestParam["type"] = param["type"] !== undefined ? param["type"] : "audio";

    // 构建URL
    var url = cloudICP.getSdkServerUrl() + "/v1/ai/" + cloudICP.userInfo["isdn"] + "/conf2text";
    // 发送请求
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


