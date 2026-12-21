/** 合成音轨和广播文件的时序回归。两组都读取站点真实响应，不改写播放器，不触发系统设备权限。 */
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { exerciseCapture } from './capture-race';
import { exerciseCaptureInput } from './capture-input';
import { exerciseMicResume } from './mic-resume';
import { exerciseEncodedSilence, exerciseSilentReentry, exerciseSilentVideo } from './silent-reentry';

const integrated = process.env.ICP_TEST_INTEGRATED === '1';
const guarded = process.env.ICP_TEST_CAPTURE === '1';
const group = guarded ? '@media-bridge' : '@media-audio';
const label = guarded ? process.env.ICP_TEST_VARIANT! : 'original';

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.context().route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
    return route.abort();
  });
  await page.context().routeWebSocket('**/*', (socket) => socket.close());
  await page.goto(baseURL!);
});

test(group + ' 采集挂断后轨道、模块和文件的迟到回调 ' + label, async ({ page, baseURL, browserName, browser }) => {
  test.setTimeout(60000);
  const data = await page.evaluate(exerciseCapture, {
    path: new URL('sdk/multi/js/msp-plugin.js', baseURL!).href,
    integrated,
  });
  writeFileSync(
    'dist/reports/capture-race-' + browserName + '-' + label + '.json',
    JSON.stringify({ browser: browser.version(), label, ...data }, null, 2) + '\n',
  );
  expect(data.requests).toBe(0);
  expect(data.freed).toBe(data.allocations);
  expect(data.track.started).toBe(true);
  expect(data.track.listeners).toBe(guarded ? 0 : 1);
  // 锁定版的复现条件与保护组分开记录。不能以测试页 finally 的兜底回收代替 SDK 自身清理。
  expect(data.track.restarted).toBe(!guarded);
  expect(data.track.lateAllocations).toBe(guarded ? 0 : 1);
  expect(data.track.lateEncoded).toBe(guarded ? 0 : 1);
  for (const result of data.worklet) {
    expect(result.stopped).toBe(true);
    expect(result.createdAfterStop).toBe(guarded ? 0 : 1);
    expect(result.hasContext).toBe(!guarded);
  }
  expect(data.wave).toEqual({ sameRecorder: guarded, oldNode: !guarded, oldHandler: !guarded, fallback: !guarded });
  for (const file of data.files) {
    expect(file.fallback).toBe(file.failure);
    expect(file.signal > 0).toBe(!file.failure);
    if (integrated) {
      expect(file.loads).toBe(1);
      if (!file.failure) expect(file.signal).toBeGreaterThan(50);
    } else expect(file.loads).toBeGreaterThanOrEqual(file.failure ? 1 : 2);
    expect(file.late).toBe(0);
  }
  expect(data.input.recreated).toBe(!guarded);
  if (guarded) expect(data.input.contexts).toBe(0);
  for (const action of data.switches) {
    const replacing = action.stage === 'replace';
    const cancelled = guarded && action.stage !== 'active';
    const neverRequested = cancelled && action.stage === 'enumerate';
    expect(action.success).toBe(!cancelled);
    expect(action.calls).toEqual(neverRequested ? [] : replacing ? ['first', 'second'] : ['first']);
    expect(action.initialStopped).toBe(true);
    expect(action.nextLive).toBe(true);
    // 若枚举时已取消，测试预先创建的合成流未交给 SDK。此时它仍属于本测试，必须保持原样。
    expect(action.lateLive).toBe(cancelled && !neverRequested ? 0 : 2);
    expect(action.resumed).toBe(Number(replacing) + Number(!cancelled));
    expect(action.attached).toBe(cancelled ? (replacing ? 'second' : 'none') : 'first');
  }
  for (const opening of data.openings) {
    const accepted = opening.stage === 'normal' || (!guarded && opening.stage !== 'failure');
    const retry = opening.stage === 'retry';
    expect(opening.success).toBe(accepted);
    expect(opening.attached).toBe(accepted);
    expect(opening.initialized).toBe(Number(accepted));
    expect(opening.removed).toBe(opening.initialized);
    if (opening.stage === 'loader') expect(opening.liveBeforeResume).toBe(!guarded);
    // 取消重试时测试页预备的第二条流未曾交给 SDK，仍应保持活跃。
    expect(opening.live).toBe(!guarded || retry || accepted);
    expect(opening.calls).toEqual(retry ? (guarded ? ['va'] : ['va', 'v']) : ['a']);
  }
});

for (const fallback of [false, true]) {
  const mode = fallback ? 'fallback' : 'worklet';
  test(group + ' 合成麦克风完整录音与上行 ' + mode + ' ' + label, async ({ page, baseURL, browserName, browser }) => {
    const path = new URL('sdk/multi/js/msp-plugin.js', baseURL!).href;
    const data = await page.evaluate(exerciseCaptureInput, { path, fallback });
    writeFileSync(
      'dist/reports/capture-input-' + browserName + '-' + label + '-' + mode + '.json',
      JSON.stringify({ browser: browser.version(), label, ...data }, null, 2) + '\n',
    );
    expect(data.requests).toEqual([
      {
        audio: { deviceId: { exact: 'sine' }, echoCancellation: true, noiseSuppression: true },
        video: false,
      },
    ]);
    expect(data.modules).toBe(1);
    expect(data.worklet).toBe(!fallback);
    expect(data.errors).toEqual([]);
    expect(data.samples).toBe(data.recorded);
    expect(data.delivered).toBe(Math.floor(data.recorded / 160));
    expect(data.mismatch).toBe(0);
    expect(data.allocated).toBe(data.delivered);
    expect(data.freed).toBe(data.allocated);
    expect(data.dtmf).toEqual([0, -1, 0]);
    expect(data.afterStopDtmf).toBe(-2);
    expect(data.lateFrames).toBe(0);
    expect(data.lateCallbacks).toBe(0);
    expect(data.closed).toBe(data.contexts);
    expect(data.attached).toBe(false);
    expect(data.track).toBe('ended');
    if (guarded) expect(data.handler).toBe(false);
  });
}

// 此处保留 SDK 自己的回调，让浏览器真实决定采集块长，分开核对存储边界与 160 样本编码边界。
if (integrated) {
  for (const fallback of [false, true]) {
    const mode = fallback ? 'fallback' : 'worklet';
    test(group + ' 内部录音跨存储块逐样本比对 ' + mode, async ({ page, baseURL, browserName, browser }) => {
      const path = new URL('sdk/multi/js/msp-plugin.js', baseURL!).href;
      const data = await page.evaluate(exerciseCaptureInput, { path, fallback, internal: true });
      writeFileSync(
        'dist/reports/recording-' + browserName + '-' + label + '-' + mode + '.json',
        JSON.stringify({ browser: browser.version(), label, ...data }, null, 2) + '\n',
      );
      expect(data.errors).toEqual([]);
      expect(data.compact).toBe(true);
      expect(data.worklet).toBe(!fallback);
      expect(data.samples).toBeGreaterThanOrEqual(33600);
      expect(data.recorded).toBe(data.samples);
      expect(data.delivered).toBe(Math.floor(data.recorded / 160));
      expect(data.mismatch).toBe(0);
      expect(data.allocated).toBe(data.freed);
      expect(data.closed).toBe(data.contexts);
      expect(data.lateFrames).toBe(0);
      expect(data.handler).toBe(false);
      expect(data.track).toBe('ended');
    });
  }
}

/** 不把上次已停麦的尾部当作下一次开麦的前缀。原件组明确记录已观察到的差异。 */
test(group + ' 停麦后再次开启不混入旧尾包 ' + label, async ({ page, baseURL, browserName, browser }) => {
  const path = new URL('sdk/multi/js/msp-plugin.js', baseURL!).href;
  const result = await page.evaluate(exerciseMicResume, { path });
  writeFileSync(
    'dist/reports/mic-resume-' + browserName + '-' + label + '.json',
    JSON.stringify({ browser: browser.version(), label, ...result }, null, 2) + '\n',
  );
  expect(result.ended).toBe(true);
  expect(result.separate).toBe(true);
  expect(result.closes).toBe(2);
  expect(result.released).toBe(result.allocations);
  expect(result.firstCount).toBe(1);
  expect(result.packets).toBe(1);
  expect(result.oldSamples).toBe(guarded ? 0 : 159);
  expect(result.newSamples).toBe(guarded ? 160 : 1);
});

/** 不经过挂断直接切换设备，保留当前通话编号和编码器，单独核对旧录音器的尾包与迟到回调。 */
if (integrated) {
  test(group + ' 通话中换麦不混入旧设备尾包', async ({ page, baseURL, browserName, browser }) => {
    const path = new URL('sdk/multi/js/msp-plugin.js', baseURL!).href;
    const result = await page.evaluate(exerciseMicResume, { path, replace: true });
    writeFileSync(
      'dist/reports/mic-replace-' + browserName + '-' + label + '.json',
      JSON.stringify({ browser: browser.version(), label, ...result }, null, 2) + '\n',
    );
    expect(result).toMatchObject({
      ended: true,
      separate: true,
      closes: 2,
      packets: 1,
      firstCount: 1,
      oldSamples: 0,
      newSamples: 160,
    });
    expect(result.released).toBe(result.allocations);
  });
}

/** 原件按反例验收。各组先保存即时计数，不能用页面退出或测试托底清理后的数字代替 SDK 自身状态。 */
test(
  group + ' 上行首包内挂断、静音保活重开和已排队的旧回调 ' + label,
  async ({ page, baseURL, browserName, browser }) => {
    const path = new URL('sdk/multi/js/msp-plugin.js', baseURL!).href;
    const mic = await page.evaluate(exerciseMicResume, { path, interrupt: true });
    const silent = await page.evaluate(exerciseSilentReentry, path);
    // 原包遵循单帧配置。12 月上游源码将静默 GOP 固定为 30 帧，测试必须完整走过首段编码。
    const gop = integrated ? 30 : 1;
    const video = await page.evaluate(exerciseSilentVideo, { path, gop });
    const encoded = await page.evaluate(exerciseEncodedSilence, path);
    const file = 'dist/reports/capture-reentry-' + browserName + '-' + label + '.json';
    const report = { browser: browser.version(), label, mic, silent, video, encoded };
    writeFileSync(file, JSON.stringify(report, null, 2) + '\n');
    expect(mic.ended && mic.separate).toBe(true);
    expect(mic.closes).toBe(2);
    expect(mic.released).toBe(mic.allocations);
    expect(mic.firstCount).toBe(guarded ? 1 : 2);
    expect(mic.packets).toBe(guarded ? 1 : 2);
    expect(mic.oldSamples).toBe(guarded ? 0 : 319);
    expect(mic.newSamples).toBe(guarded ? 160 : 1);
    for (const result of Object.values(silent)) expect(result.freed).toBe(result.input);
    expect(silent.stop).toMatchObject({ packets: 1, during: guarded ? 0 : 1, remaining: 0 });
    expect(silent.restart).toMatchObject({ packets: 2, during: guarded ? 1 : 2, remaining: guarded ? 0 : 1 });
    expect(silent.late).toMatchObject({ packets: guarded ? 2 : 3, during: 1, remaining: 0 });
    expect(silent.gate).toMatchObject({ packets: 0, invalid: guarded ? 0 : 1, during: guarded ? 0 : 1 });
    expect(silent.source).toMatchObject({ packets: 1, invalid: guarded ? 0 : 1, remainder: guarded ? 0 : 159 });
    for (const row of Object.values(video)) {
      expect(row.freed).toBe(row.allocations);
      expect(row.stopped).toBe(true);
      expect(row.partial).toBe(0);
    }
    const firstGroup = Array.from({ length: gop }, () => [1, 2]).flat();
    expect(video.normal).toMatchObject({ packets: [...firstGroup, 1, 2], encoded: gop, cache: 2 });
    const delivered = guarded ? [...firstGroup, 1] : [...firstGroup, 1, 2];
    expect(video.stop).toMatchObject({ packets: delivered, encoded: gop, cache: 0 });
    expect(video.restart).toMatchObject({ packets: delivered, encoded: gop + 1, cache: guarded ? 0 : 2 });
    expect(video.gate).toMatchObject({ packets: firstGroup, encoded: guarded ? gop + 1 : gop + 2, cache: 0 });
    expect(video.first).toMatchObject({ packets: guarded ? [1] : [1, 2], encoded: 2, cache: guarded ? 0 : 2 });
    // 真实黑帧不依赖合成标记。完整帧应含多包且有一个帧尾，单独停止视频不应丢掉下一包 PCMA。
    expect(encoded).toMatchObject({ stopped: true, audio: [8], markers: 1, cleared: true });
    expect(encoded.next.length).toBeGreaterThan(1);
    expect(encoded.next.every((type) => type === 102)).toBe(true);
    // 原件停止后不再走静默专用的 SEI 过滤，首轮多一包。保活正常时仍只返回 SPS、PPS 和 IDR。
    expect(encoded.first).toBe(guarded ? 1 : 4);
    expect(encoded.firstUnits).toEqual(guarded ? [7] : [7, 8, 6, 5]);
    expect(encoded.nextUnits).toEqual([7, 8, 5]);
  },
);
