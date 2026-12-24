/**
 * 第一阶段原生解码回环。Node 只给 Emscripten 提供 web 环境标志和指定的本地字节。
 * 默认验证仓库中的运行供件。指定 --staging 时额外检查同批计量、内存对照，不从其它缓存猜测版本。
 * 不访问 WebSocket、设备或服务器，只输出合成数据的数量和分配器水位。
 */
import assert from 'node:assert/strict';
import { compareRtpInput } from './compare-rtp-input.ts';
import { verifyWorkerStart } from './worker-start.ts';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { integratedPageCodec } from '../../build/camera-pair.ts';
import { project, within } from '../../build/runtime.ts';
import { sessionCodecs, sessionDirectory, verifySessionStaging } from '../../build/session-codec.ts';
import { integratedWorker } from '../../build/wasm-pair.ts';
import { roundTripCodec, type ModuleApi, type CodecResult } from '../e2e/wasm-codec.ts';
import { inspectDecoderHeap } from '../e2e/page-decoder-heap.ts';
import { measureRtpBudget, measureRtpReuse } from '../e2e/rtp-reuse.ts';

type Measured = ModuleApi & { _CameraAllocatedBytes(): number };
type Page = ModuleApi & {
  _PushPageRTPPacket(owner: number, mode: number, cid: number, ptr: number, length: number): void;
  _StopPageRTPParse(owner: number, cid: number): void;
  _RetirePageDecoder(): number;
  _CameraAllocatedBytes?(): number;
};

// 只在此独立进程使用。工厂预先拿到配对文件的完整字节，不能兜底向任何 URL 请求数据。
Object.assign(globalThis, { window: {}, document: { currentScript: null } });

/** 目录必须先通过同批签名和文件类型核对。每次试验创建独立内存和函数表，避免前一项残留影响计量。 */
function factory<T extends ModuleApi = ModuleApi>(directory: string, printErr: () => void = () => undefined) {
  return async (): Promise<T> => {
    const create = (await import(pathToFileURL(within(directory, 'sdk.js')).href)).default;
    return create({ wasmBinary: readFileSync(within(directory, 'sdk.wasm')), print() {}, printErr });
  };
}

/** 与修复前的同角色逐包对照。增长后的绝对容量取决于 FFmpeg 已占空间，只校验旧视图和实际输出。 */
function compareLoop(run: CodecResult, previous: CodecResult, initialMiB: number) {
  assert.equal(run.initial, initialMiB * 1024 ** 2);
  assert.equal(run.growth.from, run.initial);
  assert.equal(run.growth.detached, initialMiB === 64);
  if (initialMiB === 64) assert.ok(run.growth.to > run.initial);
  else assert.equal(run.growth.to, run.initial);
  assert.equal(run.invalid, 0);
  assert.equal(run.audio, 48);
  assert.equal(run.video, 15);
  for (const key of ['output', 'times', 'released'] as const) assert.deepEqual(run[key], previous[key]);
}

/**
 * 以相同的 32 位 cid 交错播放两份 AMR-NB。逐包复制回调的 160 个样本与独立播放对照。
 * 模拟播放器在第一个回调中停止并重开，旧调用退出前仍可读自己的 PCM，函数表项最后统一归还。
 */
async function verifySessions(directory: string, measured: boolean) {
  const wasm = await factory<Page>(directory)();
  const allocated = () => wasm._CameraAllocatedBytes?.();
  assert.equal(typeof wasm._CameraAllocatedBytes, measured ? 'function' : 'undefined');
  const initial = allocated();
  const cid = 111;
  const ptr = wasm._malloc(1200);
  assert.ok(ptr);
  let seen: Uint8Array | undefined;
  let reopen = false;
  let audioCount = 0;
  const pictures: number[][] = [];
  const demux = wasm.addFunction((address, size, type, timestamp) => {
    assert.equal(size, 6);
    pictures.push([wasm.HEAP8[address + size - 1]! & 255, type, timestamp]);
  }, 'viiii');
  const audio = wasm.addFunction((address, size, target) => {
    assert.equal(size, 320);
    assert.equal(target, cid);
    const sample = Uint8Array.from(wasm.HEAP8.subarray(address, address + size));
    audioCount++;
    if (reopen) {
      reopen = false;
      wasm._StopPageRTPParse(1, cid);
      play(1, 1, 0);
      assert.deepEqual(Uint8Array.from(wasm.HEAP8.subarray(address, address + size)), sample);
    }
    seen = sample;
  }, 'viii');
  for (const flag of [101, 102, 103]) wasm._SetWasmLogFlag(flag, 0);
  const baseline = allocated();

  /** 内容与浏览器双路对照相同，RTP 整数参数保持一致，只有私有 owner 能选择独立预测历史。 */
  function play(owner: number, slot: number, index: number) {
    const bytes = new Uint8Array(45);
    const view = new DataView(bytes.buffer);
    bytes.set([128, 114]);
    view.setUint16(2, index + 1);
    view.setUint32(4, 1600 + 160 * index);
    view.setUint32(8, 100000 + slot);
    bytes.set([240, 60], 12);
    for (let i = 14; i < 45; i++) bytes[i] = (i * 31 + slot * 87 + index * 3) & 255;
    bytes[44] = bytes[44]! & 240;
    wasm.HEAP8.set(bytes, ptr);
    seen = undefined;
    wasm._PushPageRTPPacket(owner, 0, cid, ptr, bytes.length);
    assert.ok(seen);
    return seen;
  }

  /** 不送人工视频给软解。特意让另一条路使用不同时间戳，错用全局 last_ts 会提前交付。 */
  function video(owner: number, stamp: number, tag: number) {
    const bytes = new Uint8Array(14);
    const view = new DataView(bytes.buffer);
    bytes.set([128, 102]);
    view.setUint16(2, tag);
    view.setUint32(4, stamp);
    bytes.set([0x65, tag], 12);
    wasm.HEAP8.set(bytes, ptr);
    wasm._PushPageRTPPacket(owner, 1, cid, ptr, bytes.length);
  }

  /** 6,000 片超过 4 MiB 输入预算。只保留有限组帧空间，计量件还包含原码率统计的一秒滑窗。 */
  function oversized(owner: number) {
    const bytes = new Uint8Array(1200);
    const view = new DataView(bytes.buffer);
    bytes.set([128, 102]);
    view.setUint32(4, 3600);
    for (let index = 0; index < 6000; index++) {
      bytes.set([0x7c, index === 0 ? 129 : 1], 12);
      view.setUint16(2, index);
      wasm.HEAP8.set(bytes, ptr);
      wasm._PushPageRTPPacket(owner, 1, cid, ptr, bytes.length);
    }
    const peak = allocated();
    video(owner, 7200, 31);
    video(owner, 10800, 32);
    wasm._StopPageRTPParse(owner, cid);
    return peak;
  }
  try {
    wasm._InitDecoder(0, 0, audio, demux);
    const ready = allocated();
    const expected = [0, 1].map((slot) => {
      const values = Array.from({ length: 12 }, (_, index) => play(1, slot, index));
      wasm._StopPageRTPParse(1, cid);
      return values;
    });
    assert.notDeepEqual(expected[0], expected[1]);
    let active: number | undefined;
    for (let round = 0; round < 32; round++) {
      for (let index = 0; index < 12; index++)
        for (let slot = 0; slot < 2; slot++) {
          assert.deepEqual(play(slot + 1, slot, index), expected[slot]![index]);
        }
      active = allocated();
      for (const owner of [2, 2, 1]) wasm._StopPageRTPParse(owner, cid);
      assert.equal(allocated(), ready);
    }
    reopen = true;
    assert.deepEqual(play(1, 0, 0), expected[0]![0]);
    assert.deepEqual(play(1, 1, 1), expected[1]![1]);
    wasm._StopPageRTPParse(1, cid);
    assert.equal(audioCount, 24 + 32 * 24 + 3);
    assert.equal(allocated(), ready);
    video(1, 0, 11);
    video(2, 36000, 21);
    assert.deepEqual(pictures, []);
    video(1, 3600, 12);
    video(2, 39600, 22);
    wasm._StopPageRTPParse(1, cid);
    assert.ok(wasm.UTF8ToString(wasm._GetVideoStatistics(cid)).startsWith(cid + '|'));
    video(2, 43200, 23);
    wasm._StopPageRTPParse(2, cid);
    assert.equal(wasm.UTF8ToString(wasm._GetVideoStatistics(cid)), 'cid not found (cid:111)');
    assert.deepEqual(pictures, [
      [11, 5, 3600],
      [21, 5, 39600],
      [22, 5, 43200],
    ]);
    assert.equal(allocated(), ready);
    const peak = oversized(1);
    if (peak !== undefined && ready !== undefined) assert.ok(peak - ready < 5 * 1024 ** 2);
    assert.deepEqual(pictures.slice(3), [[31, 5, 10800]]);
    assert.equal(allocated(), ready);
    assert.equal(wasm._RetirePageDecoder(), 1);
    assert.equal(wasm._RetirePageDecoder(), 0);
    assert.equal(allocated(), baseline);
    console.log('页端同号开停', { audioCount, initial, baseline, ready, active, peak, idle: allocated() });
  } finally {
    for (const owner of [1, 2]) wasm._StopPageRTPParse(owner, cid);
    wasm._RetirePageDecoder();
    wasm._free(ptr);
    wasm.removeFunction(audio);
    wasm.removeFunction(demux);
  }
  assert.equal(allocated(), initial);
}

/** 单线程解码器只随线程退出。显式再次初始化时仍要归还所有首次使用时建立的上下文。 */
async function verifyWorkerHeap(directory: string) {
  const wasm = await factory<Measured>(directory)();
  const ptr = wasm._malloc(172);
  assert.ok(ptr);
  let count = 0;
  const audio = wasm.addFunction((_address, size, cid) => {
    assert.equal(size, 320);
    assert.equal(cid, 20);
    count++;
  }, 'viii');
  const bytes = new Uint8Array(172).fill(255);
  bytes.set([128, 0]);
  const baseline = wasm._CameraAllocatedBytes();
  let active = 0;
  try {
    for (let index = 0; index < 32; index++) {
      wasm._InitDecoder(1, 0, audio, 0);
      assert.equal(wasm._CameraAllocatedBytes(), baseline);
      // 启用 PCMA、PCMU 前先发一个填充位无有效长度的包，不能产出错误音频或创建上下文。
      bytes.set([160, 0]);
      bytes[171] = 0;
      wasm.HEAP8.set(bytes, ptr);
      wasm._PushVideoRTPPacket(20, ptr, bytes.length);
      assert.equal(wasm._CameraAllocatedBytes(), baseline);
      bytes.set([128, index % 2 === 0 ? 0 : 8]);
      bytes[171] = 255;
      wasm.HEAP8.set(bytes, ptr);
      wasm._PushVideoRTPPacket(20, ptr, bytes.length);
      active = wasm._CameraAllocatedBytes();
      assert.ok(active > baseline);
      wasm._StopRTPParse(20);
    }
    wasm._InitDecoder(1, 0, audio, 0);
    assert.equal(count, 32);
    assert.equal(wasm._CameraAllocatedBytes(), baseline);
    console.log('专用线程重复初始化', { count, baseline, active, idle: wasm._CameraAllocatedBytes() });
  } finally {
    wasm._free(ptr);
    wasm.removeFunction(audio);
  }
}

/** 全部组别都比较真实回环。再验证尾包释放与大帧预算，计量分支单独检查实际占用字节。 */
async function checkGroup(
  folder: string,
  role: 'page' | 'worker',
  size: 64 | 512,
  measured: boolean,
  previous: CodecResult,
  rtp: Awaited<ReturnType<typeof measureRtpReuse>>,
) {
  const name = role + size + (measured ? '-measured' : '');
  const directory = within(folder, name);
  const load = factory(directory);
  const loop = await roundTripCodec(load);
  compareLoop(loop, previous, size);
  const result = await measureRtpReuse(load);
  assert.deepEqual(result.frames, rtp.frames);
  assert.equal(result.continuous.emitted, 2999);
  assert.equal(result.continuous.bytes, rtp.continuous.bytes);
  assert.equal(result.sizes.length, 12);
  assert.ok(result.sizes.every((bytes) => bytes === size * 1024 ** 2));
  assert.deepEqual(
    await measureRtpBudget(load),
    [19, 38].flatMap((last) => [
      { type: 5, timestamp: 0, length: 6, last: 16 },
      { type: 5, timestamp: 7200, length: 6, last },
      { type: 1, timestamp: 10800, length: 6, last: 77 },
    ]),
  );
  if (role === 'worker' && size === 64 && !measured)
    console.log('专用堆入包对照', JSON.stringify(await compareRtpInput(load)));
  if (role === 'page') {
    await verifySessions(directory, measured);
    if (measured) {
      const heap = await inspectDecoderHeap(factory<Measured>(directory));
      assert.equal(heap.pcm, 32);
      assert.equal(heap.unexpected, 0);
      assert.equal(heap.retired, 32);
      assert.equal(heap.last, heap.start);
      assert.ok(heap.rows.every((row) => row.idle === heap.baseline));
      assert.ok(heap.tail.length === 16 && heap.tail.every((bytes) => bytes === heap.baseline));
      assert.deepEqual(heap.reentrant, { previous: 1, next: 1, repeated: 0, delivered: 1, after: heap.baseline });
      assert.deepEqual(
        heap.pictures.map((picture) => picture.last),
        [11, 21, 22],
      );
      console.log('旧接口分配器', heap.rows[0]);
    }
  } else {
    // 单独实例只计 FFmpeg 写到错误通道的次数，不保存原文或把故意触发的诊断当作真实播放错误。
    let diagnostics = 0;
    const startup = await factory(directory, () => diagnostics++)();
    verifyWorkerStart(startup, () => diagnostics);
    if (measured) await verifyWorkerHeap(directory);
    console.log(name, '起播统计、同帧分片、参数恢复和超时通过');
  }
  console.log(name, '回环与尾包通过', { audio: loop.audio, video: loop.video, tailPackets: result.packets });
}

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--staging')) throw new Error('请指定 --staging 和完整复编目录');
const supplied = within(project, 'vendor/media');
const staged = args.length ? verifySessionStaging(args[1]!) : undefined;
if (!staged) sessionCodecs();
// 即使只复核暂存件也必须核验上一版真实对照。不得用本轮输出和自己比。
integratedPageCodec();
integratedWorker();
const control = factory(within(supplied, 'rtp'));
const rtp = await measureRtpReuse(control);
assert.equal(rtp.frames.length, 5);
for (const role of ['page', 'worker'] as const) {
  const folder = staged ?? sessionDirectory(role);
  const previous = await roundTripCodec(role === 'page' ? factory(within(supplied, 'page64')) : control);
  await checkGroup(folder, role, 64, false, previous, rtp);
  if (!staged) continue;
  await checkGroup(folder, role, 64, true, previous, rtp);
  await checkGroup(folder, role, 512, false, previous, rtp);
  await checkGroup(folder, role, 512, true, previous, rtp);
}
