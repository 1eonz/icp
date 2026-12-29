/**
 * 页面资源按对象独占。使用可重入回调和可控的消息顺序，复现重复监控、异常退出和同号重开。
 * 所有节点、端口和时间均为本地替身，浏览器里的真实归还和渲染另由 Playwright 验证。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { claimPreview, releasePreview } from '@/sdk/noplugin/lifecycle/preview';
import { closeSharedMonitor, retireSharedMonitors } from '@/sdk/noplugin/lifecycle/shared-monitor';
import { createCanvasLoad } from '@/sdk/noplugin/lifecycle/canvas-load';
import { stopMediaWorker } from '@/sdk/noplugin/lifecycle/worker-stop';
import { mediaPage } from './media-page';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** 首发和两个重复显示共用连接。各路都有独立的 stop，以便核对次数和归属。 */
function makeMonitors() {
  const primary = { rtpCID: 9, stop: vi.fn() };
  const second = { rtpCID: 10, stop: vi.fn() };
  const third = { rtpCID: 11, stop: vi.fn() };
  const owner = { videoPlayers: [primary, second, third], readyState: 1, MspPlayer: primary, closedByRelease: false };
  const sessions: Parameters<typeof closeSharedMonitor>[0] = new Map();
  sessions.set(9, { connect: owner, player: primary });
  sessions.set(10, { connect: owner, player: second, monitorRepeatsCid: 9 });
  sessions.set(11, { connect: owner, player: third, monitorRepeatsCid: 9 });
  const release = vi.fn(() => {
    owner.closedByRelease = true;
  });
  return { owner, sessions, primary, second, third, release };
}

test('主窗口先退且回调递归挂断，连接仍供其它窗口使用，最后一个退出时只释放一次', () => {
  const { owner, sessions, primary, second, third, release } = makeMonitors();
  primary.stop.mockImplementation(() => closeSharedMonitor(sessions, 9, release));
  expect(closeSharedMonitor(sessions, 9, release)).toBe(true);
  expect(primary.stop).toHaveBeenCalledOnce();
  expect(owner.MspPlayer).toBeNull();
  expect(owner.videoPlayers).toEqual([second, third]);
  expect(sessions.get(9)?.connect).toBe(owner);
  expect(closeSharedMonitor(sessions, 10, release)).toBe(true);
  expect(release).not.toHaveBeenCalled();
  expect(closeSharedMonitor(sessions, 11, release)).toBe(true);
  expect(release).toHaveBeenCalledExactlyOnceWith(owner);
  expect(sessions.size).toBe(0);
  expect(second.stop).toHaveBeenCalledOnce();
  expect(third.stop).toHaveBeenCalledOnce();
});

test('断流时一个共享读者抛错，其余照常释放，回调重开的同号窗口保持原位', () => {
  const { owner, sessions, primary, second, third } = makeMonitors();
  const next = makeMonitors();
  owner.closedByRelease = true;
  second.stop.mockImplementation(() => {
    sessions.set(10, next.sessions.get(10)!);
    throw new Error('宿主回调');
  });
  expect(() => retireSharedMonitors(sessions, owner)).toThrow('宿主回调');
  expect(third.stop).toHaveBeenCalledOnce();
  expect(second.stop).toHaveBeenCalledOnce();
  expect(primary.stop).not.toHaveBeenCalled();
  expect(sessions.get(10)?.connect).toBe(next.owner);
  expect(next.second.stop).not.toHaveBeenCalled();
  expect(sessions.has(11)).toBe(false);
});

test('预览接管按父元素和对象确认，借用、跨容器移动和旧号挂断都不能误删', () => {
  const old = {},
    current = {};
  const parent = {} as Element;
  const node = { parentNode: parent, remove: vi.fn() };
  const element = node as unknown as Element;
  claimPreview(old, parent, element, false);
  releasePreview(old);
  claimPreview(old, parent, element, true);
  claimPreview(current, parent, element, false);
  releasePreview(old);
  expect(node.remove).not.toHaveBeenCalled();
  releasePreview(current);
  releasePreview(current);
  expect(node.remove).toHaveBeenCalledOnce();
  claimPreview(old, parent, element, true);
  node.parentNode = {} as Element;
  releasePreview(old);
  expect(node.remove).toHaveBeenCalledOnce();
});

test('仅突发大画面跨播放器触发一次同步读回，跨时间窗不累积，受限上下文只尝试一次', () => {
  vi.useFakeTimers();
  const players = Array.from({ length: 16 }, () => ({}));
  const read = vi.fn();
  const context = { getImageData: read } as unknown as CanvasRenderingContext2D;
  const { afterDraw: draw } = createCanvasLoad();
  const batch = () => players.forEach((player) => draw(player, context, 1920, 1080));
  for (let i = 0; i < 32; i++) draw(players[0]!, context, 1920, 1080);
  vi.advanceTimersByTime(201);
  // 三路 1080p 即使在一个时间窗内连续绘制多帧，也不强制读回。
  for (let i = 0; i < 6; i++) players.slice(0, 3).forEach((player) => draw(player, context, 1920, 1080));
  vi.advanceTimersByTime(201);
  players.forEach((player) => draw(player, context, 1280, 720));
  vi.advanceTimersByTime(201);
  players.slice(0, 15).forEach((player) => draw(player, context, 1920, 1080));
  expect(read).not.toHaveBeenCalled();
  draw(players[15]!, context, 1920, 1080);
  expect(read).toHaveBeenCalledExactlyOnceWith(0, 0, 1, 1);
  read.mockImplementation(() => {
    throw new Error('禁止读回');
  });
  batch();
  batch();
  expect(read).toHaveBeenCalledTimes(2);
});

/** 16 路 540p 的三批刚好达到 12 张 1080p。提前检查只利用已经存在的间隔，不添加定时任务。 */
test('上一批已接近像素上限时，空档后先检查旧画面，新帧仍计入下一批', () => {
  vi.useFakeTimers();
  const { beforeDraw, afterDraw } = createCanvasLoad();
  const windows = Array.from({ length: 16 }, () => ({
    player: {},
    context: { getImageData: vi.fn() } as unknown as CanvasRenderingContext2D,
  }));
  const first = windows[0]!;
  // 在第 48 帧之前即使有间隔，也未达到提前检查的像素数。
  for (let frame = 0; frame < 47; frame++) {
    const { player, context } = windows[frame % windows.length]!;
    afterDraw(player, context, 960, 540);
  }
  vi.advanceTimersByTime(20);
  beforeDraw(first.player, first.context);
  afterDraw(first.player, first.context, 960, 540);
  vi.advanceTimersByTime(7);
  beforeDraw(first.player, first.context);
  expect(first.context.getImageData).not.toHaveBeenCalled();

  vi.advanceTimersByTime(1);
  beforeDraw(first.player, first.context);
  expect(first.context.getImageData).toHaveBeenCalledExactlyOnceWith(0, 0, 1, 1);
  // 上批已经完成。后续连续 64 帧才会再次达到原上限，不以之前 48 帧的计数提前触发。
  for (let frame = 0; frame < 63; frame++) {
    const { player, context } = windows[frame % windows.length]!;
    beforeDraw(player, context);
    afterDraw(player, context, 960, 540);
  }
  for (const item of windows.slice(1)) expect(item.context.getImageData).not.toHaveBeenCalled();
  expect(first.context.getImageData).toHaveBeenCalledTimes(1);
  afterDraw(first.player, first.context, 960, 540);
  expect(first.context.getImageData).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

/** 重建窗口会换上下文，脚本拒绝读取时保留原上限。两种情况都不能用未检查过的画布清掉积压计数。 */
test('新窗口、替换画布、拒绝访问和过期批次均不能误读或丢掉原上限', () => {
  vi.useFakeTimers();
  const { beforeDraw, afterDraw } = createCanvasLoad();
  const players = Array.from({ length: 4 }, () => ({}));
  const old = {
    getImageData: vi.fn(() => {
      throw new Error('拒绝读取');
    }),
  } as unknown as CanvasRenderingContext2D;
  const fresh = { getImageData: vi.fn() } as unknown as CanvasRenderingContext2D;
  const burst = () => {
    for (let round = 0; round < 3; round++) {
      players.forEach((player) => afterDraw(player, old, 1920, 1080));
    }
  };
  burst();
  vi.advanceTimersByTime(10);
  beforeDraw({}, old);
  beforeDraw(players[0]!, fresh);
  expect(old.getImageData).not.toHaveBeenCalled();
  expect(fresh.getImageData).not.toHaveBeenCalled();
  beforeDraw(players[0]!, old);
  beforeDraw(players[0]!, old);
  expect(old.getImageData).toHaveBeenCalledTimes(1);
  players.forEach((player) => afterDraw(player, fresh, 1920, 1080));
  expect(fresh.getImageData).toHaveBeenCalledOnce();

  // 上次活动已超过统计窗口。只有本轮的新输入可以触发检查。
  for (let round = 0; round < 3; round++) {
    players.forEach((player) => afterDraw(player, fresh, 1920, 1080));
  }
  vi.advanceTimersByTime(201);
  beforeDraw(players[0]!, fresh);
  players.forEach((player) => afterDraw(player, fresh, 1920, 1080));
  expect(fresh.getImageData).toHaveBeenCalledOnce();
});

/** 收包停止投递失败会同步进入 terminate。连续抛错时仍需关闭本代全部资源，并保留首个异常对象。 */
test('线程同步终止失败仍逐项释放共享窗口、端口和预览，重复关闭不重投 101', () => {
  const { context, read } = mediaPage();
  const { owner, sessions, second, third } = makeMonitors();
  for (const [key, entry] of sessions) context._mediaWssMap.set(key, entry);
  const first = new Error('收包线程终止失败');
  const receiver = {
    postMessage: vi.fn(() => {
      throw new Error('端口不可用');
    }),
    terminate: vi.fn(() => {
      throw first;
    }),
  };
  const decoder = {
    postMessage: vi.fn(),
    terminate: vi.fn(() => {
      throw new Error('解码线程终止失败');
    }),
  };
  const channel = { port1: { close: vi.fn() }, port2: { close: vi.fn() } };
  const link = Object.assign(owner, {
    busnessType: 'audioAndVideo',
    rtpHandleWorker: receiver,
    videoDecodeWorker: decoder,
    skipDecoderStart: true,
    channel,
  });
  // 实际预览按父子对象归属释放，不按窗口编号寻找节点。
  const parent = {} as Element;
  const remove = vi.fn();
  claimPreview(link, parent, { parentNode: parent, remove } as unknown as Element, true);
  const release = read('releaseMediaSdkServerWs');
  let caught;
  try {
    release(link);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBe(first);
  expect(link).toMatchObject({
    rtpHandleWorker: null,
    videoDecodeWorker: null,
    channel: null,
    videoPlayers: [],
    MspPlayer: null,
  });
  release(link);
  expect(receiver.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 101 }, expect.any(Array));
  expect(decoder.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 101 });
  expect(receiver.postMessage.mock.invocationCallOrder[0]!).toBeLessThan(
    decoder.postMessage.mock.invocationCallOrder[0]!,
  );
  for (const action of [
    receiver.terminate,
    decoder.terminate,
    channel.port1.close,
    channel.port2.close,
    second.stop,
    third.stop,
    remove,
  ])
    expect(action).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

/** 模拟宿主在投递收包 101 时同步再关同一连接。两个停止确认必须共用外层持有的放行信号。 */
test('收包停止同步重入时解码确认仍能放行原收包端，不靠超时结束', () => {
  const { read } = mediaPage();
  const release = read('releaseMediaSdkServerWs');
  // 用两对独立的私有端口手动控制消息顺序。只有实际收到放行的收包端才会确认，模拟仍在握手的通道。
  const channels: StopChannel[] = [];
  class StopChannel {
    port1 = { close: vi.fn(), postMessage: vi.fn(), onmessage: null as ((event: { data: boolean }) => void) | null };
    port2 = { close: vi.fn(), confirm: () => this.port1.onmessage?.({ data: true }) };

    /** 按实际建端顺序保存本地口和转移口，便于分别投递两次确认。 */
    constructor() {
      channels.push(this);
    }
  }
  vi.stubGlobal('MessageChannel', StopChannel);
  const receiver = { postMessage: vi.fn(), terminate: vi.fn() };
  const decoder = { postMessage: vi.fn(), terminate: vi.fn() };
  const link = { cid: 21, busnessType: 'audioAndVideo', rtpHandleWorker: receiver, videoDecodeWorker: decoder };
  receiver.postMessage.mockImplementationOnce(() => release(link));
  release(link);
  expect(channels).toHaveLength(2);
  const receiverChannel = channels[0]!;
  const decoderChannel = channels[1]!;
  expect(receiver.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 101 }, [receiverChannel.port2]);
  expect(decoder.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 101 }, [decoderChannel.port2]);
  expect(receiverChannel.port1.postMessage).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(2);

  // 先让解码端完成，收包端须立即拿到放行消息，且仍应等待自己的确认。
  decoderChannel.port2.confirm();
  expect(decoder.terminate).toHaveBeenCalledOnce();
  expect(receiverChannel.port1.postMessage).toHaveBeenCalledExactlyOnceWith(true);
  expect(receiver.terminate).not.toHaveBeenCalled();
  receiverChannel.port2.confirm();
  expect(receiver.terminate).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

/** 允许私有确认早于真实 close，或反过来。超时只终止旧线程，绝不合成业务事件。 */
test.each(['ack-first', 'close-first', 'missing-close'])('RTP 异常退出两条独立消息通道 %s', (order) => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  const close = vi.fn();
  const local = { close, onmessage: null as ((event: { data: boolean }) => void) | null };
  vi.stubGlobal(
    'MessageChannel',
    class {
      port1 = local;
      port2 = { close };
    },
  );
  const worker = {
    postMessage: vi.fn(),
    terminate: vi.fn(),
    onmessage: null as unknown as (event: MessageEvent) => void,
  };
  const done = vi.fn(),
    deliver = vi.fn();
  stopMediaWorker(worker as unknown as Worker, { type: 101 }, { onSettled: done, pendingClose: { type: 43, deliver } });
  const event = { data: { type: 43, data: { code: 1006 } } } as MessageEvent;
  if (order === 'close-first') worker.onmessage(event);
  else local.onmessage!({ data: true });
  expect(worker.terminate).not.toHaveBeenCalled();
  if (order === 'close-first') local.onmessage!({ data: true });
  else if (order === 'ack-first') worker.onmessage(event);
  else {
    // 具名选项省略时仍等满原来的 500 毫秒，不增加第二段等待。
    vi.advanceTimersByTime(499);
    expect(worker.terminate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
  }
  worker.onmessage(event);
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledOnce();
  expect(done).toHaveBeenCalledWith(order === 'missing-close' ? 'timeout' : 'acknowledged');
  expect(deliver).toHaveBeenCalledTimes(order === 'missing-close' ? 0 : 1);
  if (order !== 'missing-close') expect(deliver).toHaveBeenCalledWith(event);
  expect(vi.getTimerCount()).toBe(0);
});
