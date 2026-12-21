/**
 * 页端模块的复编与运行供件核验。上行与完整编解码分开，计量前后与非计量运行件分别锁定整对 Emscripten 文件。
 * 历史实验从本机缓存读取，第一阶段只用项目内的 page64。两者均不修改原播放器、多线程目录或解码 Worker。
 */
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { project, sha256, within } from './runtime.ts';
import { compareWorkerMemory, inspectMemory, verifiedWorker } from './wasm-pair.ts';

const cache = within(project, '.cache');
const folder = within(cache, 'camera-encoder-v1');
const pageFolder = within(cache, 'page-codec-v1');
const compactFolder = within(cache, 'page-codec-64-v1');
const signatures = {
  before: [
    '3a8fdeb6ccd2c72c9ff9eca487091e2237fbc7ec9d172748b5e4325dab6c2d83',
    '9695dc9ac932f6e665159dc0385cb1842830285938f64e22cb15dfdb34d84987',
  ],
  after: [
    '2cb670e0dd28932923df3055af645218f6c3a0a90a40737047f9e0f49fe82d94',
    'af4f3eb91b08ac91f9e2ee9c1a8ed6e49e166e882e27c6bc70c4e99010a2063a',
  ],
  camera: [
    'eec9120ec75f58f1782ca21cdcfd2cd373ed6e6b781e061adb1ab3f0e1d98fd6',
    '6f1e4f6622fca2972c8cf5fc6728207384bd7df788c179538c6b40b994bdcc64',
  ],
  measured: [
    '1439269a32486b5e544cfd3572114d6bd5962dfd88f6fcb6ae1f4c221d031ea3',
    '994e02ee5e7770d5d74aa8cdb9562413da791debeea54bbdcb7f485a70bd8452',
  ],
  page: [
    'b1493299a73cada586304d3450c4ff95a0b5dd2b77988afd51bb41ca987ed7cd',
    '219448253087c12c6b12b09df8a91346f67074b129da1cb94de0622df554103e',
  ],
  // 两份低初值模块分别与同名 512 MiB 对照共享胶水摘要，二进制仍需逐个核验并比较内存声明以外的字节。
  measured64: [
    '1439269a32486b5e544cfd3572114d6bd5962dfd88f6fcb6ae1f4c221d031ea3',
    '20619b2b20ce0c4a6175db36804d130f97cff30747a7f97872436ce09e35bd92',
  ],
  page64: [
    'b1493299a73cada586304d3450c4ff95a0b5dd2b77988afd51bb41ca987ed7cd',
    '42d230965c2f04e547752230e9b6e9a1ec14205e496b327f717decf6f56ab6ba',
  ],
} as const;
export type CameraBuild = keyof typeof signatures;
const headers = {
  'camera-encoder.h': 'eb6fcb2ef475c574e349f18b8204195dbfa45ece70e9a5004fe9165acc1ccf85',
  'camera-heap.h': '0d7b6fe19b4d33fead68186ac949d6f5c062d7d536804210b72936b0f2f2d42c',
};

/** 从已选择的组读取整对字节，逐一检查头文件、摘要、内存页数与导出。不能把两个组各取一半。 */
function readPagePair(build: CameraBuild, root: string) {
  const compact = build === 'measured64' || build === 'page64';
  const page = compact || build === 'measured' || build === 'page';
  const files: Record<string, string> = { ...headers };
  if (page) files['page-decoder.h'] = '045aa70e81cb71cbb3d0243e39e445d6ceca1e47fc4063c5f023e27b41ab3eda';
  for (const [file, digest] of Object.entries(files)) {
    if (sha256(readFileSync(within(project, 'src/sdk/wasm/' + file))) !== digest)
      throw new Error('页端源码改动后须复编核对 ' + file);
  }
  /** 限定在明确的分组目录内，并验证解析后的真实路径。 */
  function read(index: 0 | 1) {
    const file = within(root, build + '/' + (index === 0 ? 'sdk.js' : 'sdk.wasm'));
    if (realpathSync(file) !== file || !lstatSync(file).isFile()) throw new Error('页端复编文件不能是链接');
    const bytes = readFileSync(file);
    if (sha256(bytes) !== signatures[build][index]) throw new Error('页端复编摘要不符 ' + build);
    return bytes;
  }
  const glue = read(0);
  const binary = read(1);
  const memory = inspectMemory(binary);
  if (memory.minimum !== (compact ? 1024 : 8192) || memory.maximum !== 32768)
    throw new Error('页端初始容量与分组不符或未保留 2 GiB 上限');
  const names = WebAssembly.Module.exports(new WebAssembly.Module(binary))
    .filter((item) => item.kind === 'function')
    .map((item) => item.name);
  const functions = [
    'InitEncoder',
    'YUVToRTP',
    'EncodePcm',
    'PushAvcStream',
    'InitDecoder',
    'PushVideoRTPPacket',
    'GetFirstRTPPacket',
    'StopRTPParse',
    'GetVideoStatistics',
    'SetWasmLogFlag',
    'SetPreferVideoFrameSize',
    'malloc',
    'free',
  ];
  if (
    !functions.every((key) => names.includes(key)) ||
    names.includes('CameraAllocatedBytes') !== ['before', 'after', 'measured', 'measured64'].includes(build) ||
    names.includes('RetirePageDecoder') !== page ||
    names.includes('RetireCameraEncoder') !== (build !== 'before')
  )
    throw new Error('页端模块导出与选择的实验不符');
  return { glue, binary };
}

/**
 * 历史实验仍需成套的本机缓存。64 MiB 与 512 MiB 每次都比较内存声明以外的字节，
 * 制作第一阶段的供件时也要先通过此检查，不能仅凭较小的内存声明判断两者业务相同。
 */
export function cameraPair(build: CameraBuild, staging?: string): ReturnType<typeof readPagePair> {
  const compact = build === 'measured64' || build === 'page64';
  const page = compact || build === 'measured' || build === 'page';
  const root = staging ?? (compact ? compactFolder : page ? pageFolder : folder);
  if (within(cache, root) !== root || realpathSync(root) !== root || !lstatSync(root).isDirectory())
    throw new Error('页端复编只允许本机缓存目录');
  const result = readPagePair(build, root);
  if (compact) {
    const base = cameraPair(build === 'page64' ? 'page' : 'measured');
    if (!result.glue.equals(base.glue)) throw new Error('页端两种初始容量必须使用同一份 JS 胶水');
    compareWorkerMemory(base.binary, result.binary);
  }
  return result;
}

/** 第一阶段独立构建只接受已复核的非计量 page64。解码 Worker 虽也从 64 MiB 开始，但两套回调表不能互换。 */
export function integratedPageCodec() {
  const root = within(project, 'vendor/media');
  return readPagePair('page64', root);
}

/** 原版页端使用 data URL。同名 Worker 只能作为二进制对照依据，不可直接借用它的 JS 工厂。 */
export function originalCameraBinary() {
  return verifiedWorker('original').get('sdk/multi/js/worker/wasm/sdk.wasm')!;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const compact = args[0] === '--page-codec-64';
  const page = compact || args[0] === '--page-codec';
  if (page) args.shift();
  if (args.length && (args.length !== 2 || args[0] !== '--staging')) throw new Error('请指定单个复编目录');
  const pageGroups: CameraBuild[] = compact ? ['measured64', 'page64'] : ['measured', 'page'];
  const groups: CameraBuild[] = page ? pageGroups : ['before', 'after', 'camera'];
  for (const key of groups) cameraPair(key, args.length ? resolve(args[1]!) : undefined);
  console.log(
    '页端复编核验通过',
    groups.join('、'),
    compact ? '均为 64 MiB，与 512 MiB 仅初始页数不同' : '均为 512 MiB',
  );
}
