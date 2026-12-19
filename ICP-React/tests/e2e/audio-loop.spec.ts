/** 在本机打包播放器上回环真实编码包，覆盖 G.711 两种映射、AMR-NB 和降级录音。 */
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { localAudioLoop } from './audio-loop';

const guarded = process.env.ICP_TEST_CAPTURE === '1';
const group = guarded ? '@media-bridge' : '@media-audio';
const label = guarded ? process.env.ICP_TEST_VARIANT! : 'original';
const pulses = Number(process.env.ICP_LOOP_PULSES ?? 6);

for (const [payload, fallback] of [
  [0, false],
  [8, false],
  [114, false],
  [8, true],
] as const) {
  const mode = fallback ? 'fallback' : 'worklet';
  test(group + ' 纯音频回环 ' + payload + ' ' + mode + ' ' + label, async ({ browser, browserName, baseURL, page }) => {
    if (!Number.isInteger(pulses) || pulses < 4 || pulses > 120)
      throw new Error('ICP_LOOP_PULSES 只支持 4 至 120 次起音');
    test.setTimeout(45000 + pulses * 1000);
    const origin = new URL(baseURL!).origin;
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.name));
    await page.context().route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
      errors.push('站外请求');
      return route.abort();
    });
    await page.context().routeWebSocket('**/*', (ws) => {
      errors.push('外部连接');
      ws.close();
    });
    await page.goto(baseURL!);
    const path = new URL('sdk/multi/js/msp-plugin.js', baseURL!).href;
    const result = await page.evaluate(localAudioLoop, { path, payload, fallback, pulses });
    const filename = ['audio-loop', browserName, label, payload, mode, pulses].join('-');
    writeFileSync(
      'dist/reports/' + filename + '.json',
      JSON.stringify({ label, browser: browser.version(), pulses, ...result }, null, 2) + '\n',
    );
    // 单调起音与包计数负责功能断言。不同浏览器的音频时钟粒度和后台负载不同，不用单次延迟当作产品门槛。
    expect(errors).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.requests).toBe(1);
    expect(result.types).toEqual([payload]);
    expect(result.invalid).toBe(0);
    expect(result.usingWorklet).toBe(!fallback);
    expect(result.counts).toEqual([pulses, pulses, pulses]);
    expect(result.received).toBe(result.sent);
    expect(result.samples).toBe(result.sent * 160);
    expect(result.late).toBe(0);
    expect(result.closed).toBe(result.contexts);
  });
}
