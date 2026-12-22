/** 经典 RTP 专用线程。仅本路 WebSocket 和解码端口共享这些变量，主线程的共享信令不在此处运行。 */
let g_cid = 0;
let g_DecoderWorkerIsReady = false;
// 仅当前解码端口可以发起交接。暂停后只准收回一次在途语音，等待期间的 11 不能唤醒已退出的一代。
let g_decoderHandoff = null;
let g_WebsocketOnlyAudoData = false;

var g_rtpQueue = null;
let workerPort = null;
let _mediaSDKServerWs = null;
let g_websocketParam = null;
const startingAudio = new icpTransportLifecycle.StartingAudio();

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
    DECODE_WAIT_KEY_FRAME: 127, // 通知解码 worker 丢弃过旧帧，需等到关键帧再送解码
    YUV_DATA_ACK: 130, // 主线程 -> 解码 worker：一帧 YUV 已消费（在途帧限流）
    DECODER_RECOVERY_EXHAUSTED: 133, // 解码端口耗尽，短暂保存本连接还未转移的语音
  },
  ACTION_TYPE: {
    STOP_WASM: 'STOP_WASM',
  },
};
