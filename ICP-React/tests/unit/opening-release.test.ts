/**
 * 用可控时钟重排本地建链和关闭，不启动真实采集或信令。真实播放器、线程和编号复用另有浏览器测试。
 * 成功组模拟原 SDK 在 await 返回之后挂载，因而释放只能发生在下一次事件循环。
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { installOpeningRelease } from '../../src/runtime/media/opening-release';

type Runtime = NonNullable<Parameters<typeof installOpeningRelease>[0]>;
type Build = Runtime['buildWebsocketCon'];
type Link = NonNullable<ReturnType<Build>>;

/** 按连接对象记录释放次数。数字和字符串通话号必须和 .090 的 Map 一致。 */
function harness(registeredVoice?: Parameters<typeof installOpeningRelease>[3]) {
  const release = vi.fn((link: Link) => {
    link.closedByRelease = true;
  });
  const close = vi.fn();
  const host = Object.assign(new EventTarget(), { setTimeout, clearTimeout, releaseMediaSdkServerWs: release });
  vi.stubGlobal('window', host);
  const pending: Promise<unknown>[] = [];
  const build: Build = function (params, _type, create) {
    const link: Link = { readyState: 1 };
    pending.push(create(link, params, {}));
    return link;
  };
  const runtime: Runtime = { buildWebsocketCon: build, closeMspPlayerAndDom: close };
  const uninstall = installOpeningRelease(runtime, undefined, undefined, registeredVoice);
  /** 返回独立的完成开关。测试可先完成后一次重开，再让上一次回调到达。 */
  function open(cid: number | string = 7, rsp: number | string = 3003, type = 'audioAndVideo') {
    let resolve!: (value: unknown) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<unknown>((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
    const link = runtime.buildWebsocketCon({ cid, rsp }, type, () => promise)!;
    return { promise, resolve, reject, link };
  }
  return { runtime, uninstall, host, release, close, open, build, pending };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('建链本身超过 60 秒仍可提前挂断，连点仅延后一次本地释放，字符串 cid 独立', async () => {
  const { open, runtime, close, release } = harness();
  const call = open(7, 3006);
  await vi.advanceTimersByTimeAsync(61000);
  runtime.closeMspPlayerAndDom('7');
  runtime.closeMspPlayerAndDom(7);
  runtime.closeMspPlayerAndDom(7);
  expect(close.mock.calls).toEqual([['7']]);
  call.resolve({});
  await call.promise;
  // 外层拿到播放器时即已可判断本路不必启动编解码器，但原挂断仍须等登记之后执行。
  expect(call.link.skipDecoderStart).toBe(true);
  expect(close).toHaveBeenCalledTimes(1);
  await vi.runAllTimersAsync();
  expect(close.mock.calls).toEqual([['7'], [7]]);
  expect(release).not.toHaveBeenCalled();
});

test('建链一直不返回时只回收明确要求结束的一代，迟到回调不能关掉同号新连接', async () => {
  const { open, runtime, close, release } = harness();
  const old = open();
  const stop = vi.fn();
  expect(old.link.checkOpening?.({ stop })).toBe(true);
  runtime.closeMspPlayerAndDom(7);
  await vi.advanceTimersByTimeAsync(59999);
  expect(stop).not.toHaveBeenCalled();
  runtime.closeMspPlayerAndDom(7);
  await vi.advanceTimersByTimeAsync(1);
  expect(stop).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledExactlyOnceWith(old.link);
  expect(old.link.skipDecoderStart).toBe(true);
  const next = open();
  expect(old.link.checkOpening?.()).toBe(false);
  old.resolve({});
  next.resolve({});
  await vi.runAllTimersAsync();
  // 同号新一代未收到挂断，不能继承旧连接的取消标记。
  expect(next.link.skipDecoderStart).toBeUndefined();
  expect(close).not.toHaveBeenCalled();
  runtime.closeMspPlayerAndDom(7);
  expect(close).toHaveBeenCalledExactlyOnceWith(7);
});

test('建链拒绝与同步异常保留原失败，撤销与换页不向原运行时发送新请求', async () => {
  const { open, pending, release, close, runtime, build, uninstall, host } = harness();
  const call = open();
  expect(pending[0]).toBe(call.promise);
  call.reject(new Error('采集失败'));
  await expect(call.promise).rejects.toThrow('采集失败');
  expect(release).toHaveBeenCalledExactlyOnceWith(call.link);
  expect(() =>
    runtime.buildWebsocketCon({ cid: 8, rsp: '3003' }, 'audioAndVideo', () => {
      throw new Error('同步失败');
    }),
  ).toThrow('同步失败');
  const latest = open();
  runtime.closeMspPlayerAndDom(7);
  host.dispatchEvent(new Event('pagehide'));
  expect(latest.link.skipDecoderStart).toBe(true);
  uninstall();
  latest.resolve({});
  await vi.runAllTimersAsync();
  expect(release).toHaveBeenCalledTimes(3);
  expect(close).not.toHaveBeenCalled();
  expect(runtime.buildWebsocketCon).toBe(build);
  expect(runtime.closeMspPlayerAndDom).toBe(close);
  expect(vi.getTimerCount()).toBe(0);
});

/** 第一路停止采集失败时仍须收回两路 Worker、清除定时器与撤销入口，最后向调用方报告原异常。 */
test('撤销时采集器抛错不阻断其他通话或同号的下一次使用', async () => {
  const { open, runtime, release, close, uninstall, build } = harness();
  const phone = open(7, 3003);
  const meeting = open(8, 3006);
  const failure = new Error('本地采集器关闭失败');
  const stop = vi.fn();
  phone.link.checkOpening?.({
    stop: () => {
      throw failure;
    },
  });
  meeting.link.checkOpening?.({ stop });
  runtime.closeMspPlayerAndDom(7);
  runtime.closeMspPlayerAndDom(8);
  expect(uninstall).toThrow(failure);
  expect(stop).toHaveBeenCalledTimes(1);
  expect(release.mock.calls).toEqual([[phone.link], [meeting.link]]);
  expect(vi.getTimerCount()).toBe(0);
  expect(runtime.buildWebsocketCon).toBe(build);
  expect(runtime.closeMspPlayerAndDom).toBe(close);
  // 旧处理器晚于新一轮 SDK 调用完成，不能再按号码执行关闭。
  const next = open(7);
  phone.resolve({});
  meeting.resolve({});
  next.resolve({});
  await vi.runAllTimersAsync();
  uninstall();
  expect(release).toHaveBeenCalledTimes(2);
  expect(close).not.toHaveBeenCalled();
});

test('同号重开早于旧连接打开，晚到的打开、错误、关闭均不能进入原处理器', async () => {
  const { release, uninstall } = harness();
  uninstall();
  const starts: (() => Promise<unknown>)[] = [];
  const create = vi.fn(async () => ({}));
  const events = vi.fn();
  // 与原 Worker 一样，让建链函数同步返回连接对象，打开事件在后续任务中才到达。
  const runtime: Runtime = {
    buildWebsocketCon(params, _type, handler) {
      const link: Link = { readyState: 1, onclose: events, onerror: events };
      starts.push(() => handler(link, params, {}));
      return link;
    },
    closeMspPlayerAndDom: vi.fn(),
  };
  const dispose = installOpeningRelease(runtime);
  const begin = () => runtime.buildWebsocketCon({ cid: 7, rsp: 3006 }, 'audioAndVideo', create)!;
  const old = begin();
  const current = begin();
  expect(release).toHaveBeenCalledExactlyOnceWith(old);
  expect(old.skipDecoderStart).toBe(true);
  await expect(starts[0]!()).resolves.toBeNull();
  old.onerror?.('旧错误');
  old.onclose?.('旧关闭');
  expect(events).not.toHaveBeenCalled();
  await starts[1]!();
  await vi.runAllTimersAsync();
  expect(create).toHaveBeenCalledTimes(1);
  current.onerror?.('新错误');
  current.onclose?.('新关闭');
  current.onclose?.('重复关闭');
  expect(current.skipDecoderStart).toBeUndefined();
  expect(events.mock.calls).toEqual([['新错误'], ['新关闭']]);
  dispose();
});

test('断线时原 onclose 同步回收尚未登记的解码器，返回后不再重复收回', async () => {
  const { release, uninstall } = harness();
  uninstall();
  const handler = vi.fn(function (this: Link) {
    // 与锁定页面相同，在原函数返回之前执行本地释放。只检查最终标记会漏过此顺序错误。
    expect(this.skipDecoderStart).toBe(true);
    release(this);
  });
  const runtime: Runtime = {
    buildWebsocketCon() {
      return { readyState: 1, onclose: handler };
    },
    closeMspPlayerAndDom: vi.fn(),
  };
  const dispose = installOpeningRelease(runtime);
  const link = runtime.buildWebsocketCon({ cid: 7, rsp: 3006 }, 'audioAndVideo', async () => null)!;
  link.onclose?.({});
  link.onclose?.({});
  dispose();
  expect(handler).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledExactlyOnceWith(link);
  expect(runtime.closeMspPlayerAndDom).not.toHaveBeenCalled();
});

test('初始化期间取消后迟到的资源与处理器返回 null 时的半成品均交还原连接', async () => {
  const { open, runtime, release, close } = harness();
  const old = open();
  const capture = { stop: vi.fn() };
  expect(old.link.checkOpening?.(capture)).toBe(true);
  runtime.closeMspPlayerAndDom(7);
  await vi.advanceTimersByTimeAsync(60000);
  expect(capture.stop).toHaveBeenCalledTimes(1);
  const current = open();
  // 模拟 init 在上一次 stop 后才创建资源，检查新回来的资源也会立即释放。
  expect(old.link.checkOpening?.(capture)).toBe(false);
  expect(capture.stop).toHaveBeenCalledTimes(2);
  old.resolve(null);
  const other = { stop: vi.fn() };
  expect(current.link.checkOpening?.(other)).toBe(true);
  current.resolve(null);
  await vi.runAllTimersAsync();
  expect(other.stop).toHaveBeenCalledTimes(1);
  expect(release.mock.calls).toEqual([[old.link], [current.link]]);
  expect(close).not.toHaveBeenCalled();
});

/** 1006 的 null 需要结合是否已将同一采集器交给本次连接判断。2003/2007 始终要求下行播放器。 */
test('本端组呼只有上行时合法接通，同号的旧登记、缺失播放器的点呼和错误的空值均要收回', async () => {
  const registered = vi.fn<NonNullable<Parameters<typeof installOpeningRelease>[3]>>();
  const { open, runtime, close, release } = harness(registered);
  const capture = { stop: vi.fn() };
  const group = open('7', '1006', 'audio');
  registered.mockImplementation((cid, link, current) => cid === '7' && link === group.link && current === capture);
  expect(group.link.checkOpening?.(capture)).toBe(true);
  group.resolve(null);
  await vi.runAllTimersAsync();
  expect(registered).toHaveBeenCalledExactlyOnceWith('7', group.link, capture);
  expect(group.link.checkOpening).toBeUndefined();
  expect(capture.stop).not.toHaveBeenCalled();
  expect(release).not.toHaveBeenCalled();
  runtime.closeMspPlayerAndDom('7');
  expect(close).toHaveBeenCalledExactlyOnceWith('7');
  // 同号再次打开。旧登记不属于新连接，即便旧采集器仍可见也不能视为已接通。
  const stale = open('7', 1006, 'audio');
  const other = { stop: vi.fn() };
  expect(stale.link.checkOpening?.(other)).toBe(true);
  stale.resolve(null);
  await vi.runAllTimersAsync();
  expect(other.stop).toHaveBeenCalledOnce();
  expect(capture.stop).not.toHaveBeenCalled();
  const calling = open(8, 2003, 'audio');
  const answered = open(9, '2007', 'audio');
  const absent = open(10, 1006, 'audio');
  calling.resolve(null);
  answered.resolve(null);
  absent.resolve(undefined);
  await vi.runAllTimersAsync();
  expect(registered).toHaveBeenCalledTimes(2);
  expect(release.mock.calls).toEqual([[stale.link], [calling.link], [answered.link], [absent.link]]);
});

/** 按实际的先后顺序覆盖连接已创建、尚未拿到设备以及等待权限两处取消。无需等 60 秒的兜底。 */
test('纯语音提前挂断在交出采集器时立即撤销，晚到的结果不会二次停止或污染新路', async () => {
  const { open, runtime, close, release } = harness(() => true);
  for (const early of [true, false]) {
    const capture = { stop: vi.fn() };
    const group = open(7, 1006, 'audio');
    if (early) runtime.closeMspPlayerAndDom(7);
    expect(group.link.checkOpening?.(capture)).toBe(!early);
    if (!early) runtime.closeMspPlayerAndDom(7);
    expect(group.link.skipDecoderStart).toBe(true);
    expect(group.link.closedByRelease).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    const next = open(7, 2007, 'audio');
    expect(group.link.checkOpening?.()).toBe(false);
    group.resolve(null);
    next.resolve({});
    await vi.runAllTimersAsync();
    expect(capture.stop).toHaveBeenCalledOnce();
    expect(next.link.closedByRelease).toBeUndefined();
    expect(next.link.skipDecoderStart).toBeUndefined();
  }
  expect(release).toHaveBeenCalledTimes(2);
  expect(close).not.toHaveBeenCalled();
});

/** 未选择采集组合时，纯音频与未知编号使用原处理器。异步返回 null 不能触发视频的失败回收。 */
test('语音登记只在指定组合和对应消息启用，不拦截其他原入口', async () => {
  for (const option of [undefined, () => true]) {
    const { open, release, close, runtime, uninstall } = harness(option);
    const group = open(7, option ? 1011 : 1006, 'audio');
    const mixed = open(9, 1006, 'audioAndVideo');
    for (const item of [group, mixed]) {
      expect(item.link.checkOpening).toBeUndefined();
      item.resolve(null);
    }
    runtime.closeMspPlayerAndDom(7);
    await vi.runAllTimersAsync();
    uninstall();
    expect(close).toHaveBeenCalledExactlyOnceWith(7);
    expect(release).not.toHaveBeenCalled();
  }
});

/** 主动挂断发生在明确的等待点时，当前任务内先退预览、再停采集，旧 Promise 不能触碰同号新路。 */
test('视频等待点立即停止本代，已移动的预览与同号重开的连接保留', async () => {
  const { open, runtime, release, close } = harness();
  for (const moved of [false, true]) {
    const first = open(9, 3006);
    const parent = {} as Element;
    const order: string[] = [];
    const node = { parentNode: moved ? {} : parent, remove: () => order.push('撤下预览') } as unknown as Element;
    const stop = vi.fn(() => order.push('停止采集'));
    expect(first.link.checkOpening?.(undefined, 'wait')).toBe(true);
    expect(first.link.checkOpening?.({ stop }, 'wait', { parent, node })).toBe(true);
    runtime.closeMspPlayerAndDom(9);
    expect(order).toEqual(moved ? ['停止采集'] : ['撤下预览', '停止采集']);
    expect(first.link.skipDecoderStart).toBe(true);
    expect(first.link.closedByRelease).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    const next = open(9);
    expect(first.link.checkOpening?.()).toBe(false);
    expect(first.link.checkOpening?.(undefined, 'commit')).toBe(false);
    first.resolve(null);
    next.resolve({});
    await vi.runAllTimersAsync();
    expect(stop).toHaveBeenCalledOnce();
    expect(next.link.closedByRelease).toBeUndefined();
    expect(release).toHaveBeenLastCalledWith(first.link);
    expect(close).not.toHaveBeenCalled();
  }
  expect(release).toHaveBeenCalledTimes(2);
});

/** 用户更早点击挂断时，抵达首个受保护的等待点即可收回空闲线程，不再等兜底；其它旧处理器仍按原时序。 */
test('挂断请求早于等待点时撤销原兜底，并保持数字与字符串通话号隔离', async () => {
  const { open, runtime, release } = harness();
  const pending = open(7);
  const other = open('7');
  runtime.closeMspPlayerAndDom(7);
  expect(vi.getTimerCount()).toBe(1);
  expect(pending.link.checkOpening?.(undefined, 'wait')).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  expect(other.link.checkOpening?.(undefined, 'wait')).toBe(true);
  pending.resolve(null);
  other.resolve({});
  await vi.runAllTimersAsync();
  expect(release).toHaveBeenCalledExactlyOnceWith(pending.link);
  expect(other.link.skipDecoderStart).toBeUndefined();
});

/** 浏览器异步探测已经返回并进入构造时，正常流程接管资源。此刻同步挂断仍延后到原挂载任务之后。 */
test('播放器构造期间不能提前销毁已交接的采集或 DOM', async () => {
  const { open, runtime, release, close } = harness();
  const pending = open(9);
  const stop = vi.fn();
  const remove = vi.fn();
  const parent = {} as Element;
  const node = { parentNode: parent, remove } as unknown as Element;
  expect(pending.link.checkOpening?.({ stop }, 'wait', { parent, node })).toBe(true);
  expect(pending.link.checkOpening?.(undefined, 'commit')).toBe(true);
  runtime.closeMspPlayerAndDom(9);
  expect(release).not.toHaveBeenCalled();
  pending.resolve({});
  await pending.promise;
  expect(close).not.toHaveBeenCalled();
  await vi.runAllTimersAsync();
  expect(close).toHaveBeenCalledExactlyOnceWith(9);
  expect(remove).not.toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();
  expect(release).not.toHaveBeenCalled();
});

/** 节点由宿主扩展时可能同步抛错，不能让这次异常把麦克风和专用线程一起留在后台。 */
test('撤下预览出错时仍回收采集与连接，向上保留同步异常', async () => {
  const { open, runtime, release } = harness();
  const pending = open(7, 3006);
  const stop = vi.fn();
  const failure = new Error('预览撤下失败');
  const parent = {} as Element;
  const node = {
    parentNode: parent,
    remove: () => {
      throw failure;
    },
  } as unknown as Element;
  pending.link.checkOpening?.({ stop }, 'wait', { parent, node });
  expect(() => runtime.closeMspPlayerAndDom(7)).toThrow(failure);
  expect(stop).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledExactlyOnceWith(pending.link);
  pending.resolve(null);
  await vi.runAllTimersAsync();
  expect(vi.getTimerCount()).toBe(0);
});
