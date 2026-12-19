/** 页端共享函数表的故障注入。真实模块的 PCM 字节、同号重开与挂断另由独立 SDK 浏览器测试覆盖。 */
import { expect, test, vi } from 'vitest';
import { createDecoderCallbacks } from '@/sdk/bridge/decoder-callbacks';

/** 两个模块可使用相同编号，验证映射按实例隔离。零号也必须视为已登记。 */
function decoder() {
  const table: ((...args: number[]) => void)[] = [];
  const addFunction = vi.fn((callback: (...args: number[]) => void, signature: string) => {
    expect(callback.length).toBe(signature.length - 1);
    return table.push(callback) - 1;
  });
  return { table, addFunction, _InitDecoder: vi.fn() };
}

/** 每一通都拥有自己的回调与编号快照，用不同模式核对恢复时重新初始化的参数。 */
function player(decodeMode: number) {
  return {
    decodeMode,
    _callbackPtrs: undefined as { video: number; audio: number; demux: number } | undefined,
    handleAudioData: vi.fn(),
    handleYUVData: vi.fn(),
    handleDemuxData: vi.fn(),
  };
}

test('同一模块只登记三个入口，连续恢复不省略初始化，释放过期实例不影响新路', () => {
  const callbacks = createDecoderCallbacks();
  const wasm = decoder();
  const first = player(1);
  const next = player(2);
  callbacks.activate(wasm, first);
  callbacks.activate(wasm, next);
  callbacks.release(wasm, first);
  wasm.table[0]!(1, 2, 3, 4, 5, 6);
  wasm.table[1]!(7, 8, 9);
  wasm.table[2]!(10, 11, 12, 13);
  expect(next.handleYUVData).toHaveBeenCalledWith(1, 2, 3, 4, 5, 6);
  expect(next.handleAudioData).toHaveBeenCalledWith(7, 8, 9);
  expect(next.handleDemuxData).toHaveBeenCalledWith(10, 11, 12, 13);
  expect(first._callbackPtrs).not.toBe(next._callbackPtrs);
  callbacks.activate(wasm, first);
  callbacks.release(wasm, next);
  wasm.table[1]!(14, 15, 16);
  expect(first.handleAudioData.mock.calls).toEqual([[14, 15, 16]]);
  expect(wasm.addFunction.mock.calls.map(([, signature]) => signature)).toEqual(['viiiiii', 'viii', 'viiii']);
  expect(wasm._InitDecoder.mock.calls).toEqual([
    [1, 0, 1, 2],
    [2, 0, 1, 2],
    [1, 0, 1, 2],
  ]);
});

test('登记中途出错只补缺少的入口，初始化失败不夺走原消费者', () => {
  const callbacks = createDecoderCallbacks();
  const wasm = decoder();
  const first = player(1);
  wasm.addFunction
    .mockImplementationOnce((callback) => wasm.table.push(callback) - 1)
    .mockImplementationOnce(() => {
      throw new Error('登记失败');
    });
  expect(() => callbacks.activate(wasm, first)).toThrow('登记失败');
  expect(wasm._InitDecoder).not.toHaveBeenCalled();
  callbacks.activate(wasm, first);
  expect(wasm.addFunction).toHaveBeenCalledTimes(4);
  wasm._InitDecoder.mockImplementationOnce(() => {
    throw new Error('初始化失败');
  });
  expect(() => callbacks.activate(wasm, player(2))).toThrow('初始化失败');
  wasm.table[1]!(7, 8, 9);
  expect(first.handleAudioData).toHaveBeenCalledWith(7, 8, 9);
});

test('透传中同步换代和抛错不改变后续路由，另一模块独立运行，空闲后所有入口失效', () => {
  const callbacks = createDecoderCallbacks();
  const wasm = decoder();
  const other = decoder();
  const first = player(1);
  const next = player(2);
  const peer = player(1);
  callbacks.activate(wasm, first);
  callbacks.activate(other, peer);
  first.handleAudioData.mockImplementationOnce(() => {
    callbacks.activate(wasm, next);
    callbacks.release(wasm, first);
    throw new Error('透传失败');
  });
  expect(() => wasm.table[1]!(1, 2, 3)).toThrow('透传失败');
  wasm.table[1]!(4, 5, 6);
  callbacks.release(null, next);
  callbacks.release(wasm, next);
  callbacks.release(wasm, next);
  for (const callback of wasm.table) callback(7, 8, 9, 10, 11, 12);
  expect(next.handleAudioData.mock.calls).toEqual([[4, 5, 6]]);
  expect(next.handleYUVData).not.toHaveBeenCalled();
  expect(next.handleDemuxData).not.toHaveBeenCalled();
  other.table[1]!(7, 8, 9);
  expect(peer.handleAudioData.mock.calls).toEqual([[7, 8, 9]]);
});
