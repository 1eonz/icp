/**
 * 为免插件音频对照构建内存中的模块片段。只允许匹配原摘要的 .090 测试响应使用这份适配。
 * 所有变体共用真实播放器、Worker 与 WASM。新逻辑在播放器的函数作用域内装配，不替换旧交付文件。
 */
import type { Page } from '@playwright/test';
import { preparePlayerCandidate } from '../../build/player-candidate';
import { fixtureScript } from './media-fixture';

/** 原组直接加载。候选只替换内部初始化，诊断弱引用不延长播放器或已释放音频节点的生命周期。 */
export async function loadAudioPlayer(page: Page, baseURL: string, bounded: boolean, inlineFix: boolean) {
  const origin = new URL(baseURL).origin;
  await page.context().route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    return route.abort();
  });
  if (bounded || inlineFix) {
    const adapt = await preparePlayerCandidate({ bounded, inlineFix, diagnostics: true });
    await fixtureScript(page, baseURL, 'js/msp-plugin.js', adapt);
  }
  await page.goto(baseURL);
  await page.evaluate(() => {
    // 仅测试页面读取统计。使用 WeakMap 后统计对象不会留住已销毁的实例。
    Object.defineProperty(window, '__pcmProbes', { value: new WeakMap() });
  });
  // 与 preparePlayer 相同，按模块加载并预热共享 WASM。记录流式实例化实际收到的 URL 长度，绝不导出正文。
  return page.evaluate(async (url) => {
    const original = WebAssembly.instantiateStreaming;
    const inlineUrlLengths: number[] = [];
    if (original) {
      WebAssembly.instantiateStreaming = new Proxy(original, {
        apply(method, target, args) {
          if (args[0] instanceof Response && args[0].url.startsWith('data:')) inlineUrlLengths.push(args[0].url.length);
          return Reflect.apply(method, target, args);
        },
      });
    }
    try {
      const player = await import(url);
      const instance = await player.loadWasm();
      if (!instance) throw new Error('锁定播放器 WASM 预热失败');
      Object.assign(window, { MspPlayer: player.MspPlayer, MSP_GLOBAL_WASM_INSTANCE: instance });
      return inlineUrlLengths;
    } finally {
      WebAssembly.instantiateStreaming = original;
    }
  }, new URL('sdk/multi/js/msp-plugin.js', baseURL).href);
}
