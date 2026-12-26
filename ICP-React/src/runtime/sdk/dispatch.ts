/** 原生 SDK 薄适配。只调用原来的 dispatch，不实现服务器、MSP、媒体或跨标签协议。 */
import { fields, type Action, type Fields, type Mode } from '@/contracts/runtime';
import type { ApiEntry, DemoProfile } from '@/contracts/mock';
import { eventsFor } from '@/contracts/events';
import type { SdkInstance } from './loader';
import { createMediaSummary } from './media-summary';

export const lifecycleEvents = [
  ['VoiceNotify', 'OnDialOutProceeding'],
  ['VoiceNotify', 'OnDialOutRinging'],
  ['VoiceNotify', 'OnCallConnect'],
  ['VoiceNotify', 'OnDialOutFailure'],
  ['VoiceNotify', 'OnCallRelease'],
  ['ModuleNotify', 'OnDisConnection'],
  ['ModuleNotify', 'OnConnection'],
  ['ModuleNotify', 'OnDispatchKickOutNotifyEvent'],
  ['ModuleNotify', 'OnModifyPasswordNotify'],
  ['ModuleNotify', 'OnDeleteAccountNotify'],
] as const;
type Register = (input: Fields) => void;

/**
 * 与当前 .090 共享线程的 logoutCleanUp 调用点对照。3 表示离线或心跳请求失败，5 表示认证失效或心跳耗尽。
 * 1、2、12 分别为短信、SIP、推送的链路变化。4 也可能只表示插件被占用，不能推断整站已经登出。
 */
export function endsSession(name: string, data: Fields) {
  if (name === 'OnDisConnection') return ['3', '5'].includes(String(data.moduleType));
  return ['OnDispatchKickOutNotifyEvent', 'OnModifyPasswordNotify', 'OnDeleteAccountNotify'].includes(name);
}

/**
 * 登录及监控生命周期随文档登记。其余业务在用户首次调用前补充观察，避免一次性订阅所有接口。
 * 同一事件只注册一次，页面会话负责后续分发。独立 UMP 只用它允许转发的事件，绝不覆盖底层回调。
 */
export function subscribeEvents(
  register: Register,
  notify: (name: string, data: Fields) => void,
  profile: DemoProfile = 'sdk',
  mode?: Mode,
) {
  const registered = new Set<string>();
  const media = createMediaSummary((summary) => notify('onMediaNotify', summary));
  function observe(eventType: string, eventName: string) {
    const key = eventType + eventName;
    if (registered.has(key)) return;
    // 公开媒体回调可能复用同一个事件对象。绝不把它或底层视图交给 React 日志和通话状态。
    const callback = eventName === 'onMediaNotify' ? media.receive : (data: unknown) => notify(eventName, fields(data));
    register({ eventType, eventName, callback });
    registered.add(key);
  }
  for (const [type, name] of lifecycleEvents) {
    // 独立 UMP 样本未给出修改密码通知的转发入口，不能通过重复注册底层事件来补它。
    if (profile === 'ump' && name === 'OnModifyPasswordNotify') continue;
    observe(type, name);
  }
  // 免插件来电可能先于主动业务调用。只监听页面失败和用户明确开启后的数据，不主动调用透传开关。
  if (profile === 'sdk' && mode === 'explore_more') observe('MSPNotify', 'onMediaNotify');
  function watch(entry: ApiEntry) {
    for (const event of eventsFor(entry, mode)) {
      if (profile === 'ump' && !event.forwardedByUmp) continue;
      observe(event.eventType, event.eventName);
    }
  }
  return Object.assign(watch, { resetMedia: media.reset, close: media.close });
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
