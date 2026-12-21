/**
 * 第一阶段供件边界。仅使用已提交到工程内的版本快照，
 * 不依赖同级旧工程、历史构建缓存或发布脚本。通过内存变更模拟一次不兼容的上游升级。
 */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { prepareSdkRuntime } from '../../build/sdk-runtime';
import { checkFragmentNames, modules } from '../../build/integrated/fragments';
import {
  checkSourceManifest,
  forwarding,
  legacySources,
  manifestPath,
  publicForwarders,
  readSource,
  roles,
  versionRoot,
  type Snapshot,
} from '../../build/integrated/sources';

const lock: Snapshot = JSON.parse(readFileSync(manifestPath, 'utf8'));
const util = readSource(versionRoot(lock.revision), forwarding).toString('utf8');

// 历史候选和原件有自己的清单，不能把编码器实验或逐路画布叠加到本阶段交付目录。
test('组合构建在读取输出目录之前就拒绝混用其它版本的选项', async () => {
  for (const conflict of [{ original: true }, { noSurface: true }, { codec: 'page64' }] as const) {
    await expect(prepareSdkRuntime({ integrated: true, ...conflict })).rejects.toThrow('不可混用');
  }
});

test('分片不依赖目录顺序，拒绝遗漏、误放、重名和漏掉独立模块', () => {
  const files = modules.decoder.map((name) => name + '.js');
  expect(() => checkFragmentNames('decoder', files)).toThrow('webcodecs.js');
  files.push('webcodecs.js');
  expect(() => checkFragmentNames('decoder', files.reverse())).not.toThrow();
  expect(() => checkFragmentNames('decoder', [...files, 'new.js'])).toThrow('new.js');
  expect(() => checkFragmentNames('decoder', [...files, 'webcodecs.js'])).toThrow('重复');
  expect(() => checkFragmentNames('rtp', files)).toThrow('未登记');
});

test('39 项有序供件按角色拆开，旧媒体仅作对照，公共转发和公共线程各自只有一份', () => {
  const source = legacySources();
  expect(roles.size).toBe(39);
  expect(lock.files.filter((file) => file.role === 'reference')).toHaveLength(16);
  expect(source.revision).toBe(lock.revision);
  expect(source.forwarders).toContain('ICP_Dispatch_Util.prototype.getSessionID');
  expect(source.forwarders).not.toContain('ICP_Dispatch_Util.prototype.startMedia');
  expect(source.forwarders).not.toContain('ICPSDK_Dispatch_NoPlugin.prototype.');
  expect(source.worker.split(source.common)).toHaveLength(2);
});

test('工具方法即使只替换中间一项，成员、归属、顺序和插入的可执行语句也必须被发现', () => {
  for (const replaced of [
    util.replace('prototype.setLanguage', 'prototype.setOtherLanguage'),
    util.replace('prototype.setLanguage', 'prototype.initFuncMap'),
    util.replace('ICP_Dispatch_Util.prototype.startMedia', 'ICPSDK_Dispatch_NoPlugin.prototype.startMedia'),
    util.replace('prototype.hanndleData_1006', 'prototype.hanndleData_1011'),
    util.replace('prototype.hanndleData_2045', 'prototype.hanndleData_2047'),
    util + '\nwindow.duplicateHandler = true;',
  ]) {
    expect(replaced).not.toBe(util);
    expect(() => publicForwarders(replaced)).toThrow();
  }
});

test('版本路径、清单数量、重名、顺序、角色、长度和摘要均在读取快照前检查', () => {
  const mutations: ((source: Snapshot) => void)[] = [
    (source) => {
      source.revision = '../old';
    },
    (source) => {
      source.files.pop();
    },
    (source) => {
      source.files.push(source.files[0]!);
    },
    (source) => {
      source.files[0] = source.files[1]!;
    },
    (source) => {
      source.files.reverse();
    },
    (source) => {
      source.files[0]!.role = 'reference';
    },
    (source) => {
      source.files[4]!.bytes = -1;
    },
    (source) => {
      source.files[3]!.sha256 = '0';
    },
  ];
  for (const change of mutations) {
    const updated = structuredClone(lock);
    change(updated);
    expect(() => checkSourceManifest(updated)).toThrow();
  }
  expect(() => checkSourceManifest(lock)).not.toThrow();
});
