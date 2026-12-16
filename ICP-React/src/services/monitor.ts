/**
 * 调试服务将页面选项转成独立业务参数。仅在新建调用时使用样例默认值，
 * 手工编辑的 JSON 原样交给适配层，绝不替调用方转数字或补齐未提供字段。
 */
import type { ApiEntry } from '@/contracts/mock';
import { fields, type Fields, type Mode } from '@/contracts/runtime';

export const containers = ['playerDiv1', 'playerDiv2', 'playerDiv3', 'playerDiv4'] as const;
export const methodOf = (entry: ApiEntry) => entry.domain + '.' + entry.method;

/** 查找已登记的常用接口。选择重复样例时由页面传完整 entry，保留其序号。 */
export function getAction(catalog: ApiEntry[], method: string) {
  const entry = catalog.find((row) => methodOf(row) === method);
  if (!entry) throw new Error('接口未登记 ' + method);
  return entry;
}

/** 设备目录点击播放时，复用原样例结构，每路独立持有嵌套的 monitorParam。 */
export function monitorInput(entry: ApiEntry, to: string, slot: number, mode: Mode, fmt = '1080P'): Fields {
  if (!containers[slot]) throw new Error('请选择有效的监控窗口');
  return {
    ...entry.sample.input,
    to,
    playerContainerID: containers[slot],
    monitorParam: { ...fields(entry.sample.input.monitorParam), fmt, mode },
  };
}

/** 编辑器只接收对象。回调由适配器注入，禁止从文本解析函数、脚本和原 SDK 的内部关联字段。 */
export function parseInput(text: string): Fields {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (cause) {
    throw new Error('JSON 语法有误，请检查双引号、逗号和括号', { cause });
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('参数必须是一个 JSON 对象');
  for (const key of ['funcId', 'callback', 'tabPageId', '__proto__', 'constructor', 'prototype']) {
    if (Object.hasOwn(data, key)) throw new Error('请移除内部字段 ' + key);
  }
  return fields(data);
}
