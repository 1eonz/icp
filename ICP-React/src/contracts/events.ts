/**
 * 事件名与原业务域的映射来自 .090 的 ICPSDK_Dispatch_Event.EVENT_LIST。
 * event-groups.json 的父键为原 eventType，子键沿用历史拼写。布尔值记录该组合是否在独立 UMP
 * 源文件中找到同名 sdkRegisterHandler 转发点。它只表达可观察的路径，不能证明服务器一定会发通知。
 */
import type { ApiEntry } from './mock';
import type { Mode } from './runtime';
import groups from './event-groups.json';

export interface EventBinding {
  eventType: string;
  eventName: string;
  forwardedByUmp: boolean;
}

// 原设备样例的 events 为空。四项 MSP 窗口操作有固定结果，二次拨号和媒体开关另按实际模式选择。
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
export function eventsFor(entry: ApiEntry, mode?: Mode): EventBinding[] {
  const selected = new Set<EventBinding>();
  const names = [...entry.sample.events];
  const device = entry.domain === 'device' && deviceResults[entry.method];
  if (device) names.push(device);
  // 插件由 65548 的应答生成结果，多窗口免插件由页端的 28 号请求回送。单窗口没有对应的事件路径。
  if (entry.domain === 'device' && entry.method === 'sendDTMF' && mode !== 'explore_one')
    names.push('OnSendToDTMFResult');
  if (entry.domain === 'device' && entry.method === 'setMediaMode' && mode !== 'explore_one') {
    // 65561 的开关结果只由 MSP 产生。免插件多窗口在当前页面上送数据，不等待这个插件事件。
    // 未指定模式时列出目录全集，供离线核对。UMP 两项都未找到转发入口，不能替它向裸 SDK 注册。
    if (!mode || mode === 'window' || mode === 'wssflow') names.push('OnSetMediaModeResult');
    names.push('onMediaNotify');
  }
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
