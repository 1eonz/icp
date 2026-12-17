/**
 * 离线暂存获确认的旧交付物。来源可以是展开的交付目录，也可以是只放原 ZIP 的目录。
 * 不从调试页推导正式内容，不执行旧脚本，不解压重打包。清单始终由包外的独立基线提供。
 */
import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { compareTree, type InventoryItem } from './inventory.ts';
import { project, within } from './runtime.ts';

interface LegacyManifest {
  kind: 'icp-legacy-v1';
  /** 标识由旧交付负责人确认的包或版本，不能拿 React 构建回执替代。 */
  baseline: string;
  files: InventoryItem[];
}

/** 只接受显式传入的独立清单。摘要逐项对比，脚本无法证明清单来自哪位负责人。 */
export function readManifest(path?: string): LegacyManifest {
  if (!path) throw new Error('未提供已核准的旧包清单 --manifest，不能用 Demo 或还原样本代替正式包。');
  if (!lstatSync(path).isFile()) throw new Error('旧包清单必须为普通文件');
  const doc = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  if (doc?.kind !== 'icp-legacy-v1' || typeof doc.baseline !== 'string' || !doc.baseline.trim()) {
    throw new Error('旧包清单须包含 kind 为 icp-legacy-v1 的来源标识及 baseline 版本');
  }
  return doc;
}

/**
 * 先核对原目录，再从已核验的实际路径逐个复制。暂存和目标放在同一级以便原子改名。
 * 已存在的目标只允许重验，遇到不同版本时保留现场，不递归清空任何用户目录。
 */
export function stageLegacy(root: string, destination: string, manifest: LegacyManifest) {
  const parent = dirname(destination);
  const source = realpathSync(root);
  if (parent === source || parent.startsWith(source + sep)) throw new Error('旧包输入不能包含输出目录');
  const files = compareTree(root, manifest.files);
  if (existsSync(destination)) return compareTree(destination, manifest.files);
  mkdirSync(parent, { recursive: true });
  if (lstatSync(parent).isSymbolicLink()) throw new Error('输出根不能是链接');
  const temp = mkdtempSync(resolve(parent, 'legacy-stage-'));
  try {
    for (const item of files) {
      const output = within(temp, item.name);
      // 父目录在排序后一定先于子项。空目录也逐个创建，以免丢失上级依赖的固定结构。
      if (item.sha256 === null) mkdirSync(output);
      else copyFileSync(within(root, item.name), output, constants.COPYFILE_EXCL);
    }
    const result = compareTree(temp, manifest.files);
    renameSync(temp, destination);
    return result;
  } finally {
    // 仅清理本次创建且尚未切换的暂存区，固定的 legacy 目录永远不在删除范围内。
    if (dirname(temp) === parent && existsSync(temp)) rmSync(temp, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      verify: { type: 'boolean' },
      manifest: { type: 'string' },
      source: { type: 'string' },
    },
  });
  const destination = resolve(project, 'dist/legacy');
  const manifest = readManifest(values.manifest);
  if (!values.verify && !values.source) throw new Error('缺少 --source 指定的原交付目录');
  const result = values.verify
    ? compareTree(destination, manifest.files)
    : stageLegacy(resolve(values.source!), destination, manifest);
  console.log('旧包与外部清单一致，' + result.length + ' 项，包含目录。未重打包、未上传。');
}
