/**
 * 浏览器中复现同一份 sdk.wasm 下载、交付和逐路实例化三个阶段的失败。使用独立上级页面和真实工作线程，
 * 只暂停本地首个响应或其中一只线程的首次实例化。没有改动 SDK 时钟与加载预算，也不向外部地址发请求。
 */
import { expect, type Page } from '@playwright/test';
import { openMonitorHost } from './sdk-monitor';

type LoadingFault = '首次 503' | '下载中挂断' | '一路先退' | '一路拒绝实例化' | '共享下载超时' | '一路超时后迟到失败';
type Fixture = Awaited<ReturnType<typeof openMonitorHost>>;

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

/** 两路并行时只阻塞一条。确认健康路跨过整个 8 秒初始化上限仍持续输出，并在旧失败到达后继续核对两路。 */
async function verifyLateFailure(page: Page, fixture: Fixture, resume: () => void) {
  const { read, requests } = fixture;
  const blocked = await blockInstance(page, true);
  try {
    resume();
    await expect.poll(async () => (await read()).visible, { timeout: 6000 }).toBe(1);
    const running = await read();
    const healthy = running.starts.findIndex((item) => item.frames >= 3);
    expect(healthy).toBeGreaterThanOrEqual(0);
    await expect.poll(async () => (await read()).visible, { timeout: 15000 }).toBe(2);
    const recovered = await read();
    expect(recovered.starts[healthy]!.frames).toBeGreaterThan(running.starts[healthy]!.frames);
    // 计时从两路 301 发起开始，允许浏览器的时钟取整。不能用立即拒绝并回退原加载器冒充超时自愈。
    const delayedMs = recovered.starts[1 - healthy]!.frameMs;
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
 * 挂断和单路失败检查其它路的画面，公共下载超时检查两条原加载路径。只统计通过同一资源路径的 GET，
 * 不把各路在失败后按原方式加载的请求解释成正常共享命中。全部用初始编号释放，不补发新的 301。
 */
export async function verifyStartupFailure(page: Page, scenario: LoadingFault) {
  const count = scenario === '首次 503' || scenario === '下载中挂断' ? 1 : 2;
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
    if (scenario === '一路超时后迟到失败') await verifyLateFailure(page, fixture, resume);
    if (scenario === '共享下载超时') {
      // 不放行首个响应。两只 Worker 必须依靠自己的加载器恢复，不得依赖页面迟到的响应。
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
      const remaining = scenario === '一路先退' ? 1 : count;
      await expect.poll(async () => (await read()).visible, { timeout: 15000 }).toBe(remaining);
      await probe.evaluate((host, lastOnly) => host.release(lastOnly ? 1 : undefined), scenario === '一路先退');
    }
    await expect.poll(() => page.workers().length).toBe(0);
    const result = await read();
    expect(result.retired).toBe(count);
    expect(result.starts).toHaveLength(count);
    expect(result.starts.every((item) => !item.invalid)).toBe(true);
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
  } finally {
    resume();
    await probe.evaluate((host) => host.dispose());
    await probe.dispose();
  }
}
