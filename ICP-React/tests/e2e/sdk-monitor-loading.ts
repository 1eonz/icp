/**
 * 浏览器中复现同一份 sdk.wasm 下载、交付和逐路实例化三个阶段的失败。使用独立上级页面和真实工作线程，
 * 只暂停本地首个响应或其中一只线程的首次实例化。没有改动 SDK 时钟与加载预算，也不向外部地址发请求。
 */
import { expect, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { openMonitorHost, withStartupMemory } from './sdk-monitor';

type LoadingFault = '首次 503' | '下载中挂断' | '一路先退' | '一路拒绝实例化' | '共享下载超时' | '一路超时后迟到失败';
type Fixture = Awaited<ReturnType<typeof openMonitorHost>>;

// 并发专项四种故障的文件名固定，和无故障、套接字断线、重建失败三组分别保存。
const loadingGroups = {
  一路先退: 'cancel-one',
  一路拒绝实例化: 'reject-one',
  共享下载超时: 'timeout-shared',
  一路超时后迟到失败: 'timeout-one',
} as const;
type ConcurrentFault = keyof typeof loadingGroups;

/**
 * 在共享结果交到线程之前设定一次故障。只拦截已编译 Module 的首次实例化，按字节加载和后续尝试仍由浏览器完成。
 * 延迟组一直等到该线程真正恢复出图后才拒绝旧任务，借此检查过期异常能否发起第二次下载。
 */
async function blockInstance(page: Page, delayed: boolean) {
  const decoder = page.workers().find((worker) => worker.url().endsWith('/video.play.worker.js'));
  if (!decoder) throw new Error('缺少本轮解码线程');
  return decoder.evaluateHandle((wait) => {
    const original = WebAssembly.instantiate;
    let attempts = 0;
    let fail: (() => void) | undefined;
    WebAssembly.instantiate = new Proxy(original, {
      apply(method, owner, args) {
        if (!(args[0] instanceof WebAssembly.Module) || ++attempts !== 1) return Reflect.apply(method, owner, args);
        return new Promise((_resolve, reject) => {
          fail = () => reject(new Error('模拟本路实例化失败'));
          if (!wait) fail();
        });
      },
    });
    // 浏览器测试通过句柄触发旧 Promise，不在被测线程中创建额外的重试定时器。
    return () => {
      WebAssembly.instantiate = original;
      if (wait) fail?.();
      return attempts;
    };
  }, delayed);
}

/** 并发时只阻塞一条。确认每个健康窗口跨过 8 秒初始化上限仍有新帧，在旧失败到达后再次逐路检查。 */
async function verifyLateFailure(page: Page, fixture: Fixture, resume: () => void, count: number) {
  const { read, requests } = fixture;
  const blocked = await blockInstance(page, true);
  try {
    resume();
    await expect.poll(async () => (await read()).visible, { timeout: 6000 }).toBe(count - 1);
    const running = await read();
    // 不假设 Worker 的创建顺序等于 301 的窗口顺序。只有这一条在主动阻塞期间没有解码输出。
    const waiting = running.starts.filter((item) => !item.frames);
    expect(waiting).toHaveLength(1);
    const stalled = waiting[0]!.cid;
    await expect.poll(async () => (await read()).visible, { timeout: 15000 }).toBe(count);
    const recovered = await read();
    for (const active of running.starts) {
      if (active.cid === stalled) continue;
      expect(recovered.starts.find((item) => item.cid === active.cid)!.frames).toBeGreaterThan(active.frames);
    }
    // 从这一批 301 发起开始计时，允许浏览器的时钟取整。立即拒绝并回退原加载器不能冒充超时自愈。
    const delayedMs = recovered.starts.find((item) => item.cid === stalled)!.frameMs;
    expect(delayedMs).toBeGreaterThanOrEqual(7900);
    expect(requests).toEqual(['GET']);
    expect(await blocked.evaluate((rejectOld) => rejectOld())).toBe(2);
    await expect
      .poll(async () => (await read()).starts.every((item, i) => item.frames >= recovered.starts[i]!.frames + 3))
      .toBe(true);
    console.log('单路超时自愈首解码 ms', delayedMs, '迟到失败后请求数', requests.length);
    expect(requests).toEqual(['GET']);
  } finally {
    await blocked.dispose();
  }
}

/**
 * 挂断和单路失败检查其它路的画面，公共下载超时逐路检查原加载路径。只统计通过同一资源路径的 GET，
 * 不把各路在失败后按原方式加载的请求解释成正常共享命中。全部用初始编号释放，不补发新的 301。
 */
async function runStartupFailure(page: Page, scenario: LoadingFault, count: number) {
  let resume!: () => void;
  const held = new Promise<void>((resolve) => {
    resume = resolve;
  });
  let seen = 0;
  await page.route('**/worker/wasm/sdk.wasm', async (route) => {
    if (++seen === 1) {
      if (scenario === '首次 503') return route.fulfill({ status: 503, body: '' });
      await held;
    }
    // 最后一路退出或共享下载超时均会 abort 首次请求。已取消的路由无需再提交响应。
    await route.continue().catch(() => {});
  });
  const fixture = await openMonitorHost(page, '并发启动', count);
  const { probe, requests, read } = fixture;
  try {
    await expect.poll(() => seen).toBeGreaterThan(0);
    await expect.poll(async () => (await read()).starts.filter((row) => row.openMs).length).toBe(count);
    if (scenario === '下载中挂断' || scenario === '一路先退') {
      await probe.evaluate((host) => host.release(0));
      // 先等待已取消的两只 Worker 实际退出，证明停止不依赖解码初始化完成。
      await expect.poll(() => page.workers().length).toBe((count - 1) * 2);
      expect((await read()).starts[0]?.frames).toBe(0);
    }
    if (scenario === '一路拒绝实例化') {
      const blocked = await blockInstance(page, false);
      await blocked.dispose();
    }
    if (scenario === '一路超时后迟到失败') await verifyLateFailure(page, fixture, resume, count);
    if (scenario === '共享下载超时') {
      // 不放行首个响应。每只 Worker 必须依靠自己的加载器恢复，不得依赖页面迟到的响应。
      await expect.poll(async () => (await read()).visible, { timeout: 15000 }).toBe(count);
      const ready = await read();
      expect(ready.starts.every((item) => item.frameMs >= 5400)).toBe(true);
      console.log(
        '共享下载超时首解码 ms',
        ready.starts.map((item) => item.frameMs),
        '请求数',
        requests.length,
      );
    }
    resume();
    if (scenario !== '下载中挂断') {
      const remaining = scenario === '一路先退' ? count - 1 : count;
      await expect.poll(async () => (await read()).visible, { timeout: 15000 }).toBe(remaining);
      // 第一路已关闭时跨过它，不能多发一次 305。其它窗口只认各自最初拿到的编号。
      if (scenario === '一路先退') await probe.evaluate((host) => host.releaseOthers(0));
      else await probe.evaluate((host) => host.release());
    }
    await expect.poll(() => page.workers().length).toBe(0);
    const result = await read();
    expect(result.retired).toBe(count);
    expect(result.starts).toHaveLength(count);
    expect(result.starts.every((item) => !item.invalid && item.openMs > 0)).toBe(true);
    const cancelled = scenario === '下载中挂断' || scenario === '一路先退';
    for (const [index, row] of result.starts.entries()) {
      if (cancelled && !index) expect(row.frames).toBe(0);
      else {
        expect(row.frames).toBeGreaterThanOrEqual(3);
        expect(row.frameMs).toBeGreaterThanOrEqual(row.openMs);
      }
    }
    expect(result.closed).toEqual(Array<string>(count).fill('0'));
    expect(result.responses).toEqual(Array<string>(count).fill('0'));
    expect(result.signals).toHaveLength(2 * count);
    const released = result.signals.filter(([op]) => op === 305).map(([, cid]) => cid);
    expect(released.sort()).toEqual(result.starts.map((item) => item.cid).sort());
    expect(result.queries).toBe(0);
    let expected = 1;
    if (scenario === '首次 503' || scenario === '一路拒绝实例化') expected++;
    if (scenario === '共享下载超时') expected += count;
    expect(requests).toEqual(Array<string>(expected).fill('GET'));
    return { requests: requests.length, ...result };
  } finally {
    resume();
    if (!page.isClosed()) await probe.evaluate((host) => host.dispose());
    await probe.dispose();
  }
}

/** 默认回归只启用单路和双路，保持原有机器占用，较大并发强制从下方带预检的入口发起。 */
export async function verifyStartupFailure(page: Page, scenario: LoadingFault) {
  const count = scenario === '首次 503' || scenario === '下载中挂断' ? 1 : 2;
  await runStartupFailure(page, scenario, count);
}

/**
 * 将共享下载慢、单路初始化慢和上级提前释放分别叠加到同一批冷启动。每项用独立页面，
 * 不混用缓存和初始化回执。仅在逐窗出图或主动撤销、原号释放和全部线程退出后保存本机结果。
 */
export async function verifyConcurrentLoading(
  page: Page,
  count: number,
  browserName: string,
  files: Record<string, string>,
  scenario: ConcurrentFault,
) {
  if (Object.keys(files).length !== 37) throw new Error('并发加载缺少完整的组合运行清单');
  await withStartupMemory(page, count, async (snapshot) => {
    const result = await runStartupFailure(page, scenario, count);
    const visible = result.starts.filter((item) => item.frames >= 3);
    const report = {
      files,
      at: new Date().toISOString(),
      browser: page.context().browser()!.version(),
      count,
      scenario,
      ...snapshot(),
      lastOpenMs: Math.max(...result.starts.map((item) => item.openMs)),
      lastFrameMs: Math.max(...visible.map((item) => item.frameMs)),
      ...result,
    };
    const file = 'dist/reports/monitor-loading-' + browserName + '-' + count + '-' + loadingGroups[scenario] + '.json';
    writeFileSync(file, JSON.stringify(report, null, 2) + '\n');
    console.log('监控加载', scenario, count, '请求', report.requests, '末路首解码 ms', report.lastFrameMs);
  });
}
