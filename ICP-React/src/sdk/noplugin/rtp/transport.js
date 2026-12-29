/** 本地媒体 WebSocket 和数据端口。握手成功后优先发音频，停止时先断流，再确认已撤下解码通道。 */
// 10 秒仅用于定位浏览器仍处于 CONNECTING 的连接。它不限制握手时长，也不参与原重试和首包时序。
const HANDSHAKE_OBSERVATION_MS = 10000;
const SOCKET_CONNECTING = 0;
let handshakeObservation = null;

/** 本线程只观察当前连接。先使观察失效，再撤销计时器，避免旧连接的迟到回调干扰新连接。 */
function cancelHandshakeObservation(socket) {
  const observation = handshakeObservation;
  if (!observation || observation.socket !== socket) return;
  handshakeObservation = null;
  try {
    clearTimeout(observation.timer);
  } catch {
    // 宿主封装的计时器可能拒绝撤销。任务即使被调度也会核对身份，不能影响原握手或关闭通知。
  }
}

/** 收包线程装好原事件后启动一次本机观察。只输出阶段和阈值，不记录连接地址、通话号和媒体内容。 */
function observeHandshake(socket) {
  const observation = { socket, timer: null };
  handshakeObservation = observation;
  try {
    observation.timer = setTimeout(() => {
      if (handshakeObservation !== observation) return;
      handshakeObservation = null;
      try {
        // 浏览器可能已改变状态而尚未派发 open 或 close。只在原实例此刻仍等待握手时记一次。
        if (_mediaSDKServerWs !== socket || socket.readyState !== SOCKET_CONNECTING) return;
        console.info(
          '[ICP][media-handshake]',
          JSON.stringify({ phase: 'connecting', thresholdMs: HANDSHAKE_OBSERVATION_MS }),
        );
      } catch {
        // 宿主禁用控制台时放弃诊断，不能触发 Worker 故障回收。
      }
    }, HANDSHAKE_OBSERVATION_MS);
  } catch {
    // 诊断计时不可用时仍由浏览器正常派发连接事件。
    handshakeObservation = null;
  }
}

/**
 * WebSocket 被浏览器在构造时同步拒绝时没有实例，也就没有后续 close。沿用页端的本地回收入口，
 * 只报告原类型 cid 与本地阶段，不上传地址、异常原文或虚构的服务器关闭码。未握手不能发首包。
 * 这只 Worker 保持可收 101，页端仍按原来的通道确认顺序关闭它。
 */
function createMediaSocket(param) {
  if (!param) return null;
  let socket;
  if (param.wssUrl) {
    try {
      if (typeof MozWebSocket !== 'undefined') return new MozWebSocket(param.wssUrl);
      socket = new WebSocket(param.wssUrl);
      socket.binaryType = 'arraybuffer';
      return socket;
    } catch {
      // 部分宿主会覆写 binaryType 的设置逻辑。若构造已成功，不能让这个半开对象留在后台。
      try {
        socket?.close();
      } catch {
        // 套接字已不可用时仍须通知页端回收另一只 Worker 和专用端口。
      }
    }
  }
  self.postMessage({
    type: ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_CLOSE,
    cid: param.cid,
    data: { cid: param.cid, localFailure: 'socket-create' },
  });
  return null;
}

/** 接收本路的端口、建链、上行发送和停止指令。实际握手与首包仍由 WebSocket 原事件驱动。 */
self.onmessage = async function MessageHander(event) {
  if (!event) {
    console.log('[' + getCurrentDate() + '][rtp.handle.worker] get message is invalid.');
    return;
  }
  switch (event.data.type) {
    case ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL: {
      // 创建rtp首包与解码之间的channel message通道， 方便后续数据传输
      console.log('[' + getCurrentDate() + '][rtp.handle.worker] init message channel.');
      attachDecoder(event.data.port, event.data.resumeAudio === true);
      break;
    }
    case ACTION_MSG_TYPE.DATA_TYPE.CREATE_WEBSOCKET_TO_BDC: {
      // 创建与bdc之间的websocket，用于接收发送音视频数据（rtp包）
      console.log('[' + getCurrentDate() + '][rtp.handle.worker] start create rtp websocket to bdc.');
      if (!g_websocketParam) g_websocketParam = event.data.websocketParam;
      cancelHandshakeObservation(_mediaSDKServerWs);
      _mediaSDKServerWs = createMediaSocket(g_websocketParam);
      if (!_mediaSDKServerWs) return;
      // 事件闭包只用本次实例撤销观察，避免旧连接的迟到事件撤销同号新连接的计时。
      const socket = _mediaSDKServerWs;
      g_cid = g_websocketParam.cid;
      _mediaSDKServerWs.msgBuffer = [];
      _mediaSDKServerWs.getFirstMarker = false;
      _mediaSDKServerWs.recvRtpMarkerCount = 0;

      if (g_websocketParam.type == 'audio') {
        g_WebsocketOnlyAudoData = true;
      }

      // 监听sdkServer websocket建立事件
      _mediaSDKServerWs.onopen = function (event) {
        cancelHandshakeObservation(socket);
        self.postMessage({
          type: ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ONPEN,
          cid: g_websocketParam.cid,
          data: {},
        });
        // 获取首包并发送
        // 第二个参数为rtp包头
        const sequenceNumber = 1; // 序列号
        const timestamp = new Date().getTime(); // 时间戳
        if (g_websocketParam.type == 'audioAndVideo') {
          const videoFirstPack = createRtp(sequenceNumber, timestamp, g_websocketParam.videoSsrc);
          const audioFirstPack = createRtp(sequenceNumber, timestamp, g_websocketParam.audioSsrc);
          _mediaSDKServerWs.send(videoFirstPack);
          _mediaSDKServerWs.send(audioFirstPack);
        } else if (g_websocketParam.type == 'audio') {
          const audioFirstPack = createRtp(sequenceNumber, timestamp, g_websocketParam.audioSsrc);
          _mediaSDKServerWs.send(audioFirstPack);
        }
      };

      // 关闭websocket连接
      _mediaSDKServerWs.onclose = function (event) {
        cancelHandshakeObservation(socket);
        // 原生 CloseEvent 不可结构化克隆，直接 postMessage 会抛 DataCloneError；主线程按 data.cid 做清理
        self.postMessage({
          type: ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_CLOSE,
          cid: g_websocketParam.cid,
          data: Object.assign(eventToPlainData(event), { cid: g_websocketParam.cid }),
        });
        // 先保持原关闭通知，再记录本地进度。正常关闭与主动停流不报告。
        if (event.code !== 1000) reportInterruptedVideo('close');
      };

      //监听sdkServer websocket发生异常、错误
      _mediaSDKServerWs.onerror = function (event) {
        cancelHandshakeObservation(socket);
        self.postMessage({
          type: ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ERROR,
          cid: g_websocketParam.cid,
          data: Object.assign(eventToPlainData(event), { cid: g_websocketParam.cid }),
        });
        // 部分浏览器先 error，随后线程可能已被回收。与后来的 close 共用一次记录。
        reportInterruptedVideo('error');
      };

      _mediaSDKServerWs.onmessage = receiveMediaPacket;
      observeHandshake(socket);
      break;
    }
    case ACTION_MSG_TYPE.DATA_TYPE.SEND_RTP_DATA: {
      // 发送本端音视频数据（已封装为rtp包）到对端
      if (_mediaSDKServerWs) {
        _mediaSDKServerWs.send(event.data.data);
      }
      break;
    }
    case ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP: {
      cancelHandshakeObservation(_mediaSDKServerWs);
      console.log('[' + getCurrentDate() + '][rtp.handle.worker] stop.', event.data);
      startingAudio.clear();
      g_decoderHandoff = null;
      if (g_rtpQueue) {
        g_rtpQueue.destroy();
      }
      g_rtpQueue = null;
      if (workerPort) {
        workerPort.onmessage = null;
      }
      if (_mediaSDKServerWs) {
        if (event.ports?.length) {
          _mediaSDKServerWs.onmessage = null;
          _mediaSDKServerWs.msgBuffer.length = 0;
        }
        _mediaSDKServerWs.close();
      }
      const icpDataPort = workerPort;
      workerPort = null;
      icpTransportLifecycle.closeStartingVideoPort(icpDataPort, event.ports?.[0], g_DecoderWorkerIsReady, (completed) =>
        icpTransportLifecycle.confirmWorkerStop(event, completed),
      );
      break;
    }
    default:
      break;
  }
};

// 捕获 Worker 内部的错误
self.onerror = async function (event) {
  cancelHandshakeObservation(_mediaSDKServerWs);
  console.error('[rtp.handle.worker] Worker error occurred:', event.message);
  console.log('[rtp.handle.worker] close worker start, cid=', g_cid);
  startingAudio.clear();
  g_rtpQueue?.destroy();
  if (_mediaSDKServerWs) {
    await _mediaSDKServerWs.close();
    _mediaSDKServerWs = null;
  }
  console.log('[rtp.handle.worker] close worker end, cid=', g_cid);
  // onmessage 是属性赋值（非 addEventListener），removeEventListener 移除不了；
  // 且具名函数表达式的名字 MessageHander 不在 worker 全局作用域，引用会 ReferenceError
  self.onmessage = null; // 移除消息处理
  self.close(); // 关闭 Worker
};
