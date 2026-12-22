/**
 * 一路专用解码 Worker 的 WASM 所有权。摄像头上行与下行解码使用同一份模块，
 * 不能在两条初始化消息交错时各开一个堆。恢复后旧加载即使迟到也不得交给下一代。
 */
type LoadFailure = 'WASM_LOAD_TIMEOUT' | undefined;

/**
 * 工厂返回单代加载器。调用方在原 8 秒限制内共享结果，失败时由原解码恢复流程决定是否重试。
 * reset 在停止或自愈前调用，及时撤掉超时任务并唤醒等待者，不会对已交付的模块重复执行清理。
 * load 收到的 isCurrent 只在这一轮尚未结束时为真。超时或取消后，底层异步任务也必须停止交付和回退。
 */
export function createWorkerCodec<T extends object>(
  load: (isCurrent: () => boolean) => Promise<T | undefined>,
  timeoutMs: number,
) {
  let current: Promise<T | LoadFailure> | undefined;
  let cancel: (() => void) | undefined;

  /** 返回当前代的同一 Promise。超时与异常仍使用旧初始化入口识别的两个失败值。 */
  function get() {
    if (current) return current;
    current = new Promise<T | LoadFailure>((resolve) => {
      let done = false;
      const timer = setTimeout(() => finish('WASM_LOAD_TIMEOUT'), timeoutMs);
      /** 迟到的成功不能清掉下一次加载的取消句柄。先断开计时和取消路径，再通知调用方。 */
      function finish(result: T | LoadFailure) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cancel = undefined;
        resolve(result);
      }
      cancel = () => finish(undefined);
      try {
        // 只让外层 Promise 提前结束不足以阻止旧任务重新拉取 sdk.wasm。判断随本次 get 的闭包失效。
        load(() => !done).then(finish, () => finish(undefined));
      } catch {
        finish(undefined);
      }
    });
    return current;
  }

  /** 丢弃对堆和加载任务的引用。原生工作线程由外层按当前代记录统一停止。 */
  function reset() {
    cancel?.();
    current = undefined;
  }

  return { get, reset };
}

interface Heap {
  _malloc(bytes: number): number;
  _free(pointer: number): void;
  HEAP8: Int8Array;
}

/**
 * 只允许同步编码或解码。传入本次捕获的实例，用字节数申请临时输入，扩堆后再取 HEAP8。
 * malloc 的零指针不能写，复制或原生调用抛错也必须归还原实例，不能误释放已重建的新堆。
 */
export function withCodecInput(heap: Heap, bytes: Uint8Array, consume: (pointer: number, size: number) => void) {
  const size = bytes.byteLength;
  if (!size) return;
  const pointer = heap._malloc(size);
  if (!pointer) throw new Error('WASM 媒体输入缓冲申请失败');
  try {
    heap.HEAP8.set(bytes, pointer);
    consume(pointer, size);
  } finally {
    heap._free(pointer);
  }
}

/**
 * 只用于专用解码线程的一路 RTP。WASM 将有效载荷同步复制到本路组帧器或音频 AVPacket，
 * 调用返回后不再借用输入。页端多路共享堆、摄像头上行和其它大块输入继续使用 withCodecInput。
 */
interface DecoderHeap extends Heap {
  _PushVideoRTPPacket(cid: number, pointer: number, size: number): void;
}
interface Scratch {
  heap: DecoderHeap;
  pointer: number;
  busy: boolean;
}

const maxRtpBytes = 1500;

/** 仅首次收到有效包才申请。实例只在这一路的工作线程可见，不把裸地址跨堆带到下一代。 */
export function createRtpInput() {
  let current: Scratch | undefined;

  /** 停流、自愈和换堆时先撤销所有权。若正在执行同步回调，延迟到该栈退出再归还原堆。 */
  function release() {
    const slot = current;
    current = undefined;
    if (slot && !slot.busy) slot.heap._free(slot.pointer);
  }

  /** 只写当前包的可见字节。堆扩容会分离旧视图，每次重新取 HEAP8，不能缓存跨调用的 TypedArray。 */
  function push(heap: DecoderHeap, cid: number, bytes: Uint8Array) {
    const size = bytes.byteLength;
    if (size < 12 || size > maxRtpBytes) return;
    if (current && current.heap !== heap) release();
    if (current?.busy) {
      // 原生回调中嵌套送包不能覆盖外层尚未读完的内容。罕见重入只借本次临时区。
      return withCodecInput(heap, bytes, (pointer, length) => heap._PushVideoRTPPacket(cid, pointer, length));
    }
    if (!current) {
      const pointer = heap._malloc(maxRtpBytes);
      if (!pointer) throw new Error('WASM 解码输入缓冲申请失败');
      current = { heap, pointer, busy: false };
    }
    const slot = current;
    slot.busy = true;
    try {
      heap.HEAP8.set(bytes, slot.pointer);
      heap._PushVideoRTPPacket(cid, slot.pointer, size);
    } finally {
      slot.busy = false;
      if (current !== slot) heap._free(slot.pointer);
    }
  }

  return { push, release };
}

/**
 * 视频时钟为 90 kHz 的 32 位无符号整数。两点相隔不足半圈时，按有符号差值解释回绕。
 * B 帧重排或迟到输出不能被解释为接近 13 小时的积压。首张尚未输出时没有可比基准。
 */
export function videoBacklogTicks(before: number, after?: number) {
  return after === undefined ? 0 : Math.max(0, (before - after) | 0);
}
