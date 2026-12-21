/** 本地媒体 WebSocket 和数据端口。握手成功后优先发音频，停止时先断流，再确认已撤下解码通道。 */
// Worker 线程代码
self.onmessage = async function MessageHander(event) {
  if (!event) {
    console.log('[' + getCurrentDate() + '][rtp.handle.worker] get message is invalid.');
    return;
  }
  switch (event.data.type) {
    case ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL: {
      // 创建rtp首包与解码之间的channel message通道， 方便后续数据传输
      console.log('[' + getCurrentDate() + '][rtp.handle.worker] init message channel.');
      attachDecoder(event.data.port);
      break;
    }
    case ACTION_MSG_TYPE.DATA_TYPE.CREATE_WEBSOCKET_TO_BDC: {
      // 创建与bdc之间的websocket，用于接收发送音视频数据（rtp包）
      console.log('[' + getCurrentDate() + '][rtp.handle.worker] start create rtp websocket to bdc.');
      if (!g_websocketParam) g_websocketParam = event.data.websocketParam;
      if (!g_websocketParam || !g_websocketParam.wssUrl) {
        console.error('[' + getCurrentDate() + '][rtp.handle.worker] websocket wssurl is invalid.');
        return;
      }
      g_cid = g_websocketParam.cid;
      if (typeof MozWebSocket != 'undefined') {
        _mediaSDKServerWs = new MozWebSocket(g_websocketParam.wssUrl);
      } else {
        _mediaSDKServerWs = new WebSocket(g_websocketParam.wssUrl);
        _mediaSDKServerWs.binaryType = 'arraybuffer';
      }
      _mediaSDKServerWs.msgBuffer = [];
      _mediaSDKServerWs.getFirstMarker = false;
      _mediaSDKServerWs.recvRtpMarkerCount = 0;

      if (g_websocketParam.type == 'audio') {
        g_WebsocketOnlyAudoData = true;
      }

      // 监听sdkServer websocket建立事件
      _mediaSDKServerWs.onopen = function (event) {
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
        // 原生 CloseEvent 不可结构化克隆，直接 postMessage 会抛 DataCloneError；主线程按 data.cid 做清理
        self.postMessage({
          type: ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_CLOSE,
          cid: g_websocketParam.cid,
          data: Object.assign(eventToPlainData(event), { cid: g_websocketParam.cid }),
        });
      };

      //监听sdkServer websocket发生异常、错误
      _mediaSDKServerWs.onerror = function (event) {
        self.postMessage({
          type: ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ERROR,
          cid: g_websocketParam.cid,
          data: Object.assign(eventToPlainData(event), { cid: g_websocketParam.cid }),
        });
      };

      _mediaSDKServerWs.onmessage = receiveMediaPacket;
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
      console.log('[' + getCurrentDate() + '][rtp.handle.worker] stop.', event.data);
      startingAudio.clear();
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
