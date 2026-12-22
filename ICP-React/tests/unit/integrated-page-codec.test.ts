/**
 * 第一阶段页端共享编解码器的生命周期。用独立的假堆和真实最小 WASM 模块覆盖极端时序，
 * 真实 G.711、AMR、H.264、帧内容和原生分配另由浏览器回环核验。
 */
import { expect, test, vi } from 'vitest';
import { createPageCodecs } from '@/sdk/noplugin/lifecycle/page-codec';
import { instantiatePageCodec } from '@/sdk/noplugin/lifecycle/instantiate-page';

/** 每个假堆从同一编号起步，特意让不同堆上的地址相撞，模拟停止后立即重用编号。 */
function heap() {
  const order: string[] = [];
  const registered = new Map<number, (...values: number[]) => void>();
  const retire = vi.fn(() => 1);
  const initialize = vi.fn();
  const stop = vi.fn();
  const wasm = {
    addFunction(fn: (...values: number[]) => void) {
      const id = registered.size + 1;
      registered.set(id, fn);
      return id;
    },
    removeFunction(id: number) {
      order.push('移除' + id);
      registered.delete(id);
    },
    _InitDecoder: initialize,
    _StopRTPParse: stop,
    _RetirePageDecoder: retire,
    _RetireCameraEncoder(id: number) {
      order.push('注销' + id);
      return 1;
    },
    _PushVideoRTPPacket() {
      registered.get(2)?.(33, 320, 160);
      order.push('解码返回');
    },
    _YUVToRTP() {
      registered.get(1)?.(8, 80);
      registered.get(1)?.(90, 64);
      order.push('编码返回');
    },
    _PushAvcStream: vi.fn(),
    _EncodePcm: vi.fn(),
  };
  return { wasm, order, registered, retire, initialize, stop };
}

/** 三种回调与原 SDK 的同步时机一致，只有当前消费者可以接收。 */
function open(rtpCID: string | number) {
  return {
    rtpCID,
    stopStatus: false,
    decodeMode: 1,
    handleAudioData: vi.fn(),
    handleDemuxData: vi.fn(),
    handleYUVData: vi.fn(),
  };
}

test('同一堆复用三只编号，恢复同一堆的上一位，两个堆最后退出分别释放一次', () => {
  const api = createPageCodecs();
  const a = heap();
  const b = heap();
  const first = open(1);
  const second = open(2);
  const third = open(1);
  for (const { wasm } of [a, b]) {
    const ready = Promise.resolve(wasm);
    api.prepare(wasm, ready);
    api.prepare(wasm, ready);
    expect(wasm).toHaveProperty('ready', ready);
    expect(wasm).not.toHaveProperty('_RetirePageDecoder');
    expect(wasm).not.toHaveProperty('_RetireCameraEncoder');
  }
  api.activate(a.wasm, first);
  api.activate(a.wasm, second);
  api.activate(b.wasm, third);
  api.release(a.wasm, second);
  expect(a.initialize).toHaveBeenCalledTimes(3);
  expect(a.retire).not.toHaveBeenCalled();
  expect(a.registered.size).toBe(3);
  a.wasm._PushVideoRTPPacket();
  expect(first.handleAudioData).toHaveBeenCalledExactlyOnceWith(33, 320, 160);
  expect(second.handleAudioData).not.toHaveBeenCalled();
  expect(third.handleAudioData).not.toHaveBeenCalled();
  api.release(a.wasm, first);
  api.release(a.wasm, first);
  expect(a.retire).toHaveBeenCalledOnce();
  expect(b.retire).not.toHaveBeenCalled();
  b.wasm._PushVideoRTPPacket();
  expect(third.handleAudioData).toHaveBeenCalledOnce();
  api.release(b.wasm, third);
  expect(b.retire).toHaveBeenCalledOnce();
});

test('在挂断回调里重开相同 cid，先清旧尾包，旧停止不能误删后来者的队列', () => {
  const api = createPageCodecs();
  const a = heap();
  api.prepare(a.wasm, Promise.resolve(a.wasm));
  const first = open('27');
  const next = open(27);
  api.recordPacket(a.wasm, first);
  api.recordPacket(a.wasm, first);
  first.stopStatus = true;
  api.recordPacket(a.wasm, next);
  expect(a.stop).toHaveBeenCalledExactlyOnceWith(27);
  expect(api.takeQueue(a.wasm, first, false)).toBe(false);
  expect(api.takeQueue(a.wasm, next, true)).toBe(true);
  expect(api.takeQueue(a.wasm, next, true)).toBe(false);
});

test('恢复失败和业务回调抛错都不让旧上下文悬挂，后续打开仍可正常解码', () => {
  const api = createPageCodecs();
  const a = heap();
  api.prepare(a.wasm, Promise.resolve(a.wasm));
  const first = open(13);
  const second = open(14);
  api.activate(a.wasm, first);
  api.activate(a.wasm, second);
  const error = new Error('上级同步中断');
  second.handleAudioData.mockImplementation(() => {
    throw error;
  });
  expect(() => a.wasm._PushVideoRTPPacket()).toThrow(error);
  expect(a.order).toEqual(['解码返回']);
  a.initialize.mockImplementationOnce(() => {
    throw new Error('无法恢复');
  });
  expect(() => api.release(a.wasm, second)).toThrow('无法恢复');
  expect(a.retire).toHaveBeenCalledOnce();
  a.registered.get(2)!(33, 320, 160);
  expect(first.handleAudioData).not.toHaveBeenCalled();
  expect(second.handleAudioData).toHaveBeenCalledOnce();
  api.activate(a.wasm, first);
  a.wasm._PushVideoRTPPacket();
  expect(first.handleAudioData).toHaveBeenCalledOnce();
  api.release(a.wasm, first);
  expect(a.retire).toHaveBeenCalledTimes(2);
});

test('上行首片同步挂断并复用编号，余片不会进入下一代，先注销编码器再归还编号', () => {
  const api = createPageCodecs();
  const a = heap();
  api.prepare(a.wasm, Promise.resolve(a.wasm));
  const table = api.captureTable(a.wasm);
  const next = vi.fn();
  const first = vi.fn(() => {
    table.removeFunction!(1);
    expect(table.addFunction(next, 'vii')).toBe(1);
  });
  expect(table.addFunction(first, 'vii')).toBe(1);
  a.wasm._YUVToRTP();
  expect(a.order).toEqual(['注销1', '移除1', '编码返回']);
  expect(first).toHaveBeenCalledExactlyOnceWith(8, 80);
  expect(next).not.toHaveBeenCalled();
  a.wasm._YUVToRTP();
  expect(next).toHaveBeenCalledTimes(2);
});

test('宿主预热的实例不注入函数或新释放语义，原软解停止条件与回调保持可用', () => {
  const api = createPageCodecs();
  const a = heap();
  const player = open(7);
  expect(api.captureTable(a.wasm)).toBe(a.wasm);
  api.activate(a.wasm, player);
  a.wasm._PushVideoRTPPacket();
  api.recordPacket(a.wasm, player);
  expect(api.takeQueue(a.wasm, player, true)).toBe(false);
  expect(api.takeQueue(a.wasm, player, false)).toBe(true);
  api.release(a.wasm, player);
  expect(player.handleAudioData).toHaveBeenCalledOnce();
  expect(a.retire).not.toHaveBeenCalled();
  expect(a.wasm).not.toHaveProperty('ready');
});

test('内联编译不用网络，失败时即使胶水仍在等待也会拒绝本次调用，下一次可重新加载', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('禁止联网'));
  try {
    // 空 WASM 模块只有文件头与版本。真实实例化后才通知胶水，拒绝路径特意让工厂永远等不到成功回调。
    const create: Parameters<typeof instantiatePageCodec<WebAssembly.Instance>>[0] = (options) =>
      new Promise((resolve) => options.instantiateWasm!({}, resolve));
    await expect(instantiatePageCodec(create, 'AAAA')).rejects.toBeInstanceOf(WebAssembly.CompileError);
    const instance = await instantiatePageCodec(create, 'AGFzbQEAAAA=');
    expect(instance).toBeInstanceOf(WebAssembly.Instance);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

/**
 * 使用同一整数 cid 的两个窗口。函数表地址、底层第三个参数和共享堆都相同，
 * 仍须由私有会话号隔离原生状态，由当前送包栈隔离回调。回调挂断和抛错时原生栈必须正常结束。
 */
test('私有会话按播放器分配，原编号不变，停止与同步重开互不影响', () => {
  const codecs = createPageCodecs();
  const a = heap();
  const submit = vi.fn((_owner: number, _mode: number, cid: number, pointer: number, size: number) => {
    a.registered.get(2)!(pointer, size, cid);
    a.order.push('本路送包已返回');
  });
  const release = vi.fn();
  const wasm = { ...a.wasm, _PushPageRTPPacket: submit, _StopPageRTPParse: release };
  codecs.prepare(wasm, Promise.resolve(wasm));
  expect(wasm).not.toHaveProperty('_PushPageRTPPacket');
  expect(wasm).not.toHaveProperty('_StopPageRTPParse');
  const first = open('007');
  const second = open(7);
  const next = open('007');
  codecs.activate(wasm, first);
  codecs.activate(wasm, second);
  const error = new Error('业务回调错误');
  first.handleAudioData.mockImplementationOnce(() => {
    first.stopStatus = true;
    codecs.release(wasm, first);
    codecs.activate(wasm, next);
    codecs.pushPacket(wasm, next, 11, 320);
    throw error;
  });
  expect(() => codecs.pushPacket(wasm, first, 10, 320)).toThrow(error);
  expect(a.order).toEqual(['本路送包已返回', '本路送包已返回']);
  codecs.pushPacket(wasm, second, 12, 320);
  codecs.pushPacket(wasm, next, 13, 320);
  codecs.pushPacket(wasm, first, 14, 320);
  expect(submit.mock.calls).toEqual([
    [1, 1, 7, 10, 320],
    [2, 1, 7, 11, 320],
    [3, 1, 7, 12, 320],
    [2, 1, 7, 13, 320],
  ]);
  expect(first.handleAudioData.mock.calls).toEqual([[10, 320, 7]]);
  expect(second.handleAudioData.mock.calls).toEqual([[12, 320, 7]]);
  expect(next.handleAudioData.mock.calls).toEqual([
    [11, 320, 7],
    [13, 320, 7],
  ]);
  expect(codecs.takeQueue(wasm, next, false)).toBe(false);
  codecs.release(wasm, first);
  codecs.release(wasm, next);
  codecs.release(wasm, second);
  expect(release.mock.calls).toEqual([
    [1, 7],
    [2, 7],
    [3, 7],
  ]);
  expect(a.stop).not.toHaveBeenCalled();
  expect(a.retire).toHaveBeenCalledOnce();
});

/** 外部预热实例仍以原三参、原对象直接调用。不能给它增补或替换私有原生方法。 */
test('宿主预热模块同样按送包路由，未注册的播放器不能借用当前消费者', () => {
  const codecs = createPageCodecs();
  const a = heap();
  const original = a.wasm._PushVideoRTPPacket;
  const first = open(1);
  const second = open(2);
  codecs.activate(a.wasm, first);
  codecs.activate(a.wasm, second);
  codecs.pushPacket(a.wasm, first, 11, 320);
  codecs.pushPacket(a.wasm, second, 12, 320);
  codecs.release(a.wasm, first);
  codecs.pushPacket(a.wasm, first, 13, 320);
  codecs.release(a.wasm, second);
  expect(first.handleAudioData).toHaveBeenCalledOnce();
  expect(second.handleAudioData).toHaveBeenCalledOnce();
  expect(a.wasm._PushVideoRTPPacket).toBe(original);
  expect(a.initialize).toHaveBeenCalledTimes(2);
});
