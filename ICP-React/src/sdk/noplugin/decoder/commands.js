/** 处理初始化、编解码、媒体查询与停止。停止时先拆旧端口，再关闭本路资源并向本次私有端口确认。 */
self.onmessage = async function MessageHander(event) {
  try {
    switch (event.data.type) {
      case ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL:
        attachRtpInput(event.data.port);
        break;
      case ACTION_MSG_TYPE.DATA_TYPE.INIT_WORKER_VIDEO_DECODER:
        // 旧页端、独立解码线程和内部恢复均可不带端口。此时使用原加载器或本线程已有的编译结果。
        decoderModules.attach(event.ports?.[0]);
        await initializeDecoder(event.data);
        break;
      case ACTION_MSG_TYPE.DATA_TYPE.INIT_CAMERA_VIDEO_ENCODER:
        await initializeCamera(event.data);
        break;
      case ACTION_MSG_TYPE.DATA_TYPE.CAMERA_H264_DATA:
        encodeCameraPacket(event.data, true);
        break;
      case ACTION_MSG_TYPE.DATA_TYPE.CAMERA_YUV_DATA:
        encodeCameraPacket(event.data, false);
        break;
      // RTP 只能来自已交接的 MessagePort。旧页面直接发给专用线程的同号消息保持忽略。
      case ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA:
        break;
      case ACTION_MSG_TYPE.DATA_TYPE.QUERY_VIDEO_INFO: {
        console.log('[' + getCurrentDate() + '][W.Decoder] 收到查询视频信息请求, cid:', event.data.cid);
        const videoInfo = GetVideoInfo(event.data.cid);
        // 发送结果回主线程
        self.postMessage({
          type: ACTION_MSG_TYPE.DATA_TYPE.VIDEO_INFO_RESULT,
          cid: event.data.cid,
          videoInfo: videoInfo,
        });
        break;
      }
      case ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA_ACK: {
        // 收到第一个 ack 即说明主线程支持背压协议，此后启用；只认当前在途帧的 ack
        g_demuxThrottleEnabled = true;
        if (undefined === event.data.seq || event.data.seq === g_demuxInFlightSeq) {
          g_demuxInFlight = false;
        }
        break;
      }
      case ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA_ACK: {
        // 收到第一个 ack 即说明主线程支持限流协议，此后启用限流
        g_yuvThrottleEnabled = true;
        // 只认当前在途帧的 ack：超时放行后到达的迟到 ack 不得解除新帧的限制
        if (undefined === event.data.seq || event.data.seq === g_yuvInFlightSeq) {
          g_yuvInFlight = false;
          // 先归还在途资格，再交出短暂等待的压缩输入。解码可同步发出新一张，之后不能再清标志。
          resumeVideoAfterAck();
        }
        break;
      }
      case ACTION_MSG_TYPE.DATA_TYPE.PROVIDE_MEDIA_DATA_REQUEST: {
        console.log(
          '[' + getCurrentDate() + '][W.Decoder] 收到透传媒体流数据请求, cid:',
          event.data.cid,
          ', switch:',
          event.data.switch,
          ', type:',
          event.data.type,
        );
        if ('1' == event.data.switch) {
          g_getMediaDataJson = event.data;
        } else {
          g_getMediaDataJson = null;
        }
        break;
      }
      case ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP: {
        await shutdownDecoder(event);
        break;
      }
      default:
        break;
    }
  } catch (error) {
    // 不打印整条命令、异常正文或堆栈。名称只接受内置类别，避免宿主自定义错误名携带媒体或账号。
    const type = Number.isInteger(event.data?.type) ? event.data.type : -1;
    const steps = {
      1: 'initializeDecoder',
      2: 'initializeCamera',
      3: 'attachRtpInput',
      101: 'shutdownDecoder',
      116: 'encodeCameraPacket',
      117: 'encodeCameraPacket',
      120: 'GetVideoInfo',
    };
    const names = [
      'TypeError',
      'RangeError',
      'ReferenceError',
      'DataError',
      'InvalidStateError',
      'NotSupportedError',
      'RuntimeError',
    ];
    const category = names.includes(error?.name) ? error.name : 'Error';
    console.error('[W.Decoder] ' + (steps[type] || 'handleCommand') + ' type=' + type + ' ' + category);
  }
};
