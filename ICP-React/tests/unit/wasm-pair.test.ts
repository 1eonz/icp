/**
 * 单线程 Worker 内存实验的离线检查。使用极小的合成内存声明和锁定原件，不要求日常构建先安装 emcc。
 * 复编产物另由 verify:wasm 检查，浏览器测试还会核对 HTTP 响应、增长后视图及真实编解码行为。
 */
import { expect, test } from 'vitest';
import {
  compareWorkerMemory,
  inspectMemory,
  verifiedWorker,
  workerBuild,
  workerOption,
  workerSignatures,
} from '../../build/wasm-pair';
import { sha256 } from '../../build/runtime';

/** 构造单一内存段的最小模块。两种起始页数都是两字节的变长整数，最大页数为 32768。 */
function moduleWithMemory(high: number, flags = 1) {
  return Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 5, 7, 1, flags, 128, high, 128, 128, 2]);
}

test('锁定多窗口的胶水和 WASM 总是成对校验，不依赖本地工具包或相邻源码', () => {
  const files = verifiedWorker('original');
  const manifest = workerSignatures('original');
  expect(files.size).toBe(2);
  for (const [path, bytes] of files) expect(sha256(bytes)).toBe(manifest.get(path));
  const bytes = files.get('sdk/multi/js/worker/wasm/sdk.wasm')!;
  expect(inspectMemory(bytes)).toMatchObject({ minimum: 8192, maximum: 32768 });
  for (const value of ['original', '512', '64', 'rtp']) expect(workerBuild(value)).toBe(value);
  for (const value of [undefined, '', '32', '064', '64MiB']) expect(() => workerBuild(value)).toThrow('明确选择');
});

test('只允许初始页数字段变化，最大值、额外分节与声明以外字节变动均拒绝', () => {
  const a = moduleWithMemory(64);
  const b = moduleWithMemory(8);
  expect(inspectMemory(b)).toEqual({ minimum: 1024, maximum: 32768, start: 12, after: 14 });
  compareWorkerMemory(a, b);
  expect(() => compareWorkerMemory(a, a)).toThrow('512');
  const maximum = moduleWithMemory(8);
  maximum[16] = 3;
  expect(() => compareWorkerMemory(a, maximum)).toThrow('2 GiB');
  const extra = Buffer.concat([b, Buffer.from([0, 1, 0])]);
  expect(() => compareWorkerMemory(a, extra)).toThrow('初始页数以外');
  const shifted = Buffer.concat([b.subarray(0, 8), Buffer.from([0, 1, 0]), b.subarray(8)]);
  expect(() => compareWorkerMemory(a, shifted)).toThrow('初始页数以外');
});

test('不接受导入内存、共享内存、截断的声明和超出范围的长度', () => {
  const bytes = moduleWithMemory(8);
  expect(() => inspectMemory(bytes.subarray(0, 7))).toThrow('文件头');
  expect(() => inspectMemory(bytes.subarray(0, 8))).toThrow('自有内存');
  expect(() => inspectMemory(moduleWithMemory(8, 3))).toThrow('非共享');
  expect(() => inspectMemory(bytes.subarray(0, 16))).toThrow('分节');
  const badLength = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 5, 128, 128, 128, 128, 16]);
  expect(() => inspectMemory(badLength)).toThrow('32 位');
  expect(() => inspectMemory(badLength.subarray(0, 10))).toThrow('后续字节');
});

test('构建、预览和验证只允许显式的单一选择，普通命令拒绝即使值合法的替换', () => {
  expect(workerOption(['--capture'], true)).toBeUndefined();
  expect(workerOption(['--wasm=original'], true)).toBe('original');
  expect(workerOption(['--transfer', '--wasm=64'], true)).toBe('64');
  expect(workerOption(['--wasm=512'], true)).toBe('512');
  expect(() => workerOption(['--wasm=512'], false)).toThrow('不允许');
  for (const options of [['--wasm'], ['--wasm='], ['--wasm=128'], ['--wasm=64', '--wasm=512']]) {
    expect(() => workerOption(options, true)).toThrow();
  }
});
