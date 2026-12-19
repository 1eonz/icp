/** 在本机打包播放器上回环真实编码包，覆盖 G.711 两种映射、AMR-NB 和降级录音。 */
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { preparePlayerCandidate } from '../../build/player-candidate';
import { fixtureScript } from './media-fixture';
import { localAudioLoop } from './audio-loop';

const guarded = process.env.ICP_TEST_CAPTURE === '1';
const group = guarded ? '@media-bridge' : '@media-audio';
// 保音组由 test:audio 在校验过的原响应内单独装配。完整组合与原件对照不能受这个参数影响。
const recovery = process.env.ICP_LOOP_RECOVERY === '1';
const label = recovery ? 'speech-recovery' : guarded ? process.env.ICP_TEST_VARIANT! : 'original';
const pulses = Number(process.env.ICP_LOOP_PULSES ?? 6);
// 只在指定的回环中制造一次受控中断。默认保留三种编码和原录音降级的普通回归。
function selectPause(value: string | undefined): 'main' | 'delivery' | undefined {
  if (!value) return undefined;
  if (value === 'main' || value === 'delivery') return value;
  throw new Error('ICP_LOOP_PAUSE 仅支持 main 或 delivery');
}
const pause = selectPause(process.env.ICP_LOOP_PAUSE);
if (!['0', '1'].includes(process.env.ICP_LOOP_RECOVERY || '0') || (recovery && (guarded || !pause)))
  throw new Error('保音对照仅支持 test:audio 的 PCMA 中断回环');
// 短抖动看音调是否完整，长阻塞同时算出旧副本舍弃量。独立后缀防止覆盖原静音对照。
// 有底噪的持续音使用低于起音阈值、高于 A 律数字静音的信号，专门测没有安静包时的追赶。
const noisy = process.env.ICP_LOOP_SIGNAL === 'noisy';
const sustained = noisy || process.env.ICP_LOOP_SIGNAL === 'tone';
const adaptive = process.env.ICP_TEST_SPEECH === '1';
const diagnostic = process.env.ICP_LOOP_ADAPTIVE === '1';
if (diagnostic && (guarded || recovery || !noisy || !pause))
  throw new Error('周期追赶诊断仅支持带中断的 noisy 本地音频测试');
const pauseMs = Number(process.env.ICP_LOOP_PAUSE_MS || 1200);
if (
  !['silence', 'tone', 'noisy'].includes(process.env.ICP_LOOP_SIGNAL || 'silence') ||
  ![120, 1200].includes(pauseMs) ||
  ((sustained || pauseMs !== 1200) && !pause)
)
  throw new Error('回环信号可选 silence、tone、noisy，有阻塞条件时可选 120 或 1200 毫秒');

for (const [payload, fallback] of [
  [0, false],
  [8, false],
  [114, false],
  [8, true],
] as const) {
  if (pause && (fallback || payload !== 8)) continue;
  const mode = fallback ? 'fallback' : 'worklet';
  const condition = pause
    ? (diagnostic ? 'overlap-probe' : label) +
      '-' +
      pause +
      (noisy ? '-noisy' : sustained ? '-tone' : '') +
      (pauseMs === 120 ? '-120ms' : '')
    : label;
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
      if (recovery || diagnostic) {
        // 只替换锁定播放器内的播放调度，采集策略与六文件组保持一致。利用弱引用单独核对静音和超限。
        const adapt = await preparePlayerCandidate({
          bounded: true,
          inlineFix: true,
          diagnostics: true,
          capture: true,
          speechRecovery: recovery,
          adaptive: diagnostic,
        });
        await fixtureScript(page, baseURL!, 'js/msp-plugin.js', adapt);
        await page.addInitScript(() => Object.defineProperty(window, '__pcmProbes', { value: new WeakMap() }));
      }
      await page.goto(baseURL!);
      const path = new URL('sdk/multi/js/msp-plugin.js', baseURL!).href;
      const result = await page.evaluate(localAudioLoop, {
        path,
        payload,
        fallback,
        pulses,
        pause,
        sustained,
        recovery: recovery || diagnostic,
        noisy,
        pauseMs,
      });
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
        expect(interruption.wallMs).toBeGreaterThanOrEqual(pauseMs === 1200 ? 1150 : 110);
        expect(interruption.after - interruption.before).toBe(interruption.held);
        if (pause === 'delivery') expect(interruption.held).toBeGreaterThan(pauseMs === 1200 ? 40 : 0);
        else expect(interruption.held).toBe(0);
        // 编码、端口、解码和所有计划起音必须保留。候选只限制本地播放提前量。
        expect(result.aligned).toBe(true);
        expect(result.unscheduledSamples).toBeGreaterThanOrEqual(0);
        if (sustained) {
          const voiced = result.voiced!;
          // 用全链路解码结果确认 1.75 秒长音确实送达。短抖动和旧版长阻塞都应保留全部有效音窗，
          // 只允许块边界量化产生的小差异。长阻塞受控组报告真实损失，不将 130 ms 排程当作完整保音。
          expect(voiced.decodedMs).toBeGreaterThanOrEqual(1700 + (pulses - 1) * 140);
          if (noisy) {
            expect(voiced.decodedMs).toBeGreaterThan(9600);
            // 追赶会缩短正弦时长。比较正向过零次数/有效时间，不能把少播的长度一概解释为丢包。
            if (adaptive || diagnostic) {
              expect(Math.abs(voiced.scheduledHz! - voiced.decodedHz!)).toBeLessThan(4);
              if (pauseMs === 1200) expect(voiced.missingMs).toBeGreaterThan(300);
            }
          }
          if ((!guarded && !diagnostic) || pauseMs === 120)
            expect(Math.abs(voiced.missingMs)).toBeLessThanOrEqual(pulses * 10);
        }
        if (guarded || recovery || diagnostic) expect(result.peakAheadMs).toBeLessThanOrEqual(130.001);
        if (recovery || diagnostic) {
          // 静音必须整包省略。将周期重叠缩短的点数、末尾不足 40 ms 的余量及硬上限丢弃分别核对。
          expect(result.recovery?.droppedFrames).toBe(0);
          expect(result.recovery?.skippedQuietFrames).toBeGreaterThanOrEqual(0);
          expect(result.recovery!.skippedQuietFrames % 160).toBe(0);
          const shortened = result.recovery!.shortenedFrames ?? 0;
          expect(result.unscheduledSamples).toBe(
            result.recovery!.skippedQuietFrames + result.recovery!.queuedFrames + shortened,
          );
          if (diagnostic && pauseMs === 1200) {
            expect(shortened).toBeGreaterThan(2400);
            expect(shortened).toBeLessThanOrEqual(result.samples / 8);
          }
          expect(result.recovery!.queuedFrames).toBeLessThan(320);
          if (noisy) expect(result.recovery!.skippedQuietFrames).toBe(0);
          else if (pauseMs === 1200) expect(result.recovery!.skippedQuietFrames).toBeGreaterThan(0);
        }
      }
      expect(result.late).toBe(0);
      expect(result.closed).toBe(result.contexts);
    },
  );
}
