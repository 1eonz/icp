/**
 * 只在本地离线模式使用的共享线程。一个入口一组端口，标签关闭时转移主页，
 * 释放关联的通话和待发送通知，避免离开的页面继续占用设备或触发迟到的接通。
 */
import type { Command, DemoProfile, MultiMode } from '@/contracts/mock';
import { fields, initialState, type Action, type Update } from '@/contracts/runtime';
import { notice, prepare, rejection } from './response';

import { createSmsInterval, dispatchIssue } from '@/services/dispatch';

interface Page {
  port: MessagePort;
  key: string;
  timers: Set<number>;
}
interface Call {
  preview?: Action['preview'];
  page: Page;
  target: string;
  container: string;
  timers: Set<number>;
}
const pages = new Set<Page>();
const calls = new Map<string, Call>();
let pageNumber = 0;
let callNumber = 700000;
let user = '';
let profile: DemoProfile = 'sdk';
let mode: MultiMode = 'explore_more';
// 与原 Worker 的短信实例一样，同一入口的所有标签共享上次发送尝试的时刻。
let allowSms = createSmsInterval();

/** 主页面随端口加入顺序变化，次页面继承已有登录态，不触发第二次登录。 */
function broadcast() {
  for (const page of pages) {
    send(page, {
      kind: 'state',
      state: {
        ...initialState(profile, 'mock'),
        mode,
        status: 'ready',
        pageRole: page === firstPage() ? 'main' : 'secondary',
        pageCount: pages.size,
        isLoggedIn: Boolean(user),
      },
    });
  }
}
/** Set 维持接入顺序，原主页面离开后由下一位接替。 */
function firstPage() {
  return pages.values().next().value;
}

/** 接收方只取本端口消息，无需传用户身份、登录凭据或其它页面的载荷。 */
function send(page: Page, message: Update) {
  if (pages.has(page)) page.port.postMessage(message);
}

/** 定时器属于某个页面，也可额外属于某一路通话，先结束的一方负责撤销。 */
function later(page: Page, ms: number, task: () => void, call?: Call) {
  const timer = self.setTimeout(() => {
    page.timers.delete(timer);
    call?.timers.delete(timer);
    if (pages.has(page)) task();
  }, ms);
  page.timers.add(timer);
  call?.timers.add(timer);
}
/** 取消这一路还没触发的接通或断流通知，不影响同页其他通话。 */
function forgetCall(cid: string) {
  const call = calls.get(cid);
  if (!call) return;
  for (const timer of call.timers) {
    self.clearTimeout(timer);
    call.page.timers.delete(timer);
  }
  calls.delete(cid);
}
/** 页面离开时回收自己的通话和延迟通知，避免继续占用其他标签需要的号码。 */
function clearPage(page: Page) {
  for (const [cid, call] of calls) if (call.page === page) forgetCall(cid);
  for (const timer of page.timers) self.clearTimeout(timer);
  page.timers.clear();
}

/** 登出与释放仅影响各自的生命周期。发出回调后按样例延迟逐条送达后续通知。 */
function run(page: Page, action: Action) {
  const { entry, input, id, scenario } = action;
  const method = entry.domain + '.' + entry.method;
  const respond = (data: unknown) => send(page, { kind: 'trace', phase: 'callback', method, id, data });
  const refuse = (rsp: string, desc: string) => respond({ rsp, desc });
  const login = method === 'auth.unifiedLogin';
  const logout = method === 'auth.unifiedLogout';
  const opening = method === 'video.monitorVideo' || !!action.preview;
  // 目录中独立的退会样例沿用原回放，只有确实存在该通话时才检查归属并销毁定时器。
  const leaving = method === 'conf.exitVideoConf' && calls.has(String(input.cid));
  const closing = method === 'video.release' || leaving;
  if ((login || logout) && page !== firstPage()) {
    send(page, { kind: 'trace', phase: 'error', method, id, data: '登录与登出由主标签页操作' });
    return;
  }
  // .090 先登记时间，再检查登录和正文。被拒绝也刷新时刻，不能自动补发。
  if (method === 'sms.sendDispSMS' && !allowSms(Date.now())) {
    refuse('-4', '两次发送短信的间隔须大于 1 秒');
    return;
  }
  const denied = rejection(action, Boolean(user));
  if (denied) {
    respond(denied);
    return;
  }
  if (!entry.sample.modes.includes(mode)) {
    refuse('-2', '此样例不适用于 ' + mode);
    return;
  }
  const issue = dispatchIssue(method, input);
  if (issue) {
    refuse('-2', issue);
    return;
  }
  const target = String(input.to ?? input.confId);
  const container = String(input.playerContainerID);
  let cid = '';
  if (opening) {
    for (const call of calls.values()) {
      // 演练使用单个独立会话，防止把并行接通误示为原运行时已允许监控、会议和点呼混开。
      if (call.preview || action.preview) {
        refuse('-2', '请先释放当前监控、视频电话或会议，再开始演练');
        return;
      }
      if (call.page === page && call.container === container) {
        refuse('-2', '播放容器已占用');
        return;
      }
    }
    if (Array.from(calls.values()).some((call) => call.target === target)) {
      refuse('-5', '多窗口模式不支持重复监控同一目标');
      return;
    }
    cid = String(++callNumber);
  } else if (closing) {
    cid = String(input.cid);
    const current = calls.get(cid);
    if (current?.page !== page || leaving !== (current.preview === 'conference')) {
      refuse('-2', '请在发起页面使用对应的释放操作');
      return;
    }
  }
  const { values, preview, response } = prepare(action, page.key, user, cid);
  send(page, { kind: 'trace', phase: 'request', method, id, data: preview });
  respond(response);
  if (scenario === 'failure' || (fields(response).rsp !== undefined && String(fields(response).rsp) !== '0')) return;
  if (login || logout) {
    if (logout) for (const other of pages) clearPage(other);
    user = login ? String(input.user || '8800001') : '';
    broadcast();
  }
  if (opening) calls.set(cid, { page, target, container, preview: action.preview, timers: new Set() });
  if (closing) forgetCall(cid);
  const call = calls.get(cid);
  for (const notification of entry.sample.notifications) {
    later(
      page,
      notification.afterMs,
      () => {
        const event = notice(action, notification, values);
        send(page, { kind: 'trace', phase: 'event', method, id, ...event });
      },
      call,
    );
  }
  if (opening && scenario === 'disconnect') {
    // 点呼与入会的接通通知分别晚于发起约 6 秒和 2 秒。按本次样例里的接通时刻再延迟，
    // 否则「接通后断流」会在振铃阶段取消全部通知，无法验证出图后的资源清理。
    const connected = entry.sample.notifications.find((item) => item.cmd === 'videoNotify' && item.rsp === '3003');
    const disconnectMs = (connected?.afterMs ?? 0) + 1200;
    later(
      page,
      disconnectMs,
      () => {
        forgetCall(cid);
        send(page, {
          kind: 'trace',
          phase: 'event',
          method,
          id,
          eventName: 'OnCallRelease',
          data: { rsp: '3009', value: { cid, reason: '模拟断流' } },
        });
      },
      call,
    );
  }
}

/** 端口由 SharedWorker 建立，所有请求的归属取自连接本身。 */
self.addEventListener('connect', ((event: MessageEvent) => {
  const port = event.ports[0];
  if (!port) return;
  const page: Page = { port, key: 'mock-tab-' + ++pageNumber, timers: new Set() };
  /** 主动离开和浏览器检测到对端已关闭可能先后发生。只移交一次，避免清除后来新页面的会话。 */
  function leave() {
    if (!pages.delete(page)) return;
    clearPage(page);
    page.port.close();
    if (!pages.size) {
      user = '';
      allowSms = createSmsInterval();
    }
    broadcast();
  }
  port.addEventListener('close', leave);
  port.onmessage = (e: MessageEvent<Command>) => {
    const cmd = e.data;
    if (cmd.kind === 'connect') {
      profile = cmd.profile;
      mode = cmd.mode;
      pages.add(page);
      broadcast();
    } else if (cmd.kind === 'close') {
      leave();
    } else if (pages.has(page)) run(page, cmd.action);
  };
}) as EventListener);
