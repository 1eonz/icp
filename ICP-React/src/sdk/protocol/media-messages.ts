/**
 * 免插件候选代码与只读检查共用的消息字典。数值来自三套锁定入口与第一阶段源码组合的并集。
 * 这些是页面、RTP 线程和解码线程的内部消息，不能拿来代替服务端操作号、RTP 负载类型或 MSP 事件。
 * 这里只描述编号，某个入口是否支持它由各自的声明和收发分支决定。不要向旧页面注入全局对象。
 */
export const mediaMessages = {
  LOADING: {
    START: 'LOADING_START',
    SUCCESS: 'LOADING_SUCCESS',
    FAILED: 'LOADING_FAILED',
  },
  DATA_TYPE: {
    // 保留协议的原拼写 ONPEN。初始化与端口握手分开，收到连接事件不代表解码已经就绪。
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

    // 114 携带解码 PCM，125 携带纯音频 RTP，不能按同一种字节格式交给播放端。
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

    // 扩展按角色存在。131 在锁定多窗口解码器中为被动接收能力，不能自行开启确认窗口。
    REALTIME_DIAG: 126,
    DECODE_WAIT_KEY_FRAME: 127,
    REQUEST_WASM_FALLBACK: 128,
    DEGRADE_LOG: 129,
    YUV_DATA_ACK: 130,
    DEMUX_DATA_ACK: 131,
    // 仅第一阶段的页端与解码器配套启用。声明解码偏好或降档，不能推断设备实际使用的硬件。
    DECODE_TIER_CHANGED: 132,
    // 专用解码线程在本路端口暂停新音频转移并向本页报告耗尽。禁止转成服务器断线或上级挂断事件。
    DECODER_RECOVERY_EXHAUSTED: 133,
  },
  ACTION_TYPE: { STOP_WASM: 'STOP_WASM' },
} as const;

/** 让构建检查与候选桥接引用同一组历史标识，防止新代码拼错枚举名。 */
export type MediaMessageName = keyof typeof mediaMessages.DATA_TYPE;
