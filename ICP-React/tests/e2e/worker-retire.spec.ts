/**
 * 单独测量脚本正在加载、已绑定端口但未发出 1 / 2 时的解码线程关闭。
 * 只建立原模块 Worker 和 MessageChannel，不创建媒体实例、设备或网络连接。两端均用 .090 的停止分支。
 */
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { retirementDecoder, retirementOptions } from './retire-calls';
import { stopMediaWorker } from '../../src/sdk/bridge/worker-stop';
import { fixtureScript } from './media-fixture';

type RetirePage = Window & { stopDedicated: typeof stopMediaWorker };

test('@media-retire 未初始化的解码器在加载与退出交错时逐一回收', async ({ page, baseURL, browserName, browser }) => {
  const { mode, count } = retirementOptions();
  test.setTimeout(60000 + count * 2000);
  const module = 'js/worker/video.play.worker.js';
  const path = new URL('sdk/multi/' + module, baseURL!).href;
  const host = new URL(baseURL!).origin;
  await page
    .context()
    .route('**/*', (route) => (new URL(route.request().url()).origin === host ? route.continue() : route.abort()));
  await page.context().routeWebSocket('**/*', (ws) => ws.close());
  await fixtureScript(page, baseURL!, module, (source) => retirementDecoder(source, mode));
  await page.goto(baseURL!);
  await page.addScriptTag({ content: 'window.stopDedicated = ' + stopMediaWorker.toString() + ';' });
  const events: { phase: string; atMs: number }[] = [];
  const rows = [];
  const start = performance.now();
  page.on('worker', (worker) => {
    events.push({ phase: 'open', atMs: performance.now() - start });
    worker.on('close', () => events.push({ phase: 'close', atMs: performance.now() - start }));
  });
  for (let round = 0; round < count; round++) {
    // 单次只让一个模块在加载。跨越下载、解析和首个任务，避免为了通过而只观察某个固定延时。
    const delay = [0, 2, 5, 10, 20, 30, 45, 70][round % 8]!;
    const entry = await page.evaluate(
      async ({ path, delay, direct }) => {
        const pipe = new MessageChannel();
        const begin = performance.now();
        const decoder = new Worker(path, { type: 'module' });
        decoder.postMessage({ type: 3, port: pipe.port2 }, [pipe.port2]);
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        const sent = performance.now();
        const result = await new Promise<string>((resolve) => {
          (window as unknown as RetirePage).stopDedicated(decoder, { type: 101 }, 500, resolve, direct);
          pipe.port1.close();
        });
        return { delayMs: sent - begin, finishMs: performance.now() - sent, result };
      },
      { path, delay, direct: mode === 'direct' },
    );
    // 给浏览器登记事件与撤销句柄留出原业务回归相同的观察时间。未登记过的线程不伪造 close 事件。
    await page.waitForTimeout(80);
    try {
      await expect.poll(() => page.workers().length).toBe(0);
      expect(entry.result).toBe(mode === 'direct' ? 'unstarted' : 'acknowledged');
    } finally {
      rows.push({ round, delay, ...entry, pending: page.workers().length, atMs: performance.now() - start });
      writeFileSync(
        'dist/reports/retire-' + browserName + '-' + mode + '-' + count + '.json',
        JSON.stringify({ mode, count, version: browser.version(), rows, events }, null, 2) + '\n',
      );
    }
  }
});
