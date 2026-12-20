/**
 * 仅用于 Playwright 页端复编实验。监听真实内联模块的初始化、销毁返回值和 JS 函数表回收顺序。
 * 不替换二进制、不申请摄像头、不保存采集器或帧。用例关闭后整页销毁，不在测试进程共享模块。
 */
export interface CameraProbeWindow extends Window {
  nativeCamera?: {
    instances: number;
    privateVisible: boolean;
    decoder: { initialized: number; retired: number; ignored: number };
    events: { kind: 'init' | 'retire' | 'remove'; pointer: number; result: number }[];
  };
}

/** 在导入实际播放器之前执行。只观察带有本实验私有释放函数的模块，其余实例和返回对象保持原样。 */
export function installCameraProbe() {
  const probe: NonNullable<CameraProbeWindow['nativeCamera']> = {
    instances: 0,
    privateVisible: false,
    decoder: { initialized: 0, retired: 0, ignored: 0 },
    events: [],
  };
  (window as unknown as CameraProbeWindow).nativeCamera = probe;
  WebAssembly.instantiate = new Proxy(WebAssembly.instantiate, {
    async apply(original, receiver, args) {
      const result = await Reflect.apply(original, receiver, args);
      const instance: WebAssembly.Instance = result.instance ?? result;
      const methods = instance.exports;
      const retire = methods.RetireCameraEncoder;
      const init = methods.InitEncoder;
      if (typeof retire !== 'function' || typeof init !== 'function') return result;
      probe.instances++;
      // 实例的 exports 是只读视图。给本次实例提供同名只读副本，内存、表与其它函数继续使用真实导出。
      function observe(kind: 'init' | 'retire', method: CallableFunction) {
        return (...parameters: number[]) => {
          const value = Reflect.apply(method, undefined, parameters) as number;
          probe.events.push({ kind, pointer: parameters[0]!, result: value });
          return value;
        };
      }
      // 页端解码共享同一组三个函数表编号。观察实际 Init、最终释放与空闲重复释放，不持有播放器。
      const decoder: Record<string, CallableFunction> = {};
      const release = methods.RetirePageDecoder;
      const activate = methods.InitDecoder;
      if (typeof release === 'function' && typeof activate === 'function') {
        decoder.InitDecoder = (...parameters: number[]) => {
          const value = Reflect.apply(activate, undefined, parameters);
          probe.decoder.initialized++;
          return value;
        };
        decoder.RetirePageDecoder = () => {
          const value = Reflect.apply(release, undefined, []);
          if (value === 1) probe.decoder.retired++;
          else probe.decoder.ignored++;
          return value;
        };
      }
      Object.defineProperty(instance, 'exports', {
        value: Object.freeze({
          ...methods,
          ...decoder,
          InitEncoder: observe('init', init),
          RetireCameraEncoder: observe('retire', retire),
        }),
      });
      return result;
    },
  });
}
