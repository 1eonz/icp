/**
 * 本机 Worker 复编对照。保留锁定 .090 的入口与上级 ABI，只有显式选择的浏览器验证读取缓存。
 * Emscripten 的底层导入导出会随版本变化，绝不能将旧 JS 胶水与复编的 WASM 混用。
 */
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { project, sha256, targets, verifyResource, within } from './runtime.ts';

export type WorkerBuild = 'original' | '512' | '64' | 'rtp';
/** RTP 组与 64 使用相同内存档位，但 C++ 组帧实现不同，禁止混入仅修改初始页数的对照。 */
export function workerInitialMiB(build: WorkerBuild) {
  return build === '64' || build === 'rtp' ? 64 : 512;
}
const compiled = ['512', '64'] as const;
const cache = within(project, '.cache');
const pair = within(cache, 'wasm-pair');
const relative = 'sdk/multi/js/worker/wasm/';
const scripts = ['sdk.js', 'sdk.wasm'] as const;
const glue = '5bd11cf741d868bce42cd5d0fbfa6fa02a23317e741fac0ec15e8a4e7cec9453';
const binaries = {
  rtp: '23bf8c106c54eb146fc81df27092ae200b26419d6add9c1833b8e851cf0b2119',
  original: 'fbbbb9ed0e3b33058cec7ecb376dcab6b50fe3dbdf6f9ee20bb2020497630ae7',
  '512': '3671bfcb7fd9c6129aadf1afe8373c76ce8ab659b6f66aed6b93325d17fd9562',
  '64': '340aeac7acc8810c3898ad1ef6a3dbc7b2acde40f78fab6e9a1d654c7d85562f',
};
// 新模块与对照导入导出表一致，但 FFmpeg 表的静态地址改变，必须同时使用本次链接产生的胶水。
const rtpGlue = 'a5bd56bd3aa5d35d3753700086efb54239bf087fa54df6fc7f56382c634ce466';
const originalGlue = '3fba2762aad8018f46152800578faf8fb84d49adbb45b5c324b7bcbb9097cf1e';
// 构建源按 build.sh 原名导出，WASM 导出表中的名字不带 JS 包装器使用的前导下划线。
const functions = [
  'SetWasmLogFlag',
  'SetPreferVideoFrameSize',
  'StopRTPParse',
  'EncodePcm',
  'GetFirstRTPPacket',
  'InitDecoder',
  'PushAvcStream',
  'InitEncoder',
  'YUVToRTP',
  'PushVideoRTPPacket',
  'GetVideoStatistics',
  'malloc',
  'free',
];

/** 只允许核对过的条件。避免拼写错误时静默使用原版，导致内存实验分组失真。 */
export function workerBuild(value: string | undefined): WorkerBuild {
  if (value === 'original' || value === '512' || value === '64' || value === 'rtp') return value;
  throw new Error('复编对照组须明确选择 original、512、64 或 rtp');
}

/**
 * 构建、预览和浏览器验证共用同一个显式选择入口。缺省仍用锁定原件，重复选项或错误值直接拒绝。
 * allow 只由命令入口决定，防止普通站点、单播放器候选或工作台冒烟误用复编文件。
 */
export function workerOption(options: string[], allow: boolean) {
  const choices = options.filter((option) => option === '--wasm' || option.startsWith('--wasm='));
  if (!choices.length) return undefined;
  if (!allow || choices.length !== 1) throw new Error('当前命令不允许该单线程 Worker 组合或重复选择');
  return workerBuild(choices[0]!.slice('--wasm='.length));
}

/**
 * 只读解析第 5 节（内存声明）的单个非共享内存。数字是无符号变长整数，单位为 64 KiB 页。
 * 仅支持当前格式。导入内存、多块内存、共享内存及未知声明都不能当成本实验的 Worker。
 */
export function inspectMemory(bytes: Uint8Array) {
  let position = 8;
  /** 每个字节的低七位为有效值，最高位表示后面还有一段，32 位字段最多五字节。 */
  function integer(limit: number) {
    let value = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      if (position >= limit) throw new Error('WASM 数值缺少后续字节');
      const byte = bytes[position++]!;
      if (shift === 28 && byte > 15) throw new Error('WASM 数值超出 32 位');
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    throw new Error('WASM 数值过长');
  }

  if (Buffer.from(bytes.subarray(0, 8)).toString('hex') !== '0061736d01000000') throw new Error('WASM 文件头不符');
  while (position < bytes.length) {
    const id = bytes[position++]!;
    const length = integer(bytes.length);
    const end = position + length;
    if (end > bytes.length) throw new Error('WASM 分节长度不符');
    if (id === 5) {
      if (integer(end) !== 1 || integer(end) !== 1) throw new Error('需要单个指定上限的非共享内存');
      const start = position;
      const minimum = integer(end);
      const after = position;
      const maximum = integer(end);
      if (position !== end || minimum > maximum) throw new Error('内存声明不符');
      return { minimum, maximum, start, after };
    }
    position = end;
  }
  throw new Error('找不到 WASM 模块自有内存声明');
}

/** 逐字节比较初始页数字段之前和之后的全部内容。保持运行时、数据段、导出表与最大内存一致。 */
export function compareWorkerMemory(large: Buffer, small: Buffer) {
  const first = inspectMemory(large);
  const second = inspectMemory(small);
  if (first.minimum !== 8192 || second.minimum !== 1024 || first.maximum !== 32768 || second.maximum !== 32768)
    throw new Error('复编内存应分别从 512 与 64 MiB 开始，最大 2 GiB');
  if (
    first.start !== second.start ||
    first.after !== second.after ||
    !large.subarray(0, first.start).equals(small.subarray(0, second.start)) ||
    !large.subarray(first.after).equals(small.subarray(second.after))
  )
    throw new Error('复编模块在初始页数以外存在差异');
}

/** 从已核对的摘要推导响应清单。保留原始文件组合，复编不影响 UMP、页面内联 WASM 和多线程目录。 */
export function workerSignatures(build: WorkerBuild) {
  return new Map([
    [relative + 'sdk.js', build === 'original' ? originalGlue : build === 'rtp' ? rtpGlue : glue],
    [relative + 'sdk.wasm', binaries[build]],
  ]);
}

/** 读取并校验同一组的两个文件，核对 WASM 确实可以编译并导出约定业务函数，不执行模块内代码。 */
function readGroup(build: WorkerBuild, folder: string) {
  const responses = new Map<string, Buffer<ArrayBuffer>>();
  const signatures = workerSignatures(build);
  for (const name of scripts) {
    const path = relative + name;
    const resource = targets.get(path)!;
    verifyResource(resource);
    const file = build === 'original' ? resource.source : within(folder, build + '/' + name);
    if (build !== 'original' && (realpathSync(file) !== file || !lstatSync(file).isFile()))
      throw new Error('不允许从链接或非文件读取复编结果');
    const bytes = readFileSync(file);
    if (sha256(bytes) !== signatures.get(path)) throw new Error('未登记的 Worker 文件 ' + build + '/' + name);
    responses.set(path, bytes);
  }
  const binary = responses.get(relative + 'sdk.wasm')!;
  const module = new WebAssembly.Module(binary);
  const table = WebAssembly.Module.exports(module);
  for (const name of functions) {
    if (!table.some((entry) => entry.name === name && entry.kind === 'function'))
      throw new Error('复编 Worker 缺少原接口 ' + name);
  }
  const memory = inspectMemory(binary);
  if (memory.minimum !== workerInitialMiB(build) * 16 || memory.maximum !== 32768)
    throw new Error('Worker 内存声明与构建条件不一致');
  return { responses, binary };
}

/** 旧候选和第一阶段共用同一对已核验的单线程实现。源码修改后必须同时复编、核验胶水和二进制。 */
function readRtpPair(folder: string) {
  const header = readFileSync(within(project, 'src/sdk/wasm/rtp-frame.h'));
  if (sha256(header) !== '5268380a8b9ba577ea20b475a2bc89a28da0ce99dfa5ef2812c3a64b4c315e76')
    throw new Error('RTP 源码变更后需重新复编并核对摘要');
  return readGroup('rtp', folder).responses;
}

/** 第一阶段只从工程内登记的输入读取，干净检出不要求 Emscripten 或历史实验缓存。 */
export function integratedWorker() {
  return readRtpPair(within(project, 'vendor/media'));
}

/**
 * 仅给本机测试服务返回两个同名响应。普通对照不依赖本地编译工具或产物。
 * 接收暂存目录仅用于 Python 编译成功后、移动到缓存前的复核，不允许越过当前工程缓存。
 */
export function verifiedWorker(
  build: WorkerBuild,
  folder = build === 'rtp' ? within(cache, 'wasm-rtp-23bf8c10') : pair,
) {
  const original = readGroup('original', folder);
  if (build === 'original') return original.responses;
  if (within(cache, folder) !== folder || realpathSync(folder) !== folder) throw new Error('复编目录不是本机缓存');
  // 独立校验新源码与产物的对应关系。不把缓存内另一个 64 MiB 文件当作 RTP 优化组。
  if (build === 'rtp') return readRtpPair(folder);
  const groups = new Map(compiled.map((key) => [key, readGroup(key, folder)]));
  compareWorkerMemory(groups.get('512')!.binary, groups.get('64')!.binary);
  return groups.get(build)!.responses;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const rtp = args[0] === '--rtp';
  if (rtp) args.shift();
  if (args.length && (args.length !== 2 || args[0] !== '--staging')) throw new Error('不支持的复编核查参数');
  verifiedWorker(rtp ? 'rtp' : '64', args.length ? resolve(args[1]!) : undefined);
  if (rtp) console.log('单线程 Worker RTP 复编核验通过，初始 64 MiB');
  else console.log('单线程 Worker 复编核验通过，两个模块只有初始页数不同，JS 胶水相同');
}
