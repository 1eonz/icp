/**
 * 业务路径上的快速提前挂断对照。在预热完成的原模拟页循环使用同一编号，保持真实播放器、静默采集、
 * 3003/3006 及 3、101 消息。只改变未投递解码初始化时的回收方式，不给浏览器注入虚假退出结果。
 */
import { writeFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { expect, type Page, type Worker } from '@playwright/test';
import { withMediaBridge, withWorkerShutdown } from '../../build/bridge-source';
import { fixtureScript, substitute } from './media-fixture';
import { observeBusiness, type MediaBusiness, type MediaWindow } from './call-probe';

/** 与独立模块对照使用同一参数。只接受明确的三种处置，不混入等待时长不同的试验。 */
export function retirementOptions() {
  // 缺省复测当前组合，另两种均为尚未采用的实验，要显式选择才能修改未初始化线程的行为。
  const mode = process.env.ICP_IDLE_STOP || 'direct';
  if (!['direct', 'confirm', 'close'].includes(mode)) throw new Error('仅支持 direct、confirm、close');
  const count = Number(process.env.ICP_IDLE_ROUNDS || 80);
  if (!Number.isInteger(count) || count < 8 || count > 500) throw new Error('仅支持 8 至 500 次独立试验');
  return { mode, count };
}

/**
 * 只有隔离对照会追加主动退出。确认写入私有端口后再结束自己的事件循环。
 * 原内部自愈直接调用 onmessage 没有端口，不能因此关闭整只线程。
 */
export function retirementDecoder(source: string, mode: string) {
  const script = withWorkerShutdown(source, true);
  if (mode !== 'close') return script;
  return (
    script +
    '\n' +
    [
      'const listen = self.onmessage;',
      'self.onmessage = async function(event) {',
      '  await listen.call(this, event);',
      '  if (event.data.type === 101 && event.ports?.length) self.close();',
      '};',
    ].join('\n')
  );
}

/** 单独用只读的 .090 运行材料装配完整链。除回收方式外使用同一建链与停流逻辑，避免把浏览器差异混入比较。 */
export async function prepareRetirement(page: Page, baseURL: string, mode: string) {
  await fixtureScript(page, baseURL, 'js/huaweiSDK/ICPSDK_ALL.js', (source) => {
    const guarded = withMediaBridge(source);
    if (mode === 'direct') return guarded;
    return substitute(guarded, ', _mediaWs.skipDecoderStart === true);', ', false);');
  });
  await fixtureScript(page, baseURL, 'js/worker/rtp.handle.worker.js', (source) => withWorkerShutdown(source, false));
  await fixtureScript(page, baseURL, 'js/worker/video.play.worker.js', (source) => retirementDecoder(source, mode));
}

/**
 * 输出线程身份、创建和撤销的 Node 单调时钟。浏览器可能未曾登记瞬间消失的线程，实际发送、端口确认
 * 和 terminate 计数由页面独立核对。失败时保存最后一轮诊断，不能依靠重新打开页面消除残留。
 */
export async function retireCalls(page: Page, name: string, mode: string, count: number) {
  const file = 'dist/reports/retire-calls-' + name + '-' + mode + '-' + count + '.json';
  const version = page.context().browser()?.version();
  const kinds: MediaBusiness[] = ['monitor', 'video', 'conference'];
  const events: { round: number; role: string; id: number; openMs: number; closeMs?: number }[] = [];
  const rows: object[] = [];
  const registry = new WeakMap<Worker, number>();
  const start = performance.now();
  let round = 0;
  const roleOf = (worker: Worker) => (worker.url().startsWith('blob:') ? 'rtp' : 'decoder');
  page.on('worker', (worker) => {
    const id = events.length;
    const slot: (typeof events)[number] = { round, role: roleOf(worker), id, openMs: performance.now() - start };
    registry.set(worker, id);
    events.push(slot);
    worker.on('close', () => {
      slot.closeMs = performance.now() - start;
    });
  });
  await page.evaluate(observeBusiness);
  const read = () => page.evaluate(() => (window as unknown as MediaWindow).callStats);
  const baseline = await read();
  expect(page.workers()).toHaveLength(0);
  for (round = 1; round <= count; round++) {
    const kind = kinds[(round - 1) % kinds.length]!;
    const rsp = kind === 'monitor' || (round - 1) % 6 < 3 ? 3003 : 3006;
    const at = performance.now();
    await page.evaluate(
      ({ kind, rsp }) => {
        const host = window as unknown as MediaWindow;
        host.chooseCall(kind, true, rsp);
        host.startEarly();
      },
      { kind, rsp },
    );
    let pending: object[] = [];
    try {
      // 只等本代真实挂载与停止，不走模拟器的二次 terminate。等待时间与交替开停的退出断言一致。
      await page.waitForFunction(
        (target) => {
          const counts = (window as unknown as MediaWindow).callStats;
          return counts.mounted === target && counts.playersStopped === target;
        },
        baseline.mounted + round,
        { timeout: 16000 },
      );
      await page.waitForTimeout(80);
      await expect.poll(() => page.workers().length).toBe(0);
      await expect.poll(async () => (await read()).workersClosed).toBe(baseline.workersClosed + 2 * round);
      const end = await read();
      const requested = mode === 'direct' ? round : 2 * round;
      expect(end.earlyRequests - baseline.earlyRequests).toBe(round);
      expect(end.closeCalls - baseline.closeCalls).toBe(round);
      expect(end.workersCreated - baseline.workersCreated).toBe(2 * round);
      expect(end.initializedDecoders).toBe(baseline.initializedDecoders);
      expect(end.unstartedStopped - baseline.unstartedStopped).toBe(round);
      expect(end.stopsSent - baseline.stopsSent).toBe(2 * round);
      expect(end.stopPorts - baseline.stopPorts).toBe(requested);
      expect(end.stopAcknowledged - baseline.stopAcknowledged).toBe(requested);
      expect(end.invalidStops).toBe(0);
      expect(end.capturesStopped).toBe(end.captures);
      expect(end.capturesStarted).toBe(end.captures);
      expect(end.intervals).toBe(baseline.intervals);
      expect(end.requestedDevices).toBe(0);
      await expect
        .poll(async () => {
          const stats = await read();
          return stats.audioCreated - stats.audioClosed;
        })
        .toBe(baseline.audioCreated - baseline.audioClosed);
      if (freemem() < 1.5 * 1024 ** 3) throw new Error('可用内存低于 1.5 GiB，中止开停');
    } catch (error) {
      pending = await Promise.all(
        page.workers().map(async (worker) => ({
          role: roleOf(worker),
          id: registry.get(worker),
          responsive: await Promise.race([
            worker.evaluate(() => Number.isFinite(performance.now())).catch(() => false),
            wait(600).then(() => 'timeout'),
          ]),
        })),
      );
      throw error;
    } finally {
      rows.push({ round, kind, rsp, durationMs: performance.now() - at, stats: await read(), pending });
      writeFileSync(file, JSON.stringify({ version, mode, count, baseline, rows, events }, null, 2) + '\n');
    }
  }
  // 最后一代不能靠下一轮掩盖迟到登记。若页面中发生过任意未撤销登记，直接列出原身份。
  await page.waitForTimeout(500);
  expect(page.workers()).toHaveLength(0);
  expect(events.filter((event) => event.closeMs === undefined)).toEqual([]);
}
