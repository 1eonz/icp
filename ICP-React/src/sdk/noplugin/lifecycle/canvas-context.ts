/**
 * 页端与独立播放器共用的二维画布交接。只在首次使用或 WebGL 申请失败时执行，
 * 由当前播放器持有上下文与恢复监听。换回 WebGL、挂断和构造失败均通过同一个撤销函数解绑。
 */
interface CanvasOwner {
  canvas: HTMLCanvasElement;
  canvasCtx: CanvasRenderingContext2D | null;
  gl: { gl: WebGLRenderingContext | null; destroy(): void } | null;
  dpr?: number;
  stopStatus?: boolean;
  _clearKey?: string | null;
  __removeGLListener?: (() => void) | null;
  __removeCanvasRestore?: (() => void) | null;
  __releaseCanvasSurface?: ((owner: CanvasOwner) => void) | null;
}

/** 浏览器清空二维画布时也会重置变换矩阵。沿用原窗口的像素比，下一帧重新计算需要填黑的区域。 */
function restoreDrawing(player: CanvasOwner, context: CanvasRenderingContext2D) {
  const ratio = player.dpr || window.devicePixelRatio || 1;
  player._clearKey = null;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
}

/**
 * 首次直接在原画布上绑定。已有 WebGL 的画布不能再切上下文类型，须在替代画布就绪后才交接。
 * 返回 false 表示未取得画布，创建入口沿用原异常，重试入口保留原有节流。
 */
export function bindCanvas2D(player: CanvasOwner, canvas: HTMLCanvasElement) {
  const old = player.canvas;
  const previous = player.gl;
  const context = canvas.getContext('2d', { alpha: false, desynchronized: true, willReadFrequently: false });
  if (!context || player.stopStatus || old !== player.canvas) return false;
  restoreDrawing(player, context);
  if (canvas !== old) old.parentNode?.replaceChild(canvas, old);
  player.__removeGLListener?.();
  player.__removeCanvasRestore?.();
  player.canvas = canvas;
  player.canvasCtx = context;
  player.gl = null;
  const restore = () => {
    if (!player.stopStatus && player.canvasCtx === context) restoreDrawing(player, context);
  };
  canvas.addEventListener('contextrestored', restore);
  player.__removeCanvasRestore = () => {
    canvas.removeEventListener('contextrestored', restore);
    player.__removeCanvasRestore = null;
    // 中间位图由播放器模块的共享池管理。切回 GL 后及时退还本路份额，不等到整场通话挂断。
    player.__releaseCanvasSurface?.(player);
  };
  try {
    previous?.destroy();
  } catch (error) {
    // 旧驱动清理失败不能把已经可用的二维画布再次送入回滚。
    console.warn('[render] 归还原绘制器失败', error instanceof Error ? error.name : 'Error');
  }
  if (canvas !== old) old.width = old.height = 0;
  return true;
}

/** 只跟随 WebGL 的重试节奏申请，不在每张软件帧上创建节点。缺少 VideoFrame 时仍等待原通道恢复。 */
export function tryCanvasFallback(player: CanvasOwner) {
  if (player.canvasCtx || player.stopStatus || typeof VideoFrame !== 'function') return;
  const old = player.canvas;
  // 首次申请 GL 返回空时原画布没有绑定上下文，可以沿用原节点及宿主引用。
  const canvas = player.gl?.gl ? (old.cloneNode(false) as HTMLCanvasElement) : old;
  try {
    bindCanvas2D(player, canvas);
  } catch {
    // 浏览器也可能拒绝二维上下文，原 GL 重试负责限频告警和下一次恢复。
  } finally {
    if (canvas !== old && player.canvas !== canvas) canvas.width = canvas.height = 0;
  }
}
