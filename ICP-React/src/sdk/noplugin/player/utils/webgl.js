/**
 * 每个播放器持有自己的 WebGL 上下文。紧凑 I420 走三平面，降级的 VideoFrame 由
 * page/render-channel 共用同一对顶点缓冲并另建单纹理程序。挂断、换画布及初始化失败共用一次释放。
 */
import { createPreviewGroup, previewLuma } from '../render/preview-luma.ts';

const previewGroup = createPreviewGroup();

export default class WebglScreen {
  // 只保留当前视口的亮度采样表和小平面，不能保留来自 Worker 的原始帧。
  #preview = null;
  #previewId = Symbol();

  /** 从指定画布取得 WebGL 上下文并准备 I420 的三个平面。 */
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    this.targetAspectRatio = 16 / 9;
    this.buffers = [];
    this.textures = [];
    this.program = null;
    try {
      this._init();
    } catch (error) {
      // 创建中途失败时构造结果不会交给播放器，必须由构造方归还已经获得的对象。
      this.destroy();
      throw error;
    }
  }

  /** 在可用的 GL 上下文编译色彩转换着色器并登记顶点与纹理位置，无上下文时不分配。 */
  _init() {
    const gl = this.gl;
    if (!gl || gl.isContextLost()) return;
    // 紧凑字节平面无行尾填充；以 1 字节对齐，兼容色度平面宽度不是 4 的倍数的画面。
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    // 顶点程序沿用同一组位置和纹理坐标。片段程序保留原有精度和 YUV 转 RGB 的系数，
    // 不能依据本机图形后端改动亮度偏移或色度增益，否则同一通话在降级前后会出现偏色。
    const vertexShaderSource = `
      attribute lowp vec4 a_vertexPosition;
      attribute vec2 a_texturePosition;
      varying vec2 v_texCoord;

      void main() {
        gl_Position = a_vertexPosition;
        v_texCoord = a_texturePosition;
      }
    `;
    const fragmentShaderSource = `
      precision lowp float;
      uniform sampler2D samplerY;
      uniform sampler2D samplerU;
      uniform sampler2D samplerV;
      varying vec2 v_texCoord;

      void main() {
        float y = texture2D(samplerY, v_texCoord).r;
        float u = texture2D(samplerU, v_texCoord).r;
        float v = texture2D(samplerV, v_texCoord).r;
        float fYmul = y * 1.1643828125;
        float r = fYmul + 1.59602734375 * v - 0.870787598;
        float g = fYmul - 0.39176171875 * u - 0.81296875 * v + 0.52959375;
        float b = fYmul + 2.01723046875 * u - 1.081389160375;
        gl_FragColor = vec4(r, g, b, 1.0);
      }
    `;

    const program = this._createProgram(vertexShaderSource, fragmentShaderSource);
    this.program = program;
    this._initVertexBuffers(program);

    // 激活指定的纹理单元
    gl.activeTexture(gl.TEXTURE0);
    gl.y = this._createTexture();
    gl.uniform1i(gl.getUniformLocation(program, 'samplerY'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.u = this._createTexture();
    gl.uniform1i(gl.getUniformLocation(program, 'samplerU'), 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.v = this._createTexture();
    gl.uniform1i(gl.getUniformLocation(program, 'samplerV'), 2);
  }

  /** 两个绘制程序共享位置与纹理坐标。两个缓冲区都属于当前实例，切换档位时不重新分配。 */
  _initVertexBuffers(program) {
    const gl = this.gl;
    const vertexBuffer = this._allocateBuffer();
    const vertexRectangle = new Float32Array([1.0, 1.0, 0.0, -1.0, 1.0, 0.0, 1.0, -1.0, 0.0, -1.0, -1.0, 0.0]);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    // 向缓冲区写入数据
    gl.bufferData(gl.ARRAY_BUFFER, vertexRectangle, gl.STATIC_DRAW);
    // 找到顶点的位置
    const vertexPositionAttribute = gl.getAttribLocation(program, 'a_vertexPosition');
    // 告诉显卡从当前绑定的缓冲区中读取顶点数据
    gl.vertexAttribPointer(vertexPositionAttribute, 3, gl.FLOAT, false, 0, 0);
    // 让顶点程序使用刚绑定的位置缓冲，随后绑定纹理坐标不会覆盖它。
    gl.enableVertexAttribArray(vertexPositionAttribute);

    const textureRectangle = new Float32Array([1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 1.0]);
    const textureBuffer = this._allocateBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, textureBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, textureRectangle, gl.STATIC_DRAW);
    const textureCoord = gl.getAttribLocation(program, 'a_texturePosition');
    gl.vertexAttribPointer(textureCoord, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(textureCoord);
  }

  /** 分配并立即登记顶点或坐标缓冲。额度不足时中断初始化，交给原画布恢复逻辑处理。 */
  _allocateBuffer() {
    const buffer = this.gl.createBuffer();
    if (!buffer) throw new Error('WebGL 顶点缓冲创建失败');
    this.buffers.push(buffer);
    return buffer;
  }

  /** 只返回编译成功的着色器。单纹理扩展也会调用此接口，失败时由外层决定是否重试。 */
  _compileShader(shaderSource, shaderType) {
    const gl = this.gl;
    const shader = gl.createShader(shaderType);
    if (!shader) return null;
    gl.shaderSource(shader, shaderSource);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    gl.deleteShader(shader);
    return null;
  }

  /** 链接完成后程序持有编译结果，两个临时着色器即可标记删除。失败时连同半成品程序一起归还。 */
  _createProgram(vertexSource, fragmentSource) {
    const gl = this.gl;
    const vertex = this._compileShader(vertexSource, gl.VERTEX_SHADER);
    const fragment = this._compileShader(fragmentSource, gl.FRAGMENT_SHADER);
    const program = gl.createProgram();
    try {
      if (!vertex || !fragment || !program) throw new Error('WebGL 着色器或程序创建失败');
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('WebGL 着色器程序链接失败');
      gl.useProgram(program);
      return program;
    } catch (error) {
      if (program) gl.deleteProgram(program);
      throw error;
    } finally {
      if (vertex) gl.deleteShader(vertex);
      if (fragment) gl.deleteShader(fragment);
    }
  }

  /** Y、U、V 及单纹理通道统一登记。线性采样保持原画面缩放行为。 */
  _createTexture(filter = this.gl.LINEAR) {
    const gl = this.gl;
    const t = gl.createTexture();
    if (!t) throw new Error('WebGL 纹理创建失败');
    this.textures.push(t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    // 缩放时钳制边缘采样，避免图像两侧颜色交叉。
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // 设置纹理过滤方式
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    return t;
  }

  /**
   * 计算适配后的渲染尺寸和偏移量
   * @param {number} videoWidth 视频宽度
   * @param {number} videoHeight 视频高度
   * @returns {{width: number, height: number, offsetX: number, offsetY: number}}
   */
  _calculateRenderDimensions(videoWidth, videoHeight) {
    const canvasWidth = this.canvas.width;
    const canvasHeight = this.canvas.height;

    // 计算视频的宽高比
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

    return {
      width: renderWidth,
      height: renderHeight,
      offsetX: x,
      offsetY: y,
    };
  }

  /**
   * 计算适配后的渲染尺寸和视口设置
   * @param {number} videoWidth 视频宽度
   * @param {number} videoHeight 视频高度
   * @param {string} fitMode 适配模式
   * @returns {{viewport: {x: number, y: number, width: number, height: number}, clear: boolean}}
   */
  _calculateRenderSettings(videoWidth, videoHeight, fitMode = 'contain') {
    const canvasWidth = this.canvas.width;
    const canvasHeight = this.canvas.height;
    const videoAspectRatio = videoWidth / videoHeight;
    const canvasAspectRatio = canvasWidth / canvasHeight;

    let viewportX, viewportY, viewportWidth, viewportHeight;
    let needClear;

    switch (fitMode) {
      case 'contain':
        // 保持横纵比，完整显示（可能有黑边）
        if (videoAspectRatio > canvasAspectRatio) {
          viewportWidth = canvasWidth;
          viewportHeight = canvasWidth / videoAspectRatio;
          viewportX = 0;
          viewportY = (canvasHeight - viewportHeight) / 2;
        } else {
          viewportHeight = canvasHeight;
          viewportWidth = canvasHeight * videoAspectRatio;
          viewportX = (canvasWidth - viewportWidth) / 2;
          viewportY = 0;
        }
        needClear = true; // 需要清除黑边区域
        break;

      case 'cover':
        // 保持横纵比，填满容器（可能裁剪）
        if (videoAspectRatio > canvasAspectRatio) {
          viewportHeight = canvasHeight;
          viewportWidth = canvasHeight * videoAspectRatio;
          viewportX = (canvasWidth - viewportWidth) / 2;
          viewportY = 0;
        } else {
          viewportWidth = canvasWidth;
          viewportHeight = canvasWidth / videoAspectRatio;
          viewportX = 0;
          viewportY = (canvasHeight - viewportHeight) / 2;
        }
        needClear = false; // 填满了整个画布，不需要清除
        break;

      case 'fill':
      case 'stretch':
        // 拉伸填满整个容器
        viewportWidth = canvasWidth;
        viewportHeight = canvasHeight;
        viewportX = 0;
        viewportY = 0;
        needClear = false; // 填满了整个画布
        break;

      default:
        // 默认使用 contain 模式
        return this._calculateRenderSettings(videoWidth, videoHeight, 'contain');
    }

    return {
      viewport: {
        x: viewportX,
        y: viewportY,
        width: viewportWidth,
        height: viewportHeight,
      },
      clear: needClear,
    };
  }

  /**
   * 渲染图片，支持不同的适配模式
   * @param {number} width 宽度
   * @param {number} height 高度
   * @param {Uint8Array} data 帧数据
   * @param {string} fitMode 适配模式：'contain', 'cover', 'fill'/'stretch'
   */
  renderImg(width, height, data, fitMode = 'contain') {
    const gl = this.gl;
    // 上下文不可用时不上传、不占用新纹理。页面管理的多窗口由 render-channel 按原节拍重建。
    if (!gl || gl.isContextLost()) return false;

    // 计算渲染设置
    const renderSettings = this._calculateRenderSettings(width, height, fitMode);

    // 设置完整的视口以便清除画布
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);

    if (renderSettings.clear) {
      // 清空画布（黑色背景）
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    // 设置实际的渲染视口
    const viewport = renderSettings.viewport;
    gl.viewport(viewport.x, viewport.y, viewport.width, viewport.height);

    // YUV 数据偏移量计算
    const uOffset = width * height;
    const vOffset = (width >> 1) * (height >> 1);

    // 滤波坐标由实际视口决定。WebGL 将非整数视口向零截断，按同样的宽高预采样，
    // 避免再缩放一次。U/V 起点仍按原始宽高计算，不能随 Y 上传大小移动。
    // 单路已能直接借用解码器输出，保留三平面原有上传行为。只有正在并发绘制的窗口才分担亮度采样。
    if (previewGroup.hasNeighbor(this.#previewId, performance.now())) {
      this.#preview = previewLuma(
        this.#preview,
        data,
        width,
        height,
        Math.trunc(viewport.width),
        Math.trunc(viewport.height),
      );
    } else this.#preview = null;
    const luma = this.#preview;
    gl.bindTexture(gl.TEXTURE_2D, gl.y);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.LUMINANCE,
      luma?.width ?? width,
      luma?.height ?? height,
      0,
      gl.LUMINANCE,
      gl.UNSIGNED_BYTE,
      luma?.pixels ?? data.subarray(0, uOffset),
    );

    // 绑定 U 纹理
    gl.bindTexture(gl.TEXTURE_2D, gl.u);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.LUMINANCE,
      width >> 1,
      height >> 1,
      0,
      gl.LUMINANCE,
      gl.UNSIGNED_BYTE,
      data.subarray(uOffset, uOffset + vOffset),
    );

    // 绑定 V 纹理
    gl.bindTexture(gl.TEXTURE_2D, gl.v);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.LUMINANCE,
      width >> 1,
      height >> 1,
      0,
      gl.LUMINANCE,
      gl.UNSIGNED_BYTE,
      data.subarray(uOffset + vOffset, data.length),
    );

    // 绘制
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /**
   * 设置画布大小，保持16:9的比例
   * @param {number} containerWidth 容器宽度
   */
  setCanvasSize(containerWidth) {
    this.canvas.width = containerWidth;
    this.canvas.height = containerWidth / this.targetAspectRatio;
  }

  /**
   * 只释放本实例的资源。上下文已丢失时浏览器已使旧句柄失效，仍须断开 JS 引用。
   * 无主动丢失扩展的浏览器也逐项删除，避免多次点呼后由外层持有的画布继续占着整帧显存。
   */
  destroy() {
    const gl = this.gl;
    previewGroup.forget(this.#previewId);
    this.#preview = null;
    this.gl = null;
    this.canvas = null;
    try {
      if (!gl || gl.isContextLost()) return;
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      gl.useProgram(null);
      for (const texture of this.textures) gl.deleteTexture(texture);
      for (const buffer of this.buffers) gl.deleteBuffer(buffer);
      if (this.__frameProgram) gl.deleteProgram(this.__frameProgram);
      if (this.program) gl.deleteProgram(this.program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } finally {
      if (gl) gl.y = gl.u = gl.v = null;
      this.textures.length = this.buffers.length = 0;
      this.program = this.__frameProgram = this.__yuvProgram = null;
      this.__frameTex = this.__frameRotation = null;
    }
  }
}

// 渲染通道降级/失效恢复需要新建 canvas 并重建 WebGL 上下文，页面侧只能通过全局拿到渲染器类。
// 必须写在源码里，否则从源码重新构建产物后该全局丢失，降级切换会失败（画面黑屏）。
if (typeof window !== 'undefined') {
  window.__MSP_GLRenderer = WebglScreen;
}
