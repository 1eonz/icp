export {}; // 将文件标记为 ES 模块
import wasm from './wasm/sdk.js';
import VideoStreamDecoder from './webcodecs.js';

var bDebugFlag = false;
let wasmInstance = null;
let g_encodeWasmInstance = null;
let webVideoCodecsDecoder = null;
let mspPlayConfig = null;
let g_count = 0;
let g_cameraEncoderIsInit = false;
let g_rtpDecoderIsInit = false;

// 日志节流：多路并发时 worker 内逐帧 console 的字符串拼接与控制台 I/O 开销明显（音频包/关键帧均逐条打印）。
// 默认关闭 log/info，页面 debug=true（sessionStorage.isDebug==1）时恢复输出；warn/error 始终保留。
var g_workerVerboseLog = false;
const __rawConsoleLog = console.log.bind(console);
const __rawConsoleInfo = console.info.bind(console);
console.log = function () { if (g_workerVerboseLog) __rawConsoleLog.apply(console, arguments); };
console.info = function () { if (g_workerVerboseLog) __rawConsoleInfo.apply(console, arguments); };

let g_rtpCacheBuffer = [];
// BUG20261125415925（仅H264，H265保持既有行为）：积压丢帧须以真实积压为前提。
// 手机流GOP约39s，纯计数判定会在无积压时也丢帧致周期性卡顿约20s；
// 判据=解码积压(时间戳滞回)或缓存水位，滞回状态跨GOP持续，回落恢复阈值才退出。
const G_RTP_BACKLOG_DROP_WATERMARK = 200;   // JS缓存水位兜底（解码积压堆在wasm内部，JS数组近乎恒空）
const G_DECODE_BACKLOG_TS = 270000;         // 解码积压进入阈值：3s(90kHz)，与cutdown一致
const G_DECODE_BACKLOG_RESUME_TS = 72000;   // 解码积压退出阈值：0.8s，与cutdown恢复一致（滞回防锯齿）
let g_backlogDropping = false;              // 积压丢帧滞回态：true=丢P帧中（随关键帧不复位）
let g_keyFrameRtpFlag = false;
let g_PFrameMaxShowCount = 500;    // 默认关键帧之间可以解码播放500帧，一般摄像头关键帧50帧/2s
let g_keyFrameFllowCount = 0;

let g_iDecodeType = 1;     // 解码模式：0--webcodecs解码  1--wasm解码
let g_videoPtType = 0;    // pt值 102--H264  104--H265
var g_systemType = '';    // PC系统类型 windows arm linux_x86_64
let g_getMediaDataJson = null; 
let g_cid = 0; 

let g_rtpMaxTimestamp = 0; // rtp包中最大的时间戳
let g_rtpNewFrameTimestamp = 0; // 收到rtp包中，最新一帧数据对应的时间戳
let g_beforeDecodeTimestamp = 0; // 最新一次准备解码的帧数据，对应的时间戳
let g_afterDecodeTimestamp = 0; // 解码获得的最新一帧数据，对应的时间戳
let g_RtpGetOneFrameStaticCount = 0; // 解码前，从RTP包中获取的帧数据统计
let g_isKeyFrameExtracted = false;

// 实时性保护（webcodecs 路径）：解码吞吐不足时解码器内部队列积压（JS 层不可见），延迟无限增长。
// 按 decodeQueueSize 度量：超阈值丢P帧等关键帧跳到实时点，队列排空后恢复正常解码。
const REALTIME_DROP_QUEUE_FRAMES = 50;   // 待解码队列超过50帧(约2s@25fps)开始丢P帧
const REALTIME_RESUME_QUEUE_FRAMES = 25; // 队列排空到25帧以内时恢复正常解码
let g_realtimeDropping = false;          // 丢帧状态：丢P帧直到队列排空后的关键帧
let g_realtimeDropCount = 0;             // 累计丢弃P帧数

// rtp.handle.worker 丢弃过旧帧后，队列从 GOP 中间开始：等到关键帧再送解码（否则 webcodecs 参考不完整会花屏）
const WAIT_KEY_FRAME_TIMEOUT_MS = 5000;  // 等关键帧超时(防长时间冻结)，超时强制恢复解码
let g_waitKeyFrame = false;              // 正在等待关键帧
let g_waitKeyStartMs = 0;                // 本次等待开始时刻
let g_waitKeyDropCount = 0;              // 本次等待期间丢弃的帧数

// 实时性保护：以流启动时校准的"墙钟↔RTP时间戳"锚点度量媒体时间落后墙钟的延迟，
// 超阈值丢旧帧跳到下一个关键帧；关键帧整帧透传到帧尾后重锚墙钟，lag 归零即天然防抖。
const REALTIME_WALL_LAG_MS = 1500;       // 墙钟延迟超过1.5s才触发丢帧跳关键帧
const RTP_PROCESS_SKIP_TIMEOUT_MS = 5000;// 跳帧等待关键帧超时，强制退出重新锚定
let g_realtimeSkipToKey = false;         // 正在丢旧帧等待关键帧
let g_realtimeSkipCount = 0;             // 累计丢弃RTP包数
let g_realtimeSkipStartMs = 0;           // 本次跳帧开始时刻
let g_realtimePassKeyFrame = false;      // 关键帧整帧透传中（起始包到marker帧尾包）
let g_wallAnchorMs = 0;                  // 墙钟锚点（收到首个视频包时校准）
let g_wallAnchorRtpTs = 0;               // 锚点对应的RTP时间戳
// 诊断（仅 bDebugFlag 开启时上报）：drain 墙钟延迟采样 + 定期上报
let g_diagLastPostMs = 0;
let g_diagLastDrainLagMs = -1;

// 解码降级（作用域：本次会话/cid，仅逐级下降一次）：
// tier 0--webcodecs硬解  1--webcodecs软解  2--wasm软解
// 判据：解码器报错/熔断、首个关键帧送入后长时间无帧输出、出帧后停滞（输入仍在持续）
const DEGRADE_CHECK_INTERVAL_MS = 1000;        // 看门狗检查周期
const DEGRADE_FIRST_FRAME_TIMEOUT_MS = 4000;   // 关键帧送入后仍无帧输出的超时
const DEGRADE_STALL_TIMEOUT_MS = 2000;         // 出帧后停止出帧的超时
const DEGRADE_ERROR_THRESHOLD = 3;             // 连续解码错误次数阈值
const DEGRADE_REBUILD_THRESHOLD = 3;           // 同一档位内解码器重建次数阈值：反复重建说明该档位不稳定，应降级
const DEGRADE_REBUILD_WINDOW_MS = 300000;      // 重建计数窗口：距上次重建超过5分钟视为偶发，计数清零
const DEGRADE_REBUILD_GRACE_MS = 10000;        // 解码器重建后的宽限期：期间不判定出帧停滞
let g_decodeTier = 2;                          // 当前档位（INIT 后按解码模式设定）
let g_degradeTimer = null;                     // 看门狗定时器
let g_degradeTriggered = false;                // 当前档位是否已触发降级（防重入）
let g_wasmFallbackRequested = false;           // 是否已请求主线程切 wasm（每会话一次）
let g_firstDemuxMs = 0;                        // 当前档位首个 demux 输出时刻
let g_lastDemuxMs = 0;                         // 最近一次 demux 输出时刻（判断输入是否在持续）
let g_lastOutputMs = 0;                        // 最近一次成功出帧时刻（墙钟，不能用 PTS）
let g_firstKeyFrameFedMs = 0;                  // 当前解码器（重建后同理）送入的第一帧关键帧时刻：首帧超时以它为起点，不被后续关键帧刷新
let g_firstFrameOut = false;                   // 当前档位是否已出过帧
let g_webcodecsErrorCount = 0;                 // 连续 webcodecs 错误计数
let g_webcodecsRebuildCount = 0;               // 当前档位内解码器重建次数（自愈次数）
let g_lastRebuildMs = 0;                       // 最近一次解码器报错/重建的时刻（重建计数的时间窗口，也是重建后宽限期的起点）

// 判断RTP包是否为关键帧起始包（H264: SPS/PPS/IDR单NAL 或 FU-A首片IDR；H265: VPS/SPS/PPS/IDR单NAL 或 FU首片）
function isKeyFrameStartPacket(pkt) {
    try {
        if (!pkt || pkt.length < 14) return false;
        if (102 == g_videoPtType) {
            const nal = 0x1F & pkt[12];
            if (5 == nal || 7 == nal || 8 == nal) return true;               // 单NAL: IDR / SPS / PPS
            if (28 == nal && (0x80 & pkt[13]) && 5 == (0x1F & pkt[13])) return true; // FU-A首片且NAL类型为IDR
        } else if (104 == g_videoPtType) {
            const t = (0x7E & pkt[12]) >> 1;
            if (19 == t || 32 == t || 33 == t || 34 == t) return true;         // 单NAL: IDR/VPS/SPS/PPS
            // FU首片：H265 NAL头占2字节，FU头在 pkt[14]（S位 + 低6位类型）
            if (49 == t && pkt.length > 15 && (0x80 & pkt[14])) {
                const ft = 0x3F & pkt[14];
                if (19 == ft || 32 == ft || 33 == ft || 34 == ft) return true;
            }
        }
    } catch (e) { }
    return false;
}

// 提取RTP包时间戳（90kHz）
function rtpTimestamp(pkt) {
    return ((0x000000FF & pkt[4]) << 24) + ((0x000000FF & pkt[5]) << 16)
        + ((0x000000FF & pkt[6]) << 8) + (0x000000FF & pkt[7]);
}

// 判断是否为本路视频RTP包（实时性保护各入口共用；音频包直接放行，不做丢帧判定）
function isVideoRtpPacket(pkt) {
    return !!(pkt && pkt.length >= 8 && g_videoPtType == (0x7F & pkt[1]));
}

// 计算包媒体时间落后墙钟的毫秒数（<0 表示超前）；首个包校准锚点，媒体超前超3s（漂移/回绕）时重新锚定
function realtimeRtpWallLagMs(pkt) {
    try {
        if (!isVideoRtpPacket(pkt)) return 0; // 仅视频包（音频时钟不同，跳过）
        const ts = rtpTimestamp(pkt);
        const nowMs = performance.now();
        if (0 === g_wallAnchorMs) {
            g_wallAnchorMs = nowMs;
            g_wallAnchorRtpTs = ts;
            return 0;
        }
        let lagMs = (nowMs - g_wallAnchorMs) - (ts - g_wallAnchorRtpTs) / 90;
        if (lagMs < -3000 || lagMs > 3600000) { // 媒体超前墙钟(漂移/回绕)或异常：重新锚定
            g_wallAnchorMs = nowMs;
            g_wallAnchorRtpTs = ts;
            return 0;
        }
        return lagMs;
    } catch (e) { }
    return 0;
}

// 实时性保护丢包决策（入口/drain 共用）：返回 true 表示丢弃该包。
// 超阈值进入跳帧态丢包；关键帧起始包起整帧透传到帧尾（marker），防止关键帧被延迟判定锯断导致解码断流。
function realtimeRtpDropDecision(pkt, lagMs) {
    const isKey = isKeyFrameStartPacket(pkt);
    const isFrameEnd = (0 !== (0x80 & pkt[1])); // RTP marker位：帧最后一个包
    if (g_realtimeSkipToKey) {
        if (isKey) {
            g_realtimeSkipToKey = false;
            g_realtimePassKeyFrame = true; // 从关键帧起始包开始整帧透传
            g_realtimeSkipStartMs = performance.now(); // 透传态超时起点
            console.info('[' + getCurrentDate() + '][W.Decoder][RealtimeGuard][RTP] 关键帧到达, 整帧透传开始'
                + ', 本次已丢弃 ' + g_realtimeSkipCount + ' 包, cid:' + g_cid);
            return false;
        }
        if (performance.now() - g_realtimeSkipStartMs > RTP_PROCESS_SKIP_TIMEOUT_MS) {
            g_realtimeSkipToKey = false;
            g_wallAnchorMs = 0; // 超时强退并重新锚定墙钟
            console.warn('[' + getCurrentDate() + '][W.Decoder][RealtimeGuard][RTP] 跳帧超时强退(未识别到关键帧)'
                + ', 丢弃 ' + g_realtimeSkipCount + ' 包, cid:' + g_cid);
            return false;
        }
        g_realtimeSkipCount++;
        return true; // 丢弃旧帧的包
    }
    if (g_realtimePassKeyFrame) {
        // 帧尾 marker 丢失时超时强退并重锚，避免透传态永久停留导致实时性保护失效
        const isTimeout = performance.now() - g_realtimeSkipStartMs > RTP_PROCESS_SKIP_TIMEOUT_MS;
        if (isFrameEnd || isTimeout) {
            g_realtimePassKeyFrame = false;
            // 跳帧追赶完成：以本帧重锚墙钟，lag 归零，需再积压一个阈值才会再次触发
            g_wallAnchorMs = performance.now();
            g_wallAnchorRtpTs = rtpTimestamp(pkt);
            if (isTimeout) {
                console.warn('[' + getCurrentDate() + '][W.Decoder][RealtimeGuard][RTP] 关键帧透传超时强退, cid:' + g_cid);
            }
        }
        return false; // 关键帧整帧透传（含marker帧尾包本身）
    }
    if (lagMs > REALTIME_WALL_LAG_MS) {
        if (isKey) {
            g_realtimePassKeyFrame = true; // 关键帧起始包：整帧透传（后续分片不被延迟判定锯断）
            g_realtimeSkipStartMs = performance.now();
            return false;
        }
        g_realtimeSkipToKey = true;
        g_realtimeSkipStartMs = performance.now();
        g_realtimeSkipCount++;
        console.warn('[' + getCurrentDate() + '][W.Decoder][RealtimeGuard][RTP] 墙钟延迟≈' + lagMs.toFixed(0)
            + 'ms > ' + REALTIME_WALL_LAG_MS + 'ms, 丢旧帧跳到关键帧, cid:' + g_cid);
        return true;
    }
    return false;
}

// RTP入口实时性保护：在 onmessage 收包处调用，返回 true 表示丢弃该包（不入队）。
function realtimeRtpInputGuard(pkt) {
    try {
        if (!isVideoRtpPacket(pkt)) return false;
        const lagMs = realtimeRtpWallLagMs(pkt);
        // 诊断上报仅调试模式开启，避免主线程无消费方时的常驻消息
        const nowDiag = performance.now();
        if (bDebugFlag && nowDiag - g_diagLastPostMs > 2000) {
            g_diagLastPostMs = nowDiag;
            try {
                self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.REALTIME_DIAG, cid: g_cid, buf: g_rtpCacheBuffer.length,
                    inLag: Math.round(lagMs), drLag: Math.round(g_diagLastDrainLagMs),
                    q: (null !== webVideoCodecsDecoder && webVideoCodecsDecoder.getDecodeQueueSize) ? webVideoCodecsDecoder.getDecodeQueueSize() : -1,
                    skip: g_realtimeSkipCount, drop: g_realtimeDropCount,
                    dropping: g_realtimeDropping, skipToKey: g_realtimeSkipToKey });
            } catch (diagErr) { }
        }
        return realtimeRtpDropDecision(pkt, lagMs);
    } catch (e) { }
    return false;
}

// RTP drain 实时性保护：兜底定时器饥饿导致 g_rtpCacheBuffer 内包变陈旧的场景。
function realtimeRtpDrainGuard(pkt) {
    try {
        if (!isVideoRtpPacket(pkt)) return false;
        const lagMs = realtimeRtpWallLagMs(pkt);
        g_diagLastDrainLagMs = lagMs;
        return realtimeRtpDropDecision(pkt, lagMs);
    } catch (e) { }
    return false;
}

// RTP缓存排水：同步排空队列，逐个送 wasm 组帧（H264/H265 共用）；超长包丢弃（wasm 内部缓冲固定 1500 且无边界检查）
// 注意：必须在收包处同步调用，不能依赖 setTimeout——后台标签页/Worker 的定时器会被浏览器节流，
// 会导致队列只进不出、内存无界增长直至 OOM。
function drainRtpCacheBuffer() {
    if (null == wasmInstance) return;
    let drained = 0;
    while (null != wasmInstance && g_rtpCacheBuffer.length > 0 && drained++ < 128) {
        const rtpData = g_rtpCacheBuffer.shift();
        if (!rtpData) break;
        // 排队期间解码器可能刚启动并新建了线程（线程池在解码器启动时才扩充）。
        // 以真正送入 wasm 的时刻为准再判断一次，否则主线程会等一个还没启动的解码线程而卡死
        if (pthreadPendingCount() > 0) {
            pthreadReholdPacket(rtpData);
            return;
        }
        const lastDataLen = rtpData.byteLength;
        if (lastDataLen > 1500) {
            console.warn('[' + getCurrentDate() + '][W.Decoder] rtp packet too large(' + lastDataLen + 'B > 1500B), drop it. cid:', g_cid);
            continue;
        }
        if (realtimeRtpDrainGuard(rtpData)) continue;
        // 恢复流程会把全局 wasmInstance 置空，这里用局部引用，保证触发恢复后 finally 仍能正确释放
        const inst = wasmInstance;
        const bufferPtr = inst._malloc(lastDataLen);
        try {
            inst.HEAP8.set(rtpData, bufferPtr);
            inst._PushVideoRTPPacket(g_cid, bufferPtr, lastDataLen);
            g_rtpPushErrCount = 0;
        } catch (e) {
            // 单包失败继续处理后续包；连续失败说明 wasm 实例已不可用，接入统一恢复通道
            g_rtpPushErrCount++;
            console.warn('[' + getCurrentDate() + '][W.Decoder] push rtp error(' + g_rtpPushErrCount + '):', e, 'cid:', g_cid);
            if (g_rtpPushErrCount >= RTP_PUSH_ERR_MAX) {
                g_rtpPushErrCount = 0;
                startWorkerRecovery('push rtp error');
            }
        } finally {
            try {
                inst._free(bufferPtr);
            } catch (freeErr) {
                console.warn('[' + getCurrentDate() + '][W.Decoder] free rtp buffer error:', freeErr, 'cid:', g_cid);
            }
        }
    }
}

let workerPort = null;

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
        REALTIME_DIAG: 126,           // 实时性保护诊断（仅 isDebug 时上报）
        DECODE_WAIT_KEY_FRAME: 127,    // rtp.handle.worker 丢弃了过旧帧，需等到关键帧再送解码
        REQUEST_WASM_FALLBACK: 128,    // 解码降级：请求主线程重建 worker 切 wasm 软解
        DEGRADE_LOG: 129,              // 降级诊断日志：worker 的 console 不进 serverLogger，需投递主线程落盘
        YUV_DATA_ACK: 130,             // 主线程已消费一帧 YUV，解除在途帧限流
        DEMUX_DATA_ACK: 131,           // 主线程已渲染一帧 webcodecs 解码帧，解除在途帧背压
    },
    ACTION_TYPE: {
      STOP_WASM: 'STOP_WASM'
    }
};
const PROMISE_KEY_FRAME_TYPE_H264 = 5;
const PROMISE_KEY_FRAME_TYPE_H265 = 19;

// 降级诊断日志：worker 的 console 不会进入页面 serverLogger 文件，同时投递主线程落盘
const degradeLog = (...args) => {
    try {
        console.warn(...args);
        self.postMessage({
            type: ACTION_MSG_TYPE.DATA_TYPE.DEGRADE_LOG,
            cid: g_cid,
            msg: args.map(a => (a && 'object' == typeof a) ? JSON.stringify(a) : String(a)).join(' ')
        });
    } catch (e) { }
};

const loadWasm = async () => {
    try {
        const instance = await wasm();
        console.log('[' + getCurrentDate() + '][W.Decoder] MSP Wasm', 'loading successfully!');
        return instance;
    } catch (error) {
        console.error('[' + getCurrentDate() + '][W.Decoder] MSP Wasm', 'loading failed!');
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

//*** 初始化webcodecs解码器 ****
const initWebCodecsDecoder = async () => {
    const config = {
        onDecodeError: error => {
            if (error?.restart) {
                g_isKeyFrameExtracted = false;
                // 解码器随后由 SDK 重建，新解码器要等到下一个关键帧才出帧。看门狗的出帧基线同步复位，
                // 否则会按重建前最后一次出帧的时间判定"解码停滞"，在等待关键帧期间就把这一路降级到软解。
                // 同时记下报错时刻，让重建后的宽限期从报错时就开始（GPU 进程无响应时，重建本身也会被延迟）
                g_firstFrameOut = false;
                g_firstKeyFrameFedMs = 0;
                g_lastRebuildMs = performance.now();
            }
            degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] decoder error:', error.type, ',', error.message);
        },
        onStatusChange: statusInfo => {            
            // 可以在这里更新UI显示当前状态
            switch (statusInfo.status) {
                case 'waiting_keyframe':
                  // 等待关键帧
                  console.info('[' + getCurrentDate() + '][W.Decoder] worker 解码器状态:', statusInfo.message);
                  break;
                case 'recovered':
                    g_webcodecsRebuildCount++;
                    g_lastRebuildMs = performance.now();
                    degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] webcodecs status recovered (rebuild '
                        + g_webcodecsRebuildCount + '):', statusInfo.message);
                  break;
                case 'failed':
                    g_webcodecsErrorCount++;
                    degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] webcodecs status failed:', statusInfo.message);
                  break;
                case 'error':
                    console.error('[' + getCurrentDate() + '][W.Decoder] worker 解码器状态:', statusInfo.message);
                  break;
                default:
                  // 无
                  break;
              }
        },
        onFirstFrameDecoded: () => {
            console.log('[' + getCurrentDate() + '][W.Decoder] worker 首帧解码完成！');
        }
    };
    webVideoCodecsDecoder = new VideoStreamDecoder(config);
    await webVideoCodecsDecoder.init(g_videoPtType, g_systemType, handleFrame);
    webVideoCodecsDecoder.readyFlag = true;
};

//*** 解码健康看门狗与降级（webcodecs硬解 -> webcodecs软解 -> wasm软解） ****
const resetDecodeHealthStats = () => {
    g_firstDemuxMs = 0;
    g_lastDemuxMs = 0;
    g_lastOutputMs = 0;
    g_firstKeyFrameFedMs = 0;
    g_firstFrameOut = false;
    g_webcodecsErrorCount = 0;
    g_webcodecsRebuildCount = 0;
    g_lastRebuildMs = 0;
};

const stopDegradeWatchdog = () => {
    if (null != g_degradeTimer) {
        clearInterval(g_degradeTimer);
        g_degradeTimer = null;
    }
};

// 请求主线程重建 video.play.worker，以 wasm 软解模式继续（每会话仅一次）
const requestWasmFallback = (reason) => {
    if (g_wasmFallbackRequested) return;
    g_wasmFallbackRequested = true;
    g_decodeTier = 2;
    g_degradeTriggered = true;
    stopDegradeWatchdog();
    if (null != webVideoCodecsDecoder) {
        webVideoCodecsDecoder.readyFlag = false;
    }
    degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] request wasm fallback, reason:', reason, ', cid:', g_cid);
    self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.REQUEST_WASM_FALLBACK, cid: g_cid, reason: reason });
};

// 逐级降级：当前档位失败后先尝试 webcodecs 软解，软解也失败再请求 wasm
const triggerDegrade = async (reason) => {
    if (g_degradeTriggered || g_decodeTier >= 2 || g_wasmFallbackRequested) return;
    g_degradeTriggered = true;
    const startMs = performance.now();
    const queueSize = (null != webVideoCodecsDecoder && webVideoCodecsDecoder.getDecodeQueueSize) ? webVideoCodecsDecoder.getDecodeQueueSize() : -1;
    degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] tier', g_decodeTier, '->', g_decodeTier + 1,
        ', reason:', reason, ', cid:', g_cid, ', queue:', queueSize);
    if (0 == g_decodeTier) {
        try {
            // 重建期间暂停喂帧，避免 decoder 已关闭而短暂异常
            if (null != webVideoCodecsDecoder) {
                webVideoCodecsDecoder.readyFlag = false;
            }
            const ok = (null != webVideoCodecsDecoder) && await webVideoCodecsDecoder.degradeToSoftware();
            if (ok) {
                g_decodeTier = 1;
                webVideoCodecsDecoder.readyFlag = true;
                resetDecodeHealthStats();
                // 软解重建后需要重新等关键帧，清理实时性保护遗留状态避免误判
                g_waitKeyFrame = false;
                g_waitKeyDropCount = 0;
                g_realtimeDropping = false;
                g_degradeTriggered = false;
                degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] switched to webcodecs software, cost:',
                    (performance.now() - startMs).toFixed(0) + 'ms, cid:', g_cid);
                return;
            }
            degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] rebuild webcodecs software failed, cost:',
                (performance.now() - startMs).toFixed(0) + 'ms, cid:', g_cid);
        } catch (e) {
            degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] rebuild webcodecs software error:', e && e.message, ', cid:', g_cid);
        }
    }
    requestWasmFallback(reason);
};

// 看门狗：单定时器低频检查，每帧只更新墙钟时间戳
const checkDecodeHealth = () => {
    try {
        if (g_decodeTier >= 2 || g_wasmFallbackRequested) return;
        if (null != webVideoCodecsDecoder && webVideoCodecsDecoder.circuitBroken) {
            triggerDegrade('circuit_broken');
            return;
        }
        if (g_webcodecsErrorCount >= DEGRADE_ERROR_THRESHOLD) {
            triggerDegrade('decode-error');
            return;
        }
        // 距上次重建已超过窗口：之前故障后已稳定运行，视为偶发，计数清零重新累计
        if (g_webcodecsRebuildCount > 0 && (performance.now() - g_lastRebuildMs) > DEGRADE_REBUILD_WINDOW_MS) {
            g_webcodecsRebuildCount = 0;
        }
        // 同一档位内反复重建解码器：偶发错误自愈可接受，但反复重建说明该档位不稳定，降级换档
        if (g_webcodecsRebuildCount >= DEGRADE_REBUILD_THRESHOLD) {
            degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] check fail: repeated decoder rebuild, count:',
                g_webcodecsRebuildCount, ', cid:', g_cid);
            triggerDegrade('repeat-rebuild');
            return;
        }
        // 解码器刚重建过：多路同时重建时 GPU 进程需要时间恢复，期间短时间不出帧不作为降级依据。
        // 实测 webcodecs 软解的内存同样占用在 GPU 进程（每路约 350MB），此时降级到软解既恢复不了画面，还会成倍增加内存
        if (g_lastRebuildMs > 0 && (performance.now() - g_lastRebuildMs) < DEGRADE_REBUILD_GRACE_MS) return;
        // 主动等关键帧/跳帧期间没有送解码，不判定为停滞（避免实时性保护误触发降级）
        if (g_waitKeyFrame || g_realtimeSkipToKey || g_realtimePassKeyFrame) return;
        if (0 == g_firstDemuxMs) return;
        const nowMs = performance.now();
        // 解码器未就绪（初始化失败/未创建）：webcodecs 通路无法解码，直接降级
        if (null == webVideoCodecsDecoder || !webVideoCodecsDecoder.readyFlag) {
            if ((nowMs - g_firstDemuxMs) > DEGRADE_FIRST_FRAME_TIMEOUT_MS) {
                degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] check fail: decoder not ready, sinceFirstDemux:',
                    (nowMs - g_firstDemuxMs).toFixed(0) + 'ms, cid:', g_cid);
                triggerDegrade('decoder-not-ready');
            }
            return;
        }
        if (!g_firstFrameOut) {
            // 关键帧已送入但仍无帧输出，视为硬解静默失败。
            // 计时起点是送入的第一帧关键帧：若以最近一帧关键帧为起点，关键帧间隔小于超时时间时永远不会触发
            if (g_firstKeyFrameFedMs > 0 && (nowMs - g_firstKeyFrameFedMs) > DEGRADE_FIRST_FRAME_TIMEOUT_MS) {
                degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] check fail: no first frame, sinceFirstKeyFrameFed:',
                    (nowMs - g_firstKeyFrameFedMs).toFixed(0) + 'ms, sinceFirstDemux:', (nowMs - g_firstDemuxMs).toFixed(0)
                    + 'ms, queue:', (null != webVideoCodecsDecoder && webVideoCodecsDecoder.getDecodeQueueSize) ? webVideoCodecsDecoder.getDecodeQueueSize() : -1
                    + ', cid:', g_cid);
                triggerDegrade('first-frame-timeout');
            }
            return;
        }
        // 输入仍在持续但没有输出：判定解码停滞
        if ((nowMs - g_lastOutputMs) > DEGRADE_STALL_TIMEOUT_MS
            && (nowMs - g_lastDemuxMs) <= DEGRADE_STALL_TIMEOUT_MS) {
            degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] check fail: output stall, sinceLastOutput:',
                (nowMs - g_lastOutputMs).toFixed(0) + 'ms, sinceLastDemux:', (nowMs - g_lastDemuxMs).toFixed(0)
                + 'ms, queue:', (null != webVideoCodecsDecoder && webVideoCodecsDecoder.getDecodeQueueSize) ? webVideoCodecsDecoder.getDecodeQueueSize() : -1
                + ', cid:', g_cid);
            triggerDegrade('frame-stall');
        }
    } catch (e) { }
};

const startDegradeWatchdog = () => {
    if (null != g_degradeTimer) return;
    if (0 != g_iDecodeType) return; // wasm 解码档不再降级
    g_degradeTimer = setInterval(checkDecodeHealth, DEGRADE_CHECK_INTERVAL_MS);
    degradeLog('[' + getCurrentDate() + '][W.Decoder][degrade] watchdog start, interval:',
        DEGRADE_CHECK_INTERVAL_MS + 'ms, cid:', g_cid);
};

const handleSendRtpData = (start, size) => {
    // console.log('[' + getCurrentDate() + '][W.Decoder] handleSendRtpData: ', Date.now());
    const u8s = g_encodeWasmInstance.HEAP8.subarray(start, start + size);
    const rawBuffer = new Uint8Array(u8s);
    self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.SEND_RTP_DATA, start: rawBuffer, size: size});
};

// 在途帧限流：上一帧未被主线程确认消费前不再发新帧，避免主线程卡顿时带画面数据的消息在队列里堆积导致 OOM。
// 运行时协商：收到主线程的第一个 YUV_DATA_ACK 后才启用限流。旧版页面脚本不回 ack，此时自动保持限流前的行为，
// 避免“新 worker + 旧页面脚本”混用时画面被压到约 1 帧/秒。
// 超时兜底：主线程 1 秒内未确认（页面脚本被冻结/暂停）时放行下一帧，之后每路每秒最多再发 1 帧。
const YUV_INFLIGHT_TIMEOUT_MS = 1000;
let g_yuvThrottleEnabled = false;
let g_yuvInFlight = false;
let g_yuvInFlightSince = 0;
let g_yuvSeq = 0;
let g_yuvInFlightSeq = 0;
let g_yuvSentCount = 0;
let g_yuvDropCount = 0;
let g_yuvStatTime = 0;

// DEMUX 通路背压（webcodecs 解码帧）：主线程渲染完一帧后回 ack，未确认前不再发新帧，
// 避免主线程渲染慢时已解码 VideoFrame 在消息队列堆积（显存/内存双占用、端到端延迟上升）。
// 与 YUV 一致采用运行时协商：收到首个 DEMUX_DATA_ACK 后才启用，兼容旧版页面脚本。
const DEMUX_INFLIGHT_TIMEOUT_MS = 1000;
let g_demuxThrottleEnabled = false;
let g_demuxInFlight = false;
let g_demuxInFlightSince = 0;
let g_demuxSeq = 0;
let g_demuxInFlightSeq = 0;
let g_demuxSentCount = 0;
let g_demuxDropCount = 0;
let g_demuxStatTime = 0;
const handleYUVData = (start, size, pts, width, height, timestamp) => {
    const now = performance.now();
    // 被限流丢弃的帧也必须更新，否则会被解码积压丢帧逻辑误判为积压
    g_afterDecodeTimestamp = timestamp;
    // 统计起点在流初始化时设置；未经初始化路径时以首帧时间作为起点
    if (g_yuvStatTime <= 0) {
        g_yuvStatTime = now;
    }

    if (g_yuvThrottleEnabled && g_yuvInFlight && (now - g_yuvInFlightSince) < YUV_INFLIGHT_TIMEOUT_MS) {
        g_yuvDropCount++;
    } else {
        const u8s = wasmInstance.HEAP8.subarray(start, start + size);
        const output = new Uint8Array(u8s);
        g_yuvInFlight = true;
        g_yuvInFlightSince = now;
        g_yuvSentCount++;
        g_yuvInFlightSeq = ++g_yuvSeq;
        try {
            self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA, seq: g_yuvInFlightSeq, data: output, size: size, pts: pts, width: width, height: height });
        } catch (e) {
            g_yuvInFlight = false;
            throw e;
        }
    }
    // 每 10 秒汇总一次限流情况，不逐帧打印；只在有丢帧时输出，经 degradeLog 投递主线程，使其进入页面日志
    if (now - g_yuvStatTime >= 10000) {
        if (g_yuvDropCount > 0) {
            degradeLog('[' + getCurrentDate() + '][W.Decoder][YUV_FLOW] cid:', g_cid, ' , sent:', g_yuvSentCount, ' , dropped(in-flight):', g_yuvDropCount);
        }
        g_yuvSentCount = 0;
        g_yuvDropCount = 0;
        g_yuvStatTime = now;
    }
};

// 音频 RTP 直接送 wasm：wasm 按负载类型转给 AMR/PCMU/PCMA 解码器，不参与视频组帧
function pushAudioRtpToWasm(output) {
    if (null == wasmInstance) return;
    const lastDataLen = output.byteLength;
    if (lastDataLen > 1500) {
        console.warn('[' + getCurrentDate() + '][W.Decoder] audio rtp packet too large(' + lastDataLen + 'B > 1500B), drop it. cid:', g_cid);
        return;
    }
    if (bDebugFlag) {
        console.log('[' + getCurrentDate() + '][W.Decoder] recv audio rtp, time:\t', Date.now(), '\t, pt:\t', (output[1] & 0x7F), '\t, seq:\t', ((output[2] << 8) + output[3]));
    }
    const bufferPtr = wasmInstance._malloc(lastDataLen);
    try {
        wasmInstance.HEAP8.set(output, bufferPtr);
        wasmInstance._PushVideoRTPPacket(g_cid, bufferPtr, lastDataLen);
    } catch (e) {
        console.warn('[' + getCurrentDate() + '][W.Decoder] push audio rtp error:', e, 'cid:', g_cid);
    } finally {
        // 无论解码是否异常都释放，否则每秒 50 个音频包会持续泄漏 wasm 堆内存
        try {
            wasmInstance._free(bufferPtr);
        } catch (freeErr) {
            console.warn('[' + getCurrentDate() + '][W.Decoder] free audio rtp buffer error:', freeErr, 'cid:', g_cid);
        }
    }
}

const handleAudioData = (start, size, pts) => {
    // console.log('[' + getCurrentDate() + '][W.Decoder] worker handleAudioData: ', Date.now());
    const u8s = wasmInstance.HEAP8.subarray(start, start + size);
    const rawBuffer = new Uint8Array(u8s);
    if (g_getMediaDataJson && ("0" == g_getMediaDataJson.dataType || "2" == g_getMediaDataJson.dataType)) {
        self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.AUDIO_DATA, start: rawBuffer, size: size, pts: pts, cid: g_getMediaDataJson.cid, format: 'PCM'});
    } else {
        self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.AUDIO_DATA, start: rawBuffer, size: size, pts: pts });
    }
};

//*** webcodecs硬解码结束，解码后数据处理的回调函数 ****
let g_yuvExpLogged = false; let g_yuvExpErrLogged = false; let g_yuvExpFmtLogged = false; // [内存实验，临时，测完还原]
const handleFrame = (videoFrame) => {
    try {
        // 解码健康统计：出帧即视为当前档位正常，重置错误计数
        g_lastOutputMs = performance.now();
        g_firstFrameOut = true;
        g_webcodecsErrorCount = 0;
        g_afterDecodeTimestamp = videoFrame.timestamp;
        const now = g_lastOutputMs;
        if (g_demuxStatTime <= 0) {
            g_demuxStatTime = now;
        }
        // [内存实验，临时，测完还原] 软解帧不直接把 VideoFrame 送出 worker，而是复制成紧凑 I420 数据后按 YUV_DATA 送页面
        // （与 wasm 软解相同的传递方式）。复制是异步的，用 clone 保证原帧关闭后复制仍可完成；复制完成后关闭 clone。
        if (null != webVideoCodecsDecoder && 'prefer-software' === webVideoCodecsDecoder.getDecodeType()) {
            const w = videoFrame.displayWidth, h = videoFrame.displayHeight;
            if (!g_yuvExpFmtLogged) { g_yuvExpFmtLogged = true; degradeLog('[EXP] first software frame: format=' + videoFrame.format + ', ' + w + 'x' + h + ', coded=' + videoFrame.codedWidth + 'x' + videoFrame.codedHeight + ', cid:', g_cid); }
            if (videoFrame.format !== 'I420' || (w & 1) || (h & 1)) { return; }
            if (g_yuvThrottleEnabled && g_yuvInFlight && (now - g_yuvInFlightSince) < YUV_INFLIGHT_TIMEOUT_MS) {
                g_yuvDropCount++;
                return;
            }
            const ySize = w * h;
            const clone = videoFrame.clone();
            const allocSize = clone.allocationSize({ format: 'I420' });
            const data = new Uint8Array(ySize + (ySize >> 1));
            if (!g_yuvExpLogged) { g_yuvExpLogged = true; degradeLog('[EXP] allocSize(I420)=' + allocSize + ', compactSize=' + data.byteLength + ', cid:', g_cid); }
            const pts = videoFrame.timestamp;
            clone.copyTo(data, { format: 'I420' }).then(() => {
                g_yuvInFlight = true;
                g_yuvInFlightSince = performance.now();
                g_yuvSentCount++;
                g_yuvInFlightSeq = ++g_yuvSeq;
                try {
                    self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA, seq: g_yuvInFlightSeq, data: data, size: data.byteLength, pts: pts, width: w, height: h });
                } catch (e) {
                    g_yuvInFlight = false;
                }
            }).catch(e => {
                g_yuvDropCount++;
                if (!g_yuvExpErrLogged) { g_yuvExpErrLogged = true; degradeLog('[EXP] copyTo failed: ' + (e && e.message) + ', cid:', g_cid); }
            }).finally(() => {
                try { clone.close(); } catch (e) { }
            });
            return;
        }
        // 在途背压：上一帧未被主线程确认渲染完前丢弃新帧（VideoFrame 由 webcodecs 输出回调的 finally 统一 close）
        if (g_demuxThrottleEnabled && g_demuxInFlight && (now - g_demuxInFlightSince) < DEMUX_INFLIGHT_TIMEOUT_MS) {
            g_demuxDropCount++;
        } else {
            g_demuxInFlight = true;
            g_demuxInFlightSince = now;
            g_demuxSentCount++;
            g_demuxInFlightSeq = ++g_demuxSeq;
            try {
                self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA, seq: g_demuxInFlightSeq, frameDecData: videoFrame, size: 0, cid: g_cid}, [videoFrame]);
            } catch (e) {
                g_demuxInFlight = false;
                throw e;
            }
        }
        // 每 10 秒汇总一次背压丢帧情况，只在有丢帧时经 degradeLog 投递主线程，避免逐帧打印
        if (now - g_demuxStatTime >= 10000) {
            if (g_demuxDropCount > 0) {
                degradeLog('[' + getCurrentDate() + '][W.Decoder][DEMUX_FLOW] cid:', g_cid, ' , sent:', g_demuxSentCount, ' , dropped(in-flight):', g_demuxDropCount);
            }
            g_demuxSentCount = 0;
            g_demuxDropCount = 0;
            g_demuxStatTime = now;
        }
    } catch  (error) {
        console.error('[' + getCurrentDate() + '][W.Decoder][handleFrame] get error.');
    }
};

// 提取 sps/pps 的辅助函数
function extractSPSPPS(naluData) {
    let sps = null, pps = null;
    let i = 0;
    
    while (i < naluData.length - 4) {
        // 查找 NAL 单元起始码 (0x00 0x00 0x00 0x01)
        if (naluData[i] == 0x00 && naluData[i+1] == 0x00 && 
            naluData[i+2] == 0x00 && naluData[i+3] == 0x01) {
            const nalType = naluData[i+4] & 0x1F;
            const start = i + 4;
            let end = i + 4;
            
            // 查找下一个起始码
            for (let j = i + 4; j < naluData.length - 4; j++) {
                if (naluData[j] == 0x00 && naluData[j+1] == 0x00 && 
                    naluData[j+2] == 0x00 && naluData[j+3] == 0x01) {
                    end = j;
                    break;
                }
            }
            if (end == start) end = naluData.length;
            
            const data = naluData.slice(start, end);
            
            if (nalType == 7) { // SPS
                sps = data;
                console.log('[' + getCurrentDate() + '][W.Decoder][extractSPSPPS] SPS.len=' , (end - start));
            } else if (nalType == 8) { // PPS
                pps = data;
                console.log('[' + getCurrentDate() + '][W.Decoder][extractSPSPPS] PPS.len=' , (end - start));
            }
        }
        i++;
    }
    
    return { sps, pps };
}

// 构建 AVCDecoderConfigurationRecord
function buildDescription(sps, pps) {
    console.log('[' + getCurrentDate() + '][W.Decoder][buildDescription] sps.len=' , sps.length, ', sps=', Array.from(sps).map(b => b.toString(16).padStart(2, '0')).join(' ')
    , ', pps.len=' , pps.length, ', pps=' , Array.from(pps).map(b => b.toString(16).padStart(2, '0')).join(' '));
    // 简化版构建，实际需要完整实现
    const avcC = new Uint8Array([
        0x01, // configurationVersion
        0x64, // AVCProfileIndication
        0x00, // profile_compatibility
        0x28, // AVCLevelIndication
        0xFF, // reserved + lengthSizeMinusOne (3)
        0xE1, // reserved + numOfSequenceParameterSets (1)
        (sps.length >> 8) & 0xFF, // SPS length high
        sps.length & 0xFF, // SPS length low
        ...sps,
        0x01, // numOfPictureParameterSets (1)
        (pps.length >> 8) & 0xFF, // PPS length high
        pps.length & 0xFF, // PPS length low
        ...pps
    ]);
    console.log('[' + getCurrentDate() + '][W.Decoder][buildDescription] avcC.len=' , avcC.length, ', avcC=' , Array.from(avcC).map(b => b.toString(16).padStart(2, '0')).join(' '));
    
    return avcC;
}
const handleDemuxData = (start, size, frametype, timestamp) => {
    const isKeyFrame = frametype == PROMISE_KEY_FRAME_TYPE_H264 || PROMISE_KEY_FRAME_TYPE_H265 == frametype;
    try {
        // 解码健康统计：记录 demux 输入时刻，用于判断输入是否持续（区分"无输入"与"解码停滞"）
        if (0 == g_firstDemuxMs) g_firstDemuxMs = performance.now();
        const demuxNowMs = performance.now();
        // 输入中断后恢复：以当前时刻重锚出帧基准，避免断流前的旧出帧时刻导致恢复瞬间被误判为解码停滞
        if (g_lastDemuxMs > 0 && (demuxNowMs - g_lastDemuxMs) > DEGRADE_STALL_TIMEOUT_MS) {
            g_lastOutputMs = demuxNowMs;
        }
        g_lastDemuxMs = demuxNowMs;
        g_beforeDecodeTimestamp = timestamp;
        // 实时性保护（webcodecs 路径）：按解码队列深度抽帧，防止内部队列积压导致延迟无限增长
        try {
            if (null != webVideoCodecsDecoder && webVideoCodecsDecoder.readyFlag) {
                const queueSize = webVideoCodecsDecoder.getDecodeQueueSize();
                if (!g_realtimeDropping && queueSize > REALTIME_DROP_QUEUE_FRAMES) {
                    g_realtimeDropping = true;
                    console.warn('[' + getCurrentDate() + '][W.Decoder][RealtimeGuard] 待解码队列 ' + queueSize
                        + ' 帧 > ' + REALTIME_DROP_QUEUE_FRAMES + ', 开始丢P帧跳到实时点, cid:' + g_cid);
                }
                if (g_realtimeDropping) {
                    if (!isKeyFrame) {
                        g_realtimeDropCount++;
                        if (0 == g_realtimeDropCount % 50) { // 每50帧告警一次，避免日志刷屏
                            console.warn('[' + getCurrentDate() + '][W.Decoder][RealtimeGuard] 丢帧中, 队列 '
                                + queueSize + ' 帧, 累计丢弃 ' + g_realtimeDropCount + ' 帧, cid:' + g_cid);
                        }
                        return; // 丢P帧，等关键帧恢复（避免参考缺失花屏）
                    }
                    // 关键帧永远放行；队列排空后恢复正常解码
                    if (queueSize <= REALTIME_RESUME_QUEUE_FRAMES) {
                        g_realtimeDropping = false;
                        console.info('[' + getCurrentDate() + '][W.Decoder][RealtimeGuard] 队列已排空(' + queueSize
                            + ' 帧), 恢复正常解码, 累计丢弃 ' + g_realtimeDropCount + ' 帧, cid:' + g_cid);
                    }
                }
            }
        } catch (guardErr) { /* 保护逻辑异常不影响主流程 */ }
        // 上游丢帧后等关键帧：丢弃参考不完整的P帧，避免花屏
        if (g_waitKeyFrame) {
            if (isKeyFrame) {
                g_waitKeyFrame = false;
                console.info('[' + getCurrentDate() + '][W.Decoder][WaitKeyFrame] 关键帧到达，恢复解码, 丢弃 '
                    + g_waitKeyDropCount + ' 帧, cid:' + g_cid);
            } else if (performance.now() - g_waitKeyStartMs > WAIT_KEY_FRAME_TIMEOUT_MS) {
                g_waitKeyFrame = false;
                console.warn('[' + getCurrentDate() + '][W.Decoder][WaitKeyFrame] 等待关键帧超时，强制恢复解码, 丢弃 '
                    + g_waitKeyDropCount + ' 帧, cid:' + g_cid);
            } else {
                g_waitKeyDropCount++;
                return;
            }
        }
        // 获取到rtp包解析出H264/H265的编码数据    
        const u8s = wasmInstance.HEAP8.subarray(start, start + size);
        const output = new Uint8Array(u8s);
        let dataType = 0;
        if (output[0] == 0x00 && output[1] == 0x00 && 
            output[2] == 0x00 && output[3] == 0x01) {
                if (102 == g_videoPtType) {
                    dataType = output[4] & 0x1F;
                } else {
                    dataType = output[4] & 0x7E;
                }
        } else if (output[0] == 0x00 && output[1] == 0x00 &&
            output[2] == 0x01) {
                if (102 == g_videoPtType) {
                    dataType = output[3] & 0x1F;
                } else {
                    dataType = output[3] & 0x7E;
                }
        }
        
        // if (102 == g_videoPtType && dataType == 7) {
        //     console.log('[' + getCurrentDate() + '][W.Decoder][H264][BeforeDecode][', g_cid, '][', timestamp, '] frameType:', frametype
        //     , ', H264.nal_unit_hdr.Type:', dataType);
        // } else if (104 == g_videoPtType && dataType == 64)  {
        //     console.log('[' + getCurrentDate() + '][W.Decoder][H265][BeforeDecode][', g_cid, '][', timestamp, '] frameType:', frametype
        //     , ', H265.nal_unit_hdr.Type:', dataType);
        // }
        if (bDebugFlag) {
            self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.H264_H265_DATA, videodata: u8s, frametype: frametype});
        }
        if (g_getMediaDataJson && ("1" == g_getMediaDataJson.dataType || "2" == g_getMediaDataJson.dataType)) {
            self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.CALLBACK_VIDEO_STREAM_DATA, data: u8s, 
                cid: g_getMediaDataJson.cid, format: mspPlayConfig.videoFormat == 102 ? 'H264' : 'H265'});
        }
        
        if (null != webVideoCodecsDecoder && !webVideoCodecsDecoder.readyFlag) {
            console.warn('[' + getCurrentDate() + '][W.Decoder][handleDemuxData][', g_cid, '][', timestamp, '] frameType:', frametype
            , ', nal_unit_hdr.Type:', dataType, ', webVideoCodecsDecoder is not ready, throw frame data.');
            return;
        }
        if (!g_isKeyFrameExtracted && ((102 == g_videoPtType && dataType == 7) || (104 == g_videoPtType && dataType == 64))) {
            g_isKeyFrameExtracted = true;
        }
        // // 如果是 H.264 关键帧且还未提取 sps/pps
        // if (!g_isKeyFrameExtracted && isKeyFrame && g_videoPtType == 102) {
        //     // 从 H.264 数据中提取 sps/pps
        //     const { sps, pps } = extractSPSPPS(output);
        //     if (sps && pps) {
        //         console.info('[' + getCurrentDate() + '][W.Decoder] before buildDescription.');
        //         var decoderConfig = {
        //             codec: 'avc1.640028', // 根据实际 profile 调整  avc1.640028  avc1.42E01E
        //             description: buildDescription(sps, pps)
        //         };
        //         // 重新配置解码器
        //         if (null != webVideoCodecsDecoder) {
        //             console.info('[' + getCurrentDate() + '][W.Decoder] before reconfigure.');
        //             webVideoCodecsDecoder.reconfigure(decoderConfig);
        //             console.info('[' + getCurrentDate() + '][W.Decoder] after reconfigure.');
        //             g_isKeyFrameExtracted = true;
        //         }
        //     }
        // }
        
        // 如果已提取配置或已是关键帧，则进行解码
        if (g_isKeyFrameExtracted && null != webVideoCodecsDecoder) {
            if (isKeyFrame && 0 == g_firstKeyFrameFedMs) g_firstKeyFrameFedMs = performance.now();
            webVideoCodecsDecoder.decode(output, timestamp, isKeyFrame, frametype);
        }
    } catch  (error) {
        console.error('[' + getCurrentDate() + '][W.Decoder][handleDemuxData] get error.', error);
    }
};

//*** 获取视频统计信息 ****
const GetVideoInfo = (cid) => {
    if (!wasmInstance) {
        console.error('[' + getCurrentDate() + '][W.Decoder] wasmInstance not initialized');
        return null;
    }

    try {
        //数据返回格式 方便上层解析 CID|码率(单位kbps)|帧率|丢包率
        const cidInt = parseInt(cid, 10);
        // _GetVideoStatistics 返回的是指向字符串的指针(内存地址)
        // 需要使用 UTF8ToString 将其转换为 JavaScript 字符串
        let infoStrPtr = wasmInstance._GetVideoStatistics(cidInt);
        let infoStr = wasmInstance.UTF8ToString(infoStrPtr);

        // 按竖线分割字符串: CID|码率(单位kbps)|帧率|丢包率
        const parts = infoStr.split('|');
        
        // 如果分割失败或格式不正确，返回原始字符串
        if (parts.length !== 4) {
            console.warn('[' + getCurrentDate() + '][W.Decoder] 视频信息格式异常:', infoStr);
            return infoStr;
        }
        
        // 解析并返回结构化数据
        const structuredInfo = {
            cid: parseInt(parts[0], 10),
            bitrate: parseInt(parts[1], 10), // 单位: kbps
            framerate: parseInt(parts[2], 10),
            packetLossRate: parts[3] // 保留百分号字符串，如 "0.50%"
        };
        
        let videoInfo = structuredInfo;
        console.log('[' + getCurrentDate() + '][W.Decoder] 获取视频信息:', videoInfo);
        return videoInfo;
    } catch (error) { 
        console.error('[' + getCurrentDate() + '][W.Decoder] 获取视频信息错误:', error);
        return null;
    }
};


function sendDataToRtpWorker(data) {
    try {
        if (!workerPort) return;
        
        // 使用Transferable传输
        workerPort.postMessage(data);
    } catch  (error) {
        console.error('[' + getCurrentDate() + '][W.Decoder][sendDataToRtpWorker] get error.');
    }
}

// 解码积压计算（含 RTP 32 位时间戳回绕）：cutdown 与积压丢帧判据共用同一套口径
const calcDecodeBacklogTs = () => (g_beforeDecodeTimestamp >= g_afterDecodeTimestamp)
    ? (g_beforeDecodeTimestamp - g_afterDecodeTimestamp)
    : (g_rtpMaxTimestamp - g_afterDecodeTimestamp + g_beforeDecodeTimestamp);

const adaptiveFrameSampleCalculate = (curRtpTimestamp) => { // 自适应抽帧计算，如果解码性能够不上，需要抽帧防止浏览器内存持续堆积，导致浏览器崩溃
    if (1 == g_iDecodeType) { // 如果是wasm模式，解码前的时间戳赋值，就在现在
        g_beforeDecodeTimestamp = g_rtpNewFrameTimestamp;
    }
    if (g_beforeDecodeTimestamp >= g_afterDecodeTimestamp) {
        g_rtpMaxTimestamp = g_beforeDecodeTimestamp;
    }
    if (g_beforeDecodeTimestamp >= g_afterDecodeTimestamp) {
        let diffTimestamp = calcDecodeBacklogTs();
        if (diffTimestamp > G_DECODE_BACKLOG_TS) { // 画面延迟大于75帧(3s)时，调整解码的数据，每50帧只解码前26帧（默认关键帧间隔50帧/2s）
            console.log('[' + getCurrentDate() + '][W.Decoder][H265][cutdown][RTP][', g_RtpGetOneFrameStaticCount, '][', 
            g_cid, '] get rtpTimestamp(', curRtpTimestamp, '), beforeDecode(', g_beforeDecodeTimestamp, '), afterDecode(', g_afterDecodeTimestamp, '), ', diffTimestamp);
            g_PFrameMaxShowCount = 26;
        } else if (diffTimestamp < G_DECODE_BACKLOG_RESUME_TS) { // 画面延迟小于20帧时，恢复所有帧都解码
            g_PFrameMaxShowCount = 500;
        }
    } else {
        let diffTimestamp = calcDecodeBacklogTs();
        if (diffTimestamp > G_DECODE_BACKLOG_TS) { // 画面延迟大于75帧(3s)时，调整解码的数据，每50帧只解码前26帧（默认关键帧间隔50帧/2s）
            console.log('[' + getCurrentDate() + '][W.Decoder][1][H265][cutdown][RTP][', g_RtpGetOneFrameStaticCount, '][', 
            g_cid, '] get rtpTimestamp(', curRtpTimestamp, '), beforeDecode(', g_beforeDecodeTimestamp, '), afterDecode(', g_afterDecodeTimestamp, '), ', diffTimestamp);
            g_PFrameMaxShowCount = 26;
        } else if (diffTimestamp < G_DECODE_BACKLOG_RESUME_TS) { // 画面延迟小于20帧时，恢复所有帧都解码
            g_PFrameMaxShowCount = 500;
        }
    }
}

// Worker 线程代码
self.onmessage = async function MessageHander(event) {
    try {
        switch (event.data.type) {
            case ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL: {
                workerPort = event.data.port;
                workerPort.start();
                workerPort.onmessage = async function(channeEvent) {
                    switch (channeEvent.data.type) {
                        case ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA:
                        {
                            // 当前这次初始化创建的线程池 worker 还有没 loaded 的：先暂存，不送解码
                            // （此时送帧会让 wasm 主线程等一个没启动的解码线程而卡死，见文件末尾 C）
                            if (pthreadPendingCount() > 0) {
                                pthreadReholdPacket(channeEvent.data.data);
                                break;
                            }
                            // console.log('[' + getCurrentDate() + '][W.Decoder] recv rtp packet, time:\t', Date.now());
                            g_count++;
                            const output = new Uint8Array(channeEvent.data.data);
                            // 音频包不进入视频分支的缓存、抽帧和积压保护，直接解码
                            // RTP 固定头 12 字节，过短的包 output[1] 为 undefined，会被误判成 PCMU
                            if (output.byteLength < 12) {
                                break;
                            }
                            const rtpPt = output[1] & 0x7F;
                            if (0 == rtpPt || 8 == rtpPt || 114 == rtpPt) {
                                pushAudioRtpToWasm(output);
                                break;
                            }
                            if (102 == g_videoPtType) { // H264 编码的视频流 RTP数据包
                                // 实时性保护（RTP入口）：墙钟延迟超阈值丢整帧跳关键帧
                                if (realtimeRtpInputGuard(output)) return;
                                if (102 == (output[1] & 0x7F) && output.length >= 8) { // 只针对视频数据
                                    const tmpTimestamp = rtpTimestamp(output);
                                    const nalType = (0x1F & output[12]);
                                    if (0x07 == nalType) { // SPS：新帧边界，做抽帧决策并等待关键帧（对齐H265 VPS分支）
                                        g_rtpNewFrameTimestamp = tmpTimestamp;
                                        adaptiveFrameSampleCalculate(tmpTimestamp);
                                        g_keyFrameRtpFlag = true;
                                        g_keyFrameFllowCount = 0;
                                        console.log('[' + getCurrentDate() + '][W.Decoder][H264][GetKeyFrame][RTP][', g_RtpGetOneFrameStaticCount, '][', g_cid, '] get timestamp(', 
                                        tmpTimestamp, ') rtp data.len=', output.byteLength, 'output[12]=', output[12].toString(16), g_PFrameMaxShowCount, g_keyFrameFllowCount, 
                                        g_beforeDecodeTimestamp, g_afterDecodeTimestamp);
                                    } else if (g_rtpNewFrameTimestamp != tmpTimestamp) {
                                        g_rtpNewFrameTimestamp = tmpTimestamp;
                                        adaptiveFrameSampleCalculate(tmpTimestamp);
                                        g_RtpGetOneFrameStaticCount++;
                                        if (0x07 == nalType || 0x08 == nalType || 0x05 == nalType) { // SPS/PPS/IDR 关键帧
                                            console.log('[' + getCurrentDate() + '][W.Decoder][H264]_[GetKeyFrame][RTP][', g_RtpGetOneFrameStaticCount, '][', g_cid, '] get timestamp(', 
                                            tmpTimestamp, ') rtp data.len=', output.byteLength, 'output[12]=', output[12].toString(16), g_PFrameMaxShowCount, g_keyFrameFllowCount, 
                                            g_beforeDecodeTimestamp, g_afterDecodeTimestamp);
                                            g_keyFrameRtpFlag = true;
                                            g_keyFrameFllowCount = 0;
                                        } else {
                                            adaptiveFrameSampleCalculate(tmpTimestamp);
                                            g_keyFrameRtpFlag = false;
                                            g_keyFrameFllowCount++;
                                        }
                                    }
                                    // 积压丢帧滞回（cutdown执行器）：真正积压(>3s)或水位进入；回落到恢复阈值(<0.8s，与cutdown一致)才退出，
                                    // 防止在进入阈值附近锯齿振荡致延迟长期卡3s。滞回态随关键帧不复位，否则滞回带内每GOP重判会复现锯齿
                                    const tsBacklog = calcDecodeBacklogTs();
                                    if (!g_backlogDropping
                                        && (tsBacklog > G_DECODE_BACKLOG_TS || g_rtpCacheBuffer.length >= G_RTP_BACKLOG_DROP_WATERMARK)) {
                                        g_backlogDropping = true;
                                    } else if (g_backlogDropping && tsBacklog < G_DECODE_BACKLOG_RESUME_TS
                                        && g_rtpCacheBuffer.length < G_RTP_BACKLOG_DROP_WATERMARK) {
                                        g_backlogDropping = false;
                                    }
                                    if (!g_keyFrameRtpFlag && g_PFrameMaxShowCount <= g_keyFrameFllowCount && g_backlogDropping) { // 解码积压(时间戳)或缓存真实积压
                                        return;
                                    }
                                }
                                g_rtpCacheBuffer.push(output);
                                drainRtpCacheBuffer();
                            } else if (104 == g_videoPtType) { // H265 编码的视频流 RTP数据包
                                // 实时性保护（RTP入口）：墙钟延迟超阈值丢整帧跳关键帧
                                if (realtimeRtpInputGuard(output)) return;
                                if (104 == (output[1] & 0x7F)) { // 只针对视频数据
                                    const tmpTimestamp = ((0x000000FF & output[4]) << 24) + ((0x000000FF & output[5]) << 16) 
                                    + ((0x000000FF & output[6]) << 8) + (0x000000FF & output[7]);
                                    const nalType = (0x7E & output[12]) >> 1;
                                    if (32 == nalType) { // 如果在缓存溢出的情况下，收到了关键帧，也需要存入缓存中
                                        g_rtpNewFrameTimestamp = tmpTimestamp;
                                        adaptiveFrameSampleCalculate(tmpTimestamp);
                                        g_keyFrameRtpFlag = true;
                                        g_keyFrameFllowCount = 0;
                                        console.log('[' + getCurrentDate() + '][W.Decoder][H265][GetKeyFrame][RTP][', g_RtpGetOneFrameStaticCount, '][', g_cid, '] get timestamp(', 
                                        tmpTimestamp, ') rtp data.len=', output.byteLength, 'output[12]=', output[12].toString(16), g_PFrameMaxShowCount, g_keyFrameFllowCount, 
                                        g_beforeDecodeTimestamp, g_afterDecodeTimestamp);
                                    } else if (g_rtpNewFrameTimestamp != tmpTimestamp) {
                                        // const seqNum = ((0x00FF & output[2]) << 8) + (0x00FF & output[3]);
                                        g_rtpNewFrameTimestamp = tmpTimestamp;
                                        adaptiveFrameSampleCalculate(tmpTimestamp);
                                        g_RtpGetOneFrameStaticCount++;
                                        if (32 == nalType || 33 == nalType || 34 == nalType || 19 == nalType) { // 如果在缓存溢出的情况下，收到了关键帧，也需要存入缓存中
                                            console.log('[' + getCurrentDate() + '][W.Decoder][H265]_[GetKeyFrame][RTP][', g_RtpGetOneFrameStaticCount, '][', g_cid, '] get timestamp(', 
                                            tmpTimestamp, ') rtp data.len=', output.byteLength, 'output[12]=', output[12].toString(16), g_PFrameMaxShowCount, g_keyFrameFllowCount, 
                                            g_beforeDecodeTimestamp, g_afterDecodeTimestamp);
                                            g_keyFrameRtpFlag = true;
                                            g_keyFrameFllowCount = 0;
                                        } else {
                                            adaptiveFrameSampleCalculate(tmpTimestamp);
                                            g_keyFrameRtpFlag = false;
                                            g_keyFrameFllowCount++;
                                        }
                                    }
                                    if (!g_keyFrameRtpFlag && g_PFrameMaxShowCount <= g_keyFrameFllowCount) { // 缓存溢出的情况下
                                        // console.log('[' + getCurrentDate() + '][Discard][RTP][', g_RtpGetOneFrameStaticCount, '][', g_cid, '] get timestamp(', tmpTimestamp, ') rtp data.len=', output.byteLength);
                                        return;
                                    }
                                }
                                g_rtpCacheBuffer.push(output);
                                drainRtpCacheBuffer();
                            } else {//音频数据 RTP数据包                
                                if (null != wasmInstance) {
                                    const lastDataLen = output.byteLength;
                                    if (lastDataLen > 1500) {
                                        console.warn('[' + getCurrentDate() + '][W.Decoder] audio rtp packet too large(' + lastDataLen + 'B > 1500B), drop it. cid:', g_cid);
                                        break;
                                    }
                                    const bufferPtr = wasmInstance._malloc(lastDataLen);
                                    wasmInstance.HEAP8.set(
                                        output,
                                        bufferPtr);
                                    console.log('[' + getCurrentDate() + '][W.Decoder] recv audio rtp, time:\t', Date.now(), '\t, pt:\t', (output[1] & 0x7F), '\t, seq:\t', ((output[2] << 8) + output[3]));
                                    wasmInstance._PushVideoRTPPacket(g_cid, bufferPtr, lastDataLen);
                                    wasmInstance._free(bufferPtr);
                                }    
                            }
                            break;
                        }
                        case ACTION_MSG_TYPE.DATA_TYPE.DECODE_WAIT_KEY_FRAME: {
                            // 仅 webcodecs 需要等关键帧（wasm 软解自行处理参考缺失）
                            if (null != webVideoCodecsDecoder && webVideoCodecsDecoder.readyFlag && !g_waitKeyFrame) {
                                g_waitKeyFrame = true;
                                g_waitKeyStartMs = performance.now();
                                g_waitKeyDropCount = 0;
                            }
                            break;
                        }
                    } 
                };
                break;
            }
            case ACTION_MSG_TYPE.DATA_TYPE.INIT_WORKER_VIDEO_DECODER: {
                if(g_rtpDecoderIsInit){
                    break;
                }
                if (event.data.mspPlayConfig && null == mspPlayConfig) {                
                    mspPlayConfig = event.data.mspPlayConfig;                
                    g_iDecodeType = mspPlayConfig.decodeMode == 0 ? 1 : 0; // 解码模式：0--webcodecs解码  1--wasm解码
                    g_videoPtType = mspPlayConfig.videoPtType;
                    g_systemType = mspPlayConfig.systemType;
                    g_cid = event.data.cid;
                    // 限流统计起点从流初始化时开始计时，保证起播后第一个 10 秒窗口也被统计
                    g_yuvStatTime = performance.now();
                    bDebugFlag = event.data.debug;
                    g_workerVerboseLog = (true == event.data.debug);
                    console.log('[' + getCurrentDate() + '][W.Decoder][_1] init_video_decoder start, decodeType:', g_iDecodeType, ', videoPayload:', 
                    g_videoPtType, ', width:', mspPlayConfig.canvasWidth, ', height:', mspPlayConfig.canvasHeight,', videoformat=',
                    g_videoPtType == 102 ? 'H264' : (g_videoPtType == 104 ? 'H265' : 'invalid'), ", bDebugFlag:", bDebugFlag);
                    if (mspPlayConfig.useWebcodecs) {
                        try {
                            await initWebCodecsDecoder();
                        } catch (error) {
                            // webcodecs 初始化失败(如浏览器不支持该编码)时记录日志，不中断初始化流程，保证 wasm 解复用/音频链路可用
                            console.error('[' + getCurrentDate() + '][W.Decoder] init webcodecs decoder failed, keep wasm demux only:', error.message);
                        }
                    }
                    // 调用wasm对象，并使用其暴露的方法
                    if (null == wasmInstance) {
                        // 调用wasm对象，并使用其暴露的方法
                        // 加载加超时看门狗：线程池 worker 脚本加载失败时胶水层的 Promise.all 永远不返回，
                        // 不加超时会无限挂住且没有任何报错（正常加载约 1 秒）
                        const __gen = ++g_initGeneration;
                        const __loaded = await Promise.race([
                            loadWasm(),
                            new Promise((resolve) => setTimeout(() => resolve('WASM_LOAD_TIMEOUT'), WORKER_INIT_WASM_TIMEOUT_MS))
                        ]);
                        if (__gen !== g_initGeneration) {
                            // 期间已开始新一轮初始化（线程池 worker 加载失败被提前检测到并触发了恢复），本次加载已被取代
                            console.warn('[' + getCurrentDate() + '][W.Decoder] stale wasm load dropped, cid:', g_cid);
                            return;
                        }
                        // 上一次恢复的初始化已确定失败：挂住时不会有 error 事件来复位，不先复位会被当成"恢复中"忽略
                        g_workerErrorRecoverPending = false;
                        if (__loaded === 'WASM_LOAD_TIMEOUT') {
                            console.error('[' + getCurrentDate() + '][W.Decoder] load wasm timeout after', WORKER_INIT_WASM_TIMEOUT_MS, 'ms, cid:', g_cid);
                            startWorkerRecovery('wasm load timeout');
                            return;
                        }
                        if (!__loaded) {
                            // loadWasm 捕获异常后返回 undefined（sdk.wasm 下载/实例化失败）。
                            // 不判断的话下面取 addFunction 会抛 TypeError，被外层 try/catch 吞掉，既不报错也不恢复
                            console.error('[' + getCurrentDate() + '][W.Decoder] load wasm failed, cid:', g_cid);
                            startWorkerRecovery('wasm load failed');
                            return;
                        }
                        wasmInstance = __loaded;
                    }
                    // // 1、调用InitDecoder函数，初始化视频流解码后处理的回调函数、音频流解码后处理的回调函数、视频流解析获得H264/H265数据处理的回调函数        
                    const callbackPtrVideo = wasmInstance.addFunction(
                        handleYUVData,
                        'viiiiii'
                    );
                    const callbackPtrAudio = wasmInstance.addFunction(
                        handleAudioData,
                        'viii'
                    );
                    const callbackPtrDemux = wasmInstance.addFunction(
                        handleDemuxData,
                        'viiii'
                    );
                    wasmInstance._InitDecoder(
                        g_iDecodeType == 0 ? 1 : 0,
                        callbackPtrVideo,
                        callbackPtrAudio,
                        callbackPtrDemux
                    );
                    g_rtpDecoderIsInit = true;
                    // 解码降级：按解码模式设定初始档位并启动健康看门狗（wasm 解码档不降级）
                    g_decodeTier = (0 == g_iDecodeType) ? 0 : 2;
                    g_wasmFallbackRequested = false;
                    g_degradeTriggered = false;
                    resetDecodeHealthStats();
                    startDegradeWatchdog();
                    sendDataToRtpWorker({type: ACTION_MSG_TYPE.DATA_TYPE.DECODE_WORKER_INIT_WASM_OVER, data: {}});
                    console.log('[' + getCurrentDate() + '][W.Decoder][_1] init_video_decoder end.');
                    // 默认wasm日志关闭：wasm 内部 av_log(ffmpeg/x264) 错误输出会伴随巨量 base64 堆栈 dump，
                    // DevTools 打开时驻留内存导致渲染进程 OOM，故默认关闭（需要时可 _SetWasmLogFlag(x, 1) 打开）
                    if (wasmInstance && wasmInstance._SetWasmLogFlag) {
                        wasmInstance._SetWasmLogFlag(101, 0);
                        wasmInstance._SetWasmLogFlag(102, 0);
                        wasmInstance._SetWasmLogFlag(103, 0);
                    }
                }
                break;
            }
            case ACTION_MSG_TYPE.DATA_TYPE.INIT_CAMERA_VIDEO_ENCODER:
            {
                console.log('[' + getCurrentDate() + '][W.Decoder][_2] init_video_encoder start.');
                if(g_cameraEncoderIsInit){
                    console.log('[' + getCurrentDate() + '][W.Decoder][_2] encoder is inited.');
                    console.log('[' + getCurrentDate() + '][W.Decoder][_2] init_video_encoder end.');
                    break;
                }
                // 竞态防御：媒体ws建立瞬间 setVideoWorker 提前触发本消息时，摄像头 init() 尚未完成，
                // frameWidth/frameHeight 为 undefined，传入 wasm 会被置 0，触发 x264 "dimensions not set"
                // 报错并伴随巨量堆栈 dump（DevTools 打开时驻留内存）。跳过本次废调用，
                // 等 init() 完成后的正式 INIT_CAMERA_VIDEO_ENCODER（携带真实分辨率）再初始化。
                if (!event.data.frameWidth || !event.data.frameHeight) {
                    console.warn('[' + getCurrentDate() + '][W.Decoder][_2] encoder init skipped: frameWidth/frameHeight not ready, retry after camera init.');
                    break;
                }
                if (null == g_encodeWasmInstance) {
                    // 实例复用：解码实例已存在则直接复用（C 侧 ENCODER/DECODER 为相互隔离的全局对象，
                    // rtpmap/rtpStatsMap 仅解码路径使用，共存安全），每路摄像头 wasm 内存需求减半
                    g_encodeWasmInstance = (null != wasmInstance) ? wasmInstance : await loadWasm();
                    console.log('[' + getCurrentDate() + '][W.Decoder][_2] init_camera_video_encoder create g_encodeWasmInstance: ', g_encodeWasmInstance);
                }
                // wasm 内部 av_log 默认关闭（与解码侧一致），避免错误堆栈 dump 驻留 console/DevTools
                if (g_encodeWasmInstance && g_encodeWasmInstance._SetWasmLogFlag) {
                    g_encodeWasmInstance._SetWasmLogFlag(101, 0);
                    g_encodeWasmInstance._SetWasmLogFlag(102, 0);
                    g_encodeWasmInstance._SetWasmLogFlag(103, 0);
                }
                const callbackPtrRtp = g_encodeWasmInstance.addFunction(
                handleSendRtpData,
                "vii"
                );
                console.log('[' + getCurrentDate() + '][W.Decoder][_2] InitEncoder, frameWidth: ', event.data.frameWidth, ', frameHeight:',
                event.data.frameHeight, ', encodeFrameRate:', event.data.encodeFrameRate);
                // 函数声明：_InitEncoder(callbackPtrRtp, width, height, bitrate)
                g_encodeWasmInstance._InitEncoder(
                callbackPtrRtp,
                event.data.frameWidth,
                event.data.frameHeight,
                event.data.encodeFrameRate
                );
                g_cameraEncoderIsInit = true;
                console.log('[' + getCurrentDate() + '][W.Decoder][_2] init_video_encoder end.');
                break;
            }
            case ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA: {
                break;
            }    
            case ACTION_MSG_TYPE.DATA_TYPE.CAMERA_H264_DATA: {    
                console.log('[' + getCurrentDate() + '][W.Decoder] get camera h264 data.');
                if (!g_cameraEncoderIsInit)    {
                    break;
                }    
                if (null != g_encodeWasmInstance) {
                    const h264Data = new Uint8Array(event.data.data);
                    const h264DataPtr = g_encodeWasmInstance._malloc(h264Data.byteLength);        
                    g_encodeWasmInstance.HEAP8.set(h264Data, h264DataPtr);
                    try {
                        g_encodeWasmInstance._PushAvcStream(
                            h264DataPtr,
                            h264Data.byteLength,
                            event.data.ssrcVideo
                        );
                    } finally {
                        g_encodeWasmInstance._free(h264DataPtr);
                    }        
                }
                break;
            }
            case ACTION_MSG_TYPE.DATA_TYPE.CAMERA_YUV_DATA: {
                console.log('[' + getCurrentDate() + '][W.Decoder] get camera yuv data.');
                if (!g_cameraEncoderIsInit)    {
                    break;
                }
                if (null != g_encodeWasmInstance) {
                    const yuvData = new Uint8Array(event.data.data);
                    // console.log("[worker] YUVToRTP data.len=", yuvData.byteLength);
                    const yuvDataPtr = g_encodeWasmInstance._malloc(yuvData.byteLength);
                    g_encodeWasmInstance.HEAP8.set(yuvData, yuvDataPtr);
                    g_encodeWasmInstance._YUVToRTP(
                    yuvDataPtr,
                    yuvData.byteLength,
                    event.data.ssrcVideo
                    );
                    g_encodeWasmInstance._free(yuvDataPtr);
                }
                break;
            }
            case ACTION_MSG_TYPE.DATA_TYPE.QUERY_VIDEO_INFO: {
                console.log('[' + getCurrentDate() + '][W.Decoder] 收到查询视频信息请求, cid:', event.data.cid);
                const videoInfo = GetVideoInfo(event.data.cid);
                // 发送结果回主线程
                self.postMessage({ 
                    type: ACTION_MSG_TYPE.DATA_TYPE.VIDEO_INFO_RESULT, 
                    cid: event.data.cid,
                    videoInfo: videoInfo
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
                }
                break;
            }
            case ACTION_MSG_TYPE.DATA_TYPE.PROVIDE_MEDIA_DATA_REQUEST: {
                console.log('[' + getCurrentDate() + '][W.Decoder] 收到透传媒体流数据请求, cid:', event.data.cid, ', switch:', event.data.switch, ', type:', event.data.type);
                if("1" == event.data.switch) {
                    g_getMediaDataJson = event.data;
                } else {
                    g_getMediaDataJson = null;
                }
                break;
            }
            case ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP: {
                console.log('[' + getCurrentDate() + '][W.Decoder] stop, time:\t', Date.now(), ', cid:', g_cid);
                try {
                    // 停止 wasm RTP 解析，释放 per-cid 缓存（wasm 堆内）
                    if (null != wasmInstance) {
                        try {
                            wasmInstance._StopRTPParse(g_cid);
                        } catch (e) {
                            console.warn('[' + getCurrentDate() + '][W.Decoder] _StopRTPParse error:', e);
                        }
                        wasmInstance = null;
                    }
                    // 关闭编码 wasm 实例（wasm 堆由 GC 回收，置空解除引用）
                    if (null != g_encodeWasmInstance) {
                        g_encodeWasmInstance = null;
                        g_cameraEncoderIsInit = false;
                    }
                    // 关闭 webcodecs 解码器
                    if (null != webVideoCodecsDecoder) {
                        const tmpVideoDecoder = webVideoCodecsDecoder;
                        webVideoCodecsDecoder = null;
                        tmpVideoDecoder.close();
                    }
                    // 清空 RTP 缓存队列
                    if (g_rtpCacheBuffer && g_rtpCacheBuffer.length > 0) {
                        console.log('[' + getCurrentDate() + '][W.Decoder] drop cached rtp packets:', g_rtpCacheBuffer.length);
                        g_rtpCacheBuffer.length = 0;
                    }
                    // 解码器已停止：等待线程 loaded 期间的暂存和未 loaded 的线程记录都不再有意义
                    pthreadResetHold();
                    // 重置实时性保护状态
                    g_realtimeDropping = false;
                    g_realtimeDropCount = 0;
                    g_waitKeyFrame = false;
                    g_waitKeyDropCount = 0;
                    g_realtimeSkipToKey = false;
                    g_realtimeSkipCount = 0;
                    g_rtpPushErrCount = 0;
                    g_realtimePassKeyFrame = false;
                    g_wallAnchorMs = 0;
                    g_wallAnchorRtpTs = 0;
                    mspPlayConfig = null;
                    g_getMediaDataJson = null;
                    g_rtpDecoderIsInit = false;
                    // 停止解码降级看门狗并清理降级状态
                    stopDegradeWatchdog();
                    g_decodeTier = 2;
                    g_wasmFallbackRequested = false;
                    g_degradeTriggered = false;
                    resetDecodeHealthStats();
                    // 复位在途帧限流状态：恢复后首帧不受停止前未确认帧的限制
                    g_yuvInFlight = false;
                    g_yuvInFlightSince = 0;
                    g_yuvSentCount = 0;
                    g_yuvDropCount = 0;
                    g_yuvStatTime = 0;
                } catch (error) {
                    console.error('[' + getCurrentDate() + '][W.Decoder] stop cleanup error:', error);
                }
                break;
            }
            default:
                break;
        }
    } catch  (error) {
        console.error('[' + getCurrentDate() + '][W.Decoder][MessageHander] get error.');
    }
};

// ===== 解码 worker 异常自愈 =====
// 背景：解码 wasm 每路会创建若干线程池 worker(em-pthread) 去加载 worker/wasm/sdk.js。该脚本偶发加载失败
// （实测约 20% 的路会遇到），浏览器只在 Worker 对象上派发一个不带任何信息的 error 事件。失败有两种表现：
//   A) 慢失败(创建后约 1 秒)：此时胶水层(sdk.js)已给线程池 worker 挂上 onerror -> 抛出 -> 进入 self.onerror
//   B) 快失败(创建后几十毫秒)：胶水层还没挂 onerror(要等主 wasm 实例化完成才挂) -> 错误事件丢失 ->
//      胶水层的 Promise.all 永远等不到 loaded -> wasm 加载永久挂住，没有任何报错
// 原行为：A 直接关闭解码 worker（画面永久黑屏），B 永久挂住。
// 现行为：A 走 self.onerror，B 由下面的 Worker 包装直接捕获加载失败事件，二者都复位解码器：
//   保存配置 -> CMD_STOP 清理 -> INIT_WORKER_VIDEO_DECODER 重新初始化；wasm 加载超时(8s)只兜未知的挂住。
// 另有一种 C) 脚本加载卡住（不成功也不报错）：解码线程没启动，wasm 主线程在送第一个完整帧时等它而卡死，
// 之后本 worker 内任何定时器和消息都不再执行，无法自愈。现行为：线程没全部 loaded 之前先暂存 RTP 包不送解码，
// 超过 4s 仍未 loaded 则在主线程还没卡死时走恢复（见下方 pthreadHoldTimeout）。
// 正常播放路径不经过恢复逻辑。每个 worker 生命周期内最多尝试 3 次，仍失败保持旧行为（关闭 worker）；
// 例外是 C 的 4s 超时：次数用尽后继续等线程加载（暂存有上限），不放行也不关闭 worker。
// 解码器稳定运行（距上次恢复超过 60s）后再出故障，重新计数。
const WORKER_ERROR_RECOVER_MAX = 3;
const WORKER_INIT_WASM_TIMEOUT_MS = 8000;
const RECOVER_COUNT_RESET_INTERVAL_MS = 60000;
const PTHREAD_LOAD_WAIT_MS = 4000;      // 线程池 worker 脚本加载等待上限（实测正常 50~150ms 内全部 loaded）
const RTP_PUSH_ERR_MAX = 100;           // 连续 push RTP 失败达到该次数即触发恢复（成功一次清零）
let g_workerErrorRecoverCount = 0;      // 已执行的恢复次数
let g_rtpPushErrCount = 0;              // 连续 push RTP 失败计数（成功一次清零）
let g_workerErrorRecoverPending = false; // 恢复中（新一轮初始化尚未就绪）
let g_initGeneration = 0;               // 初始化代数：每次 wasm 加载 +1，用于识别被取代的加载和上一代 worker 的迟到事件
let g_lastRecoverAtMs = 0;              // 上一次恢复的起始时刻，用于判断之后是否稳定运行
let g_recoverCleanTimer = null;
let g_pthreadLoadErrorTimer = null;
// 本次初始化创建的线程池 worker 记录（{ gen, loaded, worker }），loaded 后仍保留，恢复时统一终止；本路停止时清空
const g_ptWorkers = [];
// 等待线程 loaded 期间暂存的 RTP 包。等待期间码流不会停，超过上限丢最旧的包
const PTHREAD_HOLD_MAX_BYTES = 4 * 1024 * 1024;
let g_ptHoldBuf = [];
let g_ptHoldBytes = 0;
let g_ptHoldTimer = null;
let g_ptHoldStartT = 0;

// 包装 Worker 构造函数：创建行为不变，只多挂 error / message 监听。
//   error：兜住胶水层挂 onerror 之前发生的加载失败（见 B）
//   message：记录线程池 worker 是否 loaded（见 C）
// 解码 worker 内只有 wasm 胶水层会 new Worker。
try {
    const NativeWorker = self.Worker;
    self.Worker = new Proxy(NativeWorker, {
        construct(target, args, newTarget) {
            const w = new target(...args);
            const bornGen = g_initGeneration; // 记录创建时所属的初始化代数
            const ptRec = { gen: bornGen, loaded: false, worker: w };
            g_ptWorkers.push(ptRec);
            w.addEventListener('message', (e) => {
                const d = e.data;
                if (!d || d.cmd !== 'loaded') { return; } // 胶水层加载完 wasm 后回给主线程的消息
                ptRec.loaded = true;
                pthreadOnWorkerLoaded();
            });
            w.addEventListener('error', (e) => {
                // 脚本加载失败是纯 error 事件（无 message），运行时异常是带 message 的 ErrorEvent
                console.error('[' + getCurrentDate() + '][W.Decoder] pthread worker error, cid:', g_cid,
                    ', gen:', bornGen, ', message:', e.message, ', source:', e.filename + ':' + e.lineno + ':' + e.colno);
                // 仅处理初始化阶段的失败；解码器就绪后的错误由胶水层抛出 -> self.onerror 处理。
                // 上一代 worker 的 error 事件可能晚于新一代初始化才到达，按代数排除
                if (!g_rtpDecoderIsInit && bornGen === g_initGeneration) {
                    // 同一批失败会连发多个事件，延迟一点再处理，只触发一次；期间又来新事件则重新计时
                    clearTimeout(g_pthreadLoadErrorTimer);
                    g_pthreadLoadErrorTimer = setTimeout(() => {
                        g_pthreadLoadErrorTimer = null;
                        // 已就绪 / 期间已开始新一轮初始化 / 本路已被上层停止：都不处理
                        if (g_rtpDecoderIsInit || bornGen !== g_initGeneration || !mspPlayConfig) {
                            return;
                        }
                        g_workerErrorRecoverPending = false; // 上一次恢复的初始化已确定失败
                        startWorkerRecovery('pthread worker load failed');
                    }, 200);
                }
            });
            return w;
        }
    });
} catch (proxyErr) {
    console.warn('[' + getCurrentDate() + '][W.Decoder] install Worker proxy failed:', proxyErr && proxyErr.message);
}

// ===== 线程池 worker 脚本加载卡住（上面 C）的保护 =====
// 当前初始化代数里还没 loaded 的线程池 worker 数
function pthreadPendingCount() {
    let n = 0;
    for (let i = 0; i < g_ptWorkers.length; i++) {
        if (!g_ptWorkers[i].loaded && g_ptWorkers[i].gen === g_initGeneration) { n++; }
    }
    return n;
}

// 清空暂存和等待定时器，并丢弃未 loaded 的线程记录。本路停止 / 恢复流程清理（CMD_STOP）时调用
function pthreadResetHold() {
    if (null !== g_ptHoldTimer) {
        clearTimeout(g_ptHoldTimer);
        g_ptHoldTimer = null;
    }
    g_ptHoldBuf = [];
    g_ptHoldBytes = 0;
    g_ptWorkers.length = 0;
}

// 暂存一个 RTP 包，超过 PTHREAD_HOLD_MAX_BYTES 时丢最旧的
function pthreadHoldPacket(data) {
    g_ptHoldBuf.push(data);
    g_ptHoldBytes += data.byteLength;
    while (g_ptHoldBytes > PTHREAD_HOLD_MAX_BYTES && g_ptHoldBuf.length > 1) {
        g_ptHoldBytes -= g_ptHoldBuf.shift().byteLength;
    }
}

// 暂存一个包，并在还没开始计时的情况下启动等待超时。收到 RTP 时和排队包真正送入 wasm 前都会调用
function pthreadReholdPacket(data) {
    pthreadHoldPacket(data);
    if (null === g_ptHoldTimer) {
        g_ptHoldStartT = Date.now();
        g_ptHoldTimer = setTimeout(pthreadHoldTimeout, PTHREAD_LOAD_WAIT_MS);
        console.warn('[' + getCurrentDate() + '][W.Decoder] pthread workers not loaded yet, hold rtp packets. pending:',
            pthreadPendingCount(), ', cid:', g_cid);
    }
}

// 终止一组线程池 worker。它们不会自行退出，不终止的话每次恢复都会遗留一批线程和它们持有的 wasm 内存，
// 直到本路关闭。恢复流程在 CMD_STOP 清理完旧实例之后调用（顺序不能反：清理要在实例的线程还完整时做）
function pthreadTerminateAll(list) {
    for (let i = 0; i < list.length; i++) {
        try { list[i].worker.terminate(); } catch (e) { /* 已退出的 worker 忽略 */ }
    }
}

// 把暂存的包按原顺序送入解码
function pthreadFlushHold() {
    const held = g_ptHoldBuf;
    g_ptHoldBuf = [];
    g_ptHoldBytes = 0;
    for (let i = 0; i < held.length; i++) {
        if (pthreadPendingCount() > 0) {
            // 送入过程中 wasm 又新建了线程：剩下的继续暂存
            g_ptHoldBuf = held.slice(i);
            g_ptHoldBytes = 0;
            for (let j = i; j < held.length; j++) { g_ptHoldBytes += held[j].byteLength; }
            g_ptHoldStartT = Date.now();
            g_ptHoldTimer = setTimeout(pthreadHoldTimeout, PTHREAD_LOAD_WAIT_MS);
            return;
        }
        workerPort.onmessage({ data: { type: ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA, data: held[i] } });
    }
}

// 等待超时：线程脚本一直没加载出来。此时主线程还没送帧、没有卡死，可以直接走恢复
function pthreadHoldTimeout() {
    g_ptHoldTimer = null;
    const pending = pthreadPendingCount();
    if (pending <= 0) { return; }
    if (g_workerErrorRecoverCount >= WORKER_ERROR_RECOVER_MAX) {
        // 恢复次数已用完：不再重新初始化，也不关闭 worker，继续等线程加载（线程晚到时画面可恢复）。
        // 不能在这里强制放行：线程没启动时送帧会让 wasm 主线程卡死（见 C）。暂存有上限，不会无限增长
        console.warn('[' + getCurrentDate() + '][W.Decoder] pthread worker load stalled: ' + pending + ' not loaded after '
            + (Date.now() - g_ptHoldStartT) + 'ms, recover count used up, keep waiting. held:', g_ptHoldBuf.length,
            ', bytes:', g_ptHoldBytes, ', cid:', g_cid);
        return;
    }
    console.warn('[' + getCurrentDate() + '][W.Decoder] pthread worker load stalled: ' + pending + ' not loaded after '
        + (Date.now() - g_ptHoldStartT) + 'ms, held:', g_ptHoldBuf.length, ', cid:', g_cid);
    g_workerErrorRecoverPending = false; // 上一次恢复的初始化已确定失败
    startWorkerRecovery('pthread worker load stalled');
}

// 每个线程池 worker loaded 后调用：全部 loaded 时把暂存的包送入解码
function pthreadOnWorkerLoaded() {
    if (pthreadPendingCount() > 0) { return; }
    // 恢复次数用尽后继续等待期间没有定时器，此时有暂存包也要送出
    if (null !== g_ptHoldTimer) {
        clearTimeout(g_ptHoldTimer);
        g_ptHoldTimer = null;
    }
    if (g_ptHoldBuf.length > 0) {
        console.warn('[' + getCurrentDate() + '][W.Decoder] all pthread workers loaded, flush ' + g_ptHoldBuf.length
            + ' held rtp packets, waited ' + (Date.now() - g_ptHoldStartT) + 'ms, cid:', g_cid);
    }
    pthreadFlushHold();
}

// 保持旧行为：关闭解码 worker
async function closeWorkerLikeBefore(reason) {
    console.error('[' + getCurrentDate() + '][W.Decoder] worker can not recover, close it. cid=', g_cid, ', reason=', reason,
        ', recoverCount:', g_workerErrorRecoverCount);
    console.log("[worker] close worker start, cid=", g_cid);
    if(webVideoCodecsDecoder){
        const tmpVideoDecoder = webVideoCodecsDecoder;
        webVideoCodecsDecoder = null;
        await tmpVideoDecoder.close();
    }    
    console.log("[worker] close worker end, cid=", g_cid);
    mspPlayConfig = null;
    self.postMessage({
      type: 'workerShutdownComplete',
      timestamp: Date.now()
    });
    self.close();  // 关闭 Worker
}

// 复位解码器：复用现有的 CMD_STOP / INIT 消息处理流程，不改动初始化逻辑本身。
// 注意 worker 里 self.postMessage 是发给主线程的，不是发给自己，所以直接调用自身的消息处理函数
// （两个 case 内部都有自己的 try/catch，不会产生未处理的 rejection）
function startWorkerRecovery(reason) {
    if (g_workerErrorRecoverPending) {
        // 同一次故障会连发多个 error 事件：恢复进行中只记录不计数
        console.warn('[' + getCurrentDate() + '][W.Decoder] error during recovery, ignored. cid=', g_cid, ', reason=', reason);
        return;
    }
    const savedConfig = mspPlayConfig;
    if (!savedConfig) {
        // 无可恢复的配置（本路已被上层停止）：保持旧行为，关闭 worker
        closeWorkerLikeBefore(reason);
        return;
    }
    // 距上一次恢复已超过 RECOVER_COUNT_RESET_INTERVAL_MS，说明中间解码器一直在稳定运行：这次是新故障，重新计数。
    // 恢复后的初始化若再次失败，间隔只有几秒，不会清零，所以连续失败仍受 3 次上限约束
    if (g_workerErrorRecoverCount > 0 && Date.now() - g_lastRecoverAtMs >= RECOVER_COUNT_RESET_INTERVAL_MS) {
        console.warn('[' + getCurrentDate() + '][W.Decoder] recover count reset after stable running. cid=', g_cid,
            ', from:', g_workerErrorRecoverCount);
        g_workerErrorRecoverCount = 0;
    }
    g_lastRecoverAtMs = Date.now();
    if (g_workerErrorRecoverCount >= WORKER_ERROR_RECOVER_MAX) {
        // 多次恢复失败：保持旧行为，关闭 worker
        closeWorkerLikeBefore(reason);
        return;
    }
    g_workerErrorRecoverCount++;
    g_workerErrorRecoverPending = true;
    console.warn('[' + getCurrentDate() + '][W.Decoder] worker error, try to recover decoder. cid=', g_cid, ', reason=', reason,
        ', attempt:', g_workerErrorRecoverCount + '/' + WORKER_ERROR_RECOVER_MAX);
    // 先让上一代的线程 worker 失效：INIT 里要等 webcodecs 初始化之后才递增代数，这期间上一代迟到的 error 事件
    // 否则会被算成本代失败而多触发一次恢复
    g_initGeneration++;
    // CMD_STOP 会清空线程记录，先留一份句柄，清理完旧实例后再终止这些线程
    const staleWorkers = g_ptWorkers.slice();
    self.onmessage({ data: { type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP } });
    pthreadTerminateAll(staleWorkers);
    self.onmessage({
        data: {
            type: ACTION_MSG_TYPE.DATA_TYPE.INIT_WORKER_VIDEO_DECODER,
            mspPlayConfig: savedConfig,
            cid: g_cid,
            debug: bDebugFlag
        }
    });
    // wasm 重新加载期间到达的 RTP 包是旧数据：解码器就绪前持续丢弃缓存，避免复位后先播出积压的旧画面造成延迟
    // （解码器会自行等待下一个关键帧）。全局只保留一个清理定时器。
    // 必须先判断就绪再清缓存：每个 RTP 包对应一个 setTimeout 从缓存取包，就绪后如果缓存被这里清空，
    // 那些定时器会取到 undefined 并抛 TypeError，被 self.onerror 当成新的错误再次触发恢复
    clearInterval(g_recoverCleanTimer);
    g_recoverCleanTimer = setInterval(() => {
        if (g_rtpDecoderIsInit) {
            clearInterval(g_recoverCleanTimer);
            g_recoverCleanTimer = null;
            g_workerErrorRecoverPending = false;
            console.warn('[' + getCurrentDate() + '][W.Decoder] worker recover done, decoder is ready. cid=', g_cid,
                ', attempt:', g_workerErrorRecoverCount + '/' + WORKER_ERROR_RECOVER_MAX);
            return;
        }
        if (!mspPlayConfig) {
            // 恢复期间本路被上层停止，无需再恢复
            clearInterval(g_recoverCleanTimer);
            g_recoverCleanTimer = null;
            return;
        }
        if (g_rtpCacheBuffer && g_rtpCacheBuffer.length > 0) {
            g_rtpCacheBuffer.length = 0;
        }
    }, 50);
}

// 捕获 Worker 内部的错误。
// 注意签名是 (message, source, lineno, colno, error)，不是 ErrorEvent；原代码按 event.message 取值永远是 undefined
self.onerror = function (message, source, lineno, colno, error) {
    console.error('[' + getCurrentDate() + '][W.Decoder] Worker error occurred, cid=', g_cid,
        ', message=', message, ', source:', source + ':' + lineno + ':' + colno,
        ', error=', error && (error.stack || error.message || error));
    startWorkerRecovery('worker error');
}
