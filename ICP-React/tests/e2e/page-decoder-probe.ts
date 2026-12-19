/**
 * 只在 Playwright 文档统计浏览器页端 WebCodecs 的构造、配置、实际喂入和关闭。
 * 不进入 Worker，不保存压缩帧或原生句柄。静态能力查询仍由原浏览器方法执行。
 */
export interface DecoderProbeWindow extends Window {
  pageDecoders: { created: number; configured: number; decoded: number; closed: number };
}

/** 在加载 SDK 前执行，随本次页面销毁。原生调用成功后才计数，错误保留原抛出形式。 */
export function installPageDecoderProbe() {
  const counters = { created: 0, configured: 0, decoded: 0, closed: 0 };
  (window as unknown as DecoderProbeWindow).pageDecoders = counters;
  if (typeof VideoDecoder !== 'function') return;
  const original = VideoDecoder;
  window.VideoDecoder = new Proxy(original, {
    construct(target, args, receiver) {
      const decoder = Reflect.construct(target, args, receiver);
      counters.created++;
      return decoder;
    },
  });
  for (const [method, field] of [
    ['configure', 'configured'],
    ['decode', 'decoded'],
    ['close', 'closed'],
  ] as const) {
    const handler = original.prototype[method];
    Object.defineProperty(original.prototype, method, {
      ...Object.getOwnPropertyDescriptor(original.prototype, method),
      value: new Proxy(handler, {
        apply(target, owner, args) {
          const result = Reflect.apply(target, owner, args);
          counters[field]++;
          return result;
        },
      }),
    });
  }
}
