/** 原生 SDK 薄适配。只调用原来的 dispatch，不实现服务器、MSP、媒体或跨标签协议。 */
import { fields, type Action, type Fields } from '@/contracts/runtime';
import type { SdkInstance } from './loader';

export const lifecycleEvents = [
  ['VoiceNotify', 'OnDialOutProceeding'],
  ['VoiceNotify', 'OnDialOutRinging'],
  ['VoiceNotify', 'OnCallConnect'],
  ['VoiceNotify', 'OnDialOutFailure'],
  ['VoiceNotify', 'OnCallRelease'],
  ['ModuleNotify', 'OnDisConnection'],
] as const;
type Register = (input: Fields) => void;

/** 每个持续事件只注册一次，页面会话负责后续分发，不向旧 funcMap 重复写入同名回调。 */
export function subscribeEvents(register: Register, notify: (name: string, data: Fields) => void) {
  for (const [eventType, eventName] of lifecycleEvents) {
    register({ eventType, eventName, callback: (data: unknown) => notify(eventName, fields(data)) });
  }
}

/**
 * 单独复制 SDK 会写入 funcId 或缺省值的普通对象，保留 File、函数、二进制的原引用。
 * 示例 JSON 可直接走此路径，后续替换文件组件时也不会把 File 序列化为空对象。
 */
function cloneParams(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneParams);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneParams(item)]));
  return value;
}

/** 仅允许已登记的业务方法，保留原 this、同步拒绝、重复回调与原方法返回值。 */
export function dispatch(sdk: SdkInstance, action: Action, callback: (value: unknown) => void) {
  const { entry, input } = action;
  const group = sdk.dispatch[entry.domain];
  const method = group?.[entry.method];
  if (!group || typeof method !== 'function' || !/^\w+$/.test(entry.method) || entry.method in Object.prototype)
    throw new Error('当前 SDK 入口没有该方法');
  // 本批 switchWindow 的样例省略了 (param)，但原页面实现仍读取 param.callback 并发送操作 315。
  // 以实际方法签名为准，不能从展示文案推断这个方法不接受参数。
  if (!entry.call.endsWith('(param)') && !(entry.domain === 'video' && entry.method === 'switchWindow')) {
    throw new Error('尚未登记该方法的实际参数约定');
  }
  return method.call(group, { ...fields(cloneParams(input)), callback });
}
