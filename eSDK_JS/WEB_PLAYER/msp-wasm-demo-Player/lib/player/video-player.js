import log from '../utils/log.js';
import WebglScreen from '../utils/webgl.js';
import wasm from '../wasm/sdk.js';
import PCMPlayer from '../decoder/PCMPlayer.js';
import { v4 as uuidv4 } from 'uuid';
import VideoStreamDecoder from '../decoder/webcodecs.js';
import { MSP_GLOBAL } from './constants.js';
import { onceRunner } from '../utils/common.js';

export const loadWasm = async () => {
  try {
    const instance = await wasm();
    log.success('MSP Wasm', 'loading successfully!');
    console.log(instance);
    return instance;
  } catch (error) {
    log.error('MSP Wasm', 'loading failed!');
    return false;
  }
};

export class MspPlayer {
  static i18n = {
    'zh-CN': {
      pcmPlayerNotInit: '音频播放器未初始化，请初始化后调用',
      loadWasmFile: '加载播放器资源文件',
      wasmLoadFailed: '加载播放器资源文件失败',
      videoConnecting: '视频连接中...',
      videoDecodeReadying: '连接成功，准备解码，即将开始播放...',
      videoDecodeStart: '开始解码...',
      videoCanplay: '视频准备就绪，即将开始播放...'
    },
    'en-US': {
      pcmPlayerNotInit:
        'PCM player not initialized, please initialize before calling',
      loadWasmFile: 'Loading player resource file',
      wasmLoadFailed: 'Failed to load player resource file',
      videoConnecting: 'Video connecting...',
      videoDecodeReadying:
        'Connected successfully, preparing to decode, will start playing...',
      videoDecodeStart: 'Start decoding...',
      videoCanplay: 'Video is ready, will start playing...'
    }
  };

  static RENDER_MODE = {
    CANVAS: 'CANVAS',
    VIDEO: 'VIDEO'
  };

  static PROMISE_KEY_FRAME_TYPE_H264 = 5;
  static PROMISE_KEY_FRAME_TYPE_H265 = 19;

  constructor(params = {}) {
    const {
      onLoadingSuccess = () => {},
      onLoadingFailed = () => {},
      onPlay = () => {},
      onPause = () => {},
      onStop = () => {},
      isMock = false,
      pauseStatus = false,
      canvasWidth = 1280, //TODO: 后期需要支持自适应
      canvasHeight = 720, //TODO: 后期需要支持自适应
      containerBox,
      showControls = true, // 新增参数用于控制是否显示播放控制栏
      rtpConfig = {},
      videoFormat = 'h264', // h264 或 h265，目前仅支持这两个
      playerConfig: {
        lang = 'zh-CN',
        showTipText = true,
        playConfig = {
          forceWasm: false,
          renderMode: MspPlayer.RENDER_MODE.CANVAS
        },
        audioConfig = {
          inputCodec: 'Int16',
          channels: 1,
          sampleRate: 8000,
          audioVolume: 0.5
        },
        mediaMode = {
          video: true,
          audio: true
        }
      } = {},
      playerDebug = {
        isSavedReceivedPCM: false
      }
    } = params;
    this.showPlayerStatusTextOnce = onceRunner(
      this.showPlayerStatusText.bind(this)
    );
    this.mediaMode = {
      video: mediaMode.video ?? true,
      audio: mediaMode.audio ?? true
    };
    this.playerDebug = playerDebug;
    this.playerConfig = {
      lang,
      playConfig,
      audioConfig,
      showTipText
    };
    console.log('playerConfig: ', this.playerConfig);
    this.playerConfig.playConfig.renderMode =
      playConfig.renderMode ?? MspPlayer.RENDER_MODE.CANVAS;
    this.playerConfig.audioConfig.channels = audioConfig.channels ?? 1;
    if (!this.mediaMode.video && !this.mediaMode.audio)
      return Error('至少要选择video或audio其中一个！');
    if (this.mediaMode.video && !containerBox)
      return Error('containerBox 不能为空!');
    this.rtpCID = rtpConfig.cid || 1;
    this.videoFormat = videoFormat;
    this.wasmInstance = null;
    this.playConfig = {
      forceWasm: playConfig.forceWasm ?? false,
      renderMode: playConfig.renderMode ?? MspPlayer.RENDER_MODE.CANVAS
    };
    this.pcmChunks = [];
    this.lang = lang;
    this.stopStatus = false;
    this.audioConfig = audioConfig;
    this.wasmLoadingStatus = true;
    this.onLoadingSuccess = onLoadingSuccess;
    this.onLoadingFailed = onLoadingFailed;
    this.onPlay = onPlay;
    this.onPause = onPause;
    this.onStop = onStop;
    this.wsManager = null;
    this.isMock = isMock;
    this.showControls = showControls;
    this.glWidth = canvasWidth;
    this.glHeight = canvasHeight;
    this.pauseStatus = pauseStatus;
    this.h264Chunks = [];
    this.yuvFrames = [];
    this.handleYUVData = this.handleYUVData.bind(this);
    this.handleAudioData = this.handleAudioData.bind(this);
    this.handleDemuxData = this.handleDemuxData.bind(this);
    // 是否使用webcodecs解码器
    this.useWebcodecs = this.playConfig.forceWasm
      ? false
      : VideoStreamDecoder.checkEnvironment(false);
    // 解码模式：0--软解  1--硬解
    this.decodeMode = this.useWebcodecs ? 1 : 0;
    if (this.useWebcodecs) this.#initWebCodecsDecoder();

    // 初始化渲染器
    this.#createRender(containerBox);

    // 初始化音频播放器
    this.#initAudioPlayer(audioConfig); // 初始化音频播放器

    // 加载wasm
    this.#initLoader();
  }

  /**
   * 初始化webcodecs解码器
   */
  async #initWebCodecsDecoder() {
    const config = {
      onDecodeError: error => {
        console.error('解码错误:', error);
        // 可以在这里更新UI显示错误信息
      },
      onStatusChange: statusInfo => {
        console.log('解码器状态:', statusInfo);
        // 可以在这里更新UI显示当前状态
        switch (statusInfo.status) {
          case 'waiting_keyframe':
            // 等待关键帧
            this.showPlayerStatusText(
              MspPlayer.i18n[this.lang].videoDecodeReadying
            );
            break;
          case 'decoding':
            // 开始正常解码，即将输出可以渲染的第一帧
            break;
          case 'error':
            // VideoDecoder解码出错，也会触发onDecodeError钩子
            break;
          default:
            // 无
            break;
        }
      },
      onFirstFrameDecoded: () => {
        console.log('首帧解码完成！');
        this.showPlayerStatusText(MspPlayer.i18n[this.lang].videoCanplay, 2000);
      }
    };
    this.webVideoCodecsDecoder = new VideoStreamDecoder(config);
    await this.webVideoCodecsDecoder.init(this.videoFormat, this.handleFrame);
  }

  async #initLoader() {
    this.showPlayerStatusText(MspPlayer.i18n[this.lang].loadWasmFile);
    let wasmInstance;
    if (window[MSP_GLOBAL.wasmInstance]) {
      wasmInstance = window[MSP_GLOBAL.wasmInstance];
    } else {
      wasmInstance = await loadWasm();
    }
    if (!wasmInstance) {
      this.showPlayerStatusText(MspPlayer.i18n[this.lang].wasmLoadFailed);
      return this.onLoadingFailed();
    }
    this.wasmLoadingStatus = false;
    this.wasmInstance = wasmInstance;
    this.onLoadingSuccess();

    const callbackPtrVideo = wasmInstance.addFunction(
      this.handleYUVData,
      'viiiiii'
    );
    const callbackPtrAudio = wasmInstance.addFunction(
      this.handleAudioData,
      'viii'
    );
    const callbackPtrDemux = wasmInstance.addFunction(
      this.handleDemuxData,
      'viiii'
    );

    wasmInstance._InitDecoder(
      this.decodeMode,
      callbackPtrVideo,
      callbackPtrAudio,
      callbackPtrDemux
    );
  }

  #isKeyFrame(frameType) {
    if (this.videoFormat == 'h264') {
        return MspPlayer.PROMISE_KEY_FRAME_TYPE_H264 == frameType
    }
    return MspPlayer.PROMISE_KEY_FRAME_TYPE_H265 == frameType
  }

  #createRender(containerBox) {
    // 只有在启用视频时才创建渲染器
    if (!this.mediaMode.video) {
      return;
    }
    // 容器验证和设置
    if (!containerBox) {
      throw new Error('Container box is required');
    }

    if (containerBox instanceof Element) {
      this.containerBox = containerBox;
    } else if (typeof containerBox === 'string') {
      this.containerBox = document.getElementById(containerBox);
      if (!this.containerBox) {
        throw new Error(
          `Container element with id "${containerBox}" not found`
        );
      }
    } else {
      throw new Error('Container box must be an Element or valid element ID');
    }

    // 设置容器为相对定位
    this.containerBox.style.position = 'relative';

    // 创建状态文本显示层
    this.statusTextDiv = document.createElement('div');
    Object.assign(this.statusTextDiv.style, {
      position: 'absolute',
      bottom: '60px',
      left: '20px',
      color: '#fff',
      fontSize: '16px',
      zIndex: '1',
      textShadow: '2px 2px 4px rgba(0,0,0,0.5)', // 添加文字阴影提高可读性
      pointerEvents: 'none' // 确保文本层不会影响鼠标事件
    });
    this.containerBox.appendChild(this.statusTextDiv);

    // 清理容器内现有的canvas/video元素
    const existingElements =
      this.containerBox.querySelectorAll('canvas, video');
    existingElements.forEach(element => element.remove());

    const UUID = uuidv4();
    const playerUUIDString = 'msp-player-' + UUID;

    const { renderMode } = this.playConfig;

    // 验证渲染模式
    if (!Object.values(MspPlayer.RENDER_MODE).includes(renderMode)) {
      throw new Error(`Invalid render mode: ${renderMode}`);
    }

    const createRender = {
      [MspPlayer.RENDER_MODE.CANVAS]: () => {
        const canvas = document.createElement('canvas');
        canvas.id = playerUUIDString;
        this.canvasId = playerUUIDString;

        // 设置画布样式
        Object.assign(canvas.style, {
          width: '100%',
          display: 'block',
          backgroundColor: '#000'
        });

        // 设置画布尺寸为16:9
        const containerWidth = this.containerBox.clientWidth || 1280;
        canvas.width = containerWidth;
        canvas.height = containerWidth / (16 / 9);

        // 将画布添加到容器
        this.containerBox.appendChild(canvas);

        // 保存画布引用
        this.canvas = canvas;

        // 根据解码方式初始化上下文
        if (this.useWebcodecs) {
          this.gl = null;
          this.canvasCtx = this.canvas.getContext('2d', {
            alpha: false,
            desynchronized: true
          });

          if (!this.canvasCtx) {
            throw new Error('Failed to create 2D context');
          }
        } else {
          try {
            this.gl = new WebglScreen(this.canvas);
            this.canvasCtx = null;
          } catch (error) {
            throw new Error(
              `Failed to initialize WebGL context: ${error.message}`
            );
          }
        }
      },

      [MspPlayer.RENDER_MODE.VIDEO]: () => {
        throw new Error('Video render mode is not supported'); // 暂时不支持视频渲染模式
        const video = document.createElement('video');
        video.id = playerUUIDString;
        this.videoId = playerUUIDString;

        // 设置视频元素属性
        Object.assign(video, {
          autoplay: true,
          playsInline: true,
          muted: true,
          disablePictureInPicture: true,
          controls: false
        });

        // 设置视频样式
        Object.assign(video.style, {
          width: '100%',
          height: '100%',
          aspectRatio: '16:9',
          objectFit: 'contain',
          backgroundColor: '#000',
          display: 'block'
        });

        // 保存视频元素引用
        this.video = video;

        // 添加错误处理
        video.addEventListener('error', e => {
          console.error('Video element error:', video.error);
          if (this.onError) {
            this.onError(
              new Error(`Video element error: ${video.error.message}`)
            );
          }
        });
      }
    };

    try {
      createRender[renderMode]();
    } catch (error) {
      console.error('Failed to create render:', error);
      throw new Error(
        `Failed to create ${renderMode} render: ${error.message}`
      );
    }
  }

  /**
   * 清理资源方法
   */
  #destroyRender() {
    // 移除状态文本层
    if (this.statusTextDiv && this.statusTextDiv.parentElement) {
      this.statusTextDiv.parentElement.removeChild(this.statusTextDiv);
    }
    this.statusTextDiv = null;

    // 停止尺寸监听
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    // 清理Canvas资源
    if (this.gl) {
      this.gl.destroy();
      this.gl = null;
    }

    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
      this.canvas = null;
    }

    // 清理Video资源
    if (this.video) {
      this.video.src = '';
      this.video.load();
      this.video = null;
    }

    // 清理容器
    if (this.containerBox) {
      while (this.containerBox.firstChild) {
        this.containerBox.removeChild(this.containerBox.firstChild);
      }
      this.containerBox = null;
    }
  }

  #initAudioPlayer(audioConfig) {
    // 只有在启用音频时才初始化音频播放器
    if (!this.mediaMode.audio) {
      return;
    }

    this.pcmPlayer = new PCMPlayer({
      inputCodec: audioConfig.inputCodec,
      channels: audioConfig.channels,
      sampleRate: audioConfig.sampleRate,
      flushTime: audioConfig.flushTime
    });
    if (
      typeof audioConfig.audioVolume === 'number' &&
      audioConfig.audioVolume >= 0
    ) {
      this.pcmPlayer.volume(audioConfig.audioVolume);
    }
  }
  savePcmChunks() {
    if (!this.playerDebug.isSavedReceivedPCM) return;

    if (this.pcmChunks && this.pcmChunks.length > 0) {
      // 计算总长度
      const totalLength = this.pcmChunks.reduce(
        (acc, chunk) => acc + chunk.length,
        0
      );

      // 创建一个新的Int16Array来存储所有数据
      const pcmBuffer = new Int16Array(totalLength);

      // 合并所有PCM数据
      let offset = 0;
      for (const chunk of this.pcmChunks) {
        pcmBuffer.set(chunk, offset);
        offset += chunk.length;
      }

      // 创建Blob并下载
      // 注意：这里直接使用pcmBuffer，保持16位整数格式
      const pcmBlob = new Blob([pcmBuffer.buffer], { type: 'audio/pcm' });
      const pcmUrl = URL.createObjectURL(pcmBlob);
      const pcmLink = document.createElement('a');
      pcmLink.href = pcmUrl;
      pcmLink.download = `player_received_audio_${Date.now()}.pcm`;
      pcmLink.click();
      URL.revokeObjectURL(pcmUrl);
    }
  }

  handleYUVData(start, size, pts, width, height, timestamp) {
    console.log('handleYUVData: ', start, size, pts, width, height);
    this.showPlayerStatusTextOnce(MspPlayer.i18n[this.lang].videoCanplay, 3000);
    if (!this.mediaMode.video) return;

    this.glWidth = width;
    this.glHeight = height;
    if (this.pauseStatus) return;
    const u8s = this.wasmInstance.HEAP8.subarray(start, start + size);
    const output = new Uint8Array(u8s);
    this.gl.renderImg(this.glWidth, this.glHeight, output);
    if (this.playerDebug.isSavedReceivedPCM) this.addFrame(output)
  }

  handleAudioData(start, size, pts) {
    console.log('handleAudioData: ', Date.now());
    if (!this.mediaMode.audio) return;

    // 从HEAP8直接获取原始数据
    const rawBuffer = this.wasmInstance.HEAP8.subarray(start, start + size);

    // 为播放创建一个新的 Uint8Array
    // const playbackData = new Uint8Array(rawBuffer);

    // 为保存创建一个新的 Int16Array
    // if (this.playerDebug.isSavedReceivedPCM) {
    // 创建一个新的ArrayBuffer来存储Int16数据
    const int16Buffer = new Int16Array(size / 2);

    // 每两个字节组合成一个16位整数
    for (let i = 0; i < size; i += 2) {
      int16Buffer[i / 2] = (rawBuffer[i + 1] << 8) | (rawBuffer[i] & 0xff);
    }

    if (this.playerDebug.isSavedReceivedPCM) this.pcmChunks.push(int16Buffer);
    // }

    // 送入播放器
    this.pcmPlayer.feed(int16Buffer);
  }

  handleDemuxData(start, size, frametype, timestamp) {
    // console.log('player时间戳-RTP包解析完成时间点', Date.now());
    // console.log('handleDemuxData: ', start, size, frametype);
    const u8s = this.wasmInstance.HEAP8.subarray(start, start + size);
    const videoData = new Uint8Array(u8s);
    // const isKeyFrame =
    //   frametype == MspPlayer.PROMISE_KEY_FRAME_TYPE_H264 ||
    //   frametype == MspPlayer.PROMISE_KEY_FRAME_TYPE_H265;
    // const isKeyFrame = frametype == MspPlayer.PROMISE_KEY_FRAME_TYPE_H264;
    const isKeyFrame = this.#isKeyFrame(frametype);
    if(this.playerDebug.isSavedReceivedPCM) {
      this.h264Chunks.push({
        data: videoData,
        keyFrame: isKeyFrame
      });
    }
    // 将数据传递给解码器进行解码
    this.webVideoCodecsDecoder.decode(videoData, performance.now(), isKeyFrame);
  }

  handleFrame = videoFrame => {
    // console.log('player时间戳-H264/H265解码完成时间点', Date.now());
    if (!this.canvasCtx) return videoFrame?.close();

    // 算适配尺寸和位置
    const canvasWidth = this.canvas.width;
    const canvasHeight = this.canvas.height;
    const videoWidth = videoFrame.displayWidth;
    const videoHeight = videoFrame.displayHeight;
    const videoAspectRatio = videoWidth / videoHeight;
    const canvasAspectRatio = canvasWidth / canvasHeight;

    let renderWidth, renderHeight, x, y;

    if (videoAspectRatio > canvasAspectRatio) {
      // 视频比例更宽，以画布宽度为基准
      renderWidth = canvasWidth;
      renderHeight = canvasWidth / videoAspectRatio;
      x = 0;
      y = (canvasHeight - renderHeight) / 2;
    } else {
      // 视频比例更窄，以画布高度为基准
      renderHeight = canvasHeight;
      renderWidth = canvasHeight * videoAspectRatio;
      x = (canvasWidth - renderWidth) / 2;
      y = 0;
    }

    // 清空画布
    this.canvasCtx.fillStyle = '#000';
    this.canvasCtx.fillRect(0, 0, canvasWidth, canvasHeight);

    // 绘制视频帧
    this.canvasCtx.drawImage(videoFrame, x, y, renderWidth, renderHeight);
    // console.log('player时间戳-渲染调用结束时间点', Date.now());
    videoFrame.close();
  };

  getWasmLoadingStatus() {
    return this.wasmLoadingStatus;
  }

  showPlayerStatusText(tipText = '', duration) {
    if (this.statusTextDiv && this.playerConfig.showTipText) {
      this.statusTextDiv.textContent = '';
      this.statusTextDiv.textContent = tipText;
      if (typeof duration === 'number') {
        setTimeout(() => {
          this.statusTextDiv && (this.statusTextDiv.textContent = '');
        }, duration);
      }
    }
  }

  /**
   * 挂载播放器，需要new MspPlayer后第一个调用，进需要调用一次。之后就可以开始播放。
   */
  mount() {
    if (!this.mediaMode.video) return;
    // 将视频元素添加到容器
    this.containerBox.appendChild(this.canvas || this.video);
    this.showPlayerStatusText(MspPlayer.i18n[this.lang].videoConnecting);
    // 如果需要显示播放控制栏，创建控制按钮
    if (this.showControls && this.canvas) {
      this.createControlButtons(this.containerBox);
    }
  }

  /**
   * 向WASM推送视频数据，mount之后调用
   * @param {ArrayBuffer} videoOriginData 视频流、音频流数据，必须为arraybuffer
   * @returns void
   */
  play(videoOriginData) {
    if (this.stopStatus) return;
    if (!this.wasmInstance) return Error('请先加载wasm!');
    if (this.pauseStatus) return;

    // TODO: 判断是否为视图类型，此处判断有问题
    // const isArraybuffer = ArrayBuffer.isView(videoOriginData);
    const isArraybuffer = true;
    if (!isArraybuffer) return Error('请传入ArrayBuffer类型数据!');

    // 如果已经是 Uint8Array，就直接使用，不需要再次创建
    const temp =
      videoOriginData instanceof Uint8Array
        ? videoOriginData
        : new Uint8Array(videoOriginData);

    const wasmInstance = this.wasmInstance;
    if (wasmInstance && isArraybuffer) {
      const bufferLength = temp.byteLength;
      const bufferPtr = wasmInstance._malloc(bufferLength);
      wasmInstance.HEAP8.set(temp, bufferPtr);
      // console.log('player时间戳-RTP包解析前的时间点', Date.now());
      wasmInstance._PushVideoRTPPacket(this.rtpCID, bufferPtr, bufferLength);
      wasmInstance._free(bufferPtr);
    }
    this.onPlay();
  }

  /**
   * 设置音量
   * @param {Number} audioVolume 音量值
   */
  volume(audioVolume) {
    if (!this.pcmPlayer)
      return Error(MspPlayer.i18n[this.lang].audioPlayerNotInit);
    if (this.pcmPlayer && typeof audioVolume === 'number' && audioVolume >= 0) {
      this.pcmPlayer.volume(audioVolume);
    }
  }

  /**
   * 查询音量
   * @returns 
   */
  getVolume() {
    if (!this.pcmPlayer)
      return Error(MspPlayer.i18n[this.lang].audioPlayerNotInit);
    return this.pcmPlayer.getVolume();
  }
  /**
   * 暂停渲染和声音，可反复调用，切换暂停、恢复状态
   * @returns void
   */
  pause() {
    if (!this.wasmInstance) return Error('请先加载wasm!');
    this.pauseStatus = !this.pauseStatus;
    this.onPause(this.pauseStatus);
    if (this.pauseStatus) this.pcmPlayer?.pause();
    else this.pcmPlayer?.continue();
  }

  /**
   * 停止接口，停止渲染和声音，需要重新实例化MspPlayer后才能重新播放
   * @returns void
   */
  stop() {
    if(this.playerDebug.isSavedReceivedPCM) {
        // 保存WASM 返回的H264数据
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
        const h264Blob = new Blob([h264Data], { type: 'video/h264' });
        const h264Url = URL.createObjectURL(h264Blob);
        const h264Link = document.createElement('a');
        h264Link.href = h264Url;
        h264Link.download = `player_received_video_${Date.now()}.h264`;
        h264Link.click();
        URL.revokeObjectURL(h264Url);
      }
    }
    this.stopStatus = true;
    if (this.playerDebug.isSavedReceivedPCM) this.savePcmChunks();
    if (!this.wasmInstance) return Error('请先加载wasm!');
    this?.onStop();
    this.pcmPlayer?.destroy();
    this.webVideoCodecsDecoder?.close();
    if (!this.useWebcodecs) this.wasmInstance._StopRTPParse(this.rtpCID);
    if (this.playerDebug.isSavedReceivedPCM) this.saveYUVData();
    this.#initData();
  }

  /**
   * 修改渲染的视频帧宽高
   * @param {*} width 宽
   * @param {*} height 高
   * @returns 返回修改后的宽高
   */
  scan(width, height) {
    if (!this.wasmInstance) return Error('请先加载wasm!');
    this.wasmInstance._SetPreferVideoFrameSize(width, height);
    this.glWidth = width;
    this.glHeight = height;
    return { width, height };
  }

  #initData() {
    this.#destroyRender();
    this.wasmInstance = null;
    this.wasmLoadingStatus = true;
    this.onLoadingSuccess = null;
    this.onLoadingFailed = null;
    this.onPause = null;
    this.onPlay = null;
    this.onStop = null;
    this.wsManager = null;
    this.isMock = null;
    this.showControls = null;
    this.glWidth = null;
    this.glHeight = null;
    this.canvas = null;
    this.canvasCtx = null;
    this.gl = null;
    this.pauseStatus = false;
    this.pcmPlayer = null;
    this.lang = null;
    this.audioConfig = null;
    this.playConfig = null;
    this.rtpCID = null;
    this.videoFormat = null;
    this.containerBox = null;
    this.canvasId = null;
    this.videoId = null;
    this.canvasWidth = null;
    this.canvasHeight = null;
    this.webVideoCodecsDecoder = null;
    this.resizeObserver = null;
    this.h264Chunks = [];
  }

  // 新增方法：创建控制按钮
  createControlButtons() {
    const controls = document.createElement('div');
    controls.id = this.canvasId + '-controls';

    const pauseBtn = document.createElement('button');
    pauseBtn.innerText = '暂停';
    pauseBtn.style.marginRight = '10px';
    pauseBtn.onclick = () => this.pause();

    const stopBtn = document.createElement('button');
    stopBtn.innerText = '停止';
    stopBtn.onclick = () => this.stop();

    controls.appendChild(pauseBtn);
    controls.appendChild(stopBtn);
    this.containerBox.appendChild(controls);
  }

  addFrame(yuvData) {
    try {
      // 创建帧数据
      const frameData = new Uint8Array(
        yuvData.length
      );
  
      // 添加帧头
      // frameData.set(new TextEncoder().encode(this.FRAME_HEADER));
  
      // 添加 YUV 数据
      frameData.set(yuvData, 0);
  
      this.yuvFrames.push(frameData);
    } catch (error) {
      console.error('添加 YUV 帧错误:', error);
    }
  }
  
  saveYUVData() {
    let yuvBlobArray = [];
  
    // 将 YUV 数据按帧加入 Blob 数组
    this.yuvFrames.forEach(frame => {
      yuvBlobArray.push(new Uint8Array(frame)); // 将每帧数据推送到数组中
    });
  
    // 将数组转成一个 Blob 对象
    let yuvBlob = new Blob(yuvBlobArray, { type: 'application/octet-stream' });
  
    // 创建一个下载链接
    let url = URL.createObjectURL(yuvBlob);
  
    // 创建一个临时的下载链接
    let a = document.createElement('a');
    a.href = url;
    a.download = 'player_output.yuv'; // 设置文件名
    a.click(); // 模拟点击触发下载
  
    // 释放 URL 对象
    URL.revokeObjectURL(url);
  }

}
