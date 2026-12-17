/**
 * 检查可移交的文件树。React 站点用上次构建回执，旧交付只能使用独立确认的清单。
 * 保留目录记录以识别空目录丢失。路径统一以 / 分隔，大小写和文件字节均按原值比较。
 */
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { project, sha256, within } from './runtime.ts';

export interface InventoryItem {
  name: string;
  /** null 专指目录。空文件也必须登记完整的 SHA-256。 */
  sha256: string | null;
}

export const demoReceipt = resolve(project, 'dist/reports/demo-files.json');

/** 先判断节点类型再下钻，避免在遍历时进入目录链接指向的其他工程。 */
export function inventory(root: string): InventoryItem[] {
  const files: InventoryItem[] = [];
  function visit(folder: string, prefix: string) {
    const info = lstatSync(folder);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('无法核验目录或目录链接 ' + folder);
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const name = prefix + entry.name;
      const path = within(root, name);
      if (entry.isDirectory()) {
        files.push({ name, sha256: null });
        visit(path, name + '/');
      } else if (entry.isFile()) {
        files.push({ name, sha256: sha256(readFileSync(path)) });
      } else throw new Error('清单不接受链接和特殊文件 ' + name);
    }
  }
  visit(root, '');
  return files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** 清单中的名称只用于精确匹配磁盘扫描结果，复制操作始终取已经核验的实际路径。 */
export function compareTree(root: string, expected: InventoryItem[]): InventoryItem[] {
  if (!Array.isArray(expected) || !expected.some((file) => typeof file?.sha256 === 'string')) {
    throw new Error('缺少可比较的文件清单');
  }
  const remaining = new Map<string, string | null>();
  for (const item of expected) {
    if (typeof item?.name !== 'string' || !item.name || remaining.has(item.name)) {
      throw new Error('清单中存在重复或无效的名称');
    }
    if (item.sha256 !== null && (typeof item.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(item.sha256))) {
      throw new Error('清单摘要无效 ' + item.name);
    }
    remaining.set(item.name, item.sha256);
  }
  const actual = inventory(root);
  for (const item of actual) {
    if (!remaining.has(item.name)) throw new Error('多出未登记的文件或目录 ' + item.name);
    if (remaining.get(item.name) !== item.sha256) throw new Error('文件类型或字节变化 ' + item.name);
    remaining.delete(item.name);
  }
  if (remaining.size) throw new Error('缺少已登记的文件或目录 ' + [...remaining.keys()].slice(0, 4).join('、'));
  return actual;
}

/** 独立校验和下一次构建共用这个检查。只读历史回执，不根据待测文件反写期望值。 */
export function verifyDemoReceipt(root: string, receipt = demoReceipt) {
  if (!lstatSync(receipt).isFile()) throw new Error('缺少普通文件形式的站点清单');
  const previous = JSON.parse(readFileSync(receipt, 'utf8'));
  if (previous.name !== 'icp-react') throw new Error('无法识别已有站点清单');
  return compareTree(root, previous.files);
}
