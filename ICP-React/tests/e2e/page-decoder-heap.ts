/**
 * 计量同一个页端模块的连续重开。只用本机合成的 PCMU 静音，分开观察 InitDecoder 和按 cid 停止。
 * 每轮都沿用同一组三个回调，排除新增函数表项、视频缓存以及反复创建 Worker 带来的计数差异。
 */
import type { ModuleApi } from './wasm-codec';

type Measured = ModuleApi & {
  _CameraAllocatedBytes: () => number;
  _RetirePageDecoder?: () => number;
};

/** 先在自己的线程注册回调并分配一块输入。整数总量为分配器仍在使用的字节，不能推算进程工作集。 */
export async function inspectDecoderHeap(load: () => Promise<Measured>) {
  const wasm = await load();
  const allocated = () => wasm._CameraAllocatedBytes();
  const start = allocated();
  const cid = 231;
  const packet = new Uint8Array(12 + 160).fill(255);
  const header = new DataView(packet.buffer);
  packet[0] = 128;
  packet[1] = 0;
  header.setUint32(8, 71892);
  const pointer = wasm._malloc(packet.length);
  if (!pointer) throw new Error('不能分配解码验证输入');
  let pcm = 0;
  let unexpected = 0;
  const video = wasm.addFunction(() => unexpected++, 'viiiiii');
  const demux = wasm.addFunction(() => unexpected++, 'viiii');
  const audio = wasm.addFunction((address, length, id) => {
    if (id !== cid || length !== 320 || address <= 0 || address + length > wasm.HEAP8.byteLength) {
      unexpected++;
      return;
    }
    if (wasm.HEAP8.subarray(address, address + length).some((value) => value !== 0)) unexpected++;
    pcm++;
  }, 'viii');
  const rows = [];
  const baseline = allocated();
  let retired = 0;
  const tail: number[] = [];
  const pictures: { generation: string; last: number; type: number; timestamp: number }[] = [];
  let reentrant: { previous: number; next: number; repeated: number; delivered: number; after: number } | null = null;
  try {
    for (const flag of [101, 102, 103]) wasm._SetWasmLogFlag(flag, 0);
    for (let i = 0; i < 32; i++) {
      const before = allocated();
      // 恢复上一位播放器时也会初始化同一份模块。轮换软解和解复用模式，两者都应收到原 PCM 回调。
      wasm._InitDecoder(i % 2, video, audio, demux);
      const ready = allocated();
      header.setUint16(2, i + 1);
      header.setUint32(4, i * 160);
      wasm.HEAP8.set(packet, pointer);
      wasm._PushVideoRTPPacket(cid, pointer, packet.length);
      const decoded = allocated();
      wasm._StopRTPParse(cid);
      const stopped = allocated();
      if (wasm._RetirePageDecoder) retired += wasm._RetirePageDecoder();
      rows.push({ before, ready, decoded, stopped, idle: allocated() });
    }
    if (wasm._RetirePageDecoder) {
      // 保留首张尚未凑齐的分片，主动停止相同 cid 两次。没有下一时间戳，不能靠正常组帧回收尾包。
      packet[1] = 102;
      packet.set([0x7c, 0x85], 12);
      wasm.HEAP8.set(packet, pointer);
      for (let i = 0; i < 16; i++) {
        wasm._InitDecoder(1, video, audio, demux);
        for (let n = 0; n < 32; n++) wasm._PushVideoRTPPacket(cid, pointer, packet.length);
        wasm._StopRTPParse(cid);
        wasm._StopRTPParse(cid);
        if (wasm._RetirePageDecoder() !== 1) unexpected++;
        tail.push(allocated());
      }
      // PCM 回调本身尚未离开，直接切换同一模块并嵌套一次送包。两次调用返回后再读分配器。
      packet[1] = 0;
      packet.fill(255, 12);
      wasm.HEAP8.set(packet, pointer);
      let previous = 0;
      let repeated = 0;
      let delivered = 0;
      const nested = wasm.addFunction((_address, bytes, target) => {
        if (bytes !== 320 || target !== cid) unexpected++;
        delivered++;
      }, 'viii');
      const interrupt = wasm.addFunction(() => {
        previous += wasm._RetirePageDecoder!();
        repeated += wasm._RetirePageDecoder!();
        wasm._InitDecoder(0, video, nested, demux);
        wasm._PushVideoRTPPacket(cid, pointer, packet.length);
      }, 'viii');
      try {
        wasm._InitDecoder(1, video, interrupt, demux);
        wasm._PushVideoRTPPacket(cid, pointer, packet.length);
        wasm._StopRTPParse(cid);
        const next = wasm._RetirePageDecoder();
        reentrant = { previous, next, repeated, delivered, after: allocated() };
      } finally {
        wasm.removeFunction(interrupt);
        wasm.removeFunction(nested);
      }

      // 只经原解复用回调，不把人工 NAL 交给软解。旧队列还在交付首帧时删除同号并嵌套送新首帧。
      // 触发旧帧的 12 号包不可落到新队列，旧栈也不能在返回时改写新一代的时标。
      packet[1] = 102;
      const send = (stamp: number, tag: number) => {
        header.setUint16(2, tag);
        header.setUint32(4, stamp);
        packet.set([0x65, tag], 12);
        wasm.HEAP8.set(packet.subarray(0, 14), pointer);
        wasm._PushVideoRTPPacket(cid, pointer, 14);
      };
      const observe =
        (generation: string, reopen: boolean) => (address: number, length: number, type: number, timestamp: number) => {
          const last = wasm.HEAP8[address + length - 1]! & 255;
          pictures.push({ generation, last, type, timestamp });
          if (length !== 6) unexpected++;
          if (!reopen) return;
          wasm._StopRTPParse(cid);
          if (wasm._RetirePageDecoder!() !== 1) unexpected++;
          wasm._InitDecoder(1, video, audio, nextPicture);
          send(36000, 21);
          send(39600, 22);
        };
      const nextPicture = wasm.addFunction(observe('new', false), 'viiii');
      const previousPicture = wasm.addFunction(observe('old', true), 'viiii');
      try {
        wasm._InitDecoder(1, video, audio, previousPicture);
        send(0, 11);
        send(3600, 12);
        send(43200, 23);
        wasm._StopRTPParse(cid);
        if (wasm._RetirePageDecoder() !== 1) unexpected++;
        if (allocated() !== baseline) unexpected++;
      } finally {
        wasm.removeFunction(nextPicture);
        wasm.removeFunction(previousPicture);
      }
    }
  } finally {
    wasm._free(pointer);
    for (const slot of [audio, video, demux]) wasm.removeFunction(slot);
  }
  return { start, baseline, rows, pcm, unexpected, retired, tail, reentrant, pictures, last: allocated() };
}
