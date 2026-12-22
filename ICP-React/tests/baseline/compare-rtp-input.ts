/**
 * 同一份 64 MiB 原生解码器的输入对照。固定合成分片，不涉及显示、主线程或网络。
 * 交替运行，计时含 JS 到堆复制、原生 RTP 统计和组帧，不把本项耗时当成浏览器帧率。
 */
import assert from 'node:assert/strict';
import { createRtpInput, withCodecInput } from '../../src/sdk/noplugin/lifecycle/worker-codec.ts';
import type { ModuleApi } from '../e2e/wasm-codec.ts';

/** 同一时标切分 17 个 1200 字节包，每 50 帧为一次独立访问。用原 demux 回调逐帧核对长度与正文摘要。 */
export async function compareRtpInput(load: () => Promise<ModuleApi>) {
  const wasm = await load();
  const cid = 708;
  const frames = 3000;
  const fragments = 17;
  const packet = new Uint8Array(1200);
  const header = new DataView(packet.buffer);
  packet.set([128, 102]);
  header.setUint32(8, 33442);
  let emitted = 0;
  let totalBytes = 0;
  let checksum = 0;
  let full = false;
  // 正文摘要只在首轮预热中计算。其余轮次不扫整帧，避免掩盖两种入堆方式本身的差异。
  const callback = wasm.addFunction((address, length, type, stamp) => {
    emitted++;
    totalBytes += length;
    if (full) {
      checksum = (checksum + type + stamp) >>> 0;
      for (let i = address; i < address + length; i++) checksum = (Math.imul(checksum, 31) + wasm.HEAP8[i]!) >>> 0;
    }
  }, 'viiii');
  for (const flag of [101, 102, 103]) wasm._SetWasmLogFlag(flag, 0);
  wasm._InitDecoder(1, 0, 0, callback);

  /** 计数器只包含 JS 输入区，FFmpeg 内部的分配不经过这两个外部方法。 */
  function run(reuse: boolean) {
    const input = createRtpInput();
    let allocations = 0;
    let releases = 0;
    const heap = {
      get HEAP8() {
        return wasm.HEAP8;
      },
      _malloc(size: number) {
        allocations++;
        return wasm._malloc(size);
      },
      _free(pointer: number) {
        releases++;
        wasm._free(pointer);
      },
      _PushVideoRTPPacket: wasm._PushVideoRTPPacket.bind(wasm),
    };
    const submit = (address: number, length: number) => heap._PushVideoRTPPacket(cid, address, length);
    checksum = totalBytes = emitted = 0;
    const start = performance.now();
    try {
      for (let frame = 0; frame < frames; frame++) {
        header.setUint32(4, frame * 3600);
        const nal = frame % 50 === 0 ? 5 : 1;
        for (let part = 0; part < fragments; part++) {
          const end = part === fragments - 1;
          header.setUint16(2, frame * fragments + part);
          packet[1] = end ? 230 : 102;
          packet[12] = 0x7c;
          packet[13] = nal | (part === 0 ? 128 : 0) | (end ? 64 : 0);
          packet[14] = frame;
          packet[15] = part;
          if (reuse) input.push(heap, cid, packet);
          else withCodecInput(heap, packet, submit);
        }
      }
    } finally {
      input.release();
      wasm._StopRTPParse(cid);
    }
    const elapsedMs = performance.now() - start;
    assert.equal(emitted, frames - 1);
    assert.equal(allocations, reuse ? 1 : frames * fragments);
    assert.equal(releases, allocations);
    return { elapsedMs, allocations, releases, content: { emitted, totalBytes, checksum } };
  }

  try {
    full = true;
    const a = run(false),
      b = run(true);
    assert.deepEqual(a.content, b.content);
    full = false;
    const oldMs: number[] = [];
    const newMs: number[] = [];
    for (let round = 0; round < 8; round++) {
      for (const reuse of [round % 2 === 0, round % 2 !== 0]) {
        const value = run(reuse);
        assert.equal(value.content.totalBytes, a.content.totalBytes);
        (reuse ? newMs : oldMs).push(Number(value.elapsedMs.toFixed(2)));
      }
    }
    return {
      packets: frames * fragments,
      previous: a.allocations,
      current: b.allocations,
      content: b.content,
      oldMs,
      newMs,
    };
  } finally {
    wasm.removeFunction(callback);
  }
}
