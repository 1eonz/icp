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
import {
  createWorkerCodec,
  createRtpInput,
  videoBacklogTicks,
  withCodecInput,
} from '@/sdk/noplugin/lifecycle/worker-codec';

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
      icpDecoderLifecycle: { videoTimestamp, createRtpInput },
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

/** 110 首次失败后需要先发 127。两者都被拒绝时，停止前不能丢失已排队的完整帧或不断自唤醒。 */
test.each(['继续收包', '重新就绪', '直接退出'])('关键帧请求也投递失败时保持静止，%s', (event) => {
  const sent: number[] = [];
  const queue = new VideoPackets({
    send(_bytes, timestamp) {
      sent.push(timestamp);
      if (timestamp === 3000) throw new Error('模拟视频转移失败');
    },
    waitKeyFrame() {
      sent.push(-1);
      if (sent.length === 2) throw new Error('模拟控制消息失败');
    },
  });
  queue.resume();
  queue.write(packet(3000, true));
  queue.write(packet(6000, true));
  vi.advanceTimersByTime(20);
  expect(sent).toEqual([3000, -1]);
  expect(vi.getTimerCount()).toBe(0);
  // 退出后仍模拟一次迟到的就绪通知，已销毁的队列不能被 resume 重新激活。
  if (event === '直接退出') queue.destroy();
  if (event === '继续收包') queue.write(packet(9000, true));
  else queue.resume();
  vi.advanceTimersByTime(30);
  const results: Record<string, number[]> = {
    继续收包: [3000, -1, -1, 6000, 9000],
    重新就绪: [3000, -1, -1, 6000],
    直接退出: [3000, -1],
  };
  expect(sent).toEqual(results[event]);
  expect(vi.getTimerCount()).toBe(0);
});

/**
 * 按原 3、4、11 消息开通本地连接，主动推进六分钟。只有异常连接才记录一次视频收发进度，
 * 并分别验证正常转交、解码未就绪、转移失败和混音仍在到达时的时钟。原 7、8 不得携带这些数字。
 */
test.each(['先报错', '直接关闭', '未就绪', '投递失败', '正常关闭', '主动停止', '纯声音', '日志异常'])(
  '视频异常诊断不改变媒体关闭和端口转交，%s',
  async (kind) => {
    const code = modules.rtp.map((name) => readFileSync('src/sdk/noplugin/rtp/' + name + '.js', 'utf8')).join('\n;\n');
    const postMessage = vi.fn();
    const info = vi.fn(() => {
      if (kind === '日志异常') throw new Error('控制台被禁用');
    });
    const self = { postMessage, onmessage: undefined as unknown as (event: object) => Promise<void> };
    // 仅接收 SDK 安装的处理器，无浏览器网络请求。主动停止时模拟同步触发异常关闭的宿主。
    class Socket {
      onmessage!: (event: { data: ArrayBuffer }) => void;
      onerror!: (event: object) => void;
      onclose!: (event: object) => void;
      close() {
        this.onclose({ code: 1006 });
      }
    }
    const socket = new Socket();
    runInNewContext(code, {
      self,
      performance,
      Uint8Array,
      ArrayBuffer,
      WebSocket: class {
        constructor() {
          return socket;
        }
      },
      console: { info, log: vi.fn(), error: vi.fn() },
      icpTransportLifecycle: transport,
    });
    const port = {
      onmessage: null as null | ((event: { data: object }) => void),
      start: vi.fn(),
      close: vi.fn(),
      postMessage: vi.fn(({ data }: { data: ArrayBuffer }, transfer: ArrayBuffer[]) => {
        if (kind === '投递失败') throw new Error('端口已退出');
        structuredClone(data, { transfer });
      }),
    };
    const cid = '00017';
    const websocketParam = { cid, type: 'audioAndVideo', wssUrl: 'wss://127.0.0.1:1' };
    await self.onmessage({ data: { type: 3, port } });
    await self.onmessage({ data: { type: 4, websocketParam } });
    if (kind !== '未就绪') port.onmessage!({ data: { type: 11 } });
    if (kind !== '纯声音') {
      socket.onmessage({ data: packet(0, true).buffer });
      vi.advanceTimersByTime(10);
      const next = packet(3000, true);
      next[1] = 104 | 128;
      socket.onmessage({ data: next.buffer });
    }
    vi.advanceTimersByTime(360000);
    // 声音在关闭前一瞬间到达，不能把上一次视频的接收或成功转交时刻改成现在。
    if (kind !== '投递失败') socket.onmessage({ data: new Uint8Array(172).buffer });
    expect(info).not.toHaveBeenCalled();
    expect(postMessage).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    if (kind === '主动停止') await self.onmessage({ data: { type: 101 } });
    else {
      if (kind === '先报错') socket.onerror({ type: 'error' });
      socket.onclose({ code: kind === '正常关闭' ? 1000 : 1006 });
    }
    expect(postMessage).toHaveBeenCalledTimes(kind === '先报错' ? 2 : 1);
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 7,
      cid,
      data: { cid, code: kind === '正常关闭' ? 1000 : 1006 },
    });
    if (kind === '先报错')
      expect(postMessage.mock.calls[0]![0]).toEqual({ type: 8, cid, data: { cid, type: 'error' } });
    if (['主动停止', '正常关闭', '纯声音'].includes(kind)) return expect(info).not.toHaveBeenCalled();
    const forwarded = kind !== '未就绪' && kind !== '投递失败';
    expect(info).toHaveBeenCalledExactlyOnceWith(
      '[ICP][video-input]',
      JSON.stringify({
        phase: kind === '先报错' ? 'error' : 'close',
        received: 2,
        posted: forwarded ? 2 : 0,
        sinceReceiveMs: 360000,
        sincePostMs: forwarded ? 360000 : null,
        decoderReady: kind !== '未就绪',
      }),
    );
  },
);

/**
 * 模拟同一 WebSocket 持续送音，第四次故障与页端下发新端口之间存在空隙。
 * 原端口收到 133 后应暂停下发，新的 11 只能补一次，普通重绑和挂断必须丢弃旧代声音。
 */
test.each(['接续', '普通换端口', '挂断', '通知迟到', '替换前未就绪'])(
  '第四次故障到新解码线程就绪只补本连接的近期音频，%s',
  async (scenario) => {
    const source = modules.rtp
      .map((name) => readFileSync('src/sdk/noplugin/rtp/' + name + '.js', 'utf8'))
      .join('\n;\n');
    const self = { onmessage: undefined as unknown as (event: object) => Promise<void> };
    const receive = runInNewContext(source + '\nreceiveMediaPacket', {
      self,
      performance,
      Uint8Array,
      ArrayBuffer,
      console: { log: vi.fn(), error: vi.fn() },
      icpTransportLifecycle: transport,
    });
    /** 真实 MessagePort 的转移只能执行一次。下发后对端只保留标签，发送方不得再读旧包。 */
    function channel() {
      const sent: number[] = [];
      const port = {
        onmessage: null as null | ((event: { data: { type: number } }) => void),
        start: vi.fn(),
        close: vi.fn(),
        sent,
        postMessage({ type, data }: { type: number; data: ArrayBuffer }, transfer: ArrayBuffer[]) {
          expect(type).toBe(110);
          expect(transfer).toEqual([data]);
          sent.push(new Uint8Array(structuredClone(data, { transfer }))[12]!);
        },
      };
      return port;
    }
    const first = channel();
    const next = channel();
    await self.onmessage({ data: { type: 3, port: first } });
    const old = first.onmessage!;
    if (scenario !== '替换前未就绪') old({ data: { type: 11 } });
    /** 三种音频负载分别带或不带 marker。标签递增，用来检出缓冲越界、乱序和重复播音。 */
    function send(id: number) {
      const data = new Uint8Array(14);
      data[0] = 128;
      data[1] = [0, 8, 114, 128, 136, 242][id % 6]!;
      data[12] = id;
      receive({ data: data.buffer });
      return data.byteLength;
    }
    const late = scenario === '通知迟到';
    const cold = scenario === '替换前未就绪';
    expect(send(0)).toBe(cold ? 14 : 0);
    if (!late) {
      old({ data: { type: 133 } });
      old({ data: { type: 11 } });
      for (let i = 1; i <= 3; i++) expect(send(i)).toBe(14);
      vi.advanceTimersByTime(110);
      old({ data: { type: 133 } });
      for (let i = 4; i <= 12; i++) expect(send(i)).toBe(14);
      vi.advanceTimersByTime(91);
    }
    if (scenario === '挂断') {
      await self.onmessage({ data: { type: 101 } });
      old({ data: { type: 11 } });
      expect(first.sent).toEqual([0]);
      expect(first.close).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
      return;
    }
    await self.onmessage({ data: { type: 3, port: next, resumeAudio: scenario !== '普通换端口' } });
    expect(first.sent).toEqual(cold ? [] : [0]);
    expect(first.close).toHaveBeenCalledOnce();
    old({ data: { type: 133 } });
    old({ data: { type: 11 } });
    expect(next.sent).toEqual([]);
    next.onmessage!({ data: { type: 11 } });
    next.onmessage!({ data: { type: 11 } });
    old({ data: { type: 133 } });
    expect(send(13)).toBe(0);
    const retained = scenario === '接续' || cold;
    expect(next.sent).toEqual(retained ? [4, 5, 6, 7, 8, 9, 10, 11, 12, 13] : [13]);
    await self.onmessage({ data: { type: 101 } });
    expect(next.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  },
);

/**
 * 用独立的模拟端口交回尚未到达旧解码器的两包。收包线程必须先暂停，再确认，
 * 合并时使用原接收时刻，不能让已过期的包通过换线程重新获得 200 ms 有效期。
 */
test.each(['接续', '普通降档', '确认抛错'])('原收包线程只接收一次交回语音，%s', async (scenario) => {
  const source = modules.rtp.map((name) => readFileSync('src/sdk/noplugin/rtp/' + name + '.js', 'utf8')).join('\n;\n');
  const self = { onmessage: undefined as unknown as (event: object) => Promise<void> };
  const receive = runInNewContext(source + '\nreceiveMediaPacket', {
    self,
    performance,
    Uint8Array,
    ArrayBuffer,
    console: { log: vi.fn(), error: vi.fn() },
    icpTransportLifecycle: transport,
  });
  const sent: number[] = [];
  const phases: string[] = [];
  /** 模拟真实端口，同步转移当前包。在旧确认失败时不能让异常逃逸到 WebSocket 的错误退出入口。 */
  function channel() {
    return {
      onmessage: null as null | ((event: { data: object }) => void),
      start: vi.fn(),
      close: vi.fn(),
      postMessage(
        message: { type: number; phase?: string; data: ArrayBuffer; receivedAtMs?: number },
        transfer: ArrayBuffer[],
      ) {
        if (message.type === 133) {
          phases.push(message.phase!);
          if (scenario === '确认抛错') throw new Error('已撤销');
          return;
        }
        expect(message.type).toBe(110);
        expect(message.receivedAtMs).toBeLessThanOrEqual(performance.timeOrigin + performance.now());
        sent.push(new Uint8Array(structuredClone(message.data, { transfer }))[12]!);
      },
    };
  }
  /** 固定 13 字节，末字节仅标记顺序。 */
  function sound(id: number, type = 8) {
    const bytes = new Uint8Array(13);
    bytes.set([128, type]);
    bytes[12] = id;
    return bytes.buffer;
  }
  const old = channel();
  const next = channel();
  await self.onmessage({ data: { type: 3, port: old } });
  const notify = old.onmessage!;
  notify({ data: { type: 11 } });
  receive({ data: sound(1) });
  vi.advanceTimersByTime(250);
  const now = performance.timeOrigin + performance.now();
  notify({ data: { type: 133, phase: 'pause' } });
  notify({ data: { type: 133, phase: 'pause' } });
  receive({ data: sound(5) });
  expect(sent).toEqual([1]);
  const packets = [
    { bytes: sound(2), receivedMs: now - 195 },
    { bytes: sound(3, 128), receivedMs: now - 35 },
    { bytes: sound(4, 114), receivedMs: now - 15 },
    { bytes: sound(9, 102), receivedMs: now },
    { bytes: sound(10), receivedMs: now + 10 },
    { bytes: new ArrayBuffer(1501), receivedMs: now },
  ];
  for (let i = 0; i < 2; i++) notify({ data: { type: 133, phase: 'return', packets } });
  expect(phases).toEqual(['paused', 'stored']);
  vi.advanceTimersByTime(10);
  receive({ data: sound(6) });
  await self.onmessage({ data: { type: 3, port: next, resumeAudio: scenario !== '普通降档' } });
  receive({ data: sound(7) });
  notify({ data: { type: 133, phase: 'return', packets } });
  next.onmessage!({ data: { type: 11 } });
  receive({ data: sound(8) });
  expect(sent).toEqual(scenario === '普通降档' ? [1, 7, 8] : [1, 3, 4, 5, 6, 7, 8]);
  await self.onmessage({ data: { type: 101 } });
  expect(vi.getTimerCount()).toBe(0);
});

/** 首次收到 11 时先补送语音。宿主可能拒收某个 110，或在包装的 postMessage 里同步换到下一代。 */
test.each(['音频投递失败', '音频中换代', '视频中换代'])('补送时%s，只交付当前端口持有的数据', async (scenario) => {
  const source = modules.rtp.map((name) => readFileSync('src/sdk/noplugin/rtp/' + name + '.js', 'utf8')).join('\n;\n');
  const self = { onmessage: undefined as unknown as (event: object) => Promise<void> };
  const receive = runInNewContext(source + '\nreceiveMediaPacket', {
    self,
    performance,
    Uint8Array,
    ArrayBuffer,
    console: { log: vi.fn(), error: vi.fn() },
    icpTransportLifecycle: transport,
  });
  const delivered: number[] = [];
  const next = {
    onmessage: null as null | ((event: { data: object }) => void),
    start: vi.fn(),
    close: vi.fn(),
    postMessage: vi.fn(),
  };
  const old = {
    ...next,
    postMessage({ data }: { data: ArrayBuffer }, transfer: ArrayBuffer[]) {
      const id = new Uint8Array(data)[12]!;
      if (scenario === '音频投递失败' && id === 1) throw new Error('首包拒收');
      if ((scenario === '音频中换代' && id === 1) || (scenario === '视频中换代' && id === 3)) {
        void self.onmessage({ data: { type: 3, port: next } });
      }
      structuredClone(data, { transfer });
      delivered.push(id);
    },
  };
  await self.onmessage({ data: { type: 3, port: old } });
  // 1、2 是启动期语音，3、4 是同一张图的两片。末包投递前一律复核代次。
  for (const id of [1, 2, 3, 4]) {
    const bytes = packet(900, id === 4);
    if (id < 3) bytes[1] = 8;
    bytes[12] = id;
    receive({ data: bytes.buffer });
  }
  old.onmessage!({ data: { type: 11 } });
  vi.runAllTimers();
  expect(next.postMessage).not.toHaveBeenCalled();
  const expected = { 音频投递失败: [2, 3, 4], 音频中换代: [1], 视频中换代: [1, 2, 3] };
  expect(delivered).toEqual(expected[scenario as keyof typeof expected]);
  await self.onmessage({ data: { type: 101 } });
  expect(vi.getTimerCount()).toBe(0);
});

/** 已转移的 ArrayBuffer 不能再构造视图。忽略这条坏数据仍须保留本端新收到的声音。 */
test('交回的语音已被转移时不丢本端新包', () => {
  const audio = new StartingAudio();
  const bytes = packet(10).buffer;
  structuredClone(bytes, { transfer: [bytes] });
  audio.hold(packet(11).buffer, 100);
  audio.prependReturned([{ bytes, receivedMs: 88 }], 110);
  expect(audio.takeFresh(110).map(({ bytes }) => videoTimestamp(new Uint8Array(bytes)))).toEqual([11]);
});

/** 交回和暂停后新收两批合计仍按十包限制，超过协议预算的交回列表不应挤掉新输入。 */
test('交回包和本端新到包共享一个启动队列上限', () => {
  const queue = new StartingAudio();
  const earlier = Array.from({ length: 10 }, (_, index) => {
    const bytes = packet(index);
    bytes[1] = 8;
    return { bytes: bytes.buffer, receivedMs: index * 10 };
  });
  for (let i = 10; i < 15; i++) queue.hold(packet(i).buffer, i * 10);
  queue.prependReturned(earlier, 150);
  queue.prependReturned([...earlier, ...earlier], 150);
  const fresh = queue.takeFresh(150);
  expect(fresh.map((item) => videoTimestamp(new Uint8Array(item.bytes)))).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  expect(queue.takeFresh(150)).toEqual([]);
});

/** 每帧只携带一次跨 Worker 的绝对单调时刻，第一片即便先等过初始化也保留原到达时刻。 */
test('视频队列首片携带接收时刻，同一帧的后续分片沿用原消息', () => {
  const arrivals: (number | undefined)[] = [];
  const queue = new VideoPackets({
    send(_bytes, _timestamp, receivedAtMs) {
      arrivals.push(receivedAtMs);
    },
    waitKeyFrame: vi.fn(),
  });
  const first = performance.timeOrigin + performance.now();
  queue.write(packet(100));
  vi.advanceTimersByTime(80);
  queue.write(packet(100, true));
  queue.write(packet(200, true));
  queue.resume();
  vi.runAllTimers();
  expect(arrivals).toEqual([first, undefined, first + 80]);
  queue.destroy();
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

/** 按构建分片装配收包线程，用本机套接字桩分开控制握手状态、事件派发和模拟时钟。 */
function handshakeWorker(fault = '') {
  const code = modules.rtp.map((name) => readFileSync('src/sdk/noplugin/rtp/' + name + '.js', 'utf8')).join('\n;\n');
  const info = vi.fn(() => {
    if (fault === '日志') throw new Error('控制台不可用');
  });
  const self = {
    postMessage: vi.fn(),
    close: vi.fn(),
    onmessage: undefined as unknown as (event: object) => Promise<void>,
    onerror: undefined as unknown as (event: object) => Promise<void>,
  };
  const sockets: Socket[] = [];
  class Socket {
    readyState = 0;
    send = vi.fn<(packet: Uint8Array) => void>();
    close = vi.fn();
    onopen!: () => void;
    onerror!: (event: object) => void;
    onclose!: (event: object) => void;
    constructor() {
      sockets.push(this);
    }
  }
  runInNewContext(code, {
    self,
    WebSocket: Socket,
    console: { info, log: vi.fn(), error: vi.fn() },
    setTimeout: fault === '创建计时器' ? undefined : setTimeout,
    clearTimeout: fault === '撤销计时器' ? undefined : clearTimeout,
    icpTransportLifecycle: transport,
  });
  // 视频和音频故意选不同同步源，迟到的 open 仍应按原顺序发送两份首包。
  const websocketParam = {
    cid: '00017',
    type: 'audioAndVideo',
    wssUrl: 'wss://127.0.0.1:1',
    videoSsrc: 5,
    audioSsrc: 9,
  };
  const create = async () => {
    await self.onmessage({ data: { type: 4, websocketParam } });
    return sockets.at(-1)!;
  };
  return { self, create, info, sockets };
}

/** 本地观察只记一次，不能抢发 5、7、8 或关闭原连接。迟到成功仍由原生 open 完整驱动。 */
test.each(['正常', '日志', '创建计时器'])('首次握手等待时保留原连接和首包顺序，%s', async (fault) => {
  const { self, create, info, sockets } = handshakeWorker(fault);
  const socket = await create();
  vi.advanceTimersByTime(9999);
  expect(info).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  if (fault === '创建计时器') expect(info).not.toHaveBeenCalled();
  else
    expect(info).toHaveBeenCalledExactlyOnceWith(
      '[ICP][media-handshake]',
      '{"phase":"connecting","thresholdMs":10000}',
    );
  vi.advanceTimersByTime(30000);
  expect(info).toHaveBeenCalledTimes(fault === '创建计时器' ? 0 : 1);
  expect(vi.getTimerCount()).toBe(0);
  expect(sockets).toHaveLength(1);
  expect(socket.close).not.toHaveBeenCalled();
  expect(socket.send).not.toHaveBeenCalled();
  expect(self.postMessage).not.toHaveBeenCalled();
  socket.readyState = 1;
  socket.onopen();
  expect(self.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 5, cid: '00017', data: {} });
  expect(self.postMessage.mock.invocationCallOrder[0]!).toBeLessThan(socket.send.mock.invocationCallOrder[0]!);
  expect(socket.send.mock.calls.map(([packet]) => packet[11])).toEqual([5, 9]);
});

/** 状态先于 open 事件变化时也不能误报。其余结束路径需要立即撤销观察，不能等计时器自然消耗。 */
test.each(['成功', '状态先行', '报错', '关闭', '主动停止', '线程异常'])('首次握手观察结束，%s', async (reason) => {
  const { self, create, info } = handshakeWorker();
  const socket = await create();
  expect(vi.getTimerCount()).toBe(1);
  if (reason === '状态先行') socket.readyState = 1;
  if (reason === '成功') socket.onopen();
  if (reason === '报错') socket.onerror({ type: 'error' });
  if (reason === '关闭') socket.onclose({ code: 1006 });
  if (reason === '主动停止') await self.onmessage({ data: { type: 101 } });
  if (reason === '线程异常') await self.onerror({ message: '测试' });
  if (reason !== '状态先行') expect(vi.getTimerCount()).toBe(0);
  vi.advanceTimersByTime(10000);
  expect(info).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

/** 即便宿主无法撤销旧任务，旧超时和旧关闭事件都不可消耗重开后的观察。 */
test.each(['正常', '撤销计时器'])('同号重开时只观察当前握手，%s', async (fault) => {
  const { create, info } = handshakeWorker(fault);
  const old = await create();
  vi.advanceTimersByTime(5000);
  await create();
  old.onclose({ code: 1006 });
  vi.advanceTimersByTime(5000);
  expect(info).not.toHaveBeenCalled();
  vi.advanceTimersByTime(5000);
  expect(info).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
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
