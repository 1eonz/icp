/**
 * 复编页端的同步转发边界。单测模拟同步多分片、重入和异常，真实二进制的析构与包内容由浏览器验证。
 * 不访问本机编译缓存，未配置 Emscripten 时也能执行。
 */
import { expect, test, vi } from 'vitest';
import { createNativeCamera } from '@/sdk/bridge/native-camera';
import { nativeCameraMode, withNativeCamera } from '../../build/native-camera';
import { sdkRuntime } from '../../build/sdk-runtime';

/** 用同样的三个入口观察调用顺序，返回哨兵值以便确认包装后未改变 JS 的同步返回。 */
function codec(encode: (...args: number[]) => void) {
  const retire = vi.fn((id: number) => Number(id === 7));
  const instance = {
    _RetireCameraEncoder: retire,
    _YUVToRTP: encode,
    _EncodePcm: encode,
    _PushAvcStream: encode,
  };
  return { instance, retire };
}

test('上行错误等待原生函数正常走完再同步抛回，余片不再交付，下一帧恢复', () => {
  const camera = createNativeCamera();
  const order: string[] = [];
  const original = new Error('上级停止收包');
  const send = vi.fn((): void => {
    order.push('交付');
    throw original;
  });
  const { instance } = codec(() => {
    const slot = { module: instance, send };
    camera.forward(slot, 1, 32);
    camera.forward(slot, 2, 24);
    order.push('原生收尾');
    return 12;
  });
  camera.prepare(instance);
  const first = instance._YUVToRTP;
  expect(camera.prepare(instance)).toBe(instance);
  expect(instance._YUVToRTP).toBe(first);
  expect('_RetireCameraEncoder' in instance).toBe(false);
  let caught: unknown;
  try {
    instance._YUVToRTP(24, 3, 2);
  } catch (error) {
    caught = error;
    order.push('调用方捕获');
  }
  expect(caught).toBe(original);
  expect(order).toEqual(['交付', '原生收尾', '调用方捕获']);
  send.mockImplementation(() => {
    order.push('重开');
  });
  expect(instance._PushAvcStream(1, 2, 3)).toBe(12);
  expect(order.slice(3)).toEqual(['重开', '重开', '原生收尾']);
});

test('同步回调里嵌套编码，内层 throw undefined 仍被准确识别且不污染外层', () => {
  const camera = createNativeCamera();
  const received: number[] = [];
  const { instance } = codec((level) => {
    const slot = {
      module: instance,
      send(address: number) {
        received.push(address);
        if (level === 2) throw undefined;
        if (address === 10) {
          try {
            instance._EncodePcm(2);
          } catch (error) {
            expect(error).toBeUndefined();
            received.push(99);
          }
        }
      },
    };
    camera.forward(slot, level * 10, 32);
    camera.forward(slot, level * 10 + 1, 32);
  });
  camera.prepare(instance)._YUVToRTP(1);
  expect(received).toEqual([10, 20, 99, 11]);
});

test('注销只转交已准备的模块，旧模块不被包装，原生失败后同步调用栈恢复', () => {
  const camera = createNativeCamera();
  const { instance, retire } = codec(() => {
    throw new Error('原生失败');
  });
  const old = {};
  const alternate = codec(vi.fn());
  camera.prepare(instance);
  camera.prepare(alternate.instance);
  expect(() => instance._EncodePcm()).toThrow('原生失败');
  const send = () => {
    throw new Error('无编码栈');
  };
  for (const module of [old, instance]) {
    expect(() => camera.forward({ module, send }, 32, 18)).toThrow('无编码栈');
    camera.forward({ module }, 32, 18);
  }
  camera.retire(old, 7);
  camera.retire(instance, 5);
  camera.retire(instance, 7);
  expect(retire.mock.calls).toEqual([[5], [7]]);
  expect(alternate.retire).not.toHaveBeenCalled();
  expect(() => camera.prepare({ ...instance })).toThrow('缺少释放入口');
  const incomplete = { ...codec(vi.fn()).instance, _RetirePageDecoder: vi.fn() };
  expect(() => camera.prepare(incomplete)).toThrow('缺少媒体入口');
  expect(incomplete._RetireCameraEncoder).toBeDefined();
  expect(() => camera.prepare(incomplete)).toThrow('缺少媒体入口');
});

test('原件、逐路画布与上行复编互斥，播放器工厂边界漂移时禁止拼接', async () => {
  expect(nativeCameraMode()).toBeUndefined();
  expect(nativeCameraMode(true)).toBe('camera');
  expect(nativeCameraMode(false, true)).toBe('page');
  expect(() => nativeCameraMode(true, true)).toThrow('分开对照');
  expect(nativeCameraMode(false, false, true)).toBe('page64');
  expect(() => nativeCameraMode(false, true, true)).toThrow('分开对照');
  expect(() => nativeCameraMode(true, false, true)).toThrow('分开对照');
  for (const mode of ['camera', 'page', 'page64'] as const) {
    await expect(sdkRuntime(false, true, false, mode)).rejects.toThrow('--camera');
    await expect(sdkRuntime(false, false, true, mode)).rejects.toThrow('--page-codec');
  }
  expect(() => withNativeCamera('')).toThrow('工厂');
  expect(() => withNativeCamera('var pB=(()=>{var U=import.meta.url;return rI(),I.ready}})();')).toThrow('基线');
});

test('首包内改用另一上行编号，外层 AVC 余片不能被新会话收到', () => {
  const camera = createNativeCamera();
  const received: number[] = [];
  const { instance } = codec((level) => {
    const next = { module: instance, send: (address: number) => received.push(address) };
    if (level === 2) {
      camera.forward(next, 22, 12);
      return;
    }
    const current = {
      module: instance,
      send: (address: number) => {
        received.push(address);
        instance._PushAvcStream(2);
      },
    };
    camera.forward(current, 11, 12);
    camera.forward(next, 33, 12);
  });
  camera.prepare(instance)._PushAvcStream(1);
  expect(received).toEqual([11, 22]);
});

test('下行 PCM 通知内释放并抛错，原生归还后仍向上级同步抛出原对象', () => {
  const camera = createNativeCamera();
  const order: string[] = [];
  const failure = new Error('上级主动停止');
  const module = {
    ...codec(vi.fn()).instance,
    _RetirePageDecoder: () => {
      order.push('释放');
      return 1;
    },
    _PushVideoRTPPacket: () => {
      notify(21, 320, 700);
      notify(22, 320, 700);
      order.push('帧归还');
    },
  };
  const send = (...args: number[]) => {
    order.push(args.join('/'));
    camera.release(module);
    throw failure;
  };
  expect(camera.receiver({}, send)).toBe(send);
  camera.prepare(module);
  expect('_RetirePageDecoder' in module).toBe(false);
  const notify = camera.receiver(module, send);
  let caught: unknown;
  try {
    module._PushVideoRTPPacket();
  } catch (error) {
    caught = error;
    order.push('调用方收到错误');
  }
  expect(caught).toBe(failure);
  expect(order).toEqual(['21/320/700', '释放', '帧归还', '调用方收到错误']);
});
