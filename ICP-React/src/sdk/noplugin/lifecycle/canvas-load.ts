/**
 * 控制多窗口 2D 缩放同时提交的图形工作量。主线程 drawImage 返回时，浏览器未必已消费全部绘制命令。
 * 即使所有 VideoFrame 都已关闭，连续重写共享画布仍可能让浏览器暂时保留多份整帧。
 * 本模块只统计输入像素和显示间隔，不改变分辨率、插值、订阅、帧归属或 SDK 回调。
 */
const pixelBudget = 16 * 1920 * 1080;
const burstMs = 200;
const minPlayers = 4;
// 接近上限时利用两批之间已有的空档。8 ms 约为 25 帧/秒下一个周期的五分之一，只用于分辨间隔，
// 不设置等待。提前量最多占原预算的四分之一，减少刚提交一两张画面就反复阻塞主线程的情况。
const earlyPixels = (pixelBudget * 3) / 4;
const quietGapMs = 8;

/**
 * 每份播放器模块共用一个计数器，只有任一方向缩小超过两倍的多窗口 2D 路径使用。
 * 由绘制入口在写入目标和中间画布前检查上批，成功绘制后登记本帧。只用弱键识别窗口和上下文，
 * 不持有原生帧，不安排异步任务，挂断后没有待执行的绘制或读回。
 */
export function createCanvasLoad() {
  const unavailable = new WeakSet<CanvasRenderingContext2D>();
  const lastBatch = new WeakMap<object, number>();
  const drawnContexts = new WeakMap<CanvasRenderingContext2D, number>();
  let batch = 0;
  let startedMs = 0;
  let lastDrawMs = 0;
  let players = 0;
  let pixels = 0;

  /** 切换计数批次即可使旧标记失效。停流超过 200 ms 时不把上一通的像素计入新通话。 */
  function reset(nowMs: number) {
    startedMs = nowMs;
    batch++;
    players = 0;
    pixels = 0;
  }

  /**
   * 只读一个像素并直接丢弃结果，不保存或分析画面。浏览器可能等待之前的绘图任务完成，
   * 拒绝访问时不应打断其它窗口播放，也不能在每一帧重复触发同一上下文的异常。
   */
  function check(context: CanvasRenderingContext2D) {
    if (unavailable.has(context)) return false;
    try {
      context.getImageData(0, 0, 1, 1);
      return true;
    } catch {
      unavailable.add(context);
      return false;
    }
  }

  /**
   * 距上次绘制已有空档，且本路本批已经出过图时，在写入下一帧前检查已提交的工作。
   * 这时浏览器有机会处理前面的命令，避免把本次原尺寸画布复制和缩放也放到同步等待之前。
   * 新窗口、已更换的画布或提前检查失败都不得清空像素计数，连续出帧仍受下方原上限控制。
   */
  function beforeDraw(player: object, context: CanvasRenderingContext2D) {
    if (pixels < earlyPixels || players < minPlayers) return;
    if (lastBatch.get(player) !== batch || drawnContexts.get(context) !== batch) return;
    const nowMs = performance.now();
    if (nowMs - startedMs > burstMs || nowMs - lastDrawMs < quietGapMs) return;
    if (check(context)) reset(performance.now());
  }

  /**
   * 成功显示后按原始输入宽高累计像素。同一播放器多次触发只记一路，单路大图和三路以内不强制检查。
   * 没有自然空档时，累计达到 16 帧 1080p 的像素数就立即检查，不能为了缩短等待推迟到下一批。
   */
  function afterDraw(player: object, context: CanvasRenderingContext2D, width: number, height: number) {
    const nowMs = performance.now();
    if (nowMs - startedMs > burstMs) reset(nowMs);
    lastDrawMs = nowMs;
    if (lastBatch.get(player) !== batch) {
      players++;
      lastBatch.set(player, batch);
    }
    drawnContexts.set(context, batch);
    pixels += width * height;
    if (players < minPlayers || pixels < pixelBudget) return;
    reset(nowMs);
    check(context);
  }

  return { beforeDraw, afterDraw };
}
