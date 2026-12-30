/** 页端播放器。接收本地或专用线程解码数据，负责窗口布局、图像显示和音频输出。 */
import log from '../utils/log.js';
import { pageCodecs } from '../../lifecycle/page-codec.ts';
import { PreviewAccess } from '../../lifecycle/preview-access.ts';
import { createPlayerRender } from '../render/create.js';
import { drawPlanarOnCanvas, ensureLocalYuvOutput } from '../render/software-output.js';
import { releaseHostStyles, useHostStyle } from '../render/host-style.js';
import { mountedPlayers, playerViews, releasePlayerRender, trackControl } from '../render/ownership.js';
import { finishPlayerStop } from '../../../bridge/retire-link.ts';
import { readPcmSamples, pcmBytes } from '../../lifecycle/pcm-input.ts';
import { withCodecInput } from '../../lifecycle/worker-codec.ts';
import { downloadChunks, captureNalParts } from '../utils/debug-download.js';
import { rotateYUV420P as rotatePixels } from '../utils/pixels.js';
import { drawVideoFrame, renderDimensions, drawDownsampled } from '../render/canvas.js';
import { createYuvUpload } from '../../../bridge/yuv-upload.ts';
import WebglScreen from '../utils/webgl.js';
// 构建器把此别名绑定到同一版页端胶水与 sdk.wasm，浏览器仍只加载原 ES 模块。
import wasm from 'icp:page-codec';
import binary from 'icp:page-binary';
import { instantiatePageCodec } from '../../lifecycle/instantiate-page.ts';
import PCMPlayer from '../decoder/PCMPlayer.js';
import { cancelSpeaker, switchOutput } from '../decoder/speaker.js';
import VideoStreamDecoder from '../decoder/webcodecs.js';
import { MSP_GLOBAL } from './constants.js';
import { onceRunner } from '../utils/common.js';

/** 页面级首次加载和空闲预热共用一个 Promise。失败返回 false 并清掉等待项，允许后续按原方式重试。 */
export const loadWasm = async () => {
  // 宿主预热的旧实例原样返回。只有在这里创建的新模块才由本版登记原生释放能力。
  if (window[MSP_GLOBAL.wasmInstance]) {
    return window[MSP_GLOBAL.wasmInstance];
  }
  if (window[MSP_GLOBAL.wasmInstancePromise]) {
    return window[MSP_GLOBAL.wasmInstancePromise];
  }
  window[MSP_GLOBAL.wasmInstancePromise] = (async () => {
    try {
      // 直接从内联字节实例化，避免把整段 Base64 地址留在网络记录或错误栈中。
      const ready = instantiatePageCodec(wasm, binary);
      const instance = await ready;
      pageCodecs.prepare(instance, ready);
      log.success('MSP Wasm', 'loading successfully!');
      window[MSP_GLOBAL.wasmInstance] = instance;
      return instance;
    } catch (error) {
      log.error('MSP Wasm', 'loading failed!');
      return false;
    } finally {
      window[MSP_GLOBAL.wasmInstancePromise] = null;
    }
  })();
  return window[MSP_GLOBAL.wasmInstancePromise];
};

// 沿用空闲预热时机。呼叫先到时复用同一份就绪任务，实际等待时长取决于设备与当前负载。
if (typeof window !== 'undefined' && window.requestIdleCallback) {
  window.requestIdleCallback(
    () => {
      loadWasm();
    },
    { timeout: 5000 },
  );
} else if (typeof window !== 'undefined') {
  setTimeout(() => {
    loadWasm();
  }, 3000);
}

// 只在本模块自己的 WebGL 实例中借用上传数据，第三方播放器仍取得独立副本。
const readYuv = createYuvUpload(WebglScreen.prototype);

/** 停止会清空 lang，未知语言也沿用播放器缺省的中文提示，避免在返回错误之前再次抛错。 */
function volumeUnavailable(lang) {
  const text = MspPlayer.i18n[lang]?.pcmPlayerNotInit ?? MspPlayer.i18n['zh-CN'].pcmPlayerNotInit;
  return new Error(text);
}

export class MspPlayer {
  // 只有本地独立播放的 WebCodecs 才需要缓存分时标参数。常用的 Worker 模式不额外创建该对象。
  #previewAccess;
  static i18n = {
    'zh-CN': {
      pcmPlayerNotInit: '音频播放器未初始化，请初始化后调用',
      loadWasmFile: '加载播放器资源文件',
      wasmLoadFailed: '加载播放器资源文件失败',
      videoConnecting: '视频连接中...',
      videoDecodeReadying: '连接成功，准备解码，即将开始播放...',
      videoDecodeStart: '开始解码...',
      videoCanplay: '视频准备就绪，即将开始播放...',
    },
    'en-US': {
      pcmPlayerNotInit: 'PCM player not initialized, please initialize before calling',
      loadWasmFile: 'Loading player resource file',
      wasmLoadFailed: 'Failed to load player resource file',
      videoConnecting: 'Video connecting...',
      videoDecodeReadying: 'Connected successfully, preparing to decode, will start playing...',
      videoDecodeStart: 'Start decoding...',
      videoCanplay: 'Video is ready, will start playing...',
    },
  };
  // 添加视频适配模式常量
  static VIDEO_FIT_MODE = {
    CONTAIN: 'contain', // 保持横纵比，完整显示视频（可能有黑边）
    FILL: 'fill', // 拉伸填满容器（可能变形）
  };
  static RENDER_MODE = {
    CANVAS: 'CANVAS',
    VIDEO: 'VIDEO',
  };

  static PROMISE_KEY_FRAME_TYPE_H264 = 5;
  static PROMISE_KEY_FRAME_TYPE_H265 = 19;

  /** 初始化独立播放器的媒体模式、外部回调与显示资源。由 Worker 提供音频时避免重复创建页端解码器。 */
  constructor(params = {}) {
    const {
      onLoadingSuccess = () => {},
      onLoadingFailed = () => {},
      onPlay = () => {},
      onPause = () => {},
      onStop = () => {},
      isMock = false,
      pauseStatus = false,
      audioSourceType = 'mic',
      canvasWidth = 1280, // 首次布局前的初始像素宽度，挂载后按容器调整。
      canvasHeight = 720,
      containerBox,
      showControls = true, // 新增参数用于控制是否显示播放控制栏
      rtpConfig = {},
      videoResizeMode = {},
      demo_wssflow_enable = false,
      audioDecodedInWorker = false, // 音频 RTP 由解码 worker 解码为 PCM 后回传（type=1），此时本播放器不加载主线程 wasm
      videoFormat = 'h264', // h264 或 h265，目前仅支持这两个
      playerConfig: {
        lang = 'zh-CN',
        showTipText = true,
        playConfig = {
          decodeType: false,
          renderMode: MspPlayer.RENDER_MODE.CANVAS,
          videoFitMode: MspPlayer.VIDEO_FIT_MODE.FILL, // 新增：视频适配模式
        },
        audioConfig = {
          inputCodec: 'Int16',
          channels: 1,
          sampleRate: 8000,
          audioVolume: 0.5,
          deviceId: undefined,
        },
        mediaMode = {
          video: true,
          audio: true,
        },
      } = {},
      playerDebug = {
        isSavedReceivedPCM: false,
      },
    } = params;
    this.showPlayerStatusTextOnce = onceRunner(this.showPlayerStatusText.bind(this));
    this.mediaMode = {
      video: mediaMode.video ?? true,
      audio: mediaMode.audio ?? true,
    };
    this.playerDebug = playerDebug;
    this.playerConfig = {
      lang,
      playConfig,
      audioConfig,
      showTipText,
    };

    this.playerConfig.playConfig.renderMode = playConfig.renderMode ?? MspPlayer.RENDER_MODE.CANVAS;
    this.playerConfig.audioConfig.channels = audioConfig.channels ?? 1;
    if (!this.mediaMode.video && !this.mediaMode.audio) return Error('至少要选择video或audio其中一个！');
    if (this.mediaMode.video && !containerBox) return Error('containerBox 不能为空!');
    this.audioSourceType = audioSourceType;
    this.rtpCID = rtpConfig.cid || 1;
    this.videoFormat = videoFormat;
    this.wasmInstance = null;
    this.videoResizeMode = videoResizeMode;
    this.demo_wssflow_enable = demo_wssflow_enable;
    this.audioDecodedInWorker = audioDecodedInWorker;
    var fitMode = MspPlayer.VIDEO_FIT_MODE.CONTAIN;

    if (this.videoResizeMode == 1) {
      fitMode = MspPlayer.VIDEO_FIT_MODE.FILL;
    }

    this.playConfig = {
      decodeType: playConfig.decodeType ?? false,
      systemType: playConfig.systemType ?? 'window',
      renderMode: playConfig.renderMode ?? MspPlayer.RENDER_MODE.CANVAS,
      videoFitMode: playConfig.videoFitMode ?? fitMode, // 保存视频适配模式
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
    // 音频透传对象和历史渲染器引用由每个实例独立保管。
    this.audioDataUploadCallbackFunc = null;
    this.audioDataUploadParam = null;
    this.nv12Render = null;
    this.rotateYUV420P = this.rotateYUV420P.bind(this);
    this.handleYUVData = this.handleYUVData.bind(this);
    this.handleAudioData = this.handleAudioData.bind(this);
    this.saveDemuxData = this.saveDemuxData.bind(this);
    this.handleDemuxData = this.handleDemuxData.bind(this);
    this.switchSpeaker = this.switchSpeaker.bind(this);
    this.setMediaMode = this.setMediaMode.bind(this);
    // 纯语音不依赖 VideoDecoder。只有请求浏览器解码的视频才执行环境检查，显式软件档沿用 WASM。
    this.useWebcodecs =
      this.mediaMode.video && !this.playConfig.decodeType && VideoStreamDecoder.checkEnvironment(false);

    // 全局能力记忆：本浏览器曾对某 codec 熔断（isConfigSupported 误报），
    // 后续呼叫直接 wasm 软解，跳过试错风暴
    const brokenCodecs = (window[MSP_GLOBAL.brokenCodecs] = window[MSP_GLOBAL.brokenCodecs] || []);
    const formatKey = VideoStreamDecoder.formatKey;
    if (this.useWebcodecs && brokenCodecs.some((codec) => formatKey(codec) === formatKey(this.videoFormat))) {
      console.warn(
        `[MspPlayer] codec ${this.videoFormat} was circuit-broken before in this browser, using wasm decode directly.`,
      );
      this.useWebcodecs = false;
    }

    // 解码模式：0--软解  1--硬解
    this.decodeMode = this.useWebcodecs ? 1 : 0;
    // 是否需要页端解码必须等平台限制判断结束。专用线程已解码时不重复占用原生解码器。

    // 根据系统和编码格式自适应解码方式，H265在arm系统中，目前只使用wasm解码
    if ('h265' == this.videoFormat && !this.playConfig.systemType.includes('window')) {
      this.decodeMode = 0; // 解码模式：0--软解  1--硬解
      this.useWebcodecs = false;
    }
    if (this.useWebcodecs && !this.audioDecodedInWorker) {
      // 真实浏览器可能在支持查询成功后仍拒绝 configure。保留原有 WASM 回退，已停止的播放器无需重试。
      this.#initWebCodecsDecoder().catch((error) => {
        if (!this.stopStatus) this.#fallbackToWasmDecode(this.videoFormat, error);
      });
    }
    this.rotationAngle = 0;
    // 构造未完成时上级还没有获得实例，渲染、音频或监听任一步失败都必须在这里回收。
    try {
      createPlayerRender(this, containerBox, MspPlayer.RENDER_MODE);
      this.#initAudioPlayer(audioConfig);
      // 一般视频已经在专用线程交付音频，不为每个监控再建立一只页端 WASM 解码器。
      if (this.audioDecodedInWorker) this.wasmLoadingStatus = false;
      else this.#initLoader();
      this.drawFirstImageOver = false;
      if (containerBox != undefined) this.#setupResizeObserver();
      if (!this.stopStatus && this.containerBox) mountedPlayers.set(this.containerBox, this);
    } catch (error) {
      // 不触发业务 onStop，不覆盖最先发生的初始化错误。异步解码器在看到 stopStatus 后不再重试。
      this.stopStatus = true;
      try {
        finishPlayerStop([
          () => this.pcmPlayer?.destroy(),
          () => this.webVideoCodecsDecoder?.close(),
          () => this.#releaseDecoderCallbacks(),
          () => releasePlayerRender(this, () => this.#clearResizeState()),
          () => this.#initData(),
        ]);
      } catch (cleanupError) {
        console.warn('[MspPlayer] 构造失败后的清理异常', cleanupError?.name);
      }
      throw error;
    }
  }

  // 添加设置旋转角度的方法
  /**
   * 设置旋转角度
   * @param {number} direction 旋转方向，0为顺时针，1为逆时针
   * 旋转角度范围为-360到360度
   */
  setRotationAngle(direction) {
    if (direction === 0) {
      this.rotationAngle += 90;
    } else if (direction === 1) {
      this.rotationAngle -= 90;
    }
    // 限制旋转角度在-360到360之间
    if (this.rotationAngle > 360) {
      this.rotationAngle -= 720;
    } else if (this.rotationAngle < -360) {
      this.rotationAngle += 720;
    }
  }

  /**
   * 设置画面比例模式
   * @param {string|number} mode - 画面比例模式。
   *                              传入 '0' 或 'contain' 表示自适应 (CONTAIN)。
   *                              传入 '1' 或 'fill' 表示拉伸填满 (FILL)。
   *                              (注：根据当前定义，没有 'cover' 模式)
   */
  setVideoWindowMode(mode) {
    // GL 渲染通道（wasm 软解 / 降级后 webcodecs 软解）没有 canvasCtx，但同样要支持画面模式切换
    if (!this.playConfig || (!this.canvasCtx && !this.gl)) {
      console.warn('Player not initialized. Cannot set video window mode.');
      return;
    }

    let newFitMode;
    const modeStr = String(mode).toLowerCase().trim();

    switch (modeStr) {
      case '1':
      case 'fill':
        newFitMode = MspPlayer.VIDEO_FIT_MODE.FILL;
        break;

      case '0':
      case 'contain':
      default:
        newFitMode = MspPlayer.VIDEO_FIT_MODE.CONTAIN;
        break;
    }

    if (this.playConfig.videoFitMode === newFitMode) {
      return;
    }

    this.playConfig.videoFitMode = newFitMode;

    if (this.canvas) {
      this.canvas.dataset.fitMode = newFitMode;
    }

    if (this.containerBox) {
      const currentWidth = this.containerBox.clientWidth;
      const currentHeight = this.containerBox.clientHeight;
      this.handleResize(currentWidth, currentHeight);
    } else {
      console.warn('Container box not found. Cannot trigger resize.');
    }
  }
  /**
   * Demo 分辨率按钮只改变本地显示区域，不重设媒体码流。无容器时直接返回。
   * @param {number} width 目标显示宽度，单位为 CSS 像素。
   * @param {number} height 目标显示高度，单位为 CSS 像素。
   */
  changeVideResolution(width, height) {
    const box = this.containerBox;
    if (!box) return;
    // DEMO 悬浮窗场景（.fw-window 内）：调整外层窗口尺寸，容器保持 100% 跟随窗口。
    // 若把容器写成固定 px，之后再拖动窗口右下角缩放时画面不再跟随窗口（问题 b）。
    const win = box.closest ? box.closest('.fw-window') : null;
    if (win) {
      const body = win.querySelector('.fw-body');
      // 窗口除画面外的固定开销（标题栏 + 边框），用于把目标画面尺寸换算成窗口尺寸
      const chromeHeight = win.offsetHeight - (body ? body.clientHeight : win.offsetHeight);
      const chromeWidth = win.offsetWidth - (body ? body.clientWidth : win.offsetWidth);
      // 目标分辨率可能超过屏幕，按窗口当前位置收缩到视口内：
      // 必须同时考虑窗口 left/top，否则右下角拖拽热区会落到视口外，改完分辨率后无法继续拖动缩放
      const winRect = win.getBoundingClientRect();
      const maxWidth = Math.max(320, window.innerWidth - winRect.left - 8);
      const maxHeight = Math.max(206, window.innerHeight - winRect.top - 8);
      const targetWidth = Math.min(width + chromeWidth, maxWidth);
      const targetHeight = Math.min(height + chromeHeight, maxHeight);
      win.style.width = targetWidth + 'px';
      win.style.height = targetHeight + 'px';
      // 画面容器始终跟随窗口，右下角拖拽缩放继续生效
      box.style.width = '100%';
      box.style.height = '100%';
      // 窗口尺寸变化由 ResizeObserver 防抖后按最终尺寸刷新一次画布，这里跳过去重拦截
      this._resizeKey = null;

      return;
    }
    // 只有明确标记的联调台网格限制显示范围。百分比随单画面和多画面切换重新计算，
    // 避免记住上一格的宽高或隐藏时读到的零尺寸。挂断或换容器时由 releaseHostStyles 归还原值。
    if (box.dataset?.icpResolution === 'bounded') {
      useHostStyle(this, box, 'width', `min(100%, ${width}px)`);
      useHostStyle(this, box, 'height', `min(100%, ${height}px)`);
      return;
    }
    // 直接接入播放器的旧上级仍按固定像素控制窗口。
    box.style.width = width + 'px';
    box.style.height = height + 'px';
  }

  /**
   * 处理画布大小变化
   * @param {number} width - 宽度
   * @param {number} height - 高度
   */
  handleResize(width, height) {
    // 添加安全检查
    if (!this.canvas) {
      console.warn('Canvas 尚未初始化，跳过尺寸调整');
      return;
    }

    // 使用设备像素比来提高清晰度（可选：如果性能允许，可以启用 DPR）
    const deviceDpr = window.devicePixelRatio || 1;
    // 限制最大 DPR，避免在超高分屏/低性能设备上过度放大
    const dpr = Math.min(deviceDpr, 2);

    // 容器尺寸由上层调用方决定（约定为 4 的倍数），实际布局可能带有小数偏差。
    // 若把容器尺寸原样回写 canvas，容器会随 canvas 变化再次触发 ResizeObserver，
    // 形成“写画布尺寸 -> 容器变化 -> 再写画布尺寸”的循环，导致画面尺寸持续变化，
    // 且每轮重设 canvas.width/height 会清空画布内容造成闪烁。
    // 这里对 CSS 尺寸取整并以“宽x高@dpr”去重，尺寸无实质变化时不再重设画布。
    width = Math.round(width);
    height = Math.round(height);
    // 容器被隐藏（如切页签）时尺寸为 0：保持画布原尺寸和内容不动，
    // 否则切回来还要重设一次画布尺寸，内容被清空后会黑一下直到下一帧
    if (width < 1 || height < 1) return;
    const resizeKey = `${width}x${height}@${dpr}`;
    if (this._resizeKey === resizeKey) return;
    this._resizeKey = resizeKey;
    // 重设 canvas.width/height 会清空画布内容，强制下一帧重建清屏带
    this._clearKey = null;

    this.dpr = dpr;
    this.renderCanvasWidth = width;
    this.renderCanvasHeight = height;

    // 设置 canvas 内部分辨率
    this.canvas.width = width * dpr;
    this.canvas.height = height * dpr;
    // 宽度/高度均由 CSS 100% 跟随容器：拖动缩放窗口期间画布位图不重建（由 CSS 拉伸显示），
    // 鼠标释放后再按最终尺寸重建一次，避免固定 px 导致拖动过程中画面不跟随窗口
    this.canvas.style.height = '100%';
    this.glWidth = width;
    this.glHeight = height;

    // 基础变换绑定 DPR，避免后续 draw 时再被 CSS 缩放导致锯齿
    if (this.canvasCtx) {
      this.canvasCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.canvasCtx.imageSmoothingEnabled = true;
      this.canvasCtx.imageSmoothingQuality = 'high';

      // 重设 canvas.width/height 会清空画布，主动填黑底避免下一帧绘制前暴露残影
      this.canvasCtx.fillStyle = '#000000';
      this.canvasCtx.fillRect(0, 0, width, height);
    }

    // CSS 显示尺寸保持不变（由 100% 控制，确保 canvas 填满容器）
    // 注意：不再设置固定的 px 值，让 CSS 的 100% 自动适配

    // 处理尺寸变化的逻辑
  }

  /**
   * 画布脱离文档时重新挂载。
   * 页面切换页签时，框架可能销毁并按原 id 重建播放容器，画布随旧容器脱离文档，
   * 之后每帧仍绘制在脱离文档的画布上，页面表现为黑屏。
   * 这里按容器 id 找到新容器，重新挂载画布并重新监听尺寸（旧容器的监听已失效）。
   */
  #ensureMounted() {
    if (!this.canvas || !this.containerBoxId || this.canvas.isConnected) return;
    const containerBox = document.getElementById(this.containerBoxId);
    if (!containerBox || this.stopStatus) return;
    const owner = mountedPlayers.get(containerBox);
    if (owner && owner !== this) return;
    // 忽略旧容器最后一次尺寸通知，防止其防抖任务在新容器上重放旧尺寸。
    this.#clearResizeState();
    if (mountedPlayers.get(this.containerBox) === this) mountedPlayers.delete(this.containerBox);
    mountedPlayers.set(containerBox, this);
    // 同名容器重建时先归还旧节点，不能等最终 stop 才让旧页签恢复原布局。
    releaseHostStyles(this);
    this.containerBox = containerBox;
    useHostStyle(this, containerBox, 'position', 'relative');
    if (this.statusTextDiv && this.statusTextDiv.parentElement !== containerBox) {
      containerBox.appendChild(this.statusTextDiv);
    }
    // 容器若被整棵克隆，会带一份没有绘图上下文、id 相同的画布副本，需移除以免与真画布叠放；
    // 页面或其他组件放在容器里的其他 canvas 不属于本播放器，不能动
    Array.from(containerBox.children).forEach((child) => {
      if (child !== this.canvas && child.tagName === 'CANVAS' && child.id === this.canvasId) child.remove();
    });
    containerBox.appendChild(this.canvas);
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver.observe(containerBox);
    }
    if (containerBox.clientWidth > 0 && containerBox.clientHeight > 0) {
      this.handleResize(containerBox.clientWidth, containerBox.clientHeight);
    }
    console.warn('[MspPlayer] player container was rebuilt, video canvas remounted. id:', this.containerBoxId);
  }

  /** 监听宿主尺寸变化。第一次可见立即适配，连续变化时只保留最后一帧，退出由 #clearResizeState 取消。 */
  #setupResizeObserver() {
    // 创建ResizeObserver实例
    this.resizeObserver = new ResizeObserver((entries) => {
      entries.forEach((entry) => {
        // disconnect 前已排队的旧回调不能在挂断或重挂后再次创建定时器。
        if (this.stopStatus || !this.canvas || entry.target !== this.containerBox) return;
        const { width, height } = entry.contentRect;

        // 第一次变为可见或开始拖动时立即适配。连续变化时交给 200 ms 尾部刷新，
        // 避免重复改写画布尺寸。隐藏或收到初始相同尺寸时不保留额外的整帧。
        if (width < 1 || height < 1) {
          this.#clearResizeState();
          return;
        }
        if (this._pendingResizeWidth == null) {
          const before = this._resizeKey;
          this.handleResize(width, height);
          if (this._resizeKey === before) return;
        }
        this._pendingResizeWidth = width;
        this._pendingResizeHeight = height;
        if (this._resizeDebounceTimer) clearTimeout(this._resizeDebounceTimer);
        this._resizeDebounceTimer = setTimeout(() => {
          this._resizeDebounceTimer = null;
          const w = this._pendingResizeWidth;
          const h = this._pendingResizeHeight;
          if (this.stopStatus || w == null || h == null) return;
          this._pendingResizeWidth = null;
          this._pendingResizeHeight = null;
          // 尺寸与隐藏前（或拖动前）一致时由 handleResize 去重跳过，不重设画布，
          // 否则切回页签时画布内容会被清空，黑一下直到下一帧
          const bitmapWidth = this.canvas ? this.canvas.width : 0;
          const bitmapHeight = this.canvas ? this.canvas.height : 0;
          this.handleResize(w, h);
          this.#redrawKeptFrame(bitmapWidth, bitmapHeight);
        }, 200);
      });
    });

    // 开始观察目标元素（纯音频模式未创建渲染容器，无需监听）
    if (this.containerBox) this.resizeObserver.observe(this.containerBox);
  }

  /**
   * 画布按新尺寸重建后重绘保留的最新一帧。
   * 重设 canvas.width/height 会清空内容，下一帧到来前会黑一下；尺寸调整待定期间保留的帧用完即释放。
   */
  #redrawKeptFrame(bitmapWidth, bitmapHeight) {
    const resized = !!this.canvas && (this.canvas.width !== bitmapWidth || this.canvas.height !== bitmapHeight);
    try {
      if (resized && this.canvasCtx && this._keptFrame) {
        this.handleFrame(this._keptFrame, false);
      } else if (resized && this.gl && !this.__glInvalid && this.__renderMode === 'gl-frame') {
        // WebGL 的上一帧已在单纹理里，不再拷贝一份位图，也不借用已关闭的 VideoFrame。
        this.gl.renderVideoFrame(null, this.playConfig.videoFitMode, this.rotationAngle);
      } else if (resized && this.gl && !this.__glInvalid && this._keptYuv) {
        this.gl.renderImg(this._keptYuv.width, this._keptYuv.height, this._keptYuv.data, this.playConfig.videoFitMode);
      }
    } catch (e) {
      console.warn('[MspPlayer] redraw kept frame after resize failed:', e);
    } finally {
      this.#clearResizeState();
    }
  }

  /** 尺寸稳定、容器重建、隐藏和停止共用同一清理路径，最多保留一帧，并释放临时画布位图。 */
  #clearResizeState() {
    if (this._resizeDebounceTimer != null) clearTimeout(this._resizeDebounceTimer);
    this._resizeDebounceTimer = null;
    this._pendingResizeWidth = null;
    this._pendingResizeHeight = null;
    this._keptFrame = null;
    if (this._keptCanvas) {
      this._keptCanvas.width = 0;
      this._keptCanvas.height = 0;
      this._keptCanvas = null;
    }
    this._keptYuv = null;
  }

  /**
   * 初始化webcodecs解码器
   */
  async #initWebCodecsDecoder() {
    const config = {
      onDecodeError: (error) => {
        // 换代后不能拼上旧代尚未送出的参数集。
        if (error?.restart || this.webVideoCodecsDecoder?.decoder?.state === 'closed') this.#previewAccess = undefined;
        console.error('解码错误:', error);
      },
      onStatusChange: (statusInfo) => {
        // 可以在这里更新UI显示当前状态
        switch (statusInfo.status) {
          case 'waiting_keyframe':
            // 等待关键帧
            this.showPlayerStatusText(MspPlayer.i18n[this.lang].videoDecodeReadying);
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
        this.showPlayerStatusText(MspPlayer.i18n[this.lang].videoCanplay, 2000);
      },
      // 熔断回调：浏览器实际不支持该 codec（isConfigSupported 误报），
      // 切换到 wasm 软解码，避免错误风暴死循环
      onCircuitBreak: (codec, error) => {
        this.#fallbackToWasmDecode(codec, error);
      },
    };
    this.webVideoCodecsDecoder = new VideoStreamDecoder(config);
    // 原生解码输出回调的 finally 负责 close，页端绘制只借用该帧。
    await this.webVideoCodecsDecoder.init(this.videoFormat, this.playConfig.systemType, (frame) =>
      this.handleFrame(frame, false),
    );
  }

  /**
   * WebCodecs 解码器熔断后回退 wasm 软解码
   * （Firefox 等浏览器 isConfigSupported 误报支持 H265，实际 decode 持续失败）
   * 切换方式：decodeMode 1→0 后重新 _InitDecoder，wasm 改为内部软解输出 YUV，
   * RTP 数据流不变（仍经 _PushAvcStream 入 wasm），无需重建媒体通道。
   */
  #fallbackToWasmDecode(codec, failure) {
    if (this.stopStatus || !this.useWebcodecs) return;
    console.warn(
      `[MspPlayer] WebCodecs decoder circuit broken (codec=${codec}), falling back to wasm software decode.`,
    );
    // 全局能力记忆：同一浏览器会话内后续呼叫直接 wasm 软解，跳过试错风暴
    const brokenCodecs = (window[MSP_GLOBAL.brokenCodecs] = window[MSP_GLOBAL.brokenCodecs] || []);
    const key = VideoStreamDecoder.formatKey(codec);
    if (failure?.name !== 'TimeoutError' && !brokenCodecs.some((item) => VideoStreamDecoder.formatKey(item) === key)) {
      brokenCodecs.push(key);
    }
    this.showPlayerStatusText(MspPlayer.i18n[this.lang].videoDecodeReadying, 2000);
    try {
      if (this.webVideoCodecsDecoder) {
        try {
          this.webVideoCodecsDecoder.close();
        } catch (e) {
          /* ignore */
        }
        this.webVideoCodecsDecoder = null;
      }
      this.#previewAccess = undefined;
      this.useWebcodecs = false;
      this.decodeMode = 0;
      // 浏览器已给旧画布分配 2D 上下文。先尝试换成可接收三平面数据的画布，临时失败仍继续下行。
      ensureLocalYuvOutput(this);
      if (this.wasmInstance) {
        this.#registerDecoderCallbacks();
      } else {
        console.warn('[MspPlayer] wasm not ready yet; decodeMode=0 will be used when it loads.');
      }
    } catch (e) {
      console.error('[MspPlayer] fallback to wasm decode failed:', e);
    }
  }

  /** 等待共享模块并按实例登记原解码回调。若加载期间已经挂断，不通知旧调用方也不回放积压包。 */
  async #initLoader() {
    this.showPlayerStatusText(MspPlayer.i18n[this.lang].loadWasmFile);
    let wasmInstance;
    if (window[MSP_GLOBAL.wasmInstance]) {
      wasmInstance = window[MSP_GLOBAL.wasmInstance];
    } else {
      wasmInstance = await loadWasm();
    }
    // await 期间可能已被 stop()：不能再注册回调（会覆盖存活播放器）；需先于加载失败分支，stop() 已清空 onLoadingFailed
    if (this.stopStatus) return;
    if (!wasmInstance) {
      this.showPlayerStatusText(MspPlayer.i18n[this.lang].wasmLoadFailed);
      return this.onLoadingFailed();
    }
    this.wasmLoadingStatus = false;
    this.wasmInstance = wasmInstance;
    // 注册失败按加载失败处理，避免“已就绪但无画面”且上层无感知
    if (!this.#registerDecoderCallbacks()) return this.onLoadingFailed();
    this.onLoadingSuccess();

    // wasm 就绪：补投冷启动期间缓冲的下行 RTP（wasm 编译期到达的音频不再丢失）
    if (this._pendingRtp && this._pendingRtp.length > 0) {
      const pending = this._pendingRtp;
      this._pendingRtp = null;
      for (const rtp of pending) {
        // 单包异常不能中断初始化流程（#initLoader 未被 await，否则成为未捕获的 promise 拒绝）
        try {
          this.play(rtp);
        } catch (e) {
          console.error('[MspPlayer] flush buffered RTP failed, drop the rest:', e);
          break;
        }
      }
    }
  }

  /** 申请成为本堆的当前解码消费者。注册失败交原加载失败分支，不能覆盖上一位窗口。 */
  #registerDecoderCallbacks() {
    try {
      pageCodecs.activate(this.wasmInstance, this);
      return true;
    } catch (error) {
      console.error('[MspPlayer] register decoder callbacks failed:', error);
      return false;
    }
  }

  /** 最后一个窗口释放原生解码器。有其它存活窗口时恢复上一位，延续旧版记录错误后继续清理的行为。 */
  #releaseDecoderCallbacks() {
    try {
      pageCodecs.release(this.wasmInstance, this);
    } catch (error) {
      console.error('[MspPlayer] restore decoder callbacks to live player failed:', error);
    }
  }

  /** 按原编码格式判断是否为可独立解码的关键帧。 */
  #isKeyFrame(frameType) {
    if (this.videoFormat == 'h264') {
      return MspPlayer.PROMISE_KEY_FRAME_TYPE_H264 == frameType;
    }
    return MspPlayer.PROMISE_KEY_FRAME_TYPE_H265 == frameType;
  }

  /** 只对含音频的话路创建播放设备，保留原采样率、音量与显式延迟配置。 */
  #initAudioPlayer(audioConfig) {
    // 只有在启用音频时才初始化音频播放器
    if (!this.mediaMode.audio) {
      return;
    }

    this.pcmPlayer = new PCMPlayer({
      inputCodec: audioConfig.inputCodec,
      channels: audioConfig.channels,
      sampleRate: audioConfig.sampleRate,
      flushTime: audioConfig.flushTime,
      deviceId: audioConfig.deviceId,
      maxDelay: audioConfig.maxDelay,
    });
    if (typeof audioConfig.audioVolume === 'number' && audioConfig.audioVolume >= 0) {
      this.pcmPlayer.volume(audioConfig.audioVolume);
    }
  }
  /** 只为已开启调试的通话导出收到的 PCM，保留原文件名。 */
  savePcmChunks() {
    if (this.playerDebug.isSavedReceivedPCM)
      downloadChunks(this.pcmChunks, 'audio/pcm', 'player_received_audio_' + Date.now() + '.pcm');
  }
  /** 兼容独立调用方的旋转入口。返回值的 I420 排列与旧版一致。 */
  rotateYUV420P(yuvData, width, height, angle) {
    return rotatePixels(yuvData, width, height, angle);
  }

  /** 按输入来源读取紧凑 I420 字节，必要时旋转，缩放期间仅持有最后一帧的安全副本。 */
  handleYUVData(start, size, pts, width, height, timestamp, type = 0) {
    if (!this.mediaMode.video) return;
    // type 0 要读 wasm 堆；audioDecodedInWorker 模式下页面不加载 wasm，只支持 type 1（数据由解码 worker 传入）
    if (this.stopStatus || (!this.wasmInstance && (0 === type || !this.audioDecodedInWorker))) return; // 同一共享堆可服务多次通话，已退出的播放器拒绝在途回调。

    this.#ensureMounted();
    // 构造成功的 WebglScreen 也可能没有上下文。先确认有实际输出通道，避免在整帧复制或旋转后才丢弃。
    if (!this.audioDecodedInWorker && !this.useWebcodecs && !ensureLocalYuvOutput(this) && !this.canvasCtx) return;
    // 仅在 GL 不可用且已取得二维画布时使用临时 VideoFrame。原路径仍按三平面同步上传。
    if (!this.gl) {
      if (this.canvasCtx) drawPlanarOnCanvas(this, start, size, width, height, type);
      return;
    }
    this.glWidth = width;
    this.glHeight = height;
    let u8s;
    let output = null;
    switch (type) {
      case 0:
        u8s = this.wasmInstance.HEAP8.subarray(start, start + size);
        output = new Uint8Array(u8s);
        break;
      case 1:
        // 只在同步、紧凑、未旋转且未替换渲染器的上传路径借用完整块，其余输入仍复制。
        output = readYuv(this, start, size, width, height);
        break;
      default:
        break;
    }
    let finalOutput = output;
    if (this.rotationAngle != 0) {
      // 旋转角度不为0
      let normalizedRotation = ((this.rotationAngle % 360) + 360) % 360;
      // 根据旋转角度处理YUV数据
      if (normalizedRotation == 90 || normalizedRotation == 270) {
        // 交换宽高
        this.glWidth = height;
        this.glHeight = width;
      }
      finalOutput = this.rotateYUV420P(output, width, height, normalizedRotation);
    }
    // 待重绘的像素需要活到下一次尺寸稳定。堆视图在上面已复制，Worker 的 ArrayBuffer
    // 可能被调用方复用，只有这种情况下才额外复制一次，避免保留后续会被覆盖的数据。
    if (this._pendingResizeWidth != null) {
      // 借来的整块视图和 ArrayBuffer 共享外部存储，跨过尺寸防抖回调前必须保存独立副本。
      const data = finalOutput === start || finalOutput.buffer === start ? finalOutput.slice() : finalOutput;
      this._keptYuv = { data, width: this.glWidth, height: this.glHeight };
    }
    // 旧自定义输出可能返回 undefined。仅在内建 GL 明确拒绝时跳过首帧通知。
    if (this.gl.renderImg(this.glWidth, this.glHeight, finalOutput, this.playConfig.videoFitMode) === false) return;
    if (this.playerDebug.isSavedReceivedPCM) this.addFrame(output);
    if (false == this.drawFirstImageOver) {
      this.drawFirstImageOver = true;
    }
  }

  /**
   * type=0 只在回调内借 WASM 堆，type=1 读取解码线程的独占字节。保留旧参数名 pts，
   * .090 的原生音频回调第三个值实际为 32 位 cid，不能用作 8 kHz 时间戳或判断播放归属。
   * 上级可能在透传回调里改写数据、再次送包或直接挂断，因此只有无透传且不存档时才可零中转播放。
   */
  handleAudioData(start, size, pts, type = 0) {
    if (!this.mediaMode.audio || this.audioSourceType !== 'mic' || this.stopStatus) return;
    if (type === 0 && !this.wasmInstance) return;
    const bytes =
      type === 0 ? pcmBytes(this.wasmInstance.HEAP8.subarray(start, start + size), size) : pcmBytes(start, size);
    const upload = typeof this.audioDataUploadCallbackFunc === 'function';
    const debug = this.playerDebug.isSavedReceivedPCM;
    const samples = readPcmSamples(bytes, upload || debug);
    if (upload) {
      this.audioDataUploadParam.value.data = new Uint8Array(bytes);
      this.audioDataUploadParam.value.format = 'PCM';
      this.audioDataUploadCallbackFunc(this.audioDataUploadParam);
      if (this.stopStatus) return;
    }
    if (debug) this.pcmChunks.push(samples);
    if (!this.pauseStatus && samples.length) this.pcmPlayer.feed(samples);
  }

  /** 仅在调试开关启用时记录收到的压缩码流，帧类型由解复用回调提供。 */
  saveDemuxData(videoH264H265Data, frametype) {
    if (!this.playerDebug.isSavedReceivedPCM) return;
    const isKeyFrame = this.#isKeyFrame(frametype);
    this.h264Chunks.push({
      data: videoH264H265Data,
      keyFrame: isKeyFrame,
    });
  }

  /** 将页端独立播放时解复用的压缩帧交给 WebCodecs，停流后拒绝旧回调。 */
  handleDemuxData(start, size, frametype, timestamp, type = 0) {
    if (!this.wasmInstance || this.stopStatus) return; // 同一共享堆可服务多次通话，已退出的播放器拒绝在途回调。
    let u8s;
    let videoData = null;
    switch (type) {
      case 0:
        u8s = this.wasmInstance.HEAP8.subarray(start, start + size);
        videoData = new Uint8Array(u8s);
        break;
      case 1:
        videoData = new Uint8Array(start);
        break;
      default:
        break;
    }
    const isKeyFrame = this.#isKeyFrame(frametype);
    if (this.playerDebug.isSavedReceivedPCM) {
      this.h264Chunks.push({
        data: videoData,
        keyFrame: isKeyFrame,
      });
    }
    // 透传和调试继续保留旧帧型。预览只将带有效切片的访问单元交给浏览器，不以 SPS/VPS 解除等待。
    if (!videoData || !this.webVideoCodecsDecoder) return;
    const access = (this.#previewAccess ??= new PreviewAccess());
    const key = access.inspect(videoData, VideoStreamDecoder.formatKey(this.videoFormat) === 'h264');
    if (key === undefined) return;
    // 独立播放可能早于能力探测完成或正处于浏览器自动重建，不能把切片交给已关闭的实例。
    if (
      this.webVideoCodecsDecoder.decoder?.state !== 'configured' ||
      (!key && !this.webVideoCodecsDecoder.keyFrameReceived)
    ) {
      access.skipPicture(videoData);
      return;
    }
    this.webVideoCodecsDecoder.decode(access.forDecode(videoData), performance.now(), key);
  }

  handleFrame = (videoFrame, closeFlag = true) => {
    // 由页面分发时只借用帧，多个窗口共享同一 VideoFrame，最后由分发层关闭。
    // 直接调用仍沿用 closeFlag 的约定，WebGL 路径同样在重挂完成后才绘制。
    if (this.stopStatus || !this.canvasCtx) {
      try {
        if (this.stopStatus || !this.gl || this.__glInvalid || this.__renderMode !== 'gl-frame') return;
        this.#ensureMounted();
        if (!this.gl.renderVideoFrame(videoFrame, this.playConfig.videoFitMode, this.rotationAngle)) {
          throw new Error('WebGL 视频帧绘制失败');
        }
      } finally {
        if (closeFlag) videoFrame?.close();
      }
      return;
    }
    try {
      if (!this.canvasCtx.isContextLost?.()) this.#drawFrame2D(videoFrame);
    } finally {
      if (closeFlag) videoFrame?.close();
    }
  };

  /** 同步借用画面输入，按原旋转、设备像素比与黑边模式绘制；异常也要恢复变换矩阵。 */
  #drawFrame2D(videoFrame) {
    this.#ensureMounted();
    drawVideoFrame(this, videoFrame);
  }

  // 6. CSS 方式实现旋转 (简单但可能影响性能)
  applyCSSRotation(angle) {
    if (!this.canvas) return;

    // 移除之前的旋转类
    this.canvas.classList.remove('rotate-0', 'rotate-90', 'rotate-180', 'rotate-270');

    // 添加对应的旋转类
    this.canvas.classList.add(`rotate-${angle}`);

    // 或者直接设置transform样式
    this.canvas.style.transform = `rotate(${angle}deg)`;
    this.canvas.style.transformOrigin = 'center center';
  }

  /** 保持原显示模式和坐标返回值。旋转后先交换可见宽高，再计算目标像素矩形。 */
  calculateRenderDimensions(videoWidth, videoHeight, canvasWidth, canvasHeight, fitMode, swapAxes = false) {
    return renderDimensions(
      MspPlayer.VIDEO_FIT_MODE,
      videoWidth,
      videoHeight,
      canvasWidth,
      canvasHeight,
      fitMode,
      swapAxes,
    );
  }

  /** 更新后续画面的适配方式。停止时已释放播放配置，迟到的窗口布局回调直接结束。 */
  setVideoFitMode(fitMode) {
    if (this.stopStatus) return;
    if (Object.values(MspPlayer.VIDEO_FIT_MODE).includes(fitMode)) {
      this.playConfig.videoFitMode = fitMode;
    } else {
      console.warn('Invalid video fit mode:', fitMode);
    }
  }

  /** 独立调用方的多级降采样方法，绘制到当前画布，不负责关闭输入帧。 */
  multiStepDownsample(source, x, y, targetWidth, targetHeight) {
    drawDownsampled(this.canvasCtx, source, x, y, targetWidth, targetHeight);
  }

  /** 保持旧的布尔含义，true 代表模块仍在加载。 */
  getWasmLoadingStatus() {
    return this.wasmLoadingStatus;
  }

  /** 更新本路提示文字，指定毫秒时长时由视图登记统一撤销延后清理。 */
  showPlayerStatusText(tipText = '', duration) {
    if (this.statusTextDiv && this.playerConfig.showTipText) {
      this.statusTextDiv.textContent = '';
      this.statusTextDiv.textContent = tipText;
      if (typeof duration === 'number') {
        playerViews.clearLater(this, duration);
      }
    }
  }

  /** 视频播放器创建后挂载一次。停止回调可能在容器清空前重入，旧实例不能再向宿主追加节点。 */
  mount() {
    if (this.stopStatus || !this.mediaMode.video) return;
    // 将视频元素添加到容器
    this.containerBox.appendChild(this.canvas || this.video);
    // 如果需要显示播放控制栏，创建控制按钮
    this.showPlayerStatusText('');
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
    if (!this.wasmInstance) {
      // 原独立播放路径最多缓存 200 包，加载中挂断由 #initData 清空。纯语音满载后只保留最新的连续一段，
      // 含视频时仍保留从开头进入的参数集和关键帧，不能从任意分片中途开始。
      const pending = (this._pendingRtp ??= []);
      if (pending.length >= 200 && !this.mediaMode.video) pending.shift();
      if (pending.length < 200) pending.push(videoOriginData);
      return;
    }
    const instance = this.wasmInstance;
    const bytes = videoOriginData instanceof Uint8Array ? videoOriginData : new Uint8Array(videoOriginData);
    withCodecInput(instance, bytes, (pointer, length) => {
      // 在原生栈内按本次送包的播放器交付。异步延迟或使用最后注册者都会把其它通话的声音送错窗口。
      pageCodecs.pushPacket(instance, this, pointer, length);
    });
    if (!this.stopStatus) this.onPlay();
  }

  /**
   * 设置音量。停止后语言和播放节点均已回收，沿用原来返回错误对象的同步约定。
   * @param {Number} audioVolume 非负音量值
   * @returns {Error|undefined} 缺少输出节点时返回错误，其余情况沿用无返回值的行为。
   */
  volume(audioVolume) {
    if (!this.pcmPlayer) return volumeUnavailable(this.lang);
    if (typeof audioVolume === 'number' && audioVolume >= 0) this.pcmPlayer.volume(audioVolume);
  }

  /**
   * 查询当前输出节点的音量，挂断后不重新创建设备。
   * @returns {Number|Error} 当前音量，或无可用播放节点的错误对象。
   */
  getVolume() {
    if (!this.pcmPlayer) return volumeUnavailable(this.lang);
    return this.pcmPlayer.getVolume();
  }
  /**
   * 暂停渲染和声音，可反复调用，切换暂停、恢复状态
   * @returns void
   */
  pause() {
    // stop() 会清空 onPause/pcmPlayer，已停止的播放器不能再操作
    if (this.stopStatus || (!this.wasmInstance && !this.audioDecodedInWorker)) return Error('请先加载wasm!');
    this.pauseStatus = !this.pauseStatus;
    this.onPause(this.pauseStatus);
    // onPause 允许同步挂断或换设备。只操作回调返回时仍归本路的输出，保留旧入口的同步返回方式。
    const output = this.pcmPlayer;
    if (!output || this.stopStatus) return;
    const operation = this.pauseStatus ? output.pause() : output.continue();
    // 快速暂停、恢复后立即挂断时，浏览器可能先关闭 AudioContext 再拒绝之前的异步操作。
    // 不把已经退出的设备错误抛到宿主页面，也不靠重试去唤醒新设备。仍活跃的设备失败仅记录本地类别。
    operation?.catch?.((error) => {
      if (!output.closed) console.warn('[MspPlayer] 音频暂停或恢复未完成', error?.name);
    });
  }

  /**
   * 停止接口，停止渲染和声音，需要重新实例化MspPlayer后才能重新播放
   * @returns void
   */
  stop() {
    // 允许上级在 onStop 内同步挂断或重开另一实例；本实例只释放一次，保留未加载时原 Error 返回。
    if (this.stopStatus) return this.wasmInstance || this.audioDecodedInWorker ? undefined : Error('请先加载wasm!');
    const pending = !this.wasmInstance && !this.audioDecodedInWorker;
    playerViews.stop(this, () => this.#stopResources(pending));
    if (pending) return Error('请先加载wasm!');
  }

  /** 独立回收上级回调、音频、原生解码器和渲染目标。某一步同步抛错时仍执行其余步骤并交还首个异常。 */
  #stopResources(pending) {
    this.stopStatus = true;
    finishPlayerStop([
      () => cancelSpeaker(this),
      () => this.#saveVideoDebug(),
      () => {
        if (this.playerDebug.isSavedReceivedPCM) this.savePcmChunks();
      },
      () => {
        if (!pending) this.onStop();
      },
      () => this.pcmPlayer?.destroy(),
      () => this.webVideoCodecsDecoder?.close(),
      () => {
        // 同号新播放器可能已经在 onStop 里开始送包。只销毁仍属于本实例的原生尾包。
        if (this.wasmInstance && pageCodecs.takeQueue(this.wasmInstance, this, this.useWebcodecs))
          this.wasmInstance._StopRTPParse(this.rtpCID);
      },
      () => this.#releaseDecoderCallbacks(),
      () => {
        if (!pending && this.playerDebug.isSavedReceivedPCM) this.saveYUVData();
      },
      () => releasePlayerRender(this, () => this.#clearResizeState()),
      () => this.#initData(),
    ]);
  }

  /** 仅在原调试开关启用时保存接收的压缩视频，正常通话不执行下载。 */
  #saveVideoDebug() {
    if (this.playerDebug.isSavedReceivedPCM)
      downloadChunks(captureNalParts(this.h264Chunks), 'video/h264', 'player_received_video_' + Date.now() + '.h264');
  }

  /**
   * 修改渲染的视频帧宽高
   * @param {*} width 宽
   * @param {*} height 高
   * @returns 返回修改后的宽高
   */
  scan(width, height) {
    // stop() 会把 canvas 置空，已停止的播放器不能再操作 DOM
    if (this.stopStatus || (!this.wasmInstance && !this.audioDecodedInWorker)) return Error('请先加载wasm!');
    if (this.wasmInstance) this.wasmInstance._SetPreferVideoFrameSize(width, height);
    this.canvas.width = width;
    this.canvas.height = height;
    return { width, height };
  }

  /** 在停止回调与底层释放后清空本代句柄、媒体缓冲和外部回调，避免旧连接保留页面。 */
  #initData() {
    this._pendingRtp = null;
    this.pcmChunks = [];
    this.h264Chunks = [];
    this.yuvFrames = [];
    this.audioDataUploadCallbackFunc = null;
    this.audioDataUploadParam = null;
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
    this.#previewAccess = undefined;
    this.rtpCID = null;
    this.videoFormat = null;
    this.containerBox = null;
    this.canvasId = null;
    this.videoId = null;
    this.canvasWidth = null;
    this.canvasHeight = null;
    this.webVideoCodecsDecoder = null;
    this.resizeObserver = null;
  }

  /** 创建原有暂停与停止控件。即使同一窗口重复挂载，也逐组登记回收，避免旧按钮持有本路对象。 */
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
    // 与画布分别持有，重挂后停止时仍可精确移除本播放器的控件。
    this._controls = controls;
    trackControl(this, () => {
      pauseBtn.onclick = null;
      stopBtn.onclick = null;
      controls.remove();
    });
    this.containerBox.appendChild(controls);
  }

  /** 调试存档使用独立的 YUV 副本，不能保留下一拍会被覆盖的 WASM 视图。 */
  addFrame(yuvData) {
    try {
      // 创建帧数据
      const frameData = new Uint8Array(yuvData.length);

      // 添加 YUV 数据
      frameData.set(yuvData, 0);

      this.yuvFrames.push(frameData);
    } catch (error) {
      console.error('添加 YUV 帧错误:', error);
    }
  }

  /** 沿用原文件名导出调试 YUV 数据，下载开始后撤销临时地址。 */
  saveYUVData() {
    // 旧调试入口即使没有 YUV 帧也会生成空文件，保留此行为。
    downloadChunks(
      this.yuvFrames.length ? this.yuvFrames : [new Uint8Array()],
      'application/octet-stream',
      'player_output.yuv',
    );
  }

  /**
   * 切换扬声器，指定目标设备ID
   * @param {string} deviceId - 目标设备的ID
   */
  async switchSpeaker(deviceId) {
    return switchOutput(this, deviceId);
  }

  /**
   * 音频数据透传给上层用户
   * @param {string} param.value.cid -  in    业务id
   * @param {string} param.value.format - out   获得的数据格式 音频（PCM）
   * @param {string} param.value.data  -  out   数据内容
   * @param {string} callbackFunc - in  透传的回调函数
   */
  setMediaMode(param, callbackFunc) {
    if ((param != null && typeof callbackFunc === 'function') || param == null) {
      this.audioDataUploadCallbackFunc = callbackFunc;
      this.audioDataUploadParam = param;
    } else {
      console.error('upload audio data callback function is invalid !');
    }
  }
}
