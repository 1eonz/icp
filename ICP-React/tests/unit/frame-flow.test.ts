/** 解码线程的慢复制、页面的冲突帧、同号通话的同步重入通过确定性替身验证，浏览器另测实际解码。 */
import { expect, test, vi } from 'vitest';
import { limitSoftwareCopies, refreshPendingFrame } from '@/sdk/bridge/frame-flow';
import { finishPlayerStop, retireMediaLink, rollbackRegisteredVideo } from '@/sdk/bridge/retire-link';

/** 使用不同句柄表示两张已解码的 115，不触碰压缩帧或旧消息格式。 */
function message(seq: number, cid: string | number = '7') {
  return { seq, cid, frameDecData: { displayWidth: 1920, close: vi.fn() } as unknown as VideoFrame };
}

test('同一路只有较新的 115 可以替换待绘帧，离开的旧路与 112 不被触碰', () => {
  const first = message(5);
  const link = { bitmap: first, closedByRelease: false };
  for (const next of [message(5), message(4), message(6, 7), message(7, '8')])
    expect(refreshPendingFrame(link, next)).toBe(false);
  expect(refreshPendingFrame({ bitmap: null }, message(9))).toBe(false);
  const latest = message(9);
  expect(refreshPendingFrame(link, latest)).toBe(true);
  expect(first.frameDecData.close).toHaveBeenCalledOnce();
  expect(link.bitmap).toBe(latest);
  link.closedByRelease = true;
  expect(refreshPendingFrame(link, message(10))).toBe(false);
  expect(latest.frameDecData.close).not.toHaveBeenCalled();
});

test('一千次突发只启动一次复制，重建后旧 Promise 不能提前允许下一帧', async () => {
  const resolvers: (() => void)[] = [];
  const copier = { copy: vi.fn(() => new Promise<void>((done) => resolvers.push(done))), reset: vi.fn() };
  const skip = vi.fn();
  const fail = vi.fn();
  const limited = limitSoftwareCopies(copier, 1000, skip, fail);
  const input = message(1).frameDecData;
  const old = limited.copy(input);
  for (let i = 0; i < 1000; i++) await limited.copy(input);
  expect(skip).toHaveBeenCalledTimes(1000);
  expect(copier.copy).toHaveBeenCalledOnce();
  limited.reset();
  const next = limited.copy(input);
  resolvers[0]!();
  await old;
  await limited.copy(input);
  expect(copier.copy).toHaveBeenCalledTimes(2);
  resolvers[1]!();
  await next;
  expect(fail).not.toHaveBeenCalled();
});

test('软件帧复制超时只申请一次降级，显式重置后可以重新复制', async () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  try {
    const fail = vi.fn();
    const copier = { copy: vi.fn(() => Promise.resolve()), reset: vi.fn() };
    const limited = limitSoftwareCopies(copier, 1000, vi.fn(), fail);
    const input = message(1).frameDecData;
    const slow = limited.copy(input);
    clock.mockReturnValue(1000);
    await limited.copy(input);
    await limited.copy(input);
    await slow;
    expect(fail).toHaveBeenCalledOnce();
    expect(copier.reset).toHaveBeenCalledOnce();
    limited.reset();
    await limited.copy(input);
    expect(copier.copy).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
  }
});

test('停止回调与设备清理同时抛错，仍按原顺序收尾，保留首错和同号新连接', () => {
  const order: string[] = [];
  const original = {};
  const replacement = { connect: {}, player: { stop: vi.fn() }, capture: { stop: vi.fn() } };
  const item = {
    connect: original,
    player: {
      stop: () =>
        finishPlayerStop([
          () => {
            order.push('上级');
            links.set(7, replacement);
            throw new Error('回调失败');
          },
          () => {
            order.push('音频');
            throw new Error('声卡失败');
          },
          () => order.push('画布'),
        ]),
    },
    capture: { stop: () => order.push('采集') },
  };
  const links = new Map<string | number, typeof item>([[7, item]]);
  const retired = new WeakSet();
  const close = () =>
    retireMediaLink(
      links,
      7,
      original,
      retired,
      () => order.push('线程'),
      () => order.push('播放器'),
    );
  expect(close).toThrow('回调失败');
  expect(close()).toBe(false);
  expect(order).toEqual(['上级', '音频', '画布', '播放器', '采集', '线程']);
  expect(links.get(7)).toBe(replacement);
  expect(replacement.player.stop).not.toHaveBeenCalled();
});

test('挂断到达时已换代，仅清理旧连接，不触发旧连接重建', () => {
  const old = {};
  const item = { connect: {}, player: { stop: vi.fn() } };
  const links = new Map<string | number, typeof item>([['7', item]]);
  const release = vi.fn();
  expect(retireMediaLink(links, '7', old, new WeakSet(), release, vi.fn())).toBe(false);
  expect(release).toHaveBeenCalledExactlyOnceWith(old);
  expect(item.player.stop).not.toHaveBeenCalled();
  expect(links.size).toBe(1);
});

/** 登记的对象仍由本次打开事件持有，即使 mount 内同号重开替换了表项，旧资源仍须独立归还。 */
test('挂载中换代、停止重入并抛错，仍然只归还旧播放器与采集器', () => {
  const other = { stop: vi.fn() };
  const player = { stop: vi.fn() };
  const capture = { stop: vi.fn() };
  const link = { busnessType: 'audioAndVideo', readyState: 1, MspPlayer: player, videoPlayers: [player, other] };
  const old = { connect: link, player, capture };
  const replacement = { connect: {}, player: other, capture: { stop: vi.fn() } };
  const links = new Map<string | number, typeof replacement>([[4001, replacement]]);
  const release = vi.fn();
  const clear = vi.fn();
  const retiring = new WeakSet();
  const retire = vi.fn(() => retireMediaLink(links, 4001, link, retiring, release, clear, old));
  const rollback = () => rollbackRegisteredVideo(link, '3006', old, player, true, retire);
  let duringStop: object | undefined;
  player.stop.mockImplementation(() => {
    // 断言留到回滚之后，防止回收流程把断言失败当成预期的上级异常。
    duringStop = { ...link };
    rollback();
    throw new Error('上级停止失败');
  });
  capture.stop.mockImplementation(() => {
    throw new Error('设备停止失败');
  });
  rollback();
  expect(duringStop).toMatchObject({ readyState: 0, closedByRelease: true, failedVideoSetup: true });
  expect(retire).toHaveBeenCalledOnce();
  expect(player.stop).toHaveBeenCalledOnce();
  expect(capture.stop).toHaveBeenCalledOnce();
  expect(clear).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledExactlyOnceWith(link);
  expect(link).not.toHaveProperty('skipDecoderStart');
  expect(link.MspPlayer).toBeNull();
  expect(link.videoPlayers).toEqual([other]);
  expect(links.get(4001)).toBe(replacement);
  expect(other.stop).not.toHaveBeenCalled();
  expect(replacement.capture.stop).not.toHaveBeenCalled();
});

/** 一个节点被挪走，另一节点的 remove 抛错。仍须撤下本代画布且停止线程，保留被上级接管的节点。 */
test('挂载失败按节点原父元素撤回，清理错误和只读窗口列表不覆盖打开异常', () => {
  const parent = {} as Element;
  const preview = { parentNode: {}, remove: vi.fn() };
  const button = {
    parentNode: parent,
    remove: vi.fn(() => {
      throw new Error('上级已接管按钮');
    }),
  };
  const canvas = { parentNode: parent, remove: vi.fn() };
  const player = {
    stop: vi.fn(),
    containerBox: parent,
    resolutionButton: button as unknown as Element,
    canvas: canvas as unknown as Element,
  };
  const link = { busnessType: 'audioAndVideo', videoPlayers: [player] };
  Object.freeze(link.videoPlayers);
  const retire = vi.fn();
  rollbackRegisteredVideo(link, 3003, { connect: link, player }, player, true, retire, {
    parent,
    node: preview as unknown as Element,
  });
  expect(preview.remove).not.toHaveBeenCalled();
  expect(button.remove).toHaveBeenCalledOnce();
  expect(canvas.remove).toHaveBeenCalledOnce();
  expect(player.containerBox).toBeNull();
  expect(retire).toHaveBeenCalledOnce();
});

/** 电话、会议与监控的本地故障只覆盖已核对的登记。空播放器、别代和纯语音继续走旧路径。 */
test('未投递解码命令的本代视频才直停，合法语音和无关连接不进入回滚', () => {
  const player = { stop: vi.fn() };
  const link = { busnessType: 'audioAndVideo', readyState: 1 };
  const audio = { busnessType: 'audio', readyState: 1 };
  const entry = { connect: link, player };
  const retire = vi.fn();
  rollbackRegisteredVideo(link, '1011', entry, player, false, retire);
  rollbackRegisteredVideo(audio, 1006, { connect: audio, player: null }, null, false, retire);
  rollbackRegisteredVideo(audio, 3003, { connect: audio, player }, player, false, retire);
  rollbackRegisteredVideo(link, 3003, undefined, player, false, retire);
  rollbackRegisteredVideo(link, 3003, entry, { stop: vi.fn() }, false, retire);
  rollbackRegisteredVideo(link, 3003, { connect: {}, player }, player, false, retire);
  expect(retire).not.toHaveBeenCalled();
  expect(link.readyState).toBe(1);
  expect(audio.readyState).toBe(1);
  rollbackRegisteredVideo(link, 3003, entry, player, false, retire);
  expect(retire).toHaveBeenCalledOnce();
  expect(link).toMatchObject({ readyState: 0, closedByRelease: true, skipDecoderStart: true });
});
