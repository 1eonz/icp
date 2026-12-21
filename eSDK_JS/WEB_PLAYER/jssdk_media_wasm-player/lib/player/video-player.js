import log from '../utils/log.js';
import WebglScreen from '../utils/webgl.js';
import wasm from '../wasm/sdk.js';
import PCMPlayer from '../decoder/PCMPlayer.js';
import { v4 as uuidv4 } from 'uuid';
import VideoStreamDecoder from '../decoder/webcodecs.js';
import { MSP_GLOBAL } from './constants.js';
import { onceRunner } from '../utils/common.js';

export const loadWasm = async () => {
  // 记忆化 + 全局缓存：并发安全（复用同一个 in-flight Promise），
  // 避免每次呼叫重复下载+编译 16MB wasm（实测冷加载 2.2s）
  if (window[MSP_GLOBAL.wasmInstance]) {
    return window[MSP_GLOBAL.wasmInstance];
  }
  if (window[MSP_GLOBAL.wasmInstancePromise]) {
    return window[MSP_GLOBAL.wasmInstancePromise];
  }
  window[MSP_GLOBAL.wasmInstancePromise] = (async () => {
    try {
      // wasm 以 16MB 的 data URL 内联在脚本里：开发者工具打开时，wasm 内部的每条控制台输出
      // 都会带上每帧 16MB 的调用栈（一次接听约 370MB），会把页面和开发者工具撑到内存不足，因此丢弃其输出
      const instance = await wasm({ print: () => {}, printErr: () => {} });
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

// 页面空闲时后台预热 wasm 编译：第一次呼叫到来时全局缓存已就绪，免 2.2s 冷启动
if (typeof window !== 'undefined' && window.requestIdleCallback) {
  window.requestIdleCallback(() => { loadWasm(); }, { timeout: 5000 });
} else if (typeof window !== 'undefined') {
  setTimeout(() => { loadWasm(); }, 3000);
}

// wasm 解码回调全局注册且不带 cid（最后一次 _InitDecoder 的播放器持有），记录存活播放器以便持有者 stop 时交还回调
const livePlayers = new Set();
let callbackOwner = null;

class NV12WebGLRenderer {
  constructor(canvas, gl) {
    this.canvas = canvas;
    this.gl = gl;
    this.program = null;
    this.textures = [];
    this.verticesBuffer = null;
    this.texCoordsBuffer = null;
    this.uTextureSize = null;
    this.uYTexture = null;
    this.uUVTexture = null;
    this.frameWidth = 0;
    this.frameHeight = 0;
    
    this.initWebGL();
  }
  
  initWebGL() {
    // 获取WebGL上下文
    if (!this.gl) {
      this.gl = this.canvas.getContext('webgl2') || this.canvas.getContext('webgl');
      if (!this.gl)
        throw new Error('WebGL not supported');      
    }
    console.log('支持的纹理单元数:', this.gl.getParameter(this.gl.MAX_TEXTURE_IMAGE_UNITS));
    
    // 创建着色器程序
    this.program = this.createShaderProgram();
    
    // 初始化缓冲区
    this.initBuffers();
    
    // 初始化纹理
    this.initTextures();
    
    console.log('WebGL NV12 Renderer initialized');
  }
  
  createShaderProgram() {
    const gl = this.gl;
    
    // 顶点着色器
    const vertexShaderSource = `
      attribute vec2 a_position;
      attribute vec2 a_texCoord;
      varying vec2 v_texCoord;
      
      void main() {
        gl_Position = vec4(a_position, 0.0, 1.0);
        v_texCoord = a_texCoord;
      }
    `;
    
    // 片段着色器 - NV12转RGB
    // 完整的数据范围处理
    // 特殊着色器：处理一些编码器的非标准NV12
    const fragmentShaderSource = `
      precision mediump float;
      varying vec2 v_texCoord;
      uniform sampler2D u_yTexture;
      uniform sampler2D u_uvTexture;

      void main() {
        float y = texture2D(u_yTexture, v_texCoord).r;
        vec2 uvCoord = v_texCoord * 0.5;
        
        // 尝试不同的采样方式
        vec4 uvSample = texture2D(u_uvTexture, uvCoord);
        
        // 方法1: 标准方式
        vec2 uv1 = uvSample.rg;
        
        // 方法2: 交换RGBA通道
        vec2 uv2 = uvSample.ba;
        
        // 方法3: 使用不同的通道组合
        vec2 uv3 = vec2(uvSample.r, uvSample.a);
        vec2 uv4 = vec2(uvSample.g, uvSample.b);
        
        // 测试所有组合，找出哪个看起来正常
        vec2 uv = uv1; // 默认
        
        // 调整范围
        y = (y - 0.0625) * 1.164384;
        uv = uv - vec2(0.5, 0.5);
        
        // BT.709转换
        vec3 rgb;
        rgb.r = y + 1.792741 * uv.g;
        rgb.g = y - 0.213249 * uv.r - 0.532909 * uv.g;
        rgb.b = y + 2.112402 * uv.r;
        
        // 在Canvas的不同区域测试不同组合
        float xPos = gl_FragCoord.x;
        if (xPos < 160.0) {
          uv = uv1;
        } else if (xPos < 320.0) {
          uv = uv2;
        } else if (xPos < 480.0) {
          uv = uv3;
        } else {
          uv = uv4;
        }
        
        rgb = clamp(rgb, 0.0, 1.0);
        gl_FragColor = vec4(rgb, 1.0);
      }
      `;
    
    
    // 编译着色器
    const vertexShader = this.compileShader(gl.VERTEX_SHADER, vertexShaderSource);
    const fragmentShader = this.compileShader(gl.FRAGMENT_SHADER, fragmentShaderSource);
    
    // 创建程序
    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('Program link error:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }
    
    gl.useProgram(program);
    
    // 获取属性位置
    const positionLocation = gl.getAttribLocation(program, 'a_position');
    const texCoordLocation = gl.getAttribLocation(program, 'a_texCoord');
    
    // 获取uniform位置
    // const textureSizeLocation = gl.getUniformLocation(program, 'u_textureSize');
    const yTextureLocation = gl.getUniformLocation(program, 'u_yTexture');
    const uvTextureLocation = gl.getUniformLocation(program, 'u_uvTexture');
    
    return {
      program,
      attribs: {
        position: positionLocation,
        texCoord: texCoordLocation
      },
      uniforms: {
        // textureSize: textureSizeLocation,
        yTexture: yTextureLocation,
        uvTexture: uvTextureLocation
      }
    };
  }
  
  compileShader(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('Shader compile error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    
    return shader;
  }
  
  initBuffers() {
    const gl = this.gl;
    
    // 顶点坐标（覆盖整个Canvas）
    const vertices = new Float32Array([
      -1.0, -1.0,  // 左下
       1.0, -1.0,  // 右下
      -1.0,  1.0,  // 左上
       1.0,  1.0   // 右上
    ]);
    
    // 纹理坐标（Y平面）
    const texCoords = new Float32Array([
      0.0, 1.0,  // 左下
      1.0, 1.0,  // 右下
      0.0, 0.0,  // 左上
      1.0, 0.0   // 右上
    ]);
    
    // 创建顶点缓冲区
    this.verticesBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.verticesBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    
    // 创建纹理坐标缓冲区
    this.texCoordsBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.texCoordsBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, texCoords, gl.STATIC_DRAW);
  }
  
  initTextures() {
    const gl = this.gl;
    
    // 创建Y平面纹理
    const yTexture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, yTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    
    // 创建UV平面纹理（宽度是Y的一半）
    const uvTexture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, uvTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    
    this.textures = [yTexture, uvTexture];
  }
  
  // 更新纹理数据
  updateTextures(yData, uvData, width, height) {
    const gl = this.gl;
    
    this.frameWidth = width;
    this.frameHeight = height;
    
    // 更新Y平面纹理
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[0]);
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.LUMINANCE, 
      width, height, 0, 
      gl.LUMINANCE, gl.UNSIGNED_BYTE, 
      yData
    );
    
    // 更新UV平面纹理（宽度是Y的一半）
    const uvWidth = Math.ceil(width / 2);
    const uvHeight = Math.ceil(height / 2);
    
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[1]);
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.LUMINANCE_ALPHA, 
      uvWidth, uvHeight, 0, 
      gl.LUMINANCE_ALPHA, gl.UNSIGNED_BYTE, 
      uvData
    );
  }
  
  // 渲染帧
  render() {
    const gl = this.gl;
    const programInfo = this.program;
    
    // 清除画布
    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    
    // 使用程序
    gl.useProgram(programInfo.program);
    
    // 设置uniform
    gl.uniform2f(programInfo.uniforms.textureSize, this.frameWidth, this.frameHeight);
    gl.uniform1i(programInfo.uniforms.yTexture, 0);  // TEXTURE0
    gl.uniform1i(programInfo.uniforms.uvTexture, 1); // TEXTURE1
    
    // 设置顶点属性
    gl.bindBuffer(gl.ARRAY_BUFFER, this.verticesBuffer);
    gl.enableVertexAttribArray(programInfo.attribs.position);
    gl.vertexAttribPointer(programInfo.attribs.position, 2, gl.FLOAT, false, 0, 0);
    
    gl.bindBuffer(gl.ARRAY_BUFFER, this.texCoordsBuffer);
    gl.enableVertexAttribArray(programInfo.attribs.texCoord);
    gl.vertexAttribPointer(programInfo.attribs.texCoord, 2, gl.FLOAT, false, 0, 0);
    
    // 绘制
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  
  // 处理VideoFrame（NV12格式）
  async renderVideoFrame(videoFrame) {
    if (videoFrame.format !== 'NV12') {
      console.warn(`Expected NV12 format, got ${videoFrame.format}`);
      return;
    }
    
    const width = videoFrame.codedWidth;
    const height = videoFrame.codedHeight;
    
    // 获取NV12数据
    const { yData, uvData } = await this.extractNV12Data(videoFrame);
    
    // 更新纹理
    this.updateTextures(yData, uvData, width, height);
    
    // 渲染
    this.render();
    
    // 关闭frame
    videoFrame.close();
  }
  
  // 提取NV12数据
  async extractNV12Data(frame) {
    // 计算数据大小
    const ySize = frame.codedWidth * frame.codedHeight;
    const uvSize = Math.ceil(frame.codedWidth / 2) * Math.ceil(frame.codedHeight / 2) * 2;
    const totalSize = ySize + uvSize;
    
    // 创建ArrayBuffer
    const buffer = new ArrayBuffer(totalSize);
    
    // 复制数据
    const layout = await frame.copyTo(buffer);
    
    // 从布局中提取Y和UV数据
    if (layout?.planes?.length >= 2) {
      const yPlane = layout.planes[0];
      const uvPlane = layout.planes[1];
      
      const yData = new Uint8Array(buffer, yPlane.offset, yPlane.stride * frame.codedHeight);
      const uvData = new Uint8Array(buffer, uvPlane.offset, uvPlane.stride * Math.ceil(frame.codedHeight / 2));
      
      return { yData, uvData };
    } else {
      // 如果没有平面信息，手动分割
      const data = new Uint8Array(buffer);
      const yData = data.slice(0, ySize);
      const uvData = data.slice(ySize);
      
      return { yData, uvData };
    }
  }
  
  // 调整Canvas大小
  resizeCanvas(width, height) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.gl.viewport(0, 0, width, height);
  }
  
  // 清理资源
  dispose(flag = true) {
    if (!flag) return;
    const gl = this.gl;    
    if (this.textures.length > 0) {
      this.textures.forEach(texture => gl.deleteTexture(texture));
    }    
    if (this.verticesBuffer) gl.deleteBuffer(this.verticesBuffer);
    if (this.texCoordsBuffer) gl.deleteBuffer(this.texCoordsBuffer);
    if (this.program?.program) gl.deleteProgram(this.program.program);
  }
}

// 容器可能先被同 id 的下一路接管。只在节点存活期间记录归属，旧路不得重新挂到新路上。
const mountedPlayers = new WeakMap();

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
  // 添加视频适配模式常量
  static VIDEO_FIT_MODE = {
    CONTAIN: 'contain',    // 保持横纵比，完整显示视频（可能有黑边）
    FILL: 'fill',          // 拉伸填满容器（可能变形）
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
      nv12Render = null,
      pauseStatus = false,
      audioSourceType = 'mic',
      canvasWidth = 1280, //TODO: 后期需要支持自适应
      canvasHeight = 720, //TODO: 后期需要支持自适应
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
          videoFitMode: MspPlayer.VIDEO_FIT_MODE.FILL // 新增：视频适配模式
        },
        audioConfig = {
          inputCodec: 'Int16',
          channels: 1,
          sampleRate: 8000,
          audioVolume: 0.5,
          deviceId:undefined,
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
    this.audioSourceType = audioSourceType;
    this.rtpCID = rtpConfig.cid || 1;
    this.videoFormat = videoFormat;
    this.wasmInstance = null;
    this.videoResizeMode = videoResizeMode;
    this.demo_wssflow_enable = demo_wssflow_enable;
    this.audioDecodedInWorker = audioDecodedInWorker;
    var fitMode = MspPlayer.VIDEO_FIT_MODE.CONTAIN;
    console.log('videoResizeMode: ', this.videoResizeMode);
    if (this.videoResizeMode == 1)
    {
        fitMode = MspPlayer.VIDEO_FIT_MODE.FILL;
    }

    this.playConfig = {
      decodeType: playConfig.decodeType ?? false,
      systemType: playConfig.systemType ?? 'window',
      renderMode: playConfig.renderMode ?? MspPlayer.RENDER_MODE.CANVAS,
      videoFitMode: playConfig.videoFitMode ?? fitMode // 保存视频适配模式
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
    this.audioDataUploadCallbackFunc = null, // 音频数据透传给上层用户的回调函数
    this.audioDataUploadParam = null,        // 透传出去的音频数据对象
    this.nv12Render = null,
    this.rotateYUV420P = this.rotateYUV420P.bind(this);
    this.handleYUVData = this.handleYUVData.bind(this);
    this.handleAudioData = this.handleAudioData.bind(this);
    this.saveDemuxData = this.saveDemuxData.bind(this);
    this.handleDemuxData = this.handleDemuxData.bind(this);
    this.switchSpeaker = this.switchSpeaker.bind(this);
    this.setMediaMode = this.setMediaMode.bind(this);    
    // 是否使用webcodecs解码器
    this.useWebcodecs = this.playConfig.decodeType
      ? false
      : VideoStreamDecoder.checkEnvironment(false);

    // 纯语音呼叫（mediaMode.video=false）跳过视频解码器初始化：
    // 否则会走一遍 H265 试错→熔断→wasm重建（Firefox 下浪费且吃 CPU）
    if (!this.mediaMode.video) {
      this.useWebcodecs = false;
    }

    // 全局能力记忆：本浏览器曾对某 codec 熔断（isConfigSupported 误报），
    // 后续呼叫直接 wasm 软解，跳过试错风暴
    const brokenCodecs = (window[MSP_GLOBAL.brokenCodecs] =
      window[MSP_GLOBAL.brokenCodecs] || []);
    if (this.useWebcodecs && brokenCodecs.includes(this.videoFormat)) {
      console.warn(
        `[MspPlayer] codec ${this.videoFormat} was circuit-broken before in this browser, using wasm decode directly.`
      );
      this.useWebcodecs = false;
    }

    // 解码模式：0--软解  1--硬解
    this.decodeMode = this.useWebcodecs ? 1 : 0;
    if (this.useWebcodecs) this.#initWebCodecsDecoder();

    // 根据系统和编码格式自适应解码方式，H265在arm系统中，目前只使用wasm解码
    if ('h265' == this.videoFormat && !this.playConfig.systemType.includes('window')) {
      this.decodeMode = 0; // 解码模式：0--软解  1--硬解
      this.useWebcodecs = false;
    }
    this.rotationAngle = 0;
    // 初始化渲染器
    this.#createRender(containerBox);

    // 初始化音频播放器
    this.#initAudioPlayer(audioConfig); // 初始化音频播放器

    // 加载wasm；音频由解码 worker 解码时本播放器用不到主线程 wasm，不加载
    if (this.audioDecodedInWorker) {
      this.wasmLoadingStatus = false;
    } else {
      this.#initLoader();
    }
    this.drawFirstImageOver = false;
    if (containerBox != undefined) {
        // 设置画布大小监听
        this.#setupResizeObserver();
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
    console.log(`Canvas rotation set to: ${this.rotationAngle} degrees`);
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
    console.log('Video window mode is already set to:', newFitMode);
    return;
  }

  this.playConfig.videoFitMode = newFitMode;
  console.log('Video window mode changed to:', newFitMode);

  if (this.canvas) {
    this.canvas.dataset.fitMode = newFitMode;
  }

  if (this.containerBox) {
    const currentWidth = this.containerBox.clientWidth;
    const currentHeight = this.containerBox.clientHeight;
    this.handleResize(currentWidth, currentHeight);
    console.log('handleResize called to apply new fit mode.');
  } else {
    console.warn('Container box not found. Cannot trigger resize.');
  }
}
  /**
   * demo用改变containerBox的大小
   * @param {number} width - 宽度
   * @param {number} height - 高度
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
      console.log('changeVideResolution: window resized to', targetWidth, 'x', targetHeight, 'target:', width, 'x', height);
      return;
    }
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
    console.log('重新设置画布大小 width: ', width, ' height: ', height, ' DPR: ', dpr);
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
    this.containerBox = containerBox;
    containerBox.style.position = 'relative';
    if (this.statusTextDiv && this.statusTextDiv.parentElement !== containerBox) {
      containerBox.appendChild(this.statusTextDiv);
    }
    // 容器若被整棵克隆，会带一份没有绘图上下文、id 相同的画布副本，需移除以免与真画布叠放；
    // 页面或其他组件放在容器里的其他 canvas 不属于本播放器，不能动
    Array.from(containerBox.children).forEach(child => {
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

  #setupResizeObserver() {
    // 创建ResizeObserver实例
    this.resizeObserver = new ResizeObserver(entries => {
        entries.forEach(entry => {
            // disconnect 前已排队的旧回调不能在挂断或重挂后再次创建定时器。
            if (this.stopStatus || !this.canvas || entry.target !== this.containerBox) return;
            const { width, height } = entry.contentRect;
            console.log(`元素新尺寸: ${width} x ${height}`);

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
      },
      // 熔断回调：浏览器实际不支持该 codec（isConfigSupported 误报），
      // 切换到 wasm 软解码，避免错误风暴死循环
      onCircuitBreak: codec => {
        this.#fallbackToWasmDecode(codec);
      }
    };
    this.webVideoCodecsDecoder = new VideoStreamDecoder(config);
    await this.webVideoCodecsDecoder.init(this.videoFormat, this.playConfig.systemType, this.handleFrame);
  }

  /**
   * WebCodecs 解码器熔断后回退 wasm 软解码
   * （Firefox 等浏览器 isConfigSupported 误报支持 H265，实际 decode 持续失败）
   * 切换方式：decodeMode 1→0 后重新 _InitDecoder，wasm 改为内部软解输出 YUV，
   * RTP 数据流不变（仍经 _PushAvcStream 入 wasm），无需重建媒体通道。
   */
  #fallbackToWasmDecode(codec) {
    console.warn(
      `[MspPlayer] WebCodecs decoder circuit broken (codec=${codec}), falling back to wasm software decode.`
    );
    // 全局能力记忆：同一浏览器会话内后续呼叫直接 wasm 软解，跳过试错风暴
    const brokenCodecs = (window[MSP_GLOBAL.brokenCodecs] =
      window[MSP_GLOBAL.brokenCodecs] || []);
    if (!brokenCodecs.includes(codec)) {
      brokenCodecs.push(codec);
    }
    this.showPlayerStatusText(MspPlayer.i18n[this.lang].videoDecodeReadying, 2000);
    try {
      if (this.webVideoCodecsDecoder) {
        try { this.webVideoCodecsDecoder.close(); } catch (e) { /* ignore */ }
        this.webVideoCodecsDecoder = null;
      }
      this.useWebcodecs = false;
      this.decodeMode = 0;
      if (this.wasmInstance) {
        this.#registerDecoderCallbacks();
        console.log('[MspPlayer] wasm software decoder re-initialized (decodeMode=0).');
      } else {
        console.warn('[MspPlayer] wasm not ready yet; decodeMode=0 will be used when it loads.');
      }
    } catch (e) {
      console.error('[MspPlayer] fallback to wasm decode failed:', e);
    }
  }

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
      console.log(`[MspPlayer] flushing ${this._pendingRtp.length} buffered RTP packets.`);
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

  // 向全局 wasm 注册本播放器的解码回调，返回是否成功。回调指针只在首次创建，重复注册时复用，避免 wasm table 持续增长
  #registerDecoderCallbacks() {
    const wasmInstance = this.wasmInstance;
    try {
      if (!this._callbackPtrs) {
        this._callbackPtrs = {
          video: wasmInstance.addFunction(this.handleYUVData, 'viiiiii'),
          audio: wasmInstance.addFunction(this.handleAudioData, 'viii'),
          demux: wasmInstance.addFunction(this.handleDemuxData, 'viiii'),
        };
      }
      wasmInstance._InitDecoder(
        this.decodeMode,
        this._callbackPtrs.video,
        this._callbackPtrs.audio,
        this._callbackPtrs.demux
      );
    } catch (e) {
      console.error('[MspPlayer] register decoder callbacks failed:', e);
      return false;
    }
    // Set 是强引用，顺手清理已失效的成员，避免长期持有已停止的播放器
    for (const p of livePlayers) {
      if (p.stopStatus || !p.wasmInstance) livePlayers.delete(p);
    }
    livePlayers.add(this);
    callbackOwner = this;
    return true;
  }

  // 本播放器持有全局解码回调时，交还给最近完成注册的存活播放器
  #releaseDecoderCallbacks() {
    if (callbackOwner !== this) return;
    callbackOwner = null;
    let next = null;
    for (const p of livePlayers) next = p; // Set 按插入顺序迭代，取最后一个
    if (next && next.wasmInstance && !next.stopStatus) {
      try {
        next.#registerDecoderCallbacks();
      } catch (e) {
        console.error('[MspPlayer] restore decoder callbacks to live player failed:', e);
      }
    }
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
    // 记下容器 id：容器被页面重建后按 id 重新挂载画布（见 #ensureMounted）
    this.containerBoxId = this.containerBox.id || null;
    mountedPlayers.set(this.containerBox, this);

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
      textShadow: '2px 2px 4px rgba(0,0,0,0.5)',
      pointerEvents: 'none'
    });
    this.containerBox.appendChild(this.statusTextDiv);
    // DEMO 页面使用
    if (this.demo_wssflow_enable) {
        // 创建“改变分辨率”按钮
        this.resolutionButton = document.createElement('button');
        Object.assign(this.resolutionButton.style, {
        position: 'absolute',
        bottom: '5px',
        right: '5px',
        padding: '8px 16px',
        backgroundColor: '#F0F0F0',
        color: '#000000',
        border: 'none',
        borderRadius: '4px',
        cursor: 'pointer',
        zIndex: '1'
        });
        this.resolutionButton.textContent = '改变分辨率';
        this.containerBox.appendChild(this.resolutionButton);

        const rMaps = {
            1: { width: 2560, height: 1440 },
            2: { width: 1920, height: 1080 },
            3: { width: 1280, height: 720 },
            4: { width: 720, height: 480 },
            5: { width: 352, height: 288 },
        };
        window.WINDOW_RESOLUTION_INDEX = 1;
        // 绑定点击事件
        this.resolutionButton.addEventListener('click', () => {
        if (this.changeVideResolution) {
            let WINDOW_RESOLUTION_INDEX = window.WINDOW_RESOLUTION_INDEX;
            const { width, height } = rMaps[WINDOW_RESOLUTION_INDEX];
            this.changeVideResolution(width, height); // 调用 setCanvasSize 方法
            window.WINDOW_RESOLUTION_INDEX = (window.WINDOW_RESOLUTION_INDEX++ % 5) + 1;
        } else {
            console.error('setCanvasSize method is not defined');
        }
        });
    }

    // 清理容器内现有的canvas/video元素
    const existingElements =
      this.containerBox.querySelectorAll('canvas, video');
    // existingElements.forEach(element => element.remove());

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
            height: '100%',
            display: 'block',
            backgroundColor: '#000',
            // 添加旋转相关样式
            transformOrigin: 'center center',
            transition: 'transform 0.3s ease', // 添加平滑过渡效果
            // 改善浏览器缩放质量，解决小画面锯齿问题
            imageRendering: 'crisp-edges', // 使用最高质量渲染，减少锯齿 'crisp-edges'
            transform: 'translateZ(0)',
            willChange: 'transform',
            // 保持宽高比显示
            objectFit: 'contain'
        });

        // 将画布添加到容器
        this.containerBox.appendChild(canvas);

        // 保存画布引用
        this.canvas = canvas;
        // 画布重建后需要重新应用一次尺寸，避免被 handleResize 的去重逻辑跳过
        this._resizeKey = null;
        // 新画布无历史清屏带，强制下一帧重建
        this._clearKey = null;
        // 按容器尺寸初始化（内部分辨率由 handleResize 结合 DPR 设置）
        const initWidth = this.containerBox.clientWidth || 1280;
        const initHeight = this.containerBox.clientHeight || 720;

        // 根据解码方式初始化上下文
        if (this.useWebcodecs) {
          console.log("containerBox useWebcodecs");
          this.gl = null;
          this.canvasCtx = this.canvas.getContext('2d', {
            alpha: false,
            desynchronized: true,
            willReadFrequently: false // 优化性能
          });
          
          // 设置全局的图像平滑选项（防止锯齿）
          this.canvasCtx.imageSmoothingEnabled = true;
          this.canvasCtx.imageSmoothingQuality = 'high';

          if (!this.canvasCtx) {
            throw new Error('Failed to create 2D context');
          }

          // 上下文恢复后画布内容与绘图状态（含 DPR 变换）均被重置，需同时恢复
          // 变换并重建清屏带；_resizeKey 不失效（handleResize 去重会挡住自愈），
          // 直接在此恢复变换即可（contextrestored 事件部分浏览器不支持，
          // 不支持时不触发，属尽力保护）
          this.canvas.addEventListener('contextrestored', () => {
            this._clearKey = null;
            if (this.canvasCtx) {
              const restoredDpr = this.dpr || window.devicePixelRatio || 1;
              this.canvasCtx.setTransform(restoredDpr, 0, 0, restoredDpr, 0, 0);
              this.canvasCtx.imageSmoothingEnabled = true;
              this.canvasCtx.imageSmoothingQuality = 'high';
            }
          });
        } else {
          try {
            this.gl = new WebglScreen(this.canvas);
            this.canvasCtx = null;
	    // this.nv12Render = new NV12WebGLRenderer(this.canvas, this.gl);
          } catch (error) {
            throw new Error(
              `Failed to initialize WebGL context: ${error.message}`
            );
          }
        }

        // 在上下文就绪后再设置画布尺寸与变换，避免遗漏 DPR 设置
        this.handleResize(initWidth, initHeight);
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
    this.#clearResizeState();
    // 页面调度层为本播放器登记的上下文恢复任务，必须先于 destroy 主动丢失 GL 上下文时解绑。
    if (this.__glRecoverTimer != null) clearTimeout(this.__glRecoverTimer);
    this.__glRecoverTimer = null;
    if (this.__removeGLListener) this.__removeGLListener();
    this.__renderMode = null;

    if (this.nv12Render) {
      this.nv12Render.dispose();
      this.nv12Render = null;
    } else {
      // 清理Canvas资源
      if (this.gl) {
        // WebglScreen 创建失败时包装实例仍存在，内部上下文可能为空。
        if (this.gl.gl && !this.gl.gl.isContextLost()) this.gl.destroy();
        this.gl = null;
      }
    }

    if (this.canvas) {
      this.canvas.remove();
      this.canvas.width = 0;
      this.canvas.height = 0;
      this.canvas = null;
    }

    // 释放降采样离屏 canvas，避免停止后仍持有视频尺寸位图
    if (this._downsampleCanvas) {
      this._downsampleCanvas.width = 0;
      this._downsampleCanvas.height = 0;
      this._downsampleCanvas = null;
      this._downsampleCtx = null;
    }

    // 清理Video资源
    if (this.video) {
      this.video.src = '';
      this.video.load();
      this.video = null;
    }

    // 重挂后的容器可能还包含上级的画布、按钮或同号新通话。只回收本次播放创建的节点。
    this.resolutionButton?.remove();
    this.resolutionButton = null;
    this._controls?.remove();
    this._controls = null;
    if (mountedPlayers.get(this.containerBox) === this) mountedPlayers.delete(this.containerBox);
    this.containerBox = null;
    this.containerBoxId = null;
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
      flushTime: audioConfig.flushTime,
      deviceId:audioConfig.deviceId,
      maxDelay: audioConfig.maxDelay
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
  /**
   * 高性能旋转YUV420P（使用TypedArray批量操作）
   */
  rotateYUV420P(yuvData, width, height, angle) {
      const size = width * height;
      const halfWidth = width >> 1;
      const halfHeight = height >> 1;
      
      // 计算旋转后的尺寸
      let rotatedWidth = width;
      let rotatedHeight = height;
      let needSwap = false;
      
      switch(angle) {
          case 90:
          case 270:
              rotatedWidth = height;
              rotatedHeight = width;
              needSwap = true;
              break;
          case 180:
              rotatedWidth = width;
              rotatedHeight = height;
              break;
          default:
              return yuvData;
      }
      
      const rotatedSize = rotatedWidth * rotatedHeight * 3 / 2;
      const rotatedData = new Uint8Array(rotatedSize);
      
      // 获取各平面
      const yPlane = yuvData.subarray(0, size);
      const uPlane = yuvData.subarray(size, size + (size >> 2));
      const vPlane = yuvData.subarray(size + (size >> 2));
      
      const rotatedY = rotatedData.subarray(0, size);
      const rotatedU = rotatedData.subarray(size, size + (size >> 2));
      const rotatedV = rotatedData.subarray(size + (size >> 2));
      
      // 使用更高效的循环方式
      if (angle === 180) {
          // 180度旋转：整体反转数组
          for (let i = 0; i < size; i++) {
              rotatedY[i] = yPlane[size - 1 - i];
          }
          
          const uvSize = size >> 2;
          for (let i = 0; i < uvSize; i++) {
              rotatedU[i] = uPlane[uvSize - 1 - i];
              rotatedV[i] = vPlane[uvSize - 1 - i];
          }
      } 
      else if (angle === 90) {
          // 90度旋转
          for (let i = 0; i < height; i++) {
              const srcRowStart = i * width;
              const destColStart = (height - i - 1);
              for (let j = 0; j < width; j++) {
                  rotatedY[destColStart + j * height] = yPlane[srcRowStart + j];
              }
          }
          
          for (let i = 0; i < halfHeight; i++) {
              const srcRowStart = i * halfWidth;
              const destColStart = (halfHeight - i - 1);
              for (let j = 0; j < halfWidth; j++) {
                  rotatedU[destColStart + j * halfHeight] = uPlane[srcRowStart + j];
                  rotatedV[destColStart + j * halfHeight] = vPlane[srcRowStart + j];
              }
          }
      }
      else if (angle === 270) {
          // 270度旋转
          for (let i = 0; i < height; i++) {
              const srcRowStart = i * width;
              const destColStart = i;
              for (let j = 0; j < width; j++) {
                  rotatedY[destColStart + (width - j - 1) * height] = yPlane[srcRowStart + j];
              }
          }
          
          for (let i = 0; i < halfHeight; i++) {
              const srcRowStart = i * halfWidth;
              const destColStart = i;
              for (let j = 0; j < halfWidth; j++) {
                  rotatedU[destColStart + (halfWidth - j - 1) * halfHeight] = uPlane[srcRowStart + j];
                  rotatedV[destColStart + (halfWidth - j - 1) * halfHeight] = vPlane[srcRowStart + j];
              }
          }
      }
      
      return rotatedData;
  }

  handleYUVData(start, size, pts, width, height, timestamp, type = 0) {
    // console.log('handleYUVData: ', start, size, pts, width, height);
    // this.showPlayerStatusTextOnce(MspPlayer.i18n[this.lang].videoCanplay, 3000);
    if (!this.mediaMode.video) return;
    // type 0 要读 wasm 堆；audioDecodedInWorker 模式下页面不加载 wasm，只支持 type 1（数据由解码 worker 传入）
    if (this.stopStatus || (!this.wasmInstance && (0 === type || !this.audioDecodedInWorker))) return; // 回调全局注册在共享 wasm 上，stop() 后未注销，仍可能被其它播放器的码流触发

    this.#ensureMounted();
    this.glWidth = width;
    this.glHeight = height;
    let u8s = null;
    let output = null;
    switch(type){
      case 0:
        u8s = this.wasmInstance.HEAP8.subarray(start, start + size);
        output = new Uint8Array(u8s);
        break;
      case 1:
        output = new Uint8Array(start);
        break;
      default:
        break;
    }
    let finalOutput = output;
    if (this.rotationAngle != 0) { // 旋转角度不为0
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
      const data = finalOutput.buffer === start ? finalOutput.slice() : finalOutput;
      this._keptYuv = { data, width: this.glWidth, height: this.glHeight };
    }
    this.gl.renderImg(this.glWidth, this.glHeight, finalOutput, this.playConfig.videoFitMode);
    if (this.playerDebug.isSavedReceivedPCM) this.addFrame(output)
    if (false == this.drawFirstImageOver) {
      console.log('MspPlayer renderImg first YUV data(wasm) over, time:\t', Date.now());
      this.drawFirstImageOver = true;
    }
  }

  handleAudioData(start, size, pts, type=0) { 
    // console.log('handleAudioData: ', Date.now()); 
    if (!this.mediaMode.audio || 'mic' != this.audioSourceType) return; 
    if (this.stopStatus) return; // 回调全局注册在共享 wasm 上，stop() 后未注销，仍可能被其它播放器的码流触发
    // type=1 的数据是解码 worker 解好的 PCM，不依赖主线程 wasm
    if (!this.wasmInstance && 0 === type) return;

    // 从HEAP8直接获取原始数据
    let u8s = null;
    let rawBuffer = null;
    switch(type){
      case 0:
        u8s = this.wasmInstance.HEAP8.subarray(start, start + size);
        rawBuffer = new Uint8Array(u8s);
        break;
      case 1:
        rawBuffer = new Uint8Array(start);
        break;
      default:
        break;
    }
    if (typeof this.audioDataUploadCallbackFunc === "function") {
      this.audioDataUploadParam.value.data = new Uint8Array(rawBuffer);
      this.audioDataUploadParam.value.format = 'PCM';
      this.audioDataUploadCallbackFunc(this.audioDataUploadParam)
    }
    const int16Buffer = new Int16Array(size / 2);

    // 每两个字节组合成一个16位整数
    for (let i = 0; i < size; i += 2) {
      int16Buffer[i / 2] = (rawBuffer[i + 1] << 8) | (rawBuffer[i] & 0xff);
    }

    if (this.playerDebug.isSavedReceivedPCM) this.pcmChunks.push(int16Buffer);

    // 送入播放器
    if(this.pauseStatus)return;
    this.pcmPlayer.feed(int16Buffer);
  }

  saveDemuxData(videoH264H265Data, frametype) {
    if (!this.playerDebug.isSavedReceivedPCM) return;
    const isKeyFrame = this.#isKeyFrame(frametype);
    this.h264Chunks.push({
      data: videoH264H265Data,
      keyFrame: isKeyFrame
    });
  }

  handleDemuxData(start, size, frametype, timestamp, type=0) {
    // console.log('handleDemuxData: ', start, size, frametype);
    if (!this.wasmInstance || this.stopStatus) return; // 回调全局注册在共享 wasm 上，stop() 后未注销，仍可能被其它播放器的码流触发
    let u8s = null;
    let videoData = null;
    switch(type){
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
    this.#ensureMounted();
    // 2D 尺寸调整期间只保留最新一帧的位图副本，画布按新尺寸重建后立即重绘。
    // 不直接保留 VideoFrame：SDK 调用方在本函数返回后会关闭它，重绘时已不可用
    if (this._pendingResizeWidth != null) {
      const keptWidth = Math.round(videoFrame.displayWidth);
      const keptHeight = Math.round(videoFrame.displayHeight);
      const keptCanvas = this._keptCanvas || (this._keptCanvas = document.createElement('canvas'));
      if (keptCanvas.width !== keptWidth || keptCanvas.height !== keptHeight) {
        keptCanvas.width = keptWidth;
        keptCanvas.height = keptHeight;
      }
      keptCanvas.getContext('2d').drawImage(videoFrame, 0, 0, keptWidth, keptHeight);
      this._keptFrame = { __drawSource: keptCanvas, displayWidth: keptWidth, displayHeight: keptHeight };
    }
    const dpr = this.dpr || window.devicePixelRatio || 1;
    const canvasWidth =
      this.renderCanvasWidth ||
      this.canvas.clientWidth ||
      this.canvas.width / dpr;
    const canvasHeight =
      this.renderCanvasHeight ||
      this.canvas.clientHeight ||
      this.canvas.height / dpr;
    const videoWidth = Math.round(videoFrame.displayWidth);
    const videoHeight = Math.round(videoFrame.displayHeight);
    // 绘制来源：VideoFrame，或重绘时使用的保留位图副本
    const drawSource = videoFrame.__drawSource || videoFrame;
    const normalizedRotation = ((this.rotationAngle % 360) + 360) % 360;
    const shouldSwapAxes = normalizedRotation === 90 || normalizedRotation === 270;
    
    // 计算渲染尺寸（考虑旋转）
    const renderDimensions = this.calculateRenderDimensions(
      videoWidth, 
      videoHeight, 
      canvasWidth, 
      canvasHeight, 
      this.playConfig.videoFitMode,
      shouldSwapAxes
    );
  
    // 先设置基础变换，确保使用 DPR 坐标系，避免二次缩放带来的锯齿
    // this.canvasCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.canvasCtx.imageSmoothingEnabled = true;
    this.canvasCtx.imageSmoothingQuality = 'high';

    // 保存当前变换状态
    this.canvasCtx.save();
    
    // // 清空画布（黑色背景）
    // this.canvasCtx.fillStyle = '#000';
    // this.canvasCtx.fillRect(0, 0, canvasWidth, canvasHeight);
    
    // 计算旋转中心点（渲染区域的中心）
    const centerX = renderDimensions.x + renderDimensions.width / 2;
    const centerY = renderDimensions.y + renderDimensions.height / 2;
    const drawWidth = Math.round(shouldSwapAxes ? renderDimensions.height : renderDimensions.width);
    const drawHeight = Math.round(shouldSwapAxes ? renderDimensions.width : renderDimensions.height);
    const drawX = centerX - drawWidth / 2;
    const drawY = centerY - drawHeight / 2;

    // 每帧清除非显示区（当前帧显示范围以外的残影）。
    // 显示区域会随后续 drawImage 完整覆盖，无需整屏清除。
    // 触发场景：转屏导致对端视频宽高变化/旋转角度变化/画布尺寸变化时，
    // 绘制区域缩小或移位，旧帧残留像素若不清理会一直显示在非显示区。
    // 保留矩形用 renderDimensions（旋转 90/270 时 drawImage 经旋转变换后
    // 的可见区域即 renderDimensions 矩形，与旋转前的绘制矩形宽高互换，二者不等）。
    // 几何（视频宽高/旋转角/画布尺寸/适配模式）未变化时非显示区在上一帧已是黑底，
    // 跳过重复填充（软件渲染下 fillRect 为实际 CPU 填充，稳态无需反复执行）。
    // 失效保护：handleResize 重设画布、画布重建、contextrestored 恢复时会将
    // _clearKey 置空，强制下一帧重建清屏带（自愈外部重置导致的底色丢失）。
    const clearKey = `${videoWidth}x${videoHeight}|${normalizedRotation}|${canvasWidth}x${canvasHeight}|${this.playConfig.videoFitMode}`;
    if (this._clearKey !== clearKey) {
      this._clearKey = clearKey;
      this.canvasCtx.fillStyle = '#000000';
      // 边界取整向保留区内收（ceil/floor），清屏带外扩覆盖，避免亚像素残缝
      const keepLeft = Math.ceil(renderDimensions.x);
      const keepTop = Math.ceil(renderDimensions.y);
      const keepRight = Math.floor(renderDimensions.x + renderDimensions.width);
      const keepBottom = Math.floor(renderDimensions.y + renderDimensions.height);
      const clearRects = [
        [0, 0, canvasWidth, keepTop], // 上
        [0, keepBottom, canvasWidth, canvasHeight - keepBottom], // 下
        [0, keepTop, keepLeft, Math.max(0, keepBottom - keepTop)], // 左
        [keepRight, keepTop, canvasWidth - keepRight, Math.max(0, keepBottom - keepTop)] // 右
      ];
      for (const [cx, cy, cw, ch] of clearRects) {
        if (cw > 0 && ch > 0) {
          this.canvasCtx.fillRect(cx, cy, cw, ch);
        }
      }
    }


    // 应用旋转变换
    if (this.rotationAngle !== 0) {
      this.canvasCtx.translate(centerX, centerY);
      this.canvasCtx.rotate((this.rotationAngle * Math.PI) / 180);
      this.canvasCtx.translate(-centerX, -centerY);
    }
    this.canvasCtx.imageSmoothingEnabled = true;
    this.canvasCtx.imageSmoothingQuality = 'high';    
    this.canvas.style.imageRendering = 'crisp-edges';
    this.canvas.style.transform = 'translateZ(0)';
    this.canvas.style.willChange = 'transform';
    
    // 判断是否需要使用多级降采样
    // 当视频尺寸远大于渲染尺寸时（缩放比例超过2倍），使用多级降采样以减少锯齿
    const scaleRatioWidth = videoWidth / drawWidth;
    const scaleRatioHeight = videoHeight / drawHeight;
    const needDownsample = scaleRatioWidth > 2 || scaleRatioHeight > 2;
    
    if (needDownsample) {
      
      // 复用离屏 canvas，避免每帧 createElement/getContext 造成持续分配与 GC 抖动
      const sourceCanvas = this._downsampleCanvas
        || (this._downsampleCanvas = document.createElement('canvas'));
      const sourceCtx = this._downsampleCtx
        || (this._downsampleCtx = sourceCanvas.getContext('2d'));
      if (sourceCanvas.width !== videoWidth || sourceCanvas.height !== videoHeight) {
        sourceCanvas.width = videoWidth;
        sourceCanvas.height = videoHeight;
      }
      
      // 设置全局的图像平滑选项（防止锯齿）
      sourceCtx.imageSmoothingEnabled = true;
      sourceCtx.imageSmoothingQuality = 'high';
      // 绘制当前视频帧
      sourceCtx.drawImage(
        drawSource,
        0, 0, videoWidth, videoHeight
      );
      this.canvasCtx.drawImage(
        sourceCanvas, 
        drawX, 
        drawY, 
        drawWidth, 
        drawHeight
      );      
    } else {
      // 直接绘制视频帧
      this.canvasCtx.drawImage(
        drawSource,
        drawX, 
        drawY, 
        drawWidth, 
        drawHeight
      );
    }
    
    // 恢复变换状态
    this.canvasCtx.restore();
    
    if (closeFlag) {
      videoFrame.close();
    }
  };
  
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

  // 新增：统一的尺寸计算方法
  calculateRenderDimensions(videoWidth, videoHeight, canvasWidth, canvasHeight, fitMode, swapAxes = false) {
    // 如果是90度或270度旋转，需要交换视频的宽高来计算
    const calcVideoWidth = swapAxes ? videoHeight : videoWidth;
    const calcVideoHeight = swapAxes ? videoWidth : videoHeight;
    
    const videoAspectRatio = calcVideoWidth / calcVideoHeight;
    const canvasAspectRatio = canvasWidth / canvasHeight;
  
    let renderWidth, renderHeight, x, y;
  
    switch (fitMode) {
      case MspPlayer.VIDEO_FIT_MODE.CONTAIN:
        // 保持横纵比，完整显示（可能有黑边）
        if (videoAspectRatio > canvasAspectRatio) {
          renderWidth = canvasWidth;
          renderHeight = canvasWidth / videoAspectRatio;
          x = 0;
          y = (canvasHeight - renderHeight) / 2;
        } else {
          renderHeight = canvasHeight;
          renderWidth = canvasHeight * videoAspectRatio;
          x = (canvasWidth - renderWidth) / 2;
          y = 0;
        }
        break;
  
      case MspPlayer.VIDEO_FIT_MODE.COVER:
        // 保持横纵比，填满容器（可能裁剪）
        if (videoAspectRatio > canvasAspectRatio) {
          renderHeight = canvasHeight;
          renderWidth = canvasHeight * videoAspectRatio;
          x = (canvasWidth - renderWidth) / 2;
          y = 0;
        } else {
          renderWidth = canvasWidth;
          renderHeight = canvasWidth / videoAspectRatio;
          x = 0;
          y = (canvasHeight - renderHeight) / 2;
        }
        break;
  
      case MspPlayer.VIDEO_FIT_MODE.FILL:
        // 拉伸填满整个容器
        renderWidth = canvasWidth;
        renderHeight = canvasHeight;
        x = 0;
        y = 0;
        break;
  
      default:
        return this.calculateRenderDimensions(
          videoWidth, 
          videoHeight, 
          canvasWidth, 
          canvasHeight, 
          MspPlayer.VIDEO_FIT_MODE.CONTAIN,
          swapAxes
        );
    }
  
    return { width: renderWidth, height: renderHeight, x, y };
  }
  
  // 新增：动态设置视频适配模式的方法
  setVideoFitMode(fitMode) {
    if (Object.values(MspPlayer.VIDEO_FIT_MODE).includes(fitMode)) {
        this.playConfig.videoFitMode = fitMode;
        console.log('Video fit mode changed to:', fitMode);
    } else {
        console.warn('Invalid video fit mode:', fitMode);
    }
    }

  /**
   * 多级降采样函数 - 用于高质量缩小图像
   * @param {VideoFrame|HTMLCanvasElement|HTMLImageElement} source - 源图像
   * @param {number} targetWidth - 目标宽度
   * @param {number} targetHeight - 目标高度
   * @returns {HTMLCanvasElement} 缩小后的canvas
   */
  multiStepDownsample(source, x, y, targetWidth, targetHeight) {
    // 创建临时canvas
    const tempCanvas = document.createElement('canvas');
    const tempCtx = tempCanvas.getContext('2d', {
      alpha: false,
      desynchronized: true
    });
    
    // 设置高质量参数
    tempCtx.imageSmoothingEnabled = true;
    tempCtx.imageSmoothingQuality = 'high';
    
    // 获取源尺寸
    let currentWidth, currentHeight;
    if (source instanceof VideoFrame) {
      currentWidth = source.displayWidth;
      currentHeight = source.displayHeight;
    } else {
      currentWidth = source.width;
      currentHeight = source.height;
    }

    const videoWidth = currentWidth;
    const videoHeight = currentHeight;
    
    // 设置初始尺寸
    tempCanvas.width = currentWidth;
    tempCanvas.height = currentHeight;
    tempCtx.drawImage(source, 0, 0);
    
    // 多级降采样：每次缩小约50%，直到接近目标尺寸
    while (currentWidth > targetWidth * 2 || currentHeight > targetHeight * 2) {
      const nextWidth = Math.max(Math.floor(currentWidth * 0.5), targetWidth);
      const nextHeight = Math.max(Math.floor(currentHeight * 0.5), targetHeight);
      
      // 创建新临时canvas用于中间步骤
      const nextCanvas = document.createElement('canvas');
      const nextCtx = nextCanvas.getContext('2d', {
        alpha: false,
        desynchronized: true
      });
      nextCanvas.width = nextWidth;
      nextCanvas.height = nextHeight;
      
      // 设置高质量参数
      nextCtx.imageSmoothingEnabled = true;
      nextCtx.imageSmoothingQuality = 'high';
      
      // 缩小图像
      nextCtx.drawImage(
        tempCanvas,
        0, 0, currentWidth, currentHeight,
        0, 0, nextWidth, nextHeight
      );
      
      // 更新为新的临时canvas
      tempCanvas.width = nextWidth;
      tempCanvas.height = nextHeight;
      tempCtx.drawImage(nextCanvas, 0, 0);
      
      // 更新当前尺寸
      currentWidth = nextWidth;
      currentHeight = nextHeight;
    }
    
    // 执行最终缩小
    this.canvasCtx.drawImage(
      tempCanvas,
      0, 0, currentWidth, currentHeight,
      x, y, targetWidth, targetHeight
    );
  }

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
    // 如果需要显示播放控制栏，创建控制按钮
    //this.showPlayerStatusText(MspPlayer.i18n[this.lang].videoConnecting);
    this.showPlayerStatusText('');
    // 如果需要显示播放控制栏，创建控制按钮
    if (this.showControls && this.canvas) {
      this.createControlButtons(this.containerBox);
    }
    console.log('[init_debug] videoPlayer mount() over, time:\t', Date.now());
  }

  /**
   * 向WASM推送视频数据，mount之后调用
   * @param {ArrayBuffer} videoOriginData 视频流、音频流数据，必须为arraybuffer
   * @returns void
   */
  play(videoOriginData) {
    if (this.stopStatus) return;
    // wasm 未就绪时缓冲 RTP 包（最多 200 个，防内存膨胀）：
    // 冷启动期（wasm 编译中）到达的下行音频不再丢弃，就绪后按序补投
    if (!this.wasmInstance) {
      if (!this._pendingRtp) this._pendingRtp = [];
      if (this._pendingRtp.length < 200) {
        this._pendingRtp.push(videoOriginData);
      }
      return;
    }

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
      // wasm 回调抛异常会跳过 _free，每个 RTP 包都会泄漏一块 wasm 堆，用 finally 保证释放
      try {
        wasmInstance._PushVideoRTPPacket(this.rtpCID, bufferPtr, bufferLength);
      } finally {
        wasmInstance._free(bufferPtr);
      }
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
    // stop() 会清空 onPause/pcmPlayer，已停止的播放器不能再操作
    if (this.stopStatus || (!this.wasmInstance && !this.audioDecodedInWorker)) return Error('请先加载wasm!');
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
    console.log('MspPlayer stop(), time:\t', Date.now());
    if(this.playerDebug.isSavedReceivedPCM) {
      console.log('MspPlayer stop, need save h264 time:\t', Date.now());
        // 保存WASM 返回的H264数据
        if (this.h264Chunks && this.h264Chunks.length > 0) {
          console.log('MspPlayer stop, save h264 data start, time:\t', Date.now());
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
        console.log('MspPlayer stop, save h264 data end, time:\t', Date.now());
      }
    }
    this.stopStatus = true;
    livePlayers.delete(this);
    if (this.playerDebug.isSavedReceivedPCM) this.savePcmChunks();
    if (!this.wasmInstance && !this.audioDecodedInWorker) {
      // wasm 未就绪时不能调用 wasm 接口，但仍要释放音频/解码/渲染资源；#initLoader 完成后会因 stopStatus 直接返回
      this.pcmPlayer?.destroy();
      this.webVideoCodecsDecoder?.close();
      this.#initData();
      return Error('请先加载wasm!');
    }
    this?.onStop();
    this.pcmPlayer?.destroy();
    this.webVideoCodecsDecoder?.close();
    if (!this.useWebcodecs && this.wasmInstance) this.wasmInstance._StopRTPParse(this.rtpCID);
    this.#releaseDecoderCallbacks();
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
    // stop() 会把 canvas 置空，已停止的播放器不能再操作 DOM
    if (this.stopStatus || (!this.wasmInstance && !this.audioDecodedInWorker)) return Error('请先加载wasm!');
    if (this.wasmInstance) this.wasmInstance._SetPreferVideoFrameSize(width, height);
    // this.glWidth = width;
    // this.glHeight = height;
    this.canvas.width = width;
    this.canvas.height = height;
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
    // 与画布分别持有，重挂后停止时仍可精确移除本播放器的控件。
    this._controls = controls;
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

  /**
   * 切换扬声器，指定目标设备ID
   * @param {string} deviceId - 目标设备的ID
   */
  async switchSpeaker(deviceId) {
    if (!this.pcmPlayer) {
      console.error("Audio player not initialized.");
      return;
    }
    this.pcmPlayer.destroy();
    this.pcmPlayer = null;
 
    try {
      this.pcmPlayer = new PCMPlayer({
        inputCodec: this.audioConfig.inputCodec,
        channels: this.audioConfig.channels,
        sampleRate: this.audioConfig.sampleRate,
        flushTime: this.audioConfig.flushTime,
        deviceId: deviceId,
        maxDelay: this.audioConfig.maxDelay,
      });
 
      if (
        typeof this.audioConfig.audioVolume === "number" &&
        this.audioConfig.audioVolume >= 0
      ) {
        this.pcmPlayer.volume(this.audioConfig.audioVolume);
      }
    } catch (error) {
      console.error("无法切换扬声器:", error);
    }
  }

  /**
   * 音频数据透传给上层用户 
   * @param {string} param.value.cid -  in    业务id
   * @param {string} param.value.format - out   获得的数据格式 音频（PCM）
   * @param {string} param.value.data  -  out   数据内容
   * @param {string} callbackFunc - in  透传的回调函数
   */
  setMediaMode(param, callbackFunc) {
    if ((param != null && typeof callbackFunc === "function") || (param == null)) {
      this.audioDataUploadCallbackFunc = callbackFunc;
      this.audioDataUploadParam = param;
    } else {
      console.error('upload audio data callback function is invalid !');
    }
  }
}

