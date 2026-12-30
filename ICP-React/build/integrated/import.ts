/**
 * 从本机已提交的 eSDK_JS 比对、导入阶段一快照。默认只读。显式导入要求逐项审阅后传入整张清单摘要，
 * 不写旧工程、业务模块、运行锁或 dist，也不会把旧免插件文件拷入 src。旧快照目录始终保留。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { project, sha256, within } from '../runtime.ts';
import { eventSource, withPttIdleCid } from './ptt-idle.ts';
import {
  checkSourceManifest,
  library,
  forwarding,
  legacySources,
  manifestPath,
  publicForwarders,
  readSource,
  roles,
  versionRoot,
  type Snapshot,
} from './sources.ts';

const { values } = parseArgs({
  options: {
    from: { type: 'string' },
    revision: { type: 'string' },
    accept: { type: 'string' },
  },
});
const root = realpathSync(resolve(values.from ?? resolve(project, '../eSDK_JS')));

/** Git 仅用来读取已提交字节，拒绝把未保存、被行尾转换或无法追溯的工作副本登记成特定提交。 */
function git(...args: string[]) {
  return execFileSync('git', ['-C', root, ...args], { maxBuffer: 32 * 1024 * 1024 });
}

/** 旧批处理的通配目录若发生增减，先要求在 sources.ts 明确新增文件的用途。排除旧聚合产物。 */
function checkInputs() {
  const generated = new Set(['ICPSDK.js', 'ICPSDK_ALL.js', 'Interface_ICPSDK_ALL.js', 'worker.js']);
  // 已核对的调试文件不参与原播放器模块图。新增文件即使暂未 import，也必须先由维护者辨明用途。
  const auxiliary = new Set(['player/test.js', 'player/work.js', 'worker/wasm.worker.js', 'worker/ws.test.js']);
  for (const file of readdirSync(within(root, library), { recursive: true, encoding: 'utf8' })) {
    const name = file.replaceAll('\\', '/');
    if (!/\.(?:[cm]?js|ts|wasm)$/i.test(name) || auxiliary.has(name)) continue;
    if (!roles.has(library + name)) throw new Error('发现未分类的播放器源码 ' + name);
  }
  for (const folder of ['JS_SDK', 'JS_SDK/JSSDK_interface', 'JS_SDK/NoPlugin', 'JS_SDK/NoPlugin/install/worker']) {
    for (const file of readdirSync(within(root, folder))) {
      if (!/\.js$/i.test(file) || (folder === 'JS_SDK' && generated.has(file))) continue;
      if (!roles.has(folder + '/' + file)) throw new Error('发现未分类的旧源码 ' + folder + '/' + file);
    }
  }
}

checkInputs();
const revision = values.revision ?? git('log', '-1', '--format=%H', '--', '.').toString().trim();
const target = versionRoot(revision);
const prefix = git('rev-parse', '--show-prefix').toString().trim();
const previous: Snapshot | undefined = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, 'utf8'))
  : undefined;
const inputs = new Map<string, Buffer>();
const files = [...roles].map(([path, role]) => {
  const data = readSource(root, path);
  if (!data.equals(git('show', revision + ':' + prefix + path))) throw new Error('旧树与登记提交不同 ' + path);
  if (path === forwarding) publicForwarders(data.toString('utf8'));
  inputs.set(path, data);
  return { path, role, bytes: data.length, sha256: sha256(data) };
});
checkSourceManifest({ revision, files });
const lock = JSON.stringify({ revision, files }, null, 2) + '\n';
const digest = sha256(Buffer.from(lock));
// 旧清单即使只发生排序或本地快照损坏，也要独立报告，不能把相同路径的摘要当作完整一致。
if (previous && values.accept === undefined) legacySources();
const changed = files.filter(
  (entry) =>
    !previous?.files.some((old) => old.path === entry.path && old.sha256 === entry.sha256 && old.role === entry.role),
);
for (const item of changed) console.log(item.role, item.path, item.sha256.slice(0, 12));
for (const item of previous?.files ?? []) if (!roles.has(item.path)) console.log('移除', item.path);
console.log('旧树', revision, files.length, '项，新增或变化', changed.length, '项，清单 SHA-256', digest);

if (values.accept !== undefined) {
  if (values.accept !== digest) throw new Error('仅允许导入已核对过的完整清单');
  // 上游已自行修复放权时，应先移除旧适配或重新核准匹配范围。只读比对仍须能列出新版摘要，
  // 显式导入则必须在写入快照、切换清单之前发现不匹配，防止新清单使后续常规构建中断。
  withPttIdleCid(inputs.get(eventSource)!.toString('utf8'));
  // 先在独立版本目录逐个核验，若中断可安全重试。最后原子切换清单，不覆盖任何已有快照字节。
  mkdirSync(target, { recursive: true });
  if (realpathSync(target) !== target) throw new Error('快照根目录不允许是链接');
  for (const [path, data] of inputs) {
    const file = within(target, path);
    const folder = resolve(file, '..');
    mkdirSync(folder, { recursive: true });
    if (realpathSync(folder) !== folder) throw new Error('快照子目录不允许是链接');
    if (!existsSync(file)) writeFileSync(file, data, { flag: 'wx' });
    if (!readSource(target, path).equals(data)) throw new Error('目标快照已有不同内容 ' + path);
  }
  const temp = manifestPath + '.' + process.pid + '.tmp';
  writeFileSync(temp, lock, { flag: 'wx' });
  renameSync(temp, manifestPath);
  legacySources();
  console.log('新快照已核对。请复核清单、业务行为与整套浏览器回归后再提交。');
} else if (previous && (changed.length || previous.files.length !== files.length)) {
  // 只读比对也返回差异退出码，避免自动化把上游漂移当成正常构建。
  process.exitCode = 2;
}
