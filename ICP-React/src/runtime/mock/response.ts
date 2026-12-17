/**
 * 按资料填入 input 模板，与 Worker 状态、页面展示解耦。只读自有字段，绝不解释执行调用字符串。
 * 整个占位符返回原始类型，嵌在路径中的参数转为显示文本。回放预览从不执行 HTTP。
 */
import { fields, type Action, type Fields } from '@/contracts/runtime';

interface Values {
  input: Fields;
  isdn: string;
  tabPageId: string;
  cid: string;
}

/** 读取 monitorParam.fmt 这类多级字段，空字符串、0 和 false 均是合法的显式值。 */
function lookup(name: string, values: Values): unknown {
  let current: unknown = values;
  if (name === 'loginUserName') return values.input.user ?? values.isdn;
  if (name === 'sdkVersion') return '026.100.090';
  for (const part of name.split('.')) {
    const object = fields(current);
    if (!Object.hasOwn(object, part)) return undefined;
    current = object[part];
  }
  return current;
}

export function expand(value: unknown, values: Values): unknown {
  if (Array.isArray(value)) return value.map((item) => expand(item, values));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([name, child]) => [name, expand(child, values)]));
  if (typeof value !== 'string') return value;
  const variable = /^\{([\w.-]+)\}$/.exec(value)?.[1];
  if (variable) return lookup(variable, values);
  return value.replace(/\{([\w.-]+)\}/g, (match, name) => String(lookup(name, values) ?? match));
}

/** 集中确认样本中的可判断拒绝条件。描述性错误只供查看，不把中文描述当可执行表达式。 */
export function rejection(action: Action, loggedIn: boolean) {
  const { entry, input } = action;
  const local = entry.sample.localErrors;
  if (!loggedIn && entry.method !== 'unifiedLogin') {
    const denied = local.find((item) => item.when.includes('未登录'));
    if (denied) return { ...fields(denied.callback), desc: '请先登录' };
  }
  if (entry.method === 'monitorVideo') {
    const opts = fields(input.monitorParam);
    const valid =
      typeof input.to === 'string' &&
      input.to.length > 0 &&
      input.to.length <= 19 &&
      typeof input.playerContainerID === 'string' &&
      !!input.playerContainerID &&
      ['0', '1'].includes(opts.mute as string) &&
      ['0', '1'].includes(opts.confirm as string) &&
      ['0', '1', '2'].includes(opts.camera as string) &&
      (!opts.fmt || ['4K', '2K', '1080P', '720P', 'D1', 'CIF', 'QCIF', 'GCIF'].includes(opts.fmt as string)) &&
      (!opts.videooffer || ['0', '1', '2', '3'].includes(opts.videooffer as string));
    if (!valid) return { rsp: '-2', desc: '请检查号码、容器和监控参数的类型与取值' };
  }
}

/** 对照 ICPSDK_Dispatch_Video 的缺省规则填预览，不能改写参数编辑器里的原对象。 */
export function prepare(action: Action, tabPageId: string, isdn: string, cid: string) {
  const { input, entry } = action;
  const values = { input, tabPageId, isdn, cid };
  if (entry.method === 'monitorVideo') {
    const param = fields(input.monitorParam);
    values.input = {
      ...input,
      monitorParam: { ...param, fmt: param.fmt || '4K', videooffer: param.videooffer || '2' },
    };
  }
  const preview = {
    call: entry.call,
    operateId: entry.sample.toWorker?.operateId ?? null,
    input,
    requests: entry.sample.http.map((h) => ({
      method: h.method,
      path: expand(h.path, values),
      body: expand(h.body, values),
    })),
  };
  const response =
    action.scenario === 'failure'
      ? (entry.sample.http[0]?.fail ?? { rsp: '-1', desc: '模拟失败' })
      : entry.sample.callback;
  return { values, preview, response: expand(response, values) };
}

/** 仅映射源码已确认的视频信令，缺失的振铃和未核实的其它通知保留原 cmd。 */
export function notice(action: Action, n: Action['entry']['sample']['notifications'][number], values: Values) {
  const events: Record<string, string> = {
    '3004': 'OnDialOutProceeding',
    '3005': 'OnDialOutRinging',
    '3003': 'OnCallConnect',
    '3009': 'OnCallRelease',
  };
  const eventName = n.cmd === 'videoNotify' ? events[n.rsp] : undefined;
  const value = fields(expand(n.value, values));
  if (values.cid && n.cmd === 'videoNotify') {
    value.cid = values.cid;
    if (action.preview === 'video') value.callee = values.input.to;
    if (action.entry.method === 'monitorVideo') {
      value.calltype = 'monitor';
      value.callee = values.input.to;
    }
  }
  const data: Fields = { cmd: n.cmd, value };
  if (n.rsp) data.rsp = n.rsp;
  if (eventName) data.eventName = eventName;
  if (action.entry.sample.source.includes('顶层字段')) {
    for (const field of ['statustype', 'statusvalue', 'opt']) {
      if (Object.hasOwn(value, field)) {
        data[field] = value[field];
        delete value[field];
      }
    }
  }
  return { eventName: eventName ?? n.cmd, data };
}
