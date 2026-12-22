/**
 * 复用区只有 1500 字节，任何时刻都只能由本次 WASM 调用借用。以可观测地址和原生入参模拟堆扩容与重入。
 */
import { expect, test, vi } from 'vitest';
import { createRtpInput } from '@/sdk/noplugin/lifecycle/worker-codec';

/** 相同编号的两个堆从同一数值地址开始分配，防止把地址相等错当作资源相同。 */
function decoderHeap() {
  let next = 32;
  return {
    HEAP8: new Int8Array(8192),
    _malloc: vi.fn((bytes: number) => {
      const pointer = next;
      next += bytes;
      return pointer;
    }),
    _free: vi.fn(),
    _PushVideoRTPPacket: vi.fn<(cid: number, pointer: number, size: number) => void>(),
  };
}

test('专用 RTP 入口只分配一次，扩容后取新视图，换堆、停止和重复停止只归还自己的地址', () => {
  const a = decoderHeap();
  const b = decoderHeap();
  const input = createRtpInput();
  for (const length of [0, 11, 1501]) input.push(a, 21, new Uint8Array(length));
  expect(a._malloc).not.toHaveBeenCalled();
  input.push(a, 21, new Uint8Array(1500).fill(9));
  const old = a.HEAP8;
  a.HEAP8 = new Int8Array(16384);
  input.push(a, 21, new Uint8Array(20).fill(17).subarray(6));
  expect(old[32]).toBe(9);
  expect(a.HEAP8[32]).toBe(17);
  expect(a.HEAP8[46]).toBe(0);
  expect(a._malloc).toHaveBeenCalledExactlyOnceWith(1500);
  expect(a._PushVideoRTPPacket.mock.calls).toEqual([
    [21, 32, 1500],
    [21, 32, 14],
  ]);
  input.push(b, 21, new Uint8Array(172));
  expect(a._free).toHaveBeenCalledExactlyOnceWith(32);
  expect(b._free).not.toHaveBeenCalled();
  input.release();
  input.release();
  expect(b._free).toHaveBeenCalledExactlyOnceWith(32);
});

test('嵌套送包后挂断并立即换堆，临时区独立，旧地址要等最外层原生调用抛错后才归还', () => {
  const a = decoderHeap();
  const b = decoderHeap();
  const input = createRtpInput();
  a._PushVideoRTPPacket.mockImplementationOnce((_cid, address) => {
    input.push(a, 22, new Uint8Array(14).fill(8));
    expect(a.HEAP8[address]).toBe(3);
    expect(a._free).toHaveBeenCalledExactlyOnceWith(1532);
    input.release();
    input.push(b, 21, new Uint8Array(13));
    expect(a._free).not.toHaveBeenCalledWith(address);
    throw new Error('模拟退出');
  });
  expect(() => input.push(a, 21, new Uint8Array(15).fill(3))).toThrow('模拟退出');
  expect(a._free.mock.calls).toEqual([[1532], [32]]);
  expect(b._free).not.toHaveBeenCalled();
  input.release();
  expect(b._free).toHaveBeenCalledExactlyOnceWith(32);
});

test('首次申请失败不写零地址，单次原生失败仍释放借用权，下一包复用同一地址', () => {
  const heap = decoderHeap();
  const input = createRtpInput();
  heap._malloc.mockReturnValueOnce(0);
  const send = () => input.push(heap, 21, new Uint8Array(13).fill(7));
  expect(send).toThrow('缓冲申请失败');
  expect(heap.HEAP8[0]).toBe(0);
  heap._PushVideoRTPPacket.mockImplementationOnce(() => {
    throw new Error('坏包');
  });
  expect(send).toThrow('坏包');
  send();
  expect(heap._malloc).toHaveBeenCalledTimes(2);
  expect(heap._PushVideoRTPPacket.mock.calls).toEqual([
    [21, 32, 13],
    [21, 32, 13],
  ]);
  input.release();
  expect(heap._free).toHaveBeenCalledExactlyOnceWith(32);
});
