/**
 * 对已经可见的 16 张校准画布计时。只包裹本页各自的 2D 上下文，不改业务代码和原 SDK。
 * 实际 drawImage 返回后才计数，区分解码帧与 Canvas 直接绘制。只返回数字，不保留像素与帧句柄。
 */
export async function measurePreviewWall(seconds: number) {
  const canvases = document.querySelectorAll<HTMLCanvasElement>('#monitor-wall canvas[data-preview-active=true]');
  if (canvases.length !== 16) throw new Error('需要 16 个同时可见的离线窗口');
  const started = performance.now();
  const lanes = Array.from(canvases, (canvas) => {
    const context = canvas.getContext('2d')!;
    const draw = context.drawImage;
    let frames = 0;
    let decoded = 0;
    let last = started;
    let longest = 0;
    let stalls = 0;
    // 安装前各窗口已完成首绘。也要检查首尾两个不完整间隔，防止最后画面冻结时仍报告正常。
    function gap(now: number) {
      const elapsed = now - last;
      if (elapsed >= 500) stalls++;
      longest = Math.max(longest, elapsed);
      last = now;
    }
    context.drawImage = new Proxy(draw, {
      apply(original, target, args) {
        const result = Reflect.apply(original, target, args);
        gap(performance.now());
        frames++;
        if (typeof VideoFrame !== 'undefined' && args[0] instanceof VideoFrame) decoded++;
        return result;
      },
    });
    return (end: number) => {
      context.drawImage = draw;
      gap(end);
      const box = canvas.getBoundingClientRect();
      const visible =
        box.width > 0 &&
        box.height > 0 &&
        box.left >= 0 &&
        box.top >= 0 &&
        box.right <= innerWidth &&
        box.bottom <= innerHeight;
      return { frames, decoded, visible, fps: Number(((1000 * frames) / (end - started)).toFixed(2)), longest, stalls };
    };
  });
  await new Promise((done) => setTimeout(done, seconds * 1000));
  const end = performance.now();
  return { elapsedMs: end - started, streams: lanes.map((finish) => finish(end)) };
}
