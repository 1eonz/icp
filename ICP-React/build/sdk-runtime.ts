/**
 * 多窗口 .090 SDK 独立本地运行材料，供旧上级接入方式做离线对照。与 React 构建及正式发布清单相互独立。
 * runtime 下保持 sdk/multi/js/ 与 ../../assets/audio/ 的解析关系。运行脚本、辅助依赖、原件和改件逐一登记。
 * 不收集业务配置、演示页面、压力页、账户、模拟接口或发布脚本。没有网络上传和覆盖旧目录的入口。
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { readSource } from './integrated/sources.ts';
import { compareTree } from './inventory.ts';
import { bridgeFiles } from './integrated/legacy-contract.ts';
import { nativeCameraMode, withNativeCamera, type NativeCameraMode } from './native-camera.ts';

import { verifyDispatchContract } from './api-coverage.ts';
import { project, sha256, targets, verifyResource, within } from './runtime.ts';
import { compileIntegrated } from './integrated/compile.ts';

/** 只使用多窗口的锁定材料。yuv-render/demo.js 是旧入口用到的 CREATE_PLAYER_DEMO，必须原样保留。 */
export function sdkInputs() {
  return Array.from(targets).filter(
    ([name, source]) =>
      source.profile === 'sdk' &&
      ((name.startsWith('sdk/multi/js/') && name !== 'sdk/multi/js/mock-monitor.js') ||
        name.startsWith('assets/audio/')),
  );
}

/** 校验输出各级目录，拒绝链接、非目录和对缺失产物执行隐式构建。 */
function folder(parent: string, name: string, create: boolean) {
  const path = within(parent, name);
  if (!existsSync(path) && create) mkdirSync(path);
  if (!existsSync(path)) throw new Error('未找到独立 SDK，请先构建对应组合');
  const info = lstatSync(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('SDK 输出目录不是普通目录');
  return path;
}

/** 命令行、预览和测试复用具名选项。缺省只读校验历史候选，选择源码组合必须显式声明。 */
interface SdkOptions {
  create?: boolean;
  original?: boolean;
  noSurface?: boolean;
  codec?: NativeCameraMode;
  integrated?: boolean;
}

/** 兼容旧本地脚本的四个位置参数。新增入口统一调用具名版本，避免把“构建”与“只读核验”传反。 */
export function sdkRuntime(create = false, original = false, noSurface = false, codec?: NativeCameraMode) {
  return prepareSdkRuntime({ create, original, noSurface, codec });
}

/** 预览、浏览器测试与历史命令继续只取得已核验的运行文件映射，调用方不需要处理 ZIP 或清单元数据。 */
export async function prepareSdkRuntime(options: SdkOptions) {
  const { resources } = await verifySdkContents(options);
  return resources;
}

/** 回放报告必须与实际提供的资源出自同一次核验。只返回组合目录名和已核对的字节，不暴露本机绝对路径。 */
export async function verifiedSdkSnapshot(options: SdkOptions) {
  const { resources, id } = await verifySdkContents(options);
  return { resources, id };
}

/** 试用包只接收当前源码推导并与硬盘逐项比对通过的清单摘要。缺少产物时失败，不选择其它目录。 */
export async function verifiedIntegratedDigest() {
  const { digest } = await verifySdkContents({ integrated: true });
  return digest;
}

/**
 * 原件组不依赖复编缓存。历史候选更换六个文件，源码组合从独立的编译入口提供八个改件。
 * 校验从源码与锁重算，不读取输出清单作为信任依据。返回运行文件副本及完整清单摘要，保持两者同源。
 */
async function verifySdkContents({
  create = false,
  original = false,
  noSurface = false,
  codec,
  integrated = false,
}: SdkOptions) {
  // 新组合不使用压缩脚本装配和实验开关。三种目录互不覆盖，旧调用缺省仍能复现原有历史候选。
  if (integrated && (original || noSurface || codec)) throw new Error('源码组合不可混用历史候选开关');
  // 每次只对照页端内联整对模块，禁止在锁定原件或其它专项上再叠加。
  if (codec && (original || noSurface))
    throw new Error('--camera、--page-codec 或 --page-codec-64 只允许单独对照完整独立候选');
  // Firefox 显示短测曾出现回落，允许保持其它五个改件及音频逻辑一致，单独退回每路缩放画布。
  if (original && noSurface) throw new Error('原件组已使用每路独立画布，不可叠加候选选项');
  const sourceBuild = integrated ? await compileIntegrated() : undefined;
  const { files, changes } =
    sourceBuild ??
    (original
      ? { files: [], changes: [] }
      : await (
          await import('./media-candidate.ts')
        ).compileMedia({
          bridge: true,
          transfer: true,
          capture: true,
          wasm: 'rtp',
          flow: true,
          surface: !noSurface,
          speech: true,
        }));
  if (codec) {
    const { playerPath } = await import('./player-candidate.ts');
    const player = files.find((item) => item.path === playerPath);
    if (!player) throw new Error('上行复编缺少播放器候选');
    const data = Buffer.from(withNativeCamera(player.data.toString('utf8'), codec));
    Object.assign(player, { data, bytes: data.byteLength, sha256: sha256(data) });
    // 64 MiB 与 512 MiB 页端实验不得共用清单标签。Worker 的 RTP 组合和其余 36 个文件完全相同。
    const experiment = {
      camera: 'experimental-camera-encoder',
      page: 'experimental-page-codec',
      page64: 'experimental-page-codec-64',
    };
    changes.push(experiment[codec]);
  }
  const overrides = new Map(files.map((item) => [item.path, item]));
  const expectedChanges = integrated ? 8 : original ? 0 : 6;
  if (overrides.size !== expectedChanges) throw new Error('多窗口 SDK 改动清单不完整');
  const names = new Set(['runtime']);
  const entries = sdkInputs().map(([path, resource]) => {
    verifyResource(resource);
    const override = overrides.get(path);
    overrides.delete(path);
    const data = override?.data ?? readFileSync(resource.source);
    const hash = sha256(data);
    if (hash !== (override?.sha256 ?? resource.sha256)) throw new Error('SDK 输入读取后摘要变化 ' + path);
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) names.add('runtime/' + parts.slice(0, i).join('/'));
    return { path, data, input: resource.sha256, sha256: hash, bytes: data.length };
  });
  // 锁定组合包含 18 个脚本、模块与配套文件，以及 19 段中英文提示音。
  if (overrides.size || entries.length !== 37) throw new Error('多窗口 SDK 文件数或来源不符，请重新核对运行锁');
  // 在创建目录前先核对全部旧入口签名。只读同一份被锁定的 SDK 页端，不借用其它 UMP 或单窗口来源。
  const page = entries.find((entry) => entry.path === bridgeFiles.page.path);
  const baseline = targets.get(bridgeFiles.page.path);
  if (!page || !baseline || baseline.sha256 !== bridgeFiles.page.input) throw new Error('缺少多窗口 .090 页端基线');
  const source = readFileSync(baseline.source);
  if (sha256(source) !== baseline.sha256) throw new Error('独立 SDK 基线读取时发生变化');
  verifyDispatchContract(source.toString('utf8'), page.data.toString('utf8'));
  const metadata = {
    name: 'icp-local-sdk',
    version: '026.100.090',
    base: 'aa38235',
    ...(sourceBuild ? { sourceRevision: sourceBuild.revision, stage: 1 } : {}),
    original,
    changes,
    files: entries.map(({ path, input, sha256, bytes }) => ({ path, input, sha256, bytes })),
  };
  const manifest = Buffer.from(JSON.stringify(metadata, null, 2) + '\n');
  const hash = sha256(manifest);
  const dist = folder(project, 'dist', create);
  const parent = folder(dist, 'sdk', create);
  const id = (integrated ? 'integrated-' : original ? 'original-' : 'candidate-') + hash.slice(0, 20);
  const path = within(parent, id);
  if (create && !existsSync(path)) {
    mkdirSync(path);
    for (const name of names) mkdirSync(within(path, name));
    for (const entry of entries) writeFileSync(within(path, 'runtime/' + entry.path), entry.data, { flag: 'wx' });
    writeFileSync(within(path, 'sdk.json'), manifest, { flag: 'wx' });
  }
  folder(parent, id, false);
  compareTree(path, [
    { name: 'sdk.json', sha256: hash },
    ...Array.from(names, (name) => ({ name, sha256: null })),
    ...entries.map((entry) => ({ name: 'runtime/' + entry.path, sha256: entry.sha256 })),
  ]);
  console.log('独立 SDK 校验通过 dist/sdk/' + id + '，' + entries.length + ' 个运行文件，' + files.length + ' 个改件');
  const resources = new Map(entries.map((item) => [item.path, item.data]));
  return { resources, id, digest: hash, changes: files.map((item) => item.path) };
}

/**
 * 现场常在既有上级目录只覆盖组合的八个文件。按本次源码核验后的相对路径逐件比对本机副本，
 * 不枚举上级业务目录、不加载对方脚本、不发请求。差异只列相对文件名，能一次定位漏替换的配对件。
 * 该检查无法确认浏览器缓存和实际响应，也不能代替整套 37 件的构建核验。
 */
export function verifyLocalScripts(
  directory: string,
  runtime: { changes: readonly string[]; resources: ReadonlyMap<string, Buffer> },
) {
  const prefix = 'sdk/multi/js/';
  const root = resolve(directory);
  if (root.startsWith('\\\\') || root.startsWith('//')) throw new Error('仅支持本机目录');
  if (
    runtime.changes.length !== 8 ||
    new Set(runtime.changes).size !== 8 ||
    runtime.changes.some((name) => !name.startsWith(prefix) || !runtime.resources.has(name))
  )
    throw new Error('多窗口组合改件位置发生变化');
  const failures: string[] = [];
  for (const name of runtime.changes) {
    const script = name.slice(prefix.length);
    try {
      if (!readSource(root, script).equals(runtime.resources.get(name)!)) failures.push('字节不同 ' + script);
    } catch {
      failures.push('缺少或不可读取 ' + script);
    }
  }
  if (failures.length) throw new Error(['本机多窗口副本未通过配套检查', ...failures].join('\n'));
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      verify: { type: 'boolean' },
      original: { type: 'boolean' },
      integrated: { type: 'boolean' },
      'js-dir': { type: 'string' },
      'no-surface': { type: 'boolean' },
      camera: { type: 'boolean' },
      'page-codec': { type: 'boolean' },
      'page-codec-64': { type: 'boolean' },
    },
  });
  const codec = nativeCameraMode(values.camera, values['page-codec'], values['page-codec-64']);
  const localScripts = values['js-dir'];
  if (localScripts !== undefined && (!localScripts.trim() || !values.verify || !values.integrated))
    throw new Error('--js-dir 只供 verify:integrated 只读核对本机多窗口 js 目录');
  const runtime = await verifySdkContents({
    create: !values.verify,
    original: values.original,
    noSurface: values['no-surface'],
    codec,
    integrated: values.integrated,
  });
  if (localScripts) {
    verifyLocalScripts(localScripts, runtime);
    console.log('本机 js 目录的 8 个改件与当前组合逐字节一致');
  }
}
