/** 离线业务样例的结构。记录来源域和真正的 dispatch 方法分开，例如群组里的查询实际属于 query。 */
import type { Action, Fields } from './runtime';

export type DemoProfile = 'sdk' | 'ump';
/** 当前备份中配套完整的多窗口模式。explore_one 属于单窗口，不复用多窗口线程或假装支持。 */
export type MultiMode = 'explore_more' | 'window' | 'wssflow';
export const profileModes: Record<DemoProfile, MultiMode[]> = {
  sdk: ['explore_more', 'window', 'wssflow'],
  ump: ['explore_more', 'wssflow'],
};
/** 只解析离线回放选项。真实初始化始终由用户在原版联调页确认，URL 不注入服务器或账号。 */
export function resolveMockMode(profile: DemoProfile, selected: string | null): MultiMode {
  return profileModes[profile].find((mode) => mode === selected) ?? 'explore_more';
}
export interface ApiSample {
  name: string;
  call: string;
  summary: string;
  modes: string[];
  input: Fields;
  toWorker: { operateId: number; handler: string } | null;
  localErrors: Array<{ when: string; callback: unknown }>;
  http: Array<{ method: string; path: string; opt?: unknown; body: unknown; ok: unknown; fail: unknown }>;
  callback: unknown;
  notifications: Array<{ afterMs: number; cmd: string; rsp: string; value: unknown }>;
  events: string[];
  source: string[];
}
export interface ApiEntry {
  id: string;
  sourceDomain: string;
  domain: string;
  method: string;
  call: string;
  occurrence: number;
  sample: ApiSample;
  sourceConfidence: 'captured' | 'inferred';
}
export interface MockModuleFile {
  domain: string;
  records: ApiSample[];
}

/** 消息只在离线 SharedWorker 与原页面间使用。通话号由本地会话分配，不参与真实 SDK 的路由。 */
export type Command =
  { kind: 'connect'; profile: DemoProfile; mode: MultiMode } | { kind: 'close' } | { kind: 'invoke'; action: Action };
