/**
 * 用于本地降级回归。原播放器在已创建为 2D 的容器上收到 112，会从 I420 再封装一个 VideoFrame。
 * 这是页面新建的句柄，不属于 115 线程转移统计。只按对象身份计数，不保留底层像素。
 */
export type FallbackPage = Window & { icpFallback: { created: number; closed: number; drawn: number } };
export type DegradeProbe = typeof globalThis & {
  icpReadLinear: () => { cid: number; bytes: number; tier: number };
  icpTestDegrade: () => void;
  icpFirstSoftware?: { format: string | null };
};

/** 仅把主线程从 I420 封装的临时帧计入测试。浏览器原生画布和 close 成功后才增加相应计数。 */
export function installFallbackFrames() {
  const stats = { created: 0, closed: 0, drawn: 0 };
  (window as unknown as FallbackPage).icpFallback = stats;
  const known = new WeakSet<VideoFrame>();
  const drawn = new WeakSet<VideoFrame>();
  window.VideoFrame = new Proxy(window.VideoFrame, {
    construct(original, args) {
      const frame = Reflect.construct(original, args) as VideoFrame;
      if (args[1]?.format === 'I420') {
        known.add(frame);
        stats.created++;
      }
      return frame;
    },
  });
  const context = CanvasRenderingContext2D.prototype;
  context.drawImage = new Proxy(context.drawImage, {
    apply(original, target, args) {
      const result = Reflect.apply(original, target, args);
      const frame = args[0];
      if (known.has(frame) && !drawn.has(frame)) {
        drawn.add(frame);
        stats.drawn++;
      }
      return result;
    },
  });
  VideoFrame.prototype.close = new Proxy(VideoFrame.prototype.close, {
    apply(original, target, args) {
      const result = Reflect.apply(original, target, args);
      if (known.delete(target)) stats.closed++;
      return result;
    },
  });
}
