/** WebGL 通道管理。共享帧由页面持有，单个窗口只借用输入；上下文丢失时保留原容器并有界重试。 */
// 消息 132 只在页端与解码线程之间使用。偏好软解时直接上传 VideoFrame，
// WASM 输出优先沿用 WebglScreen 的三平面 YUV 纹理。GL 不可用时借助 VideoFrame 继续二维绘制。
// 两者均不可用时只丢当前显示帧，正常回送消费确认，解码和音频继续运行。
const RENDER_GL_RECOVER_DELAY_MS = 500; // 给浏览器恢复 GPU 上下文留出时间
const RENDER_GL_RECOVER_INTERVAL_MS = 1000; // 同一路多次重建失败时按次数延长间隔
const RENDER_GL_RECOVER_MAX_INTERVAL_MS = 5000; // 保持有限的重试频率，停流时立即撤销
const RENDER_GL_SWITCH_THROTTLE_MS = 500; // 合并连续帧和切档通知触发的重建

/** 给配套播放器补充单纹理绘制。复用 YUV 顶点与坐标缓冲区，按上下文只创建一次程序和纹理。 */
function installGLFrameRenderer() {
  const GL = window.__MSP_GLRenderer;
  if (!GL) return false;
  if (GL.prototype.__frameRendererInstalled) return true;
  // 按输出像素反查源纹理坐标。绕 (0.5, 0.5) 旋转，避免负坐标被钳在图像边缘。
  const vsSrc =
    'attribute vec2 aPos;attribute vec2 aUv;uniform mat2 uRot;varying vec2 vUv;' +
    'void main(){vUv=uRot*(aUv-vec2(0.5))+vec2(0.5);gl_Position=vec4(aPos,0.0,1.0);}';
  const fsSrc =
    'precision mediump float;varying vec2 vUv;uniform sampler2D uTex;' +
    'void main(){gl_FragColor=texture2D(uTex,vUv);}';
  const rotations = {
    0: new Float32Array([1, 0, 0, 1]),
    90: new Float32Array([0, -1, 1, 0]),
    180: new Float32Array([-1, 0, 0, -1]),
    270: new Float32Array([0, 1, -1, 0]),
  };

  // 现有渲染器把 Y/U/V 绑定在单元 0/1/2，renderImg 依赖这些状态。新程序只用单元 3。
  GL.prototype.__initFrameRenderer = function () {
    const g = this.gl;
    const yuvProgram = g.getParameter(g.CURRENT_PROGRAM);
    if (!yuvProgram) return false;
    const vertex = this._compileShader(vsSrc, g.VERTEX_SHADER);
    const fragment = this._compileShader(fsSrc, g.FRAGMENT_SHADER);
    const program = g.createProgram();
    const active = g.getParameter(g.ACTIVE_TEXTURE);
    try {
      if (!program || !vertex || !fragment) return false;
      g.attachShader(program, vertex);
      g.attachShader(program, fragment);
      g.bindAttribLocation(program, g.getAttribLocation(yuvProgram, 'a_vertexPosition'), 'aPos');
      g.bindAttribLocation(program, g.getAttribLocation(yuvProgram, 'a_texturePosition'), 'aUv');
      g.linkProgram(program);
      if (!g.getProgramParameter(program, g.LINK_STATUS)) return false;
      g.useProgram(program);
      g.activeTexture(g.TEXTURE3);
      this.__frameTex = this._createTexture();
      if (!this.__frameTex) return false;
      g.uniform1i(g.getUniformLocation(program, 'uTex'), 3);
      this.__frameRotation = g.getUniformLocation(program, 'uRot');
      this.__yuvProgram = yuvProgram;
      this.__yuvTextureUnit = active;
      this.__frameProgram = program;
      return true;
    } finally {
      g.activeTexture(active);
      g.useProgram(yuvProgram);
      if (vertex) g.deleteShader(vertex);
      if (fragment) g.deleteShader(fragment);
      if (program && !this.__frameProgram) g.deleteProgram(program);
    }
  };

  // 调用方拥有 VideoFrame。缩放结束传 null 时仅重画纹理，不跨帧持有解码器资源。
  GL.prototype.renderVideoFrame = function (frame, fit, rotationDeg) {
    const g = this.gl;
    if (!g || g.isContextLost()) return false;
    const rot = (((Number(rotationDeg) || 0) % 360) + 360) % 360;
    const width = frame ? frame.displayWidth || frame.codedWidth : this.__frameWidth;
    const height = frame ? frame.displayHeight || frame.codedHeight : this.__frameHeight;
    if (!width || !height) return false;
    if (!this.__frameProgram && !this.__initFrameRenderer()) return false;
    const swap = rot === 90 || rot === 270;
    const settings = this._calculateRenderSettings(swap ? height : width, swap ? width : height, fit || 'contain');
    const viewport = settings.viewport;
    try {
      g.useProgram(this.__frameProgram);
      g.activeTexture(g.TEXTURE3);
      g.bindTexture(g.TEXTURE_2D, this.__frameTex);
      if (frame) {
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, frame);
        this.__frameWidth = width;
        this.__frameHeight = height;
      }
      if (settings.clear) {
        g.clearColor(0, 0, 0, 1);
        g.clear(g.COLOR_BUFFER_BIT);
      }
      g.viewport(viewport.x, viewport.y, viewport.width, viewport.height);
      g.uniformMatrix2fv(this.__frameRotation, false, rotations[rot] || rotations[0]);
      g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
      return !g.isContextLost();
    } finally {
      // 软解可继续降级到 WASM。即使上传异常，也要还原 YUV 程序与活动纹理单元。
      g.activeTexture(this.__yuvTextureUnit);
      g.useProgram(this.__yuvProgram);
    }
  };
  GL.prototype.__frameRendererInstalled = true;
  return true;
}

/** WebglScreen 可能构造成功但拿不到上下文。只有真实且未丢失的上下文才能接收帧。 */
function getPlayerGLContext(player) {
  return player && player.gl && player.gl.gl;
}

// 只查询浏览器实际状态。业务标记 __glInvalid 由外层判断，不能用旧标志否定刚建好的上下文。
function isPlayerGLContextHealthy(player) {
  const ctx = getPlayerGLContext(player);
  return !!ctx && !ctx.isContextLost();
}

/** 丢失过的上下文即使自行恢复，程序和纹理也已失效，必须先重建后再放行。 */
function isPlayerGLUsable(player) {
  return !!player && !player.stopStatus && !player.__glInvalid && isPlayerGLContextHealthy(player);
}

/** 用即将接替的画布探测，成功时交由 WebglScreen 复用，避免 16 路同时额外占用探测上下文。 */
function isWebGLAvailable(canvas) {
  const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
  return !!gl && !gl.isContextLost();
}

/** 每张画布只保留一个丢失监听。换画布和 stop 时解绑，迟到的旧事件不能重启已结束的通话。 */
function ensurePlayerGLContextLossListeners(player) {
  const canvas = player.canvas;
  if (!canvas || player.__glLossCanvas === canvas) return;
  if (player.__removeGLListener) player.__removeGLListener();
  function onLost(event) {
    if (player.stopStatus || player.canvas !== canvas) return;
    event.preventDefault();
    markPlayerGLInvalid(player);
  }
  canvas.addEventListener('webglcontextlost', onLost);
  player.__glLossCanvas = canvas;
  player.__removeGLListener = function () {
    canvas.removeEventListener('webglcontextlost', onLost);
    player.__glLossCanvas = null;
    player.__removeGLListener = null;
  };
}

/** 浏览器可能先静默忽略绘制、稍后才通知丢失。两条路径合并成一次恢复。 */
function markPlayerGLInvalid(player) {
  if (!player || player.stopStatus || !player.canvas) return;
  player.__glInvalid = true;
  scheduleRenderChannelRecovery(player, RENDER_GL_RECOVER_DELAY_MS);
}

/** 同一播放器仅有一个恢复任务。每次唤醒都核实原画布仍归本路，绝不按 cid 查找新通话。 */
function scheduleRenderChannelRecovery(player, delayMs) {
  if (player.stopStatus || !player.canvas || player.__glRecoverTimer != null) return;
  const canvas = player.canvas;
  player.__glRecoverTimer = setTimeout(function () {
    player.__glRecoverTimer = null;
    if (player.stopStatus || player.canvas !== canvas) return;
    switchPlayerRenderToGL(player, player.__renderMode);
  }, delayMs);
}

/**
 * 只处理已经退出或未曾接管的画布。旧绘制器的异常不能使已接管的新画布失效，
 * 临时绘制器的异常也不能阻断下一次重试。只有探测成功但构造失败时才单独释放探测得到的上下文。
 */
function discardRenderChannel(canvas, renderer, releaseProbe = false) {
  try {
    if (renderer) renderer.destroy();
    else if (releaseProbe) {
      const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch (error) {
    console.warn('[render] 关闭已退出的绘制器失败', error?.name);
  } finally {
    // 解除大位图占用，不等待旧画布的最后一个外部引用由垃圾回收器处理。
    canvas.width = canvas.height = 0;
  }
}

/**
 * 同一画布无法从 2D 切到 WebGL，先在未挂载的新画布上初始化，成功才替换原节点。
 * 返回 false 时本帧不能绘制，恢复定时器在旧画布上等待，绝不逐帧创建上下文。
 */
function switchPlayerRenderToGL(player, mode) {
  if (!player || player.stopStatus || !player.canvas) return false;
  player.__renderMode = mode;
  if (isPlayerGLUsable(player)) {
    ensurePlayerGLContextLossListeners(player);
    return mode === 'gl-yuv' || installGLFrameRenderer();
  }
  if (player.__glRecoverTimer != null) return false;
  const nowMs = performance.now();
  if (player.__glSwitchAt != null && nowMs - player.__glSwitchAt < RENDER_GL_SWITCH_THROTTLE_MS) {
    scheduleRenderChannelRecovery(player, RENDER_GL_SWITCH_THROTTLE_MS);
    return false;
  }
  player.__glSwitchAt = nowMs;
  const oldCanvas = player.canvas;
  const oldGL = player.gl;
  const box = oldCanvas.parentNode;
  const next = oldCanvas.cloneNode(false);
  let available = false;
  let renderer = null;
  try {
    // 允许上级移动整张画布，按实际父节点原位替换；没有父节点时由播放器按容器 id 重新挂载。
    available = installGLFrameRenderer() && isWebGLAvailable(next);
    if (available) {
      renderer = new window.__MSP_GLRenderer(next);
      if (isPlayerGLContextHealthy({ gl: renderer })) {
        if (box) box.replaceChild(next, oldCanvas);
        player.__removeCanvasRestore?.();
        if (player.__removeGLListener) player.__removeGLListener();
        player.canvas = next;
        player.canvasCtx = null;
        player.gl = renderer;
        player.__glInvalid = false;
        player.__glRecoverRetry = 0;
        player.__glFrameDropLogged = false;
        ensurePlayerGLContextLossListeners(player);
        // cloneNode 保留宽高、样式与 id，交接成功后只撤销旧画布。
        discardRenderChannel(oldCanvas, oldGL);
        return true;
      }
    }
  } catch (error) {
    if (!player.__glRecoverRetry) console.warn('[render] WebGL 初始化失败，等待重试', error?.name);
  }
  // 着色器初始化或替换失败时，新上下文还不属于播放器，不能留给后续 stop 才释放。
  if (player.canvas !== next) discardRenderChannel(next, renderer, available);
  player.__glInvalid = true;
  // 先确定等待期间实际保留的画布，再登记 GL 重试，避免捕获一张已经退出的旧画布。
  icpMediaLifecycle.tryCanvasFallback(player);
  player.__glRecoverRetry = (player.__glRecoverRetry || 0) + 1;
  if (player.__glRecoverRetry === 1 && !available) console.warn('[render] WebGL 暂不可用，等待恢复');
  const retryMs = Math.min(RENDER_GL_RECOVER_INTERVAL_MS * player.__glRecoverRetry, RENDER_GL_RECOVER_MAX_INTERVAL_MS);
  scheduleRenderChannelRecovery(player, retryMs);
  return false;
}

/** 一路绘制失败不能阻断同帧的其它窗口。仅上下文确实丢失时才排队重建，避免错误帧造成反复换画布。 */
function handlePlayerRenderError(player, error) {
  if (player.stopStatus) return;
  if (player.gl && !isPlayerGLContextHealthy(player)) markPlayerGLInvalid(player);
  if (!player.__glFrameDropLogged) {
    player.__glFrameDropLogged = true;
    console.warn('[video.render] 忽略本窗口的异常帧', error);
  }
}
