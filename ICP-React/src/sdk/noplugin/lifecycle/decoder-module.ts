/**
 * 仅在专用解码线程运行。页端交付的 Module 是只读编译结果，每次调用胶水仍创建私有实例、
 * 线性内存、函数表和 C 全局状态。同一线程的 1 / 2 号消息继续由 createWorkerCodec 合并。
 */
type Compiled = WebAssembly.Module;
type WasmHook = {
  instantiateWasm(
    imports: WebAssembly.Imports,
    receive: (instance: WebAssembly.Instance, mod: Compiled) => void,
  ): object;
};
type Factory<T> = (options?: WasmHook) => Promise<T>;

// 外层加载预算仍是 8 秒。私有端口或页面停顿时给原加载器保留至少 2 秒，不让所有线程永久卡在同一个请求。
const moduleWaitMs = 6000;

/**
 * 只在首次实际发起 WASM 初始化时请求。模块脚本被代理成 blob、加载路径被改写或页端不支持时执行原工厂。
 * 自愈期间复用本路已经收到的只读代码。最终停止必须先唤醒仍在等端口的任务，再等本代初始化退出。
 */
export function decoderModuleLoader<T>(factory: Factory<T>) {
  let port: MessagePort | undefined;
  let module: Compiled | undefined;
  let cancel: (() => void) | undefined;
  let stopped = false;

  /** 初始化端口与媒体端口完全独立。内部自愈会再走 1 号入口，不会再收到一个新端口。 */
  function attach(incoming?: MessagePort) {
    if (!incoming) return;
    if (stopped || port || module) {
      incoming.close();
      return;
    }
    port = incoming;
  }

  /** 放弃等待或交付后不保留端口和事件监听，关闭时不得访问另一路的下载控制器。 */
  function detach() {
    if (!port) return;
    port.onmessage = null;
    port.onmessageerror = null;
    port.close();
    port = undefined;
  }

  /** self.location 是实际模块线程地址。跨目录或非同源地址不会交给页端下载。 */
  function request(channel: MessagePort) {
    return new Promise<Compiled | undefined>((resolve) => {
      const timeout = setTimeout(() => finish(), moduleWaitMs);
      function finish(result?: Compiled) {
        if (channel !== port) return;
        clearTimeout(timeout);
        cancel = undefined;
        // 确认只表示该线程已经结束等候。页面此时才可关闭自己的发送端，不必等整个解码器就绪。
        try {
          channel.postMessage(true);
        } catch {
          // 页面已经退出时直接回收线程端，启动资格仍由调用者的代号核验。
        }
        detach();
        resolve(result);
      }
      cancel = () => finish();
      channel.onmessage = ({ data }) => finish(data instanceof WebAssembly.Module ? data : undefined);
      channel.onmessageerror = () => finish();
      try {
        channel.postMessage(new URL('./wasm/sdk.wasm', self.location.href).href);
      } catch {
        finish();
      }
    });
  }

  /**
   * 胶水只认自己的导入表和 receiveInstance 回调。异步实例化失败由当前线程转原工厂，
   * 不从钩子抛出异常，否则旧胶水会在拒绝 readyPromise 后额外再走一次隐式下载。
   */
  function instantiate(compiled: Compiled) {
    return new Promise<T>((resolve, reject) => {
      factory({
        instantiateWasm(imports, receive) {
          WebAssembly.instantiate(compiled, imports)
            .then((instance) => receive(instance, compiled))
            .catch(reject);
          return {};
        },
      }).then(resolve, reject);
    });
  }

  /** 端口不可用、结构化克隆失败、实例化失败均退回该线程原有加载方式，避免一处错误影响同时开通的其它路。 */
  async function load() {
    if (stopped) return;
    if (!module && port) {
      const received = await request(port);
      if (stopped) return;
      module = received;
    }
    if (module) {
      try {
        return await instantiate(module);
      } catch {
        module = undefined;
        if (stopped) return;
      }
    }
    return factory();
  }

  /** 最终停止和 133 退出都要调用。内部自愈只重建实例，不重置共享代码。 */
  function stop() {
    stopped = true;
    cancel?.();
    detach();
    module = undefined;
  }

  return { attach, load, stop };
}
