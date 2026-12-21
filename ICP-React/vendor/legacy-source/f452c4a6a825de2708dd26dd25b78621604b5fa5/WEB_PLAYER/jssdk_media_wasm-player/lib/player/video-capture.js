import { loadWasm } from "./video-player.js";
import { MSP_GLOBAL } from "./constants.js";
import WebglScreen from "../utils/webgl.js";
import { MspPlayer } from "./video-player.js";
import { getDomElement } from "../utils/common.js";
import { v4 as uuidv4 } from "uuid";
import { ACTION_MSG_TYPE } from "./constants.js";
// 导入 AudioRecorder
import { AudioRecorder } from "./audio-recorder.js";
import Toastify from "toastify-js";
import "toastify-js/src/toastify.css";
const MTU = 1400; // 以太网 MTU 限制
const DEFAULT_ENCODE_FPS = 25; // 未配置编码帧率时的默认值
const MIN_CAPTURE_INTERVAL_MS = 40; // canvas 采集最小间隔(ms)，即最高 25fps
const SILENT_DEFAULT_GOP_FRAMES = 30; // 静默帧默认 GOP：与 WasmEncoder.cpp gop_size=30 对齐，保持和真实视频一致
const SILENT_DEFAULT_VIDEO_FPS = 5; // 静默帧默认帧率，有效范围 1 ~ 1000/MIN_CAPTURE_INTERVAL_MS
const SILENT_AUDIO_FRAME_SAMPLES = 160; // 静默音/真实音统一按 20ms@8kHz 一帧编码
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
  const src = (input && typeof input === "object") ? input : {};
  const audio = (src.audio && typeof src.audio === "object") ? src.audio : {};
  const video = (src.video && typeof src.video === "object") ? src.video : {};
  // 静默音固定 20ms 一帧上送，不做配置项
  // 帧率钳制到 [1, maxFps]：未配置/空串/null/非数字回退默认值，显式数值（含 0/负值）按 1 起步钳制
  const fpsRaw = Number(video.fps);
  const fpsUnset = (undefined === video.fps || null === video.fps || "" === video.fps || Number.isNaN(fpsRaw));
  const maxFps = 1000 / MIN_CAPTURE_INTERVAL_MS;
  const fps = Math.max(1, Math.min(fpsUnset ? SILENT_DEFAULT_VIDEO_FPS : fpsRaw, maxFps));
  return {
    // 布尔归一化：仅 true/"true" 视为开启，避免 "false"/0 等被 !! 误判为 true 而意外开启静默保活
    enable: (undefined === src.enable) ? true : (true === src.enable || "true" === src.enable),
    audio: {
      type: audio.type || "silence",
      content: (undefined === audio.content) ? null : audio.content,
    },
    video: {
      image: (undefined === video.image) ? null : video.image,
      fps: fps,
    },
  };
}

/** 设备缺失类错误：允许降级为静默保活；权限类错误不降级。 */
function isDeviceUnavailableError(error) {
  if (!error) return false;
  return ["NotFoundError", "DevicesNotFoundError", "NotReadableError", "OverconstrainedError", "AbortError"]
    .indexOf(error.name) >= 0;
}

export class VideoCapture {
  // 支持的语言配置
  static MESSAGES = {
    zh: {
      BROWSER_NOT_SUPPORT: "浏览器不支持 getUserMedia API",
      HTTPS_REQUIRED: "访问媒体设备需要 HTTPS 环境",
      PERMISSION_DENIED: "用户拒绝访问媒体设备",
      DEVICE_NOT_FOUND: "未找到指定的媒体设备",
      CONSTRAINT_NOT_SATISFIED: "无法满足指定的媒体约束",
      INIT_SUCCESS: "媒体流初始化成功",
      STREAM_NOT_INITIALIZED: "媒体流未初始化",
      UNKNOWN_ERROR: "发生未知错误",
      CODEC_NOT_SUPPORTED: "当前环境不支持指定的编码格式",
      CHECK_ENVIRONMENT: "正在检查环境、配置...",
      CHECK_ENVIRONMENT_OK: "环境检查通过",
      CHECK_ENVIRONMENT_FAILED: "环境检查失败",
      LOADING_WASM: "加载资源文件",
      LOADING_WASM_SUCCESS: "资源文件加载成功",
      LOADING_WASM_FAILED: "资源文件加载失败",
      CHECK_DEVICES_AVAILABLE: "检查设备是否可用",
      CHECK_PERMISSION: "正在请求媒体设备权限",
      PERMISSION_GRANTED: "已获得媒体设备权限",
      PERMISSION_DENIED: "用户拒绝访问媒体设备",
      START_RECORDING: "开始录制",
      PAUSE_RECORDING: "暂停录制",
      STOP_RECORDING: "停止录制",
      VIDEO_DEVICE_NOT_FOUND: "未找到视频设备",
      AUDIO_DEVICE_NOT_FOUND: "未找到音频设备",
    },
    en: {
      BROWSER_NOT_SUPPORT: "Browser does not support getUserMedia API",
      HTTPS_REQUIRED: "HTTPS is required for accessing media devices",
      PERMISSION_DENIED: "Permission to access media device was denied",
      DEVICE_NOT_FOUND: "No media device found",
      CONSTRAINT_NOT_SATISFIED: "Media constraints cannot be satisfied",
      INIT_SUCCESS: "Media stream initialized successfully",
      STREAM_NOT_INITIALIZED: "Media stream is not initialized",
      UNKNOWN_ERROR: "An unknown error occurred",
      CODEC_NOT_SUPPORTED: "Specified codec is not supported",
      CHECK_ENVIRONMENT: "Checking environment and configuration...",
      CHECK_ENVIRONMENT_OK: "Environment check passed",
      CHECK_ENVIRONMENT_FAILED: "Environment check failed",
      LOADING_WASM: "Loading resources",
      LOADING_WASM_SUCCESS: "Resources loaded successfully",
      LOADING_WASM_FAILED: "Failed to load resources",
      CHECK_DEVICES_AVAILABLE: "Checking if devices are available",
      CHECK_PERMISSION: "Requesting media device permissions",
      PERMISSION_GRANTED: "Media device permissions granted",
      PERMISSION_DENIED: "User denied access to media devices",
      START_RECORDING: "Start recording",
      PAUSE_RECORDING: "Pause recording",
      STOP_RECORDING: "Stop recording",
      VIDEO_DEVICE_NOT_FOUND: "No video device found",
      AUDIO_DEVICE_NOT_FOUND: "No audio device found",
    },
  };

  static COVERT_DATA_FORMAT = {
    YUV: "YUV",
    H264: "H264",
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

  constructor({
    lang = "zh",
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
    // TODO: 此处需要完善下展示本地摄像头的功能
    previewElement = "",
    videoConfLocalWindow = true,
    // 是否展示本地转换的YUV数据
    renderConverterYUV = false,
    renderConverterYUVBox = null,
    // 是否开启测试H64流和PCM
    debugH264AndPcm = {
      // 是否开启调试，如果是的话，就会自动将编码获取到的RTP用MSPPlayer播放，含音频、视频
      debug: false,
      // 调试播放器要用的容器
      containerBox: "",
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
    this.ifShowConverterYUVBox =
      this.renderConverterYUV &&
      this.dataFormat === VideoCapture.COVERT_DATA_FORMAT.YUV;

    if (this.ifShowConverterYUVBox) this.initConverterYUVBox();

    // 是否开启摄像头本地预览
    this.preview = preview;
    this.previewElement = previewElement;
    this.videoConfLocalWindow = videoConfLocalWindow;
    this.videoElement = null; // 新增：存储video元素

    // 本地摄像头预览窗口初始化为黑色窗口（采集到首帧前保持黑色）
    this.setLocalPreviewBlack();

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
    this._canvasRtpCbPtr = null;       // canvas 回退编码回调指针（停止回退时 removeFunction 释放）

    this._seqNum = 0;
    this._timestamp = 0;

    // ===== 静默保活状态 =====
    // 静默保活配置：优先使用调用方传入，其次读取全局 cloudICP.config.silentConfig，最后内置默认
    const globalSilentConfig = (() => {
      try {
        return (typeof cloudICP !== "undefined" && cloudICP && cloudICP.config)
          ? cloudICP.config["silentConfig"] : null;
      } catch (e) {
        return null;
      }
    })();
    const silentConfigSrc = silentConfig || globalSilentConfig;
    this.silentConfig = normalizeSilentConfig(silentConfigSrc);

    this._audioSilentActive = false;   // 静默音是否已启动
    this._audioSilentReason = null;    // 启动原因：no-device / paused
    this.silentAudioTimerId = null;    // 内置零PCM静默音定时器
    this._silentAudioPcmPtr = null;    // wasm 侧零PCM内存（复用，stop 时释放）
    this._silentAudioSrcPcmPtr = null; // wasm 侧音频源PCM内存（复用，stop 时释放）
    this._silentAudioSrcPcmWarned = false; // 源PCM缓冲区分配失败只提示一次，避免逐帧刷日志
    this.silentAudioRecorder = null;   // file 音频源使用的采集器
    this._silentAudioRemainder = null; // 音频源不足一帧的残余样本
    this._silentVideoRequired = false; // 业务是否需要视频流（静默帧启用条件）
    this._sendGate = null; // 静默生产端"通道可发送"门控；null 表示默认允许（不影响真实音视频）
    this._sendGateWarned = false; // 门控异常仅提示一次，避免 20ms 周期刷日志

    // ===== 视频静默帧状态 =====
    this._videoSilentActive = false;   // 静默帧是否已启动
    this._videoSilentReason = null;    // 启动原因：no-device
    this.silentVideoTimerId = null;    // 静默帧发送定时器
    this._silentVideoYuvPtr = null;    // wasm 侧静态YUV帧（复用，stop 时释放）
    this._rtpCbPtr = null;             // wasm 侧 handleRtpData 回调指针（init 注册后复用，避免重复注册）
    this._rtpCbOwner = null;           // _rtpCbPtr 归属的 wasm 实例，实例变化时重建
    this._silentVideoSession = 0;      // 会话号，丢弃过期的异步图片加载
    this._videoSeqNum = 0;             // 静默帧 RTP 序列号（独立于音频）
    this._videoFrameTs = 0;            // 当前静默帧的 RTP 时间戳（90kHz）
    // 静默帧预编码复用：首段编码后缓存一个 GOP 的 RTP 包，之后只重发（seq/ts 由 handleRtpData 改写），
    // 避免每个 tick 重复跑 x264；缓存从首个 IDR 帧开始，帧数固定为 SILENT_DEFAULT_GOP_FRAMES(30)。
    this._silentVideoCache = null;     // Array<Array<Uint8Array>> 缓存的帧组（每帧为 RTP 包数组）
    this._silentCacheFrameIdx = 0;     // 帧组回放游标（每 tick 发一帧循环）
    this._silentVideoCapturing = false;// 是否处于首段捕获期
    this._silentCaptureFrames = [];    // 已捕获的完整帧（每帧为 RTP 包数组）
    this._silentCaptureCur = [];       // 当前帧的 RTP 包
    this._silentCaptureSawIdr = false; // 是否已遇到 IDR 帧
    this._silentCaptureTargetFrames = 0; // 目标缓存帧数（= SILENT_DEFAULT_GOP_FRAMES）
    this._silentCaptureTimer = null;   // 捕获超时（按目标帧数放宽）兜底
    this._deviceChangeHandler = null;  // devicechange 兜底监听（摄像头掉线）
    
    // 创建自定义的 软编码视频流输出端 WritableStream 
    this.outputSoftEncodeVideoStream = new WritableStream({      
      onData : this.onData,       // websocket发送rtp包
      write(chunk) {
        if (0 < chunk.byteLength) {
          this.onData(chunk);
        }       
      },
      close() {
        console.log('软编码视频流发送完成');
      },
      abort(err) {
        console.error('软编码视频流发送异常:', err);
      }
    });

    // 创建自定义的 硬编码视频流输出端 WritableStream 
    this.outputHardEncodeVideoStream = new WritableStream({      
      ssrcVideo : this.ssrcVideo, // rtp包中的ssrc
      rtpTimestamp : 3000,           // rtp包中的时间戳，帧率25 fcs/s
      onData : this.onData,       // websocket发送rtp包
      rtpSequenceNumber : 0,      // rtp包的seq序号
      arrayBufferToHex(buffer) {
        return Array.from(new Uint8Array(buffer))
          .map(byte => byte.toString(16).padStart(2, '0'))
          .join(' ');
      },
      write(chunk) {
        if (0 < chunk.byteLength) {
          this.handleEncodedChunk(chunk);
        }       
      },
      close() {
        console.log('[VideoCapture] 硬编码视频流发送完成');
      },
      abort(err) {
        console.error('[VideoCapture] 硬编码视频流发送异常:', err);
      },
      sendRtpPackets(packets) {
        packets.forEach(packet => {
          const packetbuf = new Uint8Array(packet.buffer);
          // console.log('outputHardEncodeVideoStream send seq:', ((packetbuf[2]<<8) + packetbuf[3])
          // , ', marker:', (packetbuf[1] & 0x80 != 0 ? true : false)
          // , ', pt:', (packetbuf[1] & 0x7F)
          // , ', timestamp:', ((packetbuf[4]<<24) + (packetbuf[5]<<16) + (packetbuf[6]<<8) + packetbuf[7])
          // , ', ssrc:', ((packetbuf[8]<<24) + (packetbuf[9]<<16) + (packetbuf[10]<<8) + packetbuf[11])
          // , ', rtp.data:', this.arrayBufferToHex(packetbuf));
          this.onData(packet.buffer);
        });
      },
      createRtpHeader(sequenceNumber, timestamp, ssrc, marker = false) {
        let rtpHeader = new ArrayBuffer(12);
        const headerView = new DataView(rtpHeader);
      
        // RTP 头部字段（H.264 的 PT 通常为 96）
        headerView.setUint8(0, 0x80); // V=2, P=0, X=0, CC=0
        headerView.setUint8(1, (marker ? 0xE6 : 0x66)); // M=1, PT=102 (动态负载类型)
        headerView.setUint16(2, sequenceNumber, false); // 序列号
        headerView.setUint32(4, timestamp, false);      // 时间戳
        headerView.setUint32(8, ssrc, false); // SSRC 
        return rtpHeader;
      },
      handleEncodedChunk(chunk) {
        // 提取 H.264 NAL Units（需要解析 Annex B 格式）
        const nals = this.extractNalsFromEncodedChunk(chunk); 
        
        // 只有会实际发出RTP包的NAL(排除AUD type=9 / prefix NAL type=14)才能承载marker,
        // 帧尾恰为该类NAL(会被packetizeNalToRtp丢弃)时向前取真正上送的最后一个NAL
        let lastSendableIndex = nals.length - 1;
        while (lastSendableIndex >= 0) {
          const tailType = 0x1F & new Uint8Array(nals[lastSendableIndex].data)[0];
          if (tailType !== 0x09 && tailType !== 0x0E) break;
          lastSendableIndex--;
        }

        nals.forEach((nal, nalIndex) => {
          // RFC3550/RFC6184: RTP marker 仅在本帧最后一个NAL的最后一个RTP包上置1,
          // 帧内其它NAL(SPS/PPS等)置marker会导致接收端按marker组帧截断帧, 硬解异常(绿屏)
          const isLastNal = (nalIndex === lastSendableIndex);
          // RTP 分片打包
          const packets = this.packetizeNalToRtp(nal, isLastNal);
          // 通过 WebSocket 发送
          this.sendRtpPackets(packets);
        });
        
        // 时间戳增量 = 90000 / 帧率 (25fps → +3600)
        this.rtpTimestamp += 3000; 
      },
      // RTP 分片核心逻辑; isLastNal: 当前NAL是否本帧最后一个NAL(决定RTP marker置位)
      packetizeNalToRtp(nal, isLastNal) {
        const packets = [];
        const nalData = new Uint8Array(nal.data);

        // Single NALU 模式（小包不分片）
        if (nalData.length <= MTU - 12) { // RTP 头 12 字节
          if ( 0x0E == (0x1F & nalData[0]) || 0x09 == (0x1F & nalData[0])) {
            return packets;
          }
          const header = this.createRtpHeader(this.rtpSequenceNumber++, this.rtpTimestamp, this.ssrcVideo, isLastNal);
          const packet = new Uint8Array(12 + nalData.length);
          packet.set(new Uint8Array(header), 0);
          packet.set(nalData, 12);
          packets.push(packet);
          return packets;
        }
        
        // FU-A 分片模式
        const fuIndicator = (nalData[0] & 0xE0) | 28; // NAL type = 28 (FU-A)
        const fuHeaderBase = nalData[0] & 0x1F;       // 原始 NAL 类型
        
        let offset = 1; // 跳过 NAL 头
        while (offset < nalData.length) {
          const isFirst = (offset === 1);
          const isLast = (offset + MTU - 14 >= nalData.length);
          const payloadSize = isLast ? nalData.length - offset : MTU - 14;
          // marker 仅在本帧最后一个NAL的FU-A末片上置1
          const markerFlag = isLast && isLastNal;
          
          // 构造 FU-A 头
          const fuHeader = new Uint8Array([
            fuIndicator,
            (isFirst ? 0x80 : 0x00) | (isLast ? 0x40 : 0x00) | fuHeaderBase
          ]);
          
          // 合并 RTP 头 + FU-A 头 + 数据
          const header = this.createRtpHeader(this.rtpSequenceNumber++, this.rtpTimestamp, this.ssrcVideo, markerFlag);
          
          const packet = new Uint8Array(12 + 2 + payloadSize);
          packet.set(new Uint8Array(header), 0);
          packet.set(fuHeader, 12);
          packet.set(nalData.subarray(offset, offset + payloadSize), 14);
          
          packets.push(packet);
          offset += payloadSize;
        }
        
        return packets;
      },
      // 从 EncodedVideoChunk 提取 NAL Units（简化版）
      extractNalsFromEncodedChunk(chunk) {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        
        // H.264 Annex B 格式解析（查找 0x00000001 分隔符）
        const nals = [];
        let start = 0;
        let jumperSize = 0;
        
        for (let i = 0; i < data.length - 4; i++) {
          if (data[i] === 0 && data[i+1] === 0 && data[i+2] === 0 && data[i+3] === 1) {
            if (i > start) {
              nals.push({
                data: data.slice(start, i),
                type: data[start + 4] & 0x1F // NAL 单元类型
              });
            }
            start = i + 4;
            jumperSize = 4;
          }else if (data[i] === 0 && data[i+1] === 0 && data[i+2] === 1) {
            if (i > start) {
              nals.push({
                data: data.slice(start, i),
                type: data[start + 3] & 0x1F // NAL 单元类型
              });
            }
            start = i + 3;
            jumperSize = 3;
          }
        }
        
        if (start < data.length) {
          nals.push({
            data: data.slice(start),
            type: data[start + jumperSize] & 0x1F
          });
        }
        
        return nals;
      }

    });   
    this.enc_aggregate = {
      all: [],
    };
    this.enc_time = {
      all: [],
      min: Number.MAX_VALUE,
      max: 0,
      sum: 0
    };
    this.encqueue_aggregate = {
      all: [],
      min: Number.MAX_VALUE,
      max: 0,
      avg: 0,
      sum: 0,
    };
  }

  enc_update(enc_aggregate, data) {
    enc_aggregate.all.push(data);
    //self.postMessage({text: 'enc_update called: ' + JSON.stringify(data)});
  }

  /**
   * 设置"通道是否可发送"门控：仅静默音/帧生产端使用。
   * 未设置时默认允许（不影响真实音视频）；仅无可用设备、需要静默保活时由呼叫层注入。
   * @param {Function} fn 返回 true 表示当前可发送
   */
  setSendGate(fn) {
    this._sendGate = (typeof fn === "function") ? fn : null;
  }

  _canSendSilent() {
    if (typeof this._sendGate !== "function") return true;
    try {
      const canSend = !!this._sendGate();
      this._sendGateWarned = false;
      return canSend;
    } catch (e) {
      // 门控失败按可发送处理（不影响既有转发），但只提示一次，避免 20ms 周期刷日志
      if (!this._sendGateWarned) {
        this._sendGateWarned = true;
        this._silentLogShared("warn", "send gate check failed, keep sending: " + (e && (e.message || e)));
      }
      return true;
    }
  }

  /**
   * 启动静默音保活（幂等）。
   * @param {String} reason no-device-无可用麦克风 | paused-主动暂停采集
   */
  startSilentAudio(reason) {
    const cfg = this.silentConfig;
    // 主动静音（paused）属于既有能力，不受静默保活开关控制；静默保活仅用于无设备/掉线
    if (reason !== "paused" && (!cfg || !cfg.enable)) {
      this._silentLog("info", "disabled, skip start (" + reason + ")");
      return;
    }
    if (this._audioSilentActive) {
      return;
    }
    if (!this.wasmInstance || typeof this.wasmInstance._EncodePcm !== "function") {
      this._silentLog("warn", "wasm encoder not ready, skip start (" + reason + ")");
      return;
    }
    if (null == this.audioOutputFormat || isNaN(Number(this.audioOutputFormat))) {
      this._silentLog("warn", "audioOutputFormat invalid(" + this.audioOutputFormat + "), skip start (" + reason + ")");
      return;
    }
    // 主动静音不依赖麦克风权限（发送静默包无需采集）
    if (reason !== "paused" && this._isMicPermissionDenied()) {
      this._silentLog("warn", "mic permission denied, skip silent keepalive (" + reason + ")");
      return;
    }

    this._audioSilentActive = true;
    this._audioSilentReason = reason;
    // 主动静音固定使用内置零PCM，避免把保活音源（file）发给对端
    const audioCfg = (cfg && cfg.audio) ? cfg.audio : {};
    const type = (reason === "paused") ? "silence" : audioCfg.type;
    if (type === "file" && audioCfg.content) {
      this._silentLog("info", "start (" + reason + "), source=" + type);
      this._startSilentAudioFromSource(reason);
    } else {
      if (type === "file") {
        this._silentLog("warn", "audio.type 'file' requires audio.content, fallback to silence");
      } else if (type !== "silence") {
        this._silentLog("warn", "audio.type '" + type + "' invalid or unsupported (only silence/file supported), fallback to silence");
      }
      this._silentLog("info", "start (" + reason + "), source=silence");
      this._startSilentAudioZeroPcm(reason);
    }
  }

  /**
   * 停止静默音并释放资源（幂等）。
   */
  stopSilentAudio(reason) {
    if (this.silentAudioTimerId != null) {
      clearInterval(this.silentAudioTimerId);
      this.silentAudioTimerId = null;
      this._silentDbg("zero-pcm timer stopped, reason=" + (reason || ""));
    }
    this._stopSilentAudioSource();
    this._silentAudioRemainder = null;
    if (this._silentAudioPcmPtr != null) {
      try {
        this.wasmInstance && this.wasmInstance._free(this._silentAudioPcmPtr);
      } catch (e) {
        console.warn("[Silent][audio] free pcm ptr failed:", e);
      }
      this._silentAudioPcmPtr = null;
    }
    if (this._silentAudioSrcPcmPtr != null) {
      try {
        this.wasmInstance && this.wasmInstance._free(this._silentAudioSrcPcmPtr);
      } catch (e) {
        console.warn("[Silent][audio] free source pcm ptr failed:", e);
      }
      this._silentAudioSrcPcmPtr = null;
    }
    if (this._audioSilentActive) {
      this._silentLog("info", "stop (" + (reason || "") + ")");
    }
    this._audioSilentActive = false;
    this._audioSilentReason = null;
  }

  // 真实麦克风掉线兜底：无存活音频轨道时切静默音（幂等；未开启静默时自动跳过）。
  _fallbackToSilentAudio(reason) {
    if (!this.silentConfig || !this.silentConfig.enable) return;
    if (this._audioSilentActive) return;
    const tracks = this.mediaStream && typeof this.mediaStream.getAudioTracks === "function"
      ? this.mediaStream.getAudioTracks() : [];
    const live = tracks.filter((t) => t.readyState === "live").length;
    if (live > 0) return; // 仍有可用麦克风，不降级
    this._silentLog("warn", "mic lost (" + (reason || "device-lost") + "), fallback to silent audio");
    // 先停真实采集，避免与静默音同时 _EncodePcm 造成双路 RTP
    if (this.recorder) {
      try {
        this.recorder.stop?.();
        this.recorder.close?.();
      } catch (e) {
        this._silentLog("warn", "stop recorder failed: " + (e && (e.message || e)));
      }
      this.recorder = null;
    }
    tracks.forEach((t) => {
      try { t.stop(); } catch (e) {
        this._silentLog("warn", "stop audio track failed: " + (e && (e.message || e)));
      }
    });
    this.startSilentAudio(reason || "device-lost");
  }

  /** 内置零PCM静默音：固定 20ms（160 采样/320 字节）一帧经 wasm _EncodePcm 编码上送。 */
  _startSilentAudioZeroPcm(reason) {
    if (this.silentAudioTimerId != null) return;
    const byteLen = SILENT_AUDIO_FRAME_SAMPLES * 2;
    if (this._silentAudioPcmPtr == null) {
      this._silentAudioPcmPtr = this.wasmInstance._malloc(byteLen);
      if (!this._silentAudioPcmPtr) {
        // _malloc 失败返回 0，继续 HEAP8.fill 会写坏 wasm 堆首地址；置回 null 以便后续重试
        this._silentLog("warn", "malloc silent audio pcm buffer failed, skip (" + reason + ")");
        this._silentAudioPcmPtr = null;
        this._audioSilentActive = false;
        return;
      }
      this.wasmInstance.HEAP8.fill(0, this._silentAudioPcmPtr, this._silentAudioPcmPtr + byteLen);
    }
    const tick = () => {
      if (!this._audioSilentActive) return;
      if (!this._canSendSilent()) return; // 通道不可发时跳过编码，避免空占资源
      try {
        this.wasmInstance._EncodePcm(
          this._silentAudioPcmPtr,
          byteLen,
          this.ssrcAudio,
          Number(this.audioOutputFormat)
        );
      } catch (e) {
        console.error("[Silent][audio] encode zero pcm error:", e);
      }
    };
    tick();
    this.silentAudioTimerId = setInterval(tick, 20);
    this._silentDbg("zero-pcm timer started, 20ms/frame, reason=" + reason);
  }

  /** 使用配置的 file 音频源发送静默音，失败回退内置零PCM。 */
  _startSilentAudioFromSource(reason) {
    const audioCfg = this.silentConfig.audio;
    let recorder = null;
    // 构造失败（如环境不支持音频源）时回退内置零PCM，避免 _audioSilentActive 已置位却无发送源
    try {
      recorder = new AudioRecorder({
        sampleRate: 8000,
        channelCount: 1,
        enableCompressor: false,
        audioSourceType: "file.wav",
        audioSourceContent: audioCfg.content,
        silentLoopSource: true,
        onProcess: (buffers) => {
          // 已切换/停止（源被替换或关闭）时丢弃迟到帧，避免与零PCM兜底并存重复发送
          if (this.silentAudioRecorder !== recorder) return;
          this._encodeSilentPcm(buffers && buffers[0]);
          // 静默音不需要历史 PCM，及时清理避免长通话内存持续增长
          if (recorder && recorder.pcmBuffer) recorder.pcmBuffer.length = 0;
        },
        onError: (err) => {
          this._silentLog("warn", "audio source error, fallback to zero pcm: " + err);
          this._fallbackSilentAudioZeroPcm(reason);
        },
      });
    } catch (e) {
      this._silentLog("warn", "audio source init failed, fallback to zero pcm: " + (e && (e.message || e)));
      this._fallbackSilentAudioZeroPcm(reason);
      return;
    }
    this.silentAudioRecorder = recorder;
    recorder.open(
      () => {
        this._silentDbg("audio source opened, type=" + audioCfg.type + ", reason=" + reason);
      },
      (err) => {
        this._silentLog("warn", "audio source open failed, fallback to zero pcm: " + err);
        this._fallbackSilentAudioZeroPcm(reason);
      }
    );
    try {
      recorder.start();
    } catch (e) {
      this._fallbackSilentAudioZeroPcm(reason);
    }
  }

  /** 将音频源 PCM 按 160 采样/帧经 wasm 编码上送。 */
  _encodeSilentPcm(pcmData) {
    if (!this._audioSilentActive || !pcmData || !pcmData.length || !this.wasmInstance) return;
    if (!this._canSendSilent()) return; // 通道不可发时丢弃源PCM，避免空占资源
    const frameSize = SILENT_AUDIO_FRAME_SAMPLES;
    const pending = this._silentAudioRemainder || new Int16Array(0);
    const merged = new Int16Array(pending.length + pcmData.length);
    merged.set(pending, 0);
    merged.set(pcmData, pending.length);
    let offset = 0;
    const byteLen = frameSize * 2;
    // 复用常驻源PCM缓冲区，避免对每帧 160 采样反复 _malloc/_free 造成堆抖动与碎片
    if (this._silentAudioSrcPcmPtr == null) {
      this._silentAudioSrcPcmPtr = this.wasmInstance._malloc(byteLen);
      if (!this._silentAudioSrcPcmPtr) {
        // _malloc 失败返回 0，继续 HEAP8.fill 会写坏 wasm 堆首地址；置回 null 以便后续重试
        // 逐帧路径只提示一次，避免堆持续不足时反复刷日志
        if (!this._silentAudioSrcPcmWarned) {
          this._silentAudioSrcPcmWarned = true;
          this._silentLog("warn", "malloc silent source pcm buffer failed, skip frame");
        }
        this._silentAudioSrcPcmPtr = null;
        return;
      }
      this.wasmInstance.HEAP8.fill(0, this._silentAudioSrcPcmPtr, this._silentAudioSrcPcmPtr + byteLen);
    }
    const ptr = this._silentAudioSrcPcmPtr;
    while (offset + frameSize <= merged.length) {
      const frame = merged.subarray(offset, offset + frameSize);
      try {
        this.wasmInstance.HEAP8.set(new Uint8Array(frame.buffer, frame.byteOffset, byteLen), ptr);
        this.wasmInstance._EncodePcm(ptr, byteLen, this.ssrcAudio, Number(this.audioOutputFormat));
      } catch (e) {
        console.error("[Silent][audio] encode source pcm error:", e);
      }
      offset += frameSize;
    }
    this._silentAudioRemainder = merged.slice(offset);
  }

  /** file 源失败：释放源采集器后用内置零PCM兜底。 */
  _fallbackSilentAudioZeroPcm(reason) {
    this._stopSilentAudioSource();
    this._silentAudioRemainder = null; // 丢弃源路径残留半帧，避免再次起源时首帧错位
    if (!this._audioSilentActive) return;
    if (this.silentAudioTimerId == null) {
      this._startSilentAudioZeroPcm(reason);
    }
  }

  _stopSilentAudioSource() {
    if (this.silentAudioRecorder) {
      try {
        this.silentAudioRecorder.stop?.();
        this.silentAudioRecorder.close?.();
      } catch (e) {
        console.warn("[Silent][audio] close audio source recorder failed:", e);
      }
      this.silentAudioRecorder = null;
    }
  }

  /** 麦克风权限被拒时不做静默保活（与产品权限提示行为一致）。 */
  _isMicPermissionDenied() {
    try {
      if (typeof cloudICP !== "undefined" && cloudICP && cloudICP.dispatch && cloudICP.dispatch.device) {
        return cloudICP.dispatch.device.micPermission === "denied";
      }
    } catch (e) {
      // ignore
    }
    return false;
  }

  // 媒体设备掉线防御：监听轨道 ended / 流 removetrack / devicechange，无存活轨道时切对应静默流，避免对端断流。
  _bindMediaTrackGuard(stream) {
    if (!stream) return;
    try {
      if (typeof stream.addEventListener === "function" && !stream.__mediaGuardBound) {
        stream.__mediaGuardBound = true;
        stream.addEventListener("removetrack", (e) => {
          if (!e.track) return;
          if (e.track.kind === "video") this._fallbackToSilentVideo("device-lost");
          else if (e.track.kind === "audio") this._fallbackToSilentAudio("device-lost");
        });
      }
      const bindEnded = (t) => {
        if (!t || t.__mediaGuardBound) return;
        t.__mediaGuardBound = true;
        t.addEventListener("ended", () => {
          if (t.kind === "video") this._fallbackToSilentVideo("track-ended");
          else if (t.kind === "audio") this._fallbackToSilentAudio("track-ended");
        });
      };
      if (typeof stream.getVideoTracks === "function") stream.getVideoTracks().forEach(bindEnded);
      if (typeof stream.getAudioTracks === "function") stream.getAudioTracks().forEach(bindEnded);
      if (!this._deviceChangeHandler && navigator.mediaDevices &&
          typeof navigator.mediaDevices.addEventListener === "function") {
        this._deviceChangeHandler = () => {
          // 已 stop（mediaStream 已置空）时忽略设备变更，避免重新拉起静默流
          if (!this.mediaStream) return;
          const liveAudio = this.mediaStream && typeof this.mediaStream.getAudioTracks === "function"
            ? this.mediaStream.getAudioTracks().filter((t) => t.readyState === "live").length : 0;
          const liveVideo = this.mediaStream && typeof this.mediaStream.getVideoTracks === "function"
            ? this.mediaStream.getVideoTracks().filter((t) => t.readyState === "live").length : 0;
          if (liveAudio === 0) this._fallbackToSilentAudio("device-lost");
          if (liveVideo === 0) this._fallbackToSilentVideo("device-lost");
        };
        navigator.mediaDevices.addEventListener("devicechange", this._deviceChangeHandler);
      }
    } catch (e) {
      this._silentLogShared("warn", "bind media track guard failed: " + (e && (e.message || e)));
    }
  }

  _silentLogWithPrefix(prefix, level, msg) {
    const line = prefix + " " + msg;
    if (level === "warn") console.warn(line);
    else if (level === "error") console.error(line);
    else console.log(line);
  }

  _silentLog(level, msg) {
    this._silentLogWithPrefix("[Silent][audio]", level, msg);
  }

  // 音视频共用路径的日志：不区分通道，避免视频侧异常被误标成音频问题
  _silentLogShared(level, msg) {
    this._silentLogWithPrefix("[Silent][shared]", level, msg);
  }

  _silentDbg(msg) {
    console.log("[SilentDbg][audio] " + msg);
  }

  // ===== 视频静默帧（无可用摄像头且业务需要视频时发送） =====

  /**
   * 启动视频静默帧保活（幂等）。
   * 仅在 enable 开启、业务需要视频且 wasm 编码器就绪时启动；静态帧仅构建一次、复用 wasm 内存。
   * @param {String} reason no-device-无可用摄像头
   */
  startSilentVideo(reason) {
    const cfg = this.silentConfig;
    if (!cfg || !cfg.enable) {
      this._silentLogV("info", "disabled, skip start (" + reason + ")");
      return;
    }
    if (!this._silentVideoRequired) {
      this._silentLogV("info", "video not required, skip (" + reason + ")");
      return;
    }
    if (this._videoSilentActive) {
      return;
    }
    if (!this.wasmInstance || typeof this.wasmInstance._YUVToRTP !== "function") {
      this._silentLogV("warn", "wasm encoder not ready, skip start (" + reason + ")");
      return;
    }
    this._videoSilentActive = true;
    this._videoSilentReason = reason;
    const session = ++this._silentVideoSession;
    // 尺寸必须与最近一次 _InitEncoder 实际使用的宽高一致（软编兜底会把编码尺寸钳到 640x480）
    const width = this._encoderFrameWidth || this.frameWidth || 1280;
    const height = this._encoderFrameHeight || this.frameHeight || 720;
    const fps = cfg.video.fps;
    // 静默帧 RTP 必须回到 handleRtpData 出口（预编码缓存/seq/ts 改写/SEI 丢弃）；
    // 软编与 canvas 回退路径会用各自闭包重注册编码回调，这里重新注册回来
    try {
      // 复用 init 注册的回调指针：软编/canvas 回退会用各自闭包重注册编码回调，且 this.handleRtpData 可能被覆盖；
      // 这里恢复稳定出口指针；wasm 实例变化时按 _rtpCbOwner 重建，避免把旧实例索引传给新实例
      if (this._rtpCbPtr === null || this._rtpCbOwner !== this.wasmInstance) {
        const rtpCbPtr = this.wasmInstance.addFunction(this.handleRtpData, "vii");
        if (!rtpCbPtr) {
          // 注册失败需复位，避免把 0 号函数表索引当作有效回调复用
          this._rtpCbPtr = null;
          this._rtpCbOwner = null;
          throw new Error("addFunction failed");
        }
        this._rtpCbPtr = rtpCbPtr;
        this._rtpCbOwner = this.wasmInstance;
      }
      this.wasmInstance._InitEncoder(this._rtpCbPtr, width, height, this.encodeFrameRate || DEFAULT_ENCODE_FPS);
    } catch (e) {
      // 编码器初始化失败需回滚 active，否则本通话内 startSilentVideo 会一直被幂等判断拦住
      this._silentLogV("warn", "init silent video encoder failed, skip (" + reason + "): " + (e && (e.message || e)));
      this._videoSilentActive = false;
      this._videoSilentReason = null;
      return;
    }
    this._silentLogV("info", "start (" + reason + "), " + width + "x" + height + "@" + fps +
      ", image=" + (cfg.video.image ? "custom" : "black"));
    if (cfg.video.image) {
      this._loadSilentImageYUV(cfg.video.image, width, height, session);
    } else {
      this._beginSilentVideoLoop(this._buildBlackYUV(width, height), width, height, session);
    }
  }

  /**
   * 停止视频静默帧并释放资源（幂等）。
   */
  stopSilentVideo(reason) {
    if (this.silentVideoTimerId != null) {
      clearInterval(this.silentVideoTimerId);
      this.silentVideoTimerId = null;
    }
    // 预编码复用资源：清捕获超时、缓存与中间帧
    if (this._silentCaptureTimer != null) {
      clearTimeout(this._silentCaptureTimer);
      this._silentCaptureTimer = null;
    }
    this._silentVideoCapturing = false;
    this._silentVideoCache = null;
    this._silentCacheFrameIdx = 0;
    this._silentCaptureFrames = [];
    this._silentCaptureCur = [];
    this._silentCaptureSawIdr = false;
    if (this._silentVideoYuvPtr != null) {
      try {
        this.wasmInstance && this.wasmInstance._free(this._silentVideoYuvPtr);
      } catch (e) {
        console.warn("[Silent][video] free yuv ptr failed:", e);
      }
      this._silentVideoYuvPtr = null;
    }
    // 递增会话号，丢弃尚未完成的异步图片加载
    this._silentVideoSession++;
    if (this._videoSilentActive) {
      this._silentLogV("info", "stop (" + (reason || "") + ")");
    }
    this._videoSilentActive = false;
    this._videoSilentReason = null;
  }

  // 真实视频掉线兜底：无存活视频轨道时切静默帧（幂等；音频呼叫/未开启静默时自动跳过）。
  _fallbackToSilentVideo(reason) {
    if (!this.silentConfig || !this.silentConfig.enable) return;
    if (!this._silentVideoRequired || this._videoSilentActive) return;
    const tracks = this.mediaStream && typeof this.mediaStream.getVideoTracks === "function"
      ? this.mediaStream.getVideoTracks() : [];
    const live = tracks.filter((t) => t.readyState === "live").length;
    if (live > 0) return; // 仍有可用摄像头，不降级
    this._silentLogV("warn", "camera lost (" + (reason || "device-lost") + "), fallback to silent video");
    tracks.forEach((t) => {
      try { t.stop(); } catch (e) {
        this._silentLogV("warn", "stop video track failed: " + (e && (e.message || e)));
      }
    });
    // canvas 抓帧回退不在此处清理：静默帧可能因 wasm 未就绪/编码器异常/内存分配失败而未真正启动，
    // 提前清理会让摄像头掉线后视频 RTP 完全中断；改由 _beginSilentVideoLoop 在静默循环真正启动时清理
    this.startSilentVideo(reason || "device-lost");
  }

  /** 构建纯黑 YUV420P 静态帧（RGB 全 0 → Y=16,U=V=128）。 */
  _buildBlackYUV(width, height) {
    return this.rgbToYUV(new Uint8Array(width * height * 4), width, height);
  }

  /** 加载配置的静默图片并转 YUV，失败/超时回退黑屏。 */
  _loadSilentImageYUV(src, width, height, session) {
    const guard = () => session === this._silentVideoSession && this._videoSilentActive;
    const black = () => this._beginSilentVideoLoop(this._buildBlackYUV(width, height), width, height, session);
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      this._silentLogV("warn", "image load timeout, fallback black");
      if (guard()) black();
    }, 3000);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!guard()) return;
      try {
        const canvas = (typeof OffscreenCanvas !== "undefined")
          ? new OffscreenCanvas(width, height)
          : Object.assign(document.createElement("canvas"), { width: width, height: height });
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, width, height);
        const data = ctx.getImageData(0, 0, width, height).data;
        this._beginSilentVideoLoop(this.rgbToYUV(data, width, height), width, height, session);
      } catch (e) {
        this._silentLogV("warn", "image draw failed, fallback black: " + e);
        black();
      }
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      this._silentLogV("warn", "image load failed, fallback black");
      if (guard()) black();
    };
    img.src = src;
  }

  /**
   * 将静态 YUV 帧写入 wasm 内存并按帧率循环发送。
   * 首段编码完成后缓存一个 GOP 的 RTP 包（1×IDR + N-1×P，N 固定为 SILENT_DEFAULT_GOP_FRAMES(30)），
   * 之后仅循环重发缓存并改写 seq/ts，避免每个 tick 重复跑 x264，也避免每秒重发完整 IDR 的带宽浪费；
   * 捕获超时内未集齐目标帧时回退为逐帧编码。
   */
  _beginSilentVideoLoop(yuvData, width, height, session) {
    if (session !== this._silentVideoSession || !this._videoSilentActive) return;
    if (this.silentVideoTimerId != null || !yuvData || !yuvData.length) return;
    const len = yuvData.length;
    const ptr = this.wasmInstance._malloc(len);
    if (!ptr) {
      // _malloc 失败返回 0，继续 HEAP8.set 会写坏 wasm 堆首地址；停止并允许后续重试
      this._silentLogV("warn", "malloc silent YUV buffer failed, skip silent video");
      this._videoSilentActive = false;
      this._videoSilentReason = null;
      return;
    }
    this.wasmInstance.HEAP8.set(yuvData, ptr);
    this._silentVideoYuvPtr = ptr;
    // 静默循环即将启动发送，此时才停掉 canvas 抓帧回退：否则冻结帧仍会经 _YUVToRTP 上送，与静默帧形成双路视频 RTP。
    // 放在分配成功之后，保证启动失败（如 malloc 失败）时保留回退继续送冻结帧。
    this._stopCanvasFallbackCapture();
    const fps = this.silentConfig.video.fps;
    const interval = Math.max(MIN_CAPTURE_INTERVAL_MS, Math.round(1000 / fps));
    // RTP 时间戳按墙钟基准推进（90kHz）：门控暂停/定时器被节流后恢复，ts 仍与真实时间对齐，
    // 避免对端把恢复帧判为“过期”；基准取当前 ts，保证跨 stop/start 单调连续。
    const tsBaseAt = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    const tsBase = this._videoFrameTs;
    // 进入首段捕获期：从首个 IDR 帧开始缓存一个 GOP（1×IDR + N-1×P）
    this._silentVideoCache = null;
    this._silentCacheFrameIdx = 0;
    this._silentVideoCapturing = true;
    this._silentCaptureFrames = [];
    this._silentCaptureCur = [];
    this._silentCaptureSawIdr = false;
    // 缓存目标帧数固定与真实视频编码 GOP 一致（wasm gop_size=30），不再支持配置，
    // N=30 时一个 GOP 为 0..29，仅首帧一个 IDR，循环重发即与真实视频保持相同的 IDR 间隔
    this._silentCaptureTargetFrames = SILENT_DEFAULT_GOP_FRAMES;
    // 捕获超时按目标帧数放宽：给够 N 帧编码时间 + 2 帧余量（@5fps 默认即 6.4s）
    const captureTimeoutMs = Math.max(3000, interval * (this._silentCaptureTargetFrames + 2));
    if (this._silentCaptureTimer != null) { clearTimeout(this._silentCaptureTimer); this._silentCaptureTimer = null; }
    // 捕获超时从首次真正编码开始计时：通道门控关闭期间不编码，避免误判为无 IDR 而放弃复用
    const armCaptureTimeout = () => {
      if (!this._silentVideoCapturing || this._silentCaptureTimer != null) return;
      this._silentCaptureTimer = setTimeout(() => {
        if (session !== this._silentVideoSession || !this._videoSilentActive) return;
        if (this._silentVideoCapturing) {
          this._silentVideoCapturing = false;
          this._silentCaptureFrames = [];
          this._silentCaptureCur = [];
          this._silentDbgV("cache fallback to live encode (capture timeout)");
        }
      }, captureTimeoutMs);
    };
    const tick = () => {
      if (!this._videoSilentActive || session !== this._silentVideoSession) return;
      if (!this._canSendSilent()) return; // 通道不可发时跳过编码，避免空占资源
      const tsNow = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      this._videoFrameTs = (tsBase + (tsNow - tsBaseAt) * 90) >>> 0;
      // 缓存就绪：每 tick 只重发一帧（整组循环），ts 每帧递增，保持与配置帧率一致的帧时序与码率
      const cache = this._silentVideoCache;
      if (cache && cache.length) {
        const frame = cache[this._silentCacheFrameIdx % cache.length];
        this._silentCacheFrameIdx = (this._silentCacheFrameIdx + 1) % cache.length;
        for (let i = 0; i < frame.length; i++) {
          const pkt = frame[i];
          this.handleRtpData(pkt.buffer, pkt.byteLength, 1);
        }
        return;
      }
      if (this._silentVideoYuvPtr == null) return;
      armCaptureTimeout();
      try {
        this.wasmInstance._YUVToRTP(this._silentVideoYuvPtr, len, this.ssrcVideo);
      } catch (e) {
        console.error("[Silent][video] YUVToRTP error:", e);
      }
    };
    // 先置定时器再发首帧：handleRtpData 以 silentVideoTimerId 判定静默循环是否真正运行
    this.silentVideoTimerId = setInterval(tick, interval);
    tick();
    this._silentDbgV("loop started, " + width + "x" + height + ", interval=" + interval +
      "ms, gop=" + this._silentCaptureTargetFrames + ", reason=" + this._videoSilentReason);
  }

  /** 判断 H264 RTP 包是否携带 IDR（单 NAL / STAP-A / FU-A 起片）。 */
  _isH264IdrPacket(u8) {
    if (!u8 || u8.byteLength < 13) return false;
    let off = 12 + (u8[0] & 0x0f) * 4; // 跳过 RTP 头与 CSRC
    if (u8[0] & 0x10) { // 扩展头
      if (off + 4 > u8.byteLength) return false;
      const extWords = (u8[off + 2] << 8) | u8[off + 3];
      off += 4 + extWords * 4;
    }
    if (off + 1 > u8.byteLength) return false;
    const type = u8[off] & 0x1f;
    if (type === 5) return true; // 单 NAL IDR
    if (type === 24) { // STAP-A
      let p = off + 1;
      while (p + 2 <= u8.byteLength) {
        const size = (u8[p] << 8) | u8[p + 1];
        p += 2;
        if (p + 1 > u8.byteLength) break;
        if ((u8[p] & 0x1f) === 5) return true;
        p += size;
      }
      return false;
    }
    if (type === 28 && off + 2 <= u8.byteLength) { // FU-A 起片且内层为 IDR
      return (u8[off + 1] & 0x80) !== 0 && ((u8[off + 1] & 0x1f) === 5);
    }
    return false;
  }

  /**
   * 判断 H264 RTP 包是否“仅包含 SEI”，可安全整包丢弃。
   * STAP-A 需聚合包内所有 NAL 均为 SEI 才返回 true
   * （避免连带丢弃 SPS/PPS）；FU-A 分片保守返回 false（避免只丢首片造成残缺 NAL）；
   * 携带 marker 位的帧尾包返回 false（避免 _captureSilentVideoPacket 丢失帧边界）。
   */
  _isH264SeiOnlyPacket(u8) {
    if (!u8 || u8.byteLength < 13) return false;
    if ((u8[1] & 0x80) !== 0) return false; // 帧尾 marker 包不丢
    let off = 12 + (u8[0] & 0x0f) * 4; // 跳过 RTP 头与 CSRC
    if (u8[0] & 0x10) { // 扩展头
      if (off + 4 > u8.byteLength) return false;
      const extWords = (u8[off + 2] << 8) | u8[off + 3];
      off += 4 + extWords * 4;
    }
    if (off + 1 > u8.byteLength) return false;
    const type = u8[off] & 0x1f;
    if (type === 6) return true; // 单 NAL SEI
    if (type === 24) { // STAP-A：聚合包内所有 NAL 均为 SEI 才丢
      let p = off + 1;
      let hasNal = false;
      while (p + 2 <= u8.byteLength) {
        const size = (u8[p] << 8) | u8[p + 1];
        p += 2;
        if (p + 1 > u8.byteLength) break;
        hasNal = true;
        if ((u8[p] & 0x1f) !== 6) return false;
        p += size;
      }
      return hasNal;
    }
    // FU-A（28）分片：保守不整包丢弃，交由上层正常转发
    return false;
  }

  /** 首段编码期按帧捕获静默帧 RTP 包；从首个 IDR 帧起缓存 targetFrames 帧后切换为复用。 */
  _captureSilentVideoPacket(u8) {
    if (!this._silentVideoCapturing || !u8 || u8.byteLength < 12) return;
    this._silentCaptureCur.push(u8);
    if ((u8[1] & 0x80) === 0) return; // 非帧尾（marker 未置位）
    const frame = this._silentCaptureCur;
    this._silentCaptureCur = [];
    const hasIdr = frame.some((p) => this._isH264IdrPacket(p));
    if (!this._silentCaptureSawIdr) {
      if (!hasIdr) return; // 丢弃 IDR 之前的帧（可能参考真实摄像头画面）
      this._silentCaptureSawIdr = true;
    }
    this._silentCaptureFrames.push(frame);
    if (this._silentCaptureFrames.length < this._silentCaptureTargetFrames) return;
    const frames = this._silentCaptureFrames;
    let packets = 0;
    let bytes = 0;
    for (let i = 0; i < frames.length; i++) {
      for (let j = 0; j < frames[i].length; j++) {
        packets++;
        bytes += frames[i][j].byteLength;
      }
    }
    this._silentVideoCache = frames;
    this._silentCacheFrameIdx = 0;
    this._silentVideoCapturing = false;
    this._silentCaptureFrames = [];
    if (this._silentCaptureTimer != null) {
      clearTimeout(this._silentCaptureTimer);
      this._silentCaptureTimer = null;
    }
    // 缓存建立后不再需要 YUV 源；释放以降低内存占用（stop 时判空）
    if (this._silentVideoYuvPtr != null) {
      try {
        this.wasmInstance && this.wasmInstance._free(this._silentVideoYuvPtr);
      } catch (e) {
        console.warn("[Silent][video] free yuv after cache failed:", e);
      }
      this._silentVideoYuvPtr = null;
    }
    this._silentDbgV("cache built, frames=" + frames.length + ", packets=" + packets + ", bytes=" + bytes);
  }

  _silentLogV(level, msg) {
    this._silentLogWithPrefix("[Silent][video]", level, msg);
  }

  _silentDbgV(msg) {
    console.log("[SilentDbg][video] " + msg);
  }
  
  encqueue_update(duration, encqueue_aggregate) {
    encqueue_aggregate.all.push(duration);
    encqueue_aggregate.min = Math.min(encqueue_aggregate.min, duration);
    encqueue_aggregate.max = Math.max(encqueue_aggregate.max, duration);
    encqueue_aggregate.sum += duration;
  }
  
  enc_report(enc_aggregate, enc_time) {
    enc_aggregate.all.sort((a, b) =>  {
      return (100000 * (a.timestamp - b.timestamp) + a.output - b.output);
    });
    const len = enc_aggregate.all.length;
    if (len < 2) return;
    for (let i = 1; i < len ; i++ ) {
      if ((enc_aggregate.all[i].output == 1) && (enc_aggregate.all[i-1].output == 0) && (enc_aggregate.all[i].timestamp == enc_aggregate.all[i-1].timestamp)) {
        const timestamp = enc_aggregate.all[i].timestamp;
        const enc_delay = enc_aggregate.all[i].time - enc_aggregate.all[i-1].time;
        const data = [timestamp, enc_delay];
        enc_time.all.push(data);
        enc_time.min = Math.min(enc_time.min, enc_delay);
        enc_time.max = Math.max(enc_time.max, enc_delay);
        enc_time.sum += enc_delay;
      }
    }
    const avg = enc_time.sum / enc_time.all.length;
    //self.postMessage({text: 'Encode Time Data dump: ' + JSON.stringify(enc_time.all)});
    return {
       count: enc_time.all.length,
       min: enc_time.min,
       avg: avg,
       max: enc_time.max
    };
  }

  encqueue_report(encqueue_aggregate) {
    encqueue_aggregate.all.sort();
    const len = encqueue_aggregate.all.length;
    const half = len >> 1;
    const f = (len + 1) >> 2;
    const t = (3 * (len + 1)) >> 2;
    const alpha1 = (len + 1)/4 - Math.trunc((len + 1)/4);
    const alpha3 = (3 * (len + 1)/4) - Math.trunc(3 * (len + 1)/4);
    const fquart = encqueue_aggregate.all[f] + alpha1 * (encqueue_aggregate.all[f + 1] - encqueue_aggregate.all[f]);
    const tquart = encqueue_aggregate.all[t] + alpha3 * (encqueue_aggregate.all[t + 1] - encqueue_aggregate.all[t]);
    const median = len % 2 === 1 ? encqueue_aggregate.all[len >> 1] : (encqueue_aggregate.all[half - 1] + encqueue_aggregate.all[half]) / 2;
    return {
       count: len,
       min: encqueue_aggregate.min,
       fquart: fquart,
       avg: encqueue_aggregate.sum / len,
       median: median,
       tquart: tquart,
       max: encqueue_aggregate.max,
    };
  }

  async #initLoader() {
    console.log('[init_debug] ',VideoCapture.MESSAGES[this.lang].LOADING_WASM,' start, time:\t', Date.now());
    this.showTips(VideoCapture.MESSAGES[this.lang].LOADING_WASM, 1000, "info");
    let wasmInstance;
    if (window[MSP_GLOBAL.wasmInstance]) {
      wasmInstance = window[MSP_GLOBAL.wasmInstance];
    } else {
      wasmInstance = await loadWasm();
    }
    const tip = wasmInstance ? "LOADING_WASM_SUCCESS" : "LOADING_WASM_FAILED";
    this.showTips(VideoCapture.MESSAGES[this.lang][tip], 1000, "success");
    this.wasmLoadingStatus = false;
    this.wasmInstance = wasmInstance;
    console.log('[init_debug] ',VideoCapture.MESSAGES[this.lang].LOADING_WASM,' over, time:\t', Date.now());
  }

  initDebugH264AndPcm({ videoDebug = true, audioDebug = true }) {
    const isDebug =
      this.debugH264AndPcm.debug && this.debugH264AndPcm.containerBox;
    if (!isDebug) return;
    // 初始化视频H264播放器
    this.mymspPlayer = new MspPlayer({
      containerBox: this.debugH264AndPcm.containerBox,
      showControls: true, // 传入参数决定是否显示播放控制栏
      rtpConfig: { cid: 1 },
      videoFormat: "h264", // h264 或 h265，目前仅支持这两个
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
    setTimeout(() => {
      this.mymspPlayer.mount();
    }, 10);
  }

  checkEnvironment(CheckHttps = false) {
    console.log('[init_debug] checkEnvironment start, time:\t', Date.now());
    this.showTips(
      VideoCapture.MESSAGES[this.lang].CHECK_ENVIRONMENT,
      500,
      "info"
    );
    // 检查是否支持 getUserMedia
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.showTips(
        VideoCapture.MESSAGES[this.lang].CHECK_ENVIRONMENT_FAILED,
        1500,
        "error"
      );
      this.handleError("BROWSER_NOT_SUPPORT");
      return false;
    }

    // 检查是否是 HTTPS 环境
    // if (
    //   CheckHttps &&
    //   window.location.protocol !== "https:" &&
    //   window.location.hostname !== "localhost"
    // ) {
    //   this.showTips(
    //     VideoCapture.MESSAGES[this.lang].CHECK_ENVIRONMENT_FAILED,
    //     3000,
    //     "error"
    //   );
    //   this.handleError("HTTPS_REQUIRED");
    //   return false;
    // }
    this.showTips(
      VideoCapture.MESSAGES[this.lang].CHECK_ENVIRONMENT_OK,
      2000,
      "success"
    );

    console.log('[init_debug] checkEnvironment over, time:\t', Date.now());
    return true;
  }

  /**
   * 接收W  ASM返回的RTP数据回调函数
   * @param {Number} start 起始位置
   * @param {Number} length 长度
   * @param {string} cid cid
   */
  handleRtpData(start, length, type = 0) {
    let u8s = null;
    let rtpStream = null;
    switch(type){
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
    if(2 < length && (rtpStream[1]&0x80) > 0){
      this.picCacheSize++;
      // console.log('[videoCapture] send rtp, time:\t', Date.now(), '\t, pic.totalnum:\t', this.picTotalNums, ', picCacheSize:\t', this.picCacheSize, '\t, length:\t', length, '\t', rtpStream[1]);
    }
    
    // RTP 载荷类型：低 7 位（忽略 marker 位）。音频 AMR=114/PCMA=8/PCMU=0，视频 H264=102
    const payloadType = rtpStream && rtpStream.byteLength >= 2 ? (rtpStream[1] & 0x7f) : -1;
    const isVideoRtp = payloadType === RTP_PAYLOAD_TYPE_H264;

    if (this.debugH264AndPcm.rtpARMDataChunks && !isVideoRtp)
      this.audioOutputFormat == 114
        ? this.rtpARMDataChunks.push(rtpStream.slice(13))
        : this.rtpARMDataChunks.push(rtpStream.slice(12));
    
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
    } else if (rtpStream && rtpStream.byteLength >= 12 && isVideoRtp &&
        this._videoSilentActive && this.silentVideoTimerId !== null) {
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
    this.onData(rtpStream);
    // 首段编码期捕获静默帧 RTP 包，供后续循环复用（仅捕获期生效）
    if (isVideoRtp && this._videoSilentActive) this._captureSilentVideoPacket(rtpStream);
    // 本地DEMO调试
    const isDebug =
      this.debugH264AndPcm.debug && this.debugH264AndPcm.containerBox;
    if (isDebug) this.mymspPlayer?.play(rtpStream);
  }

  
  setVideoWorker(value) {
    this.videoWorker = value;      
    if (this.videoWorker) {
      console.log("setVideoWorker success");  
      this.videoWorker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.INIT_CAMERA_VIDEO_ENCODER, frameWidth : this.frameWidth, frameHeight : this.frameHeight, encodeFrameRate : this.encodeFrameRate });
    }
  }

  async init({
    video = true,
    audio = true,
    videoConstraints = {},
    facingMode = "user",
    // 业务是否需要视频流：为 true 且无摄像头时才发送静默帧（阶段二）
    silentVideo = false,
  } = {}) {
    console.log('[init_debug] VideoCapture.init() start, time:\t', Date.now());
    // 预览容器可能在本对象创建之后才挂载，这里再设置一次，确保采集到首帧前为黑色窗口
    this.setLocalPreviewBlack();
    if (!this.ifEnvironmentOk) return;
    // 重新初始化前清理上一轮静默保活，避免重复流/资源泄漏
    this.stopSilentAudio("reinit");
    // 视频：重复 init/start（如 3003 重入）时若静默帧已激活且本次仍需要、且尺寸不变，
    // 保留现有循环；否则 stop→start 会重新编码，导致初始 IDR 重复发送（同 ts、seq 连续）。
    const reqW = (typeof videoConstraints.width === "number"
      ? videoConstraints.width
      : (videoConstraints.width && videoConstraints.width.ideal)) || 1280;
    const reqH = (typeof videoConstraints.height === "number"
      ? videoConstraints.height
      : (videoConstraints.height && videoConstraints.height.ideal)) || 720;
    const keepSilentVideo = !!silentVideo && this._videoSilentActive &&
      reqW === this.frameWidth && reqH === this.frameHeight;
    if (!keepSilentVideo) {
      this.stopSilentVideo("reinit");
    }
    this._silentVideoRequired = !!silentVideo;
    this.showTips(
      VideoCapture.MESSAGES[this.lang].CHECK_PERMISSION,
      1500,
      "success"
    );

    // 是否本地调试H264和PCM
    if (this.debugH264AndPcm.debug && this.debugH264AndPcm.containerBox) {
      this.initDebugH264AndPcm({
        videoDebug: video,
        audioDebug: audio,
      });
    }

    // 加载wasm 与 getUserMedia 并行：串行时冷启动 2.2s(wasm)+1.5s(设备枚举)叠加
    console.log('[init_debug] VideoCapture.init, initLoader() start, time:\t', Date.now());
    const wasmLoaderPromise = this.#initLoader();
    const constraints = {
      video: video
        ? {
          facingMode,
          width: videoConstraints.width || { ideal: 1280 },
          height: videoConstraints.height || { ideal: 720 },
          frameRate: videoConstraints.frameRate || { ideal: 25 },
          ...videoConstraints
        }
        : false,
      audio: audio
        ? {
          echoCancellation: true,
          noiseSuppression: true,
          deviceId: this.microphoneDeviceId
            ? { exact: this.microphoneDeviceId }
            : undefined,
          ...audio,
        }
        : false,
    };
    console.log("constraints", constraints);

    try {
      console.log('[init_debug] VideoCapture.init, navigator.mediaDevices.getUserMedia() load start, time:\t', Date.now());
      const userMediaPromise = this._acquireMediaStream(constraints, video !== false, audio !== false);
      // 两路并行后统一 await
      const [_, mediaStream] = await Promise.all([wasmLoaderPromise, userMediaPromise]);
      if (!this.wasmInstance) {
        this.handleError("LOADING_WASM_FAILED");
        return false;
      }
      this.mediaStream = mediaStream;
      this._bindMediaTrackGuard(mediaStream);
      console.log('[init_debug] VideoCapture.init, navigator.mediaDevices.getUserMedia() load end, time:\t', Date.now());

      this.frameWidth =
        (typeof videoConstraints.width === "number"
          ? videoConstraints.width
          : (videoConstraints.width && videoConstraints.width.ideal)) || 1280;
      this.frameHeight =
        (typeof videoConstraints.height === "number"
          ? videoConstraints.height
          : (videoConstraints.height && videoConstraints.height.ideal)) || 720;
      this.encodeFrameRate =
        (typeof videoConstraints.frameRate === "number"
          ? videoConstraints.frameRate
          : (videoConstraints.frameRate && videoConstraints.frameRate.ideal)) || 25;
      const callbackPtrRtp = this.wasmInstance.addFunction(
        this.handleRtpData,
        "vii"
      );
      // 重复 init 时先释放上一轮回调槽位，避免 wasm 函数表项累积
      if (this._rtpCbPtr !== null && this._rtpCbOwner === this.wasmInstance &&
          this._rtpCbPtr !== callbackPtrRtp &&
          typeof this.wasmInstance.removeFunction === "function") {
        try { this.wasmInstance.removeFunction(this._rtpCbPtr); } catch (e) { /* ignore */ }
      }
      this._rtpCbPtr = callbackPtrRtp;
      this._rtpCbOwner = this.wasmInstance;
      this.wasmInstance._InitEncoder(
        callbackPtrRtp,
        this.frameWidth,
        this.frameHeight,
        this.encodeFrameRate
      );
      this._encoderFrameWidth = this.frameWidth;
      this._encoderFrameHeight = this.frameHeight;
      console.log('[init_debug] VideoCapture.init, initLoader() end, time:\t', Date.now());
      if (this.ifShowConverterYUVBox) {
        this.canvas.width = this.frameWidth;
        this.canvas.height = this.frameHeight;
      }

      // 处理预览逻辑
      if (this.preview && this.previewElement) {
        this.previewElement = getDomElement(this.previewElement);
        this.setupPreview();
      }

      this.handleSuccess("INIT_SUCCESS");
      console.log('[init_debug] VideoCapture.init() end, time:\t', Date.now());
      return true;
    } catch (error) {
      this.handleMediaError(error);
      console.log('[init_debug] VideoCapture.init() end, get exception, time:\t', Date.now());
      return false;
    }
  }

  /**
   * 获取媒体流：音视频任一设备缺失时不再整体失败，尽量保留可用的一路；
   * 均不可用时返回空 MediaStream，由 start() 触发静默保活。
   * 权限类错误不降级，直接抛出交由 onError 处理。
   */
  async _acquireMediaStream(constraints, wantVideo, wantAudio) {
    const gUM = (c) => navigator.mediaDevices.getUserMedia(c);
    if (!wantVideo && !wantAudio) {
      this._silentLog("info", "no media requested, use empty stream");
      return new MediaStream();
    }
    try {
      return await gUM(constraints);
    } catch (error) {
      if (!isDeviceUnavailableError(error)) {
        throw error;
      }
      this._silentLog("warn", "getUserMedia failed(" + error.name + "), fallback per-media");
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
    this._silentLog("warn", "no available media device, use empty stream");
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
    element.style.backgroundColor = "#000";
  }

  setupPreview() {
    if (!this.videoConfLocalWindow) {
        // 隐藏预览窗口
        if (this.previewElement instanceof HTMLElement) {
          this.previewElement.style.display = 'none';
        }
        return;
      }
    if (!this.mediaStream || !(this.previewElement instanceof HTMLElement))
      return;

    const UUID = uuidv4();
    const previewElementUUID = `media-capture-${UUID}`;
    this.previewElementUUID = previewElementUUID;
    // 创建video元素
    this.videoElement = document.createElement("video");
    this.videoElement.setAttribute("id", previewElementUUID);
    this.videoElement.style.width = "100%";
    this.videoElement.style.height = "100%";
    this.videoElement.style.objectFit = "cover";
    this.videoElement.style.backgroundColor = "#000"; // 首帧到达前保持黑色窗口
    this.videoElement.style.display = "block";
    this.videoElement.autoplay = true;
    this.videoElement.playsInline = true;
    this.videoElement.muted = true;

    // 清空预览容器
    while (this.previewElement.firstChild) {
      this.previewElement.removeChild(this.previewElement.firstChild);
    }
    
    // 设置本地摄像头小窗口背景的颜色
    this.previewElement.style.backgroundColor = "#000"; // 黑色背景

    // 添加video元素到容器
    this.previewElement.appendChild(this.videoElement);

    // 设置视频流
    this.videoElement.srcObject = this.mediaStream;
  }

  async start() {
    if (!this.mediaStream) {
      this.handleError("STREAM_NOT_INITIALIZED");
      return;
    }
    this.showTips(
      VideoCapture.MESSAGES[this.lang].START_RECORDING,
      2000,
      "success"
    );

    try {
      // 处理音频流
      if (this.mediaStream.getAudioTracks().length > 0) {
        this.processAudioStream();
      } else {
        // 无可用麦克风：启动静默音保活（enable 关闭或权限被拒时自动跳过）
        this.startSilentAudio("no-device");
      }
      // 采集视频流      
      if (this.mediaStream.getVideoTracks().length > 0) {//视频轨道不为空
        await this.processVideoStream();
      } else {
        // 无可用摄像头且业务需要视频：发送静默帧保活（enable 关闭或业务无需视频时自动跳过）
        this.startSilentVideo("no-device");
      }
    } catch (error) {
      this.handleError("UNKNOWN_ERROR", error);
    }
    console.log('[init_debug] VideoCapture start() hander over, time:\t', Date.now());
  }
  
  HardEncodeVideoStream(config) {
    return new TransformStream({       
      enc_update : this.enc_update,
      encqueue_update : this.encqueue_update,
      enc_aggregate : this.enc_aggregate, 
      enc_time : this.enc_time,
      encqueue_aggregate : this.encqueue_aggregate,
      videoEncoder : this.videoEncoder,
      async start(controller) {
        this.frameCounter = 0;
        this.seqNo = 0;
        this.keyframeIndex = 0;
        this.deltaframeIndex = 0;
        this.pending_outputs = 0;
        this.encoder = this.videoEncoder = new VideoEncoder({
          output: (chunk, cfg) => {
            if (cfg.decoderConfig) {
              cfg.decoderConfig.hardwareAcceleration = config.decHwAcceleration;
              cfg.decoderConfig.optimizeForLatency = (config.latencyMode == "realtime");
              const decoderConfig = JSON.stringify(cfg.decoderConfig);
              console.log({text: 'Configuration: ' + decoderConfig});
              const configChunk =
              {
                 type: "config",
                 seqNo: this.seqNo,
                 keyframeIndex: this.keyframeIndex,
                 deltaframeIndex: this.deltaframeIndex,
                 timestamp: 0,
                 pt: 0,
                 config: decoderConfig
              };
              controller.enqueue(configChunk);
            }
            if (chunk.type != 'config'){
             const after = performance.now();
             this.enc_update(this.enc_aggregate, {output: 1, timestamp: chunk.timestamp, time: after});
            }
            chunk.temporalLayerId = 0;
            if (cfg.svc) {
              chunk.temporalLayerId = cfg.svc.temporalLayerId;
            }
            this.seqNo++;
            if (chunk.type == 'key') {
              this.keyframeIndex++;
              this.deltaframeIndex = 0;
            } else {
              this.deltaframeIndex++;
            }
            this.pending_outputs--;
            chunk.seqNo = this.seqNo;
            chunk.keyframeIndex = this.keyframeIndex;
            chunk.deltaframeIndex = this.deltaframeIndex;
            controller.enqueue(chunk);
          },
          error: (e) => {
           console.log({severity: 'fatal', text: `Encoder error: ${e.message}`});
          }
        });
        try {
            console.log('VideoEncoder.isConfigSupported:', config);
            const encoderSupport = await VideoEncoder.isConfigSupported(config);
            if (encoderSupport.supported) {
             console.log('VideoEncoder.configure:', encoderSupport.config);
              this.encoder.configure(encoderSupport.config);
              console.log({text: 'Encoder successfully configured:\n' + JSON.stringify(encoderSupport.config)});
            } else {
             console.log({severity: 'fatal', text: 'Config not supported:\n' + JSON.stringify(encoderSupport.config)});
            }
        } catch (e) {
         console.log({severity: 'fatal', text: `Configuration error: ${e.message}`});
        }
      },
      transform(frame, controller) {
        if (this.pending_outputs <= 30) {
          this.pending_outputs++;
          const insert_keyframe = (this.frameCounter % config.keyInterval) == 0;
          this.frameCounter++;
          try {
            if (this.encoder.state == "configured") {
              const queue = this.encoder.encodeQueueSize;
              this.encqueue_update(queue, this.encqueue_aggregate);
              const before = performance.now();
              this.enc_update(this.enc_aggregate, {output: 0, timestamp: frame.timestamp, time: before});
              this.encoder.encode(frame, { keyFrame: insert_keyframe });
            }
          } catch(e) {
           console.log({severity: 'fatal', text: 'Encoder Error: ' + e.message});
          }
        }
        frame.close();
      }
    });
  }
   
  SoftEncodeVideoStream(config) {
    return new TransformStream({       
      rgbToYUV : this.rgbToYUV,  
      showConverterYUV : this.showConverterYUV,
      addFrame : this.addFrame,
      handleError : this.handleError,
      picCacheSize : this.picCacheSize, 
      picTotalNums : this.picTotalNums, 
      ifShowConverterYUVBox : this.ifShowConverterYUVBox,
      wasmInstance : null, //this.wasmInstance
      ssrcVideo : this.ssrcVideo,
      debugH264AndPcm : this.debugH264AndPcm,
      frameWidth : this.frameWidth,
      frameHeight : this.frameHeight,
      encodeFrameRate : this.encodeFrameRate,
      
      async start(controller) {
        // *********__start__**** 如何wasm可以把音频数据的回调函数与视频数据的回调函数分开，这个就可以不再重复创建，复用VideoCapture对象里面的wasm对象就可以了。 ******** //
        let wasmInstance;
        if (window[MSP_GLOBAL.wasmInstance]) {
          wasmInstance = window[MSP_GLOBAL.wasmInstance];
        } else {
          wasmInstance = await loadWasm();
        }
        if (!wasmInstance) {
          console.log('SoftEncodeVideoStream create wasmInstance failure, time:\t', Date.now()); 
          return;
        }
        this.wasmInstance = wasmInstance;
        // *********__end__**** 如何wasm可以把音频数据的回调函数与视频数据的回调函数分开，这个就可以不再重复创建，复用VideoCapture对象里面的wasm对象就可以了。 ******** //
        this.handleRtpData = (data, length) => {       
          let u8s = this.wasmInstance.HEAP8.subarray(data, data + length);
          let rtpStream = new Uint8Array(u8s);
          if(2 < length && (rtpStream[1]&0x80) > 0){
            this.picCacheSize++;
            // console.log('[SoftEncodeVideoStream] send rtp, time:\t', Date.now(), '\t, pic.totalnum:\t', this.picTotalNums, ', picCacheSize:\t', this.picCacheSize, '\t, length:\t', length, '\t', rtpStream[1]);
          }
          controller.enqueue(rtpStream);
        };
        const callbackPtrRtp = this.wasmInstance.addFunction(
          this.handleRtpData,
          "vii"
        );
        this.wasmInstance._InitEncoder(
          callbackPtrRtp,
          this.frameWidth,
          this.frameHeight,
          this.encodeFrameRate
        );
        this._encoderFrameWidth = this.frameWidth;
        this._encoderFrameHeight = this.frameHeight;
        console.log('SoftEncodeVideoStream start() leave, time:\t', Date.now());
      },
      async transform(frame, controller) {
        try {
          if (!this.wasmInstance) {
            if (frame) frame.close();
            return;
          }
          // console.log('[SoftEncodeVideoStream] transform, time:\t', Date.now(), '\t, pic.totalnum:\t', this.picTotalNums++, ', picCacheSize:\t', this.picCacheSize);          
          // YUV 转换路径          
          const canvas = new OffscreenCanvas(
            frame.displayWidth,
            frame.displayHeight
          );
          const ctx = canvas.getContext("2d");
          ctx.drawImage(frame, 0, 0);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);  
          const yuvData = this.rgbToYUV(imageData.data, canvas.width, canvas.height);
          
          // 如果需要显示转换后的 YUV 数据
          if (this.ifShowConverterYUVBox) {
            this.showConverterYUV(yuvData);
          }
          if (yuvData) {
            const yuvDataPtr = this.wasmInstance._malloc(yuvData.length);
            this.wasmInstance.HEAP8.set(yuvData, yuvDataPtr);
            this.wasmInstance._YUVToRTP(
              yuvDataPtr,
              yuvData.length,
              this.ssrcVideo
            );
            this.wasmInstance._free(yuvDataPtr);
            if (this.debugH264AndPcm.downloadPCMAndH265) this.addFrame(yuvData);
          }
          frame.close();
        } catch (error) {
          frame.close();
          this.handleError("[fatal] SoftEncodeVideoStream transform get error:", error);
        }
      }
    });
  }

  /**
   * 暂停或恢复音频捕获
   * @param {Number} status - 0: 暂停, 1: 恢复
   */
  pauseAudio(status = 0) {
    if (status === 0) {
      this.showTips(
        VideoCapture.MESSAGES[this.lang].PAUSE_RECORDING,
        1000,
        'info'
      );
      // 采集初始化为异步（init 后置），窗口期内 recorder 可能尚未创建
      if (this.recorder) {
        this.recorder.pause();
      }
      // 暂停采集时用静默音占位，避免对端判定无流
      this.startSilentAudio("paused");
    }
    if (status === 1) {
      // 仅关闭因暂停启动的静默音；无设备/掉线保活需持续运行
      if (this._audioSilentReason === "paused") {
        const audioTracks = this.mediaStream && typeof this.mediaStream.getAudioTracks === "function"
          ? this.mediaStream.getAudioTracks() : [];
        const liveAudio = audioTracks.filter((t) => t.readyState === "live").length;
        if (liveAudio > 0) {
          this.stopSilentAudio("resumed");
        } else {
          // 暂停期间麦克风已掉线：保留静默音转为掉线保活，避免取消静音后上行断流
          this._audioSilentReason = "device-lost";
          this._silentLog("warn", "resume but no live mic, keep silent keepalive");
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
        this.showTips(
          VideoCapture.MESSAGES[this.lang].PAUSE_RECORDING,
          500,
          "info"
        );
        track.enabled = false; // 暂停视频
      } else if (status === 1) {
        track.enabled = true; // 恢复视频
      }
    });

    // 如果有本地预览，同步更新预览状态
    if (hiddenPreview && this.videoElement) {
      if (status === 0) {
        this.videoElement.style.display = "none";
      } else {
        this.videoElement.style.display = "block";
      }
    }
  }
  
  createRtpPacket(h264Chunk, sequenceNumber, timestamp, ssrc) {
    if (0 < h264Chunk.byteLength) {      
    } else return null;
    const rtpHeader = new ArrayBuffer(12);
    const headerView = new DataView(rtpHeader);
  
    // RTP 头部字段（H.264 的 PT 通常为 96）
    headerView.setUint8(0, 0x80); // V=2, P=0, X=0, CC=0
    headerView.setUint8(1, 0xE6); // M=1, PT=102 (动态负载类型)
    headerView.setUint16(2, sequenceNumber, false); // 序列号
    headerView.setUint32(4, timestamp, false);      // 时间戳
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
   * 处理视频流
   * @async
   * @description
   *  - 如果 dataFormat === H264, 配置 H.264 编码器
   *  - 如果 dataFormat === YUV,  将视频帧转换为 YUV
   *  - 如果 renderConverterYUV,  在 canvas 上显示转换后的 YUV
   *  - 使用 wasm 将 YUV 转换为 RTP
   * @throws {Error} VIDEO_PROCESSING_ERROR - 处理视频帧时出错
   */
  async processVideoStream() {
    // 真实视频可用：先停止静默帧，避免静默流与真实流并存
    this.stopSilentVideo("real-device");
    console.log('[processVideoStream] entry, time:\t', Date.now());
    const videoTrack = this.mediaStream.getVideoTracks()[0];
    // Firefox 等不支持 MediaStreamTrackProcessor / VideoEncoder 的浏览器：
    // 回退到隐藏 video + 定时抓帧 + wasm 软编码（RGB->YUV->_YUVToRTP）
    if (typeof MediaStreamTrackProcessor === 'undefined') {
      console.warn('[processVideoStream] MediaStreamTrackProcessor not supported, fallback to canvas capture + wasm soft encode.');
      return this.processVideoStreamByCanvas();
    }
    // 浏览器支持 MSTP 但不支持 VideoEncoder 时，H264 硬编码降级为 wasm 软编码
    if (this.dataFormat === VideoCapture.COVERT_DATA_FORMAT.H264
        && !('VideoEncoder' in window)) {
      console.warn('[processVideoStream] VideoEncoder not supported, fallback to wasm soft encode (YUV).');
      this.dataFormat = VideoCapture.COVERT_DATA_FORMAT.YUV;
    }
    // dataFormat 非法（如页面未写入 encodeType 导致 null）时按浏览器能力兜底；
    // 否则下面 H264/YUV 两条分支都不会进入，导致完全不编码、对端看不到画面
    if (this.dataFormat !== VideoCapture.COVERT_DATA_FORMAT.H264
        && this.dataFormat !== VideoCapture.COVERT_DATA_FORMAT.YUV) {
      this.dataFormat = ('VideoEncoder' in window)
        ? VideoCapture.COVERT_DATA_FORMAT.H264
        : VideoCapture.COVERT_DATA_FORMAT.YUV;
      console.warn('[processVideoStream] invalid dataFormat, fallback to', this.dataFormat);
    }
    const trackProcessor = new MediaStreamTrackProcessor({ track: videoTrack });
    this.inputVideoStream = trackProcessor.readable;

    // 获取视频设置
    const settings = videoTrack.getSettings();

    // 根据 dataFormat 初始化不同的编码器
    if (this.dataFormat === VideoCapture.COVERT_DATA_FORMAT.H264) {//硬编码
      const config = {
        codec: "avc1.640028",//L1T1: 42002A    L3T3: 640032 High Profile Level 4.0 :640028
        width: settings.width,
        height: settings.height,
        alpha: "discard",
        avc: {
            "format": "annexb"
        },
        bitrate: "2000000", //比特率 2M bps
        bitrateMode: "variable",//constant: 严格保持比特率稳定，画质可能波动 variable: 根据画面复杂度动态分配比特率，画质更稳定
        decHwAcceleration: "prefer-hardware",
        framerate: 25,//每秒25帧
        // hardwareAcceleration: "prefer-hardware",
        keyInterval: "50",  //每50帧一次关键帧
        latencyMode: "realtime",//quality: 质量优先     realtime: 实时性、速度优先
        pt: 102,
        ssrc: this.ssrcVideo
      };
      
      // 创建视频流 硬编码处理流程
      try {
        const encoderSupport = await VideoEncoder.isConfigSupported(config);
        if (!encoderSupport.supported) {
            console.warn('不支持的分辨率，自动降低分辨率, 原始分辨率:', settings.width, 'x', settings.height );
            config.width = Math.min(settings.width, 640);
            config.height = Math.min(settings.height, 480);
            console.warn('自动降低分辨率结束, 分辨率:', config.width, 'x', config.height);
            config.bitrate = "250000"; //比特率 250kbps
            config.decHwAcceleration = "prefer-software";
            config.codec = "avc1.42001E";
            config.framerate = 15;
        }
        console.log('inputVideoStream pipeThrough by HardEncodeVideoStream start.');
        await this.inputVideoStream
          .pipeThrough(this.HardEncodeVideoStream(config))
          .pipeTo(this.outputHardEncodeVideoStream);
          console.log('inputVideoStream pipeThrough by HardEncodeVideoStream success.');
      } catch (e) {
        console.error('inputVideoStream pipeThrough by HardEncodeVideoStream get fatal, error:', `${e.message}`);
      }
    } else if (this.dataFormat === VideoCapture.COVERT_DATA_FORMAT.YUV) {      
      const config = {};
      // 创建视频流 软编码处理流程
      try {
        console.log('inputVideoStream pipeThrough by SoftEncodeVideoStream start.');
        await this.inputVideoStream
          .pipeThrough(this.SoftEncodeVideoStream(config))
          .pipeTo(this.outputSoftEncodeVideoStream);
          console.log('inputVideoStream pipeThrough by SoftEncodeVideoStream success.');
      } catch (e) {
        console.error('inputVideoStream pipeThrough by SoftEncodeVideoStream get fatal, error:', `${e.message}`);
      }
    }
    console.log('[processVideoStream] leave, time:\t', Date.now());
  }

  /**
   * 无 MediaStreamTrackProcessor 浏览器（如 Firefox）的视频采集回退：
   * 隐藏 video 元素播放 mediaStream，定时抓帧到 canvas，
   * RGB->YUV 后交给 wasm 软编码（_YUVToRTP），输出 RTP 走 onData。
   */
  async processVideoStreamByCanvas() {
    const wasmInstance =
      this.wasmInstance ||
      window[MSP_GLOBAL.wasmInstance] ||
      (await loadWasm());
    if (!wasmInstance) {
      console.error('[processVideoStreamByCanvas] wasm instance unavailable, fallback encode failed.');
      this.handleError('LOADING_WASM_FAILED');
      return;
    }
    this.wasmInstance = wasmInstance;
    // 重入保护：先释放上一轮 canvas 回退的定时器/DOM/函数表槽位，避免旧定时器继续向同一编码器喂帧
    this._stopCanvasFallbackCapture();
    const videoTrack = this.mediaStream.getVideoTracks()[0];
    const settings = videoTrack.getSettings();
    let frameWidth = settings.width || this.frameWidth || 1280;
    let frameHeight = settings.height || this.frameHeight || 720;
    // 软编回退路径主线程开销大（drawImage+getImageData+rgbToYUV 逐像素），
    // 采集分辨率超过 640x480 时钳制（与硬编回退降分辨率同策略），降低主线程负担
    if (frameWidth > 640 || frameHeight > 480) {
      frameWidth = Math.min(frameWidth, 640);
      frameHeight = Math.min(frameHeight, 480);
      console.warn('[processVideoStreamByCanvas] soft encode fallback: clamp capture size to',
        frameWidth, 'x', frameHeight, ' (same policy as hard encode fallback), reduce main-thread cost');
    }
    // 采集帧率固定用编码帧率：wasm 的 RTP 时间戳按固定帧率递增，采集变慢会使视频时间轴快于实际，影响音视频同步
    const encodeFps = this.encodeFrameRate || DEFAULT_ENCODE_FPS;
    const intervalMs = Math.max(MIN_CAPTURE_INTERVAL_MS, Math.round(1000 / encodeFps));

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.style.display = 'none';
    video.srcObject = new MediaStream([videoTrack]);
    document.body.appendChild(video);
    this.fallbackVideoEl = video;

    const canvas = document.createElement('canvas');
    canvas.width = frameWidth;
    canvas.height = frameHeight;
    this.fallbackCanvas = canvas;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    // wasm 编码器输出回调 -> onData 发送 RTP
    const handleRtpData = (start, length) => {
      const u8s = this.wasmInstance.HEAP8.subarray(start, start + length);
      const rtpStream = new Uint8Array(u8s);
      this.onData(rtpStream);
    };
    const callbackPtrRtp = this.wasmInstance.addFunction(handleRtpData, 'vii');
    this._canvasRtpCbPtr = callbackPtrRtp;
    this.wasmInstance._InitEncoder(
      callbackPtrRtp,
      frameWidth,
      frameHeight,
      encodeFps
    );
    // 记录编码器实际宽高：钳制后与 this.frameWidth/frameHeight 可能不同，静默帧必须按此构建
    this._encoderFrameWidth = frameWidth;
    this._encoderFrameHeight = frameHeight;

    await video.play().catch(() => {});
    console.log('[processVideoStreamByCanvas] fallback capture loop start,',
      frameWidth, 'x', frameHeight, '@', intervalMs, 'ms');
    this.fallbackTimerId = setInterval(() => {
      try {
        if (video.readyState < 2) return; // 还没有可绘制帧
        ctx.drawImage(video, 0, 0, frameWidth, frameHeight);
        const imageData = ctx.getImageData(0, 0, frameWidth, frameHeight);
        const yuvData = this.rgbToYUV(imageData.data, frameWidth, frameHeight);
        if (yuvData) {
          const yuvDataPtr = this.wasmInstance._malloc(yuvData.length);
          this.wasmInstance.HEAP8.set(yuvData, yuvDataPtr);
          this.wasmInstance._YUVToRTP(yuvDataPtr, yuvData.length, this.ssrcVideo);
          this.wasmInstance._free(yuvDataPtr);
        }
      } catch (error) {
        this.handleError('[fatal] processVideoStreamByCanvas loop get error:', error);
      }
    }, intervalMs);
  }

  showConverterYUV(yuvData) {
    this.gl.renderImg(this.frameWidth, this.frameHeight, yuvData);
  }

  initConverterYUVBox() {
    const testCanvasBox =
      this.renderConverterYUVBox instanceof Element
        ? this.renderConverterYUVBox
        : document.getElementById(this.renderConverterYUVBox);
    this.testCanvasBox = testCanvasBox;
    const UUID = uuidv4();
    const playerUUIDString = "msp-player-" + UUID;
    const canvas = document.createElement("canvas");
    canvas.id = playerUUIDString;
    this.canvasId = playerUUIDString;

    // 设置画布样式
    Object.assign(canvas.style, {
      aspectRatio: "16:9",
      width: "100%",
      display: "block",
      backgroundColor: "#000",
    });

    // 将画布添加到容器
    testCanvasBox.appendChild(canvas);

    // 保存画布引用
    this.canvas = canvas;
    this.gl = new WebglScreen(this.canvas);
  }

  async processAudioStream() {
    try {
      // 真实音频可用：先停止静默音，避免静默流与真实流并存
      this.stopSilentAudio("real-device");
      if (this.recorder) {
        try {
          this.recorder.stop?.();
          this.recorder.close?.();
        } catch (e) {
          console.warn("Failed to cleanup old recorder:", e);
        }
        this.recorder = null;
      }
      console.log('[processAudioStream] entry, time:\t', Date.now());
      // 从媒体流中只获取音频轨道
      const audioTrack = this.mediaStream.getAudioTracks()[0];
      if (!audioTrack) {
        throw new Error("No audio track found");
      }

      if (audioTrack.readyState !== "live") {
        console.warn("Audio track not live yet, waiting...");
        await new Promise((r) => setTimeout(r, 300));
      }
 
      const audioSettings = audioTrack.getSettings();
      console.log("Audio track settings:", audioSettings);

      // 创建一个只包含音频轨道的新 MediaStream
      const audioStream = new MediaStream([audioTrack]);

      // 创建 AudioRecorder 实例
      this.recorder = new AudioRecorder({
        sampleRate: 8000,
        channelCount: 1,
        sourceStream: audioStream,
        audioSourceType: this.audioSourceType,
        audioSourceContent: this.audioSourceContent,
        onProcess: (buffers, powerLevel, duration, sampleRate, bufferIndex) => {
          try {
            // 直接处理 PCM 数据
            const pcmData = buffers[0]; // 获取当前的 PCM 数据

            // 用于调试时下载 PCM 数据
            if (this.debugH264AndPcm.downloadPCMAndH265) {
              this.pcmChunks8000.push(pcmData);
            }

            // 处理音频帧
            const FRAME_SIZE = 160; // AMR 帧大小为 160 采样点
            // AudioWorklet 每个渲染量子仅 128 采样（8kHz AudioContext），单次回调常不足一帧：
            // 必须跨回调缓存残余样本，凑够 160 采样再编码；否则 while 永不成立、
            // _EncodePcm 不被调用，上行没有 RTP，对端完全静音。
            const pending = this._pcmRemainder || new Int16Array(0);
            const merged = new Int16Array(pending.length + pcmData.length);
            merged.set(pending, 0);
            merged.set(pcmData, pending.length);
            let offset = 0;

            while (offset + FRAME_SIZE <= merged.length) {
              const frame = merged.slice(offset, offset + FRAME_SIZE);
              const frameDataInt8 = new Uint8Array(frame.buffer);
              const pcmDataPtr = this.wasmInstance._malloc(FRAME_SIZE * 2); // *2 因为是 16 位采样

              try {
                this.wasmInstance.HEAP8.set(frameDataInt8, pcmDataPtr);
                this.wasmInstance._EncodePcm(
                  pcmDataPtr,
                  FRAME_SIZE * 2,
                  this.ssrcAudio,
                  this.audioOutputFormat
                );
              } finally {
                this.wasmInstance._free(pcmDataPtr);
              }

              offset += FRAME_SIZE;
            }
            // 保存不足一帧的残余样本，供下次回调拼接
            this._pcmRemainder = merged.slice(offset);
          } catch (error) {
            console.error("Audio processing error:", error);
          }
        },
        onError: (error) => {
          console.error("AudioRecorder error:", error);
        },
      });

      // 打开录音器
      this.recorder.open(
        () => {
          console.log("AudioRecorder opened successfully");
          this.recorder.start();
        },
        (error) => {
          console.error("Failed to open AudioRecorder:", error);
        }
      );

      // 用于收集PCM数据
      if (this.debugH264AndPcm.downloadPCMAndH265) {
        this.pcmChunks8000 = [];
      }
    } catch (error) {
      console.error("Failed to start AudioRecorder:", error);
    }
    console.log('[processAudioStream] leave, time:\t', Date.now());
  }

  send_dtmf(num) {
    if (this.recorder) {
      let ret = this.recorder.send_dtmf(num);
      return ret;
    }
    return -2;
  }

  async frameToYUV(videoFrame) {
    const canvas = new OffscreenCanvas(
      videoFrame.displayWidth,
      videoFrame.displayHeight
    );
    const ctx = canvas.getContext("2d");
    ctx.drawImage(videoFrame, 0, 0);
    videoFrame.close();
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return this.rgbToYUV(imageData.data, canvas.width, canvas.height);
  }

  rgbToYUV(rgbaData, width, height) {
    const yuvData = new Uint8Array((width * height * 3) / 2); // YUV420P
    let yIndex = 0;
    let uIndex = width * height;
    let vIndex = (width * height * 5) / 4;

    for (let i = 0; i < height; i++) {
      for (let j = 0; j < width; j++) {
        const index = (i * width + j) * 4;
        const r = rgbaData[index];
        const g = rgbaData[index + 1];
        const b = rgbaData[index + 2];

        // RGB to YUV conversion
        const y = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
        const u = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
        const v = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;

        yuvData[yIndex++] = Math.max(0, Math.min(255, y));

        // 4:2:0 subsampling
        if (i % 2 === 0 && j % 2 === 0) {
          yuvData[uIndex++] = Math.max(0, Math.min(255, u));
          yuvData[vIndex++] = Math.max(0, Math.min(255, v));
        }
      }
    }
    return yuvData;
  }

  // async saveRGBData() {
  //   try {
  //     const firstFrame = this.rgbFrames[0];

  //     // 计算总大小
  //     const frameSize = firstFrame.width * firstFrame.height * 3;
  //     const totalSize = frameSize * this.rgbFrames.length;

  //     // 创建最终缓冲区
  //     const finalBuffer = new Uint8Array(totalSize);
  //     let offset = 0;

  //     // 写入每一帧的 RGB 数据
  //     for (const frame of this.rgbFrames) {
  //       const rgbBuffer = new Uint8Array(frameSize);
  //       let rgbIndex = 0;

  //       // 转换 RGBA 到 RGB
  //       for (let i = 0; i < frame.data.length; i += 4) {
  //         rgbBuffer[rgbIndex++] = frame.data[i]; // R
  //         rgbBuffer[rgbIndex++] = frame.data[i + 1]; // G
  //         rgbBuffer[rgbIndex++] = frame.data[i + 2]; // B
  //       }

  //       finalBuffer.set(rgbBuffer, offset);
  //       offset += frameSize;
  //     }

  //     // 创建并下载文件
  //     const blob = new Blob([finalBuffer], {
  //       type: "application/octet-stream",
  //     });
  //     const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  //     const filename = `rgb_sequence_${firstFrame.width}x${firstFrame.height}_${timestamp}.rgb`;

  //     const url = URL.createObjectURL(blob);
  //     const a = document.createElement("a");
  //     a.href = url;
  //     a.download = filename;
  //     document.body.appendChild(a);
  //     a.click();
  //     document.body.removeChild(a);
  //     URL.revokeObjectURL(url);

  //     // 清理帧缓存
  //     this.rgbFrames = [];
  //     console.log(`RGB 序列已保存: ${filename}`);
  //   } catch (error) {
  //     console.error("保存 RGB 序列失败:", error);
  //   }
  // }

  addFrame(yuvData) {
    try {
      // 创建帧数据
      const frameData = new Uint8Array(
        yuvData.length
      );
      // 添加 YUV 数据
      frameData.set(yuvData, 0);
      this.yuvFrames.push(frameData);
    } catch (error) {
      // console.error('添加 YUV 帧错误:', error);
    }
  }

  // 停止 canvas 抓帧回退并释放相关资源（定时器、编码回调、隐藏 video/canvas）
  _stopCanvasFallbackCapture() {
    if (this.fallbackTimerId != null) {
      clearInterval(this.fallbackTimerId);
      this.fallbackTimerId = null;
      console.log('[videoCapture] fallback canvas capture loop stopped.');
    }
    if (this._canvasRtpCbPtr !== null && this.wasmInstance &&
        typeof this.wasmInstance.removeFunction === "function") {
      try { this.wasmInstance.removeFunction(this._canvasRtpCbPtr); } catch (e) { /* ignore */ }
    }
    this._canvasRtpCbPtr = null;
    if (this.fallbackVideoEl) {
      try { this.fallbackVideoEl.pause(); } catch (e) { /* ignore */ }
      if (this.fallbackVideoEl.parentNode) {
        this.fallbackVideoEl.parentNode.removeChild(this.fallbackVideoEl);
      }
      this.fallbackVideoEl = null;
    }
    this.fallbackCanvas = null;
  }

  async stop() {
    this.showTips(
      VideoCapture.MESSAGES[this.lang].STOP_RECORDING,
      2000,
      "warning"
    );
    // 停止静默保活并释放资源
    this.stopSilentAudio("stopped");
    this.stopSilentVideo("stopped");
    // 显示 摄像头视频流数据
    const len = this.encqueue_aggregate.all.length;
    console.log('[videoCapture] stop entry, time:\t', Date.now());
    console.log('[videoCapture] encqueue_aggregate.len:', len);
    if (len > 1) {
      const enc_stats = this.enc_report(this.enc_aggregate, this.enc_time);
      const encqueue_stats = this.encqueue_report(this.encqueue_aggregate);
      console.log('Encoder Time report: ' + JSON.stringify(enc_stats));
      console.log('Encoder Queue report: ' + JSON.stringify(encqueue_stats));
    }
    // 停止 AudioRecorder
    if (this.recorder) {
      this.recorder.stop();
      this.recorder.close();
      this.recorder = null;
    }

    // 保存RTP 收到的AMR数据
    if (this.rtpARMDataChunks && this.rtpARMDataChunks.length > 0) {
      // 计算总长度
      const totalLength = this.rtpARMDataChunks.reduce(
        (acc, chunk) => acc + chunk.length,
        0
      );
      const amrBuffer = new Uint8Array(totalLength);

      // 合并所有AMR数据
      let offset = 0;
      for (const chunk of this.rtpARMDataChunks) {
        amrBuffer.set(chunk, offset);
        offset += chunk.length;
      }

      // 创建Blob并下载
      const amrBlob = new Blob([amrBuffer], { type: "audio/amr" });
      const amrUrl = URL.createObjectURL(amrBlob);
      const pcmLink = document.createElement("a");
      pcmLink.href = amrUrl;
      pcmLink.download = `capture_rtp_amr_audio_${Date.now()}.amr`;
      pcmLink.click();
      URL.revokeObjectURL(amrUrl);
    }

    // 保存PCM数据（JS转换后的8000采样率的PCM）
    if (this.pcmChunks8000 && this.pcmChunks8000.length > 0) {
      // 计算总长度
      const totalLength = this.pcmChunks8000.reduce(
        (acc, chunk) => acc + chunk.length,
        0
      );
      const pcmBuffer = new Int16Array(totalLength);

      // 合并所有PCM数据
      let offset = 0;
      for (const chunk of this.pcmChunks8000) {
        pcmBuffer.set(chunk, offset);
        offset += chunk.length;
      }

      // 创建Blob并下载
      const pcmBlob = new Blob([pcmBuffer], { type: "audio/pcm" });
      const pcmUrl = URL.createObjectURL(pcmBlob);
      const pcmLink = document.createElement("a");
      pcmLink.href = pcmUrl;
      pcmLink.download = `recorded_8000_audio_${Date.now()}.pcm`;
      pcmLink.click();
      URL.revokeObjectURL(pcmUrl);
    }
    // 保存PCM数据（JS从麦克风获取的441000采样率的PCM）
    if (this.pcmChunks44100 && this.pcmChunks44100.length > 0) {
      // 计算总长度
      const totalLength = this.pcmChunks44100.reduce(
        (acc, chunk) => acc + chunk.length,
        0
      );
      const pcmBuffer = new Int16Array(totalLength);

      // 合并所有PCM数据
      let offset = 0;
      for (const chunk of this.pcmChunks44100) {
        pcmBuffer.set(chunk, offset);
        offset += chunk.length;
      }

      // 创建Blob并下载
      const pcmBlob = new Blob([pcmBuffer.buffer], { type: "audio/pcm" });
      const pcmUrl = URL.createObjectURL(pcmBlob);
      const pcmLink = document.createElement("a");
      pcmLink.href = pcmUrl;
      pcmLink.download = `recorded_44100_audio_${Date.now()}.pcm`;
      pcmLink.click();
      URL.revokeObjectURL(pcmUrl);
    }

    // 保存H264数据
    if (this.h264Chunks && this.h264Chunks.length > 0) {
      const totalLength = this.h264Chunks.reduce((acc, chunk) => {
        return acc + 4 + chunk.data.length;
      }, 0);

      const h264Data = new Uint8Array(totalLength);

      let offset = 0;
      for (const chunk of this.h264Chunks) {
        // 添加H264起始码 (0x00 0x00 0x00 0x01)
        const startCode = new Uint8Array([0x00, 0x00, 0x00, 0x01]);
        h264Data.set(startCode, offset);
        offset += startCode.length;

        // 添加H264数据
        h264Data.set(chunk.data, offset);
        offset += chunk.data.length;
      }

      // 创建Blob并下载
      const h264Blob = new Blob([h264Data], { type: "video/h264" });
      const h264Url = URL.createObjectURL(h264Blob);
      const h264Link = document.createElement("a");
      h264Link.href = h264Url;
      h264Link.download = `recorded_video_${Date.now()}.h264`;
      h264Link.click();
      URL.revokeObjectURL(h264Url);
    }

    // 保存yuv数据
    if (this.yuvFrames && this.yuvFrames.length > 0) {
      const totalLength = this.yuvFrames.reduce(
        (acc, chunk) => acc + chunk.length,
        0
      );
      const yuvBuffer = new Uint8Array(totalLength);

      // 合并所有AMR数据
      let offset = 0;
      for (const chunk of this.yuvFrames) {
        yuvBuffer.set(chunk, offset);
        offset += chunk.length;
      }
      let yuvBlob = new Blob([yuvBuffer], { type: "application/octet-stream" });

      // 创建一个下载链接
      let url = URL.createObjectURL(yuvBlob);

      // 创建一个临时的下载链接
      let a = document.createElement("a");
      a.href = url;
      a.download = "capture_output.yuv"; // 设置文件名
      a.click(); // 模拟点击触发下载

      // 释放 URL 对象
      URL.revokeObjectURL(url);
    }

    // 清理资源
    this.pcmChunks8000 = [];
    this.pcmChunks44100 = [];
    this.h264Chunks = [];
    this.yuvFrames = [];
    this.pcmCache = [];

    // 原有的清理代码
    this.mymspPlayer?.stop();
    console.log('[videoCapture] videoEncoder close start, this.videoEncoder:', this.videoEncoder);
    if (this.videoEncoder && this.videoEncoder.state !== "closed") {
      console.log('[videoCapture] videoEncoder close end, time:\t', Date.now());
      this.videoEncoder.close();
      this.videoEncoder = null;
    }

    // 清理 canvas 抓帧回退资源（Firefox 等浏览器）
    this._stopCanvasFallbackCapture();
    // 回调指针绑定 wasm 实例，停止前先释放，避免 wasm 函数表槽位泄漏
    if (this._rtpCbPtr !== null && this._rtpCbOwner === this.wasmInstance &&
        this.wasmInstance && typeof this.wasmInstance.removeFunction === "function") {
      try { this.wasmInstance.removeFunction(this._rtpCbPtr); } catch (e) { /* ignore */ }
    }
    this._rtpCbPtr = null;
    this._rtpCbOwner = null;

    if (this.audioContext && this.audioContext.state !== "closed") {
      this.audioContext.close();
      this.audioContext = null;
    }

    // 移除 devicechange 兜底监听，避免 stop 后设备变更重新拉起静默流及多实例监听累积
    if (this._deviceChangeHandler && navigator.mediaDevices &&
        typeof navigator.mediaDevices.removeEventListener === "function") {
      navigator.mediaDevices.removeEventListener("devicechange", this._deviceChangeHandler);
    }
    this._deviceChangeHandler = null;

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }

    if (this.videoElement && this.videoElement.parentNode) {
      this.videoElement.parentNode.removeChild(this.videoElement);
      this.videoElement = null;
    }
    if (this.gl) this.gl.destroy();
    if (this.testCanvasBox) this.testCanvasBox.innerHTML = '';
  }

  handleMediaError(error) {
    let messageKey = "UNKNOWN_ERROR";

    switch (error.name) {
      case "NotAllowedError":
        messageKey = "PERMISSION_DENIED";
        break;
      case "NotFoundError":
        messageKey = "DEVICE_NOT_FOUND";
        break;
      case "ConstraintNotSatisfiedError":
        messageKey = "CONSTRAINT_NOT_SATISFIED";
        break;
    }

    this.handleError(messageKey, error);
  }

  handleError(messageKey, error = null) {
    console.log("handleError:", messageKey, error);
    const message = VideoCapture.MESSAGES[this.lang][messageKey] || messageKey;
    this.onError(message, error);
  }

  handleSuccess(messageKey) {
    const message = VideoCapture.MESSAGES[this.lang][messageKey];
    this.onSuccess(message);
  }

  defaultErrorHandler(message, error) {
    console.error(message, error);
  }

  defaultSuccessHandler(message) {
    console.log(message);
  }

  defaultDataHandler(data) {
    console.log("Received media data:", data);
  }

  /**
   * 设置WASM是否打印日志
   * @param {*} logType 102 - 视频；101 - 音频；103 - 带时间戳的日志
   * @param {*} switchValue 1 - 开；0 - 关
   */
  setWasmLog(logType = 102, switchValue = 1) {
    this.wasmInstance?._SetWasmLogFlag(logType, switchValue);
  }

  // 获取可用的媒体设备列表
  static async getDevices() {
    try {
        // 1. 首先请求音频权限，这样设备标签才不会为空
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ 
                audio: true, 
                video: false 
            });
            // 立即停止流，释放资源
            stream.getTracks().forEach(track => track.stop());
        } catch (permissionError) {
            console.warn('用户拒绝了音频权限请求，设备名称可能无法显示');
        }
        
        // 2. 现在枚举设备，此时 label 应该包含实际的设备名称
        const devices = await navigator.mediaDevices.enumerateDevices();
        
        return {
            videoDevices: devices.filter((device) => device.kind === "videoinput"),
            audioDevices: devices.filter((device) => device.kind === "audioinput" || device.kind === "audiooutput"),
        };
    } catch (error) {
        this.handleError("UNKNOWN_ERROR", error);
        return { videoDevices: [], audioDevices: [] };
    }
}

  // 添加一个新的静态方法用于获取设备支持的分辨率，否则传入的分辨率会导致黑边存在
  static async getSupportedConstraints(deviceId = null) {
    try {
      const constraints = {
        video: deviceId ? { deviceId: { exact: deviceId } } : true,
      };

      console.log('[init_debug] VideoCapture.getSupportedConstraints() start, time:\t', Date.now());
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const track = stream.getVideoTracks()[0];
      const capabilities = track.getCapabilities();

      // 清理流
      stream.getTracks().forEach((track) => track.stop());
      console.log('[init_debug] VideoCapture.getSupportedConstraints() end, time:\t', Date.now());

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
      console.error("Failed to get supported constraints:", error);
      return null;
    }
  }

  showTips(text, duration = 1500, type = "info", ...args) {
    if (!this.showToast || !text) return;
    const bgColors = [
      "linear-gradient(to right,rgb(7, 127, 226),rgb(15, 18, 214))",
      "linear-gradient(to right,rgb(27, 212, 111),rgb(7, 158, 75))",
      "linear-gradient(to right, #ff5f6d, #ffc371)",
      "linear-gradient(to right,rgb(216, 25, 66),rgb(117, 8, 35))",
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
    try {
      // 1. 检查麦克风设备是否存在
      const devices = await navigator.mediaDevices.enumerateDevices();
      const audioDevices = devices.filter((d) => d.kind === "audioinput");
      const deviceExists = audioDevices.some((d) => d.deviceId === deviceId);

      if (!deviceExists) {
        console.error("未找到指定的音频设备:", deviceId);
        return false;
      }

      // 2. 保存旧视频轨配置（如果有）
      let currentVideoConstraints = null;
      if (this.mediaStream) {
        const videoTrack = this.mediaStream.getVideoTracks()[0];
        if (videoTrack) {
          const settings = videoTrack.getSettings?.();
          currentVideoConstraints = {
            width: settings?.width || { ideal: 1280 },
            height: settings?.height || { ideal: 720 },
            frameRate: settings?.frameRate || { ideal: 25 },
            facingMode: settings?.facingMode || "user",
          };
        }
      }

      // 3. 停止旧媒体流（全部 track）
      if (this.mediaStream) {
        this.mediaStream.getTracks().forEach((track) => track.stop());
        this.mediaStream = null;
      }

      // 4. 清理旧 AudioRecorder
      if (this.recorder) {
        try {
          this.recorder.stop?.();
          this.recorder.close?.();
        } catch (e) {
          console.warn("关闭旧 AudioRecorder 失败:", e);
        }
        this.recorder = null;
      }

      // 5. 构造 getUserMedia 约束
      const constraints = {
        audio: {
          deviceId: { exact: deviceId },
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: currentVideoConstraints ? currentVideoConstraints : false,
      };

      // 6. 重新获取媒体流
      this.mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
      this._bindMediaTrackGuard(this.mediaStream);

      // 7. 视频预览逻辑（如有）
      if (this.preview && this.previewElement) {
        this.previewElement = getDomElement(this.previewElement);
        this.setupPreview(); // 自定义函数，绑定 video 元素
      }

      // 8. 处理音频
      await this.processAudioStream(); // 使用改进过的音频处理函数

      console.log("麦克风切换成功:", deviceId);
      return true;
    } catch (err) {
      console.error("切换麦克风失败:", err);
      return false;
    }
  }
}
