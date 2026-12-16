import { loadWasm } from "./video-player.js";
import { MSP_GLOBAL } from "./constants.js";
import WebglScreen from "../utils/webgl.js";
import { MspPlayer } from "./video-player.js";
import { getDomElement } from "../utils/common.js";
import { v4 as uuidv4 } from "uuid";
// 导入 AudioRecorder
import { AudioRecorder } from "./audio-recorder.js";
import Toastify from "toastify-js";
import "toastify-js/src/toastify.css";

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
    dataFormat = VideoCapture.COVERT_DATA_FORMAT.YUV,
    audioOutputFormat = null,
    ssrcVideo = 1,
    ssrcAudio = 1,
    preview = false,
    // TODO: 此处需要完善下展示本地摄像头的功能
    previewElement = "",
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
  } = {}) {
    this.showToast = showToast; // 是否展示提示信息
    this.lang = lang;
    this.mediaStream = null;
    this.mediaRecorder = null;
    this.onError = onError || this.defaultErrorHandler;
    this.onSuccess = onSuccess || this.defaultSuccessHandler;
    this.onData = onData || this.defaultDataHandler;
    this.handleRtpData = this.handleRtpData.bind(this);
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
  }

  async #initLoader() {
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
          forceWasm: true,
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
    if (
      CheckHttps &&
      window.location.protocol !== "https:" &&
      window.location.hostname !== "localhost"
    ) {
      this.showTips(
        VideoCapture.MESSAGES[this.lang].CHECK_ENVIRONMENT_FAILED,
        3000,
        "error"
      );
      this.handleError("HTTPS_REQUIRED");
      return false;
    }
    this.showTips(
      VideoCapture.MESSAGES[this.lang].CHECK_ENVIRONMENT_OK,
      2000,
      "success"
    );

    return true;
  }

  /**
   * 接收W  ASM返回的RTP数据回调函数
   * @param {Number} start 起始位置
   * @param {Number} length 长度
   * @param {string} cid cid
   */
  handleRtpData(start, length) {
    // console.log('capture时间戳-YUVToRTP完成时间点', Date.now());
    // console.log("handleRtpData", start, length)
    const u8s = this.wasmInstance.HEAP8.subarray(start, start + length);
    const rtpStream = new Uint8Array(u8s);
    if (this.debugH264AndPcm.rtpARMDataChunks)
      this.audioOutputFormat == 114
        ? this.rtpARMDataChunks.push(rtpStream.slice(13))
        : this.rtpARMDataChunks.push(rtpStream.slice(12));
    this.onData(rtpStream);
    // 本地DEMO调试
    const isDebug =
      this.debugH264AndPcm.debug && this.debugH264AndPcm.containerBox;
    if (isDebug) this.mymspPlayer?.play(rtpStream);
  }

  async init({
    video = true,
    audio = true,
    videoConstraints = {},
    facingMode = "user",
    showToast = true,
  } = {}) {
    this.showToast = showToast;
    if (!this.ifEnvironmentOk) return;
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

    // 获取视频设备的能力
    if (video) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
        });
        const track = stream.getVideoTracks()[0];
        const capabilities = track.getCapabilities();

        // 检查请求的分辨率是否在支持范围内
        if (videoConstraints.width || videoConstraints.height) {
          const requestedWidth =
            videoConstraints.width || videoConstraints.width?.ideal;
          const requestedHeight =
            videoConstraints.height || videoConstraints.height?.ideal;

          if (
            requestedWidth > capabilities.width.max ||
            requestedHeight > capabilities.height.max
          ) {
            console.warn(
              `Requested resolution (${requestedWidth}x${requestedHeight}) exceeds camera capabilities. Using maximum supported resolution: ${capabilities.width.max}x${capabilities.height.max}`
            );

            // 使用支持的最大分辨率
            videoConstraints.width = capabilities.width.max;
            videoConstraints.height = capabilities.height.max;
          }
        }

        // 清理临时流
        stream.getTracks().forEach((track) => track.stop());
      } catch (error) {
        console.warn("Failed to get camera capabilities:", error);
      }
    }

    // 加载wasm
    await this.#initLoader();
    const callbackPtrRtp = this.wasmInstance.addFunction(
      this.handleRtpData,
      "vii"
    );
    this.frameWidth =
      (typeof videoConstraints.width === "number"
        ? videoConstraints.width
        : videoConstraints.width.ideal) || 1280;
    this.frameHeight =
      (typeof videoConstraints.height === "number"
        ? videoConstraints.height
        : videoConstraints.height.ideal) || 720;
    this.encodeFrameRate =
      (typeof videoConstraints.frameRate === "number"
        ? videoConstraints.frameRate
        : videoConstraints.frameRate.ideal) || 25;
    if (this.ifShowConverterYUVBox) {
      this.canvas.width = this.frameWidth;
      this.canvas.height = this.frameHeight;
    }
    // 函数声明：_InitEncoder(callbackPtrRtp, width, height, bitrate)
    this.wasmInstance._InitEncoder(
      callbackPtrRtp,
      this.frameWidth,
      this.frameHeight,
      this.encodeFrameRate
    );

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
          ...audio,
        }
        : false,
    };
    console.log("constraints", constraints);

    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia(constraints);

      // 处理预览逻辑
      if (this.preview && this.previewElement) {
        this.previewElement = getDomElement(this.previewElement);
        this.setupPreview();
      }

      this.handleSuccess("INIT_SUCCESS");
      return true;
    } catch (error) {
      this.handleMediaError(error);
      return false;
    }
  }

  setupPreview() {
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
    this.videoElement.autoplay = true;
    this.videoElement.playsInline = true;
    this.videoElement.muted = true;

    // 清空预览容器
    while (this.previewElement.firstChild) {
      this.previewElement.removeChild(this.previewElement.firstChild);
    }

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
      // 处理视频流
      if (this.mediaStream.getVideoTracks().length > 0) {
        await this.processVideoStream();
      }

      // 处理音频流
      if (this.mediaStream.getAudioTracks().length > 0) {
        this.processAudioStream();
      }
    } catch (error) {
      this.handleError("UNKNOWN_ERROR", error);
    }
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
      this.recorder.pause();
    }
    if (status === 1) {
      this.recorder.resume();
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
    const videoTrack = this.mediaStream.getVideoTracks()[0];
    const trackProcessor = new MediaStreamTrackProcessor({ track: videoTrack });
    console.log('readable',trackProcessor.readable);
    const reader = trackProcessor.readable.getReader();

    // 获取视频设置
    const settings = videoTrack.getSettings();

    // 根据 dataFormat 初始化不同的编码器
    if (this.dataFormat === VideoCapture.COVERT_DATA_FORMAT.H264) {
      const config = {
        codec: "avc1.42E01F",
        width: settings.width,
        height: settings.height,
        bitrate: 2500000,
        framerate: settings.frameRate || 30,
        latencyMode: "realtime",
        bitrateMode: "variable",
        hardwareAcceleration: "prefer-hardware",
        avc: { format: "annexb" },
      };

      try {
        this.videoEncoder = await this.createVideoEncoder(config);
        await this.videoEncoder.configure(config);
        console.log("H264 编码器配置成功:", config);
      } catch (error) {
        console.error("H264 编码器配置失败:", error);
        const fallbackConfig = {
          ...config,
          width: 1280,
          height: 720,
        };
        console.log("尝试降级配置:", fallbackConfig);
        this.videoEncoder = await this.createVideoEncoder(fallbackConfig);
        await this.videoEncoder.configure(fallbackConfig);
      }
    }

    // 处理视频帧
    const processFrame = async (timestamp) => {
      try {
        // console.log('capture时间戳-开始采集时间点', Date.now());
        const { done, value: videoFrame } = await reader.read();
        if (done) return;
        // console.log('capture时间戳-read完成时间点', Date.now());
        if (this.dataFormat === VideoCapture.COVERT_DATA_FORMAT.H264) {
          // H264 编码路径
          if (this.videoEncoder.state === "configured") {
            this.videoEncoder.encode(videoFrame);
            // createVideoEncoder 的 output 回调会处理 H264 数据并调用 _PushAvcStream
          }
        } else if (this.dataFormat === VideoCapture.COVERT_DATA_FORMAT.YUV) {
          // YUV 转换路径
          const yuvData = await this.frameToYUV(videoFrame);
          // console.log('capture时间戳-frameToYUV完成时间点', Date.now());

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
            // console.log('capture时间戳-RTP发送完成时间点', Date.now());
            this.wasmInstance._free(yuvDataPtr);

            if (this.debugH264AndPcm.downloadPCMAndH265) this.addFrame(yuvData);
          }
        }

        videoFrame.close();
        // console.log('时间戳-processFrameafter', Date.now());
        requestAnimationFrame(processFrame);
      } catch (error) {
        this.handleError("VIDEO_PROCESSING_ERROR", error);
      }
    };
    requestAnimationFrame(processFrame);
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

  processAudioStream() {
    try {
      // 从媒体流中只获取音频轨道
      const audioTrack = this.mediaStream.getAudioTracks()[0];
      if (!audioTrack) {
        throw new Error("No audio track found");
      }

      // 创建一个只包含音频轨道的新 MediaStream
      const audioStream = new MediaStream([audioTrack]);

      // 创建 AudioRecorder 实例
      this.recorder = new AudioRecorder({
        sampleRate: 8000,
        channelCount: 1,
        sourceStream: audioStream,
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
            let offset = 0;

            while (offset + FRAME_SIZE <= pcmData.length) {
              const frame = pcmData.slice(offset, offset + FRAME_SIZE);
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
  }

  async createVideoEncoder(config) {
    if (this.debugH264AndPcm.downloadPCMAndH265) {
      this.h264Chunks = [];
    }

    const encoder = new VideoEncoder({
      output: (chunk, metadata) => {
        const h264Data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(h264Data);
        const h264DataLength = h264Data.length;
        const h264DataPtr = this.wasmInstance._malloc(h264DataLength);

        this.wasmInstance.HEAP8.set(h264Data, h264DataPtr);
        try {
          // 使用 _PushAvcStream 处理 H264 数据
          console.log("调用了 _PushAvcStream");
          this.wasmInstance._PushAvcStream(
            h264DataPtr,
            h264DataLength,
            this.ssrcVideo
          );
        } finally {
          this.wasmInstance._free(h264DataPtr);
        }

        // 存储 H264 数据用于调试
        if (this.debugH264AndPcm.downloadPCMAndH265) {
          this.h264Chunks.push({
            data: h264Data,
            keyFrame: chunk.type === "key",
          });
        }
      },
      error: (error) => {
        this.handleError("ENCODER_ERROR", error);
      },
      ...config,
    });

    return encoder;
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

    // this.rgbFrames.push({
    //   data: new Uint8Array(imageData.data),
    //   width: canvas.width,
    //   height: canvas.height,
    //   timestamp: Date.now()
    // });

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

  async stop() {
    this.showTips(
      VideoCapture.MESSAGES[this.lang].STOP_RECORDING,
      2000,
      "warning"
    );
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
    if (this.videoEncoder && this.videoEncoder.state !== "closed") {
      this.videoEncoder.close();
      this.videoEncoder = null;
    }

    if (this.audioContext && this.audioContext.state !== "closed") {
      this.audioContext.close();
      this.audioContext = null;
    }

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
   * @param {*} logType 102 - 视频；101 - 音频
   * @param {*} switchValue 1 - 开；0 - 关
   */
  setWasmLog(logType = 102, switchValue = 1) {
    this.wasmInstance?._SetWasmLogFlag(logType, switchValue);
  }

  // 获取可用的媒体设备列表
  static async getDevices() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return {
        videoDevices: devices.filter((device) => device.kind === "videoinput"),
        audioDevices: devices.filter((device) => device.kind === "audioinput"),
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

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const track = stream.getVideoTracks()[0];
      const capabilities = track.getCapabilities();

      // 清理流
      stream.getTracks().forEach((track) => track.stop());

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
}
