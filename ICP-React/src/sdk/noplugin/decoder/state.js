/** 解码线程入口和每路独占状态。保留相对模块地址、解码偏好、媒体时钟与异常恢复计数。 */
export {}; // 将文件标记为 ES 模块
import wasm from './wasm/sdk.js';
import VideoStreamDecoder from './webcodecs.js';

var bDebugFlag = false;
let wasmInstance = null;
let g_encodeWasmInstance = null;
let webVideoCodecsDecoder = null;
let mspPlayConfig = null;
let g_cameraEncoderIsInit = false;
// 只保存旧版 2 号消息的尺寸和帧率，不保留摄像头帧、设备或上一代 WASM 堆。
let g_cameraConfig = null;
// 最终停止和故障退出都会取消恢复资格。内部复位不设置此标记。
let g_decoderRetiring = false;
let g_rtpDecoderIsInit = false;

// 日志节流：多路并发时 worker 内逐帧 console 的字符串拼接与控制台 I/O 开销明显（音频包/关键帧均逐条打印）。
// 默认关闭 log/info，页面 debug=true（sessionStorage.isDebug==1）时恢复输出；warn/error 始终保留。
var g_workerVerboseLog = false;
const __rawConsoleLog = console.log.bind(console);
const __rawConsoleInfo = console.info.bind(console);
console.log = function () {
  if (g_workerVerboseLog) __rawConsoleLog.apply(console, arguments);
};
console.info = function () {
  if (g_workerVerboseLog) __rawConsoleInfo.apply(console, arguments);
};

let g_rtpCacheBuffer = [];
// BUG20261125415925（仅H264，H265保持既有行为）：积压丢帧须以真实积压为前提。
// 手机流GOP约39s，纯计数判定会在无积压时也丢帧致周期性卡顿约20s；
// 判据=解码积压(时间戳滞回)或缓存水位，滞回状态跨GOP持续，回落恢复阈值才退出。
const G_RTP_BACKLOG_DROP_WATERMARK = 200; // JS缓存水位兜底（解码积压堆在wasm内部，JS数组近乎恒空）
const G_DECODE_BACKLOG_TS = 270000; // 解码积压进入阈值：3s(90kHz)，与cutdown一致
const G_DECODE_BACKLOG_RESUME_TS = 72000; // 解码积压退出阈值：0.8s，与cutdown恢复一致（滞回防锯齿）
let g_backlogDropping = false; // 积压丢帧滞回态：true=丢P帧中（随关键帧不复位）
let g_keyFrameRtpFlag = false;
let g_PFrameMaxShowCount = 500; // 默认关键帧之间可以解码播放500帧，一般摄像头关键帧50帧/2s
let g_keyFrameFllowCount = 0;

let g_iDecodeType = 1; // 解码模式：0--webcodecs解码  1--wasm解码
let g_videoPtType = 0; // pt值 102--H264  104--H265
var g_systemType = ''; // PC系统类型 windows arm linux_x86_64
let g_getMediaDataJson = null;
let g_cid = 0;

let g_rtpNewFrameTimestamp; // 收到rtp包中，最新一帧数据对应的时间戳
let g_beforeDecodeTimestamp = 0; // 最新一次准备解码的帧数据，对应的时间戳
let g_afterDecodeTimestamp; // 解码获得的最新一帧数据，对应的时间戳
let g_isKeyFrameExtracted = false;

// 实时性保护（webcodecs 路径）：解码吞吐不足时解码器内部队列积压（JS 层不可见），延迟无限增长。
// 按 decodeQueueSize 度量：超阈值丢P帧等关键帧跳到实时点，队列排空后恢复正常解码。
const REALTIME_DROP_QUEUE_FRAMES = 50; // 待解码队列超过50帧(约2s@25fps)开始丢P帧
const REALTIME_RESUME_QUEUE_FRAMES = 25; // 队列排空到25帧以内时恢复正常解码
let g_realtimeDropping = false; // 仅代表队列高水位，回落和参考帧是否完整分别判断
let g_missingReference = false; // 过载确实跳过了参考帧，须等关键帧重新建立依赖链
let g_realtimeDropCount = 0; // 累计丢弃P帧数

// rtp.handle.worker 丢弃过旧帧后，队列从 GOP 中间开始：等到关键帧再送解码（否则 webcodecs 参考不完整会花屏）
const WAIT_KEY_FRAME_TIMEOUT_MS = 5000; // 等关键帧超时(防长时间冻结)，超时强制恢复解码
let g_waitKeyFrame = false; // 正在等待关键帧
let g_waitKeyStartMs = 0; // 本次等待开始时刻
let g_waitKeyDropCount = 0; // 本次等待期间丢弃的帧数

// 实时性保护：以流启动时校准的"墙钟↔RTP时间戳"锚点度量媒体时间落后墙钟的延迟，
// 超阈值丢旧帧跳到下一个关键帧；关键帧整帧透传到帧尾后重锚墙钟，lag 归零即天然防抖。
const REALTIME_WALL_LAG_MS = 1500; // 墙钟延迟超过1.5s才触发丢帧跳关键帧
const RTP_PROCESS_SKIP_TIMEOUT_MS = 5000; // 跳帧等待关键帧超时，强制退出重新锚定
let g_realtimeSkipToKey = false; // 正在丢旧帧等待关键帧
let g_realtimeSkipCount = 0; // 累计丢弃RTP包数
let g_realtimeSkipStartMs = 0; // 本次跳帧开始时刻
let g_realtimePassKeyFrame = false; // 关键帧整帧透传中（起始包到marker帧尾包）
let g_wallAnchorMs = 0; // 墙钟锚点（收到首个视频包时校准）
let g_wallAnchorRtpTs = 0; // 锚点对应的RTP时间戳
// 诊断（仅 bDebugFlag 开启时上报）：drain 墙钟延迟采样 + 定期上报
let g_diagLastPostMs = 0;
let g_diagLastDrainLagMs = -1;

// 解码降级（作用域：本次会话/cid，仅逐级下降一次）：
// tier 0--webcodecs硬解  1--webcodecs软解  2--wasm软解
// 判据：解码器报错/熔断、首个关键帧送入后长时间无帧输出、出帧后停滞（输入仍在持续）
const DEGRADE_CHECK_INTERVAL_MS = 1000; // 看门狗检查周期
const DEGRADE_FIRST_FRAME_TIMEOUT_MS = 4000; // 关键帧送入后仍无帧输出的超时
const DEGRADE_STALL_TIMEOUT_MS = 2000; // 出帧后停止出帧的超时
const DEGRADE_ERROR_THRESHOLD = 3; // 连续解码错误次数阈值
const DEGRADE_REBUILD_THRESHOLD = 3; // 同一档位内解码器重建次数阈值：反复重建说明该档位不稳定，应降级
const DEGRADE_REBUILD_WINDOW_MS = 300000; // 重建计数窗口：距上次重建超过5分钟视为偶发，计数清零
const DEGRADE_REBUILD_GRACE_MS = 10000; // 解码器重建后的宽限期：期间不判定出帧停滞
let g_decodeTier = 2; // 当前档位（INIT 后按解码模式设定）
let g_startDecodeType = null; // 起播时 WebCodecs 选定的加速偏好，初始化成功后才赋值，不代表浏览器底层硬件状态
let g_degradeTimer = null; // 看门狗定时器
let g_degradeTriggered = false; // 当前档位是否已触发降级（防重入）
let g_wasmFallbackRequested = false; // 是否已请求主线程切 wasm（每会话一次）
let g_firstDemuxMs = 0; // 当前档位首个 demux 输出时刻
let g_lastDemuxMs = 0; // 最近一次 demux 输出时刻（判断输入是否在持续）
let g_lastOutputMs = 0; // 最近一次成功出帧时刻（墙钟，不能用 PTS）
let g_firstKeyFrameFedMs = 0; // 当前解码器（重建后同理）送入的第一帧关键帧时刻：首帧超时以它为起点，不被后续关键帧刷新
let g_firstFrameOut = false; // 当前档位是否已出过帧
let g_webcodecsErrorCount = 0; // 连续 webcodecs 错误计数
let g_webcodecsRebuildCount = 0; // 当前档位内解码器重建次数（自愈次数）
let g_lastRebuildMs = 0;
