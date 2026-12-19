/** 在本机打包播放器上回环真实编码包，覆盖 G.711 两种映射、AMR-NB 和降级录音。 */
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { localAudioLoop } from './audio-loop';

const guarded = process.env.ICP_TEST_CAPTURE === '1';
const group = guarded ? '@media-bridge' : '@media-audio';
const label = guarded ? process.env.ICP_TEST_VARIANT! : 'original';
const pulses = Number(process.env.ICP_LOOP_PULSES ?? 6);
// 只在指定的回环中制造一次受控中断。默认保留三种编码和原录音降级的普通回归。
function selectPause(value: string | undefined): 'main' | 'delivery' | undefined {
  if (!value) return undefined;
  if (value === 'main' || value === 'delivery') return value;
  throw new Error('ICP_LOOP_PAUSE 仅支持 main 或 delivery');
}
const pause = selectPause(process.env.ICP_LOOP_PAUSE);

for (const [payload, fallback] of [
  [0, false],
  [8, false],
  [114, false],
  [8, true],
] as const) {
  if (pause && (fallback || payload !== 8)) continue;
  const mode = fallback ? 'fallback' : 'worklet';
  const condition = pause ? label + '-' + pause : label;
  test(
    group + ' 纯音频回环 ' + payload + ' ' + mode + ' ' + condition,
    async ({ browser, browserName, baseURL, page }) => {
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
      const result = await page.evaluate(localAudioLoop, { path, payload, fallback, pulses, pause });
      const filename = ['audio-loop', browserName, condition, payload, mode, pulses].join('-');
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
      if (pause) {
        const { interruption } = result;
        expect(interruption.mode).toBe(pause);
        expect(interruption.wallMs).toBeGreaterThanOrEqual(1150);
        expect(interruption.after - interruption.before).toBe(interruption.held);
        if (pause === 'delivery') expect(interruption.held).toBeGreaterThan(40);
        else expect(interruption.held).toBe(0);
        // 编码、端口、解码和所有计划起音必须保留。候选只限制本地播放提前量。
        expect(result.aligned).toBe(true);
        expect(result.unscheduledSamples).toBeGreaterThanOrEqual(0);
        if (guarded) expect(result.peakAheadMs).toBeLessThanOrEqual(130.001);
      }
      expect(result.late).toBe(0);
      expect(result.closed).toBe(result.contexts);
    },
  );
}
