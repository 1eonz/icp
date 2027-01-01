/**
 * 调试服务将页面选项转成独立业务参数。仅在新建调用时使用样例默认值，
 * 手工编辑的 JSON 原样交给适配层，绝不替调用方转数字或补齐未提供字段。
 */
import type { ApiEntry } from '@/contracts/mock';
import { fields, type Fields, type Mode } from '@/contracts/runtime';
import { isActive, type Camera, type Snapshot } from '@/session';

// 前四个 ID 与旧演示完全一致。普通监控与轮巡使用不同的宿主，切换布局不会移走播放器持有的 DOM。
export const containers = Array.from({ length: 16 }, (_, index) => 'playerDiv' + (index + 1));
const standard = containers.slice(0, 4);

// 摄像头查询整批替换数组，旧快照不再被引用后索引可一并回收。按需建立，空窗口无需扫描目录。
const directories = new WeakMap<Camera[], Map<string, Camera>>();

/** 同一批设备供画面、目标和占用提示查询。保持字符串原貌和 Array.find 仅取首个同号设备的语义。 */
export function findCamera(cameras: Camera[], target: string) {
  let byTarget = directories.get(cameras);
  if (!byTarget) {
    byTarget = new Map();
    for (const camera of cameras) if (!byTarget.has(camera.target)) byTarget.set(camera.target, camera);
    directories.set(cameras, byTarget);
  }
  return byTarget.get(target);
}

/** 只扩展多窗口免插件的普通监控。插件与 UMP 的容器、校验范围保持原状。 */
export function monitorHosts(state: Pick<Snapshot, 'profile' | 'mode'>) {
  return state.profile === 'sdk' && state.mode === 'explore_more' ? containers : standard;
}

/**
 * 仅为显式点击的离线演示补空位。每路使用独立模拟号，保留已经占用、正在释放的窗口与通话。
 * 同页手填目标也参与去重，跨标签冲突仍由原 Mock Worker 拒绝，禁止自动重试或改写设备目录。
 */
export function demoSlots(state: Snapshot) {
  const active = state.calls.filter(isActive);
  if (
    state.source !== 'mock' ||
    monitorHosts(state) !== containers ||
    !state.isLoggedIn ||
    state.status !== 'ready' ||
    state.authBusy ||
    state.poll.phase !== 'idle' ||
    active.some((call) => call.preview || call.stopRequested)
  )
    return [];
  const occupied = new Set(active.map((call) => call.container));
  const targets = new Set(active.map((call) => call.target));
  let number = 8890001;
  return containers.flatMap((name, slot) => {
    if (occupied.has(name)) return [];
    while (targets.has(String(number))) number++;
    return [{ slot, to: String(number++) }];
  });
}

export const methodOf = (entry: ApiEntry) => entry.domain + '.' + entry.method;

/** 查找已登记的常用接口。选择重复样例时由页面传完整 entry，保留其序号。 */
export function getAction(catalog: ApiEntry[], method: string) {
  const entry = catalog.find((row) => methodOf(row) === method);
  if (!entry) throw new Error('接口未登记 ' + method);
  return entry;
}

/** 设备目录点击播放时，复用原样例结构，每路独立持有嵌套的 monitorParam。 */
export function monitorInput(entry: ApiEntry, to: string, slot: number, mode: Mode, fmt = '1080P'): Fields {
  if (!Number.isInteger(slot) || !containers[slot] || (mode !== 'explore_more' && !standard[slot]))
    throw new Error('请选择有效的监控窗口');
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
