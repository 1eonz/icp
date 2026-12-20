/**
 * 用受控私有端口与假时钟模拟停止、端口失效、迟到帧和同号重开。
 * 完整浏览器对照另验两类专用 Worker 的真实 CMD_STOP，不触碰信令或原 SharedWorker。
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { guardDecoderShutdown } from '@/sdk/bridge/decoder-lifecycle';
import { confirmWorkerStop, stopFailedVideoWorkers, stopMediaWorker } from '@/sdk/bridge/worker-stop';
import { mediaMessages } from '@/sdk/protocol/media-messages';

const stop = { type: mediaMessages.DATA_TYPE.CMD_STOP };
const channels: TestChannel[] = [];

/** 确认单向从线程回到页面，显式保留一次回调快照以模拟已经排进任务队列的迟到消息。 */
class TestChannel {
  port1 = { close: vi.fn(), onmessage: null as ((event: { data: unknown }) => void) | null, onmessageerror: null };
  port2 = { close: vi.fn(), postMessage: vi.fn((data: unknown) => this.port1.onmessage?.({ data })) };
  constructor() {
    channels.push(this);
  }
}

/** 同名的两次调用拥有不同 Worker 实例，不依赖 cid 取全局映射。 */
function mockWorker() {
  const before = vi.fn();
  const worker = { onmessage: before, onerror: null, postMessage: vi.fn(), terminate: vi.fn() };
  return { worker: worker as unknown as Worker, before, sent: worker.postMessage, terminated: worker.terminate };
}

beforeEach(() => {
  channels.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  vi.stubGlobal('MessageChannel', TestChannel);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** 两步都只向原线程投递一次 101。RTP 停止之前必须已撤销监听，故障期间不能继续向旧业务交付。 */
test('登记失败的解码器先退出，RTP 端只使用剩余停止预算', () => {
  const transport = mockWorker();
  const decoder = mockWorker();
  stopFailedVideoWorkers(transport.worker, decoder.worker, stop, 500, stopMediaWorker);
  expect(transport.worker.onmessage).toBeNull();
  expect(transport.sent).not.toHaveBeenCalled();
  expect(decoder.sent).toHaveBeenCalledExactlyOnceWith({ type: 101 }, [channels[0]!.port2]);
  const respond = channels[0]!.port1.onmessage!;
  vi.advanceTimersByTime(135);
  respond({ data: true });
  respond({ data: true });
  expect(decoder.terminated).toHaveBeenCalledOnce();
  expect(transport.sent).toHaveBeenCalledExactlyOnceWith({ type: 101 }, [channels[1]!.port2]);
  vi.advanceTimersByTime(364);
  expect(transport.terminated).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(transport.terminated).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

/** 不论解码器完全无应答、明确报告失败还是端口无法转移，另一端都不能被遗忘或多发停止。 */
test.each(['超时', '失败确认', '投递异常'])('登记失败后解码器%s也能结束 RTP 专用线程', (reason) => {
  const transport = mockWorker();
  const decoder = mockWorker();
  if (reason === '投递异常')
    decoder.sent.mockImplementation(() => {
      throw new Error('模拟无法转移端口');
    });
  stopFailedVideoWorkers(transport.worker, decoder.worker, stop, 500, stopMediaWorker);
  if (reason === '失败确认') channels[0]!.port1.onmessage!({ data: false });
  vi.advanceTimersByTime(501);
  expect(decoder.sent).toHaveBeenCalledOnce();
  expect(decoder.terminated).toHaveBeenCalledOnce();
  expect(transport.sent).toHaveBeenCalledExactlyOnceWith({ type: 101 }, [channels[1]!.port2]);
  expect(transport.terminated).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

test('停流保留 101 原字段，迟到帧只归还，确认后仅关闭对应旧线程', () => {
  const first = mockWorker();
  const second = mockWorker();
  const outcomes = vi.fn();
  stopMediaWorker(first.worker, stop, 500, outcomes);
  stopMediaWorker(second.worker, stop);
  const channel = channels[0]!;
  const late = channel.port1.onmessage!;
  expect(first.sent).toHaveBeenCalledWith({ type: 101 }, [channel.port2]);
  const frame = { close: vi.fn() };
  first.worker.onmessage?.(new MessageEvent('message', { data: { type: 115, frameDecData: frame } }));
  first.worker.onmessage?.(new MessageEvent('message', { data: { type: 7 } }));
  expect(first.before).not.toHaveBeenCalled();
  expect(frame.close).toHaveBeenCalledOnce();
  confirmWorkerStop({ ports: [channel.port2 as unknown as MessagePort] }, true);
  late({ data: false });
  expect(first.terminated).toHaveBeenCalledOnce();
  expect(second.terminated).not.toHaveBeenCalled();
  expect(channel.port1.close).toHaveBeenCalledOnce();
  expect(outcomes.mock.calls).toEqual([['acknowledged']]);
  vi.advanceTimersByTime(500);
  expect(first.terminated).toHaveBeenCalledOnce();
  expect(second.terminated).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

test('没有确认时在指定的本地超时后强制回收，晚到的成功不能翻转结果', () => {
  const link = mockWorker();
  const outcomes = vi.fn();
  stopMediaWorker(link.worker, stop, 500, outcomes);
  const late = channels[0]!.port1.onmessage!;
  vi.advanceTimersByTime(499);
  expect(link.terminated).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  late({ data: true });
  expect(outcomes.mock.calls).toEqual([['timeout']]);
  expect(link.terminated).toHaveBeenCalledOnce();
});

test('内部自愈和旧消息没有确认端口，异常结果、端口关闭失败与投递失败都要回收', () => {
  expect(() => confirmWorkerStop({}, true)).not.toThrow();
  const failed = mockWorker();
  const outcomes = vi.fn();
  stopMediaWorker(failed.worker, stop, 500, outcomes);
  const channel = channels[0]!;
  channel.port1.close.mockImplementation(() => {
    throw new Error('模拟端口已撤销');
  });
  channel.port1.onmessage?.({ data: false });
  expect(failed.terminated).toHaveBeenCalledOnce();
  expect(channel.port2.close).toHaveBeenCalledOnce();
  const ended = mockWorker();
  ended.sent.mockImplementation(() => {
    throw new Error('模拟线程已失效');
  });
  stopMediaWorker(ended.worker, stop, 500, outcomes);
  expect(ended.terminated).toHaveBeenCalledOnce();
  expect(outcomes.mock.calls).toEqual([['failed'], ['unavailable']]);
  expect(vi.getTimerCount()).toBe(0);
});

/** 以工程现有的 ES2022 目标创建可控的异步初始化，不要求上级浏览器支持额外的 Promise API。 */
function pendingInitialization() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((ok, failed) => {
    resolve = ok;
    reject = failed;
  });
  return { promise, resolve, reject };
}

test('终止等待本线程两种在途初始化，失败也能结束等待，迟到初始化不得重建', async () => {
  const video = pendingInitialization();
  const camera = pendingInitialization();
  const command = mediaMessages.DATA_TYPE;
  const calls: number[] = [];
  const receive = guardDecoderShutdown(({ data }) => {
    calls.push(data.type!);
    if (data.type === command.INIT_WORKER_VIDEO_DECODER) return video.promise;
    if (data.type === command.INIT_CAMERA_VIDEO_ENCODER) return camera.promise;
    return Promise.resolve();
  }, command);
  const a = receive({ data: { type: command.INIT_WORKER_VIDEO_DECODER } });
  const b = receive({ data: { type: command.INIT_CAMERA_VIDEO_ENCODER } });
  const finalStop = receive({ data: stop, ports: [{} as MessagePort] });
  await receive({ data: { type: command.INIT_WORKER_VIDEO_DECODER } });
  expect(calls).toEqual([1, 2]);
  video.resolve();
  await a;
  expect(calls).toEqual([1, 2]);
  camera.reject(new Error('模拟编码器初始化失败'));
  await expect(b).rejects.toThrow('编码器初始化失败');
  await finalStop;
  expect(calls).toEqual([1, 2, 101]);
});

test('自愈的 101 与普通消息保持同步调用，复用原返回对象和调用方', async () => {
  const tracked = Promise.resolve('原回调结果');
  const owner = {};
  const seen: number[] = [];
  const receive = guardDecoderShutdown(function ({ data }) {
    expect(this).toBe(owner);
    seen.push(data.type!);
    return tracked;
  }, mediaMessages.DATA_TYPE);
  for (const type of [1, 101, 1, 110]) expect(receive.call(owner, { data: { type } })).toBe(tracked);
  expect(seen).toEqual([1, 101, 1, 110]);
  await tracked;
});

test('未收到初始化的线程原样投递一次 101，不等待确认，也不计为成功确认', () => {
  const link = mockWorker();
  const outcomes = vi.fn();
  stopMediaWorker(link.worker, stop, 500, outcomes, true);
  expect(link.sent.mock.calls).toEqual([[{ type: 101 }]]);
  expect(channels).toHaveLength(0);
  expect(link.terminated).toHaveBeenCalledOnce();
  expect(outcomes.mock.calls).toEqual([['unstarted']]);
  expect(vi.getTimerCount()).toBe(0);
});

test('私有端口无法分配时仍保留一次停止命令，并按原方式立即终止', () => {
  vi.stubGlobal(
    'MessageChannel',
    class {
      constructor() {
        throw new Error('模拟通道不可用');
      }
    },
  );
  const link = mockWorker();
  const outcomes = vi.fn();
  stopMediaWorker(link.worker, stop, 500, outcomes);
  expect(link.sent.mock.calls).toEqual([[{ type: 101 }]]);
  expect(link.terminated).toHaveBeenCalledOnce();
  expect(outcomes.mock.calls).toEqual([['unavailable']]);
  expect(vi.getTimerCount()).toBe(0);
});

/** 101 与回收确认之间仍可能收到软解消息，回执必须属于发送它的那一代，即使用同一个 cid 重开也不改投。 */
test('迟到 112 不再绘制，保留原序号确认，投递失败不影响终止与迟到 115 归还', () => {
  const old = mockWorker();
  const next = mockWorker();
  const outcomes = vi.fn();
  stopMediaWorker(old.worker, stop, 500, outcomes);
  const packet = { type: 112, seq: 718, data: new Uint8Array([7, 2, 1]) };
  old.worker.onmessage?.(new MessageEvent('message', { data: packet }));
  expect(old.sent.mock.calls[1]).toEqual([{ type: 130, seq: 718 }]);
  expect(next.sent).not.toHaveBeenCalled();
  expect(old.before).not.toHaveBeenCalled();
  old.sent.mockImplementationOnce(() => {
    throw new Error('线程队列已关闭');
  });
  expect(() => old.worker.onmessage?.(new MessageEvent('message', { data: { ...packet, seq: 719 } }))).not.toThrow();
  const frame = { close: vi.fn() };
  old.worker.onmessage?.(new MessageEvent('message', { data: { type: 115, seq: 720, frameDecData: frame } }));
  expect(frame.close).toHaveBeenCalledOnce();
  expect(old.sent).toHaveBeenCalledTimes(3);
  confirmWorkerStop({ ports: [channels[0]!.port2 as unknown as MessagePort] }, true);
  expect(outcomes).toHaveBeenCalledExactlyOnceWith('acknowledged');
  expect(old.terminated).toHaveBeenCalledOnce();
  expect(next.terminated).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
