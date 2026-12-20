/**
 * 只测页端资源所有权。转换器、WASM 和预览使用可追踪替身，真实编码与 RTP 头由浏览器套件核验。
 */
import { expect, test, vi } from 'vitest';
import { createCameraStreams } from '@/sdk/bridge/camera-stream';
import { withCameraStreams } from '../../build/camera-stream';

type Owner = Parameters<ReturnType<typeof createCameraStreams>['begin']>[0];

/** 提供当前测试会碰到的采集字段，不模拟设备权限和第三方 DOM。 */
function owner(): Owner {
  return {
    mediaStream: null,
    inputVideoStream: null,
    videoElement: null,
    fallbackVideoEl: null,
    fallbackCanvas: null,
    _stopCanvasFallbackCapture: vi.fn(),
  };
}

/** 模拟回收编号后仍然可调用旧函数的 Emscripten 表。不同模块可以分配相同的整数。 */
function callbacks() {
  const entries: ((address: number, bytes: number) => void)[] = [];
  return {
    entries,
    addFunction(fn: (address: number, bytes: number) => void, signature: string) {
      expect(signature).toBe('vii');
      return entries.push(fn);
    },
    removeFunction: vi.fn(),
  };
}

test('换流只关旧编码器，旧管道退出和重复挂断均不能干扰新写端', () => {
  const camera = createCameraStreams();
  const capture = owner();
  const gates: { enabled: boolean }[] = [];
  camera.sinks(capture, (gate) => gates.push(gate));
  const first = camera.begin(capture);
  const oldClose = vi.fn();
  first.encoder = { state: 'configured', close: oldClose } as unknown as VideoEncoder;
  const next = camera.begin(capture);
  const close = vi.fn();
  next.encoder = { state: 'configured', close } as unknown as VideoEncoder;
  camera.finish(capture, first);
  expect(camera.current(capture)).toBe(next);
  expect(gates).toEqual([{ enabled: false }, { enabled: true }]);
  expect(oldClose).toHaveBeenCalledOnce();
  expect(close).not.toHaveBeenCalled();
  camera.closeEncoder(next);
  camera.release(capture);
  camera.release(capture);
  expect(close).toHaveBeenCalledOnce();
  expect(gates.every((gate) => !gate.enabled)).toBe(true);
});

test('已解绑的旧表项不能回调，换模块后必须把编号交还原模块', () => {
  const camera = createCameraStreams();
  const capture = owner();
  const old = callbacks();
  const next = callbacks();
  const send = vi.fn();
  const alternate = vi.fn();
  camera.bind(capture, old, send);
  old.entries[0]!(15, 20);
  camera.bind(capture, next, alternate);
  old.entries[0]!(13, 18);
  expect(old.removeFunction).toHaveBeenCalledExactlyOnceWith(1);
  expect(send).toHaveBeenCalledExactlyOnceWith(15, 20);
  const input = camera.begin(capture);
  const receive = vi.fn(() => camera.release(capture));
  camera.attach(input, next, receive);
  next.entries[0]!(72, 3);
  next.entries[1]!(11, 18);
  // 上级可在同步回调中挂断。回到同帧剩余分片时，原编号已经不能再转发。
  next.entries[1]!(22, 18);
  next.entries[0]!(43, 3);
  camera.release(capture);
  expect(receive).toHaveBeenCalledOnce();
  expect(alternate).toHaveBeenCalledExactlyOnceWith(72, 3);
  expect(next.removeFunction.mock.calls).toEqual([[2], [1]]);
  expect(() => camera.attach(input, next, send)).toThrow('已停止');
});

test('能力探测前取消未锁定的流，已锁定的读取只能在替换时中断，异常不影响其它资源', () => {
  const camera = createCameraStreams();
  const capture = owner();
  camera.sinks(capture, () => {});
  const first = camera.begin(capture);
  const cancel = vi.fn().mockRejectedValue(new Error('流已结束'));
  capture.inputVideoStream = { locked: false, cancel } as unknown as ReadableStream;
  first.encoder = {
    state: 'configured',
    close: () => {
      throw new Error('设备已释放');
    },
  } as unknown as VideoEncoder;
  const second = camera.begin(capture);
  expect(cancel).toHaveBeenCalledOnce();
  capture.inputVideoStream = { locked: true, cancel } as unknown as ReadableStream;
  const third = camera.begin(capture);
  expect(second.abort?.signal.aborted).toBe(true);
  capture.inputVideoStream = { locked: true, cancel } as unknown as ReadableStream;
  camera.release(capture);
  expect(third.abort?.signal.aborted).toBe(false);
  expect(cancel).toHaveBeenCalledOnce();
  expect(capture.inputVideoStream).toBeNull();
});

test('单独关闭画布时继续保留基础回调，设备结束可转入原静默保活', () => {
  const camera = createCameraStreams();
  const capture = owner();
  const module = callbacks();
  const notify = vi.fn();
  camera.bind(capture, module, notify);
  const input = camera.begin(capture, true);
  camera.attach(input, module, notify);
  capture.fallbackVideoEl = { srcObject: {} } as HTMLVideoElement;
  capture.fallbackCanvas = { width: 320, height: 180 } as HTMLCanvasElement;
  camera.clearCanvas(capture);
  expect(capture.fallbackVideoEl.srcObject).toBeNull();
  expect(capture.fallbackCanvas).toMatchObject({ width: 0, height: 0 });
  module.entries[0]!(19, 42);
  module.entries[1]!(22, 31);
  expect(notify).toHaveBeenCalledExactlyOnceWith(19, 42);
  expect(input.active).toBe(false);
  expect(module.removeFunction.mock.calls).toEqual([[2]]);
  camera.release(capture);
  expect(module.removeFunction.mock.calls).toEqual([[2], [1]]);
});

test('上行写入分配后的新堆，正常、复制失败和编码失败均准确归还，空指针不写入', () => {
  const camera = createCameraStreams();
  const bytes = new Uint8Array([10, 128, 252]);
  const module = {
    HEAP8: new Int8Array(0),
    _malloc: vi.fn(() => {
      module.HEAP8 = new Int8Array(8);
      return 4;
    }),
    _free: vi.fn(),
    _YUVToRTP: vi.fn(),
  };
  camera.encode(module, bytes, 10001);
  expect(module._YUVToRTP).toHaveBeenCalledExactlyOnceWith(4, 3, 10001);
  expect(new Uint8Array(module.HEAP8.buffer).slice(4, 7)).toEqual(bytes);
  module._YUVToRTP.mockImplementationOnce(() => {
    throw new Error('回调异常');
  });
  expect(() => camera.encode(module, bytes, 1)).toThrow('回调异常');
  module._malloc.mockReturnValueOnce(7);
  expect(() => camera.encode(module, bytes, 2)).toThrow(RangeError);
  module._malloc.mockReturnValueOnce(0);
  expect(() => camera.encode(module, bytes, 3)).toThrow('分配失败');
  expect(module._free.mock.calls).toEqual([[4], [4], [7]]);
});

test('拒绝缺少类边界、缺少采集锚点或重复装配的播放器', () => {
  expect(() => withCameraStreams('')).toThrow('边界');
  const body = 'const e=class e{constructor({lang:0}){}};uA=new WeakSet,Cg=async function(){}';
  expect(() => withCameraStreams(body)).toThrow('位置不唯一');
  expect(() => withCameraStreams('icpCamera;' + body)).toThrow('边界');
});
