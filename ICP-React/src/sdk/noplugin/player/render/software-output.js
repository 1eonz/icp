/**
 * 独立播放器在这里恢复 WebGL，多窗口的画布交接由 page/render-channel 负责。
 * 两个入口都可在 GL 不可用时用浏览器将 I420 转换为临时帧，沿用现有的二维旋转、采样和黑边。
 */
import WebglScreen from '../utils/webgl.js';
import { tryCanvasFallback } from '../../lifecycle/canvas-context.ts';
import { drawVideoFrame } from './canvas.js';

const retryIntervalMs = 1000;
const maxRetryMs = 5000;
const retries = new WeakMap();
const conversionRetry = new WeakMap();

/** 上一张画布和临时画布的释放只能影响自身，不能把已交接的画布带进失败回收分支。 */
function discardOutput(canvas, renderer) {
  try {
    renderer?.destroy();
  } catch (error) {
    console.warn('[MspPlayer] 关闭旧绘制器失败', error?.name);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** 已有可用的上传器时不做分配。上级提供了自定义绘制方法时保留其接管权。 */
function usable(renderer) {
  if (!renderer) return false;
  if (!(renderer instanceof WebglScreen)) return typeof renderer.renderImg === 'function';
  return !!renderer.gl && !renderer.gl.isContextLost() && !!renderer.program;
}

/**
 * 独立播放在新视频帧到达时重试，失败从 1 秒递增至 5 秒，不建后台定时器。
 * 无法绘制时在堆复制前丢弃本张显示帧，RTP 解码和音频继续。停止后不持有任何画布引用。
 */
export function ensureLocalYuvOutput(player) {
  const old = player.canvas;
  if (player.stopStatus || !old) return false;
  if (usable(player.gl)) return true;
  const state = retries.get(player);
  const now = performance.now();
  if (state && now < state.next) return false;
  const next = old.cloneNode(false);
  let renderer;
  try {
    renderer = new WebglScreen(next);
    if (usable(renderer) && !player.stopStatus && player.canvas === old) {
      const previous = player.gl;
      old.parentNode?.replaceChild(next, old);
      player.__removeCanvasRestore?.();
      player.canvas = next;
      player.canvasCtx = null;
      player.gl = renderer;
      retries.delete(player);
      discardOutput(old, previous);
      return true;
    }
  } catch (error) {
    if (!state) console.warn('[MspPlayer] 初始化软件解码画布失败', error?.name);
  }
  discardOutput(next, renderer);
  tryCanvasFallback(player);
  if (!state) console.warn('[MspPlayer] WebGL 暂不可用，等待恢复');
  const delay = Math.min((state?.delay || 0) + retryIntervalMs, maxRetryMs);
  retries.set(player, { delay, next: now + delay });
  return false;
}

/**
 * 只在 GL 暂不可用时执行，调用者已确认是本路的二维画布。type 0 是本次 WASM 回调的堆指针，
 * type 1 是线程交给页端的紧凑三平面字节。构造函数同步复制像素，不转移堆或剥离其他窗口还要读的缓冲。
 * 单张临时帧只参与绘制，时间戳 0 微秒不用于排程。按原着色器采用 BT.601 有限范围，颜色舍入由浏览器决定。
 */
export function drawPlanarOnCanvas(player, start, size, width, height, type) {
  // drawFirstImageOver 记录整次播放的历史。重连后必须看本次绘制，不能复用切换前的成功状态。
  player.__planarFrameDrawn = false;
  if (typeof VideoFrame !== 'function' || player.canvasCtx.isContextLost?.()) return;
  if (width <= 0 || height <= 0 || width % 2 || height % 2 || size !== (width * height * 3) / 2) return;
  const now = performance.now();
  if (now < conversionRetry.get(player)) return;
  let bytes;
  if (type === 0) bytes = player.wasmInstance.HEAP8.subarray(start, start + size);
  else if (type === 1) bytes = start instanceof ArrayBuffer ? new Uint8Array(start) : start;
  if (bytes?.byteLength !== size) return;
  let frame;
  try {
    frame = new VideoFrame(bytes, {
      format: 'I420',
      codedWidth: width,
      codedHeight: height,
      timestamp: 0,
      colorSpace: { matrix: 'smpte170m', fullRange: false },
    });
    // 仅调试存档需要让输入活过同步绘制。绘制期间宿主可能重入 WASM，覆盖同一堆地址。
    const debugCopy = player.playerDebug.isSavedReceivedPCM ? new Uint8Array(bytes) : null;
    const context = player.canvasCtx;
    drawVideoFrame(player, frame);
    if (player.stopStatus || context !== player.canvasCtx || context.isContextLost?.()) return;
    player.__planarFrameDrawn = true;
    player.drawFirstImageOver = true;
    conversionRetry.delete(player);
    if (debugCopy) player.addFrame(debugCopy);
  } catch (error) {
    // 部分浏览器虽提供 VideoFrame，却不接受字节构造。只在首次失败告警，仍允许 GL 恢复。
    if (!conversionRetry.has(player)) console.warn('[MspPlayer] 暂时无法用二维画布显示 I420', error?.name);
    conversionRetry.set(player, now + retryIntervalMs);
  } finally {
    frame?.close();
  }
}
