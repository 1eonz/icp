/**
 * 只在本机组合版分档页定位同步绘图等待。页面就绪且帧归属探针安装后再包一层调用，
 * 借用真实帧的最终显示计数判断本次绘制是否属于监控。没有给 SDK 或线程增加观测消息。
 */
import type { ProbeWindow } from './frame-probe';

type Timing = { count: number; totalMs: number };
type Drawing = Record<'source' | 'scale' | 'direct' | 'readback', Timing>;
export type DrawingWindow = ProbeWindow & { icpLadderDrawing?: Drawing };

/**
 * 在新测试文档的主线程安装一次，随该文档退出。四组数值按整页累计，不保存原生帧、像素或每帧时间。
 * drawImage 包含已有的帧归属检查。读回只计播放器实际发起的单像素检查，不增加额外的同步等待。
 */
export function installLadderDrawing() {
  const host = window as unknown as DrawingWindow;
  if (!host.icpMediaProbe || host.icpLadderDrawing) throw new Error('绘制计时需要已安装且唯一的帧归属探针');
  const empty = () => ({ count: 0, totalMs: 0 });
  const drawing: Drawing = { source: empty(), scale: empty(), direct: empty(), readback: empty() };
  host.icpLadderDrawing = drawing;
  const context = CanvasRenderingContext2D.prototype;
  const outputs = new WeakSet<HTMLCanvasElement>();
  const pending = new WeakMap<HTMLCanvasElement, number>();

  /** 只结算正常返回的同步调用，原绘制异常继续由播放器处理。 */
  function record(sample: Timing, elapsedMs: number) {
    sample.count++;
    sample.totalMs += elapsedMs;
  }

  context.drawImage = new Proxy(context.drawImage, {
    apply(original, target: CanvasRenderingContext2D, args) {
      const before = host.icpMediaProbe.frameDrawn;
      const start = performance.now();
      const result = Reflect.apply(original, target, args);
      const elapsedMs = performance.now() - start;
      const image = args[0];
      if (host.icpMediaProbe.frameDrawn === before) {
        // 原尺寸表面由多个窗口同步借用。只暂记这次操作的时间，实际交给某个窗口后才结算。
        if (image instanceof VideoFrame) pending.set(target.canvas, elapsedMs);
        return result;
      }
      outputs.add(target.canvas);
      if (image instanceof VideoFrame) record(drawing.direct, elapsedMs);
      else {
        const sourceMs = pending.get(image);
        pending.delete(image);
        if (sourceMs !== undefined) record(drawing.source, sourceMs);
        record(drawing.scale, elapsedMs);
      }
      return result;
    },
  });
  context.getImageData = new Proxy(context.getImageData, {
    apply(original, target: CanvasRenderingContext2D, args) {
      if (args[0] !== 0 || args[1] !== 0 || args[2] !== 1 || args[3] !== 1 || !outputs.has(target.canvas))
        return Reflect.apply(original, target, args);
      const start = performance.now();
      const result = Reflect.apply(original, target, args);
      record(drawing.readback, performance.now() - start);
      return result;
    },
  });
}

/**
 * 只比较同一档最后一次预热与最后一次稳定段快照。允许不同路分别走直接和中间表面路径，
 * 每次最终绘制都要对上帧探针，原尺寸与缩放计数必须成对。毫秒数包含同步等待，不能当成 CPU 用量。
 */
export function drawingDelta(from: Drawing | undefined, to: Drawing | undefined, drawn: number, elapsedMs: number) {
  if (!from || !to || !Number.isFinite(elapsedMs) || elapsedMs <= 0) throw new Error('缺少分档绘制计时');
  const delta = (key: keyof Drawing) => {
    const count = to[key].count - from[key].count;
    const totalMs = to[key].totalMs - from[key].totalMs;
    if (!Number.isInteger(count) || count < 0 || !Number.isFinite(totalMs) || totalMs < 0 || (!count && totalMs))
      throw new Error('分档绘制计数或时间无效 ' + key);
    return { count, totalMs };
  };
  const source = delta('source');
  const scale = delta('scale');
  const direct = delta('direct');
  const readback = delta('readback');
  if (drawn <= 0 || source.count !== scale.count || direct.count + scale.count !== drawn)
    throw new Error('分档同步绘制与可见帧计数不符');
  if (source.totalMs + scale.totalMs + direct.totalMs + readback.totalMs > elapsedMs + 0.001)
    throw new Error('同步绘制超过稳定采样时长');
  return { source, scale, direct, readback };
}
