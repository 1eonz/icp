/**
 * 页面会话独立于 React 持有。所有回调、跨标签状态和媒体观测都在这里合并，
 * UI 拿到的是低频不可变快照。每次调用预先登记，避免同步拒绝比页面更新来得更早。
 */
import type { ApiEntry, DemoProfile } from '@/contracts/mock';
import {
  fields,
  initialState,
  type Action,
  type Fields,
  type Runtime,
  type RuntimeState,
  type Source,
  type Trace,
  type Update,
} from '@/contracts/runtime';
import { appendLog, stringifyForDisplay, type LogEntry } from '@/diagnostics/safe-log';
import { CallRouting } from './call-routing';
import { dispatchKind } from '@/services/dispatch';
import { advanceDispatch, beginDispatch, type DispatchProgress } from './dispatch-progress';
import { idlePoll, VideoPolling, type PollState } from './video-polling';

export interface Camera {
  target: string;
  name: string;
}
export type CallStatus = 'calling' | 'accepted' | 'connected' | 'stopping' | 'released' | 'failed';
export interface Monitor {
  /** 缺省仍是原监控。离线入会必须用 exitVideoConf，不能调用结束全体会议的 endConf。 */
  preview?: Action['preview'];
  id: string;
  target: string;
  container: string;
  cid: string;
  status: CallStatus;
  scenario: Action['scenario'];
  started: number;
  connected?: number;
  firstDraw?: number;
  /** 进度通知可以先于接口回执到达，轮巡等待单独观察回执。 */
  replied?: boolean;
  stopId?: string;
  stopRequested?: boolean;
  /** 仅显示演练中本次会议通知的成员条目数，不将样例当成实际会议总人数。 */
  memberRows?: number;
}
/** 主工作台只订阅业务状态。日志和输出面板单独订阅完整快照，避免持续事件重画全部设备。 */
export interface Snapshot extends RuntimeState {
  dispatch: DispatchProgress;
  poll: PollState;
  /** 每条目录记录仅保留最近一次发起的本页操作号，不缓存账号、参数、返回对象或持续通知。 */
  latestOperations: Readonly<Record<string, string>>;
  cameras: Camera[];
  total: number;
  /** 旧版和分页查询共用一个设备目录。仅记录正在加载或最近完成的查询编号，登出时一并撤销。 */
  queryId?: string;
  /** 刷新时列表仍可查看，但自动演示必须等这一轮查询真正结束。 */
  queryStatus: 'idle' | 'loading' | 'complete' | 'failed';
  calls: Monitor[];
  error: string;
  authBusy: boolean;
}
/** 服务与测试仍从 getSnapshot 同步读取同一次更新内的业务字段和有界脱敏日志。 */
export interface SessionSnapshot extends Snapshot {
  logs: LogEntry[];
}
export const isActive = (call: Monitor) => call.status !== 'released' && call.status !== 'failed';

/** 只把旧版的两种摄像头查询关联到设备目录，其余含 list 的回执仅在输出和日志展示。 */
export function isCameraQuery(method: string) {
  return method === 'query.queryCameras' || method === 'query.queryCamerasV1';
}

/** 保留 SDK 原回执码，登录失败时仅补充排查建议。不能自动强制登录或把其它业务的 -1 误判为登录失败。 */
function errorDetail(message: Trace, real: boolean, sdk: boolean) {
  if (message.phase === 'error') return String(message.data);
  const reply = fields(message.data);
  const code = String(reply.rsp ?? reply.httpStatus);
  if (real && sdk && message.method === 'auth.unifiedLogin') {
    if (code === '4100') return '4100 该账号已在别处登录。如需让其他会话下线，可勾选强制登录后重试。';
    if (code === '-1') return '-1 登录请求失败，请检查服务地址、证书域名和端口。';
  }
  return code + ' ' + (!real && reply.desc ? String(reply.desc) : '调用失败，请检查参数与会话状态');
}

/** 服务通过一次操作描述调用运行时，事件与回执各自保留原始到达次序。 */
export class PageSession {
  private snapshot: SessionSnapshot;
  private view: Snapshot;
  private readonly runtime: Runtime;
  private readonly listeners = new Set<() => void>();
  private nextId = 0;
  private sequence = 0;
  private authTimer?: ReturnType<typeof setTimeout>;
  private authId = '';
  private disposed = false;
  private started = false;
  // 仅存未拿到通话号的释放意图，以操作号隔离同一容器的两代呼叫，绝不缓存认证或媒体载荷。
  private readonly pendingStops = new Map<string, ApiEntry>();
  private readonly routing = new CallRouting();
  readonly polling: VideoPolling;

  constructor(profile: DemoProfile, source: Source, runtime: Runtime) {
    this.runtime = runtime;
    // 离线 Worker 按端口先销毁通话再发事件。原版额外要求 SDK 媒体映射和 DOM 均已清空。
    this.polling = new VideoPolling(
      this,
      (poll) => this.update({ poll }),
      (hosts) => !this.disposed && (source === 'mock' || runtime.pollHostsFree?.(hosts) === true),
    );
    this.view = {
      ...initialState(profile, source),
      dispatch: {},
      poll: idlePoll,
      latestOperations: {},
      cameras: [],
      total: 0,
      queryStatus: 'idle',
      calls: [],
      error: '',
      authBusy: false,
    };
    this.snapshot = { ...this.view, logs: [] };
  }

  /** 仅由页面启动函数调用。Hooks 的反复挂载不会再开一个端口。 */
  start() {
    if (this.started || this.disposed) return;
    this.started = true;
    this.runtime.start(this.receive);
  }
  /** 外部订阅者拿同一个不可变快照，避免 React 在没有实际更新时反复渲染。 */
  getSnapshot = () => this.snapshot;
  /** 仅日志发生变化时沿用原引用，供 useSyncExternalStore 跳过主视图更新。 */
  getView = () => this.view;
  /** 每次追加或清空都会产生新数组；普通业务状态变化不会触发日志列表重绘。 */
  getLogs = () => this.snapshot.logs;
  /** 返回的取消函数只移除这一位观察者，原 SDK 注册在整个页面存活期间保留。 */
  subscribe = (listener: () => void) => {
    if (this.disposed) return () => undefined;
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  /** 批量替换本次变化的字段，关闭后丢弃迟到的回调。 */
  private update({ logs = this.snapshot.logs, ...changes }: Partial<SessionSnapshot>) {
    if (this.disposed) return;
    // 同一事件可能附带未变化的调度对象。只对真实变化的业务字段换引用，先更新两份视图再同步通知。
    if ((Object.keys(changes) as (keyof Snapshot)[]).some((key) => !Object.is(this.view[key], changes[key]))) {
      this.view = { ...this.view, ...changes };
    }
    this.snapshot = { ...this.view, logs };
    for (const listener of this.listeners) listener();
  }

  /** 先写入脱敏时间线，再按回调或持续事件分别推进业务，保留原到达顺序。 */
  private receive = (message: Update) => {
    if (this.disposed) return;
    if (message.kind === 'state') {
      const ended = this.snapshot.isLoggedIn && !message.state.isLoggedIn;
      if (ended) {
        this.polling.reset();
        this.pendingStops.clear();
        this.routing.clear();
        clearTimeout(this.authTimer);
        this.authId = '';
      }
      this.update({
        ...message.state,
        ...(ended
          ? {
              poll: idlePoll,
              cameras: [],
              total: 0,
              calls: [],
              dispatch: {},
              authBusy: false,
              queryId: undefined,
              queryStatus: 'idle' as const,
            }
          : {}),
      });
      return;
    }
    const { phase, method, id, data, eventName } = message;
    const title = eventName ?? method;
    const real = this.snapshot.source === 'original';
    // 多窗口上级需要对照 SDK 实际回执。仅 DNS 回调放行安装包地址，请求中的登录账号仍不进入日志。
    const sdk = this.snapshot.profile === 'sdk';
    const showReply = real && sdk && (phase === 'callback' || phase === 'event');
    const output = phase === 'callback' && method === 'auth.configSdkserverDNS' ? 'dns' : 'sdk';
    const content = stringifyForDisplay(data, real && phase !== 'error', showReply ? output : undefined);
    // 拒绝可能以普通回执同步到达。输出区和原业务分支共用判断，事件里的非零通知码不代表失败。
    const reply = fields(data);
    const bad =
      phase === 'error' ||
      (phase === 'callback' &&
        ((reply.rsp !== undefined && String(reply.rsp) !== '0') || Number(reply.httpStatus) >= 400));
    const logs = appendLog(this.snapshot.logs, { key: ++this.sequence, id, phase, title, content, rejected: bad });
    const dispatch = real ? this.snapshot.dispatch : advanceDispatch(this.snapshot.dispatch, message);
    this.update({ logs, dispatch });
    if (phase === 'callback' || phase === 'error') {
      // 过期请求仍可在时间线检查，不能覆盖最新的设备明细或把旧失败显示为当前错误。
      const cameraQuery = isCameraQuery(method);
      if (cameraQuery && id !== this.snapshot.queryId) return;
      // 上一轮登录、登出超时后仍可能回包。先记日志，再阻止过期错误覆盖新表单或提前撤下新计时器。
      if ((method === 'auth.unifiedLogin' || method === 'auth.unifiedLogout') && id !== this.authId) return;
      if (this.authId === id) {
        clearTimeout(this.authTimer);
        this.update({ authBusy: false });
      }
      if (bad) {
        if (cameraQuery) this.update({ queryStatus: 'failed' });
        this.pendingStops.delete(id);
        const detail = errorDetail(message, real, sdk);
        this.update({ error: method + ' · ' + detail });
        this.mapCalls((call) => {
          if (call.id === id && isActive(call) && call.connected === undefined) {
            this.routing.remember(call.cid);
            return { ...call, status: 'failed' };
          }
          if (call.stopId === id && isActive(call))
            return {
              ...call,
              status: call.connected !== undefined ? 'connected' : 'accepted',
              stopId: undefined,
              stopRequested: false,
            };
          return call;
        });
        return;
      }
      if (cameraQuery) this.setCameras(reply, method === 'query.queryCamerasV1');
      if (method === 'video.monitorVideo' || method === 'video.dialVideo' || method === 'conf.joinConf')
        this.mapCalls((call) =>
          call.id === id && isActive(call)
            ? { ...call, replied: true, status: call.status === 'calling' ? 'accepted' : call.status }
            : call,
        );
    }
    if (phase === 'event') this.applyEvent(message);
  };

  /** 设备只取本次 list 的明细。分页接口有时只携带 totalNum，旧版仍只识别 _listTotal。 */
  private setCameras(reply: Fields, paged: boolean) {
    const cameras: Camera[] = [];
    if (Array.isArray(reply.list)) {
      for (const item of reply.list) {
        const row = fields(item);
        if (row.isdn == null || String(row.isdn) === '') continue;
        cameras.push({ target: String(row.isdn), name: String(row.name || row.alias || '未命名设备') });
      }
    }
    const total = Number(reply._listTotal) || (paged && Number(reply.totalNum)) || cameras.length;
    this.update({ cameras, total, queryStatus: 'complete' });
  }

  /** 只在有匹配通话发生变化时通知 UI，跳过其他标签、语音或已结束呼叫。 */
  private mapCalls(transform: (call: Monitor) => Monitor) {
    const calls = this.snapshot.calls.map(transform);
    if (calls.some((c, i) => c !== this.snapshot.calls[i])) this.update({ calls });
  }

  /** 离线优先匹配请求代次，原 SDK 用 cid 或首次呼出时的目标号。已释放的旧呼叫不能复活。 */
  private applyEvent(event: Trace) {
    const value = fields(fields(event.data).value);
    const cid = String(value.cid ?? '');
    const target = String(value.callee ?? value.to ?? '');
    const { id, eventName } = event;
    // 会议资源通知独立于视频接通与第一帧。退会中、重入后和手工 JSON 的旧通知只留在日志中。
    if (this.snapshot.source === 'mock' && eventName === 'resourceNotify' && event.method === 'conf.joinConf') {
      const members = value.confMembersStatus;
      // .090 把 statustype 放在通知顶层，成员列表和会议号仍留在 value。
      if (fields(event.data).statustype === '39' && Array.isArray(members))
        this.mapCalls((call) =>
          call.id === id && call.preview === 'conference' && call.status === 'connected' && call.target === value.confId
            ? { ...call, memberRows: members.length }
            : call,
        );
      return;
    }
    const ended = eventName === 'OnCallRelease' || eventName === 'OnDialOutFailure';
    if (!eventName || (!ended && !['OnCallConnect', 'OnDialOutProceeding', 'OnDialOutRinging'].includes(eventName)))
      return;
    if (value.calltype && value.calltype !== 'monitor') return;
    const active = this.snapshot.calls.filter(isActive);
    const selected =
      this.snapshot.source === 'mock'
        ? active.find((call) => call.id === id || call.stopId === id)
        : this.routing.find(active, eventName, cid, target);
    if (!selected) return;
    let ready: ApiEntry | undefined;
    this.mapCalls((call) => {
      if (call !== selected) return call;
      if (ended) {
        this.routing.remember(cid || call.cid);
        this.pendingStops.delete(call.id);
        return { ...call, status: eventName === 'OnCallRelease' ? 'released' : 'failed' };
      }
      if (call.stopRequested && !call.stopId && cid) {
        ready = this.pendingStops.get(call.id);
        this.pendingStops.delete(call.id);
      }
      const connected = eventName === 'OnCallConnect' ? (call.connected ?? performance.now()) : call.connected;
      const status = call.stopRequested ? 'stopping' : connected !== undefined ? 'connected' : 'accepted';
      return { ...call, cid: cid || call.cid, connected, status };
    });
    // 先提交 cid 和状态，再允许原方法同步拒绝。相反的顺序会让拒绝结果被本次更新覆盖。
    if (ready) this.invoke(ready, { cid });
  }

  /** 只有播放器完成首次可观察绘制后才更新首帧，不能用 OnCallConnect 或 ACK 代替。 */
  noteFirstDraw = (id: string, time: number) => {
    this.mapCalls((call) =>
      call.id === id && call.status === 'connected' && call.firstDraw === undefined
        ? { ...call, firstDraw: time }
        : call,
    );
  };

  /** 释放提早到达时记录意图，收到 cid 再向原接口发出一次真实释放，防止挂错通话。 */
  stop(selected: Monitor, release: ApiEntry) {
    // 连续点击可能带着上一轮渲染的旧对象，必须重新取当前状态才知道是否已经请求过释放。
    const call = this.snapshot.calls.find((current) => current.id === selected.id);
    if (this.disposed || !call || !isActive(call) || call.stopRequested) return;
    if (call.cid) {
      this.invoke(release, { cid: call.cid });
      return;
    }
    this.pendingStops.set(call.id, release);
    this.mapCalls((item) => (item.id === call.id ? { ...item, status: 'stopping', stopRequested: true } : item));
  }

  /** 返回内部操作号供轮巡关联同步回执。未登记请求时返回 undefined，不改变原 SDK 的方法返回值。 */
  invoke(entry: ApiEntry, input: Fields, scenario: Action['scenario'] = 'normal', preview?: Action['preview']) {
    if (this.disposed) return;
    const method = entry.domain + '.' + entry.method;
    // 视频电话与入会快捷演练只绑定离线校准图，不把其参数或本地关联规则带进原始 SDK。
    if (
      preview &&
      (this.snapshot.source !== 'mock' || method !== (preview === 'video' ? 'video.dialVideo' : 'conf.joinConf'))
    )
      throw new Error('当前入口不支持该离线演练');
    const auth = method === 'auth.unifiedLogin' || method === 'auth.unifiedLogout';
    if (auth && this.snapshot.authBusy) return;
    const id = 'op-' + ++this.nextId;
    const kind = this.snapshot.source === 'mock' && dispatchKind(method);
    // 先登记，再允许同步拒绝。按完整目录 ID 区分两条同名的 exitVideoConf，旧回执不能覆盖新调用。
    this.update({
      error: '',
      latestOperations: { ...this.snapshot.latestOperations, [entry.id]: id },
      ...(kind ? { dispatch: beginDispatch(this.snapshot.dispatch, kind, id) } : {}),
    });
    if (auth) {
      this.authId = id;
      this.update({ authBusy: true });
      this.authTimer = setTimeout(
        () => this.update({ authBusy: false, error: '未收到认证回执，请确认主标签和 SDK 状态。未自动重试。' }),
        65000,
      );
    }
    // 旧菜单中的查询与分页查询都把本次明细送到设备目录。两者仍按各自方法和参数发送，不合并分页。
    if (isCameraQuery(method)) this.update({ queryId: id, queryStatus: 'loading' });
    if (method === 'video.monitorVideo' || preview) {
      const container = String(input.playerContainerID ?? '');
      const conflict = this.snapshot.calls.some((c) => c.container === container && isActive(c));
      // 真实 SDK 以自己的媒体映射判断冲突，沿原接口交付回执。已有画面仍持有旧 cid，
      // 不用试探请求替换它，否则同步拒绝或迟到回执会让用户失去停止原画面的入口。
      if (conflict) {
        if (this.snapshot.source === 'mock') {
          this.receive({ kind: 'trace', phase: 'callback', method, id, data: { rsp: '-2', desc: '该容器已在使用' } });
          return;
        }
        if (this.snapshot.profile === 'ump') {
          // UMP 的位置参数方法没有单次监控回执，沿用组件自己的占用保护。
          this.receive({
            kind: 'trace',
            phase: 'error',
            method,
            id,
            data: '所选窗口正在使用，请先释放或选择空闲窗口。',
          });
          return;
        }
      } else {
        const old = this.snapshot.calls.find((call) => call.container === container);
        if (old) this.pendingStops.delete(old.id);
        const call: Monitor = {
          id,
          preview,
          container,
          target: String(input.to ?? input.confId ?? ''),
          cid: '',
          status: 'calling',
          scenario,
          started: performance.now(),
        };
        const calls = this.snapshot.calls.filter((item) => item.container !== container);
        this.update({ calls: [...calls, call] });
      }
    }
    if (
      (method === 'video.release' || (this.snapshot.source === 'mock' && method === 'conf.exitVideoConf')) &&
      input.cid
    ) {
      this.mapCalls((call) =>
        call.cid === String(input.cid) && isActive(call)
          ? { ...call, stopId: id, stopRequested: true, status: 'stopping' }
          : call,
      );
    }
    try {
      this.runtime.invoke({ entry, input, id, scenario, ...(preview ? { preview } : {}) });
    } catch {
      this.receive({
        kind: 'trace',
        phase: 'error',
        method,
        id,
        data: '该调用在当前运行时不可用，请核对登录状态、方法和参数。',
      });
    }
    return id;
  }
  /** 清空只影响可见日志和输出索引。保留活动通话、请求路由及订阅，后续通知仍写入时间线。 */
  clear = () => this.update({ logs: [], latestOperations: {}, error: '' });
  dismiss = () => this.update({ error: '' });
  /** 反复关闭无副作用。页面离开只释放本页资源，不向其他标签广播登出。 */
  close() {
    if (this.disposed) return;
    this.disposed = true;
    this.polling.reset();
    clearTimeout(this.authTimer);
    this.pendingStops.clear();
    this.routing.clear();
    this.listeners.clear();
    this.runtime.close();
  }
}
