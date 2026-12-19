/**
 * 只读对照同级旧树和已复核的 687af2e 运行样本。无需备份索引，不运行旧工程脚本。
 * 只核对 runtime-lock 登记的非 mock 路径，不检查未登记文件，不能代替 verify:original 全树校验。
 */
import { resolve } from 'node:path';
import { project, resources, samples, verifyResource, within } from './runtime.ts';

// 由 git show 687af2e:eSDK_JS/JS_DEV/Multi-Window/html/<路径> 的原始字节独立取得。
// 这是上游对照，严禁用这些差异替换 vendor、运行锁或候选构建输入。
const changes = new Map<string, [number, string]>([
  ['index.html', [35191, '28a94017e06dbaef2fb1b3b7cc9a3386db556053dd02539246c7adb32cdbf075']],
  ['js/strings_zh.properties.js', [13358, '0e30a249e18203ec47449e794e5af23b2ad1f6db223bcbb6c82356faab1cab2e']],
  ['js/strings_en.properties.js', [9246, '8c712ce82353e1cd5249ac7835734d6aab127dce9d01d03773a1a2853dc47562']],
  ['js/script.js', [94202, '1372ff653574a0de321ef27b9996312d24aa11e9ff74cb14fe2e221e1497bd4c']],
  ['js/datasets/video-dataset.js', [5803, '7d59c4fe0c182b800a62546ef64053c4b782a983f28a534d05e327753f3199b1']],
]);

const entries = resources.filter((file) => file.profile !== 'mock');
const unmatched = new Set(changes.keys());
const errors: string[] = [];
for (const file of entries) {
  const root = resolve(project, '../eSDK_JS', samples[file.profile]);
  const change = file.profile === 'sdk' ? changes.get(file.path) : undefined;
  const expected = change ? { ...file, bytes: change[0], sha256: change[1] } : file;
  if (change) {
    unmatched.delete(file.path);
    // 原运行锁若已追平上游，必须重新审核版本对应关系，避免继续报告历史差异。
    if (expected.sha256 === file.sha256) errors.push('上游对照已与运行锁相同，请复核 ' + file.path);
    console.log('已登记上游差异', file.path, file.target ? '保留锁定副本' : '不进入调试站点');
  }
  try {
    verifyResource(expected, within(root, file.path));
  } catch (error) {
    // 一次列出所有缺失和变化，便于区分入口。任何未审核差异均使本命令失败。
    errors.push((error as Error).message);
  }
}
for (const path of unmatched) errors.push('运行锁已移除上游对照项 ' + path);
if (errors.length) throw new Error(errors.join('\n'));
console.log('上游 687af2e 样本核对通过，共 ' + entries.length + ' 项，含已登记差异 ' + changes.size + ' 项。');
