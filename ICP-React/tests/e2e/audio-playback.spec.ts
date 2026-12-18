/**
 * 在同一浏览器分别加载原文件与隔离候选。只用本机合成数据，报告区分队列上限和人耳端到端延迟。
 * 流式 WASM 与 PCM 限制独立选择，以便单独归因，绝不把实验文件写入正式站点。
 */
import { writeFileSync } from 'node:fs';
import { cpus, platform, release } from 'node:os';
import { expect, test } from '@playwright/test';
import { mediaMessages } from '../../src/sdk/protocol/media-messages';
import { loadAudioPlayer } from './audio-fixture';
import { exerciseAudio } from './audio-playback';

for (const bounded of [false, true]) {
  const variant = bounded ? 'bounded' : 'original';
  test(
    '@media-audio 真实播放器 G.711 突发、暂停和设备切换 ' + variant,
    async ({ page, browser, browserName, baseURL }) => {
      test.setTimeout(120_000);
      const inlineUrls = await loadAudioPlayer(page, baseURL!, bounded, false);
      const workerUrl = new URL('sdk/multi/js/worker/video.play.worker.js', baseURL!).href;
      const data = [];
      for (const payload of [0, 8] as const) {
        for (const fromWorker of [false, true]) {
          const result = await page.evaluate(exerciseAudio, {
            workerUrl,
            messages: mediaMessages.DATA_TYPE,
            payload,
            fromWorker,
          });
          await expect.poll(() => page.workers().length).toBe(0);
          data.push(result);
          console.log(variant, { payload, fromWorker, burstMs: result.burstMs, after200Ms: result.after200Ms });
          expect(result).toMatchObject({
            invalid: 0,
            sent: 126,
            notifications: 126,
            fed: 124,
            stops: 1,
            received: fromWorker ? 126 : 0,
            played: fromWorker ? 0 : 126,
            feedsDuringPause: 0,
            pauseStates: [true, false],
            volume: 0,
            replaced: true,
          });
          expect(result.startedSources).toBeGreaterThan(0);
          if (bounded) {
            expect(result.steadyDrops).toBe(0);
            expect(result.burstMs).toBeLessThanOrEqual(350.001);
            expect(result.after200Ms).toBeLessThanOrEqual(350.001);
            expect(result.scheduledPeakMs).toBeLessThanOrEqual(130.001);
            expect(result.beforeSwitch!.droppedFrames).toBeGreaterThan(0);
            expect(result.disconnected).toBe(result.startedSources);
            for (const disposed of [result.afterSwitch, result.afterStop])
              expect(disposed).toMatchObject({
                activeSources: 0,
                queuedFrames: 0,
                totalPendingMs: 0,
                failedScheduleFrames: 0,
              });
          } else {
            expect(result.beforeSwitch).toBeUndefined();
            expect(result.burstMs).toBeGreaterThan(1000);
          }
        }
      }
      const env = { browserName, version: browser.version(), os: platform() + ' ' + release(), cpu: cpus()[0]?.model };
      writeFileSync(
        'dist/reports/audio-playback-' + browserName + '-' + variant + '.json',
        JSON.stringify({ env, inlineUrls, data }, null, 2) + '\n',
      );
    },
  );
}

// 内联 WASM 的 data URL 可能被浏览器当作脚本地址。这里只求出一次回调栈的长度，不生成日志风暴。
for (const inlineFix of [false, true]) {
  const variant = inlineFix ? 'buffer' : 'original';
  test(
    '@media-audio 内联 WASM 加载方式与一次 PCM 回调栈 ' + variant,
    async ({ page, browser, browserName, baseURL }) => {
      test.setTimeout(60_000);
      const streamingUrlLengths = await loadAudioPlayer(page, baseURL!, false, inlineFix);
      const result = await page.evaluate(exerciseAudio, {
        workerUrl: '',
        messages: mediaMessages.DATA_TYPE,
        payload: 0 as const,
        fromWorker: false,
        inspectStack: true,
      });
      const summary = {
        browserName,
        version: browser.version(),
        variant,
        streamingUrlLengths,
        stackLength: result.stackLength,
        inlineStack: result.inlineStack,
        notifications: result.notifications,
        invalid: result.invalid,
      };
      console.log('WASM', summary);
      writeFileSync(
        'dist/reports/wasm-url-' + browserName + '-' + variant + '.json',
        JSON.stringify(summary, null, 2) + '\n',
      );
      expect(result).toMatchObject({ sent: 126, notifications: 126, fed: 124, invalid: 0 });
      if (inlineFix) {
        expect(streamingUrlLengths).toEqual([]);
        expect(result.inlineStack).toBe(false);
        expect(result.stackLength).toBeLessThan(16_384);
      } else {
        // 各浏览器可截断或隐藏 data URL，原组的实际栈长度只记录，不把某个引擎的表现强制套到其它引擎。
        expect(streamingUrlLengths[0]).toBeGreaterThan(16_000_000);
      }
    },
  );
}
