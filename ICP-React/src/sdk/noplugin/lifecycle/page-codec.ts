/**
 * 页端 WASM 在同一页面中共享。与逐路专用 Worker 不同，单个模块一次只认一组解码回调和一个编码器。
 * 这里把原生资源与具体模块、播放器和注册编号关联。关闭旧一路不能注销新一路，也不能把地址带到别的堆。
 */
import { createNativeCamera } from '../../bridge/native-camera.ts';
import { createDecoderCallbacks } from '../../bridge/decoder-callbacks.ts';

type DecoderCallbacks = ReturnType<typeof createDecoderCallbacks>;
type DecoderModule = Parameters<DecoderCallbacks['activate']>[0];
type Player = Parameters<DecoderCallbacks['activate']>[1] & {
  rtpCID: string | number;
  stopStatus: boolean;
};
type CaptureTable = {
  addFunction: (send: (address: number, bytes: number) => void, signature: string) => number;
  removeFunction?: (pointer: number) => void;
};
type PageModule = Parameters<ReturnType<typeof createNativeCamera>['prepare']>[0] &
  DecoderModule & {
    removeFunction: (pointer: number) => void;
    ready?: Promise<unknown>;
  };
interface Channel {
  table: DecoderModule;
  players: Set<Player>;
  current?: Player;
}

/**
 * 每份播放器脚本只创建一次。外部提供的预热模块不会经过 prepare，不包装其媒体方法或要求它提供私有释放函数。
 * 通过弱键区分不同的 WASM 堆，停止后仅保留三只可复用的解码函数编号，不在全局保存媒体或回调的强引用。
 */
export function createPageCodecs() {
  const native = createNativeCamera();
  const callbacks = createDecoderCallbacks();
  const channels = new WeakMap<DecoderModule, Channel>();
  const captures = new WeakMap<DecoderModule, CaptureTable>();
  const queues = new WeakMap<DecoderModule, Map<number, Player>>();

  /**
   * 只接入经过构建核验的页端模块。私有释放函数在实例写入旧全局前摘下，ready 保留原工厂的完成语义。
   * 上行的每个函数编号单独持有转发对象，即使首包回调立刻重开并复用了编号，旧帧后续分片也不会交给新人。
   */
  function prepare(wasm: PageModule, ready: Promise<unknown>) {
    if (captures.has(wasm)) return;
    if (!wasm._RetirePageDecoder || !wasm._PushVideoRTPPacket) throw new Error('页端模块缺少解码释放能力');
    native.prepare(wasm);
    wasm.ready ??= ready;
    captures.set(wasm, {
      addFunction(send, signature) {
        const slot = { module: wasm, send };
        return wasm.addFunction((address, length) => native.forward(slot, address, length), signature);
      },
      removeFunction(pointer) {
        // C++ 按编号核对当前编码器。先退还编码器，再允许 Emscripten 把同一编号分给下一通。
        try {
          native.retire(wasm, pointer);
        } finally {
          wasm.removeFunction(pointer);
        }
      },
    });
    queues.set(wasm, new Map());
  }

  /** 给摄像头、画布回退和静默保活使用。借入的旧模块继续按原方式直接登记。 */
  function captureTable<T extends DecoderModule & CaptureTable>(wasm: T): CaptureTable {
    return captures.get(wasm) ?? wasm;
  }

  /** 首次激活时为该模块借用三只稳定编号。外部回调抛错要等原生栈归还帧后再同步传给本次调用方。 */
  function activate(wasm: DecoderModule, player: Player) {
    let channel = channels.get(wasm);
    if (!channel) {
      const table: DecoderModule = {
        addFunction: (callback, signature) => wasm.addFunction(native.receiver(wasm, callback), signature),
        _InitDecoder: (...args) => wasm._InitDecoder(...args),
      };
      channel = { table, players: new Set() };
      channels.set(wasm, channel);
    }
    // 先注册，成功后才更改归属。分配失败不得抢走仍在播放的上一窗口。
    callbacks.activate(channel.table, player);
    channel.players.add(player);
    channel.current = player;
  }

  /**
   * WASM 按 32 位 cid 索引未组完的 RTP，数字和数字字符串会进入同一队列。
   * 上级可在旧播放器的 onStop 内立即重开并送包。需要先归还上一代的尾包再写入新数据，
   * 否则第一张新图既可能接上旧画面，又可能被旧播放器随后到达的停止操作删除。
   */
  function recordPacket(wasm: DecoderModule & { _StopRTPParse: (cid: number) => void }, player: Player) {
    const owners = queues.get(wasm);
    if (!owners) return;
    const key = Number(player.rtpCID) | 0;
    const previous = owners.get(key);
    if (previous === player) return;
    if (previous?.stopStatus) wasm._StopRTPParse(key);
    owners.set(key, player);
  }

  /** 返回是否需要同步释放本路页端组帧队列。旧外部模块沿用旧的软解停止条件。 */
  function takeQueue(wasm: DecoderModule, player: Player, webcodecs: boolean) {
    const owners = queues.get(wasm);
    if (!owners) return !webcodecs;
    const key = Number(player.rtpCID) | 0;
    if (owners.get(key) !== player) return false;
    owners.delete(key);
    return true;
  }

  /**
   * 从同一堆恢复前一存活窗口。挂断回调中可能已经恢复或建立另一实例，非当前持有者只退出本地集合。
   * 恢复若失败，断开旧 JS 槽并释放旧原生上下文，剩余窗口仍可重试。异常继续交给上层清理流程。
   */
  function release(wasm: DecoderModule | null, player: Player) {
    if (!wasm) return;
    const channel = channels.get(wasm);
    if (!channel || !channel.players.delete(player) || channel.current !== player) return;
    channel.current = undefined;
    let next: Player | undefined;
    for (const candidate of channel.players) {
      if (!candidate.stopStatus) next = candidate;
    }
    try {
      if (next) activate(wasm, next);
    } finally {
      callbacks.release(channel.table, player);
      if (!channel.current) native.release(wasm);
    }
  }

  return { prepare, captureTable, activate, recordPacket, takeQueue, release };
}

/** 播放器与采集器在同一个 ESM 模块图内共享，避免初始化和停止分属不同的弱引用表。 */
export const pageCodecs = createPageCodecs();
