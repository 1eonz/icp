/**
 * 多窗口 .090 页端共享解码器。底层每次 InitDecoder 都覆盖同一组输出指针，
 * 注册到 Emscripten 函数表的入口只需要随模块存活，不能永久绑定某一通已结束的播放器。
 * Worker 解码和采集编码有各自的函数表或注册点，均不经过这里。
 */
interface PageDecoder {
  addFunction: (callback: (...args: number[]) => void, signature: string) => number;
  _InitDecoder: (mode: number, video: number, audio: number, demux: number) => void;
}

interface DecoderPlayer {
  decodeMode: number;
  handleYUVData: (...args: number[]) => void;
  handleAudioData: (...args: number[]) => void;
  handleDemuxData: (...args: number[]) => void;
  _callbackPtrs?: { video: number; audio: number; demux: number };
}

// 每次激活对应独立的可撤销引用。已释放的外层调用仍占着原槽位，不能回退到最新消费者。
interface DecoderTarget {
  player?: DecoderPlayer;
}

interface DecoderSlot {
  current?: DecoderTarget;
  input?: DecoderTarget;
  targets: WeakMap<DecoderPlayer, DecoderTarget>;
  video?: number;
  audio?: number;
  demux?: number;
}

/** 仅在播放器模块内创建一次。构建时直接嵌入函数体，运行时无导入、定时器和全局新增属性。 */
export function createDecoderCallbacks() {
  const modules = new WeakMap<PageDecoder, DecoderSlot>();

  /**
   * 独立作用域里只持有槽位。透传共享堆的地址、长度和其余整数参数，不能延迟到堆被复用之后。
   * 注册中途失败时保留已登记的编号，下次从缺失项继续，避免反复创建无法安全归还的表项。
   */
  function register(wasm: PageDecoder, slot: DecoderSlot) {
    // 旧外部模块可以直接调用原生函数，无送包上下文时仍使用最后一次成功注册的窗口。
    // 不能从回调的第三个数字反推播放器，原生 cid 会把 '001' 和 1 转成同一个 32 位整数。
    function receiver() {
      return (slot.input ?? slot.current)?.player;
    }
    const video = (slot.video ??= wasm.addFunction(
      (a, b, c, d, e, f) => receiver()?.handleYUVData(a, b, c, d, e, f),
      'viiiiii',
    ));
    const audio = (slot.audio ??= wasm.addFunction((a, b, c) => receiver()?.handleAudioData(a, b, c), 'viii'));
    const demux = (slot.demux ??= wasm.addFunction((a, b, c, d) => receiver()?.handleDemuxData(a, b, c, d), 'viiii'));
    return { video, audio, demux };
  }

  /**
   * 原播放器在新建和恢复上一路时都要重新设置模式。每路独立保留三个编号的快照，
   * 底层同步抛错仍交给原失败分支处理，先前仍在播放的消费者不会被失败的一路覆盖。
   */
  function activate(wasm: PageDecoder, player: DecoderPlayer) {
    let slot = modules.get(wasm);
    if (!slot) {
      slot = { targets: new WeakMap() };
      modules.set(wasm, slot);
    }
    const pointers = register(wasm, slot);
    player._callbackPtrs = pointers;
    wasm._InitDecoder(player.decodeMode, pointers.video, pointers.audio, pointers.demux);
    const target = slot.targets.get(player) ?? { player };
    slot.targets.set(player, target);
    slot.current = target;
  }

  /**
   * 只在同步送包栈中临时选择输出窗口。透传回调可能嵌套调用另一播放器、挂断、同号重开或抛错。
   * 每层按进入前的对象恢复，绝不依赖 cid 或调用完成顺序。未激活、已注销者不再触碰共享解码器。
   */
  function withInput(wasm: PageDecoder, player: DecoderPlayer, submit: () => void) {
    const slot = modules.get(wasm);
    const target = slot?.targets.get(player);
    if (!slot || !target) return;
    const outer = slot.input;
    slot.input = target;
    try {
      submit();
    } finally {
      slot.input = outer;
    }
  }

  /**
   * 未预热就挂断没有实例。已恢复上一路或在 onStop 同步重开的场景只允许当前持有者解绑。
   * 即使原生端仍保留编号，空闲期间调用也只会返回，编号不会被别的采集回调占用。
   */
  function release(wasm: PageDecoder | null, player: DecoderPlayer) {
    const slot = wasm && modules.get(wasm);
    const target = slot?.targets.get(player);
    if (!slot || !target) return;
    slot.targets.delete(player);
    target.player = undefined;
    if (slot.current === target) slot.current = undefined;
  }

  return { activate, withInput, release };
}
