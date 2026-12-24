/**
 * 单线程按需解码供件的锁定与核验。普通组合构建只读项目内两对 64 MiB 运行件，
 * 独立离线复编另校验同批次的计量对照和 512 MiB 控制组。两种入口都不从缓存选择最新版本。
 */
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { project, sha256, within } from './runtime.ts';
import { compareWorkerMemory, inspectMemory } from './wasm-pair.ts';

const local = within(project, '.cache');
type Role = 'page' | 'worker';
type Group = `${Role}${64 | 512}${'' | '-measured'}`;

/** 两轮复编中页端与 v1 逐字节一致，直接复用原件。线程使用独立 v2 配对，便于保留整套旧件作对照。 */
export function sessionDirectory(role: Role) {
  return within(project, role === 'page' ? 'vendor/media/sessions-v1' : 'vendor/media/sessions-v2');
}

// 下列记录来自经过两次独立复编和字节回环的同一批原生版本。变更源码或工具时必须先重新核验。
const inputs = {
  'build/wasm-rebuild.py': 'ebd2d2549c89ac6023102753f6d1e791513fb1e43214af3b8fb87deb18ffb1d1',
  'build/wasm-sessions.py': 'e5d549fbb0a43b7071feb12988dca70bcedde286076e06d8e079d113cd6943f2',
  'src/sdk/wasm/worker-start.h': '583372b63a7613d50e6ca8f565bfc70459436772c898124a8c5be02b17904947',
  'src/sdk/wasm/lazy-codec.h': 'ff6d3169f7f86992e9aece81dc42af4b68cb0b24410cd07f8668333a31ef2441',
  'src/sdk/wasm/page-sessions.h': '858aa4d3484d26a7a69a5ab30788f257c60230d91cf9b251613a789b9a620ec3',
  'src/sdk/wasm/rtp-frame.h': '5268380a8b9ba577ea20b475a2bc89a28da0ce99dfa5ef2812c3a64b4c315e76',
  'src/sdk/wasm/page-decoder.h': '045aa70e81cb71cbb3d0243e39e445d6ceca1e47fc4063c5f023e27b41ab3eda',
  'src/sdk/wasm/camera-encoder.h': 'eb6fcb2ef475c574e349f18b8204195dbfa45ece70e9a5004fe9165acc1ccf85',
  'src/sdk/wasm/camera-heap.h': '0d7b6fe19b4d33fead68186ac949d6f5c062d7d536804210b72936b0f2f2d42c',
} as const;
const signatures: Record<Group, readonly [string, string]> = {
  page64: [
    'bcf488505432e6b2127c7fb1cf130a6823e2b2d00d6d29aa4d6c0c8ae2d6a401',
    '6c3341fc82306a732916fa0236986c9da9d15fc201a2644fb1c25559a18ad7fb',
  ],
  'page64-measured': [
    '41c8a07440be2e2606dfc64d5781ef63a86e7a47dd44d18b9fc2084bffe0d5f8',
    '42917e7f245511705599311e7b0ae9ccab2dcfef678d2a5d1faccff695346477',
  ],
  page512: [
    'bcf488505432e6b2127c7fb1cf130a6823e2b2d00d6d29aa4d6c0c8ae2d6a401',
    '8f780cb12f3dc10ae2311bf85cdece9364c547f65f9e5ce82aae1f62667e6933',
  ],
  'page512-measured': [
    '41c8a07440be2e2606dfc64d5781ef63a86e7a47dd44d18b9fc2084bffe0d5f8',
    '7d39f2fe38517341d5e2abad1c35090622d8c4c9a60505bb80a2a1406b188576',
  ],
  worker64: [
    'd009d80854f7346e1bce44236434e4fa7bcfc9af2be7dab7a1d506e40a8be6de',
    '9ccbfb1a6c4531216ef2db7b1821880c593c1f0b1f47d0ad2813d17057a554d9',
  ],
  'worker64-measured': [
    'eb98aee0a5a32c1aa49afc5c8a82801e7968acde24b1345fc30ce211e8cae7b1',
    '23fa988dc8b86b84b4c10ae72aedd977c557def6f2ab5ebb5d6a68832ead99bb',
  ],
  worker512: [
    'd009d80854f7346e1bce44236434e4fa7bcfc9af2be7dab7a1d506e40a8be6de',
    '28102e7070fd040ff88c41c1e68ca0d0622a58dfdcf1b4a7655c0b08ebceca20',
  ],
  'worker512-measured': [
    'eb98aee0a5a32c1aa49afc5c8a82801e7968acde24b1345fc30ce211e8cae7b1',
    'cae3ec4258300be785cab31aef3b8488d32fd18baf0f05a1b9ef8afc0552a16c',
  ],
};
const common = [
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
const pageOnly = ['RetireCameraEncoder', 'RetirePageDecoder', 'PushPageRTPPacket', 'StopPageRTPParse'];

/** 源码和编译装配位置一起锁定。老工程及工具包均只在复编命令中读取，日常验证不依赖它们。 */
function checkInputs() {
  for (const [file, hash] of Object.entries(inputs)) {
    if (sha256(readFileSync(within(project, file))) !== hash)
      throw new Error('原生编解码源码变更后必须复编核验 ' + file);
  }
}

/** 同名 JS 只能与本组二进制配对。拒绝错位的初始页数、外部链接、缺少的私有入口及误带计量接口。 */
function readPair(folder: string, group: Group) {
  const page = group.startsWith('page');
  const measured = group.endsWith('-measured');
  const compact = group.includes('64');
  /** 逐个检查字节和真实路径，不允许两个组的同名文件互换。 */
  function read(index: 0 | 1) {
    const path = within(folder, group + '/' + (index ? 'sdk.wasm' : 'sdk.js'));
    if (realpathSync(path) !== path || !lstatSync(path).isFile()) throw new Error('编解码供件必须是普通文件');
    const bytes = readFileSync(path);
    if (sha256(bytes) !== signatures[group][index]) throw new Error('编解码供件摘要不一致 ' + group);
    return bytes;
  }
  const glue = read(0);
  const binary = read(1);
  const { minimum, maximum } = inspectMemory(binary);
  if (minimum !== (compact ? 1024 : 8192) || maximum !== 32768) throw new Error('编解码供件内存声明不符 ' + group);
  const table = WebAssembly.Module.exports(new WebAssembly.Module(binary));
  const names = new Set(table.filter((item) => item.kind === 'function').map((item) => item.name));
  if (
    !common.every((name) => names.has(name)) ||
    pageOnly.some((name) => names.has(name) !== page) ||
    names.has('CameraAllocatedBytes') !== measured
  )
    throw new Error('编解码供件导出与角色不符 ' + group);
  return { glue, binary };
}

/** 浏览器逐个核对响应时使用新供件的独立登记值。历史 --wasm=rtp 保留旧摘要，不替换历史组。 */
export function sessionWorkerSignatures(): Map<string, string> {
  const base = 'sdk/multi/js/worker/wasm/';
  return new Map([
    [base + 'sdk.js', signatures.worker64[0]],
    [base + 'sdk.wasm', signatures.worker64[1]],
  ]);
}

/** 第一阶段仅可选择已核验的运行件。调用方内联页端，原路径输出专用解码线程的配对文件。 */
export function sessionCodecs() {
  checkInputs();
  const page = readPair(sessionDirectory('page'), 'page64');
  const worker = readPair(sessionDirectory('worker'), 'worker64');
  return { page, worker };
}

/** 开发复编只读命令。传入一批本机缓存，逐项校验后返回经过核对的根目录，供回环读取。 */
export function verifySessionStaging(name: string) {
  checkInputs();
  const root = resolve(name);
  if (within(local, root) !== root || root === local || realpathSync(root) !== root || !lstatSync(root).isDirectory())
    throw new Error('复编对照必须位于当前工程本地缓存');
  for (const role of ['page', 'worker'] as const) {
    for (const suffix of ['', '-measured'] as const) {
      const small = readPair(root, `${role}64${suffix}`);
      const large = readPair(root, `${role}512${suffix}`);
      if (!small.glue.equals(large.glue)) throw new Error('不同内存的对照组胶水不一致 ' + role + suffix);
      compareWorkerMemory(large.binary, small.binary);
    }
  }
  return root;
}

/** 显式开启原生分配器浏览器测试时只读这一批的计量页端，避免与上一版的计量组混用。 */
export function sessionMetrics(name: string) {
  return readPair(verifySessionStaging(name), 'page64-measured');
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (!args.length) sessionCodecs();
  else if (args.length === 2 && args[0] === '--staging') verifySessionStaging(args[1]!);
  else throw new Error('只接受 --staging 和一个本地复编目录');
  console.log(args.length ? '编解码八组复编对照校验通过' : '编解码运行供件校验通过');
}
