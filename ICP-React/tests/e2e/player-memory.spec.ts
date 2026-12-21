/**
 * 隔离测量页面空壳、播放器模块、主线程 WASM、换页和关页的分段占用。
 * 同源空白页由测试替身提供，播放器仍是本机预览站点实际响应。无监控流、无 UI、无强制 GC。
 */
import { writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';
import { expect, test } from '@playwright/test';
import { sampleProcesses } from './process-memory';
import { playerBaseline, playerPath } from '../../build/player-candidate';

type Wasm = { HEAP8: Int8Array };
type Player = { loadWasm: () => Promise<Wasm> };
type Host = Window & { MSP_GLOBAL_WASM_INSTANCE?: Wasm; resumeWarmup?: () => Promise<void> };
// 普通预览、单项播放器与两种完整独立 SDK 的测量必须分开落盘，默认仍用锁定版。
const compact = process.env.ICP_TEST_PAGE_COMPACT === '1';
const pageCodec = process.env.ICP_TEST_PAGE_CODEC === '1';
// 分开第一阶段源码组合与旧播放器换芯实验。两者同为 64 MiB，但加载器和上层 JS 不同。
const experiment = compact ? 'page64' : 'page';
const pageLabel = process.env.ICP_TEST_INTEGRATED === '1' ? 'integrated' : experiment;
const playerLabel = process.env.ICP_TEST_CANDIDATE === '1' ? 'player' : 'original';
const label = pageCodec ? pageLabel : playerLabel;
const initialBytes = (compact ? 64 : 512) * 2 ** 20;
const idleSeconds = Number(process.env.ICP_MEMORY_IDLE_SECONDS ?? 10);
const preload = process.env.ICP_MEMORY_PRELOAD ?? 'auto';

test('@media-memory 播放器导入、预热、复用及关页内存 ' + label, async ({ browser, browserName, page, baseURL }) => {
  test.skip(browserName !== 'chromium', '本项需要 Chromium 进程与页面内存计数，Firefox 不填零值');
  if (!Number.isInteger(idleSeconds) || idleSeconds < 1 || idleSeconds > 180)
    throw new Error('ICP_MEMORY_IDLE_SECONDS 应为 1 至 180 秒');
  if (preload !== 'auto' && preload !== 'hold') throw new Error('ICP_MEMORY_PRELOAD 应为 auto 或 hold');
  test.setTimeout(120000 + idleSeconds * 6000);
  const path = new URL(playerPath, baseURL!).href;
  const hash = label === 'original' ? playerBaseline : JSON.parse(process.env.ICP_TEST_FILES!)[playerPath];
  expect(hash).toMatch(/^[a-f0-9]{64}$/);
  const shell = new URL('test-memory.html', baseURL!).href;
  const issues: string[] = [];
  let requests = 0;
  let modules = 0;
  // 只允许浏览器读取预览服务器上的模块及其同源依赖。不能让站外取数或硬件初始化干扰基线。
  await page.context().route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.href === shell || url.href === shell + '?after')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><title>本机内存分段</title>',
      });
    if (url.href === path) modules++;
    if (url.origin === new URL(baseURL!).origin || url.protocol === 'blob:' || url.protocol === 'data:')
      return route.continue();
    issues.push('站外请求');
    return route.abort();
  });
  await page.context().routeWebSocket('**/*', (ws) => {
    issues.push('媒体连接');
    ws.close();
  });
  await page.exposeFunction('recordDeviceAttempt', () => requests++);
  await page.addInitScript(() => {
    if (navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async () => {
        await (window as unknown as Window & { recordDeviceAttempt: () => Promise<void> }).recordDeviceAttempt();
        throw new Error('本机内存测试不打开采集设备');
      };
  });
  page.on('pageerror', (error) => issues.push(error.name));
  await page.goto(shell);
  const processes = await browser.newBrowserCDPSession();
  const document = await page.context().newCDPSession(page);
  const start = performance.now();
  const rows: Awaited<ReturnType<typeof snapshot>>[] = [];
  let scheduled = 0;

  /** 只读取尺寸和计数。页面结束后没有 JS 数据可读，仍单独统计本次浏览器的进程。 */
  async function snapshot(phase: string) {
    const closed = page.isClosed();
    const heap = closed ? null : await document.send('Runtime.getHeapUsage');
    const instanceBytes = closed
      ? null
      : await page.evaluate(() => (window as Host).MSP_GLOBAL_WASM_INSTANCE?.HEAP8.buffer.byteLength ?? 0);
    const elapsedMs = performance.now() - start;
    const memory = await sampleProcesses(processes);
    return {
      phase,
      elapsedMs,
      processes: memory,
      jsHeapBytes: heap?.usedSize ?? null,
      backingBytes: heap?.backingStorageSize ?? null,
      instanceBytes,
      workers: closed ? null : page.workers().length,
    };
  }

  /** 逐阶段保存，便于对照进程退出前后数据。没有新开的浏览器窗口，也不读取其它会话的系统计数。 */
  async function record(phase: string) {
    const row = await snapshot(phase);
    rows.push(row);
    const report = {
      label,
      hash,
      at: new Date().toISOString(),
      preload,
      scheduled,
      idleSeconds,
      browser: browser.version(),
      os: platform() + ' ' + release(),
      cpu: cpus()[0]?.model,
      totalMemory: totalmem(),
      requests,
      modules,
      issues,
      rows,
    };
    writeFileSync(
      'dist/reports/player-memory-' + label + '-' + preload + '-idle' + idleSeconds + '.json',
      JSON.stringify(report, null, 2) + '\n',
    );
    const bytes = row.processes.privateBytes;
    console.log(label, phase, '私有提交', bytes === null ? '未知' : Math.round(bytes / 2 ** 20) + ' MiB');
    return row;
  }

  try {
    const baseline = await record('empty');
    expect(baseline.instanceBytes).toBe(0);
    // 模块顶层注册了 timeout 为 5000 ms 的空闲任务，空白页上可能在下一次跨进程读数前就完成预热。
    // hold 只暂停该唯一任务，显式加载后用原浏览器调度器放行，核对仍复用已创建的实例。
    scheduled = await page.evaluate(
      async ({ path, preload }) => {
        const original = window.requestIdleCallback;
        let count = 0;
        window.requestIdleCallback = (callback, options) => {
          if (options?.timeout !== 5000) return original.call(window, callback, options);
          count++;
          if (preload === 'auto') return original.call(window, callback, options);
          (window as Host).resumeWarmup = () =>
            new Promise<void>((resolve) => {
              original.call(
                window,
                (deadline) => {
                  callback(deadline);
                  resolve();
                },
                options,
              );
            });
          return 1;
        };
        try {
          const module = (await import(path)) as Player;
          if (typeof module.loadWasm !== 'function') throw new Error('未找到原播放器模块入口');
          return count;
        } finally {
          window.requestIdleCallback = original;
        }
      },
      { path, preload },
    );
    expect(scheduled).toBe(1);
    await record('import');
    if (preload === 'auto') await page.waitForFunction(() => !!(window as Host).MSP_GLOBAL_WASM_INSTANCE);
    await wait(idleSeconds * 1000);
    const imported = await record('import-idle');
    expect(imported.instanceBytes).toBe(preload === 'hold' ? 0 : initialBytes);
    // 与上级同一导出和全局缓存。在同一文档中二次调用时必须得到同一实例且模块没有二次网络请求。
    await page.evaluate(async (path) => {
      const module = (await import(path)) as Player;
      (window as Host).MSP_GLOBAL_WASM_INSTANCE = await module.loadWasm();
    }, path);
    const warmed = await record('ready');
    expect(warmed.instanceBytes).toBe(initialBytes);
    const reused = await page.evaluate(async (path) => {
      const module = (await import(path)) as Player;
      const instance = (window as Host).MSP_GLOBAL_WASM_INSTANCE;
      await (window as Host).resumeWarmup?.();
      return instance === (await module.loadWasm());
    }, path);
    expect(reused).toBe(true);
    await wait(idleSeconds * 1000);
    const retained = await record('reuse-idle');
    expect(retained.instanceBytes).toBe(warmed.instanceBytes);
    expect(retained.workers).toBe(0);
    // 不调用私有释放函数。原文档退出与标签关闭分开看，避免把进程缓存与仍在使用的 JS 实例混算。
    await page.goto(shell + '?after');
    const navigated = await record('navigated');
    expect(navigated.instanceBytes).toBe(0);
    await wait(idleSeconds * 1000);
    await record('navigated-idle');
    await document.detach();
    await page.close();
    await wait(idleSeconds * 1000);
    await record('closed-idle');
    expect(requests).toBe(0);
    expect(modules).toBe(1);
    expect(issues).toEqual([]);
  } finally {
    await processes.detach();
  }
});
