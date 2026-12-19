/**
 * 仅跟踪本页离线调度样例的最近一次动作。由 PageSession 在调用前登记，在真实回放回执和通知到达时推进。
 * 同类操作共享一个位置，旧操作仍完整写入时间线。这里不保留号码、正文、坐标、原始通知或计时器。
 */
import { fields, type Trace } from '@/contracts/runtime';
import { dispatchKind, type DispatchKind } from '@/services/dispatch';

/** 相反动作复用同一行，避免退出组呼、取消订阅之后仍把上一次的接通或推送当成当前操作。 */
const lane = {
  voice: 'voice',
  hangup: 'voice',
  group: 'group',
  leave: 'group',
  sms: 'sms',
  volume: 'volume',
  subscribe: 'location',
  unsubscribe: 'location',
} as const;

interface Progress {
  id: string;
  kind: DispatchKind;
  phase: 'waiting' | 'accepted' | 'notified' | 'failed';
  message: string;
  rank: number;
  cid?: string;
}
export type DispatchProgress = Partial<Record<(typeof lane)[DispatchKind], Progress>>;

/** 控件可在操作对之间切换，读取最近一次回放的进度；切换本身不产生调用。 */
export function latestDispatch(progress: DispatchProgress, kind: DispatchKind) {
  return progress[lane[kind]];
}

/** 在调用之前登记操作号，保证同步失败也能命中；输入字段只属于原请求。 */
export function beginDispatch(progress: DispatchProgress, kind: DispatchKind, id: string): DispatchProgress {
  return { ...progress, [lane[kind]]: { id, kind, phase: 'waiting', rank: 0, message: '等待回执' } };
}

/** 只解释已核对的离线通知。组呼加入样例只返回 ObjId，绝不能当成退出所需的 cid。 */
function notice(kind: DispatchKind, trace: Trace) {
  const { rsp, value } = fields(trace.data);
  const body = fields(value);
  const cid = typeof body.cid === 'string' && /^\d{1,10}$/.test(body.cid) ? body.cid : undefined;
  const code = trace.eventName + '/' + String(rsp);
  if (kind === 'voice') {
    if (code === 'voiceNotify/2005') return { rank: 1, message: '正在呼出', cid };
    if (code === 'voiceNotify/2006') return { rank: 2, message: '对方振铃', cid };
    if (code === 'voiceNotify/2003') return { rank: 3, message: '语音已接通', cid };
  }
  if (kind === 'hangup' && code === 'voiceNotify/2010') return { rank: 1, message: '语音已释放', cid };
  if (kind === 'group' && code === 'moduleNotify/0' && body.type === '1' && body.ret === '0')
    return { rank: 1, message: '已收到入组结果，样例未提供通话号' };
  if (kind === 'leave' && code === 'groupCallNotify/1007') return { rank: 1, message: '已收到退出通知' };
  if (kind === 'sms' && code === 'msNotify/0' && body.type === '0001')
    return { rank: 1, message: '已收到消息通知，终端送达待确认' };
  if (code === 'gisNotify/0') {
    if (kind === 'subscribe' && Array.isArray(body.list)) return { rank: 2, message: '已收到位置样例' };
    if (kind === 'subscribe' && Array.isArray(body.uelist)) return { rank: 1, message: '已收到订阅结果，等待位置样例' };
    if (kind === 'unsubscribe' && Array.isArray(body.uelist)) return { rank: 1, message: '已收到取消订阅结果' };
  }
}

/** 拒绝后不再推进，慢通知不能倒退。无关事件原样返回，避免让每帧日志触发新的状态分配。 */
export function advanceDispatch(progress: DispatchProgress, trace: Trace): DispatchProgress {
  const kind = dispatchKind(trace.method);
  if (!kind) return progress;
  const current = latestDispatch(progress, kind);
  if (!current || current.kind !== kind || current.id !== trace.id || current.phase === 'failed') return progress;
  let next: Progress;
  if (trace.phase === 'event') {
    const update = notice(kind, trace);
    if (!update || update.rank <= current.rank) return progress;
    next = { ...current, ...update, phase: 'notified' };
  } else if ((trace.phase === 'callback' || trace.phase === 'error') && current.phase === 'waiting') {
    const reply = fields(trace.data);
    const ok = trace.phase === 'callback' && String(reply.rsp) === '0' && !(Number(reply.httpStatus) >= 400);
    const message = kind === 'volume' ? '查询已受理，样例不返回音量值' : '已受理，等待通知';
    next = { ...current, phase: ok ? 'accepted' : 'failed', message: ok ? message : '回放失败，请查看调试记录' };
  } else return progress;
  return { ...progress, [lane[kind]]: next };
}
