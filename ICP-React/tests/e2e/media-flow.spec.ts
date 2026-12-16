/**
 * 隔离的慢消费对照和重复开停。固定同一批原运行文件、1080P25、4 Mbps、单路、无音频。
 * Playwright 进程负责采样，测试代码和报告不参加 Vite 的编译与旧包交付。
 */
import { test, expect, type Page } from '@playwright/test';
import { writeFileSync, readFileSync } from 'node:fs';
import { arch, cpus, platform, release } from 'node:os';
import { installFrameProbe, type ProbeWindow } from './frame-probe';

const count = Number(process.env.ICP_MEDIA_CYCLES || 20);
// 控制组各只改一个变量，写入独立的报告，不能用它们的结果覆盖原链路。
const control = process.env.ICP_CONTROL || 'baseline';
if (!['baseline', 'clear-log', 'revoke-url'].includes(control)) throw new Error('未知的开停对照组');
const seconds = Number(process.env.ICP_FLOW_SECONDS || 10);
const repetitions = Number(process.env.ICP_FLOW_RUNS || 3);
if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > 10)
  throw new Error('对照重复次数范围为 1 至 10');
if (!Number.isInteger(count) || count < 1 || count > 200) throw new Error('开停轮数必须是 1 至 200 的整数');
if (!Number.isInteger(seconds) || seconds < 4 || seconds > 300) throw new Error('慢消费采样时长必须为 4 至 300 秒');

/** 只读站点运行输入，采用同一版本下的完整摘要区分实际媒体链。 */
function environment(page: Page) {
  return {
    at: new Date().toISOString(),
    browser: page.context().browser()?.version(),
    platform: [platform(), release(), arch()],
    cpu: cpus()[0]?.model,
    source: 'H.264 1920×1080 25 fps 4 Mbps 无音频',
    profile: 'sdk/pkg',
    hardwareAcceleration: '未知',
    files: JSON.parse(readFileSync('build/runtime-lock.json', 'utf8')).sdk,
  };
}

/** 预先阻断所有真实网络连接，并核实没有资源或未处理的脚本错误。 */
test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL!).origin;
  const errors: string[] = [];
  problems.set(context, errors);
  context.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message.slice(0, 100))));
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === host || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
    errors.push('意外站外访问');
    return route.abort();
  });
  await context.routeWebSocket('**/*', (socket) => {
    errors.push('意外网络连接');
    socket.close();
  });
});
const problems = new WeakMap<object, string[]>();
test.afterEach(({ context }) => {
  expect(problems.get(context)).toEqual([]);
});

/** 每次导航重新创建文档，避免上一次试验的回调、计数器和实例混入另一个条件。 */
async function open(page: Page) {
  await page.goto('sdk/multi/mock-monitor.html');
  await page.locator('#selStreams').selectOption({ label: '1' });
  await page.locator('#selMode').selectOption('webcodecs');
  await page.locator('#selPkg').selectOption('pkg');
  await page.locator('#selBitrate').selectOption('4000000');
}

async function start(page: Page) {
  await page.locator('#btnStart').click();
  await expect(page.locator('#btnStop')).toBeEnabled({ timeout: 65000 });
  await expect(page.locator('#stMode')).toContainText('webcodecs');
  await expect(page.locator('.m-first')).toHaveText(/^\d+$/, { timeout: 20000 });
}

/** 原页面按秒显示数据，读取时保留样本本身的时间值，以便辨别跳秒和慢设备。 */
async function metrics(page: Page) {
  return page.evaluate(() => {
    const value = (selector: string) => Number(document.querySelector(selector)?.textContent);
    return {
      frames: (window as unknown as ProbeWindow).icpMediaProbe,
      clockMs: performance.now(),
      seconds: value('#stRun'),
      firstOutputMs: value('.m-first'),
      decoded: value('.m-total'),
      renderSkips: value('.m-drop'),
    };
  });
}

/** 终止线程之后等待已排入主线程的帧归还。没有条件补齐 close 时使用原始计数报告问题。 */
async function stop(page: Page) {
  await page.locator('#btnStop').click();
  await expect.poll(() => page.workers().length).toBe(0);
  await expect
    .poll(
      async () => {
        const { frames } = await metrics(page);
        return frames.frameReceived - frames.frameClosed;
      },
      { timeout: 3000 },
    )
    .toBe(0);
  return metrics(page);
}

// 25 fps 的周期约为 40 ms。人为延迟 90 ms 后再送入原处理器，便于观察多帧同时被主线程持有。
// 这里模拟的是异步消费者变慢，不等同于真实网络拥塞、主线程阻塞或设备解码不足。
test('@media-flow 单消费者慢绘制，确认与有界队列的独立对照', async ({ page, context }) => {
  test.setTimeout(repetitions * 3 * (85000 + seconds * 1500));
  const conditions = [];
  const groups = [
    { policy: 'baseline', ackAfterClose: false, capacity: 0 },
    { policy: 'ack', ackAfterClose: true, capacity: 0 },
    // 25 帧/秒 × 0.09 秒 ≈ 2.25 帧，向上取整为 3。只是本固定输入的实验值。
    { policy: 'bounded', ackAfterClose: false, capacity: 3 },
  ];
  for (let run = 1; run <= repetitions; run++) {
    // 轮换执行次序，让三种条件分别出现在开头、中间、末尾，减轻热机和系统负载的影响。
    for (const { policy, ackAfterClose, capacity } of groups) {
      const tab = await context.newPage();
      await tab.addInitScript(installFrameProbe, { ackAfterClose, delayMs: 90, capacity });
      await open(tab);
      await start(tab);
      // 初次 ACK 之前 Worker 仍按旧页面策略发送，启动突发单列，不能混进稳定期峰值。
      await tab.waitForFunction(() => Number(document.querySelector('#stRun')?.textContent) >= 3);
      await tab.evaluate(() => {
        const frames = (window as unknown as ProbeWindow).icpMediaProbe;
        frames.samplePeak = frames.frameReceived - frames.frameClosed;
      });
      const from = await metrics(tab);
      await tab.waitForFunction(
        (end) => Number(document.querySelector('#stRun')?.textContent) >= end,
        from.seconds + seconds,
        { timeout: (seconds + 15) * 1000 },
      );
      const to = await metrics(tab);
      const end = await stop(tab);
      await tab.close();
      const drawn = to.frames.frameDrawn - from.frames.frameDrawn;
      const drawFps = Number(((drawn * 1000) / (to.clockMs - from.clockMs)).toFixed(2));
      const row = { run, policy, ackAfterClose, capacity, delayMs: 90, drawFps, from, to, end };
      conditions.push(row);
      console.log(
        '慢消费',
        JSON.stringify({
          run,
          policy,
          drawFps,
          peak: end.frames.framePeak,
          stablePeak: to.frames.samplePeak,
          frames: end.frames.frameReceived,
          ack: end.frames.frameAck,
        }),
      );
      if (capacity) expect(end.frames.queuedPeak).toBeLessThanOrEqual(capacity);
      expect(drawn).toBeGreaterThan(0);
      if (ackAfterClose) expect(end.frames.frameAck).toBeGreaterThan(0);
      else expect(end.frames.frameAck).toBe(0);
    }
    groups.push(groups.shift()!);
    writeFileSync('dist/reports/flow.json', JSON.stringify({ ...environment(page), conditions }, null, 2) + '\n');
  }
});

test('@media-cycles 原打包链重复启停同一页面', async ({ page }) => {
  test.setTimeout(90000 + count * 20000);
  await page.addInitScript(installFrameProbe, {
    ackAfterClose: false,
    delayMs: 0,
    revokeOnStop: control === 'revoke-url',
  });
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  const rows = [];
  try {
    for (let round = 1; round <= count; round++) {
      await start(page);
      const running = await metrics(page);
      expect(running.frames.frameDrawn).toBeGreaterThan(rows.at(-1)?.end.frames.frameDrawn ?? 0);
      const activeWorkers = page.workers().length;
      const end = await stop(page);
      // 仅对本地临时测试页面清除日志，保留相同播放链。对照 DOM 计数从而排除日志文本的影响。
      if (control === 'clear-log') await page.evaluate(() => document.getElementById('log')?.replaceChildren());
      // 模拟页每条日志含一个 div 和文本节点，最多保留 600 行。区分日志增长与脱离文档的播放器。
      const { logNodes, visibleNodes, canvases } = await page.evaluate(() => {
        function size(root: Node) {
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_ALL);
          let total = 0;
          while (walker.nextNode()) total++;
          return total;
        }
        return {
          logNodes: size(document.getElementById('log')!),
          visibleNodes: size(document),
          canvases: document.querySelectorAll('canvas').length,
        };
      });
      // 每次关停后使用相同 GC 条件观察 JS 可达对象。它不是 GPU、WASM、进程 RSS 或真实用户的自然回落曲线。
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage');
      const { documents, nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters');
      rows.push({
        round,
        activeWorkers,
        stoppedWorkers: page.workers().length,
        end,
        jsHeapBytes: usedSize,
        backingBytes: backingStorageSize,
        documents,
        nodes,
        logNodes,
        visibleNodes,
        canvases,
        nonLogNodes: nodes - logNodes,
        jsEventListeners,
      });
      console.log('轮次', round, '停流后 Worker', page.workers().length, 'JS 堆', usedSize, '字节');
    }
  } finally {
    // 只在最后请求一次脱离文档的节点摘要，避免持续打开 DOM 调试域本身改变保留关系。
    // 仅按标签名计数，不写出原元素属性或业务内容。
    let detached: Record<string, number> | undefined;
    try {
      await cdp.send('DOM.enable');
      const result = await cdp.send('DOM.getDetachedDomNodes');
      detached = {};
      for (const info of result.detachedNodes) {
        const tag = info.treeNode.nodeName;
        detached[tag] = (detached[tag] ?? 0) + 1;
      }
    } catch {
      console.log('当前浏览器不提供脱离文档的节点摘要。');
    }
    await cdp.detach();
    const reportName = control === 'baseline' ? 'cycles' : 'cycles-' + control;
    writeFileSync(
      'dist/reports/' + reportName + '.json',
      JSON.stringify({ ...environment(page), control, count, rows, detached }, null, 2) + '\n',
    );
  }
  expect(rows).toHaveLength(count);
});
