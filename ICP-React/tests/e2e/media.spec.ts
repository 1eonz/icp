/**
 * 原包媒体回归。只在受控本机页面生成 H.264 Annex B 码流，保留两个入口的 Worker、WASM 和播放器字节。
 * 同一张表上分别记录首个解码输出、吞吐、帧差与线程回收。指标来自测试页，不代表真实摄像头性能。
 */
import { test, expect, type Page } from '@playwright/test';
import { cpus, arch, platform, release } from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { installFrameProbe, type ProbeWindow } from './frame-probe';
import { installPageDecoderProbe, type DecoderProbeWindow } from './page-decoder-probe';

const seconds = Number(process.env.ICP_MEDIA_SECONDS || 6);
if (!Number.isInteger(seconds) || seconds < 3 || seconds > 3600)
  throw new Error('ICP_MEDIA_SECONDS 须在 3 至 3600 秒之间');
const baseline = JSON.parse(readFileSync('build/runtime-lock.json', 'utf8')).sdk;

/** 以下计数是本页每秒刷新的解码统计。累计送入减累计输出包含已经跳过的帧，不能直接解释为队列长度。 */
function readCounters() {
  const value = (selector: string) => Number(document.querySelector(selector)?.textContent);
  return {
    elapsedSeconds: value('#stRun'),
    inputFps: value('#stFed'),
    outputFps: value('#stDec'),
    gapFrames: value('#stBacklog'),
    streams: [...document.querySelectorAll('.metrics')].map((row) => ({
      firstOutputMs: Number(row.querySelector('.m-first')?.textContent),
      decoded: Number(row.querySelector('.m-total')?.textContent),
      skipped: Number(row.querySelector('.m-drop')?.textContent),
      latencyText: row.querySelector('.m-lat')?.textContent,
    })),
  };
}

/** 只观察当前文档主线程的 V8 指标。没有采集显存、媒体进程、独立 Worker 堆或整机占用。 */
async function memory(page: Page) {
  // Firefox 使用 Gecko，不能通过 Chromium DevTools Protocol 读取 V8 堆。保留线程实数，内存标记未知。
  if (page.context().browser()?.browserType().name() !== 'chromium') {
    return { jsHeapBytes: null, backingBytes: null, workers: page.workers().length };
  }
  const session = await page.context().newCDPSession(page);
  try {
    const { usedSize, backingStorageSize } = await session.send('Runtime.getHeapUsage');
    return { jsHeapBytes: usedSize, backingBytes: backingStorageSize, workers: page.workers().length };
  } finally {
    await session.detach();
  }
}

const plans = [
  { chain: 'js', mode: 'webcodecs', count: 1 },
  { chain: 'pkg', mode: 'webcodecs', count: 1 },
  { chain: 'pkg', mode: 'wasm', count: 1 },
  { chain: 'pkg', mode: 'webcodecs', count: 2 },
] as const;

// 只有明确启动候选预览的测试进程才走变更后的模块，报告分开保存，不覆盖历史原组。
const candidate = process.env.ICP_TEST_CANDIDATE === '1';
// 区分单项播放器、包含本地清理的组合及其独占转移变体，避免同参数复测互相覆盖。
const bridgePrefix = (process.env.ICP_TEST_VARIANT || 'bridge') + '-';
const candidatePrefix = process.env.ICP_TEST_BRIDGE === '1' ? bridgePrefix : 'candidate-';
const suite = candidate ? '@media-candidate 候选媒体链 ' : '@media 原媒体链 ';
for (const { chain, mode, count } of plans) {
  if (candidate && chain !== 'pkg') continue;
  const label =
    (candidate ? candidatePrefix : '') +
    (process.env.ICP_BROWSER === 'firefox' ? 'firefox-' : '') +
    [chain, mode, count].join('-');
  test(suite + label + ' 首帧、连续输出与停流', async ({ page, context, baseURL, browser }) => {
    test.setTimeout(100000 + seconds * 1500);
    const issues: string[] = [];
    const origin = new URL(baseURL!).origin;
    page.on('pageerror', (err) => issues.push(err.message.slice(0, 120)));
    page.on('response', (res) => {
      if (res.status() >= 400) issues.push('资源加载失败 ' + new URL(res.url()).pathname);
    });
    // 旧模拟器在 RTP Worker 内自行生成 MockWebSocket。测试不打开任何真实媒体连接。
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
      issues.push('出现站外资源请求');
      return route.abort();
    });
    await context.routeWebSocket('**/*', (ws) => {
      issues.push('出现真实 WebSocket');
      ws.close();
    });
    await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0 });
    await page.addInitScript(installPageDecoderProbe);
    await page.goto('sdk/multi/mock-monitor.html');
    const before = await memory(page);
    await page.locator('#selStreams').selectOption({ label: String(count) });
    await page.locator('#selMode').selectOption(mode);
    await page.locator('#selPkg').selectOption(chain);
    await page.locator('#selBitrate').selectOption('4000000');
    await page.locator('#btnStart').click();
    // 编码 12 秒测试源可能慢于实际播放，等待就绪或明确失败。启动错误要优先于超时展示。
    await page.waitForFunction(
      () =>
        !document.querySelector<HTMLButtonElement>('#btnStop')!.disabled ||
        document.querySelector('#log')?.textContent?.includes('启动失败'),
      undefined,
      { timeout: 65000 },
    );
    await expect(page.locator('#log')).not.toContainText('启动失败');
    const runningMode = await page.locator('#stMode').innerText();
    const samples: Awaited<ReturnType<typeof readCounters>>[] = [];
    let during = await memory(page);
    try {
      // 观察界面内的秒计数，不在页面注入定时器。允许繁忙时跳过采样，保留各次实际时间。
      let last = 0;
      while (last < seconds) {
        await page.waitForFunction((prev) => Number(document.querySelector('#stRun')?.textContent) > prev, last, {
          timeout: 15000,
        });
        const current = await page.evaluate(readCounters);
        samples.push(current);
        last = current.elapsedSeconds;
        if (samples.length === 2) during = await memory(page);
      }
      await page.screenshot({ path: 'dist/reports/media-' + label + '.png' });
    } finally {
      if (await page.locator('#btnStop').isEnabled()) await page.locator('#btnStop').click();
    }
    // 等待浏览器通知工作线程退出，按钮变灰本身不代表实际资源已被回收。
    await expect.poll(() => page.workers().length).toBe(0);
    const after = await memory(page);
    const frames = await page.evaluate(() => (window as unknown as ProbeWindow).icpMediaProbe);
    // Worker 独立解码时页面只消费 112 或 115。将原生实例计数与实际出图一起记录，防止把未播放当优化。
    const pageDecoders = await page.evaluate(() => (window as unknown as DecoderProbeWindow).pageDecoders);
    const summary = {
      label,
      finishedAt: new Date().toISOString(),
      browser: browser.version(),
      cpu: cpus()[0]?.model,
      system: [platform(), release(), arch()],
      input: { codec: 'H.264', width: 1920, height: 1080, fps: 25, bitrate: 4000000, count, audio: false },
      chain,
      mode,
      runningMode,
      hardwareAcceleration: '未知',
      before,
      during,
      after,
      frames,
      pageDecoders,
      samples,
      issues,
      candidate,
      baseline,
    };
    writeFileSync('dist/reports/media-' + label + '.json', JSON.stringify(summary, null, 2) + '\n');
    const end = samples.at(-1)!;
    console.log(
      label,
      JSON.stringify({
        firstMs: end.streams.map((x) => x.firstOutputMs),
        output: end.outputFps,
        gap: end.gapFrames,
        remaining: after.workers,
        pageDecoders,
      }),
    );
    expect(issues).toEqual([]);
    if (chain === 'pkg') expect(pageDecoders.decoded).toBe(0);
    // 只要求启用 flow 的组合省掉闲置页端解码器。原件及单项对照保留原生分配供比较。
    if (chain === 'pkg' && process.env.ICP_TEST_FLOW === '1')
      expect(pageDecoders).toEqual({ created: 0, configured: 0, decoded: 0, closed: 0 });
    expect(frames.decoderWorkers).toBeGreaterThanOrEqual(count);
    expect(frames.frameReceived + frames.yuvReceived).toBeGreaterThan(0);
    if (frames.frameReceived > 0) expect(frames.frameDrawn).toBeGreaterThan(0);
    expect(runningMode).toContain(mode);
    expect(end.streams).toHaveLength(count);
    for (const [i, stream] of end.streams.entries()) {
      expect(stream.firstOutputMs).toBeGreaterThan(0);
      expect(stream.decoded).toBeGreaterThan(samples[0]!.streams[i]!.decoded);
    }
    await expect(page.locator('#btnStart')).toBeEnabled();
  });
}
