/**
 * 第一阶段收包与解码边界。用可控单调时钟和独占缓冲区复现首包、延迟、时间戳回绕和重建；
 * 断言的是队列和所有权，不由合成调用次数推导现场帧率。
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { modules } from '../../build/integrated/fragments';
import * as transport from '@/sdk/noplugin/lifecycle/transport';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { StartingAudio, videoTimestamp, VideoPackets } from '@/sdk/noplugin/lifecycle/rtp-buffer';
import { createWorkerCodec, videoBacklogTicks, withCodecInput } from '@/sdk/noplugin/lifecycle/worker-codec';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** 生成只有时标与帧尾可观察的 H.264 输入。每个分片都有独立的完整 ArrayBuffer。 */
function packet(timestamp: number, marker = false, bytes = 14) {
  const value = new Uint8Array(bytes);
  value.set([128, 102 | (marker ? 128 : 0)]);
  new DataView(value.buffer).setUint32(4, timestamp);
  return value;
}

/** 模拟解码端已接收所有权。原视图必须脱离，后续计数和轮转不能再依赖它的长度。 */
function receiver() {
  const sent: number[] = [];
  const queue = new VideoPackets({
    send(bytes, timestamp) {
      structuredClone(bytes, { transfer: [bytes] });
      sent.push(timestamp);
    },
    waitKeyFrame() {
      sent.push(-1);
    },
  });
  return { sent, queue };
}

test('收包使用无符号网络序，跨过符号位和整圈回绕时按短时差比较积压', () => {
  expect(videoTimestamp(packet(0xfe012345))).toBe(0xfe012345);
  expect(videoBacklogTicks(20, 0xfffffff0)).toBe(36);
  expect(videoBacklogTicks(-0x7ffffff0, 0x7fffffff)).toBe(17);
  expect(videoBacklogTicks(480, 500)).toBe(0);
  expect(videoBacklogTicks(0x51123456)).toBe(0);
});

/** 同一关键帧既可为单包，也可由多个分片组成。两种入口均在帧尾完成校时，不借用下一帧的时间戳。 */
test.each([true, false])('RTP 追赶时关键帧结束即恢复健康检查，之前已进入跳帧状态 %s', (skipping) => {
  for (const pt of [102, 104]) {
    const scope = {
      icpDecoderLifecycle: { videoTimestamp },
      g_videoPtType: pt,
      g_cid: 7,
      g_realtimeSkipToKey: skipping,
      g_realtimePassKeyFrame: false,
      g_realtimeSkipCount: 0,
      g_realtimeSkipStartMs: 0,
      g_wallAnchorMs: 10,
      g_wallAnchorRtpTs: 1,
      REALTIME_WALL_LAG_MS: 1000,
      RTP_PROCESS_SKIP_TIMEOUT_MS: 5000,
      performance: { now: () => 8000 },
      console: { info: vi.fn() },
      getCurrentDate: () => '',
    };
    const source = readFileSync('src/sdk/noplugin/decoder/backlog.js', 'utf8');
    const decide = runInNewContext(source + '\nrealtimeRtpDropDecision', scope);
    const key = packet(71111, true);
    key[1] = pt | 128;
    key[12] = pt === 102 ? 5 : 19 << 1;
    expect(decide(key, 2000)).toBe(false);
    expect(scope.g_realtimeSkipToKey).toBe(false);
    expect(scope.g_realtimePassKeyFrame).toBe(false);
    expect(scope.g_wallAnchorMs).toBe(8000);
    expect(scope.g_wallAnchorRtpTs).toBe(71111);
    key[1] = pt;
    expect(decide(key, 2000)).toBe(false);
    expect(scope.g_realtimePassKeyFrame).toBe(true);
    const tail = packet(71111, true);
    tail[1] = pt | 128;
    expect(decide(tail, 2000)).toBe(false);
    expect(scope.g_realtimePassKeyFrame).toBe(false);
    expect(scope.g_wallAnchorRtpTs).toBe(71111);
  }
});

test('仅一帧也能在收到就绪后交付，无标记末帧限时交付，退出后无额外唤醒', () => {
  const { sent, queue } = receiver();
  const first = packet(1, true);
  queue.write(first);
  expect(vi.getTimerCount()).toBe(0);
  queue.resume();
  queue.resume();
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(0);
  expect(first.byteLength).toBe(0);
  expect(sent).toEqual([1]);
  queue.write(packet(2));
  vi.advanceTimersByTime(32);
  expect(sent).toEqual([1]);
  vi.advanceTimersByTime(1);
  expect(sent).toEqual([1, 2]);
  queue.write(packet(3, true));
  queue.destroy();
  queue.resume();
  queue.write(packet(4, true));
  expect(vi.getTimerCount()).toBe(0);
  expect(sent).toEqual([1, 2]);
});

test('时间戳切换立即放行前帧，拒绝共享视图，同一任务最多发四帧', () => {
  const { sent, queue } = receiver();
  queue.resume();
  queue.write(packet(9, true).subarray(1));
  queue.write(new Uint8Array(10));
  for (const time of [0xffffffff, 0, 1, 2, 3, 4]) queue.write(packet(time));
  vi.advanceTimersByTime(0);
  expect(sent).toEqual([0xffffffff, 0, 1, 2]);
  vi.advanceTimersByTime(1);
  expect(sent).toEqual([0xffffffff, 0, 1, 2, 3]);
  queue.write(packet(4, true));
  vi.runAllTimers();
  expect(sent.slice(-2)).toEqual([4, 4]);
});

test('单张大关键帧保持完整，超大分片和超长帧放弃至新时间戳并且只请求一次关键帧', () => {
  const { sent, queue } = receiver();
  queue.resume();
  for (let i = 0; i < 500; i++) queue.write(packet(100, i === 499));
  vi.runAllTimers();
  expect(sent).toEqual(Array(500).fill(100));
  sent.length = 0;
  for (let i = 0; i < 2001; i++) queue.write(packet(101));
  queue.write(packet(101, true));
  queue.write(packet(102, false, 4 * 1024 * 1024 + 1));
  queue.write(packet(102, true));
  queue.write(packet(103, true));
  vi.runAllTimers();
  expect(sent).toEqual([-1, 103]);
});

test('大关键帧和紧随其后的预测帧同拍到达时保留整组，确有长等待时才按整帧追赶', () => {
  const { sent, queue } = receiver();
  queue.resume();
  for (let i = 0; i < 430; i++) queue.write(packet(10, i === 429));
  queue.write(packet(20, true));
  vi.runAllTimers();
  expect(sent).toEqual([...Array(430).fill(10), 20]);
  // 冷启动阶段不按包数误删首个关键帧。就绪时确实积压超过 200 ms，接到新帧后按原 127 防止参考缺失。
  const cold = receiver();
  for (let i = 0; i < 430; i++) cold.queue.write(packet(10, i === 429));
  vi.advanceTimersByTime(201);
  cold.queue.resume();
  cold.queue.write(packet(20, true));
  vi.runAllTimers();
  expect(cold.sent).toEqual([-1, 20]);
});

test('拥塞时只丢完整旧帧，超过包数上限仍保留新帧的全部分片', () => {
  const { sent, queue } = receiver();
  queue.resume();
  for (let i = 0; i < 201; i++) {
    queue.write(packet(i));
    queue.write(packet(i, true));
  }
  vi.runAllTimers();
  expect(sent[0]).toBe(-1);
  expect(sent.length).toBeLessThanOrEqual(63);
  expect(sent.slice(-2)).toEqual([200, 200]);
  for (let i = 1; i < sent.length; i += 2) expect(sent[i]).toBe(sent[i + 1]);
});

test('冷启动音频取最近十包和 200 毫秒的交集，端口重建不重播', () => {
  const audio = new StartingAudio();
  const played: number[] = [];
  for (let i = 0; i < 14; i++) audio.hold(packet(i).buffer, i * 20);
  audio.hold(new ArrayBuffer(1501), 260);
  audio.hold(new ArrayBuffer(11), 260);
  const accept = (bytes: ArrayBuffer) => played.push(videoTimestamp(new Uint8Array(bytes)));
  audio.flush(260, accept);
  expect(played).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  audio.hold(packet(14).buffer, 300);
  audio.hold(packet(15).buffer, 301);
  audio.flush(501, accept);
  expect(played.slice(-2)).toEqual([13, 15]);
  audio.hold(packet(16).buffer, 520);
  audio.clear();
  audio.flush(520, accept);
  audio.flush(520, accept);
  expect(played).toHaveLength(11);
});

test('摄像头和解码并发冷启动共享模块，成功、取消和超时都撤掉计时器', async () => {
  let complete!: (value: { id: number }) => void;
  const pendingModule = new Promise<{ id: number }>((resolve) => {
    complete = resolve;
  });
  const ready = { id: 2 };
  const load = vi
    .fn()
    .mockReturnValueOnce(pendingModule)
    .mockResolvedValueOnce(ready)
    .mockReturnValue(new Promise(() => {}));
  const codec = createWorkerCodec(load, 8000);
  const pending = codec.get();
  expect(codec.get()).toBe(pending);
  codec.reset();
  expect(await pending).toBeUndefined();
  const latest = codec.get();
  complete({ id: 1 });
  expect(await latest).toBe(ready);
  expect(await codec.get()).toBe(ready);
  expect(load).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
  codec.reset();
  const timeout = codec.get();
  vi.advanceTimersByTime(8000);
  expect(await timeout).toBe('WASM_LOAD_TIMEOUT');
  expect(vi.getTimerCount()).toBe(0);
});

test('WASM 输入在复制失败与底层抛错后各归还一次，拒绝零指针', () => {
  const heap = { HEAP8: new Int8Array(10), _malloc: vi.fn(() => 4), _free: vi.fn() };
  const fail = vi.fn(() => {
    throw new Error('模拟编解码失败');
  });
  expect(() => withCodecInput(heap, new Uint8Array([1, 2]), fail)).toThrow('模拟编解码失败');
  expect(heap.HEAP8[4]).toBe(1);
  expect(() => withCodecInput(heap, new Uint8Array(10), fail)).toThrow();
  heap._malloc.mockReturnValue(0);
  expect(() => withCodecInput(heap, new Uint8Array(2), fail)).toThrow('申请失败');
  expect(heap._free.mock.calls).toEqual([[4], [4]]);
  expect(fail).toHaveBeenCalledOnce();
});

/**
 * 在隔离上下文中按打包顺序执行原收包分片。浏览器可能因地址无效或本机策略在构造时同步拒绝，
 * 此时网络层不会再派发 close。只认专用线程原 7 号回收出口，不把异常正文或 URI 写给上级。
 */
test.each(['标准接口', '兼容接口', '空地址'])(
  '收包线程在 WebSocket 创建阶段失败仍可按原编号回收，%s',
  async (reason) => {
    const postMessage = vi.fn();
    const cid = '0017';
    const log = vi.fn();
    class Blocked {
      constructor() {
        throw new DOMException('禁止输出此处的地址', 'SecurityError');
      }
    }
    const runtime = { postMessage, onmessage: undefined as unknown as (event: object) => Promise<void> };
    const code = modules.rtp.map((name) => readFileSync('src/sdk/noplugin/rtp/' + name + '.js', 'utf8')).join('\n;\n');
    runInNewContext(code, {
      self: runtime,
      console: { log, error: log },
      WebSocket: Blocked,
      MozWebSocket: reason === '兼容接口' ? Blocked : undefined,
      icpTransportLifecycle: transport,
    });
    const websocketParam = { cid, type: 'audioAndVideo', wssUrl: reason === '空地址' ? '' : 'wss://127.0.0.1:1' };
    await runtime.onmessage({ data: { type: 4, websocketParam } });
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: 7, cid, data: { cid, localFailure: 'socket-create' } });
    expect(JSON.stringify(log.mock.calls)).not.toContain('禁止输出');
    const ack = { postMessage: vi.fn(), close: vi.fn() };
    await runtime.onmessage({ data: { type: 101 }, ports: [ack] });
    expect(ack.postMessage).toHaveBeenCalledExactlyOnceWith(true);
    expect(vi.getTimerCount()).toBe(0);
  },
);
