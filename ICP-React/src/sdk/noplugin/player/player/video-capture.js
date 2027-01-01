/** 音视频上行入口。按设备权限和编码能力采集、封装并回送 SDK，挂断时终止本代采集。 */
import { camera, captureGuard, minCaptureIntervalMs as MIN_CAPTURE_INTERVAL_MS } from '../capture/session.js';
import { openCanvasInput, startCanvasInput, stopCanvasInput } from '../capture/canvas-input.js';
import { cameraEncoderConfig, pipeCamera, selectCameraFormat, useCameraFallback } from '../capture/camera-input.js';
import { installVideoOutputs, recoverVideoByCanvas, takeCanvasOutput } from '../capture/video-output.js';
import { releaseHostStyles, useHostStyle } from '../render/host-style.js';
import { recordSample, encodingReport, queueReport } from '../capture/encoder-stats.js';
import { commitCaptureInput, deviceConstraints, keepSilentVideo } from '../capture/device-input.js';
import { cancelMicrophone, releaseUnusedTracks, switchInput } from '../capture/switch-microphone.js';
import { browserProbe } from '../../lifecycle/browser-wait.ts';
import { releaseCapture, closeDebugPlayer, rollbackCapture } from '../capture/release.js';
import * as silentSound from '../capture/silent-audio.js';
import * as silentPicture from '../capture/silent-video.js';
import * as encoders from '../capture/encoders.js';
import * as sourceAudio from '../capture/microphone.js';
import { rgbaToI420 } from '../utils/pixels.js';
import { MspPlayer, loadWasm } from './video-player.js';
import { MSP_GLOBAL, ACTION_MSG_TYPE } from './constants.js';
import WebglScreen from '../utils/webgl.js';
import { getDomElement } from '../utils/common.js';
import { v4 as uuidv4 } from 'uuid';
import Toastify from 'toastify-js';
import 'toastify-js/src/toastify.css';

const SILENT_DEFAULT_VIDEO_FPS = 5; // 静态画面默认每秒 5 帧。
const RTP_PAYLOAD_TYPE_H264 = 102; // 视频 RTP 载荷类型（H264），与 wasm 侧约定一致

/**
 * 静默保活配置归一化：enable 默认开启，音频默认内置零PCM，视频默认黑屏 5fps。
 * 配置写在 cloudICP.config.silentConfig 下：{ enable, audio:{type,content}, video:{image,fps} }
 * - audio.type: silence-内置零PCM | file-本地音频文件；content 为 file URL
 * - video.image: 静默帧图片（空则黑屏）
 * - video.fps: 静默帧率，未配置/非数字默认 5；显式数值按 1 ~ 1000/MIN_CAPTURE_INTERVAL_MS(25) 钳制
 * - video.gopFrames: 不支持配置，固定为 SILENT_DEFAULT_GOP_FRAMES(30)，与真实视频 GOP 一致
 * @param {Object} input 外部/全局 silentConfig
 */
function normalizeSilentConfig(input) {
  const src = input && typeof input === 'object' ? input : {};
  const audio = src.audio && typeof src.audio === 'object' ? src.audio : {};
  const video = src.video && typeof src.video === 'object' ? src.video : {};
  // 静默音固定 20ms 一帧上送，不做配置项
  // 帧率钳制到 [1, maxFps]：未配置/空串/null/非数字回退默认值，显式数值（含 0/负值）按 1 起步钳制
  const fpsRaw = Number(video.fps);
  const fpsUnset = undefined === video.fps || null === video.fps || '' === video.fps || Number.isNaN(fpsRaw);
  const maxFps = 1000 / MIN_CAPTURE_INTERVAL_MS;
  const fps = Math.max(1, Math.min(fpsUnset ? SILENT_DEFAULT_VIDEO_FPS : fpsRaw, maxFps));
  return {
    // 布尔归一化：仅 true/"true" 视为开启，避免 "false"/0 等被 !! 误判为 true 而意外开启静默保活
    enable: undefined === src.enable ? true : true === src.enable || 'true' === src.enable,
    audio: {
      type: audio.type || 'silence',
      content: undefined === audio.content ? null : audio.content,
    },
    video: {
      image: undefined === video.image ? null : video.image,
      fps: fps,
    },
  };
}

/** 设备缺失类错误：允许降级为静默保活；权限类错误不降级。 */
function isDeviceUnavailableError(error) {
  if (!error) return false;
  return (
    ['NotFoundError', 'DevicesNotFoundError', 'NotReadableError', 'OverconstrainedError', 'AbortError'].indexOf(
      error.name,
    ) >= 0
  );
}

export class VideoCapture {
  // 支持的语言配置
  static MESSAGES = {
    zh: {
      BROWSER_NOT_SUPPORT: '浏览器不支持 getUserMedia API',
      HTTPS_REQUIRED: '访问媒体设备需要 HTTPS 环境',

      DEVICE_NOT_FOUND: '未找到指定的媒体设备',
      CONSTRAINT_NOT_SATISFIED: '无法满足指定的媒体约束',
      INIT_SUCCESS: '媒体流初始化成功',
      STREAM_NOT_INITIALIZED: '媒体流未初始化',
      UNKNOWN_ERROR: '发生未知错误',
      CODEC_NOT_SUPPORTED: '当前环境不支持指定的编码格式',
      CHECK_ENVIRONMENT: '正在检查环境、配置...',
      CHECK_ENVIRONMENT_OK: '环境检查通过',
      CHECK_ENVIRONMENT_FAILED: '环境检查失败',
      LOADING_WASM: '加载资源文件',
      LOADING_WASM_SUCCESS: '资源文件加载成功',
      LOADING_WASM_FAILED: '资源文件加载失败',
      CHECK_DEVICES_AVAILABLE: '检查设备是否可用',
      CHECK_PERMISSION: '正在请求媒体设备权限',
      PERMISSION_GRANTED: '已获得媒体设备权限',
      PERMISSION_DENIED: '用户拒绝访问媒体设备',
      START_RECORDING: '开始录制',
      PAUSE_RECORDING: '暂停录制',
      STOP_RECORDING: '停止录制',
      VIDEO_DEVICE_NOT_FOUND: '未找到视频设备',
      AUDIO_DEVICE_NOT_FOUND: '未找到音频设备',
    },
    en: {
      BROWSER_NOT_SUPPORT: 'Browser does not support getUserMedia API',
      HTTPS_REQUIRED: 'HTTPS is required for accessing media devices',

      DEVICE_NOT_FOUND: 'No media device found',
      CONSTRAINT_NOT_SATISFIED: 'Media constraints cannot be satisfied',
      INIT_SUCCESS: 'Media stream initialized successfully',
      STREAM_NOT_INITIALIZED: 'Media stream is not initialized',
      UNKNOWN_ERROR: 'An unknown error occurred',
      CODEC_NOT_SUPPORTED: 'Specified codec is not supported',
      CHECK_ENVIRONMENT: 'Checking environment and configuration...',
      CHECK_ENVIRONMENT_OK: 'Environment check passed',
      CHECK_ENVIRONMENT_FAILED: 'Environment check failed',
      LOADING_WASM: 'Loading resources',
      LOADING_WASM_SUCCESS: 'Resources loaded successfully',
      LOADING_WASM_FAILED: 'Failed to load resources',
      CHECK_DEVICES_AVAILABLE: 'Checking if devices are available',
      CHECK_PERMISSION: 'Requesting media device permissions',
      PERMISSION_GRANTED: 'Media device permissions granted',
      PERMISSION_DENIED: 'User denied access to media devices',
      START_RECORDING: 'Start recording',
      PAUSE_RECORDING: 'Pause recording',
      STOP_RECORDING: 'Stop recording',
      VIDEO_DEVICE_NOT_FOUND: 'No video device found',
      AUDIO_DEVICE_NOT_FOUND: 'No audio device found',
    },
  };

  static COVERT_DATA_FORMAT = {
    YUV: 'YUV',
    H264: 'H264',
  };

  static MEDIA_TYPE = {
    VIDEO: 0,
    AUDIO: 1,
  };

  static AUDIO_OUTPUT_FORMAT = {
    PCMU: 0,
    AMR: 114,
    PCMA: 8,
  };

  /** 建立一条上行采集的参数、回调和写端。此时不占用设备，实际申请由 init 完成。 */
  constructor({
    lang = 'zh',
    onError = null,
    onSuccess = null,
    onData = null,
    audioSourceType = 'mic',
    audioSourceContent = null,
    dataFormat = VideoCapture.COVERT_DATA_FORMAT.YUV,
    audioOutputFormat = null,
    microphoneDeviceId = null,
    ssrcVideo = 1,
    ssrcAudio = 1,
    preview = false,
    previewElement = '',
    videoConfLocalWindow = true,
    // 是否展示本地转换的YUV数据
    renderConverterYUV = false,
    renderConverterYUVBox = null,
    // 是否开启测试H64流和PCM
    debugH264AndPcm = {
      // 是否开启调试，如果是的话，就会自动将编码获取到的RTP用MSPPlayer播放，含音频、视频
      debug: false,
      // 调试播放器要用的容器
      containerBox: '',
      // 是否下载JS转换的PCM和H264/H265,，下载后可以用ffplay播放
      // H264: ffplay -i recorded_video_1733384015610.h264
      // PCM: ffplay -ac 1 -ar 8000 -f s16le recorded_audio_1733384015607.pcm 注意采样率和通道数必须对
      downloadPCMAndH265: false,
      // 是否下载WASM返回的AMR数据
      rtpARMDataChunks: false,
    },
    showToast = true,
    // 静默保活配置（可选）：未传入时读取全局 cloudICP.config.silentConfig
    silentConfig = null,
  } = {}) {
    this.showToast = showToast; // 是否展示提示信息
    this.lang = lang;
    this.mediaStream = null;
    this.mediaRecorder = null;
    this.videoWorker = null;
    this.audioSourceType = audioSourceType;
    this.audioSourceContent = audioSourceContent;
    this.onError = onError || this.defaultErrorHandler;
    this.onSuccess = onSuccess || this.defaultSuccessHandler;
    this.onData = onData || this.defaultDataHandler;
    this.handleRtpData = this.handleRtpData.bind(this);
    this.switchMicrophone = this.switchMicrophone.bind(this);
    this.dataFormat = dataFormat;
    this.ssrcVideo = ssrcVideo;
    this.ssrcAudio = ssrcAudio;
    this.audioOutputFormat = audioOutputFormat;
    this.renderConverterYUV = renderConverterYUV; // 是否渲染转换后的YUV数据，用于测试转换没有问题
    this.renderConverterYUVBox = renderConverterYUVBox;
    this.ifShowConverterYUVBox = this.renderConverterYUV && this.dataFormat === VideoCapture.COVERT_DATA_FORMAT.YUV;

    if (this.ifShowConverterYUVBox) this.initConverterYUVBox();

    // 是否开启摄像头本地预览
    this.preview = preview;
    this.previewElement = previewElement;
    this.videoConfLocalWindow = videoConfLocalWindow;
    this.videoElement = null; // 新增：存储video元素

    // 检查环境
    this.ifEnvironmentOk = this.checkEnvironment();
    // 初始化调试参数
    this.debugH264AndPcm = {
      debug: debugH264AndPcm.debug ?? false,
      containerBox: debugH264AndPcm.containerBox,
      downloadPCMAndH265: debugH264AndPcm.downloadPCMAndH265 ?? false,
      rtpARMDataChunks: debugH264AndPcm.rtpARMDataChunks ?? false,
    };

    this.wasmLoadingStatus = true;
    this.wasmInstance = null;

    // 添加新的属性
    this.videoProcessor = null;
    this.videoEncoder = null;
    this.audioContext = null;

    // 推送数据调试
    this.tempRtpData = null;
    this.rtpARMDataChunks = [];

    // 添加 recorder 相关属性
    this.recorder = null;
    this.yuvFrames = [];
    this.picTotalNums = 0;
    this.picCacheSize = 10;
    this.processManagerTimer = null;
    this.isKeyFrame = true;
    this.microphoneDeviceId = microphoneDeviceId;

    // 摄像头视频流，输入端
    this.inputVideoStream = null;

    // canvas 抓帧回退（Firefox 等不支持 MediaStreamTrackProcessor 的浏览器）
    this.fallbackTimerId = null;
    this.fallbackVideoEl = null;
    this.fallbackCanvas = null;
    this._canvasRtpCbPtr = null; // canvas 回退编码回调指针（停止回退时 removeFunction 释放）

    this._seqNum = 0;
    this._timestamp = 0;

    // ===== 静默保活状态 =====
    // 静默保活配置：优先使用调用方传入，其次读取全局 cloudICP.config.silentConfig，最后内置默认
    const globalSilentConfig = (() => {
      try {
        return typeof cloudICP !== 'undefined' && cloudICP && cloudICP.config ? cloudICP.config['silentConfig'] : null;
      } catch (e) {
        return null;
      }
    })();
    const silentConfigSrc = silentConfig || globalSilentConfig;
    this.silentConfig = normalizeSilentConfig(silentConfigSrc);

    this._audioSilentActive = false; // 静默音是否已启动
    this._audioSilentReason = null; // 占位原因，包括无设备、掉线、录音节点故障和主动暂停。
    this._audioPausedByUser = false; // 与保活状态分开，异步换麦和内存申请失败都不能解除本次静音。
    this.silentAudioTimerId = null; // 内置零PCM静默音定时器
    this._silentAudioPcmPtr = null; // wasm 侧零PCM内存（复用，stop 时释放）
    this._silentAudioSrcPcmPtr = null; // wasm 侧音频源PCM内存（复用，stop 时释放）
    this._silentAudioSrcPcmWarned = false; // 源PCM缓冲区分配失败只提示一次，避免逐帧刷日志
    this.silentAudioRecorder = null; // file 音频源使用的采集器
    this._silentAudioRemainder = null; // 音频源不足一帧的残余样本
    this._silentVideoRequired = false; // 业务是否需要视频流（静默帧启用条件）
    this._sendGate = null; // 静默生产端"通道可发送"门控；null 表示默认允许（不影响真实音视频）
    this._sendGateWarned = false; // 门控异常仅提示一次，避免 20ms 周期刷日志

    // ===== 视频静默帧状态 =====
    this._videoSilentActive = false; // 静默帧是否已启动
    this._videoSilentReason = null; // 启动原因：no-device
    this.silentVideoTimerId = null; // 静默帧发送定时器
    this._silentVideoYuvPtr = null; // wasm 侧静态YUV帧（复用，stop 时释放）
    this._silentVideoYuvOwner = null; // 与地址一起保存分配它的模块，换堆后不能向新模块归还旧地址
    this._rtpCbPtr = null; // wasm 侧 handleRtpData 回调指针（init 注册后复用，避免重复注册）
    this._rtpCbOwner = null; // _rtpCbPtr 归属的 wasm 实例，实例变化时重建
    this._silentVideoSession = 0; // 会话号，丢弃过期的异步图片加载
    this._videoSeqNum = 0; // 静默帧 RTP 序列号（独立于音频）
    this._videoFrameTs = 0; // 当前静默帧的 RTP 时间戳（90kHz）
    // 静默帧预编码复用：首段编码后缓存一个 GOP 的 RTP 包，之后只重发（seq/ts 由 handleRtpData 改写），
    // 避免每个 tick 重复跑 x264；缓存从首个 IDR 帧开始，帧数固定为 SILENT_DEFAULT_GOP_FRAMES(30)。
    this._silentVideoCache = null; // Array<Array<Uint8Array>> 缓存的帧组（每帧为 RTP 包数组）
    this._silentCacheFrameIdx = 0; // 帧组回放游标（每 tick 发一帧循环）
    this._silentVideoCapturing = false; // 是否处于首段捕获期
    this._silentCaptureFrames = []; // 已捕获的完整帧（每帧为 RTP 包数组）
    this._silentCaptureCur = []; // 当前帧的 RTP 包
    this._silentCaptureSawIdr = false; // 是否已遇到 IDR 帧
    this._silentCaptureTargetFrames = 0; // 目标缓存帧数（= SILENT_DEFAULT_GOP_FRAMES）
    this._silentCaptureTimer = null; // 捕获超时（按目标帧数放宽）兜底
    this._deviceChangeHandler = null; // devicechange 兜底监听（摄像头掉线）

    // 构造时创建首对写端，2045 再次开麦或重新启用摄像头时换新。旧管道关闭后不能复用 WritableStream。
    camera.sinks(this, (gate) => installVideoOutputs(this, gate));
    this.enc_aggregate = {
      all: [],
    };
    this.enc_time = {
      all: [],
      min: Number.MAX_VALUE,
      max: 0,
      sum: 0,
    };
    this.encqueue_aggregate = {
      all: [],
      min: Number.MAX_VALUE,
      max: 0,
      avg: 0,
      sum: 0,
    };
    // 确认设备环境和写端已经构造成功才修改宿主，避免构造异常时上级拿不到可停止的实例。
    if (this.ifEnvironmentOk) this.setLocalPreviewBlack();
  }

  /** 硬编码器送帧和输出时分别登记有限的时延样本。 */
  enc_update(enc_aggregate, data) {
    recordSample(enc_aggregate, data);
  }

  /** 设置保活发送条件，缺少门控时沿用原行为。 */
  setSendGate(fn) {
    return silentSound.setSendGate(this, fn);
  }

  /** 检查当前连接能否发送保活，门控异常时保守停止本拍。 */
  _canSendSilent() {
    return silentSound._canSendSilent(this);
  }

  /** 按掉线或主动暂停原因选择文件源或零值补音，重复启动不额外建定时器。 */
  startSilentAudio(reason) {
    return silentSound.startSilentAudio(this, reason);
  }

  /** 撤销文件源和补音计时，归还本代的两个 WASM 样本区。 */
  stopSilentAudio(reason) {
    return silentSound.stopSilentAudio(this, reason);
  }

  /** 确认麦克风已全部不可用再停止录音并补音。 */
  _fallbackToSilentAudio(reason) {
    return silentSound._fallbackToSilentAudio(this, reason);
  }

  /** 以 160 样本为一包发送零值 PCM，停止后旧计时器不得继续工作。 */
  _startSilentAudioZeroPcm(reason) {
    return silentSound._startSilentAudioZeroPcm(this, reason);
  }

  /** 单独持有文件源录音器，异步打开晚于换源或停止时直接放弃。 */
  _startSilentAudioFromSource(reason) {
    return silentSound._startSilentAudioFromSource(this, reason);
  }

  /** 将文件源分成 20 ms 的样本块，不足部分并入下一次。 */
  _encodeSilentPcm(pcmData) {
    return silentSound._encodeSilentPcm(this, pcmData);
  }

  /** 文件源不可用时撤销其节点，改用零值定时器。 */
  _fallbackSilentAudioZeroPcm(reason) {
    return silentSound._fallbackSilentAudioZeroPcm(this, reason);
  }

  /** 只关闭补音使用的录音器，不触碰真实麦克风。 */
  _stopSilentAudioSource() {
    return silentSound._stopSilentAudioSource(this);
  }

  /** 沿用旧设备权限状态，明确拒绝时不伪造可用的麦克风。 */
  _isMicPermissionDenied() {
    return silentSound._isMicPermissionDenied(this);
  }

  /** 监听流、轨道及设备变化，挂断由同一代的采集登记解除。 */
  _bindMediaTrackGuard(stream) {
    return silentSound._bindMediaTrackGuard(this, stream);
  }

  /** 按原前缀和等级输出保活摘要。 */
  _silentLogWithPrefix(prefix, level, msg) {
    return silentSound._silentLogWithPrefix(this, prefix, level, msg);
  }

  /** 输出补音状态。 */
  _silentLog(level, msg) {
    return silentSound._silentLog(this, level, msg);
  }

  /** 输出共享设备状态。 */
  _silentLogShared(level, msg) {
    return silentSound._silentLogShared(this, level, msg);
  }

  /** 按原保活前缀输出补音明细。 */
  _silentDbg(msg) {
    return silentSound._silentDbg(this, msg);
  }
  /** 缺少视频设备时选择静态图或黑帧，由原编码器生成保活包。 */
  startSilentVideo(reason) {
    return silentPicture.startSilentVideo(this, reason);
  }

  /** 清定时、作废加载会话并归还保活像素区。 */
  stopSilentVideo(reason) {
    return silentPicture.stopSilentVideo(this, reason);
  }

  /** 仅当所有真实视频轨道都失效时进入静态图保活。 */
  _fallbackToSilentVideo(reason) {
    return silentPicture._fallbackToSilentVideo(this, reason);
  }

  /** 纯黑 RGBA 经原整数公式转换，亮度固定 16，两块色度固定 128。仅分配最终 I420 缓冲。 */
  _buildBlackYUV(width, height) {
    const size = width * height;
    // 自定义转换器可能使用其它范围。非标准尺寸也交回原转换流程，避免改变既有边缘像素取值。
    if (this.rgbToYUV !== defaultRgbToYuv || width % 2 || height % 2)
      return this.rgbToYUV(new Uint8Array(size * 4), width, height);
    const black = new Uint8Array(size * 1.5);
    black.fill(16, 0, size);
    black.fill(128, size);
    return black;
  }

  /** 图片加载完成后复核会话，原图不可用时沿用黑色保活策略。 */
  _loadSilentImageYUV(src, width, height, session) {
    return silentPicture._loadSilentImageYUV(this, src, width, height, session);
  }

  /** 固定目标帧率，缓存完整帧组后停止重复编码。 */
  _beginSilentVideoLoop(yuvData, width, height, session) {
    return silentPicture._beginSilentVideoLoop(this, yuvData, width, height, session);
  }

  /** 判断单包或组合包中是否包含可独立解码的 H.264 IDR。 */
  _isH264IdrPacket(u8) {
    return silentPicture._isH264IdrPacket(this, u8);
  }

  /** 仅识别纯附加信息包，防止丢掉携带其他数据的组合包。 */
  _isH264SeiOnlyPacket(u8) {
    return silentPicture._isH264SeiOnlyPacket(this, u8);
  }

  /** 按 marker 收齐一张画面，缓存从首个关键帧开始的 30 帧。 */
  _captureSilentVideoPacket(u8) {
    return silentPicture._captureSilentVideoPacket(this, u8);
  }

  /** 记录视频保活的状态转换。 */
  _silentLogV(level, msg) {
    return silentPicture._silentLogV(this, level, msg);
  }

  /** 按原保活前缀记录视频状态。 */
  _silentDbgV(msg) {
    return silentPicture._silentDbgV(this, msg);
  }
  /** 记录待编码帧数，队列诊断与编码时延采用相同的有限窗口。 */
  encqueue_update(duration, encqueue_aggregate) {
    recordSample(encqueue_aggregate, duration);
  }
  /** 按时间戳配对输入输出，返回当前窗口时延（毫秒）。 */
  enc_report(enc_aggregate, enc_time) {
    return encodingReport(enc_aggregate, enc_time);
  }
  /** 汇总等待编码的帧数分布。 */
  encqueue_report(encqueue_aggregate) {
    return queueReport(encqueue_aggregate);
  }
  /** 复用页面级 WASM 加载结果。设备请求与模块加载并行，最终由 init 核对本代资格。 */
  async #initLoader(selected) {
    this.showTips(VideoCapture.MESSAGES[this.lang].LOADING_WASM, 1000, 'info');
    let wasmInstance;
    if (window[MSP_GLOBAL.wasmInstance]) {
      wasmInstance = window[MSP_GLOBAL.wasmInstance];
    } else {
      wasmInstance = await loadWasm();
    }
    // 共享加载可能晚于设备拒绝、挂断或同一采集器再次 init。旧结果不能改写后来选定的模块。
    if (!selected()) return;
    const tip = wasmInstance ? 'LOADING_WASM_SUCCESS' : 'LOADING_WASM_FAILED';
    this.showTips(VideoCapture.MESSAGES[this.lang][tip], 1000, 'success');
    this.wasmLoadingStatus = false;
    this.wasmInstance = wasmInstance;
  }

  /** 只为显式调试容器创建回放实例。延后挂载前再次核对实例，挂断时撤销。 */
  initDebugH264AndPcm({ videoDebug = true, audioDebug = true }) {
    const isDebug = this.debugH264AndPcm.debug && this.debugH264AndPcm.containerBox;
    if (!isDebug) return;
    // 调试播放也是独立的播放器。重复初始化前必须退还上一代的音频设备、GL 和挂载计时。
    closeDebugPlayer(this);
    // 初始化视频H264播放器
    this.mymspPlayer = new MspPlayer({
      containerBox: this.debugH264AndPcm.containerBox,
      showControls: true, // 传入参数决定是否显示播放控制栏
      rtpConfig: { cid: 1 },
      videoFormat: 'h264', // h264 或 h265，目前仅支持这两个
      playerConfig: {
        playConfig: {
          decodeType: true,
        },
        // 可以指定播放音频/视频，二者至少指定一个
        mediaMode: {
          video: videoDebug,
          audio: audioDebug,
        },
      },
    });
    // 挂断或调试播放器已替换时不得把旧画面重新插入宿主容器。
    const player = this.mymspPlayer;
    clearTimeout(this.debugMountTimer);
    this.debugMountTimer = setTimeout(() => {
      if (this.mymspPlayer === player) player.mount();
    }, 10);
  }

  /** 按旧浏览器能力检查采集环境，通过原错误提示反馈缺项。 */
  checkEnvironment(CheckHttps = false) {
    this.showTips(VideoCapture.MESSAGES[this.lang].CHECK_ENVIRONMENT, 500, 'info');
    // 检查是否支持 getUserMedia
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.showTips(VideoCapture.MESSAGES[this.lang].CHECK_ENVIRONMENT_FAILED, 1500, 'error');
      this.handleError('BROWSER_NOT_SUPPORT');
      return false;
    }

    this.showTips(VideoCapture.MESSAGES[this.lang].CHECK_ENVIRONMENT_OK, 2000, 'success');

    return true;
  }

  /**
   * 在本次同步回调内取出独占的 RTP 数据，再按静默发送与调试规则交付。
   * @param {number|ArrayBuffer|Uint8Array} start type 为 0 时是堆内起始地址，为 1 时是外部字节。
   * @param {number} length 堆内有效字节数，外部数据按传入视图创建。
   * @param {number} type 0 表示 WASM 回调，1 表示已有数据。
   */
  handleRtpData(start, length, type = 0) {
    let u8s;
    let rtpStream = null;
    switch (type) {
      case 0:
        u8s = this.wasmInstance.HEAP8.subarray(start, start + length);
        rtpStream = new Uint8Array(u8s);
        break;
      case 1:
        rtpStream = new Uint8Array(start);
        break;
      default:
        break;
    }
    // 先判定分片归属。前一片的回调可能刚停止过旧保活，也可能在相同模块上嵌套重开。
    const payloadType = rtpStream && rtpStream.byteLength >= 2 ? rtpStream[1] & 0x7f : -1;
    const isVideoRtp = payloadType === RTP_PAYLOAD_TYPE_H264;
    if (type === 0 && isVideoRtp && !captureGuard.acceptSilentVideo(this)) return;
    if (length > 2 && rtpStream[1] & 0x80) this.picCacheSize++;
    if (this.debugH264AndPcm.rtpARMDataChunks && !isVideoRtp) {
      this.rtpARMDataChunks.push(rtpStream.slice(this.audioOutputFormat == 114 ? 13 : 12));
    }

    if (rtpStream && rtpStream.byteLength >= 12 && !isVideoRtp) {
      // 音频：由 JS 统一维护 seq 与 ts（每 20ms 一帧，ts += 160）
      // 注意：Uint8Array 的 buffer 属性可能被截断，需要检查
      const buffer = rtpStream.buffer;
      const offset = rtpStream.byteOffset;
      const view = new DataView(buffer, offset, rtpStream.byteLength);

      // 修改序列号
      const newSeq = this._seqNum++ % 65536;
      view.setUint16(2, newSeq, false);

      // 修改时间戳
      const timestamp = this._timestamp;
      this._timestamp += 160;
      view.setUint32(4, timestamp, false);
    } else if (
      rtpStream &&
      rtpStream.byteLength >= 12 &&
      isVideoRtp &&
      this._videoSilentActive &&
      this.silentVideoTimerId !== null
    ) {
      // 与真实摄像头视频流对齐：wasm/x264 会额外输出 SEI(type 6)，真实视频(WebCodecs)流没有 SEI，
      // 静默帧直接丢弃 SEI 包；seq/ts 随后统一改写，丢弃不会造成序列号空洞。
      if (this._isH264SeiOnlyPacket(rtpStream)) return;
      // 静默帧：按配置帧率维护独立 seq 与 90kHz 单调 ts；
      // 同一帧的多个分片在一次 _YUVToRTP 内同步产生，共享同一 _videoFrameTs。
      const view = new DataView(rtpStream.buffer, rtpStream.byteOffset, rtpStream.byteLength);
      view.setUint16(2, this._videoSeqNum++ % 65536, false);
      view.setUint32(4, this._videoFrameTs >>> 0, false);
    }
    // 视频(102)：真实视频路径不经过此回调；静默帧已在上分支改写 seq/ts。
    const session = this._silentVideoSession;
    this.onData(rtpStream);
    // 首段编码期捕获静默帧 RTP 包，供后续循环复用（仅捕获期生效）
    if (isVideoRtp && this._videoSilentActive && session === this._silentVideoSession)
      this._captureSilentVideoPacket(rtpStream);
    // 本地DEMO调试
    const isDebug = this.debugH264AndPcm.debug && this.debugH264AndPcm.containerBox;
    if (isDebug) this.mymspPlayer?.play(rtpStream);
  }

  /** 保存当前代的编码端并投递宽高及帧率。传空值时只解除绑定。 */
  setVideoWorker(value) {
    this.videoWorker = value;
    if (this.videoWorker) {
      this.videoWorker.postMessage({
        type: ACTION_MSG_TYPE.DATA_TYPE.INIT_CAMERA_VIDEO_ENCODER,
        frameWidth: this.frameWidth,
        frameHeight: this.frameHeight,
        encodeFrameRate: this.encodeFrameRate,
      });
    }
  }

  /** 按原设备与权限策略并行打开设备和编码模块。失败或换代后不能占用已撤销的预览与轨道。 */
  async init({
    video = true,
    audio = true,
    videoConstraints = {},
    facingMode = 'user',
    // 业务是否需要视频流。为 true 且无摄像头时才按既有逻辑发送静默帧。
    silentVideo = false,
  } = {}) {
    // 预览容器可能在本对象创建之后才挂载，这里再设置一次，确保采集到首帧前为黑色窗口
    if (!this.ifEnvironmentOk) return;
    this.setLocalPreviewBlack();
    // 重新初始化前清理上一轮静默保活，避免重复流/资源泄漏
    this.stopSilentAudio('reinit');
    if (!keepSilentVideo(this, silentVideo, videoConstraints)) this.stopSilentVideo('reinit');
    this._silentVideoRequired = !!silentVideo;
    this.showTips(VideoCapture.MESSAGES[this.lang].CHECK_PERMISSION, 1500, 'success');

    // 是否本地调试H264和PCM
    if (this.debugH264AndPcm.debug && this.debugH264AndPcm.containerBox) {
      this.initDebugH264AndPcm({
        videoDebug: video,
        audioDebug: audio,
      });
    }

    // 浏览器设备申请和 WASM 同时启动。任意一项失败或上级提前挂断都要回收已到达和随后才到达的轨道。
    cancelMicrophone(this);
    const selected = captureGuard.select(this);
    const wasmLoaderPromise = this.#initLoader(selected);
    const constraints = deviceConstraints(this, video, audio, videoConstraints, facingMode);
    const debug = this.mymspPlayer;
    let adopted = false;
    try {
      const userMediaPromise = this._acquireMediaStream(constraints, video !== false, audio !== false);
      const commit = captureGuard.prepare(this, selected, wasmLoaderPromise, userMediaPromise);
      const [, mediaStream] = await Promise.all([wasmLoaderPromise, userMediaPromise]);
      if (!commit(!!this.wasmInstance)) {
        if (!selected()) return false;
        closeDebugPlayer(this, debug);
        if (!this.mediaStream) releaseHostStyles(this);
        this.handleError('LOADING_WASM_FAILED');
        return false;
      }

      // 从这里开始，临时流已经移交给采集器。编码回调、预览挂载、成功通知任一抛错都须回收本代。
      adopted = true;
      if (!commitCaptureInput(this, selected, mediaStream, videoConstraints)) return false;
      this.handleSuccess('INIT_SUCCESS');
      return true;
    } catch (error) {
      if (!selected()) return false;
      // 错误回调可以同步重开，必须先撤销旧实例。旧权限请求失败不应关闭仍在使用的上一次成功输入。
      if (adopted) rollbackCapture(this);
      else {
        closeDebugPlayer(this, debug);
        if (!this.mediaStream) releaseHostStyles(this);
      }
      this.handleMediaError(error);
      return false;
    }
  }

  /**
   * 获取媒体流：音视频任一设备缺失时不再整体失败，尽量保留可用的一路；
   * 均不可用时返回空 MediaStream，由 start() 触发静默保活。
   * 权限类错误不降级，直接抛出交由 onError 处理。
   */
  async _acquireMediaStream(constraints, wantVideo, wantAudio) {
    const selected = captureGuard.selection(this);
    const gUM = (c) => (selected() ? navigator.mediaDevices.getUserMedia(c) : Promise.resolve(new MediaStream()));
    if (!wantVideo && !wantAudio) {
      this._silentLog('info', 'no media requested, use empty stream');
      return new MediaStream();
    }
    try {
      return await gUM(constraints);
    } catch (error) {
      if (!isDeviceUnavailableError(error)) {
        throw error;
      }
      this._silentLog('warn', 'getUserMedia failed(' + error.name + '), fallback per-media');
    }
    // 合并请求中某类设备缺失会整体失败，拆分重试以保留可用的一路
    if (wantVideo) {
      try {
        return await gUM({ video: constraints.video, audio: false });
      } catch (e) {
        if (!isDeviceUnavailableError(e)) throw e;
      }
    }
    if (wantAudio) {
      try {
        return await gUM({ video: false, audio: constraints.audio });
      } catch (e) {
        if (!isDeviceUnavailableError(e)) throw e;
      }
    }
    this._silentLog('warn', 'no available media device, use empty stream');
    return new MediaStream();
  }

  /**
   * 将本地摄像头预览窗口设置为黑色背景。
   * 用于在窗口创建后、尚未采集到画面（首帧）之前保持黑色窗口，
   * 避免出现白底/浅灰底等非黑色窗口。支持传入元素 id 或 HTMLElement。
   */
  setLocalPreviewBlack() {
    if (!this.preview || !this.videoConfLocalWindow) return;
    const element = getDomElement(this.previewElement);
    if (!(element instanceof HTMLElement)) return;
    this.previewElement = element;
    useHostStyle(this, element, 'background-color', '#000');
  }

  /** 将自己的静音 video 挂在上级预览容器中，流引用随停止或换设备解除。 */
  setupPreview() {
    if (!this.videoConfLocalWindow) {
      // 隐藏预览窗口
      if (this.previewElement instanceof HTMLElement) {
        useHostStyle(this, this.previewElement, 'display', 'none');
      }
      return;
    }
    if (!this.mediaStream || !(this.previewElement instanceof HTMLElement)) return;

    const UUID = uuidv4();
    const previewElementUUID = `media-capture-${UUID}`;
    this.previewElementUUID = previewElementUUID;
    // 创建video元素
    const previous = this.videoElement;
    if (previous) {
      camera.unlink(previous);
      if (previous.parentNode === this.previewElement) this.previewElement.removeChild(previous);
    }
    this.videoElement = document.createElement('video');
    this.videoElement.setAttribute('id', previewElementUUID);
    this.videoElement.style.width = '100%';
    this.videoElement.style.height = '100%';
    this.videoElement.style.objectFit = 'cover';
    this.videoElement.style.backgroundColor = '#000'; // 首帧到达前保持黑色窗口
    this.videoElement.style.display = 'block';
    this.videoElement.autoplay = true;
    this.videoElement.playsInline = true;
    this.videoElement.muted = true;

    // 只移除本实例上一次预览。上级在同一容器放置的控件不归播放器管理。

    // 设置本地摄像头小窗口背景的颜色
    useHostStyle(this, this.previewElement, 'background-color', '#000');

    // 添加video元素到容器
    this.previewElement.appendChild(this.videoElement);

    // 设置视频流
    this.videoElement.srcObject = this.mediaStream;
  }

  /** 按音频和视频开关启动已就绪的输入，设备缺失保活沿用原配置。 */
  async start() {
    if (!this.mediaStream) {
      this.handleError('STREAM_NOT_INITIALIZED');
      return;
    }
    this.showTips(VideoCapture.MESSAGES[this.lang].START_RECORDING, 2000, 'success');

    try {
      // 处理音频流
      if (this.mediaStream.getAudioTracks().length > 0) {
        this.processAudioStream();
      } else {
        // 无可用麦克风：启动静默音保活（enable 关闭或权限被拒时自动跳过）
        this.startSilentAudio('no-device');
      }
      // 采集视频流
      if (this.mediaStream.getVideoTracks().length > 0) {
        //视频轨道不为空
        await this.processVideoStream();
      } else {
        // 无可用摄像头且业务需要视频：发送静默帧保活（enable 关闭或业务无需视频时自动跳过）
        this.startSilentVideo('no-device');
      }
    } catch (error) {
      this.handleError('UNKNOWN_ERROR', error);
    }
  }

  /** 构造 WebCodecs 视频编码流，设备切换后只关闭原代编码器。 */
  HardEncodeVideoStream(config) {
    return encoders.HardEncodeVideoStream.call(this, config);
  }

  /** 构造 WASM 编码流，复用本代离屏画布和回调登记。 */
  SoftEncodeVideoStream(config) {
    return encoders.SoftEncodeVideoStream.call(this, config);
  }

  /**
   * 暂停或恢复音频捕获
   * @param {Number} status - 0: 暂停, 1: 恢复
   */
  pauseAudio(status = 0) {
    if (status === 0) {
      // 先阻断正在同步编码的一批样本，再暂停当前节点。丢弃不足 20 ms 的旧声音，恢复时从新样本开始。
      this._audioPausedByUser = true;
      this._pcmRemainder = undefined;
      this.showTips(VideoCapture.MESSAGES[this.lang].PAUSE_RECORDING, 1000, 'info');
      // 采集初始化为异步（init 后置），窗口期内 recorder 可能尚未创建
      if (this.recorder) {
        this.recorder.pause();
      }
      // 暂停采集时用静默音占位，避免对端判定无流
      this.startSilentAudio('paused');
    }
    if (status === 1) {
      // 录音节点仍在打开时，后续成功回调应看见恢复意图，不能按换麦发起时的旧状态再次暂停。
      this._audioPausedByUser = false;
      // 仅关闭因暂停启动的静默音；无设备/掉线保活需持续运行
      if (this._audioSilentReason === 'paused') {
        const audioTracks =
          this.mediaStream && typeof this.mediaStream.getAudioTracks === 'function'
            ? this.mediaStream.getAudioTracks()
            : [];
        const liveAudio = audioTracks.filter((t) => t.readyState === 'live').length;
        if (
          liveAudio > 0 &&
          this.audioSourceType === 'mic' &&
          this.silentConfig?.enable &&
          !this._isMicPermissionDenied() &&
          (!this.recorder || this.recorder.status === 'inactive')
        ) {
          // 节点未就绪或已失败时暂时保留零样本，真正启动后再交接，避免只剩一条 live 空轨。
          this._audioSilentReason = 'input-failed';
        } else if (liveAudio > 0) {
          this.stopSilentAudio('resumed');
        } else {
          // 暂停期间麦克风已掉线：保留静默音转为掉线保活，避免取消静音后上行断流
          this._audioSilentReason = 'device-lost';
          this._silentLog('warn', 'resume but no live mic, keep silent keepalive');
        }
      }
      if (this.recorder) {
        this.recorder.resume();
      }
    }
  }

  /**
   * 暂停或恢复视频捕获
   * @param {Number} status - 0: 暂停, 1: 恢复
   * @param {Boolean} hiddenPreview - 是否隐藏本地预览
   */
  pauseVideo(status = 0, hiddenPreview = false) {
    if (!this.mediaStream) {
      return;
    }

    const videoTracks = this.mediaStream.getVideoTracks();
    if (videoTracks.length === 0) {
      return;
    }

    videoTracks.forEach((track) => {
      if (status === 0) {
        this.showTips(VideoCapture.MESSAGES[this.lang].PAUSE_RECORDING, 500, 'info');
        track.enabled = false; // 暂停视频
      } else if (status === 1) {
        track.enabled = true; // 恢复视频
      }
    });

    // 如果有本地预览，同步更新预览状态
    if (hiddenPreview && this.videoElement) {
      if (status === 0) {
        this.videoElement.style.display = 'none';
      } else {
        this.videoElement.style.display = 'block';
      }
    }
  }

  /** 保留独立封包方法的参数顺序，写入 H.264 载荷、序号、时间戳与同步源。 */
  createRtpPacket(h264Chunk, sequenceNumber, timestamp, ssrc) {
    if (!h264Chunk.byteLength) return null;
    const rtpHeader = new ArrayBuffer(12);
    const headerView = new DataView(rtpHeader);

    // RTP 头部字段（H.264 的 PT 通常为 96）
    headerView.setUint8(0, 0x80); // V=2, P=0, X=0, CC=0
    headerView.setUint8(1, 0xe6); // M=1, PT=102 (动态负载类型)
    headerView.setUint16(2, sequenceNumber, false); // 序列号
    headerView.setUint32(4, timestamp, false); // 时间戳
    headerView.setUint32(8, this.ssrcVideo, false); // SSRC

    // 合并头部和 H.264 负载
    let h264Payload = new Uint8Array(h264Chunk.byteLength);
    h264Chunk.copyTo(h264Payload);
    const packet = new Uint8Array(rtpHeader.byteLength + h264Chunk.byteLength);
    packet.set(new Uint8Array(rtpHeader), 0);
    packet.set(new Uint8Array(h264Payload), rtpHeader.byteLength);
    return packet;
  }

  /**
   * 处理已取得的视频轨道。支持逐帧读取时优先使用设备实际设置探测 H.264，原生编码不可用时转软件编码。
   * 读不到逐帧接口时继续使用原来的画布兼容路径。挂断期间抵达的能力探测结果不再启动管道。
   */
  async processVideoStream() {
    this.stopSilentVideo('real-device');
    const track = this.mediaStream.getVideoTracks()[0];
    if (typeof MediaStreamTrackProcessor === 'undefined') {
      console.warn(
        '[processVideoStream] MediaStreamTrackProcessor not supported, fallback to canvas capture + wasm soft encode.',
      );
      return this.processVideoStreamByCanvas();
    }
    selectCameraFormat(this, VideoCapture.COVERT_DATA_FORMAT);
    const input = camera.begin(this);
    const native = this.dataFormat === VideoCapture.COVERT_DATA_FORMAT.H264;
    try {
      this.inputVideoStream = new MediaStreamTrackProcessor({ track }).readable;
      const settings = track.getSettings();
      const config = native ? cameraEncoderConfig(settings, this.ssrcVideo) : null;
      if (config) {
        // 旧原生兼容档会分别限制宽高。另存真实画幅供后续软件回退使用，不把内部字段写进浏览器配置。
        input.sourceSize = { width: settings.width, height: settings.height };
        try {
          const support = await browserProbe(VideoEncoder.isConfigSupported(config));
          if (!support.supported) useCameraFallback(config);
        } catch (error) {
          // 驱动拒绝或查询超时，避免再等相同 API。仍由本代原生写端发送，保持上级收到的 ArrayBuffer 类型。
          if (input.active) console.warn('[VideoCapture] 编码探测失败，使用软件编码', error?.name);
          input.nativeProbeFailed = true;
        }
        if (!input.active) return;
      }
      await pipeCamera(this, input, config);
    } catch (error) {
      // 探测、逐帧读取或投递期间可能已经换代或挂断，旧管道的拒绝不能重开摄像头。
      if (!input.active || !this.mediaStream?.getVideoTracks().includes(track)) return;
      if (track.readyState !== 'live') {
        this._fallbackToSilentVideo('track-ended');
        return;
      }
      // 仍可读的轨道只交给现有画布路径一次。camera.begin 会撤销旧写端，保留音频和共用回调。
      // 画布初始化也失败时沿用外层 start 的错误处理，不递归重试或再次申请设备。
      console.warn('[VideoCapture] 逐帧输入失败，切换为画布采集', error?.name);
      if (native) await recoverVideoByCanvas(this, input);
      else await this.processVideoStreamByCanvas();
    } finally {
      // 自然结束、设备切换与主动挂断只会释放本次输入，后启动的同一采集器会得到新的写端。
      camera.finish(this, input);
    }
  }

  /** 兼容没有逐帧接口的浏览器。隐藏视频播放就绪后再开启抓帧定时器，准备失败须撤销临时资源。 */
  async processVideoStreamByCanvas() {
    const sendPacket = takeCanvasOutput(this);
    const input = camera.begin(this, true);
    try {
      const wasm = this.wasmInstance || window[MSP_GLOBAL.wasmInstance] || (await loadWasm());
      if (!input.active) return;
      if (!wasm) {
        camera.finish(this, input);
        console.error('[processVideoStreamByCanvas] wasm instance unavailable, fallback encode failed.');
        this.handleError('LOADING_WASM_FAILED');
        return;
      }
      this.wasmInstance = wasm;
      const source = openCanvasInput(this, input, wasm, sendPacket);
      // 沿用旧的自动播放限制处理，尚未出现可绘画面时由 readyState 控制，不伪造首帧。
      await source.video.play().catch(() => {});
      startCanvasInput(this, input, wasm, source);
    } catch (error) {
      camera.finish(this, input);
      throw error;
    }
  }

  /** 在显式启用的调试画布显示本次 I420，实际发送不依赖调试画面。 */
  showConverterYUV(yuvData) {
    this.gl.renderImg(this.frameWidth, this.frameHeight, yuvData);
  }

  /** 仅在指定调试容器中创建转换画布，停止时只删除自建节点。 */
  initConverterYUVBox() {
    const testCanvasBox =
      this.renderConverterYUVBox instanceof Element
        ? this.renderConverterYUVBox
        : document.getElementById(this.renderConverterYUVBox);
    this.testCanvasBox = testCanvasBox;
    const UUID = uuidv4();
    const playerUUIDString = 'msp-player-' + UUID;
    const canvas = document.createElement('canvas');
    canvas.id = playerUUIDString;
    this.canvasId = playerUUIDString;

    // 设置画布样式
    Object.assign(canvas.style, {
      aspectRatio: '16:9',
      width: '100%',
      display: 'block',
      backgroundColor: '#000',
    });

    // 挂载后 GL 构造失败时上级拿不到实例，不能依赖外层再调 stop。只回收本次自建的画布。
    try {
      testCanvasBox.appendChild(canvas);
      this.gl = new WebglScreen(canvas);
      this.canvas = canvas;
    } catch (error) {
      canvas.width = canvas.height = 0;
      if (canvas.parentNode === testCanvasBox) canvas.remove();
      throw error;
    }
  }

  /** 将当前麦克风轨道交给录音器，延迟就绪和旧回调按实例淘汰。 */
  async processAudioStream() {
    return sourceAudio.processAudioStream(this);
  }

  /** 向录音器传递按键并返回原结果，未创建录音器时返回 -2。 */
  send_dtmf(num) {
    if (this.recorder) {
      let ret = this.recorder.send_dtmf(num);
      return ret;
    }
    return -2;
  }

  /** 单独调用时接管 VideoFrame。画布或读取失败也必须关闭原生帧。 */
  async frameToYUV(videoFrame) {
    try {
      const canvas = new OffscreenCanvas(videoFrame.displayWidth, videoFrame.displayHeight);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(videoFrame, 0, 0);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return this.rgbToYUV(image.data, canvas.width, canvas.height);
    } finally {
      videoFrame.close();
    }
  }
  /** 独立转换入口保留原签名和紧凑像素布局。 */
  rgbToYUV(rgbaData, width, height) {
    return rgbaToI420(rgbaData, width, height);
  }

  /** 调试存档持有独立 I420 副本，不得保存稍后会被复用的原始帧。 */
  addFrame(yuvData) {
    this.yuvFrames.push(new Uint8Array(yuvData));
  }

  /** 兼容旧路径上的单独停止，让摄像头掉线和整通挂断共用一个释放出口。 */
  _stopCanvasFallbackCapture() {
    stopCanvasInput(this);
  }

  /** 同步失效旧回调并依次归还所有资源。原 stop 仍返回 Promise，单项失败不妨碍后续设备停止。 */
  async stop() {
    releaseCapture(this, () => this.showTips(VideoCapture.MESSAGES[this.lang].STOP_RECORDING, 2000, 'warning'));
  }

  /** 将浏览器采集错误映射到原提示项，保留错误对象供宿主诊断。 */
  handleMediaError(error) {
    let messageKey = 'UNKNOWN_ERROR';

    switch (error.name) {
      case 'NotAllowedError':
        messageKey = 'PERMISSION_DENIED';
        break;
      case 'NotFoundError':
        messageKey = 'DEVICE_NOT_FOUND';
        break;
      case 'ConstraintNotSatisfiedError':
        messageKey = 'CONSTRAINT_NOT_SATISFIED';
        break;
    }

    this.handleError(messageKey, error);
  }

  /** 用原语言表解析失败消息，原样交给 onError。 */
  handleError(messageKey, error = null) {
    const message = VideoCapture.MESSAGES[this.lang][messageKey] || messageKey;
    this.onError(message, error);
  }

  /** 用原语言表解析成功消息，原样交给 onSuccess。 */
  handleSuccess(messageKey) {
    const message = VideoCapture.MESSAGES[this.lang][messageKey];
    this.onSuccess(message);
  }

  /** 没有外部错误处理器时输出设备错误。 */
  defaultErrorHandler(message, error) {
    console.error(message, error);
  }

  /** 没有外部成功处理器时输出提示文字。 */
  defaultSuccessHandler(message) {
    console.log(message);
  }

  /** 默认数据出口不缓存、记录或转发原始媒体包。 */
  defaultDataHandler(data) {
    // 没有业务接收者时直接丢弃，不把每包媒体数据交给开发者工具长期留存。
  }

  /**
   * 设置WASM是否打印日志
   * @param {*} logType 102 - 视频；101 - 音频；103 - 带时间戳的日志
   * @param {*} switchValue 1 - 开；0 - 关
   */
  setWasmLog(logType = 102, switchValue = 1) {
    this.wasmInstance?._SetWasmLogFlag(logType, switchValue);
  }

  /** 查询媒体输入输出，先尝试取得标签。拒绝标签授权后仍能枚举，只有枚举失败才回退空列表。 */
  static async getDevices() {
    try {
      // 1. 首先请求音频权限，这样设备标签才不会为空
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });
        // 立即停止流，释放资源
        releaseUnusedTracks(stream);
      } catch (permissionError) {
        console.warn('用户拒绝了音频权限请求，设备名称可能无法显示');
      }

      // 2. 现在枚举设备，此时 label 应该包含实际的设备名称
      const devices = await browserProbe(navigator.mediaDevices.enumerateDevices());

      return {
        videoDevices: devices.filter((device) => device.kind === 'videoinput'),
        audioDevices: devices.filter((device) => device.kind === 'audioinput' || device.kind === 'audiooutput'),
      };
    } catch (error) {
      // 公开方法仍返回两份空数组。用不可枚举的 Symbol 在同页标出这一次失败，供 39 号查询和
      // 登录刷新区分正常空列表。对象展开和 JSON 不携带标记，重叠请求也不会读到另一轮的状态。
      console.warn('[VideoCapture] 枚举设备失败', error?.name);
      const empty = { videoDevices: [], audioDevices: [] };
      Object.defineProperty(empty, Symbol.for('icp.noplugin.deviceEnumerationFailed'), { value: true });
      return empty;
    }
  }

  // 添加一个新的静态方法用于获取设备支持的分辨率，否则传入的分辨率会导致黑边存在
  static async getSupportedConstraints(deviceId = null) {
    let stream;
    try {
      const constraints = {
        video: deviceId ? { deviceId: { exact: deviceId } } : true,
      };

      stream = await navigator.mediaDevices.getUserMedia(constraints);
      const track = stream.getVideoTracks()[0];
      const capabilities = track.getCapabilities();

      return {
        width: {
          min: capabilities.width.min,
          max: capabilities.width.max,
          step: capabilities.width.step,
        },
        height: {
          min: capabilities.height.min,
          max: capabilities.height.max,
          step: capabilities.height.step,
        },
        frameRate: {
          min: capabilities.frameRate.min,
          max: capabilities.frameRate.max,
          step: capabilities.frameRate.step,
        },
      };
    } catch (error) {
      console.warn('[VideoCapture] 查询相机能力失败', error?.name);
      return null;
    } finally {
      // 浏览器没有 getCapabilities 或读取任一属性抛错时，同样归还已拿到的临时相机。
      releaseUnusedTracks(stream);
    }
  }

  /** 按播放器提示开关显示旧样式消息，duration 单位为毫秒。 */
  showTips(text, duration = 1500, type = 'info', ...args) {
    if (!this.showToast || !text) return;
    const bgColors = [
      'linear-gradient(to right,rgb(7, 127, 226),rgb(15, 18, 214))',
      'linear-gradient(to right,rgb(27, 212, 111),rgb(7, 158, 75))',
      'linear-gradient(to right, #ff5f6d, #ffc371)',
      'linear-gradient(to right,rgb(216, 25, 66),rgb(117, 8, 35))',
    ];
    const indexMaps = {
      info: 0,
      success: 1,
      warning: 2,
      error: 3,
    };
    const index = indexMaps[type] || 0;
    return Toastify({
      text,
      duration,
      close: true,
      style: {
        background: bgColors[index],
      },
      ...args,
    }).showToast();
  }

  /**
   * 切换音频输入设备
   * @param {string} deviceId - 要切换的音频设备ID
   * @returns {Promise<boolean>} - 返回是否切换成功
   */
  async switchMicrophone(deviceId) {
    const standard =
      this.audioSourceType === 'mic' && this.processAudioStream === VideoCapture.prototype.processAudioStream;
    return switchInput(this, deviceId, standard);
  }
}

// 旧宿主可在实例或原型上改写像素转换。仅保留原函数身份用于选择等价的黑帧快速路径。
const defaultRgbToYuv = VideoCapture.prototype.rgbToYUV;
