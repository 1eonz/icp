/** 媒体端口、旧消息表与档位通知。132 为内部显示档位，130 和 131 只能归还各自序号。 */
let workerPort = null;

const ACTION_MSG_TYPE = {
  LOADING: {
    START: 'LOADING_START',
    SUCCESS: 'LOADING_SUCCESS',
    FAILED: 'LOADING_FAILED',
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
    REALTIME_DIAG: 126, // 实时性保护诊断（仅 isDebug 时上报）
    DECODE_WAIT_KEY_FRAME: 127, // rtp.handle.worker 丢弃了过旧帧，需等到关键帧再送解码
    REQUEST_WASM_FALLBACK: 128, // 解码降级：请求主线程重建 worker 切 wasm 软解
    DEGRADE_LOG: 129, // 降级诊断日志：worker 的 console 不进 serverLogger，需投递主线程落盘
    YUV_DATA_ACK: 130, // 主线程已消费一帧 YUV，解除在途帧限流
    DEMUX_DATA_ACK: 131, // 主线程已渲染一帧 webcodecs 解码帧，解除在途帧背压
    DECODE_TIER_CHANGED: 132, // 解码档位变化：主线程需把渲染通道切到 WebGL，禁止软解帧走 2D 上传
    DECODER_RECOVERY_EXHAUSTED: 133, // 同线程恢复耗尽，通知本路收包端暂停，并向所属页面报告
  },
  ACTION_TYPE: {
    STOP_WASM: 'STOP_WASM',
  },
};
const PROMISE_KEY_FRAME_TYPE_H264 = 5;
const PROMISE_KEY_FRAME_TYPE_H265 = 19;

// 通知主线程切换绘制通道。1 表示 WebCodecs 偏好软解，2 表示转向 WASM 的 YUV 输出。
// 依赖消息端口的先进先出：该消息先于后续软解帧投递。
const notifyDecodeTierChanged = (tier) => {
  try {
    self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.DECODE_TIER_CHANGED, cid: g_cid, tier: tier });
  } catch (e) {
    // 通知失败不阻塞解码主流程
  }
};

// 降级诊断日志：worker 的 console 不会进入页面 serverLogger 文件，同时投递主线程落盘
const degradeLog = (...args) => {
  try {
    console.warn(...args);
    self.postMessage({
      type: ACTION_MSG_TYPE.DATA_TYPE.DEGRADE_LOG,
      cid: g_cid,
      msg: args.map((a) => (a && 'object' == typeof a ? JSON.stringify(a) : String(a))).join(' '),
    });
  } catch {
    /* 线程退出期间日志端口可能已关闭。 */
  }
};
