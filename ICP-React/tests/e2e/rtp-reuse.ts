/**
 * 仅在隔离 Worker 连续重用同一个已加载模块。只进旧解复用回调，不把手工片段交给真实视频解码器。
 * 第一组比较 H.264 单包、聚合与分片、H.265 单包与分片的输出字节、帧型和时标。第二组只看停流后空间复用。
 */
import type { ModuleApi } from './wasm-codec';

export async function measureRtpReuse(load: () => Promise<ModuleApi>) {
  const wasm = await load();
  const cid = 730;
  const frames: { type: number; timestamp: number; bytes: number[] }[] = [];
  // 吞吐采样只累加数字，避免给每帧摘要分配 JS 数组并污染计时。
  let measuring = false;
  let emitted = 0;
  let bytes = 0;
  // 每轮只在回调期借用堆视图，提取合成片段。不得把媒体指针保存在 JS 后续异步任务中。
  const callback = wasm.addFunction((ptr, length, type, timestamp) => {
    if (measuring) {
      emitted++;
      bytes += length;
      return;
    }
    frames.push({ type, timestamp, bytes: Array.from(new Uint8Array(wasm.HEAP8.buffer, ptr, length)) });
  }, 'viiii');
  const buffer = wasm._malloc(1400);
  if (!buffer) throw new Error('本地 RTP 测试缓冲申请失败');
  let sequence = 0;
  const packet = new Uint8Array(1400);
  const fields = new DataView(packet.buffer);
  packet[0] = 0x80;
  fields.setUint32(8, 79031);

  /** 时间戳按原 RTP 网络字节序写入。复用一块输入，下一包覆盖时必须已由模块接管当前负载。 */
  function send(type: number, timestamp: number, payload: number[], length = payload.length + 12) {
    packet[1] = type;
    fields.setUint16(2, sequence++);
    fields.setUint32(4, timestamp);
    packet.set(payload, 12);
    wasm.HEAP8.set(packet.subarray(0, length), buffer);
    wasm._PushVideoRTPPacket(cid, buffer, length);
  }
  try {
    for (const group of [101, 102, 103]) wasm._SetWasmLogFlag(group, 0);
    wasm._InitDecoder(1, 0, 0, callback);
    // 特意让最后一包留在队列，检查下一次同号重开时不会复用它。以原件实际回调时标作为兼容依据。
    send(102, 0, [0x78, 0, 2, 0x67, 42, 0, 2, 0x68, 3]);
    send(102, 0, [0x65, 5, 6]);
    send(102, 3600, [0x7c, 0x81, 7, 8]);
    send(102, 3600, [0x7c, 0x41, 9, 10]);
    send(102, 7200, [0x41, 11]);
    send(102, 10800, [0x41, 12]);
    wasm._StopRTPParse(cid);
    send(104, 0, [64, 1, 22]);
    send(104, 3600, [98, 1, 0x93, 23]);
    send(104, 3600, [98, 1, 0x53, 24]);
    send(104, 7200, [2, 1, 25]);
    wasm._StopRTPParse(cid);

    // 连续提交合成 H.264 分片，接近 25 fps、4 Mbps 的每帧净负载。首批预热后每 500 帧独立计时。
    // 测量 JS 入堆、RTP 统计、C++ 组帧与同步回调的总耗时，不含 WebCodecs、绘制和网络。
    measuring = true;
    const samplesMs: number[] = [];
    for (let batch = 0; batch < 6; batch++) {
      const began = performance.now();
      for (let frame = 0; frame < 500; frame++) {
        const stamp = (batch * 500 + frame) * 3600;
        for (let i = 0; i < 17; i++) {
          const flag = i === 0 ? 0x80 : i === 16 ? 0x40 : 0;
          send(102, stamp, [0x7c, flag | (frame % 50 === 0 ? 5 : 1)], 1200);
        }
      }
      if (batch > 0) samplesMs.push(performance.now() - began);
    }
    wasm._StopRTPParse(cid);
    measuring = false;
    const continuous = { samplesMs, emitted, bytes };

    // 同一解码实例反复开始并在下一时间戳之前挂断。每轮 128 个合法长度分片，累计 49152 个包。
    // 保持在单实例内才能观测回收，若每次都 terminate，整个线性内存会随线程销毁，掩盖队列问题。
    const initial = wasm.HEAP8.byteLength;
    const sizes: number[] = [];
    const start = performance.now();
    for (let round = 0; round < 384; round++) {
      for (let i = 0; i < 128; i++) send(102, 3600 * round, [0x7c, i === 0 ? 0x81 : 1], 1200);
      wasm._StopRTPParse(cid);
      if ((round + 1) % 32 === 0) sizes.push(wasm.HEAP8.byteLength);
    }
    return { frames, continuous, initial, sizes, elapsedMs: performance.now() - start, packets: 384 * 128 };
  } finally {
    wasm._StopRTPParse(cid);
    wasm._free(buffer);
    wasm.removeFunction(callback);
  }
}

/**
 * 仅对新组测试大帧预算，同一时标内超限时连尾部一起放弃。使用旧的解复用回调观察结果，
 * 不向原版较小的固定输出区发送大帧，不把人为拼成的片段交给图像解码。最后复用同号验证恢复。
 */
export async function measureRtpBudget(load: () => Promise<ModuleApi>) {
  const wasm = await load();
  const cid = 731;
  const frames: { type: number; timestamp: number; length: number; last: number }[] = [];
  const packet = new Uint8Array(1200);
  const header = new DataView(packet.buffer);
  const buffer = wasm._malloc(packet.length);
  if (!buffer) throw new Error('合成 RTP 缓冲分配失败');
  const callback = wasm.addFunction((ptr, length, type, timestamp) => {
    frames.push({ type, timestamp, length, last: wasm.HEAP8[ptr + length - 1]! & 255 });
  }, 'viiii');
  let sequence = 0;
  packet[0] = 0x80;
  packet[1] = 102;
  header.setUint32(8, 79032);

  /** 每次发送后复用同一块输入。标记字节区分恢复后的帧，避免只看回调计数而漏掉前组残留。 */
  function send(timestamp: number, first: number, second: number, size = 14) {
    header.setUint16(2, sequence++);
    header.setUint32(4, timestamp);
    packet[12] = first;
    packet[13] = second;
    wasm.HEAP8.set(packet.subarray(0, size), buffer);
    wasm._PushVideoRTPPacket(cid, buffer, size);
  }
  try {
    for (const group of [101, 102, 103]) wasm._SetWasmLogFlag(group, 0);
    wasm._InitDecoder(1, 0, 0, callback);
    // 分片后的 1900 包超过 2 MiB 输出，3800 包超过 4 MiB 的输入预算。下一组只有一个小单包。
    for (const count of [1900, 3800]) {
      // 原 extractFrames 会忽略首个关键帧前的预测帧。先以 IDR 打开回调，再跨时标回绕进入超限组，
      // 否则即使错误交付了一张超大预测帧，也可能被首帧门限挡住而误判成功。
      send(0xfffff1f0, 0x65, 16);
      for (let i = 0; i < count; i++) {
        const flag = i === 0 ? 0x81 : i === count - 1 ? 0x41 : 1;
        send(0, 0x7c, flag, 1200);
      }
      send(0, 0x41, 99);
      send(3600, 0x65, count / 100);
      send(7200, 0x41, 77);
      send(10800, 0x41, 88);
      wasm._StopRTPParse(cid);
    }
    return frames;
  } finally {
    wasm._StopRTPParse(cid);
    wasm._free(buffer);
    wasm.removeFunction(callback);
  }
}
