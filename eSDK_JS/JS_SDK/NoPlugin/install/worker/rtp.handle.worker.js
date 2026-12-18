let g_count = 0;
let g_cid = 0; 

let g_InFrameTimestamp = 0xFFFFFFFF; // 解码前，同一帧的rtp包数据，通过时间戳是否相同判断
let g_RtpGetOneFrameStaticCount = 0; // 解码前，从RTP包中获取的帧数据统计
let g_DecoderWorkerIsReady = false;
let g_WebsocketOnlyAudoData = false;

var g_rtpQueue = null;
let workerPort = null;
let _mediaSDKServerWs = null;
let g_websocketParam = null;
let g_getFirstRtpFlag = false;
let g_recvRtpTimestamp = 0;
let g_recvRtpCount = 0;
let g_SendRtpTimestamp = 0;

const ACTION_MSG_TYPE = {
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
		DECODE_WAIT_KEY_FRAME: 127,    // 通知解码 worker 丢弃过旧帧，需等到关键帧再送解码
		YUV_DATA_ACK: 130,             // 主线程 -> 解码 worker：一帧 YUV 已消费（在途帧限流）
	},
	ACTION_TYPE: {
	  STOP_WASM: 'STOP_WASM'
	}
};
const PROMISE_KEY_FRAME_TYPE_H264 = 5;
const PROMISE_KEY_FRAME_TYPE_H265 = 19;
// 追赶排水水位：积压超过该包数(约6帧≈200ms，保留作抖动缓冲)时，_processNext 每tick加速送帧
const RTP_CATCHUP_TARGET_PACKETS = 60;
// 实时性保护阈值：积压超过该包数时丢弃队列头部旧帧到帧边界，防止解码吞吐不足时延迟无限沉积
const RTP_BACKLOG_DROP_PACKETS = 400;



function sendRtpDataToDecodeChannelMessage(data) {
    if (!workerPort) return;    

    // 使用Transferable传输
    workerPort.postMessage(data, [data.data]);
}

// 下行音频 RTP 的负载类型：PCMU(0)、PCMA(8)、AMR(114)
const AUDIO_RTP_PAYLOAD_TYPES = [0, 8, 114];

// 判断是否为音频 RTP 包。RTP 固定头 12 字节，过短的包 output[1] 为 undefined，会被误判成 PCMU，因此先判长度
function isAudioRtpPacket(rtpData) {
    return rtpData.byteLength >= 12 && AUDIO_RTP_PAYLOAD_TYPES.indexOf(rtpData[1] & 0x7F) >= 0;
}

class ShallowCopyUint8ArrayQueue {
	constructor(interval = 30) {
		this.queue = []; // 存储Uint8Array引用
		this.isProcessing = false;
		this.timer = null;
		this.interval = interval;
		this.maxSize = null; // 可选：限制最大队列长度
		this.startHandleRtpCount = 120; // 缓存池达到startHandleRtpCount个rtp包后才开始处理数据，防止网络抖动（配合追赶排水，开局积压会被快速追平）
		this.firstRtpIsHandleFlag = false;
	}

	// 实时性保护：从队列头部整帧丢弃旧帧，直到队列长度降到追赶水位附近
	_dropToFrameBoundary() {
		if (this.queue.length < 2) return 0;
		let dropCount = 0;
		while (this.queue.length > RTP_CATCHUP_TARGET_PACKETS) {
			const head = this.queue[0];
			if (!head || head.byteLength < 8) {
				this.queue.shift(); // 无效包直接丢弃
				dropCount++;
				continue;
			}
			const frameTs = new DataView(head.buffer, head.byteOffset + 4, 4).getUint32(0, false);
			// 丢弃与本帧同时间戳的所有RTP分片（整帧丢弃）
			while (this.queue.length > 0) {
				const cur = this.queue[0];
				if (!cur || cur.byteLength < 8) {
					this.queue.shift(); // 无效包直接丢弃
					dropCount++;
					continue;
				}
				const ts = new DataView(cur.buffer, cur.byteOffset + 4, 4).getUint32(0, false);
				if (ts !== frameTs) break;
				this.queue.shift();
				dropCount++;
			}
			if (this.queue.length <= RTP_CATCHUP_TARGET_PACKETS) break;
		}
		return dropCount;
	}
  
	// 写入对象（浅拷贝，只存储引用）
	write(data) {if (!(data instanceof Uint8Array)) {
		throw new Error('只接受Uint8Array类型数据');
	  }

	  // 实时性保护：积压超过阈值时丢弃头部旧帧到帧边界，防止延迟无限沉积。
	  // 丢弃后队列从 GOP 中间开始，需通知解码 worker 等到关键帧再送解码（否则 webcodecs 会花屏）
	  if (this.queue.length >= RTP_BACKLOG_DROP_PACKETS) {
		const dropped = this._dropToFrameBoundary();
		if (dropped > 0) {
			console.warn('[' + getCurrentDate() + '][rtp.handle.worker] 实时性保护：积压超阈值，丢弃旧帧 ' + dropped
				+ ' 包，剩余 ' + this.queue.length + ' 包');
			if (workerPort) {
				workerPort.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.DECODE_WAIT_KEY_FRAME });
			}
		}
	  }

	  // 如果设置了最大大小限制且队列已满
	  if (this.maxSize !== null && this.queue.length >= this.maxSize) {
		// 队列已满：丢弃最旧的数据，防止无界增长导致内存溢出
		this.queue.shift();
		console.warn(`队列已满，丢弃最旧数据, 最大容量: ${this.maxSize}`);
	  }
  
	  // 浅拷贝：直接存储引用
	  this.queue.push(data);
  
	  return this.queue.length;
	}
  
	// 处理队列中的下一个对象
	_processNext() {
		// console.info('_processNext queue.length:', this.queue.length);
		if ((1 > this.queue.length) || (!this.firstRtpIsHandleFlag && this.queue.length < this.startHandleRtpCount)) {
		  return;
		}
		this.firstRtpIsHandleFlag = true;
		if (1 > g_count && this.queue.length > 0) {
			try {
				const firstBuf = this.queue[0];
				console.log('[' + getCurrentDate() + '][rtp.handle.worker][RTP] websocket recv first rtp packet, tmpTimestamp:' + new DataView(firstBuf.buffer, firstBuf.byteOffset + 4, 4).getUint32(0, false)
				+ ', pt:\t' + (firstBuf[1] & 0x7F)
				+ '\t, seq:\t' + ((firstBuf[2] << 8) + firstBuf[3]) + '\tcid:\t' + g_websocketParam.cid);
			} catch (e) { /* 首包日志失败不影响处理 */ }
		}
		try {
			// 常规节奏每tick送1帧；积压超过追赶水位时每tick最多送4帧加速消化
			let framesSent = 0;
			const maxFramesPerTick = (this.queue.length > RTP_CATCHUP_TARGET_PACKETS) ? 4 : 1;
			while ((this.queue.length > 0) && (framesSent < maxFramesPerTick)) {
				let head = this.queue[0];
				if (!head || head.byteLength < 8) {
					this.queue.shift(); // 无效包直接丢弃
					continue;
				}
				const frameTimestamp = new DataView(head.buffer, head.byteOffset + 4, 4).getUint32(0, false);  // big-endian;
				// 送出与本帧同时间戳的所有RTP分片
				while (this.queue.length > 0) {
					head = this.queue[0];
					if (!head || head.byteLength < 8) {
						this.queue.shift(); // 无效包直接丢弃
						continue;
					}
					const ts = new DataView(head.buffer, head.byteOffset + 4, 4).getUint32(0, false);  // big-endian;
					if (ts !== frameTimestamp) break;
					const rtpBuffer = this.queue.shift(); // 获取第一个对象引用
					// 统计rtp接收站内，堆积的帧数 part1
					g_SendRtpTimestamp = ts;
					sendRtpDataToDecodeChannelMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA, data: rtpBuffer.buffer });
					g_count++;
				}
				framesSent++;
			}
		} catch (error) {
			console.error('rtp包缓存池读取数据，送给解码工站，对象处理出错:', error);
		}
		// console.info('[' + getCurrentDate() + '] after _processNext queue.length:', this.queue.length, oneFrameTimestamp, tmpTimestamp);
	}
  
	// 开始定时处理
	start() {
	  if (this.isProcessing || this.interval <= 0) {
		return;
	  }
  
	  this.isProcessing = true;
	  this.timer = setInterval(() => {
		this._processNext();
	  }, this.interval);
	}
  
	// 停止处理
	stop() {
	  if (this.timer) {
		clearInterval(this.timer);
		this.timer = null;
		this.isProcessing = false;
	  }
	}
  
	// 设置队列最大长度
	setMaxSize(size) {
		if (size !== null && (typeof size !== 'number' || size <= 0)) {
		  throw new Error('最大长度必须为大于0的数字或null');
		}
		this.maxSize = size;
	
		// 如果当前队列超过新的最大长度，裁剪队列
		if (this.maxSize !== null && this.queue.length > this.maxSize) {
		  this.queue = this.queue.slice(0, this.maxSize);
		}
	}
  
	// 设置处理间隔（0表示立即处理）
	setInterval(interval) {
	  const wasProcessing = this.isProcessing;
	  
	  if (wasProcessing) {
		this.stop();
	  }
	  
	  this.interval = interval;
	  
	  if (wasProcessing && interval > 0) {
		this.start();
	  }
	}
  
	// 获取队列长度
	get length() {
	  return this.queue.length;
	}
  
	// 队列是否为空
	get isEmpty() {
	  return this.queue.length === 0;
	}

	// 销毁实例
	destroy() {
	  this.stop();
	  this.queue = [];
	}
}

const loadWasm = async () => {
	try {
		const instance = await wasm();
		console.log('[rtp.handle.worker] MSP Wasm', 'loading successfully!');
		return instance;
	} catch (error) {
		console.error('[rtp.handle.worker] MSP Wasm', 'loading failed!');
	}
};

const getCurrentDate = function() {
	var date = new Date();
	var year = date.getFullYear();
	var month = date.getMonth() + 1;
	month = month < 10 ? "0" + month : month;
	var day = date.getDate();
	day = day < 10 ? "0" + day : day;
	var hour = date.getHours();
	hour = hour < 10 ? "0" + hour : hour;
	var minute = date.getMinutes();
	minute = minute < 10 ? "0" + minute : minute;
	var second = date.getSeconds();
	second = second < 10 ? "0" + second : second;
	var msecond = date.getMilliseconds();
	msecond = msecond < 10 ? "0" + msecond : msecond;
	var current = year + "-" + month + "-" + day + " " + hour + ":" + minute + ":" + second + "." + msecond;
	return current;
}

// 把原生事件拷贝成可克隆的纯对象（原生 Event 不可结构化克隆；展开运算符拿不到原型上的字段，需沿原型链逐个取值）
function eventToPlainData(event) {
	const data = {};
	for (let proto = event; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
		for (const key of Object.getOwnPropertyNames(proto)) {
			// target/currentTarget/srcElement 是 WebSocket 对象，方法是函数，都不可克隆；error 可能是任意对象。均跳过
			if (key === 'constructor' || key === 'target' || key === 'currentTarget' || key === 'srcElement' || key === 'error' || (key in data)) continue;
			if (typeof event[key] === 'function') continue;
			data[key] = event[key];
		}
	}
	return data;
}

const createRtp = function (sequenceNumber, timestamp, ssrc) {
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


function sendRtpDataToDecodeWorker(data) {
	// 统计rtp接收站内，堆积的帧数 part2
	g_recvRtpCount++;
	if (0 == g_recvRtpCount % 1000) {
		g_recvRtpTimestamp = new DataView(
			data.buffer, 
			data.byteOffset + 4, 
			4
		).getUint32(0, false);
		console.log('[' + getCurrentDate() + '][Efficiency_Statistics][rtp.handle.worker] cid:', g_cid, ', recvTimestamp:', g_recvRtpTimestamp, ', sendTimestamp:', 
		g_SendRtpTimestamp, ', cache frame:', (g_recvRtpTimestamp - g_SendRtpTimestamp) / 3600 );
		g_recvRtpCount = 0;
	}
	if (g_rtpQueue) {
		g_rtpQueue.write(data);
	}
}

// Worker 线程代码
self.onmessage = async function MessageHander(event) {
	if (!event) {
		console.log('[' + getCurrentDate() + '][rtp.handle.worker] get message is invalid.');
		return;
	}
	switch (event.data.type) {
		case ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL: { // 创建rtp首包与解码之间的channel message通道， 方便后续数据传输
			console.log('[' + getCurrentDate() + '][rtp.handle.worker] init message channel.');
			// 解码降级重建解码 worker 时同样走本消息：废弃旧通道，重置就绪标志，
			// 清掉旧缓存，新解码 worker 初始化完成前收到的视频 RTP 重新进入缓冲（音频 RTP 不缓存，直接送解码通道）
			if (workerPort) {
				try { workerPort.close(); } catch (e) { }
				workerPort = null;
			}
			g_DecoderWorkerIsReady = false;
			if (_mediaSDKServerWs && _mediaSDKServerWs.msgBuffer) {
				_mediaSDKServerWs.msgBuffer.length = 0;
			}
			if (g_rtpQueue) {
				g_rtpQueue.destroy();
				g_rtpQueue = null;
			}
			workerPort = event.data.port;
			workerPort.start();
			// 接收videoDecodeWorker的响应
			workerPort.onmessage = function(event) {
				switch (event.data.type) {
					case ACTION_MSG_TYPE.DATA_TYPE.DECODE_WORKER_INIT_WASM_OVER:
					{
						console.log('[' + getCurrentDate() + '][rtp.handle.worker] get video.play.worker is ready.');
						g_DecoderWorkerIsReady = true;
						break;
					}
					default:
					break;
				}
			};
			g_rtpQueue = new ShallowCopyUint8ArrayQueue(33); // 每帧33ms间隔, 30帧/s
			g_rtpQueue.setMaxSize(2000); // 最大缓存帧数
			g_rtpQueue.start(); // 启动缓存队列定时器
			break;
		}
		case ACTION_MSG_TYPE.DATA_TYPE.CREATE_WEBSOCKET_TO_BDC: { // 创建与bdc之间的websocket，用于接收发送音视频数据（rtp包）
			console.log('[' + getCurrentDate() + '][rtp.handle.worker] start create rtp websocket to bdc.');
			if (!g_websocketParam) 
				g_websocketParam = event.data.websocketParam;
			if (!g_websocketParam || !g_websocketParam.wssUrl) {
				console.error('[' + getCurrentDate() + '][rtp.handle.worker] websocket wssurl is invalid.');
				return;
			}
			g_cid = g_websocketParam.cid;
			if (typeof MozWebSocket != "undefined") {
				_mediaSDKServerWs = new MozWebSocket(g_websocketParam.wssUrl);
			} else {
				_mediaSDKServerWs = new WebSocket(g_websocketParam.wssUrl);
				_mediaSDKServerWs.binaryType = 'arraybuffer';
			}
			_mediaSDKServerWs.msgBuffer = [];
			_mediaSDKServerWs.getFirstMarker = false;
			_mediaSDKServerWs.recvRtpMarkerCount = 0;
			console.log('[' + getCurrentDate() + '][rtp.handle.worker] 建立连接：' + g_websocketParam.wssUrl);
			if (g_websocketParam.type == 'audio') {
				g_WebsocketOnlyAudoData = true;
			}

			// 监听sdkServer websocket建立事件
			_mediaSDKServerWs.onopen = function (event) {
				self.postMessage({type: ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ONPEN, cid: g_websocketParam.cid, data: {}});
				// 获取首包并发送
				// 第二个参数为rtp包头
				const sequenceNumber = 1; // 序列号
				const timestamp = new Date().getTime(); // 时间戳
				if (g_websocketParam.type == "audioAndVideo") {
					const videoFirstPack = createRtp(sequenceNumber, timestamp, g_websocketParam.videoSsrc);
					const audioFirstPack = createRtp(sequenceNumber, timestamp, g_websocketParam.audioSsrc);
					_mediaSDKServerWs.send(videoFirstPack);
					_mediaSDKServerWs.send(audioFirstPack);
				} else if (g_websocketParam.type == "audio") {
					const audioFirstPack = createRtp(sequenceNumber, timestamp, g_websocketParam.audioSsrc);
					_mediaSDKServerWs.send(audioFirstPack);
				}
			}

			// 关闭websocket连接
			_mediaSDKServerWs.onclose = function (event) {
				// 原生 CloseEvent 不可结构化克隆，直接 postMessage 会抛 DataCloneError；主线程按 data.cid 做清理
				self.postMessage({type: ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_CLOSE, cid: g_websocketParam.cid, data: Object.assign(eventToPlainData(event), {cid: g_websocketParam.cid})});
			}

			//监听sdkServer websocket发生异常、错误
			_mediaSDKServerWs.onerror = function (event) {
				self.postMessage({type: ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ERROR, cid: g_websocketParam.cid, data: Object.assign(eventToPlainData(event), {cid: g_websocketParam.cid})});
			}	

			// 监听sdkServer ws事件
			_mediaSDKServerWs.onmessage = function (event) {
				if (event.data) {
					if (!g_getFirstRtpFlag) {
						g_getFirstRtpFlag = true;
						console.log('[' + getCurrentDate() + '][rtp.handle.worker] get first rtp packet.');
					}
					if (g_DecoderWorkerIsReady) { // 开始将收到的rtp包，推送给解码线程（video.play.worker）
						// 先将之前缓存的rtp包推送给 video.play.worker
						while (0 < _mediaSDKServerWs.msgBuffer.length){
							const rtpData = _mediaSDKServerWs.msgBuffer.shift();
							const dataArray = new Uint8Array(rtpData);
							// 缓存里只有视频包：音频包在解码 worker 未就绪时直接送解码通道，不进入 msgBuffer
							if (102 == (dataArray[1] & 0x7F) || 104 == (dataArray[1] & 0x7F)) {
								sendRtpDataToDecodeWorker(dataArray);
							}
						}
						const dataArray = new Uint8Array(event.data);
						const pt = dataArray[1] & 0x7F;
						if (102 == pt || 104 == pt) {
							sendRtpDataToDecodeWorker(dataArray);
						} else if (isAudioRtpPacket(dataArray)) {
							// 音频包直接送解码 worker 解码，不进 g_rtpQueue（队列按视频时间戳分帧、每拍限帧，混入音频会挤占视频节拍）
							sendRtpDataToDecodeChannelMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA, data: dataArray.buffer });
						}
					} else if (g_WebsocketOnlyAudoData) { // 只有音频业务时，将数据返还给页面主线程放音
						while (0 < _mediaSDKServerWs.msgBuffer.length){
							const rtpData = _mediaSDKServerWs.msgBuffer.shift();
							self.postMessage({type: ACTION_MSG_TYPE.DATA_TYPE.ONLY_AUDIO_RTP_PACKET, cid: g_websocketParam.cid, data: rtpData});
						}
						self.postMessage({type: ACTION_MSG_TYPE.DATA_TYPE.ONLY_AUDIO_RTP_PACKET, cid: g_websocketParam.cid, data: event.data});
					} else {
						// 音频包不等解码 worker 就绪，直接送解码通道（解码 worker 未初始化 wasm 时自行丢弃）。
						// 若随视频一起缓存，就绪后会一次性涌入播放器，这段时长会变成整通电话保持的固定延迟
						if (isAudioRtpPacket(new Uint8Array(event.data))) {
							sendRtpDataToDecodeChannelMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA, data: event.data });
							return;
						}
						if (!_mediaSDKServerWs.msgBuffer) {
							_mediaSDKServerWs.msgBuffer = [];
						} 
						// 解码 worker 未就绪时缓存数据，设置上限防止无界堆积
						if (_mediaSDKServerWs.msgBuffer.length >= 2000) {
							_mediaSDKServerWs.msgBuffer.shift();
						}
						_mediaSDKServerWs.msgBuffer.push(event.data);
					}	
				}
			}
			break;
		}
		case ACTION_MSG_TYPE.DATA_TYPE.SEND_RTP_DATA: { // 发送本端音视频数据（已封装为rtp包）到对端
			if (_mediaSDKServerWs) {
				_mediaSDKServerWs.send(event.data.data);
			}
			break;
		}
		case ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP: {
			console.log('[' + getCurrentDate() + '][rtp.handle.worker] stop.', event.data);
			if (g_rtpQueue) {
				g_rtpQueue.destroy();
			}
			g_rtpQueue = null;
			if (workerPort) {
				workerPort.close();
			}
			_mediaSDKServerWs.close();
			workerPort = null;
			break;
		}
		default:
			break;
	}
};

// 捕获 Worker 内部的错误
self.onerror = async function (event) {
	console.error('[rtp.handle.worker] Worker error occurred:', event.message);
	console.log("[rtp.handle.worker] close worker start, cid=", g_cid);
	if(_mediaSDKServerWs){
		await _mediaSDKServerWs.close();
		_mediaSDKServerWs = null;
	}	
	console.log("[rtp.handle.worker] close worker end, cid=", g_cid);
    // onmessage 是属性赋值（非 addEventListener），removeEventListener 移除不了；
    // 且具名函数表达式的名字 MessageHander 不在 worker 全局作用域，引用会 ReferenceError
    self.onmessage = null;  // 移除消息处理
    self.close();  // 关闭 Worker
}
