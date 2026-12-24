/**
 * 在工程自己的临时目录内模拟站点与交付目录。所有断言用合成文件，不读取或生成真实交付包。
 * 手动改过的文件、空目录与清单错误必须能被识别，失败也不能破坏用户已有的输出。
 */
import { afterEach, beforeEach, expect, test } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { compareTree, inventory, verifyDemoReceipt } from '../../build/inventory';
import { readManifest, stageLegacy } from '../../build/legacy';
import { project, sha256 } from '../../build/runtime';
import { verifyLocalScripts } from '../../build/sdk-runtime';

const cache = resolve(project, '.cache');
const bytes = Buffer.from('console.log("合成脚本");\r\n');
const files = [
  { name: 'js/SDK.js', sha256: sha256(bytes) },
  { name: 'js', sha256: null },
  { name: 'empty', sha256: null },
];
const approved = { kind: 'icp-legacy-v1' as const, baseline: '单元测试', files };
let folder = '';
let source = '';
let output = '';
let receipt = '';

/** 临时目录均由当前测试新建。故意让清单次序和磁盘次序不同以验证按路径匹配。 */
beforeEach(() => {
  mkdirSync(cache, { recursive: true });
  folder = mkdtempSync(resolve(cache, 'delivery-'));
  source = resolve(folder, 'original');
  output = resolve(folder, 'dist/legacy');
  receipt = resolve(folder, 'receipt.json');
  mkdirSync(resolve(source, 'js'), { recursive: true });
  mkdirSync(resolve(source, 'empty'));
  writeFileSync(resolve(source, 'js/SDK.js'), bytes);
});
afterEach(() => {
  if (dirname(folder) === cache) rmSync(folder, { recursive: true, force: true });
});

test('现场只读核对只取组合登记的八个文件，报告所有混版与缺件且不改写目标', () => {
  // 模拟上级保留自己的文件布局和其它业务内容，只选择八个改件。测试脚本只作字节比较，不能执行。
  const root = resolve(source, 'js');
  const names = Array.from({ length: 8 }, (_, i) => 'worker/mock-' + i + '.js');
  const changes = names.map((name) => 'sdk/multi/js/' + name);
  const resources = new Map(changes.map((name) => [name, bytes]));
  const snapshot = { changes, resources };
  mkdirSync(resolve(root, 'worker'));
  for (const name of names) writeFileSync(resolve(root, name), bytes);
  expect(() => verifyLocalScripts(root, snapshot)).not.toThrow();
  expect(() => verifyLocalScripts(root, { resources, changes: changes.slice(1) })).toThrow('组合改件');
  expect(() => verifyLocalScripts(root, { resources, changes: changes.map(() => changes[0]!) })).toThrow('组合改件');

  const older = resolve(root, names[0]!);
  const missing = resolve(root, names[7]!);
  writeFileSync(older, '旧版本');
  rmSync(missing);
  expect(() => verifyLocalScripts(root, snapshot)).toThrow(
    /字节不同 worker\/mock-0\.js\n缺少或不可读取 worker\/mock-7\.js/,
  );
  expect(readFileSync(older, 'utf8')).toBe('旧版本');
  expect(existsSync(missing)).toBe(false);
  expect(readFileSync(resolve(root, 'SDK.js'))).toEqual(bytes);
});

test('整站回执能识别 UI 文件字节变化、漏项、多余资源及目录大小写', () => {
  writeFileSync(receipt, JSON.stringify({ name: 'icp-react', files }));
  expect(verifyDemoReceipt(source, receipt)).toHaveLength(3);
  expect(() => compareTree(source, files.slice(0, 2))).toThrow('多出未登记');
  expect(() => compareTree(source, [...files, { name: 'lost', sha256: null }])).toThrow('缺少已登记');
  expect(() =>
    compareTree(
      source,
      files.map((row) => ({ ...row, name: row.name.toLowerCase() })),
    ),
  ).toThrow('SDK.js');
  writeFileSync(resolve(source, 'js/SDK.js'), bytes.toString().replace('\r\n', '\n'));
  expect(() => verifyDemoReceipt(source, receipt)).toThrow('文件类型或字节变化');
});

test('拒绝空清单、重复名称、截断摘要，Demo 清单不能作为旧包依据', () => {
  expect(() => readManifest()).toThrow('未提供');
  writeFileSync(receipt, JSON.stringify({ name: 'icp-react', files }));
  expect(() => readManifest(receipt)).toThrow('旧包清单');
  expect(() => compareTree(source, [])).toThrow('缺少可比较');
  expect(() => compareTree(source, [...files, ...files])).toThrow('重复');
  expect(() => compareTree(source, [{ name: 'a', sha256: '123' }])).toThrow('摘要无效');
});

test('旧交付暂存保留空目录、脚本名称和换行，重复执行不覆盖手工改动', () => {
  writeFileSync(receipt, JSON.stringify(approved));
  const manifest = readManifest(receipt);
  stageLegacy(source, output, manifest);
  expect(inventory(output)).toEqual(inventory(source));
  expect(stageLegacy(source, output, manifest)).toHaveLength(3);
  const script = resolve(output, 'js/SDK.js');
  writeFileSync(script, '手动修改');
  expect(() => stageLegacy(source, output, manifest)).toThrow('文件类型或字节变化');
  expect(readFileSync(script, 'utf8')).toBe('手动修改');
  expect(readFileSync(resolve(source, 'js/SDK.js'))).toEqual(bytes);
});

test('来源不完整或输入包含目标时拒绝暂存，不产生半套目录', () => {
  expect(() => stageLegacy(source, resolve(source, 'dist/legacy'), approved)).toThrow('输入不能包含输出');
  writeFileSync(resolve(source, 'unexpected.txt'), '未登记内容');
  expect(() => stageLegacy(source, output, approved)).toThrow('多出未登记');
  expect(existsSync(output)).toBe(false);
});
