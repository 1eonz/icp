/**
 * 离线语音、组呼、短信、音量和位置订阅的快捷参数。保留 .090 样例中的大小写、空字符串及未展示字段。
 * 页面只选方法、填字符串，实际请求、通知和回执继续由 PageSession 分发。真实入口仍直接使用原 SDK。
 */
import type { ApiEntry } from '@/contracts/mock';
import type { Fields } from '@/contracts/runtime';
import { methodOf } from './monitor';

export interface DispatchDraft {
  target: string;
  content: string;
}

/** 精确匹配已核对的方法。离线入口从同一表选择操作，避免把 voice.release 与 video.release 混用。 */
export const dispatchMethods = {
  voice: 'voice.dial',
  hangup: 'voice.release',
  group: 'group.joinTalkingGroup',
  leave: 'group.leaveTalkingGroup',
  sms: 'sms.sendDispSMS',
  volume: 'device.getVolume',
  subscribe: 'gis.subscribeGIS',
  unsubscribe: 'gis.unsubscribeGIS',
} as const;
export type DispatchKind = keyof typeof dispatchMethods;
const kinds = Object.keys(dispatchMethods) as DispatchKind[];

/** 未登记的样例继续走完整 JSON 编辑器，不能猜测同名接口的字段。 */
export function dispatchKind(method: string) {
  return kinds.find((kind) => dispatchMethods[kind] === method);
}

/** 仅对快捷表单拆分终端号，保留前导零、顺序、重复和空项，非法项交给校验器明确拒绝。 */
export function gisUsers(target: string) {
  return target.split(';').map((isdn) => ({ isdn }));
}

/** 按样例读取快捷字段。号码须保持字符串，语音目标可能带前导零。 */
export function dispatchDraft(entry: ApiEntry): DispatchDraft {
  const input = entry.sample.input;
  const users = Array.isArray(input.uelist) ? input.uelist.map((row) => row.isdn).join(';') : '';
  return {
    target: String(input.to ?? input.grpid ?? input.dest ?? input.cid ?? users),
    content: String(input.content ?? ''),
  };
}

/** 预览和回放各生成一份独立参数。只写当前业务可编辑的字段，不替用户纠正号码或清理正文空格。 */
export function dispatchInput(entry: ApiEntry, { target, content }: DispatchDraft): Fields {
  const input = entry.sample.input;
  switch (dispatchKind(methodOf(entry))) {
    case 'voice':
      return { ...input, to: target };
    case 'group':
      return { ...input, grpid: target };
    case 'leave':
    case 'hangup':
    case 'volume':
      return { ...input, cid: target };
    case 'subscribe':
    case 'unsubscribe':
      return { ...input, uelist: gisUsers(target) };
    case 'sms':
      return { ...input, dest: target, content };
    default:
      throw new Error('当前接口没有调度快捷参数');
  }
}

/**
 * .090 的 sendDispSMS 按 UTF-16 码元逐个执行 encodeURI，转义后长度大于 1 的计 3，否则计 1。
 * 空格也计 3。遇到代理码元时原循环会抛出 URIError，离线页提示不支持，避免让共享线程中断。
 */
export function smsLength(text: string): number | undefined {
  let length = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdfff) return undefined;
    length += encodeURI(text[i]!).length > 1 ? 3 : 1;
  }
  return length;
}

/** 仅检查本地可确定的入参错误。登录态、连续发送间隔和事件先后分别由共享线程处理。 */
export function dispatchIssue(method: string, input: Fields) {
  switch (dispatchKind(method)) {
    case 'voice':
      if (typeof input.to !== 'string' || !input.to || input.to.length > 19) return '语音号码应为 1 至 19 个字符';
      break;
    case 'group':
      // 手工 JSON 可传正整数，原 Worker 先用正则校验再比较范围，保留用户传来的类型。
      if (
        (typeof input.grpid !== 'string' && typeof input.grpid !== 'number') ||
        !/^[1-9]\d{0,12}$/.test(String(input.grpid))
      )
        return '群组号码应为 1 至 13 位正整数，首位不能为 0';
      break;
    case 'leave':
    case 'hangup':
    case 'volume': {
      // .090 的 checkCid 先检查 length 再执行 isNumber。允许单独的 0，不允许 01。
      // 只有 getVolume 在此判断之前对 -1 单独处理，原 JSON 传来的数值和字符串不互相改写。
      const cid = input.cid;
      if (method === dispatchMethods.volume && (cid === '-1' || cid === -1)) break;
      if (typeof cid !== 'string' || cid.length > 32 || !/^(0|[1-9]\d*)$/.test(cid) || Number(cid) > 2147483647)
        return '通话号应为 0 至 2147483647 的整数字符串，不能有多余的前导零';
      break;
    }
    case 'subscribe':
    case 'unsubscribe': {
      // 保留原数组和每项的其余字段。已有订阅总数属于服务器会话，离线不伪造 8000 项的累计状态。
      const users = input.uelist;
      if (!Array.isArray(users) || !users.length || users.length > 200) return '每次请选择 1 至 200 个终端';
      if (users.some((row) => typeof row?.isdn !== 'string' || !row.isdn || row.isdn.length > 19))
        return '每个终端号码应为 1 至 19 个字符，不能留空';
      break;
    }
    case 'sms': {
      if (typeof input.content !== 'string' || !input.content) return '请填写短信正文';
      const length = smsLength(input.content);
      if (length === undefined) return '正文含原 SDK 无法逐字编码的字符，请移除表情等特殊字符';
      if (length > 10000) return '短信正文超过 10000，请按 SDK 计数缩短';
      const recipients = typeof input.dest === 'string' ? input.dest.split(';') : [];
      if (!recipients.length || recipients.some((value) => !/^[1-9]\d*$/.test(value)))
        return '收件号码须为首位非零的数字，多个号码用英文分号隔开';
      if (recipients.length > 200) return '每次最多填写 200 个收件号码';
    }
  }
}

/** 离线 SharedWorker 内同一会话共用一次计时，拒绝也刷新时间，严格大于 1000 ms 才允许下一次尝试。 */
export function createSmsInterval() {
  let previous: number | undefined;
  return (nowMs: number) => {
    const allowed = previous === undefined || nowMs - previous > 1000;
    previous = nowMs;
    return allowed;
  };
}
