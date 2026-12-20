/**
 * .090 免插件摄像头的页端资源。VideoCapture 负责设备与预览，转换流持有 WebCodecs 编码器，
 * 内联 WASM 持有上行回调。将三者按本次输入关联，避免上一通的异步结果重新启动或写入下一通。
 * 由 build/camera-stream.ts 嵌入播放器模块，不依赖 React、不替换全局原型。
 */
type Send = (address: number, bytes: number) => void;
interface Callbacks {
  addFunction: (fn: Send, signature: string) => number;
  removeFunction?: (pointer: number) => void;
}
interface VideoHeap {
  HEAP8: Int8Array;
  _malloc: (bytes: number) => number;
  _free: (address: number) => void;
  _YUVToRTP: (address: number, bytes: number, ssrc: number) => void;
}
interface Capture {
  mediaStream: MediaStream | null;
  inputVideoStream: ReadableStream | null;
  videoElement: HTMLVideoElement | null;
  fallbackVideoEl: HTMLVideoElement | null;
  fallbackCanvas: HTMLCanvasElement | null;
  _stopCanvasFallbackCapture: () => void;
}
interface Slot {
  module: Callbacks;
  pointer: number;
  send?: Send;
}
interface Output {
  enabled: boolean;
}
interface Input {
  active: boolean;
  canvas: boolean;
  encoder?: VideoEncoder;
  surface?: OffscreenCanvas;
  slot?: Slot;
  output?: Output;
  abort?: AbortController;
}

/** 同一模块内的不同采集器互不清理。整个函数会在构建时原样嵌入，不得捕获外部运行时变量。 */
export function createCameraStreams() {
  const inputs = new WeakMap<Capture, Input>();
  const base = new WeakMap<Capture, Slot>();
  const outputs = new WeakMap<Capture, { build: (gate: Output) => void; first?: Output }>();

  /**
   * 函数表删除后编号可以复用，但旧表项可能仍持有 JS 闭包。单独的转发函数只捕获可解绑的槽位，
   * 不能直接把整个采集器、流控制器或 onData 放进常驻表。地址和长度仅在同步回调栈内有效。
   */
  function forward(slot: Slot): Send {
    return (address, bytes) => slot.send?.(address, bytes);
  }

  /** 使用原 vii 签名，不把指针跨模块借用。注册失败继续交给原初始化流程处理。 */
  function register(module: Callbacks, send: Send) {
    const slot: Slot = { module, send, pointer: 0 };
    slot.pointer = module.addFunction(forward(slot), 'vii');
    return slot;
  }

  /** 先断开上级回调，后归还原模块的编号。表已关闭时仍必须继续停止轨道与录音器。 */
  function detach(slot?: Slot) {
    if (!slot?.send) return;
    slot.send = undefined;
    try {
      slot.module.removeFunction?.(slot.pointer);
    } catch {
      // 与原 stop 一致，单项回收异常不阻断后续操作。
    }
  }

  /** init 和静默补流共用基础回调。相同实例重新初始化也使用新转发器，避免旧表项回指本轮。 */
  function bind(owner: Capture, module: Callbacks, send: Send) {
    const slot = register(module, send);
    const old = base.get(owner);
    base.set(owner, slot);
    detach(old);
    return slot.pointer;
  }

  /** 原有可写流在首次 pipeTo 后关闭，不能再次接收。首次仍在构造期创建，重开才重新运行原构造逻辑。 */
  function sinks(owner: Capture, build: (gate: Output) => void) {
    const first = { enabled: true };
    build(first);
    outputs.set(owner, { build, first });
  }

  /** 设备轨道与上级容器由原采集器管理。只解除自建视频标签对设备流的引用，不清空父节点。 */
  function unlink(video: HTMLVideoElement | null) {
    if (!video) return;
    try {
      video.srcObject = null;
    } catch {
      // 部分宿主在销毁阶段拒绝赋值，仍要继续执行旧的移除节点逻辑。
    }
  }

  /** 已结束的转换流不能再接收硬编码结果。flush 和主动挂断可能先后执行，最多关闭一次。 */
  function closeEncoder(input: Input) {
    const encoder = input.encoder;
    input.encoder = undefined;
    try {
      if (encoder && encoder.state !== 'closed') encoder.close();
    } catch {
      // 原生错误通知可能与 close 交错，状态已失效时仍须完成其余清理。
    }
  }

  /**
   * 在 stop、换流或管道结束时撤销本代。旧管道的 finally 只认识自己的 input。
   * 能力探测期间可直接 cancel 未锁定的源。已交给管道的源由原轨道 stop 结束，
   * 仅当同一轨道重新开流、旧管道不会自然退出时才额外中断旧读取。
   */
  function finish(owner: Capture, input = inputs.get(owner), replacing = false) {
    if (!input || inputs.get(owner) !== input) return;
    inputs.delete(owner);
    input.active = false;
    if (input.output) input.output.enabled = false;
    const source = owner.inputVideoStream;
    owner.inputVideoStream = null;
    closeEncoder(input);
    detach(input.slot);
    if (input.surface) {
      input.surface.width = input.surface.height = 0;
      input.surface = undefined;
    }
    if (source && !source.locked) void source.cancel().catch(() => {});
    else if (replacing) input.abort?.abort();
    if (input.canvas) owner._stopCanvasFallbackCapture();
  }

  /** 每次启动前撤掉上代计时器和写端。画布回退没有管道，不占用原生轨道的可写流。 */
  function begin(owner: Capture, canvas = false) {
    finish(owner, inputs.get(owner), true);
    const input: Input = { active: true, canvas };
    inputs.set(owner, input);
    const factory = outputs.get(owner);
    if (!canvas && factory) {
      input.abort = new AbortController();
      input.output = factory.first ?? { enabled: true };
      if (!factory.first) factory.build(input.output);
      factory.first = undefined;
    }
    return input;
  }

  /** 转换器同步创建时取出刚刚开启的一代。兼容单独调用原有转换器方法的用法。 */
  function current(owner: Capture) {
    return inputs.get(owner) ?? begin(owner);
  }

  /** 初始化转换器或画布时登记第二个回调。迟到的模块不得再注册或覆盖正在工作的编码器。 */
  function attach(input: Input, module: Callbacks, send: Send) {
    if (!input.active) throw new Error('视频输入已停止');
    input.slot = register(module, send);
    return input.slot.pointer;
  }

  /** 静默保活也会单独停止画布。只销毁画布本身，公共计时器和节点的移除由旧方法继续负责。 */
  function clearCanvas(owner: Capture) {
    const input = inputs.get(owner);
    if (input?.canvas) {
      inputs.delete(owner);
      input.active = false;
      detach(input.slot);
    }
    unlink(owner.fallbackVideoEl);
    const pixels = owner.fallbackCanvas;
    if (pixels) pixels.width = pixels.height = 0;
  }

  /** 换设备或挂断时解除旧预览；音频与静默补流的基础编号只在整通释放时归还。 */
  function release(owner: Capture) {
    finish(owner);
    unlink(owner.videoElement);
    const slot = base.get(owner);
    base.delete(owner);
    detach(slot);
  }

  /** 一代软件编码只持有一张离屏画布。尺寸改变时重置位图，同尺寸时清空旧透明像素再按原算法绘制。 */
  function surface(input: Input, width: number, height: number) {
    const canvas = (input.surface ??= new OffscreenCanvas(width, height));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建采集画布');
    context.clearRect(0, 0, width, height);
    return canvas;
  }

  /** 软件路径将一帧 I420 字节复制到当前堆。同步编码或上级回调抛错时也只能归还给申请它的模块。 */
  function encode(module: VideoHeap, pixels: Uint8Array, ssrc: number) {
    const address = module._malloc(pixels.byteLength);
    if (!address) throw new Error('视频编码输入分配失败');
    try {
      module.HEAP8.set(pixels, address);
      module._YUVToRTP(address, pixels.byteLength, ssrc);
    } finally {
      module._free(address);
    }
  }

  return { bind, sinks, begin, finish, current, attach, closeEncoder, clearCanvas, unlink, release, surface, encode };
}
