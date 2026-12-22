/**
 * 只供页端上行和编解码复编实验。旧 Emscripten 未启用 C++ 异常穿透，JS 回调抛出的错误若直接越过 WASM，
 * 栈上编码器引用和本帧内存都不会正常析构。将错误留在同步调用内，完成原生清理后再原样抛回调用方。
 * 此函数由构建器嵌入播放器模块，普通候选和外部提供的旧实例均不需要新导出。
 */
interface NativeModule {
  _YUVToRTP: (...args: number[]) => void;
  _EncodePcm: (...args: number[]) => void;
  _PushAvcStream: (...args: number[]) => void;
  _RetireCameraEncoder?: (pointer: number) => number;
  _PushVideoRTPPacket?: (...args: number[]) => void;
  _PushPageRTPPacket?: (...args: number[]) => void;
  _StopPageRTPParse?: (owner: number, cid: number) => void;
  _RetirePageDecoder?: () => number;
}
type MediaEntry = '_YUVToRTP' | '_EncodePcm' | '_PushAvcStream' | '_PushVideoRTPPacket' | '_PushPageRTPPacket';
interface Call {
  failed: boolean;
  // 同一帧分片只能交给首次接收的上行槽位。回调内重开后，旧 AVC 帧的其它 NAL 不得投给新编号。
  sender?: object;
  error?: unknown;
}
interface NativeState {
  retire: (pointer: number) => number;
  current?: Call;
  retireDecoder?: () => number;
}

/** 每个页端 WASM 实例独立登记。函数表编号仅在本模块当前使用期内有意义。 */
export function createNativeCamera() {
  const modules = new WeakMap<object, NativeState>();

  /** 只包装本次编译出的内部模块，保留旧同步签名和返回值。注销入口不挂到上级全局对象。 */
  function prepare(module: NativeModule) {
    if (modules.has(module)) return module;
    if (!module._RetireCameraEncoder) throw new Error('上行模块缺少释放入口');
    // 先核对所有必需函数，避免只包装一部分时就把实例登记为准备完成。
    const keys: MediaEntry[] = ['_YUVToRTP', '_EncodePcm', '_PushAvcStream'];
    if (module._RetirePageDecoder) keys.push('_PushVideoRTPPacket');
    // 多路送包也是同步 C++ 栈。上级回调抛出时必须先让本路的 AVFrame 和队列借用正常析构。
    if (module._PushPageRTPPacket) keys.push('_PushPageRTPPacket');
    if (keys.some((key) => typeof module[key] !== 'function')) throw new Error('页端复编模块缺少媒体入口');
    const state: NativeState = { retire: module._RetireCameraEncoder.bind(module) };
    modules.set(module, state);
    delete module._RetireCameraEncoder;
    if (module._RetirePageDecoder) {
      state.retireDecoder = module._RetirePageDecoder.bind(module);
      delete module._RetirePageDecoder;
    }
    for (const key of keys) {
      const original = module[key]!;
      module[key] = function (...args: number[]) {
        const parent = state.current;
        const entry: Call = { failed: false };
        state.current = entry;
        try {
          const result = original.apply(this, args);
          if (entry.failed) throw entry.error;
          return result;
        } finally {
          state.current = parent;
        }
      };
    }
    return module;
  }

  /**
   * 编解码同步回调必须仍在当前栈内交付。上级抛错后忽略该帧余下的回调，区分 throw undefined 与正常返回。
   * 同一回调里重新编码会进入一个新栈，不能用它的结果覆盖外层错误。
   */
  function invoke(module: object, send: ((...args: number[]) => void) | undefined, args: number[], owner?: object) {
    const active = modules.get(module)?.current;
    if (!active) return send?.(...args);
    if (active.failed) return;
    if (owner) {
      if (active.sender && active.sender !== owner) return;
      active.sender = owner;
    }
    try {
      send?.(...args);
    } catch (error) {
      active.failed = true;
      active.error = error;
    }
  }

  /** 原上行转发器仅按地址和字节数发送，接收者每次登记时创建独立槽位。 */
  function forward(
    slot: { module: object; send?: (address: number, bytes: number) => void },
    address: number,
    bytes: number,
  ) {
    invoke(slot.module, slot.send, [address, bytes], slot);
  }

  /** 仅在完整复编模块内包住三种同步解码回调。原件和上级预热的模块不改变注册函数身份。 */
  function receiver(module: object, send: (...args: number[]) => void) {
    if (!modules.get(module)?.retireDecoder) return send;
    return (...args: number[]) => invoke(module, send, args);
  }

  /** 仅在原播放器判断当前消费者仍是本次退出者时调用。已经恢复前一窗口不再触碰新解码器。 */
  function release(module: object) {
    modules.get(module)?.retireDecoder?.();
  }

  /** 在 removeFunction 归还编号前检查当前编码器的归属。其它上级加载的模块沿用旧回收行为。 */
  function retire(module: object, pointer: number) {
    modules.get(module)?.retire(pointer);
  }
  return { prepare, forward, retire, receiver, release };
}
