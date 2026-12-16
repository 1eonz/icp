/**
 * 在新项目首次准备材料时，从相邻的只读原工程提取原运行文件，不带入其账号和测试配置。
 * 后续开发、构建只读取本工程 vendor/。任何来源差异都需先单独核验。
 */
import { mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { project, resources, samples, verifyResource, within } from './runtime.ts';

const base = resolve(project, '../eSDK_JS');
const files = resources.filter((file) => file.profile !== 'mock');
for (const file of files) {
  const original = within(resolve(base, samples[file.profile]), file.path);
  verifyResource(file, original);
}
for (const file of files.filter((file) => file.target || (file.profile === 'nested' && file.path !== 'index.html'))) {
  const original = within(resolve(base, samples[file.profile]), file.path);
  mkdirSync(dirname(file.source), { recursive: true });
  if (!existsSync(file.source)) copyFileSync(original, file.source);
  verifyResource(file);
}
console.log('已校验备份，开发和构建可独立使用 vendor 运行时。');
