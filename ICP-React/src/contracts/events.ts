/**
 * 事件名与原业务域的映射来自 .090 的 ICPSDK_Dispatch_Event.EVENT_LIST。
 * event-groups.json 的父键为原 eventType，子键沿用历史拼写。布尔值记录该组合是否在独立 UMP
 * 源文件中找到同名 sdkRegisterHandler 转发点。它只表达可观察的路径，不能证明服务器一定会发通知。
 */
import type { ApiEntry } from './mock';
import groups from './event-groups.json';

export interface EventBinding {
  eventType: string;
  eventName: string;
  forwardedByUmp: boolean;
}

// 原设备样例的 events 为空。只补录已对照过命令与结果分支的四项 MSP 窗口操作，其他设备通知继续待核。
const deviceResults: Record<string, string> = {
  hideVideoWindow: 'OnHideVideoWindowResult',
  windowOnTop: 'OnWindowOnTopResult',
  windowDragEnable: 'OnWindowDragEnableResult',
  showWindowBorder: 'OnWindowShowBorderResult',
};
const bindings = new Map<string, EventBinding>();
for (const [eventType, events] of Object.entries(groups)) {
  for (const [eventName, forwardedByUmp] of Object.entries(events)) {
    if (bindings.has(eventName)) throw new Error('事件有多个所属域，需单独确认 ' + eventName);
    bindings.set(eventName, { eventType, eventName, forwardedByUmp });
  }
}

/**
 * 只从已核验的名单选取当前方法可能产生的事件。样例常只展示成功分支，
 * 仅在同一域确有对应 Failure 名称时配套观察失败，不猜测其它通知的形状或触发次序。
 */
export function eventsFor(entry: ApiEntry): EventBinding[] {
  const selected = new Set<EventBinding>();
  const names = [...entry.sample.events];
  const device = entry.domain === 'device' && deviceResults[entry.method];
  if (device) names.push(device);
  for (const name of names) {
    const event = bindings.get(name);
    if (!event) continue;
    selected.add(event);
    if (!name.endsWith('Success')) continue;
    const failure = bindings.get(name.slice(0, -'Success'.length) + 'Failure');
    if (failure?.eventType === event.eventType) selected.add(failure);
  }
  return [...selected];
}
