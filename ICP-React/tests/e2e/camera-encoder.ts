/**
 * 比较原内联及同工具链复编模块。页面内合成 I420 与单声道 PCM，保留完整 RTP 流的摘要、包长、
 * 帧标志和分配器计数。禁止跨测试共享编解码器上下文，不能拿大块 malloc 地址差充当堆占用。
 */
import type { ModuleApi } from './wasm-codec';

type CameraModule = ModuleApi & {
  _CameraAllocatedBytes?: () => number;
  _RetireCameraEncoder?: (pointer: number) => number;
};

/** 单个全新模块内按原先后次序重复初始化，交替两个回调编号。每次同步编码返回前复制输出。 */
export async function inspectCameraEncoder(load: () => Promise<CameraModule>) {
  const wasm = await load();
  const query = () => wasm._CameraAllocatedBytes?.() ?? null;
  const start = query();
  let current = 0;
  let wrong = 0;
  let retired = 0;
  let interrupt = false;
  let interrupted = 0;
  const lengths: number[] = [];
  const packetTypes: Record<number, number> = {};
  const bytes: Uint8Array<ArrayBuffer>[] = [];
  const videoSSRC = 541883;
  const audioSSRC = 541884;
  let expected = 0;
  let markers = 0;
  /** 只读当前回调的临时地址。额外的首包中断不纳入完整帧比对。 */
  function receive(id: number, address: number, size: number) {
    if (id !== current || size <= 12 || address <= 0 || address + size > wasm.HEAP8.length) {
      wrong++;
      return;
    }
    if (interrupt) {
      interrupted++;
      retired += wasm._RetireCameraEncoder!(slots[id]!);
      return;
    }
    const packet = new Uint8Array(wasm.HEAP8.subarray(address, address + size));
    const pt = packet[1]! & 127;
    if (
      packet[0] !== 128 ||
      pt !== expected ||
      new DataView(packet.buffer).getUint32(8) !== (pt === 102 ? videoSSRC : audioSSRC)
    )
      wrong++;
    if (pt === 102 && packet[1]! & 128) markers++;
    bytes.push(packet);
    lengths.push(size);
    packetTypes[pt] = (packetTypes[pt] ?? 0) + 1;
  }
  const slots = [0, 1].map((id) => wasm.addFunction((address, size) => receive(id, address, size), 'vii'));
  /** 保持同步编码和输入字节形态。内存可能增长，分配后必须重新获取堆视图。 */
  function encode(data: Uint8Array, type: number) {
    const address = wasm._malloc(data.length);
    if (!address) throw new Error('无法申请摄像头测试帧');
    try {
      const before = lengths.length;
      wasm.HEAP8.set(data, address);
      expected = type;
      if (type === 102) wasm._YUVToRTP(address, data.length, videoSSRC);
      else wasm._EncodePcm(address, data.length, audioSSRC, type);
      if (!interrupt && lengths.length === before) wrong++;
    } finally {
      wasm._free(address);
    }
  }
  /** 固定图形和声波。先完整覆盖新旧输出，再独立验证回调重入，避免截断组影响正常组时钟。 */
  function frame(width: number, height: number, index: number) {
    const data = new Uint8Array(width * height * 1.5).fill(128);
    for (let y = 0; y < height; y++) {
      const row = width * y;
      data.fill(36 + (y % 130), row, row + width);
      const bar = row + ((index * 13) % (width - 56));
      data.fill(210, bar, bar + 56);
    }
    return data;
  }
  const rows = [];
  const beforeHeap = wasm.HEAP8.byteLength;
  try {
    for (let round = 0; round < 16; round++) {
      const width = 640;
      const height = 360;
      const before = query();
      // 与摄像头 init、软件回退各初始化一次对应。第二次初始化时第一份上下文仍未显式归还。
      if (wasm._InitEncoder(slots[0]!, width, height, 25) !== 0) throw new Error('基础采集初始化失败');
      const ready = query();
      current = 1;
      if (wasm._InitEncoder(slots[current]!, width, height, 25) !== 0) throw new Error('软件采集初始化失败');
      const switched = query();
      if (wasm._RetireCameraEncoder?.(slots[0]!)) wrong++;
      const first = markers;
      for (let n = 0; n < 3; n++) {
        const index = round * 3 + n;
        encode(frame(width, height, index), 102);
        const samples = Int16Array.from({ length: 160 }, (_, i) =>
          Math.round(6000 * Math.sin(((index * 160 + i) * 2 * Math.PI * 440) / 8000)),
        );
        for (const type of [0, 8, 114]) encode(new Uint8Array(samples.buffer), type);
      }
      if (markers - first < 3) wrong++;
      const sent = query();
      if (wasm._RetireCameraEncoder) {
        retired += wasm._RetireCameraEncoder(slots[current]!);
        if (wasm._RetireCameraEncoder(slots[current]!)) wrong++;
      }
      rows.push({ before, ready, switched, sent, stopped: query() });
    }
    const after = query();
    if (wasm._RetireCameraEncoder) {
      // 回调内释放不能破坏仍在运行的 C++ 栈。后续不应再交付同一帧，结束后需能再次开流。
      interrupt = true;
      for (const type of [102, 0, 8, 114]) {
        if (wasm._InitEncoder(slots[current]!, 320, 180, 25) !== 0) throw new Error('重入前初始化失败');
        encode(type === 102 ? frame(320, 180, 1) : new Uint8Array(320), type);
      }
    }
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await new Blob(bytes).arrayBuffer()));
    return {
      start,
      rows,
      after,
      last: query(),
      beforeHeap,
      afterHeap: wasm.HEAP8.byteLength,
      wrong,
      retired,
      interrupted,
      content: {
        markers,
        packetTypes,
        lengths,
        sha256: Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join(''),
      },
    };
  } finally {
    for (const pointer of slots) wasm.removeFunction(pointer);
  }
}
