/**
 * 两个本机模块 Worker 分别加载站点实际响应与只读锁定对照，进程间只传计数和摘要。
 * 额外经过真实 RTP 和解码 Worker 做一次同号换代，核对旧缓存策略的 0、8、114 编解码回调。
 */
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { sha256, targets } from '../../build/runtime';
import { verifiedWorker, workerBuild, workerInitialMiB, workerSignatures } from '../../build/wasm-pair';
import { mediaMessages } from '../../src/sdk/protocol/media-messages';
import { measureRtpBudget, measureRtpReuse } from './rtp-reuse';
import { roundTripCodec, runCodec, type CodecResult } from './wasm-codec';
import { prepareStartup } from './audio-startup-fixture';
import { exerciseStartup } from './audio-startup';

const label = process.env.ICP_TEST_WASM;

/** 只有本机站点和浏览器本地脚本可以访问，不打开真实上行或音频设备。 */
test.beforeEach(async ({ baseURL, context }) => {
  const origin = new URL(baseURL!).origin;
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === origin || ['blob:', 'data:'].includes(url.protocol) ? route.continue() : route.abort();
  });
  await context.routeWebSocket('**/*', (ws) => ws.close());
});

test('@media-wasm 同名模块响应校验，保留页面播放器、原解码入口和独立 UMP', async ({ request }) => {
  const selected = workerSignatures(workerBuild(label));
  for (const path of [
    ...selected.keys(),
    'sdk/multi/js/msp-plugin.js',
    'sdk/multi/js/worker/video.play.worker.js',
    'sdk/multi/js/huaweiSDK/ICPSDK_ALL.js',
    'ump/standalone/js/msp-plugin.js',
  ]) {
    const response = await request.get(path + '?v=wasm');
    expect(response.ok()).toBe(true);
    const bytes = await response.body();
    expect(sha256(bytes)).toBe(selected.get(path) ?? targets.get(path)!.sha256);
    const head = await request.head(path);
    expect(head.headers()['content-type']).toContain(path.endsWith('.wasm') ? 'application/wasm' : 'javascript');
    expect(head.headers()['content-length']).toBe(String(bytes.length));
    await response.dispose();
    await head.dispose();
  }
  expect((await request.get('.cache/wasm-pair/64/sdk.wasm')).status()).toBe(404);
});

test('@media-wasm 原包与复编音视频逐包对照，增长后复用编码器、解码器和回调', async ({
  page,
  baseURL,
  browserName,
  browser,
}) => {
  test.setTimeout(90000);
  const selected = workerBuild(label);
  const path = 'sdk/multi/js/worker/wasm/sdk.js';
  const source = roundTripCodec.toString();
  // 比较组使用单独的虚拟目录，重定向只限同源的两个请求，不能影响实际候选的相对 URL 解析或脚本缓存。
  const observed: string[] = [];
  for (const [name, body] of verifiedWorker('original')) {
    await page.route(new URL('locked/' + name, baseURL!).href, (route) => {
      observed.push(name);
      return route.fulfill({ body, contentType: name.endsWith('.js') ? 'text/javascript' : 'application/wasm' });
    });
  }
  await page.goto(baseURL!);
  const locked = await page.evaluate(runCodec<CodecResult>, { path: new URL('locked/' + path, baseURL!).href, source });
  await expect.poll(() => page.workers().length).toBe(0);
  expect(observed).toEqual([...workerSignatures('original').keys()]);
  const current = await page.evaluate(runCodec<CodecResult>, { path: new URL(path, baseURL!).href, source });
  await expect.poll(() => page.workers().length).toBe(0);
  writeFileSync(
    'dist/reports/wasm-pair-' + browserName + '-' + selected + '.json',
    JSON.stringify({ selected, version: browser.version(), locked, current }, null, 2) + '\n',
  );
  expect(locked.invalid).toBe(0);
  expect(locked.audio).toBe(48);
  expect(locked.video).toBeGreaterThan(8);
  expect(locked.initial).toBe(512 * 1024 ** 2);
  expect(current.initial).toBe(workerInitialMiB(selected) * 1024 ** 2);
  expect(current.invalid).toBe(0);
  expect(current.growth.detached).toBe(workerInitialMiB(selected) === 64);
  expect(current.growth.to > current.growth.from).toBe(workerInitialMiB(selected) === 64);
  expect(current.output).toEqual(locked.output);
  expect(current.times).toEqual(locked.times);
  expect(current.released).toBe(locked.released);
  expect(current.released).toContain('not found');
});

test('@media-wasm 原 RTP 分派与解码线程使用三种音频格式并重开同号', async ({ page, baseURL }) => {
  test.setTimeout(90000);
  await prepareStartup(page, baseURL!, 'locked');
  for (const payload of [0, 8, 114] as const) {
    const rounds = await page.evaluate(exerciseStartup, {
      base: new URL('sdk/multi/js/worker/', baseURL!).href,
      messages: mediaMessages.DATA_TYPE,
      payload,
    });
    await expect.poll(() => page.workers().length).toBe(0);
    expect(rounds).toHaveLength(2);
    for (const { generation, boundaries, order, invalid, peak } of rounds) {
      expect(invalid).toBe(0);
      expect(boundaries).toMatchObject([
        { phase: 'early', queued: 10, forwarded: 0, initialized: false, output: 0 },
        { phase: 'ready', queued: 10, forwarded: 0, initialized: true, output: 0 },
        { phase: 'next', queued: 0, forwarded: 12, initialized: true, output: 12 },
      ]);
      const positions = Array.from({ length: 12 }, (_, index) => index);
      expect(boundaries.at(-1)!.sequences).toEqual(positions.map((index) => generation * 12 + index + 1));
      if (payload === 114) expect(peak).toBeGreaterThan(0);
      else expect(order).toEqual(positions);
    }
  }
});

/** 对照浏览器的原生 I420 拷贝。显式 format 在部分浏览器表示请求格式转换，即使输入已是 I420 也会拒绝。 */
test('@media-wasm 原生 I420 拷贝保留裁剪后每个平面的字节与顺序', async ({ page, baseURL, browserName, browser }) => {
  await page.goto(baseURL!);
  const observation = await page.evaluate(async () => {
    // 输入为 8×6，在左上各裁掉两个像素。Y 平面全尺寸，U、V 横纵各减半。只回传校验标记。
    const input = Uint8Array.from({ length: 72 }, (_, i) => i + 1);
    const frame = new VideoFrame(input, {
      format: 'I420',
      codedWidth: 8,
      codedHeight: 6,
      visibleRect: { x: 2, y: 2, width: 6, height: 4 },
      timestamp: 1307,
    });
    try {
      const outcomes: string[] = [];
      for (const options of [{ format: 'I420' as const }, undefined]) {
        try {
          const size = frame.allocationSize(options);
          const result = new Uint8Array(size);
          await frame.copyTo(result, options);
          const expected = [
            ...input.slice(18, 24),
            ...input.slice(26, 32),
            ...input.slice(34, 40),
            ...input.slice(42, 48),
            ...input.slice(53, 56),
            ...input.slice(57, 60),
            ...input.slice(65, 68),
            ...input.slice(69, 72),
          ];
          outcomes.push(
            size === expected.length && expected.every((v, i) => result[i] === v) ? 'matched' : 'different',
          );
        } catch (error) {
          outcomes.push((error as Error).name);
        }
      }
      return { explicit: outcomes[0], native: outcomes[1] };
    } finally {
      frame.close();
    }
  });
  writeFileSync(
    'dist/reports/i420-copy-' + browserName + '.json',
    JSON.stringify({ version: browser.version(), ...observation }, null, 2) + '\n',
  );
  expect(observation.native).toBe('matched');
});

/** 同一工具链和初始内存，仅改变组帧代码。使用已核验的旧 64 组对照未完成帧的占用。 */
if (label === 'rtp')
  test('@media-wasm 同号反复停止时释放未完成帧，保留两种视频组帧结果', async ({
    page,
    baseURL,
    browserName,
    browser,
  }) => {
    test.setTimeout(90000);
    const path = 'sdk/multi/js/worker/wasm/sdk.js';
    const source = measureRtpReuse.toString();
    type Reuse = Awaited<ReturnType<typeof measureRtpReuse>>;
    for (const [name, body] of verifiedWorker('64')) {
      await page.route(new URL('control/' + name, baseURL!).href, (route) =>
        route.fulfill({ body, contentType: name.endsWith('.js') ? 'text/javascript' : 'application/wasm' }),
      );
    }
    await page.goto(baseURL!);
    const control = await page.evaluate(runCodec<Reuse>, { path: new URL('control/' + path, baseURL!).href, source });
    await expect.poll(() => page.workers().length).toBe(0);
    const current = await page.evaluate(runCodec<Reuse>, { path: new URL(path, baseURL!).href, source });
    await expect.poll(() => page.workers().length).toBe(0);
    writeFileSync(
      'dist/reports/rtp-reuse-' + browserName + '.json',
      JSON.stringify({ version: browser.version(), control, current }, null, 2) + '\n',
    );
    expect(control.initial).toBe(64 * 1024 ** 2);
    expect(current.initial).toBe(control.initial);
    expect(control.frames).toHaveLength(5);
    expect(current.frames).toEqual(control.frames);
    // 原来使用下一时间戳提交，因此 3000 组只输出前 2999 张。
    expect(control.continuous.emitted).toBe(2999);
    expect(current.continuous.emitted).toBe(control.continuous.emitted);
    expect(current.continuous.bytes).toBe(control.continuous.bytes);
    expect(current.sizes).toHaveLength(12);
    expect(control.sizes.at(-1)).toBeGreaterThan(control.initial);
    expect(current.sizes.every((size) => size === current.initial)).toBe(true);
  });

/** 只向含预算检查的 RTP 复编件投送合成大帧，原版及只改内存大小的对照均不执行。 */
if (label === 'rtp')
  test('@media-wasm 组帧输入和输出超预算后整组跳过，下一时标与同号重开仍能交付', async ({ page, baseURL }) => {
    await page.goto(baseURL!);
    const path = new URL('sdk/multi/js/worker/wasm/sdk.js', baseURL!).href;
    const frames = await page.evaluate(runCodec<Awaited<ReturnType<typeof measureRtpBudget>>>, {
      path,
      source: measureRtpBudget.toString(),
    });
    await expect.poll(() => page.workers().length).toBe(0);
    // 每轮只交付超限前的 IDR、恢复 IDR 和后续预测帧。超限组不应产生带 3600 时标的回调。
    expect(frames).toEqual(
      [19, 38].flatMap((last) => [
        { type: 5, timestamp: 0, length: 6, last: 16 },
        { type: 5, timestamp: 7200, length: 6, last },
        { type: 1, timestamp: 10800, length: 6, last: 77 },
      ]),
    );
  });
