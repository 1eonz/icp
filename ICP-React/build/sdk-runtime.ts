/**
 * 免插件 .090 SDK 独立本地运行材料，供旧上级接入方式做离线对照。与 React 构建及正式发布清单相互独立。
 * runtime 下保持 sdk/multi/js/ 与 ../../assets/audio/ 的解析关系。运行脚本、辅助依赖、原件和改件逐一登记。
 * 不收集业务配置、演示页面、压力页、账户、模拟接口或发布脚本。没有网络上传和覆盖旧目录的入口。
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { compareTree } from './inventory.ts';
import { bridgeFiles, compileMedia } from './media-candidate.ts';
import { nativeCameraMode, withNativeCamera, type NativeCameraMode } from './native-camera.ts';
import { playerPath } from './player-candidate.ts';
import { verifyDispatchContract } from './api-coverage.ts';
import { project, sha256, targets, verifyResource, within } from './runtime.ts';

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

/**
 * 原件组不依赖复编缓存。候选组仅更换已经单项核验的六个文件。
 * 校验从源码与锁重算，不读取输出清单作为信任依据。返回通过核验的文件副本，供独立子路径测试。
 */
export async function sdkRuntime(create = false, original = false, noSurface = false, codec?: NativeCameraMode) {
  // 每次只对照页端内联整对模块，禁止在锁定原件或其它专项上再叠加。
  if (codec && (original || noSurface))
    throw new Error('--camera、--page-codec 或 --page-codec-64 只允许单独对照完整独立候选');
  // Firefox 显示短测曾出现回落，允许保持其它五个改件及音频逻辑一致，单独退回每路缩放画布。
  if (original && noSurface) throw new Error('原件组已使用每路独立画布，不可叠加候选选项');
  const { files, changes } = original
    ? { files: [], changes: [] }
    : await compileMedia({
        bridge: true,
        transfer: true,
        capture: true,
        wasm: 'rtp',
        flow: true,
        surface: !noSurface,
        speech: true,
      });
  if (codec) {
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
  if (overrides.size !== (original ? 0 : 6)) throw new Error('多窗口 SDK 改动清单不完整');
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
    original,
    changes,
    files: entries.map(({ path, input, sha256, bytes }) => ({ path, input, sha256, bytes })),
  };
  const manifest = Buffer.from(JSON.stringify(metadata, null, 2) + '\n');
  const hash = sha256(manifest);
  const dist = folder(project, 'dist', create);
  const parent = folder(dist, 'sdk', create);
  const id = (original ? 'original-' : 'candidate-') + hash.slice(0, 20);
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
  return new Map(entries.map((item) => [item.path, item.data]));
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      verify: { type: 'boolean' },
      original: { type: 'boolean' },
      'no-surface': { type: 'boolean' },
      camera: { type: 'boolean' },
      'page-codec': { type: 'boolean' },
      'page-codec-64': { type: 'boolean' },
    },
  });
  const codec = nativeCameraMode(values.camera, values['page-codec'], values['page-codec-64']);
  await sdkRuntime(!values.verify, values.original, values['no-surface'], codec);
}
