// checkmsp.js

var bIsInstalledFlag = false;

/**
 * 注册事件监听器，并返回一个可用于移除事件监听的对象。
 *
 * @param {Object} target - 事件监听器要添加到的目标对象。
 * @param {string} eventType - 事件类型，如 'click'、'blur' 等。
 * @param {function} cb - 事件回调函数。
 * @returns {Object} - 可用于移除事件监听的对象，具有一个 `remove` 方法。
 */
function _registerEvent(target, eventType, cb) {
	const eventListener = target.addEventListener || target.attachEvent;
	eventListener.call(target, eventType, cb);

	return {
		remove: function () {
			const eventRemover = target.removeEventListener || target.detachEvent;
			eventRemover.call(target, eventType, cb);
		},
	};
}

/**
 * 在打开指定URI之前设置一个超时，以处理超时情况。
 *
 * @param {string} uri - 要打开的URI。
 * @param {function} failCb - 超时或失败时的回调函数。
 * @param {function} successCb - 成功时的回调函数。
 * @param {number} timeoutDuration - 超时时长（毫秒）。
 */
 
function openUriWithTimeoutHack(uri, failCb, successCb, timeoutDuration) {
	let timeout = setTimeout(function () {
		failCb();
		handler.remove();
	}, timeoutDuration);

	let target = window;
	while (target !== target.parent) {
		target = target.parent;
	}
	let handler = _registerEvent(target, 'blur', onBlur);
	function onBlur() {
		clearTimeout(timeout);
		handler.remove();
		successCb();
	}
	var iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    document.body.appendChild(iframe);
    iframe.src = uri;
}

function checkUriWithXmlHttpRequest(uri, callback) {
    var xhr = new XMLHttpRequest();
    xhr.onreadystatechange = function() {
        if (xhr.readyState === XMLHttpRequest.DONE) {
            if (xhr.status === 200) {
                // URI 存在
                callback(true);
            } else {
                // URI 不存在
                callback(false);
            }
        }
    };
    xhr.open('GET', uri);
    xhr.send();
}

function downloadFile(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

function getDecodeTypeByArch() {
    const ua = navigator.userAgent.toLowerCase();
    const platform = navigator.platform.toLowerCase();
  
    // 判断是否为 ARM 架构（包含 aarch64/arm64）
    const isARM =
      ua.includes("aarch64") ||
      ua.includes("arm64") ||
      platform.includes("aarch64") ||
      ua.includes("arm") ||
      platform.includes("arm");
  
    return isARM ? 1 : 0; // 1:软解码（ARM），0:硬解码（x86/x64）
}

document.getElementById('open-msp').addEventListener('click', function() {
	const messageElement = document.getElementById('open-msp-result-message');
    // 1:（ARM），0:（x86/x64）
    var iSystemType = getDecodeTypeByArch();
    var strUrl;
    if (iSystemType == 1) {
        strUrl = "https://" + cloudICP.config.serverDomain + ":8010/" + cloudICP.config.mspVersion 
        + "/msp_" + cloudICP.config.mspVersion + "_arm64.deb";
    } else {
        strUrl = "https://" + cloudICP.config.serverDomain + ":8010/" + cloudICP.config.mspVersion 
        + "/msp_" + cloudICP.config.mspVersion + "_x64.zip";
    }

	cloudICP.dispatch.device.getMspVersion({
		"callback": function(data){
			strMspVersion = data.versions.mspVersion;
		}
	});
	
	openUriWithTimeoutHack(
		'myapp://',  // 假设 myapp 是已注册的自定义协议
		() => {
			bIsInstalledFlag = true;
			messageElement.innerHTML = '<b id="checkmsp-message" style="text-align:left;color:#0000FF;font-size:18px">检测结果：</b>' 
			+ '<b style="text-align:left;font-size:18px"> MSP 插件未安装。请下载、安装MSP插件: </b>' + '<a style="color:red;font-size:16px" href="' + strUrl + '">' + strVersion + '</a>';
			//setTimeout(() => {
			//	downloadFile(strUrl, strVersion);
			//}, 1000);
			
		},
		() => {
			messageElement.innerHTML = '<b id="checkmsp-message" style="text-align:left;color:#0000FF;font-size:18px">检测结果：</b>' + '<font>MSP 插件已安装。</font>';
		},
		2000
	);
});