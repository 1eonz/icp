/**
 * 工作台内部适配协议。这里只表达一次调用和后续事件的关系，原 ICPSDK 的返回值、回调和入参都归原脚本管理。
 * React 只读取小型不可变状态，媒体帧、端口、口令不属于状态快照。
 */
import type { ApiEntry, DemoProfile } from './mock';

export type Mode = 'explore_more' | 'window' | 'wssflow' | 'explore_one';
export type Fields = Record<string, unknown>;
export type Stage = 'request' | 'callback' | 'event' | 'error' | 'info';
export type Source = 'mock' | 'original';

/** 真机配置由调试者在页面显式填写，端口沿用旧接口的字符串表示。 */
export interface Environment {
  mode: Mode;
  serverAddress: string;
  serverDomain: string;
  serverHttpPort: string;
  serverWSPort: string;
  /** 缺省时让原 SDK 根据系统架构与运行能力选择。0 和 1 是原入口接受的数值。 */
  decodeType?: 0 | 1;
}

export interface RuntimeState {
  profile: DemoProfile;
  source: Source;
  status: 'starting' | 'idle' | 'loaded' | 'ready' | 'failed';
  pageRole: 'main' | 'secondary' | 'sdk';
  pageCount: number;
  isLoggedIn: boolean;
  mode: Mode;
}

/** 每次调用都有自己的关联号。cid 在信令到达后才出现，不能在发起请求时假定已经接通。 */
export interface Action {
  /** 只在离线快捷操作中启用校准画面，通用目录仍按资料回放，真实调用不携带此字段。 */
  preview?: 'video' | 'conference';
  id: string;
  entry: ApiEntry;
  input: Fields;
  scenario: 'normal' | 'failure' | 'no-frame' | 'disconnect';
}
export interface Trace {
  kind: 'trace';
  id: string;
  phase: Stage;
  method: string;
  data: unknown;
  eventName?: string;
}
export type Update = Trace | { kind: 'state'; state: RuntimeState };
export type Report = (update: Update) => void;

export interface Runtime {
  /** 开始订阅，与组件的挂载次数无关。 */
  start: (report: Report) => void;
  /** 发送一次命令，回调、持续事件、同步拒绝均经 report 单独返回。 */
  invoke: (action: Action) => void;
  /** 只解绑当前页面自己的资源。 */
  close: () => void;
  /** 仅原版多窗口 SDK 轮巡复用容器前读取。映射未知时禁止自动重开。 */
  pollHostsFree?: (hosts: readonly string[]) => boolean;
  /** 显式加载或连接仅在原运行时模式提供。 */
  load?: () => Promise<void>;
  connect?: (environment: Environment) => void;
}

/** 入口就绪和登录是相互独立的阶段。未经操作的真机页不能创建网络连接。 */
export function initialState(profile: DemoProfile, source: Source): RuntimeState {
  return {
    profile,
    source,
    status: source === 'mock' ? 'starting' : 'idle',
    pageRole: source === 'mock' ? 'secondary' : 'sdk',
    pageCount: 0,
    isLoggedIn: false,
    mode: 'explore_more',
  };
}

/** 仅对字典取字段，数组、null 或异常载荷均按空对象处理。 */
export function fields(value: unknown): Fields {
  return typeof value === 'object' && value && !Array.isArray(value) ? (value as Fields) : {};
}
