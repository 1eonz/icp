/**
 * webgl screen，使用canvas渲染YUV420p图像
 * @param canvas 要挂在的canvas元素
 * @returns {WebglScreen}
 */
export default class WebglScreen {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl =
      canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    // 添加默认的目标宽高比
    this.targetAspectRatio = 16 / 9;
    this._init();
  }

  _init() {
    let gl = this.gl;
    if (!gl) {
      console.log('gl not support！');
      return;
    }
    // 图像预处理
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    // GLSL 格式的顶点着色器代码
    let vertexShaderSource = `
                      attribute lowp vec4 a_vertexPosition;
                      attribute vec2 a_texturePosition;
                      varying vec2 v_texCoord;
                      void main() {
                          gl_Position = a_vertexPosition;
                          v_texCoord = a_texturePosition;
                      }
                  `;

    let fragmentShaderSource = `
                      precision lowp float;
                      uniform sampler2D samplerY;
                      uniform sampler2D samplerU;
                      uniform sampler2D samplerV;
                      varying vec2 v_texCoord;
                      void main() {
                          float r,g,b,y,u,v,fYmul;
                          y = texture2D(samplerY, v_texCoord).r;
                          u = texture2D(samplerU, v_texCoord).r;
                          v = texture2D(samplerV, v_texCoord).r;
  
                          fYmul = y * 1.1643828125;
                          r = fYmul + 1.59602734375 * v - 0.870787598;
                          g = fYmul - 0.39176171875 * u - 0.81296875 * v + 0.52959375;
                          b = fYmul + 2.01723046875 * u - 1.081389160375;
                          gl_FragColor = vec4(r, g, b, 1.0);
                      }
                  `;

    let vertexShader = this._compileShader(
      vertexShaderSource,
      gl.VERTEX_SHADER
    );
    let fragmentShader = this._compileShader(
      fragmentShaderSource,
      gl.FRAGMENT_SHADER
    );

    let program = this._createProgram(vertexShader, fragmentShader);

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
  /**
   * 初始化顶点 buffer
   * @param {glProgram} program 程序
   */

  _initVertexBuffers(program) {
    let gl = this.gl;
    let vertexBuffer = gl.createBuffer();
    let vertexRectangle = new Float32Array([
      1.0, 1.0, 0.0, -1.0, 1.0, 0.0, 1.0, -1.0, 0.0, -1.0, -1.0, 0.0
    ]);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    // 向缓冲区写入数据
    gl.bufferData(gl.ARRAY_BUFFER, vertexRectangle, gl.STATIC_DRAW);
    // 找到顶点的位置
    let vertexPositionAttribute = gl.getAttribLocation(
      program,
      'a_vertexPosition'
    );
    // 告诉显卡从当前绑定的缓冲区中读取顶点数据
    gl.vertexAttribPointer(vertexPositionAttribute, 3, gl.FLOAT, false, 0, 0);
    // 连接vertexPosition 变量与分配给它的缓冲区对象
    gl.enableVertexAttribArray(vertexPositionAttribute);

    let textureRectangle = new Float32Array([
      1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 1.0
    ]);
    let textureBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, textureBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, textureRectangle, gl.STATIC_DRAW);
    let textureCoord = gl.getAttribLocation(program, 'a_texturePosition');
    gl.vertexAttribPointer(textureCoord, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(textureCoord);
  }

  /**
   * 创建并编译一个着色器
   * @param {string} shaderSource GLSL 格式的着色器代码
   * @param {number} shaderType 着色器类型, VERTEX_SHADER 或 FRAGMENT_SHADER。
   * @return {glShader} 着色器。
   */
  _compileShader(shaderSource, shaderType) {
    // 创建着色器程序
    let shader = this.gl.createShader(shaderType);
    // 设置着色器的源码
    this.gl.shaderSource(shader, shaderSource);
    // 编译着色器
    this.gl.compileShader(shader);
    const success = this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS);
    if (!success) {
      let err = this.gl.getShaderInfoLog(shader);
      this.gl.deleteShader(shader);
      console.error('could not compile shader', err);
      return;
    }

    return shader;
  }

  /**
   * 从 2 个着色器中创建一个程序
   * @param {glShader} vertexShader 顶点着色器。
   * @param {glShader} fragmentShader 片断着色器。
   * @return {glProgram} 程序
   */
  _createProgram(vertexShader, fragmentShader) {
    const gl = this.gl;
    let program = gl.createProgram();

    // 附上着色器
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);

    gl.linkProgram(program);
    // 将 WebGLProgram 对象添加到当前的渲染状态中
    gl.useProgram(program);
    const success = this.gl.getProgramParameter(program, this.gl.LINK_STATUS);

    if (!success) {
      console.err('program fail to link' + this.gl.getShaderInfoLog(program));
      return;
    }

    return program;
  }

  /**
   * 设置纹理
   */
  _createTexture(filter = this.gl.LINEAR) {
    let gl = this.gl;
    let t = gl.createTexture();
    // 将给定的 glTexture 绑定到目标（绑定点
    gl.bindTexture(gl.TEXTURE_2D, t);
    // 纹理包装 参考https://github.com/fem-d/webGL/blob/master/blog/WebGL基础学习篇（Lesson%207）.md -> Texture wrapping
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
      offsetY: y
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
    let needClear = true;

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
        height: viewportHeight
      },
      clear: needClear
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
    let gl = this.gl;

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
    let uOffset = width * height;
    let vOffset = (width >> 1) * (height >> 1);

    // 绑定 Y 纹理
    gl.bindTexture(gl.TEXTURE_2D, gl.y);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.LUMINANCE,
      width,
      height,
      0,
      gl.LUMINANCE,
      gl.UNSIGNED_BYTE,
      data.subarray(0, uOffset)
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
      data.subarray(uOffset, uOffset + vOffset)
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
      data.subarray(uOffset + vOffset, data.length)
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

  destroy() {
    const { gl } = this;

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl?.getExtension('WEBGL_lose_context')?.loseContext(); // 这里必须要模拟清除掉canvas上下文，否则超过16个之后会有问题
  }
}

// 渲染通道降级/失效恢复需要新建 canvas 并重建 WebGL 上下文，页面侧只能通过全局拿到渲染器类。
// 必须写在源码里，否则从源码重新构建产物后该全局丢失，降级切换会失败（画面黑屏）。
if (typeof window !== 'undefined') {
  window.__MSP_GLRenderer = WebglScreen;
}
