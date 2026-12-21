
function ICPSDK_Dispatch_NoPlugin() {
	;
};

// webcodecs 探测用 codec 串（与实际解码配置保持一致）
const WEBCODECS_CODEC_H264 = 'avc1.640028';    // H.264 High Profile Level 4.0
const WEBCODECS_CODEC_H265 = 'hev1.1.6.L93.B0'; // H.265 HEVC Main Profile Level 3.1

// 铃声文件（语音包目录按 config.language 切换：cn-中文（默认） en-英文，对齐插件版 MSP_Config.ini [LAN] language 配置）
var buildStoneList = function () {
	var audioLang = 'cn';
	if (cloudICP && cloudICP.config && 'en' == cloudICP.config['language']) {
		audioLang = 'en';
	}
	return {
		'183': '../../assets/audio/' + audioLang + '/183.wav',
		'403': '../../assets/audio/' + audioLang + '/403.wav',
		'404': '../../assets/audio/' + audioLang + '/404.wav',
		'451': '../../assets/audio/' + audioLang + '/451.wav',
		'452': '../../assets/audio/' + audioLang + '/452.wav',
		'480': '../../assets/audio/' + audioLang + '/480.wav',
		'486': '../../assets/audio/' + audioLang + '/486.wav',
		'488': '../../assets/audio/' + audioLang + '/488.wav',
		'In': '../../assets/audio/In.wav',
		'ringback': '../../assets/audio/ringback.wav',
		'note': '../../assets/audio/note.wav'
	};
};

var ACTION_MSG_TYPE = {
	LOADING: {
		START: 'LOADING_START',
		SUCCESS: 'LOADING_SUCCESS',
		FAILED: 'LOADING_FAILED'
	},
	DATA_TYPE: {
		INIT_WORKER_VIDEO_DECODER: 1,
		INIT_CAMERA_VIDEO_ENCODER: 2,
		INIT_MESSAGE_CHANNEL: 3,
		CREATE_WEBSOCKET_TO_BDC: 4,
		WEBSOCKET_TO_BDC_GET_ONPEN: 5,
		WEBSOCKET_TO_BDC_GET_MESSAGE: 6,
		WEBSOCKET_TO_BDC_GET_CLOSE: 7,
		WEBSOCKET_TO_BDC_GET_ERROR: 8,
		DECODE_CHANNEL_INIT_START: 9,
		DECODE_CHANNEL_INIT_OVER: 10,
		DECODE_WORKER_INIT_WASM_OVER: 11,
		RSP_MSG: 100,
		CMD_STOP: 101,	
		WORKER_RECV_RTP_IS_READY: 102,	
		RECV_RTP_DATA: 110,
		SEND_RTP_DATA: 111,
		YUV_DATA: 112,
		FRAME_DATA: 113,
		AUDIO_DATA: 114,
		DEMUX_DATA: 115,
		CAMERA_H264_DATA: 116,
		CAMERA_YUV_DATA: 117,
		CAMERA_MJPEG_DATA: 118,
		H264_H265_DATA: 119,
		QUERY_VIDEO_INFO: 120,
		VIDEO_INFO_RESULT: 121,
		PROVIDE_MEDIA_DATA_REQUEST: 122,
		CALLBACK_AUDIO_STREAM_DATA: 123,
		CALLBACK_VIDEO_STREAM_DATA: 124,
		ONLY_AUDIO_RTP_PACKET: 125,
		REQUEST_WASM_FALLBACK: 128,	// 解码 worker 请求切换 wasm 软解（重建 video.play.worker）
		DEGRADE_LOG: 129,	// 解码 worker 的降级诊断日志（worker console 不进 serverLogger，需主线程落盘）
		YUV_DATA_ACK: 130,	// 主线程已消费一帧 YUV，通知解码 worker 解除在途帧限流
		DEMUX_DATA_ACK: 131,	// 主线程已渲染一帧 webcodecs 解码帧，通知解码 worker 解除在途帧背压
		DECODE_TIER_CHANGED: 132,	// 解码档位变化（重建/降档）：主线程需把渲染通道切到 WebGL，禁止软解帧走 2D 上传
	},
	ACTION_TYPE: {
		STOP_WASM: 'STOP_WASM'
	}
};

// 消息 132 只在页端与解码线程之间使用。偏好软解时直接上传 VideoFrame，
// WASM 输出沿用 WebglScreen 的三平面 YUV 纹理。都不把帧回退到 2D 逐帧转换。
// 上下文丢失时只丢当前显示帧，正常回送消费确认，解码和音频继续运行。
const RENDER_GL_RECOVER_DELAY_MS = 500;          // 给浏览器恢复 GPU 上下文留出时间
const RENDER_GL_RECOVER_INTERVAL_MS = 1000;      // 同一路多次重建失败时按次数延长间隔
const RENDER_GL_RECOVER_MAX_INTERVAL_MS = 5000;  // 保持有限的重试频率，停流时立即撤销
const RENDER_GL_SWITCH_THROTTLE_MS = 500;        // 合并连续帧和切档通知触发的重建

/** 给配套播放器补充单纹理绘制。复用 YUV 顶点与坐标缓冲区，按上下文只创建一次程序和纹理。 */
function installGLFrameRenderer() {
	const GL = window.__MSP_GLRenderer;
	if (!GL) return false;
	if (GL.prototype.__frameRendererInstalled) return true;
	// 按输出像素反查源纹理坐标。绕 (0.5, 0.5) 旋转，避免负坐标被钳在图像边缘。
	const vsSrc = 'attribute vec2 aPos;attribute vec2 aUv;uniform mat2 uRot;varying vec2 vUv;' +
		'void main(){vUv=uRot*(aUv-vec2(0.5))+vec2(0.5);gl_Position=vec4(aPos,0.0,1.0);}';
	const fsSrc = 'precision mediump float;varying vec2 vUv;uniform sampler2D uTex;' +
		'void main(){gl_FragColor=texture2D(uTex,vUv);}';
	const rotations = {
		0: new Float32Array([1, 0, 0, 1]),
		90: new Float32Array([0, -1, 1, 0]),
		180: new Float32Array([-1, 0, 0, -1]),
		270: new Float32Array([0, 1, -1, 0])
	};

	// 现有渲染器把 Y/U/V 绑定在单元 0/1/2，renderImg 依赖这些状态。新程序只用单元 3。
	GL.prototype.__initFrameRenderer = function () {
		const g = this.gl;
		const yuvProgram = g.getParameter(g.CURRENT_PROGRAM);
		if (!yuvProgram) return false;
		const vertex = this._compileShader(vsSrc, g.VERTEX_SHADER);
		const fragment = this._compileShader(fsSrc, g.FRAGMENT_SHADER);
		const program = g.createProgram();
		const active = g.getParameter(g.ACTIVE_TEXTURE);
		try {
			if (!program || !vertex || !fragment) return false;
			g.attachShader(program, vertex);
			g.attachShader(program, fragment);
			g.bindAttribLocation(program, g.getAttribLocation(yuvProgram, 'a_vertexPosition'), 'aPos');
			g.bindAttribLocation(program, g.getAttribLocation(yuvProgram, 'a_texturePosition'), 'aUv');
			g.linkProgram(program);
			if (!g.getProgramParameter(program, g.LINK_STATUS)) return false;
			g.useProgram(program);
			g.activeTexture(g.TEXTURE3);
			this.__frameTex = this._createTexture();
			if (!this.__frameTex) return false;
			g.uniform1i(g.getUniformLocation(program, 'uTex'), 3);
			this.__frameRotation = g.getUniformLocation(program, 'uRot');
			this.__yuvProgram = yuvProgram;
			this.__yuvTextureUnit = active;
			this.__frameProgram = program;
			return true;
		} finally {
			g.activeTexture(active);
			g.useProgram(yuvProgram);
			if (vertex) g.deleteShader(vertex);
			if (fragment) g.deleteShader(fragment);
			if (program && !this.__frameProgram) g.deleteProgram(program);
		}
	};

	// 调用方拥有 VideoFrame。缩放结束传 null 时仅重画纹理，不跨帧持有解码器资源。
	GL.prototype.renderVideoFrame = function (frame, fit, rotationDeg) {
		const g = this.gl;
		if (!g || g.isContextLost()) return false;
		const rot = ((Number(rotationDeg) || 0) % 360 + 360) % 360;
		const width = frame ? frame.displayWidth || frame.codedWidth : this.__frameWidth;
		const height = frame ? frame.displayHeight || frame.codedHeight : this.__frameHeight;
		if (!width || !height) return false;
		if (!this.__frameProgram && !this.__initFrameRenderer()) return false;
		const swap = rot === 90 || rot === 270;
		const settings = this._calculateRenderSettings(swap ? height : width, swap ? width : height, fit || 'contain');
		const viewport = settings.viewport;
		try {
			g.useProgram(this.__frameProgram);
			g.activeTexture(g.TEXTURE3);
			g.bindTexture(g.TEXTURE_2D, this.__frameTex);
			if (frame) {
				g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, frame);
				this.__frameWidth = width;
				this.__frameHeight = height;
			}
			if (settings.clear) {
				g.clearColor(0, 0, 0, 1);
				g.clear(g.COLOR_BUFFER_BIT);
			}
			g.viewport(viewport.x, viewport.y, viewport.width, viewport.height);
			g.uniformMatrix2fv(this.__frameRotation, false, rotations[rot] || rotations[0]);
			g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
			return !g.isContextLost();
		} finally {
			// 软解可继续降级到 WASM。即使上传异常，也要还原 YUV 程序与活动纹理单元。
			g.activeTexture(this.__yuvTextureUnit);
			g.useProgram(this.__yuvProgram);
		}
	};
	GL.prototype.__frameRendererInstalled = true;
	return true;
}

/** WebglScreen 可能构造成功但拿不到上下文。只有真实且未丢失的上下文才能接收帧。 */
function getPlayerGLContext(player) {
	return player && player.gl && player.gl.gl;
}

// 只查询浏览器实际状态。业务标记 __glInvalid 由外层判断，不能用旧标志否定刚建好的上下文。
function isPlayerGLContextHealthy(player) {
	const ctx = getPlayerGLContext(player);
	return !!ctx && !ctx.isContextLost();
}

/** 丢失过的上下文即使自行恢复，程序和纹理也已失效，必须先重建后再放行。 */
function isPlayerGLUsable(player) {
	return !!player && !player.stopStatus && !player.__glInvalid && isPlayerGLContextHealthy(player);
}

/** 用即将接替的画布探测，成功时交由 WebglScreen 复用，避免 16 路同时额外占用探测上下文。 */
function isWebGLAvailable(canvas) {
	const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
	return !!gl && !gl.isContextLost();
}

/** 每张画布只保留一个丢失监听。换画布和 stop 时解绑，迟到的旧事件不能重启已结束的通话。 */
function ensurePlayerGLContextLossListeners(player) {
	const canvas = player.canvas;
	if (!canvas || player.__glLossCanvas === canvas) return;
	if (player.__removeGLListener) player.__removeGLListener();
	function onLost(event) {
		if (player.stopStatus || player.canvas !== canvas) return;
		event.preventDefault();
		markPlayerGLInvalid(player);
	}
	canvas.addEventListener('webglcontextlost', onLost);
	player.__glLossCanvas = canvas;
	player.__removeGLListener = function () {
		canvas.removeEventListener('webglcontextlost', onLost);
		player.__glLossCanvas = null;
		player.__removeGLListener = null;
	};
}

/** 浏览器可能先静默忽略绘制、稍后才通知丢失。两条路径合并成一次恢复。 */
function markPlayerGLInvalid(player) {
	if (!player || player.stopStatus || !player.canvas) return;
	player.__glInvalid = true;
	scheduleRenderChannelRecovery(player, RENDER_GL_RECOVER_DELAY_MS);
}

/** 同一播放器仅有一个恢复任务。每次唤醒都核实原画布仍归本路，绝不按 cid 查找新通话。 */
function scheduleRenderChannelRecovery(player, delayMs) {
	if (player.stopStatus || !player.canvas || player.__glRecoverTimer != null) return;
	const canvas = player.canvas;
	player.__glRecoverTimer = setTimeout(function () {
		player.__glRecoverTimer = null;
		if (player.stopStatus || player.canvas !== canvas) return;
		switchPlayerRenderToGL(player, player.__renderMode);
	}, delayMs);
}

/**
 * 同一画布无法从 2D 切到 WebGL，先在未挂载的新画布上初始化，成功才替换原节点。
 * 返回 false 时本帧不能绘制，恢复定时器在旧画布上等待，绝不逐帧创建上下文。
 */
function switchPlayerRenderToGL(player, mode) {
	if (!player || player.stopStatus || !player.canvas) return false;
	player.__renderMode = mode;
	if (isPlayerGLUsable(player)) {
		ensurePlayerGLContextLossListeners(player);
		return mode === 'gl-yuv' || installGLFrameRenderer();
	}
	if (player.__glRecoverTimer != null) return false;
	const nowMs = performance.now();
	if (player.__glSwitchAt != null && nowMs - player.__glSwitchAt < RENDER_GL_SWITCH_THROTTLE_MS) {
		scheduleRenderChannelRecovery(player, RENDER_GL_SWITCH_THROTTLE_MS);
		return false;
	}
	player.__glSwitchAt = nowMs;
	const oldCanvas = player.canvas;
	const oldGL = player.gl;
	const box = oldCanvas.parentNode;
	const next = oldCanvas.cloneNode(false);
	let available = false;
	try {
		// 允许上级移动整张画布，按实际父节点原位替换；没有父节点时由播放器按容器 id 重新挂载。
		available = installGLFrameRenderer() && isWebGLAvailable(next);
		if (available) {
			const renderer = new window.__MSP_GLRenderer(next);
			if (isPlayerGLContextHealthy({ gl: renderer })) {
				if (box) box.replaceChild(next, oldCanvas);
				if (player.__removeGLListener) player.__removeGLListener();
				player.canvas = next;
				player.canvasCtx = null;
				player.gl = renderer;
				player.__glInvalid = false;
				player.__glRecoverRetry = 0;
				player.__glFrameDropLogged = false;
				ensurePlayerGLContextLossListeners(player);
				// cloneNode 保留宽高、样式与 id；释放旧位图及上下文，不等待浏览器回收。
				oldCanvas.width = oldCanvas.height = 0;
				if (oldGL && oldGL.gl && !oldGL.gl.isContextLost()) oldGL.destroy();
				return true;
			}
		}
	} catch (error) {
		if (!player.__glRecoverRetry) console.warn('[render] WebGL 初始化失败，等待重试', error);
	}
	// 着色器初始化或替换失败时，新上下文还不属于播放器，不能留给后续 stop 才释放。
	if (available && player.canvas !== next) {
		const gl = next.getContext('webgl') || next.getContext('experimental-webgl');
		if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
	}
	player.__glInvalid = true;
	player.__glRecoverRetry = (player.__glRecoverRetry || 0) + 1;
	const retryMs = Math.min(RENDER_GL_RECOVER_INTERVAL_MS * player.__glRecoverRetry, RENDER_GL_RECOVER_MAX_INTERVAL_MS);
	scheduleRenderChannelRecovery(player, retryMs);
	return false;
}

/** 一路绘制失败不能阻断同帧的其它窗口。仅上下文确实丢失时才排队重建，避免错误帧造成反复换画布。 */
function handlePlayerRenderError(player, error) {
	if (player.stopStatus) return;
	if (player.gl && !isPlayerGLContextHealthy(player)) markPlayerGLInvalid(player);
	if (!player.__glFrameDropLogged) {
		player.__glFrameDropLogged = true;
		console.warn('[video.render] 忽略本窗口的异常帧', error);
	}
}

var ringingList = [];

/**
 * scanVideo
 * @param {Object} param {
 *  cid: ,
 * 	videoParam: ,
 * callback: ,
 * }
 */
ICPSDK_Dispatch_NoPlugin.prototype.scanVideo = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "scanVideo: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "scanVideo: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "scanVideo: The user does not logined";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "scanVideo: The cid is invalid";
		param["callback"](result);
		return;
	}

	if (!param["videoParam"]) {
		result["desc"] = "scanVideo: videoParam is invalid";
		param["callback"](result);
		return;
	}

	if (!param["videoParam"]["width"]) {
		result["desc"] = "scanVideo: width is invalid";
		param["callback"](result);
		return;
	}

	if (!param["videoParam"]["height"]) {
		result["desc"] = "scanVideo: height is invalid";
		param["callback"](result);
		return;
	}

	const wssObj = _mediaWssMap.get(param["cid"]);
	if (!wssObj) {
		result["rsp"] = "-7";
		result["desc"] = "scanVideo: The call does not exist";
		param["callback"](result);
		return;
	} else {
		if (wssObj["player"]) {
			wssObj["player"].scan(Number(param["videoParam"]["width"]), Number(param["videoParam"]["height"]));
			result["rsp"] = "0";
			result["desc"] = "";
			param["callback"](result);
		} else {
			result["rsp"] = "-7";
			result["desc"] = "scanVideo: The video does not exist";
			param["callback"](result);
			return;
		}
	}
};

// 获取上行视频编码格式：浏览器不支持 WebCodecs(MediaStreamTrackProcessor/VideoEncoder)时
// (如 Firefox 桌面版)，H264 硬编码不可用，回退为 YUV(wasm 软编码)，保证对端能看到本端摄像头画面
ICPSDK_Dispatch_NoPlugin.prototype.getUploadEncodeFormat = function () {
	if (typeof MediaStreamTrackProcessor == 'undefined' || typeof VideoEncoder == 'undefined') {
		console.warn('[getUploadEncodeFormat] WebCodecs not supported, fallback upload encode format to YUV.');
		return 'YUV';
	}
	// 页面未设置 encodeType（如演示页初始化未执行/时序异常）时默认 H264；
	// 否则返回 null 会使 VideoCapture 的 H264/YUV 两条编码分支都不进入，导致完全不编码、对端无画面
	return sessionStorage.getItem('encodeType') || 'H264';
}

ICPSDK_Dispatch_NoPlugin.prototype.getDeciveDetail = async function () {
   if (!window.VideoCapture) {
	   console.warn('[getDeciveDetail] window.VideoCapture is undefined, time:\t', Date.now());
	   let logContent = '[getDeciveDetail] window.VideoCapture is undefined, time:\t'+ Date.now()
	   serverLogger("warn", logContent);
	   return;
   }
   const deviceList = await window.VideoCapture.getDevices();
   const { audioDevices, videoDevices } = deviceList;
   cloudICP.dispatch.device.audioDevices = audioDevices;
   cloudICP.dispatch.device.videoDevices = videoDevices;
   // 用于videoCapture中videoConstraints的参数
   const supportedConstraints = await window.VideoCapture.getSupportedConstraints();
   cloudICP.dispatch.device.frameRate = supportedConstraints?.frameRate?.max;
   cloudICP.dispatch.device.width = supportedConstraints?.width?.max;
   cloudICP.dispatch.device.height = supportedConstraints?.height?.max;
   console.log('getDeciveDetail, audioDevices=', cloudICP.dispatch.device.audioDevices, ', videoDevices=', cloudICP.dispatch.device.videoDevices,
   ', camera.frameRate=', cloudICP.dispatch.device.frameRate, ', camera.maxWidth=', cloudICP.dispatch.device.width, ', camera.maxHeight=', cloudICP.dispatch.device.height, ', time:\t', Date.now()
   );

	let logContent = 'getDeciveDetail, audioDevices=' + cloudICP.dispatch.device.audioDevices + ', videoDevices=' + cloudICP.dispatch.device.videoDevices+
   ', camera.frameRate='+ cloudICP.dispatch.device.frameRate+ ', camera.maxWidth='+ cloudICP.dispatch.device.width+ ', camera.maxHeight='
	serverLogger("info", logContent);

	// 查询并初始化麦克风权限全局状态（granted/denied/prompt/unknown），并监听浏览器权限变更
	cloudICP.dispatch.noplugin.initMicPermission();
	// 关键：getDevices 内部的 gUM 可能刚弹过权限框（用户首次选择允许/阻止）或刚被浏览器记住的拒绝决定直接拒绝，
	// 此时权限状态相对 initMicPermission 的查询时点已发生变化，必须重新刷新一次，
	// 否则用户在登录弹框中点"阻止"后 micPermission 仍停留在 prompt，业务侧无法感知 denied。
	cloudICP.dispatch.noplugin.refreshMicPermissionAfterGum();
}

/**
 * refreshMicPermissionAfterGum: getDeciveDetail 内 getDevices 的 gUM 执行后刷新麦克风权限状态。
 * 用户刚在权限弹框中做出选择（或浏览器记忆的拒绝决定刚生效）时，重新查询真实状态并同步 worker。
 * 场景：登录时权限为 prompt → getDevices 弹框 → 用户点"阻止" → 此处刷新为 denied。
 */
ICPSDK_Dispatch_NoPlugin.prototype.refreshMicPermissionAfterGum = function () {
	try {
		if (!navigator.permissions || !navigator.permissions.query) {
			return;
		}
		navigator.permissions.query({ name: 'microphone' }).then((status) => {
			if (cloudICP.dispatch.device.micPermission !== status.state) {
				console.log('[micPermission] refresh after gUM: ' + cloudICP.dispatch.device.micPermission + ' -> ' + status.state);
				cloudICP.dispatch.device.micPermission = status.state;
				this.syncMicPermissionToWorker(status.state);
			}
		}).catch(() => {
			// 不支持时静默忽略，保持现有状态
		});
	} catch (error) {
		// 刷新失败不影响业务流程
	}
};

/**
 * initMicPermission: 初始化/刷新麦克风权限全局状态 cloudICP.dispatch.device.micPermission。
 * - 优先通过 navigator.permissions.query 获取初值（Chrome/Edge/Firefox 125+）；
 * - Permissions API 不可用或 microphone 查询不被支持时（旧版 Firefox/Safari 等），
 *   降级用一次轻量 getUserMedia({audio:true}) 探测真实权限（成功立即 stop 音轨，
 *   与登录时 getDeciveDetail 拿设备 label 的既有 gUM 行为一致，不新增权限弹框）；
 * - 挂 onchange 监听（支持时），用户在浏览器地址栏权限设置中修改后实时刷新，无需刷新页面；
 * - explore_more（多窗口 worker）模式下，通过 setCloudICP 消息将状态同步到 worker 侧 cloudICP，
 *   供 worker 侧业务接口(checkMicPermissionSafe/getMicAudioConstraintsSafe，定义于 ICPSDK_Common.js)使用。
 */
ICPSDK_Dispatch_NoPlugin.prototype.initMicPermission = function () {
	var self = this;
	try {
		if (!navigator.permissions || !navigator.permissions.query) {
			// 浏览器不支持 Permissions API：降级 getUserMedia 探测
			this.probeMicPermissionByGum();
			return;
		}
		navigator.permissions.query({ name: 'microphone' }).then((status) => {
			cloudICP.dispatch.device.micPermission = status.state;
			console.log('[micPermission] init state: ' + status.state);
			self.syncMicPermissionToWorker(status.state);
			status.onchange = function () {
				cloudICP.dispatch.device.micPermission = status.state;
				console.log('[micPermission] state changed to: ' + status.state);
				self.syncMicPermissionToWorker(status.state);
			};
		}).catch((error) => {
			// 部分浏览器(如旧版 Firefox/Safari)不支持 microphone 权限查询：降级 getUserMedia 探测
			console.warn('[micPermission] query failed, fallback to getUserMedia probe:', error);
			self.probeMicPermissionByGum();
		});
	} catch (error) {
		console.warn('[micPermission] init error, keep unknown:', error);
	}
};

/**
 * probeMicPermissionByGum: Permissions API 不可用时的麦克风权限探测兜底。
 * 用一次轻量 getUserMedia({audio:true}) 判断真实权限（granted/denied），成功后立即停止音轨。
 * - granted：gUM 成功；
 * - denied：NotAllowedError/SecurityError（用户曾拒绝，浏览器记住决定后不再弹框，直接抛错）；
 * - 其他错误（如 NotFoundError 无麦克风设备）：保持 'unknown'，不提示不拦截。
 */
ICPSDK_Dispatch_NoPlugin.prototype.probeMicPermissionByGum = function () {
	var self = this;
	try {
		if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
			return;
		}
		navigator.mediaDevices.getUserMedia({ audio: true, video: false }).then((stream) => {
			try { stream.getTracks().forEach(function (track) { track.stop(); }); } catch (e) { }
			cloudICP.dispatch.device.micPermission = 'granted';
			console.log('[micPermission] probe(gUM) state: granted');
			self.syncMicPermissionToWorker('granted');
		}).catch((error) => {
			if (error && ('NotAllowedError' === error.name || 'SecurityError' === error.name)) {
				cloudICP.dispatch.device.micPermission = 'denied';
				console.log('[micPermission] probe(gUM) state: denied');
				self.syncMicPermissionToWorker('denied');
				return;
			}
			console.warn('[micPermission] probe(gUM) failed, keep unknown:', error);
		});
	} catch (error) {
		console.warn('[micPermission] probe error, keep unknown:', error);
	}
};

/**
 * syncMicPermissionToWorker: explore_more 模式下把 micPermission 状态同步到 worker 侧 cloudICP。
 */
ICPSDK_Dispatch_NoPlugin.prototype.syncMicPermissionToWorker = function (state) {
	try {
		if (cloudICP && cloudICP.config && -1 !== cloudICP.config["mode"].indexOf("explore_more")
			&& cloudICP.dispatch && cloudICP.dispatch.noplugin && cloudICP.dispatch.noplugin.setCloudICP) {
			cloudICP.dispatch.noplugin.setCloudICP('dispatch.device.micPermission', state);
		}
	} catch (error) {
		// 同步失败不影响页面侧状态
	}
};

/**
 * pauseMonitorVideo
 * @param {Object} param {
 *  cid: ,
 * 	opType: 
 * }
 */
ICPSDK_Dispatch_NoPlugin.prototype.pauseMonitorVideo = function (param) {
	cloudICP.util.LogInputParam(param);
	var tabPageId = param.tabPageId;
	if (param["value"] != undefined) {
		param = param.value;
	}

	if (undefined == param) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "pauseMonitorVideo: param is invalid"
		});
		return;
	}

	if (undefined == param["callback"] || typeof param["callback"] != "function") {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "pauseMonitorVideo: callback is not a function"
		});
		return;
	}

	var result = {
		"rsp": "-3",
		"desc": ""
	};

	if (!cloudICP.userInfo["isdn"]) {
		result["desc"] = "pauseMonitorVideo: The user does not logined";
		param["callback"](result);
		return;
	}

	if (-1 == cloudICP.config["mode"].indexOf("explore")) {
		result["desc"] = "pauseMonitorVideo: This API is not supported in this mode";
		param["callback"](result);
		return;
	}

	result["rsp"] = "-2";
	if (!cloudICP.util.checkCid(param["cid"])) {
		result["desc"] = "pauseMonitorVideo: The cid is invalid";
		param["callback"](result);
		return;
	}
	if ("play" != param["opType"] && "pause" != param["opType"]) {
		result["desc"] = "pauseMonitorVideo: opType is invalid";
		param["callback"](result);
		return;
	}

	const videoPlayer = _mediaWssMap.get(param["cid"]);
	if (!videoPlayer) {
		result["rsp"] = "-7";
		result["desc"] = "pauseMonitorVideo: The monitor does not exist";
		param["callback"](result);
		return;
	}
	if (videoPlayer && videoPlayer["player"]) {
		if (param["opType"] === "pause") {
			if (videoPlayer["player"].pauseStatus) {
				result["desc"] = "pauseMonitorVideo: The monitoring video has been paused";
				param["callback"](result);
				return;
			} else {
				videoPlayer["player"].pause();
				result["rsp"] = "0";
				result["desc"] = "";
				param["callback"](result);
			}
		}
		if (param["opType"] === "play") {
			if (videoPlayer["player"].pauseStatus) {
				videoPlayer["player"].pause();
				result["rsp"] = "0";
				result["desc"] = "";
				param["callback"](result);
			} else {
				result["desc"] = "pauseMonitorVideo: The monitoring video is playing";
				param["callback"](result);
				return;
			}
		}
	}
};

// 全局硬解并发闸门：同时使用硬件解码的会话数达到上限后，新会话显式指定软解，
// 避免并发超过硬件解码配额后由浏览器批量回退（软硬反复切换）导致 CPU 抖动与首帧拉长。
// 上限默认 16（覆盖 16 路目标容量），可通过 cloudICP.config.maxHardwareDecodeSessions 下调。
const DEFAULT_MAX_HARDWARE_DECODE_SESSIONS = 16;
var g_hardwareDecodeSessionCount = 0;

function acquireDecodeAcceleration(cid) {
	var limit = DEFAULT_MAX_HARDWARE_DECODE_SESSIONS;
	if (cloudICP && cloudICP.config && typeof cloudICP.config.maxHardwareDecodeSessions === 'number'
		&& cloudICP.config.maxHardwareDecodeSessions > 0) {
		limit = cloudICP.config.maxHardwareDecodeSessions;
	}
	if (g_hardwareDecodeSessionCount < limit) {
		g_hardwareDecodeSessionCount++;
		return 'prefer-hardware';
	}
	console.warn('[decode.gate] hardware decode sessions reached limit(' + limit + '), cid: ' + cid + ' use prefer-software.');
	return 'prefer-software';
}

function releaseDecodeAcceleration(_mediaWs) {
	if (_mediaWs && _mediaWs.decodeAcceleration === 'prefer-hardware') {
		g_hardwareDecodeSessionCount = Math.max(0, g_hardwareDecodeSessionCount - 1);
		_mediaWs.decodeAcceleration = null;
	}
}

function releaseMediaSdkServerWs(_mediaWs) {
	if(!_mediaWs) 
		return;

	// 本次关闭由页面结束业务发起：连接随后真正关闭时不再按"异常断开"处理
	_mediaWs.closedByRelease = true;
	releaseDecodeAcceleration(_mediaWs);

	if (_mediaWs.rtpHandleWorker) {	
		_mediaWs.rtpHandleWorker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP });		
		_mediaWs.rtpHandleWorker.terminate();
		_mediaWs.rtpHandleWorker = null;
	}
	if (_mediaWs.videoDecodeWorker) {		
		_mediaWs.videoDecodeWorker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP });		
		_mediaWs.videoDecodeWorker.terminate();
		_mediaWs.videoDecodeWorker = null;
	}
	if (_mediaWs.channel) {
		_mediaWs.channel.port1.close();
		_mediaWs.channel.port2.close();
		_mediaWs.channel = null;
	}
}

function ipToDomainCustom(ip) {
    // 直接将IP的每个部分拼接成字符串
    const ipParts = ip.split('.');
    const hexString = ipParts.join('');

    return `bdc${hexString}.eapp610.huawei.com:`;
}

// 监控自动重连：每个摄像头连续重连的次数（断开后重新发起监控算一次，画面稳定播放一段时间后清零）
const _monitorReconnectCounts = new Map();
// 监控媒体重建：每个摄像头连续“重建成功后不久又断开”的次数，超过上限后不再只重建媒体连接，改为挂断后重新发起监控
const _monitorRebuildCounts = new Map();
// 上次重连后的连接保持打开超过该时长，视为已经稳定，重连次数重新累计
const MONITOR_RECONNECT_STABLE_MS = 60000;
// 重建媒体连接后，在该时长内没有解出画面，视为本次重建失败
const MONITOR_MEDIA_REBUILD_TIMEOUT_MS = 15000;
// 呼叫类型和通话状态：取值与 SDK 工作线程里 callStatusMgr 的 MONITOR、"通话中"状态值一致
const SDK_CALL_TYPE_MONITOR = 4;
const SDK_CALL_STATE_IN_CALL = 2;

function getMonitorReconnectConfig() {
	const config = cloudICP.config || {};
	const isPositiveNumber = value => typeof value === 'number' && value > 0;
	const isCount = value => typeof value === 'number' && value >= 0 && Number.isFinite(value);
	return {
		// 默认开启；页面可设置 cloudICP.config.monitorAutoReconnect = false 关闭
		enabled: config.monitorAutoReconnect !== false,
		maxRetries: isCount(config.monitorReconnectMaxRetries) ? config.monitorReconnectMaxRetries : 3,
		delayMs: isPositiveNumber(config.monitorReconnectDelayMs) ? config.monitorReconnectDelayMs : 2000
	};
}

// 媒体连接异常断开（连接打开之后被对端或网络关闭，不是页面结束业务造成的）。
// 只做清理的话页面不知道这路业务已经中断，呼叫记录也一直停留在"通话中"；
// 监控场景下之后再对同一个摄像头发起监控会被当成重复监控而失败。
// 处理：监控类呼叫先只重建媒体连接（呼叫编号不变，页面无感知，见 rebuildMonitorMedia）；
// 重建没有恢复画面时，再按标准挂断流程结束该呼叫（平台侧释放、清理呼叫记录、页面收到 OnCallRelease），
// 并按配置用原来的参数自动重新发起监控（此时呼叫编号会变）。
// 非监控类音视频连接只做挂断，保持原有行为之外不自动重新发起业务。
function handleAbnormalMediaClose(connect, event) {
	const cid = event["cid"];
	const request = connect.monitorRequest;
	// 记下断开时的播放容器元素：等待期间页面把容器换成了别的元素（例如视频墙槽位复用）时不再重新发起
	const containerEl = request ? document.getElementById(request.playerContainerID) : null;
	const logWarn = logMsg => {
		cloudICP.util.log(typeof tabPageId === 'undefined' ? undefined : tabPageId, { "logLevel": "warn", "logMsg": 'cid=' + cid + ' ' + logMsg });
		console.warn('[abnormal media close] cid:', cid, logMsg);
	};
	const releaseAndReconnect = () => {
		const video = cloudICP.dispatch && cloudICP.dispatch.video;
		if (!video || typeof video.release !== 'function') {
			logWarn('release interface is unavailable, skip release and reconnect.');
			return;
		}
		let settled = false;
		new Promise(resolve => {
			// 工作线程里的释放请求最多重试 4 次、每次超时 10 秒，这里的等待时间要覆盖最坏情况
			const timer = setTimeout(() => { settled = true; resolve(null); }, 45000);
			try {
				video.release({ cid: cid, callback: data => {
					if (settled) return;
					settled = true;
					clearTimeout(timer);
					resolve(data);
				} });
			} catch (e) {
				settled = true;
				clearTimeout(timer);
				resolve(null);
			}
		}).then(data => {
			if (String(data && data["rsp"]) !== "0") {
				logWarn('release request failed, rsp: ' + (data ? data["rsp"] : 'none') + ', skip reconnect.');
				return;
			}
			const cfg = getMonitorReconnectConfig();
			if (!request || !cfg.enabled) return;

			let retries = _monitorReconnectCounts.get(request.to) || 0;
			if (Date.now() - connect.openedAt > MONITOR_RECONNECT_STABLE_MS) {
				retries = 0;
			}
			retries++;
			if (retries > cfg.maxRetries) {
				_monitorReconnectCounts.delete(request.to);
				logWarn('reconnect limit reached (' + cfg.maxRetries + '), stop reconnecting, camera: ' + request.to + '.');
				return;
			}
			_monitorReconnectCounts.set(request.to, retries);
			logWarn('reconnect monitor ' + retries + '/' + cfg.maxRetries + ' in ' + cfg.delayMs + 'ms, camera: ' + request.to + '.');
			setTimeout(() => {
				// 页面在等待期间已经移除或替换了播放容器：不再重新发起
				if (document.getElementById(request.playerContainerID) !== containerEl) {
					logWarn('player container is gone, skip reconnect, camera: ' + request.to + '.');
					return;
				}
				try {
					video.monitorVideo(Object.assign({}, request, { callback: result => {
						if (String(result && result["rsp"]) !== "0") {
							logWarn('reconnect monitor failed, rsp: ' + (result ? result["rsp"] : 'none') + ', desc: ' + (result && result["desc"]));
						}
					} }));
				} catch (e) {
					logWarn('reconnect monitor error: ' + (e && e.message));
				}
			}, cfg.delayMs);
		});
	};

	logWarn('media websocket closed unexpectedly, code: ' + event["code"] + ', reason: ' + (event["reason"] || ''));
	// 只有音视频连接走挂断流程；纯音频连接（语音、组呼等）不属于视频挂断接口的处理范围，保持原有行为
	if (connect.busnessType !== "audioAndVideo") return;

	// 稍等片刻再确认：如果这路呼叫已经被释放（页面或对端刚结束了业务，释放通知先于关闭事件到达），不再处理
	setTimeout(() => {
		getCallRecord(cid).then(record => {
			if (!record || record.callState != SDK_CALL_STATE_IN_CALL) {
				logWarn('call is not in progress any more, skip release and reconnect.');
				return;
			}
			const cfg = getMonitorReconnectConfig();
			const rebuilt = (request && cfg.enabled) ? rebuildMonitorMedia(connect, cfg, logWarn) : null;
			if (rebuilt) {
				// 'ok'（已恢复）和 'cancel'（呼叫或这路监控已结束）到此为止；'fail' 时改走挂断流程
				rebuilt.then(result => {
					if (result === 'fail') releaseAndReconnect();
				});
				return;
			}
			releaseAndReconnect();
		});
	}, 1000);
}

// 只重建媒体连接：呼叫和呼叫编号保持不变，页面不会收到挂断和新呼叫事件。
// 重新建连使用和首次建连时相同的参数，走页面收到 STARTMEDIA 时的同一段建连代码，媒体服务器按视频、音频流标识认出原来的呼叫并继续发数据。
// 返回一个 Promise，结果为 'ok'（已恢复出图）、'fail'（多次重建都没有恢复画面，需要改走挂断流程）或 'cancel'（呼叫已结束或页面已结束这路监控）。
// 不适用时返回 null：同一条媒体连接上挂了多个播放器（重复监控）时，只重建这一个播放器不能恢复其余窗口。
function rebuildMonitorMedia(connect, cfg, logWarn) {
	const cid = connect.cid;
	const param = connect.startParam;
	const hanndleData = connect.hanndleData;
	if (!param || typeof hanndleData !== 'function' || (connect.videoPlayers && connect.videoPlayers.length > 1)) return null;

	// 重建成功后不久又断开的情况连续出现：不再只重建媒体连接，交给挂断后重新发起监控处理
	let rounds = _monitorRebuildCounts.get(connect.monitorRequest.to) || 0;
	if (connect.openedAt && Date.now() - connect.openedAt > MONITOR_RECONNECT_STABLE_MS) {
		rounds = 0;
	}
	if (rounds >= cfg.maxRetries) {
		logWarn('media connection dropped shortly after the last rebuild ' + rounds + ' times (limit ' + cfg.maxRetries + '), skip media rebuild.');
		return null;
	}
	_monitorRebuildCounts.set(connect.monitorRequest.to, rounds + 1);

	const maxAttempts = Math.max(1, cfg.maxRetries);
	return new Promise(resolve => {
		let attempt = 0;
		let done = false;
		// 当前这次重建出来的连接；它关闭或解出画面的结果通过 mediaRebuildProbe 回调到这里
		let current = null;
		let timer = null;
		const finish = result => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			if (current) current.mediaRebuildProbe = null;
			resolve(result);
		};
		// 结束当前这次尝试：之后的关闭事件不再回调到这里。按页面结束业务的方式关闭这条连接，
		// 让原有的关闭处理停掉播放器、回收 worker 并清理登记，避免残留的播放器和登记影响之后的重新发起监控
		const dropCurrent = () => {
			clearTimeout(timer);
			if (current) {
				current.mediaRebuildProbe = null;
				current.closedByRelease = true;
				current.onclose({ code: 0, cid: cid });
				current = null;
			}
		};
		const tryOnce = () => {
			if (done) return;
			attempt++;
			let rebuilt = null;
			try {
				rebuilt = cloudICP.dispatch.noplugin.buildWebsocketCon(param, connect.busnessType, hanndleData);
			} catch (e) {
				logWarn('media rebuild error: ' + (e && e.message));
			}
			if (done) {
				// 等待建连期间页面结束了这路监控：直接回收刚建出来的连接
				if (rebuilt) releaseMediaSdkServerWs(rebuilt);
				return;
			}
			if (!rebuilt) {
				next();
				return;
			}
			current = rebuilt;
			const probe = {
				closed: byRelease => {
					if (current && current.mediaRebuildProbe === probe) {
						current = null;
						if (byRelease) {
							logWarn('media rebuild was released, stop rebuild.');
							finish('cancel');
						} else {
							logWarn('media rebuild attempt ' + attempt + ' failed: websocket closed.');
							next();
						}
					}
				},
				firstFrame: () => {
					if (done || !current || current.mediaRebuildProbe !== probe) return;
					// 建连期间这路呼叫可能已经被页面结束：恢复出图后再确认一次呼叫仍在通话中
					current.mediaRebuildProbe = null;
					getCallRecord(cid).then(record => {
						if (done) return;
						if (!record || record.callState != SDK_CALL_STATE_IN_CALL) {
							dropCurrent();
							finish('cancel');
							return;
						}
						clearTimeout(timer);
						current = null;
						logWarn('media rebuilt and video recovered on attempt ' + attempt + ', call id unchanged.');
						finish('ok');
					});
				}
			};
			current.mediaRebuildProbe = probe;
			// 连接打不开，或打开后迟迟没有解出画面：按本次失败处理
			timer = setTimeout(() => {
				if (done || !current || current.mediaRebuildProbe !== probe) return;
				logWarn('media rebuild attempt ' + attempt + ' failed: no video in ' + MONITOR_MEDIA_REBUILD_TIMEOUT_MS + 'ms.');
				dropCurrent();
				next();
			}, MONITOR_MEDIA_REBUILD_TIMEOUT_MS);
		};
		const next = () => {
			if (done) return;
			if (attempt >= maxAttempts) {
				finish('fail');
				return;
			}
			setTimeout(tryOnce, cfg.delayMs);
		};
		tryOnce();
	});
}

// 读取 SDK 里的呼叫记录。多窗口模式下记录保存在工作线程里，单窗口模式下直接在本页面的 cloudICP.util 中
function getCallRecord(cid) {
	return new Promise(resolve => {
		const manager = cloudICP.util && cloudICP.util.callStatusMgr;
		if (manager && manager.allCalls) {
			resolve(manager.allCalls[cid]);
			return;
		}
		const noplugin = cloudICP.dispatch && cloudICP.dispatch.noplugin;
		if (!noplugin || typeof noplugin.callCloudICP !== 'function' || typeof cid === 'undefined') {
			resolve(null);
			return;
		}
		let settled = false;
		const timer = setTimeout(() => { settled = true; resolve(null); }, 5000);
		try {
			noplugin.callCloudICP('util.callStatusMgr.allCalls', [], data => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				resolve(data && data.data ? data.data[cid] : null);
			});
		} catch (e) {
			settled = true;
			clearTimeout(timer);
			resolve(null);
		}
	});
}
ICPSDK_Dispatch_NoPlugin.prototype.buildWebsocketCon = function (param, type, hanndleData) {
	let _mediaSDKServerWs = {};
	// let isScan = false;
	let MspPlayer = null;
	let videoCapture = null;
	let videoDecodeWorker = null;
	let rtpHandleWorker = null;
	let channel = null;
	var videoArr = null;
	var videoSsrc = null;
	var audioArr = null;
	var audioSsrc = null;
	var wssUrl = null;
	var tabPageId;
	var bccDomain = "eapp610.huawei.com:";
	var mdcip = null;
	var supportBdcDomain = cloudICP.userInfo["param"] === "bdc" ? true : false;
	if (!cloudICP.userInfo["param"] || !cloudICP.userInfo["ws"]) {
		console.log('[WARN] buildWebsocketCon: userInfo.param/ws empty, fallback to default domain (window without login context?)');
	}
	if (cloudICP.userInfo["ws"]) {
		wsAddr = cloudICP.userInfo["ws"].split(",");
		mdcip = wsAddr[0];
	}

	if (type == "audioAndVideo") {
		videoArr = param["server_video"].split(",");
		if (supportBdcDomain && videoArr[0] != "0.0.0.0" && videoArr[0] != mdcip) {
			bccDomain = ipToDomainCustom(videoArr[0]);
		}
		videoSsrc = param["video_ssrc"];
		audioSsrc = param["audio_ssrc"];
		wssUrl = "wss://"+ bccDomain + videoArr[1];
		rtpHandleWorker = new Worker('js/worker/rtp.handle.worker.js'); //, {type : 'module'}
		videoDecodeWorker = new Worker('js/worker/video.play.worker.js', {type : 'module'}); //, {type : 'module'}
		channel = new MessageChannel();
	} else if (type == "audio") {
		audioArr = param["server"].split(",");
		if (supportBdcDomain && audioArr[0] != "0.0.0.0" && audioArr[0] != mdcip) {
			bccDomain = ipToDomainCustom(audioArr[0]);
		}
		audioSsrc = param["audio_ssrc"];
		wssUrl = "wss://"+ bccDomain + audioArr[1];
		rtpHandleWorker = new Worker('js/worker/rtp.handle.worker.js'); //, {type : 'module'}
	}
	var curTime = cloudICP.util.getCurrentDate();
	if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToMediaSDKServer: WebSocket connect begin.")) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "info",
			"logMsg": 'connectToMediaSDKServer: WebSocket connect begin.'
		});
	};
	cloudICP.util.log(tabPageId, {
		"logLevel": "info",
		"logMsg": 'cid=' + param["cid"] + ' start new websocket for recv rtp data.'
	});

	_mediaSDKServerWs.channel = channel;	
	_mediaSDKServerWs.rtpHandleWorker = rtpHandleWorker;
	_mediaSDKServerWs.videoDecodeWorker = videoDecodeWorker;
	_mediaSDKServerWs.cid = param["cid"];
	_mediaSDKServerWs.wssUrl = wssUrl;
	_mediaSDKServerWs.busnessType = type;
	// 记下本次建连的参数和播放器创建函数：监控媒体连接异常断开后，用同样的参数重建媒体连接（呼叫编号不变）
	_mediaSDKServerWs.startParam = param;
	_mediaSDKServerWs.hanndleData = hanndleData;
	// 由监控媒体重建流程创建的连接上会设置回调对象（rebuildMonitorMedia），用来判定这次重建是否成功
	_mediaSDKServerWs.mediaRebuildProbe = null;
	// 监控类连接：记下发起监控时使用的参数，媒体连接异常断开后按同样的参数重新发起。
	// 只处理视频监控这一类呼叫，视频点呼、视频分发、视频会议等不会重新发起
	if (param.call && param.call.callType == SDK_CALL_TYPE_MONITOR && param.windowInfos && param.windowInfos["playerContainerID"]) {
		const windowInfo = param.windowInfos;
		const monitorParam = {};
		for (const key of ["fmt", "mute", "confirm", "camera"]) {
			if (undefined !== windowInfo[key]) monitorParam[key] = windowInfo[key];
		}
		_mediaSDKServerWs.monitorRequest = {
			to: param["callee"],
			playerContainerID: windowInfo["playerContainerID"],
			monitorParam: monitorParam
		};
	}
	_mediaSDKServerWs.renderingFlag = false;
	_mediaSDKServerWs.bitmap = null;
	_mediaSDKServerWs.cutdownCount = 0;
	_mediaSDKServerWs.renderCountTotal = 0;
	_mediaSDKServerWs.renderTimeTotal = 0;
	if (typeof MozWebSocket == "undefined") {
		_mediaSDKServerWs.binaryType = 'arraybuffer';
	}
	
	// 主线程创建管道
	cloudICP.util.log(tabPageId, {
		"logLevel": "info",
		"logMsg": 'created rtp.handle.worker.js'
	});

	if(!rtpHandleWorker) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": 'cid=' + param["cid"] + ' create rtpHandleWorker failure.'
		});
		if (channel) {
			channel.port1.close();
			channel.port2.close();
			channel = null;
		}
		if (videoDecodeWorker) {			
			videoDecodeWorker.terminate();
			videoDecodeWorker = null;
		}
		return;
	}	

	// 关闭websocket连接
	_mediaSDKServerWs.onclose = function (event) {
		// 连接打开之后、又不是页面结束业务造成的关闭：属于异常断开，需要结束呼叫并（监控类）尝试恢复
		const abnormal = this.erroredWhileOpen || (this.readyState === 1 && !this.closedByRelease);
		// 标记连接已关闭：hanndleData 等待播放容器期间断连时，据此终止创建采集和播放器
		this.readyState = 0;
		cloudICP.util.log(tabPageId, {
			"logLevel": "info",
			"logMsg": 'cid=' + event["cid"] + ' websocket status: close.'
		});	
		if (_mediaWssMap.has(event["cid"])) {
			let mediaItem = _mediaWssMap.get(event["cid"]);
			if (mediaItem["player"]) {
				mediaItem["player"].stop();
				mediaItem["player"] = null;
				MspPlayer = null;
			}
			if (mediaItem["capture"]) {
				mediaItem["capture"].stop();
				mediaItem["capture"] = null;
			}
			if (mediaItem["connect"]) {
				releaseMediaSdkServerWs(mediaItem["connect"]);
			}
			_mediaWssMap.delete(event["cid"]);
		} else {
			// 建连阶段（cid 尚未入 _mediaWssMap）就断开：直接回收本连接的 worker、channel
			releaseMediaSdkServerWs(this);
		}

		var curTime = cloudICP.util.getCurrentDate();
		if (event.code === 1000) {
			if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "]" + " The connection is closed.")) {
				console.log("[INFO][" + curTime + "]" + "The connection is closed.");
				let logContent = "[INFO][" + curTime + "]" + "The connection is closed.";
				serverLogger("info", logContent);
			}
		} else if (event.code === 1002) {
			if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] code:" + event.code + " reason: The protocol is wrong and the connection is closed.")) {
				console.error("[INFO][" + curTime + "] code:" + event.code + " reason: The protocol is wrong and the connection is closed.");

				let logContent = "[INFO][" + curTime + "] code:" + event.code + " reason: The protocol is wrong and the connection is closed.";
				serverLogger("info", logContent);
			}
		} else if (event.code === 1006) {
			if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] code:" + event.code + " reason: The connection is closed and the connection cannot be established.")) {
				console.error("[INFO][" + curTime + "] code:" + event.code + " reason: The connection is closed and the connection cannot be established.");
			let logContent = "[INFO][" + curTime + "] code:" + event.code + " reason: The connection is closed and the connection cannot be established.";
			serverLogger("info", logContent);
			}
		} else if (event.code === 1011) {
			if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] code:" + event.code + " reason: The server is wrong and the request could not be completed.")) {
				console.error("[INFO][" + curTime + "] code:" + event.code + " reason: The server is wrong and the request could not be completed.");

			let logContent = "[INFO][" + curTime + "] code:" + event.code + " reason: The server is wrong and the request could not be completed.";
			serverLogger("info", logContent);
			
			}
		} else {
			if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] code:" + event.code + " The connection is closed.")) {
				console.error("[INFO][" + curTime + "] code:" + event.code + " The connection is closed.");
				let logContent = "[INFO][" + curTime + "] code:" + event.code + " The connection is closed.";
				serverLogger("info", logContent);
			}
		}

		if (this.mediaRebuildProbe) {
			// 由监控媒体重建流程创建的连接：关闭结果交给重建流程判定，不再进入异常断开处理
			this.mediaRebuildProbe.closed(this.releasedByPage === true);
		} else if (abnormal) {
			handleAbnormalMediaClose(this, event);
		}
		_mediaSDKServerWs = null;
		cloudICP.util.log(tabPageId, {
			"logLevel": "info",
			"logMsg": '已经关闭ws.'
		});
	};
	

	_mediaSDKServerWs.send = function (value) {
		if (_mediaSDKServerWs.rtpHandleWorker) {
			_mediaSDKServerWs.rtpHandleWorker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.SEND_RTP_DATA, data: value });
		}
	}

	// 监听sdkserver ws错误事件
	_mediaSDKServerWs.onerror = function (event) {
		// 连接出错后一定还会收到关闭事件：记下出错时连接是否已打开，随后的 onclose 据此识别异常断开
		this.erroredWhileOpen = (this.readyState === 1 || this.erroredWhileOpen) && !this.closedByRelease;
		// 标记连接已关闭：hanndleData 等待播放容器期间断连时，据此终止创建采集和播放器
		this.readyState = 0;
		cloudICP.util.log(tabPageId, {
			"logLevel": "info",
			"logMsg": 'cid=' + event["cid"] + ' websocket status: error.'
		});
		if (_mediaWssMap.has(event["cid"])) {
			let mediaItem = _mediaWssMap.get(event["cid"]);
			if (mediaItem["player"]) {
				mediaItem["player"].stop();
				mediaItem["player"] = null;
				MspPlayer = null;
			}
			if (mediaItem["capture"]) {
				mediaItem["capture"].stop();
				mediaItem["capture"] = null;
			}
			if (mediaItem["connect"]) {
				releaseMediaSdkServerWs(mediaItem["connect"]);
			}
			_mediaWssMap.delete(event["cid"]);
		}

		// 清除画面
		const domName = `playDom-${event["cid"]}`;
		const container = document.getElementById(domName);
		if (container) {
			container.remove();
		}

		var curTime = cloudICP.util.getCurrentDate();
		if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] code:" + event.code + " connectToMediaSDKServer: WebSocket error observed.")) {
			console.error("[INFO][" + curTime + "] connectToMediaSDKServer: WebSocket error observed.");
			let logContent = "[INFO][" + curTime + "] connectToMediaSDKServer: WebSocket error observed.";
			serverLogger("info", logContent);
		};
	};

	// 将端口传递给两个Worker，启动worker间的channel message 通道。
	if (type == 'audioAndVideo') {
		rtpHandleWorker.postMessage({ 
			type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL, 
			port: channel.port1 
		}, [channel.port1]);
	}
	
	if (videoDecodeWorker) {
		videoDecodeWorker.postMessage({ 
			type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL, 
			port: channel.port2 
		}, [channel.port2]);

		// 在途帧限流：一帧被丢弃或渲染完成后通知解码 worker，允许其发送下一帧
		function ackYuvDataConsumed(worker, seq) {
			try {
				if (worker) {
					worker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA_ACK, seq: seq });
				}
			} catch (e) {
				// 发送失败时 worker 侧只能等超时放行，会周期性掉帧，必须留痕
				cloudICP.util.log(tabPageId, {
					"logLevel": "warn",
					"logMsg": 'ack yuv consumed failed: ' + (e && e.message)
				});
			}
		}
		// DEMUX 通路背压应答：渲染完一帧 webcodecs 解码帧后通知解码 worker 放行下一帧
		function ackDemuxDataConsumed(worker, seq) {
			try {
				if (worker) {
					worker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA_ACK, seq: seq });
				}
			} catch (e) {
				cloudICP.util.log(tabPageId, {
					"logLevel": "warn",
					"logMsg": 'ack demux consumed failed: ' + (e && e.message)
				});
			}
		}
		// 音视频流数据，解码worker，接收decoder worker发来的消息
		videoDecodeWorker.onmessage = function (event) {
			const resultVal = event.data;
			switch(resultVal.type){
				case ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA:
					// 重建的媒体连接第一次解出画面：通知重建流程本次重建成功
					if (_mediaSDKServerWs.mediaRebuildProbe) {
						_mediaSDKServerWs.mediaRebuildProbe.firstFrame();
					}
					if(true == videoDecodeWorker.firstYuvdata) {
						cloudICP.util.log(tabPageId, {
							"logLevel": "info",
							"logMsg": 'decode over, render pic now.'
						});
						videoDecodeWorker.firstYuvdata = false;
					}
					if (!resultVal.data) {
						ackYuvDataConsumed(event.target, resultVal.seq);
						return;
					}
					_mediaSDKServerWs.renderingFlag = true;
					_mediaSDKServerWs.bitmap = resultVal;
					_mediaSDKServerWs.renderCountTotal++;
						_mediaSDKServerWs.renderStartTime = performance.now();
						(() => {
							// 渲染回调需保证 releasing 标志一定复位，避免单帧异常导致后续全部被 cutdown 丢弃（画面冻结）
							try {
								// 挂断清理可能已把 ws 置 null，渲染回调需判空防护
								if (_mediaSDKServerWs && _mediaSDKServerWs.bitmap) {
								for(let i = 0; i < _mediaSDKServerWs.videoPlayers.length; i++ ) {
									let Obj = _mediaWssMap.get(_mediaSDKServerWs.videoPlayers[i].rtpCID);
									if (Obj) {
										Obj.width = _mediaSDKServerWs.bitmap.width;
										Obj.height = _mediaSDKServerWs.bitmap.height;
										_mediaWssMap.set(_mediaSDKServerWs.videoPlayers[i].rtpCID, Obj);
									}
									let player = _mediaSDKServerWs.videoPlayers[i];
									// 逐个窗口同步上传紧凑 YUV420P。任一路不可用时只跳过本窗口，最后统一回送 130。
									if (!switchPlayerRenderToGL(player, 'gl-yuv')) continue;
									try {
										player.handleYUVData(resultVal.data, resultVal.size,
											resultVal.pts, resultVal.width, resultVal.height, 0, 1);
									} catch (error) {
										handlePlayerRenderError(player, error);
									}
								}
								_mediaSDKServerWs.renderTimeTotal += (performance.now() - _mediaSDKServerWs.renderStartTime);
								if (0 == _mediaSDKServerWs.renderCountTotal % 100) {
									cloudICP.util.log(tabPageId, {
											"logLevel": "info",
											"logMsg": '[Efficiency_Statistics][video.render] cid: ' + _mediaSDKServerWs.cid + ' , afterDecode render one pic use time:' + (_mediaSDKServerWs.renderTimeTotal / 100) + 'ms'
									});
									_mediaSDKServerWs.renderTimeTotal = 0;
									_mediaSDKServerWs.renderCountTotal = 0;
								}	
							}
							} finally {
								if (_mediaSDKServerWs) {
									_mediaSDKServerWs.bitmap = null;
									_mediaSDKServerWs.renderingFlag = false;
								}
								ackYuvDataConsumed(event.target, resultVal.seq);
							}
						})();
					break;
				case ACTION_MSG_TYPE.DATA_TYPE.DECODE_TIER_CHANGED: {
					// 只接受本次连接的解码线程。保存类型，供同一监控流后续新加入的播放器选择通道。
					if (_mediaSDKServerWs && _mediaSDKServerWs.videoDecodeWorker === event.target &&
						(resultVal.tier === 1 || resultVal.tier === 2)) {
						const mode = resultVal.tier === 2 ? 'gl-yuv' : 'gl-frame';
						_mediaSDKServerWs.__renderMode = mode;
						for (const player of _mediaSDKServerWs.videoPlayers || []) {
							switchPlayerRenderToGL(player, mode);
						}
					}
					break;
				}
				case ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA: {
					// 重建的媒体连接第一次解出画面：通知重建流程本次重建成功
					if (_mediaSDKServerWs.mediaRebuildProbe) {
						_mediaSDKServerWs.mediaRebuildProbe.firstFrame();
					}
					if(true == videoDecodeWorker.firstDemuxdata) {
						cloudICP.util.log(tabPageId, {
							"logLevel": "info",
							"logMsg": 'webcodecs over, render pic now.'
						});
						videoDecodeWorker.firstDemuxdata = false;
					}
					if (!resultVal.frameDecData || typeof resultVal.frameDecData.close !== 'function') {
						ackDemuxDataConsumed(event.target, resultVal.seq);
						return;
					}
					const frameDecData = resultVal.frameDecData;
					_mediaSDKServerWs.renderingFlag = true;
					_mediaSDKServerWs.bitmap = resultVal;
					_mediaSDKServerWs.renderCountTotal++;
						_mediaSDKServerWs.renderStartTime = performance.now();
						(() => {
							// 挂断清理可能已把 ws 置 null，渲染回调需判空防护
							try {
								if (_mediaSDKServerWs && _mediaSDKServerWs.bitmap && _mediaSDKServerWs.bitmap.frameDecData) {
								for(let i = 0; i < _mediaSDKServerWs.videoPlayers.length; i++ ) {
									let Obj = _mediaWssMap.get(_mediaSDKServerWs.videoPlayers[i].rtpCID);
									if (Obj) {
										Obj.width = _mediaSDKServerWs.bitmap.frameDecData.displayWidth;
										Obj.height = _mediaSDKServerWs.bitmap.frameDecData.displayHeight;
										_mediaWssMap.set(_mediaSDKServerWs.videoPlayers[i].rtpCID, Obj);
									}
									const player = _mediaSDKServerWs.videoPlayers[i];
									// 132 只影响后续软解帧。未通知时沿用原 2D 绘制，多个窗口共同借用一帧。
									if (player.stopStatus) continue;
									if (_mediaSDKServerWs.__renderMode === 'gl-frame' &&
										!switchPlayerRenderToGL(player, 'gl-frame')) continue;
									try {
										// 让播放器统一处理容器重挂、旋转和窗口适配，所有消费者返回后再关闭帧。
										player.handleFrame(frameDecData, false);
									} catch (error) {
										handlePlayerRenderError(player, error);
									}
								}
								_mediaSDKServerWs.renderTimeTotal += (performance.now() - _mediaSDKServerWs.renderStartTime);
								if (0 == _mediaSDKServerWs.renderCountTotal % 100) {
									cloudICP.util.log(tabPageId, {
											"logLevel": "info",
											"logMsg": '[Efficiency_Statistics][video.render] cid: ' + _mediaSDKServerWs.cid + ' , afterDecode render one pic use time:' + (_mediaSDKServerWs.renderTimeTotal / 100) + 'ms'
									});
									_mediaSDKServerWs.renderTimeTotal = 0;
									_mediaSDKServerWs.renderCountTotal = 0;
								}
							}
							} finally {
								// 解码线程已转移所有权。无窗口、丢帧和异常路径也在这里关闭一次，然后回送 131。
								try {
									if (frameDecData && !frameDecData.closed) {
										frameDecData.close();
									}
								} catch (e) { }
								if (_mediaSDKServerWs) {
									_mediaSDKServerWs.bitmap = null;
									_mediaSDKServerWs.renderingFlag = false;
								}
								ackDemuxDataConsumed(event.target, resultVal.seq);
							}
						})();
					break;
				}
				case ACTION_MSG_TYPE.DATA_TYPE.AUDIO_DATA:
					if (resultVal.cid) {							
						var retEvent = {
							"eventName": "onMediaNotify",
							"rsp": "0",
							"value": {
								"cid": resultVal["cid"],
								"format": 'PCM',
								"data": new Uint8Array(resultVal.start)
							}
						}
						if ((-1 !== cloudICP.config["mode"].indexOf("explore_more")) && typeof funcMap[mediadataFuncId] === 'function') {
							funcMap[mediadataFuncId](retEvent);
						} else {
							cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["onMediaNotify"](retEvent);
						}
					}
					for(let i = 0; i < _mediaSDKServerWs.videoPlayers.length; i++ ) {
						_mediaSDKServerWs.videoPlayers[i].handleAudioData(resultVal.start, resultVal.size, resultVal.pts, 1);
					}
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.SEND_RTP_DATA:
					videoCapture.handleRtpData(resultVal.start, resultVal.size, 1);
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.RSP_MSG:
						cloudICP.util.log(tabPageId, {
							"logLevel": "info",
							"logMsg": 'Recv Worker interface response message:' + event.data
						});
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.WORKER_RECV_RTP_IS_READY:
						cloudICP.util.log(tabPageId, {
							"logLevel": "info",
							"logMsg": 'worker is ready recv rtp data.'
						});
					_mediaSDKServerWs.workerIsReady = true;
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.H264_H265_DATA:
					for(let i = 0; i < _mediaSDKServerWs.videoPlayers.length; i++ ) {
						_mediaSDKServerWs.videoPlayers[i].saveDemuxData(resultVal.videodata, resultVal.frametype);
					}
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.REQUEST_WASM_FALLBACK:
					// 解码降级：webcodecs 硬解/软解均无画面时，重建解码 worker，切 wasm 软解
					rebuildVideoDecodeWorkerToWasm(resultVal.reason);
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.DEGRADE_LOG:
					// 解码 worker 的降级诊断日志落盘（worker console 不进入 serverLogger 文件）
					cloudICP.util.log(tabPageId, {
						"logLevel": "warn",
						"logMsg": '[video.worker][degrade] cid=' + resultVal.cid + ' ' + resultVal.msg
					});
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.VIDEO_INFO_RESULT:
					let Obj = _mediaWssMap.get(resultVal.cid);  
					const width = Obj ? Obj.width : 640;
					const height = Obj ? Obj.height : 480;
	
					const getFmtByWidthAndHeight = (width, height) => {
						const fmt = {
							"0": { width: 176, height: 144 },
							"1": { width: 352, height: 288 },
							"2": { width: 640, height: 480 },
							"3": { width: 1280, height: 720 },
							"4": { width: 1920, height: 1080 },
							"5": { width: 2560, height: 1440 },
							"6": { width: 4096, height: 2160 },
						}
						//按宽乘以高进行大小比较 考虑宽高是竖屏的情况
						const widthHeight = width * height;
						let matchedKey = "2"; // 默认返回640x480
						for(let key in fmt) {
							//找到最大的满足条件的fmt（即小于等于输入分辨率的最大分辨率）
							if(fmt[key].width * fmt[key].height <= widthHeight) {
								matchedKey = key;
							} else {
								// 一旦超过输入分辨率就停止，返回上一个匹配的
								break;
							}
						}
						return matchedKey;
					}
	
					if (resultVal.videoInfo && typeof resultVal.videoInfo === 'object') {
						resultVal.videoInfo.fmt = getFmtByWidthAndHeight(width, height);
					} else {
						console.warn("OnQueryVideoInfoResult: videoInfo is null (wasm not ready or info invalid), cid=", resultVal.cid);
					}
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						var retEvent;
						if (resultVal && resultVal.videoInfo && typeof resultVal.videoInfo === 'object')  // 修改判断条件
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
					else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) {
						const funcId = `func_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
						const message = {
							type: "SendVideoInfoResult",
							tabPageId: tabPageId,
							value: {
								funcId,
								resultVal: resultVal
							},
						};
					
						window.myWorker.port.postMessage([json2String(message)]);
					}
				break;
				case ACTION_MSG_TYPE.DATA_TYPE.CALLBACK_AUDIO_STREAM_DATA:
				case ACTION_MSG_TYPE.DATA_TYPE.CALLBACK_VIDEO_STREAM_DATA:
				{												
					var retEvent = {
						"eventName": "onMediaNotify",
						"rsp": "0",
						"value": {
							"cid": resultVal["cid"],
							"format": resultVal["format"],
							"data": resultVal["data"]
						}
					}
					if ( (-1 !== cloudICP.config["mode"].indexOf("explore_more")) && typeof funcMap[mediadataFuncId] === 'function') {
						funcMap[mediadataFuncId](retEvent);
					} else {
						cloudICP.dispatch.event.EVENT_LIST["MSPNotify"]["onMediaNotify"](retEvent);
					}
				}
				break;
				default:
				break;
			}
		};
	}
	
	// 解码降级：重建 video.play.worker，按 wasm 软解继续。
	// 仅重建解码侧 worker/channel，websocket 与 rtp.handle.worker 保持不动；重建期间 rtp 包由 rtp worker 缓存，解码初始化完成后恢复。
	async function rebuildVideoDecodeWorkerToWasm(reason) {
		if (!_mediaSDKServerWs || !videoDecodeWorker || _mediaSDKServerWs.videoDecodeWorker !== videoDecodeWorker) {
			return;
		}
		const cid = param["cid"];
		// 旧 Worker 可能未先发出 132。按原重建时序切换所有已挂载窗口，后续 YUV 继续沿用此通道。
		_mediaSDKServerWs.__renderMode = 'gl-yuv';
		if (_mediaSDKServerWs.videoPlayers) {
			for (let i = 0; i < _mediaSDKServerWs.videoPlayers.length; i++) {
				switchPlayerRenderToGL(_mediaSDKServerWs.videoPlayers[i], 'gl-yuv');
			}
		}
		cloudICP.util.log(tabPageId, {
			"logLevel": "warn",
			"logMsg": 'cid=' + cid + ' decode degrade: rebuild video worker to wasm, reason: ' + reason
		});
		console.warn('[rebuildVideoDecodeWorkerToWasm] cid:', cid, ', reason:', reason, ', tier -> wasm');
		// 切 wasm 软解后不再占用硬件解码名额，归还给后续会话
		releaseDecodeAcceleration(_mediaSDKServerWs);
		// 复用旧 worker 的消息回调（其闭包引用外层 videoDecodeWorker 变量，重建后自动指向新 worker）
		const oldHandler = videoDecodeWorker.onmessage;
		try {
			videoDecodeWorker.onmessage = null;
			videoDecodeWorker.terminate();
		} catch (e) {
			console.warn('[rebuildVideoDecodeWorkerToWasm] terminate old worker failed, cid:', cid, e);
		}
		// 旧通道随旧 worker 一起废弃
		if (channel) {
			try { channel.port1.close(); } catch (e) { }
			try { channel.port2.close(); } catch (e) { }
		}

		try {
			const newWorker = new Worker('js/worker/video.play.worker.js', {type : 'module'});
			const newChannel = new MessageChannel();
			videoDecodeWorker = newWorker;
			channel = newChannel;
			_mediaSDKServerWs.videoDecodeWorker = newWorker;
			_mediaSDKServerWs.channel = newChannel;
			newWorker.onmessage = oldHandler;

			// 先更新 rtp.handle.worker 的解码通道：其内部会重置就绪标志并缓存新收到的 RTP，
			// 等新解码 worker 初始化完成（DECODE_WORKER_INIT_WASM_OVER）后再放行
			rtpHandleWorker.postMessage({
				type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL,
				port: newChannel.port1
			}, [newChannel.port1]);
			newWorker.postMessage({
				type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL,
				port: newChannel.port2
			}, [newChannel.port2]);

			// 采集器（摄像头/麦克风上行）重新绑定新的解码 worker
			const wssObj = _mediaWssMap.get(cid);
			if (wssObj && wssObj.capture) {
				videoCapture = wssObj.capture;
				videoCapture.setVideoWorker(newWorker);
			}
			if (wssObj) {
				wssObj.videoDecodeWorker = newWorker;
				_mediaWssMap.set(cid, wssObj);
			}

			// 强制 wasm 软解模式重新初始化：新 worker 内为全新 wasm 实例，_InitDecoder 首次调用
			const wasmCfg = Object.assign({}, (_mediaSDKServerWs.mspPlayConfig || {}));
			wasmCfg.decodeMode = 0;        // 0--wasm解码  1--webcodecs解码
			wasmCfg.useWebcodecs = false;
			wasmCfg.systemType = cloudICP.config.systemType;
			_mediaSDKServerWs.mspPlayConfig = wasmCfg;
			newWorker.firstDemuxdata = true;
			newWorker.firstYuvdata = true;
			newWorker.postMessage({
				type: ACTION_MSG_TYPE.DATA_TYPE.INIT_WORKER_VIDEO_DECODER,
				mspPlayConfig: wasmCfg,
				cid: cid,
				debug: sessionStorage.getItem('isDebug') == 1 ? true : false
			});
			console.warn('[rebuildVideoDecodeWorkerToWasm] rebuild done, cid:', cid);
		} catch (e) {
			console.error('[rebuildVideoDecodeWorkerToWasm] rebuild failed, cid:', cid, e);
		}
	}

	// 通知 rtp worker 创建与bdc之间的websocket链接	
	var websocketParam = {
		wssUrl: wssUrl,
		videoArr: videoArr,
		videoSsrc: videoSsrc,
		audioArr: audioArr,
		audioSsrc: audioSsrc,
		type: type,
		cid: param.cid,
	};
	rtpHandleWorker.postMessage({ 
		type: ACTION_MSG_TYPE.DATA_TYPE.CREATE_WEBSOCKET_TO_BDC, 
		websocketParam: websocketParam 
	});
	cloudICP.util.log(tabPageId, {
		"logLevel": "info",
		"logMsg": 'rtp.handle.worker开始建立连接：' + wssUrl
	});
	
	// rtp包收发处理worker，接收rtp handle worker发来的消息
	let audioPlayErrorLogTime = 0; // 音频包送播放器异常的日志限流时间戳
	rtpHandleWorker.onmessage = async function (event) {
		const resultVal = event.data;
		switch(resultVal.type){
			case ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ONPEN: {//websocket接通 收到onpen事件
				cloudICP.util.log(tabPageId, {
					"logLevel": "info",
					"logMsg": 'cid=' + resultVal.cid + ' websocket status: open.'
				});
				
				// 发送ackflag
				if (param.ackReplyParam) {
					param.ackReplyParam["callback"] = function (data) {
						cloudICP.util.log(tabPageId, {
							"logLevel": "info",
							"logMsg": "send ack reply sdkserver rsp: " + JSON.stringify(data)
						});
					}
					param.ackReplyParam.cid = param.cid;
					param.ackReplyParam.ackflag = true;
					cloudICP.util.restfulRequest(param.ackReplyParam);	
				}
		
				var mspPlayConfig= {};
				_mediaSDKServerWs.videoPlayers = [];
				_mediaSDKServerWs.curFlag = 'opening';
				_mediaSDKServerWs.readyState = 1;
				// 记录打开时刻，用来判断之后的重连是否已经稳定
				_mediaSDKServerWs.openedAt = Date.now();
				// 创建capture和player，并返回player
				MspPlayer = await hanndleData(_mediaSDKServerWs, param, mspPlayConfig);
				// 组呼(1006)本端为讲话人时只建上行采集、不建播放器，会合法返回 null；此时该 cid 已登记
				// 本次连接的 capture，属正常情况，必须保留媒体通道，否则本端放权后对方抢权(1011)收不到下行音频。
				// 仅当没有本次连接创建的采集（如 3003/3006 播放容器超时未渲染、或等待期间建连中断）才判定失败。
				const mediaItem = _mediaWssMap.get(param["cid"]);
				// 连接存活要用 map 中登记的连接判断：onclose 会把外层 _mediaSDKServerWs 置 null，届时取不到 readyState
				const keepCaptureOnly = MspPlayer === null && mediaItem && mediaItem.connect &&
					mediaItem.connect === _mediaSDKServerWs && mediaItem.capture &&
					mediaItem.connect.readyState === 1;
				if (MspPlayer === null && !keepCaptureOnly) {
					// 等待期间断链时 hanndleData 仍会登记死连接的 capture 与 map 条目，需一并回收，
					// 避免麦克风常开、cid 被永久占用导致后续无法重建媒体面
					if (mediaItem && (!mediaItem.connect || mediaItem.connect.readyState !== 1)) {
						if (mediaItem.capture) {
							mediaItem.capture.stop();
							mediaItem.capture = null;
						}
						_mediaWssMap.delete(param["cid"]);
					}
					// 媒体面创建失败：回收 worker、channel，不再往下走
					cloudICP.util.log(tabPageId, {
						"logLevel": "error",
						"logMsg": 'cid=' + param["cid"] + ' create capture/player failed, release media websocket resources.'
					});
					releaseMediaSdkServerWs(_mediaSDKServerWs);
					break;
				}
				if (MspPlayer !== null) {
					_mediaSDKServerWs.videoPlayers.push(MspPlayer);
				}
				_mediaSDKServerWs.MspPlayer = MspPlayer;
				if (_mediaSDKServerWs.busnessType == "audioAndVideo") {					
					// 全局硬解并发闸门：占用一个解码会话名额（超过上限时显式软解），随连接释放归还
					if (!_mediaSDKServerWs.decodeAcceleration) {
						_mediaSDKServerWs.decodeAcceleration = acquireDecodeAcceleration(param["cid"]);
					}
					mspPlayConfig.forceAcceleration = _mediaSDKServerWs.decodeAcceleration;
					// 保存本路播放配置，解码降级重建 worker 时复用（保持分辨率/payload 等参数不变）
					_mediaSDKServerWs.mspPlayConfig = mspPlayConfig;
					// 初始化videoDecodeWorker：创建解码器、启动wasm
					videoDecodeWorker.firstDemuxdata = true;
					videoDecodeWorker.firstYuvdata = true;
					var params = {};
					params.type = ACTION_MSG_TYPE.DATA_TYPE.INIT_WORKER_VIDEO_DECODER;
					mspPlayConfig.systemType = cloudICP.config.systemType;
					params.mspPlayConfig = mspPlayConfig;
					params.cid = param["cid"];
					params.debug = sessionStorage.getItem('isDebug') == 1 ? true : false;
					videoDecodeWorker.postMessage(params);

					// 摄像头、麦克风采集器， 配置解码器worker
					let wssObj = _mediaWssMap.get(param["cid"]);
					if (wssObj && wssObj.capture) {
						videoCapture = wssObj.capture;
						videoCapture.setVideoWorker(videoDecodeWorker);
					}
					// 更新wssOject对象，添加解码器对象
					if(wssObj){
						wssObj.videoDecodeWorker = videoDecodeWorker;
						_mediaWssMap.set(param["cid"], wssObj);
					}
					
				}
		
				cloudICP.util.log(tabPageId, {
					"logLevel": "info",
					"logMsg": 'video player mount start.'
				});
		
				if (MspPlayer !== null) MspPlayer.mount();
				cloudICP.util.log(tabPageId, {
					"logLevel": "info",
					"logMsg": 'video player mount over.'
				});
		
				var curTime = cloudICP.util.getCurrentDate();
				if (-1 == cloudICP.config["mode"].indexOf("explore_more") && !sendMsg2Page(0, MessageType.LOG, "[INFO][" + curTime + "] connectToMediaSDKServer: WebSocket connection open.")) {
					cloudICP.util.log(tabPageId, {
						"logLevel": "info",
						"logMsg": 'connectToMediaSDKServer: WebSocket connection open.'
					});
				}
		
				_mediaSDKServerWs.workerIsReady = false;
				_mediaSDKServerWs.getFirstMarker = false;
				_mediaSDKServerWs.recvRtpMarkerCount = 0;
				cloudICP.util.log(tabPageId, {
					"logLevel": "info",
					"logMsg": '_mediaSDKServerWs.onopen handle over.'
				});
				break;
			}
			case ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_CLOSE: {
				if(typeof _mediaSDKServerWs.onclose === 'function') {
					_mediaSDKServerWs.onclose(resultVal.data);
				}
				break;				
			}
			case ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ERROR: {
				if(typeof _mediaSDKServerWs.onerror === 'function') {
					_mediaSDKServerWs.onerror(resultVal.data);
				}
				break;				
			}
			case ACTION_MSG_TYPE.DATA_TYPE.ONLY_AUDIO_RTP_PACKET: {
				// onclose 会把 _mediaSDKServerWs 置 null；该 handler 是 async 函数，抛异常会成为未捕获的 promise 拒绝
				if(_mediaSDKServerWs && _mediaSDKServerWs.MspPlayer) {
					try {
						_mediaSDKServerWs.MspPlayer.play(resultVal.data);
					} catch (e) {
						// 异常若持续发生约 50 条/秒，会刷屏并拖慢 DevTools，限流为每 5 秒一条
						const now = Date.now();
						if (now - audioPlayErrorLogTime > 5000) {
							audioPlayErrorLogTime = now;
							console.error('[rtpHandleWorker] push audio rtp to MspPlayer failed, cid:', resultVal.cid, e);
						}
					}
				}
			}
		}
	}

	return _mediaSDKServerWs;
}

ICPSDK_Dispatch_NoPlugin.prototype.receiveRTPData = function (cid) {
}

ICPSDK_Dispatch_NoPlugin.prototype.closeMspPlayerAndDom = function (cid) {
	let mediaItem = _mediaWssMap.get(cid);
	let bussWebsocket = mediaItem?.connect;
	let videoDecodeWorker = mediaItem?.videoDecodeWorker;
	if (!mediaItem || !bussWebsocket) {
		console.warn('[closeMspPlayerAndDom] entry, not find bussWebsocket for cid=', cid);
		return;
	}
	console.log('[closeMspPlayerAndDom] entry, cid:', cid);
	if (mediaItem && mediaItem["connect"] && undefined != mediaItem["monitorRepeatsCid"]) { // 如果是结束重复视频监控业务
			for (let i = 0; i < bussWebsocket.videoPlayers.length; i++) {
				if (cid == bussWebsocket.videoPlayers[i].rtpCID) {
					bussWebsocket.videoPlayers[i].stop();
					bussWebsocket.videoPlayers.splice(i, 1);
					console.log('[closeMspPlayerAndDom] websocket release MspPlayer cid:', cid);
				}
			}
			_mediaWssMap.delete(cid);
			// 若该 ws 上已无任何 player（首发监控此前已结束、ws 处于 waitclose 状态），
			// 立即释放 worker 与通道，不再等待服务器侧断链（旧逻辑 waitclose 期间 worker/wasm 堆持续收流耗内存）
			if (1 > bussWebsocket.videoPlayers.length) {
				console.log('[' + 'closeMspPlayerAndDom] no player left on websocket, release workers now, cid:', cid);
				releaseMediaSdkServerWs(bussWebsocket);
				// 清理仍指向该 ws 的残留 map 条目（如首发监控的条目），避免后续误复用已释放的 ws
				const staleKeys = [];
				for (const [key, item] of _mediaWssMap) {
					if (item && item["connect"] === bussWebsocket) {
						staleKeys.push(key);
					}
				}
				for (const key of staleKeys) {
					_mediaWssMap.get(key)["connect"] = null;
					_mediaWssMap.delete(key);
				}
			}
		} else if (mediaItem && mediaItem["connect"] && mediaItem["connect"].readyState == 1) { // 如果是结束首发视频监控业务
			if ( 1 < bussWebsocket.videoPlayers.length) { // 存在重复视频监控的场景
				bussWebsocket.curFlag = 'waitclose'; // 首次视频监控业务的websocket，状态修改为待释放 'waitclose'
				for (let i = 0; i < bussWebsocket.videoPlayers.length; i++) {
					if (cid == bussWebsocket.videoPlayers[i].rtpCID) {
						bussWebsocket.videoPlayers[i].stop();
						bussWebsocket.videoPlayers.splice(i, 1);
						console.log('[closeMspPlayerAndDom] websocket release MspPlayer cid:', cid);
					}
				}
				return;
			}
		if (mediaItem["connect"]) {
			cloudICP.util.log(tabPageId, {
				"logLevel": "info",
				"logMsg": 'release rtp.handle.worker decode.worker, cid=' + cid,
			});
			// 页面主动结束了这路监控：它的连续重连次数重新累计
			if (mediaItem["connect"].monitorRequest) {
				_monitorReconnectCounts.delete(mediaItem["connect"].monitorRequest.to);
				_monitorRebuildCounts.delete(mediaItem["connect"].monitorRequest.to);
			}
			// 页面结束业务专用的标记：SDK 内部清理连接时也会设置 closedByRelease，不能用它判断是否页面发起的结束
			mediaItem["connect"].releasedByPage = true;
			mediaItem["connect"].closedByRelease = true;
			mediaItem["connect"].onclose({code: 0, cid: cid});
		}
	}
}

ICPSDK_Dispatch_NoPlugin.prototype.setVideoWindowMode = function (param) {
    console.log("setVideoWindowMode window, cid=", param["param"]["cid"]);
    const player = _mediaWssMap.get(param["param"]["cid"])["player"];
    player.setVideoWindowMode(param["param"]["mode"]);
}

ICPSDK_Dispatch_NoPlugin.prototype.rotate = function (param) {
    console.log("rotate window, cid=", param["param"]["cid"]);
    // 通话结束后仍可能收到 rotate 请求，判空避免空引用异常
    const mediaItem = _mediaWssMap.get(param["param"]["cid"]);
    const player = mediaItem && mediaItem["player"];
    if (!player) {
        console.warn("rotate: media or player not found, cid=", param["param"]["cid"]);
        return;
    }
    player.setRotationAngle(parseInt(param["param"]["direction"], 10));
}

ICPSDK_Dispatch_NoPlugin.prototype.queryVideoInfo = function (param) {
    console.log("queryVideoInfo, cid=", param["param"]["cid"]);
    const cid = param["param"]["cid"];
    
    // 从 _mediaWssMap 中获取对应的 worker
    const mediaItem = _mediaWssMap.get(cid);
    if (!mediaItem) {
        console.error("queryVideoInfo: 未找到 cid 对应的媒体项, cid=", cid);
		let logContent = "queryVideoInfo: 未找到 cid 对应的媒体项, cid=" + cid;
		serverLogger("info", logContent);
        const funcId = `func_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        funcMap[funcId] = callback;
        let resultVal = {};
		resultVal.cid = cid;
        const message = {
            type: "SendVideoInfoResult",
            tabPageId: tabPageId,
            value: {
                funcId,
                resultVal: resultVal
            },
        };
    
        window.myWorker.port.postMessage([json2String(message)]);
        return;
    }
    
    const videoDecodeWorker = mediaItem.videoDecodeWorker;
    if (!videoDecodeWorker) {
        console.error("queryVideoInfo: 未找到 videoDecodeWorker, cid=", cid);
		let logContent = "queryVideoInfo: 未找到 videoDecodeWorker, cid=" + cid;
		serverLogger("info", logContent);
        return;
    }
    
    // 向 worker 发送查询视频信息的消息
    console.log("[主线程] 向 worker 发送查询视频信息请求, cid=", cid);
	let logContent = "[主线程] 向 worker 发送查询视频信息请求, cid=" + cid;
	serverLogger("info", logContent);
    videoDecodeWorker.postMessage({ 
        type: ACTION_MSG_TYPE.DATA_TYPE.QUERY_VIDEO_INFO, 
        cid: cid 
    });
}

ICPSDK_Dispatch_NoPlugin.prototype.setMediaMode = function (param) {
	if (!param.value) {
		console.error("setMediaMode, param is null.");
		return;
	}
	param = param.value;
    console.log("setMediaMode, cid=", param["cid"]);
	const cid = param["cid"];

    // 从 _mediaWssMap 中获取对应的 worker
    const mediaItem = _mediaWssMap.get(cid);
	let videoDecodeWorker = mediaItem?.videoDecodeWorker;
    if (!videoDecodeWorker) {
		if ('1' == param.type) {
			return;
		}
		let mspPlayer = mediaItem?.player;
		if (mspPlayer) {
			var retEvent = {
				"eventName": "onMediaNotify",
				"rsp": "0",
				"value": {
					"cid": cid
				}
			}
			cloudICP.pcmChunksCaller = [];
			if (param.switch == '0') {
				mspPlayer.setMediaMode(null, null);
			} else {			
				mspPlayer.setMediaMode(retEvent, funcMap[mediadataFuncId]);
			}
		} else {
			console.warn("setMediaMode: 请求上传语音业务的对端音频数据， 没有找到业务对应的mspPlayer, cid=", cid);
		}
    } else {
		// 向 worker 请求上传业务音视频数据，必须是视频相关业务（视频监控、视频点呼、视频会议等），如果业务中含所有音频，可以获取音频数据
		console.log("setMediaMode 请求上传业务音视频数据，必须是视频相关业务（视频监控、视频点呼、视频会议等）, cid=", cid);
		videoDecodeWorker.postMessage({ 
			type: ACTION_MSG_TYPE.DATA_TYPE.PROVIDE_MEDIA_DATA_REQUEST, 
			cid: cid,
			dataType: param.type,
			switch: param.switch
		});
	}
    
}

ICPSDK_Dispatch_NoPlugin.prototype.createDom = function (parentDomId) {
	let width = null;
	let height = null;
	const parentDom = document.getElementById(parentDomId);
	const parentStyle = window.getComputedStyle(parentDom);
	let parentWidth = parentStyle.width;
	let parentHeight = parentStyle.height;
	let parentPosition = parentStyle.position;
	parentWidth = parentWidth.slice(0, parentWidth.length - 2);
	parentHeight = parentHeight.slice(0, parentHeight.length - 2);
	if (parentHeight > 1080) {
		width = parentWidth / 4;
		height = parentHeight / 4;
	} else {
		width = parentWidth / 3;
		height = parentHeight / 3;
	}
	const containerId = `captureContainer_${parentDomId}`;
	let existing = document.getElementById(containerId);
	if (existing) return containerId;
	const dom = document.createElement("div");
	dom.id = containerId;
	dom.style.width = width + "px";
	dom.style.height = height + "px";
	dom.style.position = "absolute";
	dom.style.bottom = 0;
	dom.style.right = 0;
	dom.style.zIndex = 9999;
	// 本地摄像头窗口初始化为黑色窗口，采集到首帧前默认保持黑色
	dom.style.background = '#000';
	parentDom.appendChild(dom)
	return dom.id;
}

/**
 * waitForDom: 等待指定 id 的容器渲染出来（应用晚于媒体面建连才渲染容器的场景）。
 * @returns {Element|null} 容器 Element；超时仍拿不到返回 null
 */
ICPSDK_Dispatch_NoPlugin.prototype.waitForDom = async function (parentDomId, timeoutMs = 3000, intervalMs = 100) {
	let parentDom = document.getElementById(parentDomId);
	if (parentDom) {
		return parentDom;
	}
	const startTime = Date.now();
	while (!(parentDom = document.getElementById(parentDomId)) && (Date.now() - startTime) < timeoutMs) {
		await new Promise(resolve => setTimeout(resolve, intervalMs));
	}
	if (parentDom) {
		console.warn('[waitForDom] playerContainerID dom found after waiting: ' + parentDomId + ', cost: ' + (Date.now() - startTime) + 'ms');
	}
	return parentDom;
};

ICPSDK_Dispatch_NoPlugin.prototype.createRtp = function (sequenceNumber, timestamp, ssrc) {
	console.log("ssrc" + ssrc)
	let logContent = "ssrc" + ssrc;
	serverLogger("info", logContent);
	const version = 2; // RTP版本号
	const padding = 0; // 填充
	const extension = 0; // 扩展
	const cc = 0; // 负载类型
	const marker = 0; // 标记位
	const payloadType = 96; // 负载类型（知识携带的媒体数据类型）

	// RTP头部长度为12字节
	const rtpHeaderLength = 12;

	// 创建一个ArrayBuffer以存储RTP包
	const buffer = new ArrayBuffer(rtpHeaderLength);
	const rtpPacket = new Uint8Array(buffer);

	// 设置RTP头部字段
	rtpPacket[0] = (version << 6) | (padding << 5) | (extension << 4) | cc; // 第一个字节
	rtpPacket[1] = (marker << 7) | payloadType; // 第二个字节
	rtpPacket[2] = (sequenceNumber >> 8) & 0xFF; // 第三和第四个字节
	rtpPacket[3] = sequenceNumber & 0xFF;
	rtpPacket[4] = (timestamp >> 24) & 0xFF; // 第五到第八个字节
	rtpPacket[5] = (timestamp >> 16) & 0xFF;
	rtpPacket[6] = (timestamp >> 8) & 0xFF;
	rtpPacket[7] = timestamp & 0xFF;

	rtpPacket[8] = (ssrc >> 24) & 0xFF; // 第九到第十二个字节
	rtpPacket[9] = (ssrc >> 16) & 0xFF;
	rtpPacket[10] = (ssrc >> 8) & 0xFF;
	rtpPacket[11] = ssrc & 0xFF;

	return rtpPacket;
}

// 归一化上层 decodeType 配置：0→false(webcodecs)、1→true(wasm)、缺省→undefined（按浏览器能力自动决策）
function resolveDecodeType(decodeTypeCfg) {
	if (0 == decodeTypeCfg) return false;
	if (undefined == decodeTypeCfg) return undefined;
	return true;
}

// 检测浏览器 webcodecs 解码能力并决策解码方式（H264/H265 通用）：
// - decodeType=true（强制 wasm）→ 不探测
// - 其余（缺省或显式 webcodecs）→ 探测：支持则用 webcodecs，不支持回退 wasm
//   （未探测直接走 webcodecs 时，解码 worker 初始化失败会导致黑屏）
ICPSDK_Dispatch_NoPlugin.prototype.checkVideoDecodeSupport = async function (mspPlayConfig) {
	if (undefined == mspPlayConfig || null == mspPlayConfig
		|| undefined == mspPlayConfig.videoFormat || undefined == mspPlayConfig.playerConfig) {
		return;
	}
	const playConfig = mspPlayConfig.playerConfig.playConfig;
	if (undefined == playConfig || null == playConfig) {
		return;
	}
	const isH265 = ('h265' == mspPlayConfig.videoFormat);
	// 上层已强制指定 wasm 解码(decodeType=true)时无需探测
	if (true == playConfig.decodeType) {
		return;
	}
	// Firefox 的 isConfigSupported 对 H265 误报支持，实际解码必失败并陷入 error→重建死循环，故直接走 wasm 软解。
	// 必须在播放器创建前决策：页面侧 WebGL YUV 渲染器只在 wasm 模式下才会创建。
	if (isH265 && navigator.userAgent.toLowerCase().includes('firefox')) {
		playConfig.decodeType = true;
		cloudICP.h265WebcodecsSupported = false;
		return;
	}
	// 探测结果缓存：同一浏览器能力不变，避免多路视频重复探测
	const codecStr = isH265 ? WEBCODECS_CODEC_H265 : WEBCODECS_CODEC_H264;
	const cacheKey = isH265 ? 'h265WebcodecsSupported' : 'h264WebcodecsSupported';
	if (undefined == cloudICP[cacheKey]) {
		let supported = false;
		try {
			const probeSw = await VideoDecoder.isConfigSupported({ codec: codecStr });
			supported = probeSw && probeSw.supported;
		} catch (e) {
			supported = false;
		}
		if (!supported) {
			try {
				const probeHw = await VideoDecoder.isConfigSupported({ codec: codecStr, hardwareAcceleration: 'prefer-hardware' });
				supported = probeHw && probeHw.supported;
			} catch (e) {
				supported = false;
			}
		}
		cloudICP[cacheKey] = supported;
	}
	if (!cloudICP[cacheKey]) {
		// 当前浏览器 webcodecs 不支持该格式解码，强制 wasm 解码(页面侧 MspPlayer 会自动创建 WebGL YUV 渲染器)
		playConfig.decodeType = true;
	} else if (undefined == playConfig.decodeType) {
		// 缺省且 webcodecs 可用 → 显式落为 webcodecs，避免下游对 undefined 的二次解释
		playConfig.decodeType = false;
	}
}

ICPSDK_Dispatch_NoPlugin.prototype.playRingtone = function (param) {
	if (undefined == param || null == param) {
		cloudICP.util.log(
			{ "logLevel": "error", "playStone": "param is invalid" }
		);
		return;
	}
	if (undefined == param["cid"]) {
		cloudICP.util.log(
			{ "logLevel": "error", "playStone": "cid is invalid" }
		)
		return;
	}
	if (undefined == param["stoneType"]) {
		cloudICP.util.log(
			{ "logLevel": "error", "playStone": "stoneType is invalid" }
		)
		return;
	}
	// 同 cid 重复播放前，先清理旧条目
	this.closeRingtone(param.cid);
	// 创建音频上下文
	const AudioContext = window.AudioContext || window.webkitAudioContext;
	const audioContext = new AudioContext();

	// 创建音频元素
	const audioElement = document.createElement('audio');
	audioElement.id = 'audio' + param.cid;
	audioElement.src = buildStoneList()[param.stoneType];
	audioElement.loop = true;
	audioElement.dataset.cid = param.cid;
	if (cloudICP.ringVolume == undefined || isNaN(Number(cloudICP.ringVolume)) || cloudICP.ringVolume == '' || cloudICP.ringVolume == null) {
		cloudICP.ringVolume = 50;
	}
	audioElement.volume = cloudICP.ringVolume / 100;

	// 连接声源
	const source = audioContext.createMediaElementSource(audioElement);
	// 连接到扬声器
	source.connect(audioContext.destination);

	// 播放
	// isRinging = true
	if (audioContext.state == 'suspended') {
		audioContext.resume();
	}
	audioElement.play();
	const ringstoneObj = {
		cid: param.cid,
		audioElement: audioElement,
		audioContext: audioContext
	};
	ringingList.push(ringstoneObj)

	// 非振铃音和回铃音，循环播放两遍后挂断
	if (param.stoneType != "In" && param.stoneType != "ringback") {
		const loopCount = 2;
		let duration = null;
		audioElement.addEventListener("loadedmetadata", () => {
			duration = audioElement.duration;
			// console.log('音频时长:', duration * loopCount * 1000); // 输出时长（秒）
			let timeoutId = setTimeout(() => {
				cloudICP.dispatch.noplugin.closeRingtone(param.cid.toString());
				clearTimeout(timeoutId);
			}, duration * loopCount * 1000);
		});
	}
}

// 删除提示音
ICPSDK_Dispatch_NoPlugin.prototype.closeRingtone = function (cid) {
	if (undefined == cid || null == cid) {
		cloudICP.util.log(
			{ "logLevel": "error", "closeRingtone": "cid is invalid" }
		);
		return;
	}
	// 停止并清理该 cid 的所有条目（先同步收集再逐个关闭，避免异步清理导致的死循环）
	const targets = ringingList.filter(e => e.cid == cid);
	targets.forEach(item => {
		// 暂停播放，销毁音频上下文
		item.audioElement.pause();
		item.audioContext.close().then(() => {
			item.audioElement.remove();
			const index = ringingList.indexOf(item);
			if (index > -1) {
				ringingList.splice(index, 1);
			}
		}).catch(err => {
			item.audioElement.remove();
			const index = ringingList.indexOf(item);
			if (index > -1) {
				ringingList.splice(index, 1);
			}
			cloudICP.util.log(
				{ "logLevel": "error", "closeRingtone": "Failed to stop ringing" }
			);
		})
	})
}

/**
 * 设置振铃音量
 * @param {String} cid 
 * @param {String} volume 
 * @returns 
 */
ICPSDK_Dispatch_NoPlugin.prototype.setStoneVolume = function (volume) {
	if (undefined == volume || null == volume) {
		cloudICP.util.log(
			{ "logLevel": "error", "setStoneVolume": "volume is invalid" }
		);
		return;
	}
	if (Number(volume) <= 100 && Number(volume) >= 0) {
		ringingList.forEach(item => {
			item.audioElement.volume = Number(volume) / 100;
		})
	}
	else {
		cloudICP.util.log(
			{ "logLevel": "error", "closeRingtone": "The volume setting is not within the correct range." }
		);
	}
}

ICPSDK_Dispatch_NoPlugin.prototype.getFmt = function (fmt) {
	const rMaps = {
		"0": { width: 176, height: 144 },
		"1": { width: 352, height: 288 },
		"2": { width: 640, height: 480 },
		"3": { width: 1280, height: 720 },
		"4": { width: 1920, height: 1080 },
		"5": { width: 2560, height: 1440 },
		"6": { width: 4096, height: 2160 },
		"7": { width: 640, height: 480 },
	};
	return rMaps[fmt];
}

ICPSDK_Dispatch_NoPlugin.prototype.callCloudICP = function (path, args = [], callback) {
	const funcId = `func_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
	funcMap[funcId] = callback;
 
	const message = {
		type: "getCloudICP",
		tabPageId: tabPageId,
		value: {
			funcId,
			path,
			args,
		},
	};
 
	window.myWorker.port.postMessage([json2String(message)]);
}
 
ICPSDK_Dispatch_NoPlugin.prototype.setCloudICP = function (path, newValue, callback) {
	const funcId = `func_${Date.now()}_${Math.floor(Math.random() * 1000)}`; // 生成唯一的 funcId
	funcMap[funcId] = callback; // 存储回调函数
 
	const message = {
		type: "setCloudICP", // 设置消息类型
		tabPageId: tabPageId,
		value: {
			funcId,
			path,
			newValue, // 需要设置的新值
		},
	};
 
	window.myWorker.port.postMessage([json2String(message)]); // 发送消息
}

ICPSDK_Dispatch_NoPlugin.prototype.switchWindow = function () {
  const handleWindowInfos = function (windowInfos) {
    if (!Array.isArray(windowInfos)) return;

    windowInfos = windowInfos.filter((v) => v && v.playerContainerID);
    if (!windowInfos.length) return;

    // 交换样式用“类 + 样式表 !important”实现：canvas 缩为右下角 1/3 小窗，本地预览铺满容器。
    // 不改内联样式，播放器 handleResize 写入的非 important 尺寸压不过它；还原只需移除类，切换期间写入的旋转、尺寸全部保留
    const STYLE_ID = "icp-sdk-switch-window-style";
    const CLASS_MAIN = "icp-sdk-switch-main";
    const CLASS_CAPTURE = "icp-sdk-switch-capture";
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent =
        "." + CLASS_MAIN + "{position:absolute!important;left:auto!important;top:auto!important;right:0!important;" +
        "bottom:0!important;width:33.33%!important;height:33.33%!important;z-index:9999!important;" +
        "object-fit:contain!important;background:#000!important}" +
        "." + CLASS_CAPTURE + "{position:absolute!important;left:0!important;top:0!important;width:100%!important;" +
        "height:100%!important;z-index:1!important;overflow:hidden!important;background:#000!important}";
      (document.head || document.documentElement).appendChild(style);
    }

    windowInfos.forEach((info) => {
      const parent = document.getElementById(info.playerContainerID);
      if (!parent) return;

      // 只交换两个元素的布局样式，不移动 canvas/video（搬移 DOM 会导致 querySelector 误抓废弃画布、定位体系错乱）。
      // 主画面 canvas 是播放容器的直接子元素，用 :scope > 精确定位，避免误抓小窗内部元素。
      const mainEl = parent.querySelector(":scope > canvas");
      const captureDiv = parent.querySelector(':scope > [id^="captureContainer_"]');
      if (!mainEl || !captureDiv) return;

      // 切换状态记在预览元素自身：通话结束后容器会被清空重建，挂在 parent 上的旧状态会把新 DOM 误判为“已切换”
      if (captureDiv.classList.contains(CLASS_CAPTURE)) {
        mainEl.classList.remove(CLASS_MAIN);
        captureDiv.classList.remove(CLASS_CAPTURE);
      } else {
        mainEl.classList.add(CLASS_MAIN);
        captureDiv.classList.add(CLASS_CAPTURE);
      }
    });
  };

  const containers = document.querySelectorAll(".video-box");
  const windowInfos = Array.from(containers).map((p) => ({
    playerContainerID: p.id,
  }));
  console.log("windowInfos:", windowInfos);
  let logContent = "windowInfos:" + windowInfos;
  serverLogger("info", logContent);
  handleWindowInfos(windowInfos);
};

/**
 * 全量探测浏览器 webcodecs 硬解能力并通知上层（OnWebcodecsSupport / OnWebcodecsNotSupport 事件）。
 * 只探测+发事件不改配置；建流时单路决策见 checkVideoDecodeSupport。
 *
 * @returns {Promise<void | string[]>}
 *   - 都支持 → 返回 undefined
 *   - 有不支持 → 返回不支持的 codec 列表，如 ["h265"]
 */
ICPSDK_Dispatch_NoPlugin.prototype.probeWebcodecsSupport = async function () {
  // 1. 检查环境是否支持 WebCodecs
  if (!('VideoDecoder' in window)) {
    return ['VideoDecoder API not supported'];
  }
  if (!('EncodedVideoChunk' in window)) {
    return ['EncodedVideoChunk API not supported'];
  }

  // 2. codec 配置
  const codecMap = {
    h264: WEBCODECS_CODEC_H264,
    h265: WEBCODECS_CODEC_H265
  };

  const unsupportedCodecs = [];

  // 3. 遍历检测每个 codec
  for (const [name, codecStr] of Object.entries(codecMap)) {
    try {
      const support = await VideoDecoder.isConfigSupported({ codec: codecStr });
      if (!support || !support.supported) {
        unsupportedCodecs.push(name);
      }
    } catch (e) {
        unsupportedCodecs.push(name);
    }
  }

  // 4. 返回通知事件
  var funcId;
  var event = {};
  if (unsupportedCodecs.length > 0) {
    event["eventName"]  = "OnWebcodecsNotSupport";
    event["desc"] = "Using webcodecs technology for encoding and decoding is unavailable!";
    funcId = webcodecsNotSupportFuncId;
  } else {
    event["eventName"] = "OnWebcodecsSupport";
    event["desc"] = "Using webcodecs technology for encoding and decoding is available.";
    funcId = webcodecsSupportFuncId;
  }

  if (cloudICP.config.mode.includes("explore_more") && typeof funcMap[funcId] === 'function') {
    funcMap[funcId](event);
  }

  if (unsupportedCodecs.length > 0) {
    console.warn(`Unsupported codecs: ${unsupportedCodecs.join(', ')}`);
  }
}
