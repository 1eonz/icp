/**
 * 用正式解码入口和可控的双线程单调时钟复现视频跳帧。模拟的原生函数只记录送达原始包，
 * 不代表解码帧率或现场性能。g_afterDecodeTimestamp 按同步软解回调推进，与网络接收时刻独立。
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test, vi } from 'vitest';
import * as lifecycle from '@/sdk/noplugin/lifecycle/decoder';

type Codec = 102 | 104;

/** 模拟两只 Worker 有不同时间原点。每次送包走同一个 110 端口入口，音频单独计数。 */
function makeStream(pt: Codec) {
  const origin = 1700000001234;
  let now = 100;
  const frames: number[] = [];
  const sound: number[] = [];
  const port: { onmessage?: (event: { data: object }) => void; start: () => void } = { start() {} };
  const heap = new Int8Array(4096);
  const scope = {
    Uint8Array,
    ArrayBuffer,
    icpDecoderLifecycle: lifecycle,
    console: { log: vi.fn(), warn: vi.fn(), info: vi.fn(), error: vi.fn() },
    performance: { now: () => now, timeOrigin: origin },
    getCurrentDate: () => '',
    pthreadPendingCount: () => 0,
    pushAudioRtpToWasm: (packet: Uint8Array) => sound.push(packet[12]!),
    ACTION_MSG_TYPE: { DATA_TYPE: { RECV_RTP_DATA: 110, DECODE_WAIT_KEY_FRAME: 127 } },
    pt,
    port,
    native: {
      HEAP8: heap,
      _malloc: () => 32,
      _free: () => {},
      _PushVideoRTPPacket(_cid: number, address: number) {
        const input = new Uint8Array(heap.buffer, address, 16);
        frames.push(input[15]!);
        return lifecycle.videoTimestamp(input);
      },
    },
  };
  const source = ['state', 'statistics', 'backlog', 'input']
    .map((file) => readFileSync('src/sdk/noplugin/decoder/' + file + '.js', 'utf8'))
    .join('\n;\n')
    .replace(/^(export \{\};|import [^\n]*;).*$/gm, '');
  const read = runInNewContext(
    source +
      `
    let workerPort=null;
    g_videoPtType=pt;
    g_rtpDecoderIsInit=true;
    wasmInstance=native;
    const push=native._PushVideoRTPPacket;
    native._PushVideoRTPPacket=(...args)=>{g_afterDecodeTimestamp=push(...args);};
    attachRtpInput(port);
    () => ({skips:g_realtimeSkipCount,waiting:g_realtimeSkipToKey,passed:g_realtimePassKeyFrame})
  `,
    scope,
  );
  /**
   * 本次到达相对上一包的毫秒增量与发送端 RTP 步进无关。省略 receivedAtMs 时等效于直接接旧端口。
   * tag 只用于观察原始包顺序，未编码成真实视频。RTP 头、分片起止和 32 位时标按网络序构造。
   */
  function send(
    timestamp: number,
    units: number[],
    tag: number,
    deltaMs = 40,
    ageMs: number | null = 1,
    marker = true,
  ) {
    now += deltaMs;
    const bytes = new Uint8Array(16);
    bytes.set([128, pt | (marker ? 128 : 0)]);
    new DataView(bytes.buffer).setUint32(4, timestamp);
    bytes.set(units, 12);
    bytes[15] = tag;
    port.onmessage!({
      data: { type: 110, data: bytes.buffer, receivedAtMs: ageMs === null ? undefined : origin + now - ageMs },
    });
  }
  function audio() {
    const bytes = new Uint8Array(16);
    bytes.set([128, 8]);
    bytes[12] = 253;
    port.onmessage!({ data: { type: 110, data: bytes.buffer } });
  }
  return { send, audio, frames, sound, read };
}

const pictures = {
  102: { key: [0x65], predicted: [0x41], parameter: [0x67], head: [0x7c, 0x85], tail: [0x7c, 0x45] },
  104: { key: [38, 1], predicted: [2, 1], parameter: [64, 1], head: [98, 1, 0x94], tail: [98, 1, 0x54] },
};

/** 25 FPS 下固定 3000 的时钟步幅每秒只走 833.33 ms。该差值既不是线程排队也不是播放延迟。 */
test.each([
  [102, 3000, 50],
  [104, 3600, 1000],
  [104, 3000, 1000],
  [102, 3600, 1000],
] as const)('PT %i 步进 %i 关键帧间隔 %i，稳定三十秒无误跳，旧端口结果一致', (pt, ticks, interval) => {
  for (const age of [1, null]) {
    const stream = makeStream(pt);
    const { key, predicted } = pictures[pt];
    for (let i = 0; i < 750; i++) stream.send(i * ticks, i % interval === 0 ? key : predicted, i, 40, age);
    expect(stream.frames.length).toBe(750);
    expect(stream.read()).toEqual({ skips: 0, waiting: false, passed: false });
  }
});

test.each([102, 104] as const)('PT %i 跨时标回绕、低帧率、暂停和回拨，休眠后抵达的新鲜画面仍交给解码器', (pt) => {
  const stream = makeStream(pt);
  const { key, predicted } = pictures[pt];
  stream.send(0xfffff1f0, key, 1);
  stream.send(0, predicted, 2);
  stream.send(3600, predicted, 3, 6400);
  stream.send(123, predicted, 4, 1000);
  stream.send(90000, predicted, 5, 1000);
  stream.send(90000 * 100, predicted, 6, 40);
  stream.send(90000 * 100 + 3600, predicted, 7, 40);
  expect(stream.frames).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(stream.read().skips).toBe(0);
});

test.each([102, 104] as const)('PT %i 排队超过 1.5 秒按整帧丢弃，参数集放行但要等独立画面恢复，音频不等待', (pt) => {
  const stream = makeStream(pt);
  const { key, predicted, parameter, head, tail } = pictures[pt];
  stream.send(0, key, 1);
  stream.send(3600, predicted, 2, 40, 1501, false);
  stream.send(3600, predicted, 3, 1, null);
  stream.audio();
  stream.send(7200, parameter, 4);
  stream.send(10800, predicted, 5);
  expect(stream.read().waiting).toBe(true);
  stream.send(14400, head, 6, 40, 10, false);
  stream.send(14400, tail, 7, 1, null);
  stream.send(18000, predicted, 8);
  expect(stream.frames).toEqual([1, 4, 6, 7, 8]);
  expect(stream.sound).toEqual([253]);
  expect(stream.read()).toEqual({ skips: 3, waiting: false, passed: false });
});

/** 已丢首片后，即使线程在尾片到达前暂停，也只能从下一张图恢复。用包标签直接核对送入 WASM 的内容。 */
test.each([102, 104] as const)('PT %i 等待恰满五秒仍跳过预测帧，跨过期限的同帧尾片不能单独入堆', (pt) => {
  const stream = makeStream(pt);
  const { key, predicted } = pictures[pt];
  stream.send(0, key, 1);
  stream.send(3600, predicted, 2, 40, 1501);
  // 分片单元的开始位和结束位分别放在两包中。两种编码都使用预测图像类型 1。
  stream.send(7200, pt === 102 ? [0x7c, 0x81] : [98, 1, 0x81], 3, 5000, 1, false);
  expect(stream.read().waiting).toBe(true);
  stream.audio();
  stream.send(7200, pt === 102 ? [0x7c, 0x41] : [98, 1, 0x41], 4, 1, null);
  stream.send(10800, predicted, 5);
  expect(stream.frames).toEqual([1, 5]);
  expect(stream.sound).toEqual([253]);
  expect(stream.read()).toEqual({ skips: 3, waiting: false, passed: false });
});

test.each([102, 104] as const)('PT %i 同一帧排到一半慢下来不能从中间截断，参考缺失超时仍按旧时限退出', (pt) => {
  const stream = makeStream(pt);
  const { key, predicted } = pictures[pt];
  stream.send(0, key, 1);
  stream.send(3600, predicted, 2, 40, 1, false);
  stream.send(3600, predicted, 3, 2000, null);
  stream.send(7200, predicted, 4, 40, 1800);
  stream.send(10800, predicted, 5, 4999, 20);
  stream.send(14400, predicted, 6, 2, 20);
  expect(stream.frames).toEqual([1, 2, 3, 6]);
  expect(stream.read().waiting).toBe(false);
});
