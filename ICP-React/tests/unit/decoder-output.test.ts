/** 在 Node 中使用真实结构化克隆与缓冲区转移，验证发送所有权、原字段、异常恢复以及装配边界。 */
import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { postDecoderOutput } from '@/sdk/bridge/decoder-output';
import { withDecoderTransfer } from '../../build/decoder-output';

type Packet = Parameters<typeof postDecoderOutput>[0];

/** 模拟 Worker 的同步序列化部分。接收方持有完整视图，发送方成功转移后不得再读原数组。 */
function transport() {
  const received: Packet[] = [];
  const postMessage = vi.fn((value: Packet, transfer?: ArrayBuffer[]) => {
    received.push(structuredClone(value, { transfer }));
  });
  return { received, postMessage };
}

test('独占副本只转移一次，保留 112 和两种 114 的完整字段及原始字节', () => {
  const heap = new Int8Array([-120, 11, 45, -1, 9, 15]);
  for (const shape of ['yuv', 'pcm', 'notify'] as const) {
    const channel = transport();
    const bytes = new Uint8Array(heap);
    const audio = { type: 114, start: bytes, size: 6, pts: 9001 };
    const video = { type: 112, seq: 2, data: bytes, size: 6, pts: 0, width: 2, height: 2 };
    const notify = { ...audio, cid: 9001, format: 'PCM' };
    const packet = { yuv: video, pcm: audio, notify }[shape]!;
    const before = structuredClone(packet);
    postDecoderOutput(packet, heap.buffer, channel);
    expect(channel.postMessage).toHaveBeenCalledOnce();
    expect(bytes.byteLength).toBe(0);
    expect(heap.byteLength).toBe(6);
    expect(channel.received).toStrictEqual([before]);
  }
});

test('WASM 堆、共享内存、局部视图、空数组和声明长度不符都沿用克隆，不会脱离原缓冲', () => {
  const heap = new Uint8Array([9, 8, 7, 6]);
  const other = heap.slice();
  for (const bytes of [
    heap,
    other.subarray(1),
    other.subarray(0, 2),
    new Uint8Array(new SharedArrayBuffer(4)),
    new Uint8Array(),
    other,
  ]) {
    const channel = transport();
    const packet = { size: bytes === other ? 7 : bytes.byteLength, data: bytes };
    postDecoderOutput(packet, heap.buffer, channel);
    expect(channel.postMessage).toHaveBeenCalledWith(packet);
    expect(channel.received[0]).toEqual(packet);
    expect(other.byteLength).toBe(4);
    expect(heap.byteLength).toBe(4);
  }
});

test('只有明确拒绝转移且字节仍有效才重试，部分成功或其它异常不能重发', () => {
  const heap = new ArrayBuffer(8);
  const packet = { size: 2, start: new Uint8Array([9, 6]) };
  const channel = transport();
  const rejection = new DOMException('拒绝转移', 'DataCloneError');
  channel.postMessage.mockImplementationOnce(() => {
    throw rejection;
  });
  postDecoderOutput(packet, heap, channel);
  expect(channel.postMessage).toHaveBeenCalledTimes(2);
  expect(channel.received).toStrictEqual([packet]);
  const failed = vi.fn(() => {
    throw new Error('端口已关闭');
  });
  expect(() => postDecoderOutput(packet, heap, { postMessage: failed })).toThrow('端口已关闭');
  expect(failed).toHaveBeenCalledOnce();
  const detached = vi.fn(() => {
    structuredClone(packet, { transfer: [packet.start.buffer] });
    throw rejection;
  });
  expect(() => postDecoderOutput(packet, heap, { postMessage: detached })).toThrow('拒绝转移');
  expect(detached).toHaveBeenCalledOnce();
});

test('装配仅替换三处，原转移和软解回退不变，副本来源变化或重复装配时拒绝', () => {
  const worker = readFileSync('vendor/sdk/js/worker/video.play.worker.js', 'utf8');
  const result = withDecoderTransfer(worker);
  expect(result.match(/postDecoderOutput\(\{ type:/g)).toHaveLength(3);
  expect(result).toContain('frameDecData: videoFrame, size: 0, cid: g_cid}, [videoFrame]);');
  expect(result).toContain('seq: g_yuvInFlightSeq, data: data, size: data.byteLength');
  expect(() => withDecoderTransfer(result)).toThrow('已经存在');
  // 采集上行与解码下行恰好都有同名局部变量。只破坏 handleAudioData 的来源，核对装配范围。
  const start = worker.indexOf('const handleAudioData =');
  const copy = 'const rawBuffer = new Uint8Array(u8s);';
  const changed = worker.slice(0, start) + worker.slice(start).replace(copy, 'const rawBuffer = u8s;');
  expect(changed).not.toBe(worker);
  expect(() => withDecoderTransfer(changed)).toThrow('独立输出副本');
  expect(result.slice(0, result.indexOf('function postDecoderOutput'))).toContain(copy);
});
