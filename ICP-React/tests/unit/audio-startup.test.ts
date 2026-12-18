/**
 * 只在内存中执行锁定的 .090 RTP 收包线程，控制端口、网络包与 33 ms 视频时钟的先后顺序。
 * 浏览器用例另测真实 WASM。这里核对纯音频绕行、音视频分流、旧端口晚到和提前停止。
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';
import { mediaMessages } from '@/sdk/protocol/media-messages';
import { withStartupPolicy, type StartupPolicy } from '../e2e/audio-startup-fixture';

const types = mediaMessages.DATA_TYPE;
const locked = readFileSync('vendor/sdk/js/worker/rtp.handle.worker.js', 'utf8');
type MediaPacket = { type: number; data: ArrayBuffer; cid?: number };

/** 生成含标记位的固定头。视频各分片共用一个时间戳，只有帧尾标记不参与负载类型判断。 */
function packet(payload: number, seq: number, end = true) {
  const data = new ArrayBuffer(14);
  const view = new DataView(data);
  view.setUint8(0, 128);
  view.setUint8(1, payload | (end ? 128 : 0));
  view.setUint16(2, seq);
  view.setUint32(4, 90000);
  view.setUint32(8, 1234);
  view.setUint16(12, seq);
  return data;
}

/** 模拟对侧端口。保持真实的结构化克隆和缓冲区转移，允许主动重放已排队的旧就绪回调。 */
function port() {
  const received: MediaPacket[] = [];
  return {
    received,
    closed: false,
    onmessage: null as null | ((event: { currentTarget: object; data: { type: number } }) => void),
    // 测试没有后台事件循环，start 由原线程调用，实际响应时点交给 ready 控制。
    start() {},
    close() {
      this.closed = true;
    },
    ready() {
      this.onmessage!({ currentTarget: this, data: { type: types.DECODE_WORKER_INIT_WASM_OVER } });
    },
    postMessage(message: MediaPacket, transfer: ArrayBuffer[]) {
      if (this.closed) throw new Error('向已关闭的解码端口发送');
      received.push(structuredClone(message, { transfer }));
    },
  };
}

/** 每次创建新的线程上下文，计时器只登记不自动执行。绝不连接网关或加载外部脚本。 */
async function start(policy: StartupPolicy, audioOnly = false) {
  let receive: (event: { data: ArrayBuffer }) => void;
  let closed = false;
  const timers = new Set<() => void>();
  const page: MediaPacket[] = [];
  const self = {
    onmessage: null as null | ((event: { data: object }) => Promise<void>),
    postMessage: (message: MediaPacket) => page.push(structuredClone(message)),
  };
  runInNewContext(withStartupPolicy(locked, policy), {
    self,
    WebSocket: class {
      set onmessage(handler: typeof receive) {
        receive = handler;
      }
      close() {
        closed = true;
      }
    },
    console: { log() {}, warn() {}, error() {} },
    setInterval(callback: () => void, ms: number) {
      if (ms !== 33) throw new Error('未审核的视频节拍');
      timers.add(callback);
      return callback;
    },
    clearInterval: (callback: () => void) => timers.delete(callback),
  });
  /** 与浏览器端一致，先装解码端口再建音视频连接。纯音频业务无需解码端口。 */
  async function replace() {
    const channel = port();
    await self.onmessage!({ data: { type: types.INIT_MESSAGE_CHANNEL, port: channel } });
    return channel;
  }
  const first = audioOnly ? undefined : await replace();
  await self.onmessage!({
    data: {
      type: types.CREATE_WEBSOCKET_TO_BDC,
      websocketParam: { cid: 700001, wssUrl: 'wss://mock.invalid/', type: audioOnly ? 'audio' : 'audioAndVideo' },
    },
  });
  return {
    first,
    page,
    timers,
    replace,
    feed: (data: ArrayBuffer) => receive({ data }),
    async stop() {
      await self.onmessage!({ data: { type: types.CMD_STOP } });
      expect(closed).toBe(true);
      expect(timers.size).toBe(0);
    },
  };
}

test('纯音频在三个条件下始终按原 125 直接返回主线程，透传字段与字节不变', async () => {
  for (const policy of ['locked', 'early', 'ready'] as const) {
    const route = await start(policy, true);
    for (const pt of [0, 8, 114]) route.feed(packet(pt, pt + 1));
    expect(route.page).toStrictEqual(
      [0, 8, 114].map((pt) => ({ type: types.ONLY_AUDIO_RTP_PACKET, cid: 700001, data: packet(pt, pt + 1) })),
    );
    await route.stop();
  }
});

test('就绪时交出音频，视频仍要凑够原 120 包再按帧交付，重复就绪不重发', async () => {
  for (const pt of [102, 104]) {
    const route = await start('ready');
    const first = route.first!;
    for (let i = 0; i < 119; i++) {
      route.feed(packet(pt, 100 + i, false));
      if (i === 0) for (const type of [0, 8, 114]) route.feed(packet(type, type + 1));
    }
    // 原分派过滤过短音频与未登记负载。视频按原入口判定，不把本用例当作完整 RTP 合法性检查。
    route.feed(new ArrayBuffer(1));
    route.feed(packet(101, 9));
    expect(first.received).toEqual([]);
    first.ready();
    first.ready();
    for (const tick of route.timers) tick();
    expect(first.received).toStrictEqual(
      [0, 8, 114].map((type) => ({ type: types.RECV_RTP_DATA, data: packet(type, type + 1) })),
    );
    route.feed(packet(pt, 219));
    for (const tick of route.timers) tick();
    expect(first.received.slice(3)).toStrictEqual(
      Array.from({ length: 120 }, (_, i) => ({ type: types.RECV_RTP_DATA, data: packet(pt, 100 + i, i === 119) })),
    );
    expect(route.page).toEqual([]);
    await route.stop();
  }
});

test('换端口后旧 11 不能提前解锁新一代，101 后迟到的就绪不会重新发包或续定时器', async () => {
  const route = await start('ready');
  route.feed(packet(0, 1));
  const old = route.first!;
  const next = await route.replace();
  expect(old.closed).toBe(true);
  expect(route.timers.size).toBe(1);
  route.feed(packet(0, 2));
  old.ready();
  route.feed(packet(0, 3));
  expect(next.received).toEqual([]);
  next.ready();
  expect(next.received).toStrictEqual([2, 3].map((seq) => ({ type: types.RECV_RTP_DATA, data: packet(0, seq) })));
  const stopping = await route.replace();
  route.feed(packet(8, 4));
  await route.stop();
  stopping.ready();
  expect(route.timers.size).toBe(0);
  expect(stopping.closed).toBe(true);
  expect(stopping.received).toEqual([]);
  expect(old.received).toEqual([]);
});
