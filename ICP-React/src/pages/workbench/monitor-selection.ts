/**
 * 多窗口 Demo 的设备目录只负责选路。以本页会话快照为准，不维护第二份占用表，
 * 不在选择设备时登录、拨号、停止、复用 SDK 连接或改写接口参数。
 */
import { isActive, type Snapshot } from '@/session';
import { monitorHosts } from '@/services/monitor';

type SelectionState = Pick<Snapshot, 'source' | 'mode' | 'profile' | 'calls'>;

/** 只有离线多窗口演示会定位已有监控。原版、插件和 UMP 继续允许先选空位再尝试原接口。 */
export function canLocateCamera(state: SelectionState) {
  return state.source === 'mock' && state.profile === 'sdk' && state.mode === 'explore_more';
}

/**
 * current 和返回值均为从零开始的普通窗口下标。号码保持字符串，不能把带前导零的设备合并。
 * 同一目标在接通或释放中也要定位原位，避免快速重复点击跳到另一格。轮巡、会议和点呼不能当作摄像头。
 * 新设备优先尊重用户选好的空位，满屏时保留原选择，由表单明确提示当前窗口的释放对象。
 */
export function selectCameraWindow(state: SelectionState, current: number, target: string) {
  const hosts = monitorHosts(state);
  const active = state.calls.filter(isActive);
  const selected = hosts[current] ? current : 0;
  if (canLocateCamera(state)) {
    const match = active.find((call) => !call.preview && call.target === target && hosts.includes(call.container));
    if (match) return hosts.indexOf(match.container);
  }
  const occupied = new Set(active.map((call) => call.container));
  if (!occupied.has(hosts[selected]!)) return selected;
  const available = hosts.findIndex((name) => !occupied.has(name));
  return available < 0 ? selected : available;
}
