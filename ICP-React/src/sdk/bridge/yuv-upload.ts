/**
 * 多窗口 .090 播放器收到消息 112 后，在页面主线程把紧凑的 I420 三平面同步交给原 WebGL 渲染器。
 * 只在原路径可直接读取输入时省去播放器内部的整帧副本。解码线程的堆、跨线程转移和 130 确认不在此处处理。
 * 构建器只把工厂函数写入播放器模块。工厂不保存帧、播放器或画布，不为上级增加全局变量和方法。
 */
interface Renderer {
  gl: Pick<WebGLRenderingContext, 'texImage2D'> | null;
  renderImg: (width: number, height: number, bytes: Uint8Array, fit: string) => void;
}

interface Reader {
  gl: Renderer | null;
  rotationAngle: number;
  playerDebug: { isSavedReceivedPCM?: boolean };
}

/**
 * 在模块初始化时记住已核验渲染器的原方法。原方法只取 subarray 并同步调用三次 texImage2D。
 * 其它渲染器可能修改或保留输入。即使自定义方法装在相同类型的对象上，也应继续给它独立的像素数组。
 */
export function createYuvUpload(prototype: Renderer) {
  const render = prototype.renderImg;
  // 有的宿主只提供 2D 画布，或给不存在的 WebGL 能力留了空占位。不能因此让整个播放器模块导入失败。
  const Context = typeof WebGLRenderingContext === 'function' ? WebGLRenderingContext : undefined;
  const upload = Context?.prototype?.texImage2D;

  /** 旋转和调试保存仍走原复制路径。实际上传入口被替换时也要隔离调用方持有的字节。 */
  function canRead(player: Reader) {
    const renderer = player.gl;
    return (
      Context &&
      upload &&
      renderer &&
      Object.getPrototypeOf(renderer) === prototype &&
      renderer.renderImg === render &&
      renderer.gl instanceof Context &&
      renderer.gl.texImage2D === upload &&
      player.rotationAngle === 0 &&
      !player.playerDebug?.isSavedReceivedPCM
    );
  }

  /** 只接受原线程输出的整块定长 Y、U、V 视图。共享内存、子区间和另带构造行为的子类仍按原路径处理。 */
  function isPacked(input: Uint8Array, size: number, width: number, height: number) {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) return false;
    if (width % 2 || height % 2 || size !== (width * height * 3) / 2) return false;
    if (!(input instanceof Uint8Array) || Object.getPrototypeOf(input) !== Uint8Array.prototype) return false;
    if (input.constructor !== Uint8Array || input.subarray !== Uint8Array.prototype.subarray) return false;
    const buffer = input.buffer;
    if (!(buffer instanceof ArrayBuffer) || ('resizable' in buffer && buffer.resizable)) return false;
    return input.byteOffset === 0 && input.byteLength === size && buffer.byteLength === size;
  }

  /**
   * 只在 handleYUVData 的来源 1 分支调用。size 为有效字节数，宽高单位为像素。
   * 正常借用到本次 renderImg 返回为止，不能转移、写入或缓存。非标准来源保留原构造方式及其异常。
   */
  return function read(player: Reader, input: Uint8Array, size: number, width: number, height: number) {
    if (canRead(player) && isPacked(input, size, width, height)) return input;
    return new Uint8Array(input);
  };
}
