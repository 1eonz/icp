/** 经典脚本的免插件构造器、编解码能力与跨线程消息常量。原始名称供公共 SDK 使用，禁止改成模块导出。 */
function ICPSDK_Dispatch_NoPlugin() {}

// webcodecs 探测用 codec 串（与实际解码配置保持一致）
const WEBCODECS_CODEC_H264 = 'avc1.640028'; // H.264 High Profile Level 4.0
const WEBCODECS_CODEC_H265 = 'hev1.1.6.L93.B0'; // H.265 HEVC Main Profile Level 3.1

// 铃声文件（语音包目录按 config.language 切换：cn-中文（默认） en-英文，对齐插件版 MSP_Config.ini [LAN] language 配置）
var buildStoneList = function () {
  var audioLang = 'cn';
  if (cloudICP && cloudICP.config && 'en' == cloudICP.config['language']) {
    audioLang = 'en';
  }
  return {
    183: '../../assets/audio/' + audioLang + '/183.wav',
    403: '../../assets/audio/' + audioLang + '/403.wav',
    404: '../../assets/audio/' + audioLang + '/404.wav',
    451: '../../assets/audio/' + audioLang + '/451.wav',
    452: '../../assets/audio/' + audioLang + '/452.wav',
    480: '../../assets/audio/' + audioLang + '/480.wav',
    486: '../../assets/audio/' + audioLang + '/486.wav',
    488: '../../assets/audio/' + audioLang + '/488.wav',
    In: '../../assets/audio/In.wav',
    ringback: '../../assets/audio/ringback.wav',
    note: '../../assets/audio/note.wav',
  };
};

var ACTION_MSG_TYPE = {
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
    REQUEST_WASM_FALLBACK: 128, // 解码 worker 请求切换 wasm 软解（重建 video.play.worker）
    DEGRADE_LOG: 129, // 解码 worker 的降级诊断日志（worker console 不进 serverLogger，需主线程落盘）
    YUV_DATA_ACK: 130, // 主线程已消费一帧 YUV，通知解码 worker 解除在途帧限流
    DEMUX_DATA_ACK: 131, // 主线程已渲染一帧 webcodecs 解码帧，通知解码 worker 解除在途帧背压
    DECODE_TIER_CHANGED: 132, // 解码档位变化（重建/降档）：主线程需把渲染通道切到 WebGL，禁止软解帧走 2D 上传
    DECODER_RECOVERY_EXHAUSTED: 133, // 同线程恢复耗尽，不是业务挂断或正常停止确认
  },
  ACTION_TYPE: {
    STOP_WASM: 'STOP_WASM',
  },
};
