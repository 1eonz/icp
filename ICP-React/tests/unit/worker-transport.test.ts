/**
 * 以两份原版 Worker 实测 SDK 将要交给浏览器的请求。离线合成数据和传输替身只在测试里生效。
 * 不用新实现生成“期望请求”，直接核对固定契约，避免适配器和期望值同时写错仍通过。
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createOfflineWorker } from './worker-platform';
import { command } from './fixture';
import { monitorInput } from '@/services/monitor';

const server = 'https://127.0.0.1:8002/sdkserver/v1';
const user = '8800001';
const headers = { 'WS-CLIENT-ID': user, session: 'fixture' };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

/** 启动原 Worker，先等 SDK 的初始化通知，再依次模拟 HTTP 登录成功与 WSS 注册完成。 */
function connect(profile: 'sdk' | 'ump') {
  const worker = createOfflineWorker(profile);
  const { request, tab, requests, sockets, replies } = worker;
  vi.advanceTimersByTime(100);
  expect(replies.at(-1)?.value).toMatchObject({ status: '0', funcId: 'sdkStatusNotify' });
  request(101, { user, password: 'offline-only', force: profile === 'ump' ? 'true' : 'false', funcId: 10 });
  const login = requests.at(-1)!;
  expect(login.url).toBe(server + '/register/' + user + '/unifilogin');
  expect(login.method).toBe('PUT');
  expect(login.headers).toEqual({ 'WS-CLIENT-ID': user, 'Content-Type': 'application/json' });
  expect(login.body).toMatchObject({
    reqId: tab,
    nomsp: 'true',
    loginUser: user,
    param: { SMSACK: 'true' },
    ackflag: 'true',
    ringFlag: '0',
  });
  // 原登录逻辑只透传字符串 true。false 应省略，不能补成布尔型或字符串。
  if (profile === 'ump') expect(login.body?.force).toBe('true');
  else expect(login.body).not.toHaveProperty('force');
  login.complete({ rsp: '4011', isdn: user, session: 'fixture' });
  const socket = sockets.at(-1)!;
  expect(socket.url).toBe('wss://127.0.0.1:8002/sdkserver?agentVersion=2.0&wsClientID=' + user);
  socket.onopen?.();
  expect(socket.sent[0]).toEqual({ cmd: 'registerEvents', isdn: user, session: 'fixture' });
  socket.receive({ cmd: 'registerEvents' });
  vi.advanceTimersByTime(1000);
  expect(replies.find((reply) => reply.value?.funcId === 10)?.value).toMatchObject({ rsp: '0' });
  return worker;
}

test.each(['sdk', 'ump'] as const)('%s 原 Worker 的登录、查询、监控和释放请求结构与重试间隔', async (profile) => {
  const { request, tab, requests, replies } = connect(profile);
  request(810, { funcId: 11 });
  const query = requests.at(-1)!;
  expect(query.url).toBe(server + '/querylist/' + user + '/camera/-1?reqId=' + tab);
  expect(query.method).toBe('GET');
  expect(query.headers).toEqual(headers);
  expect(query.body).toBeUndefined();
  query.complete({ rsp: '0', list: [{ isdn: '8801001' }] });
  expect(replies.at(-1)?.value).toMatchObject({ funcId: 11, list: [{ isdn: '8801001' }] });

  const entry = command('video.monitorVideo').entry;
  const args = monitorInput(entry, '8801001', 0, 'explore_more', '720P');
  request(301, { ...args, funcId: 12 });
  await Promise.resolve();
  const open = requests.at(-1)!;
  expect(open.url).toBe(server + '/video/' + user);
  expect(open.method).toBe('PUT');
  expect(open.headers).toEqual({ ...headers, 'Content-Type': 'application/json' });
  expect(open.body).toEqual({
    opt: 'monitor',
    to: '8801001',
    param: { fmt: '720P', mute: '0', confirm: '0', camera: '0', videooffer: '3', reqId: tab },
  });
  open.complete({ rsp: '0' });
  expect(replies.at(-1)?.value).toMatchObject({ funcId: 12, rsp: '0' });

  // 挂断的 reqId 在最外层。前三次模拟失败，分别检查重试前后 1 ms，第四次返回历史成功码 1。
  request(305, { cid: '71', funcId: 13 });
  for (const delay of [300, 600, 1200]) {
    const count = requests.length;
    const close = requests.at(-1)!;
    expect(close.timeout).toBe(10000);
    expect(close.method).toBe('DELETE');
    expect(close.url).toBe(server + '/video/' + user + '/close/71');
    expect(close.headers).toEqual({ ...headers, 'Content-Type': 'application/json' });
    expect(close.body).toEqual({ opt: 'close', cid: '71', reqId: tab });
    close.complete({}, 503);
    vi.advanceTimersByTime(delay - 1);
    expect(requests).toHaveLength(count);
    vi.advanceTimersByTime(1);
    expect(requests).toHaveLength(count + 1);
  }
  requests.at(-1)!.complete({ rsp: '1' });
  expect(replies.filter((reply) => reply.value?.funcId === 13).map((reply) => reply.value.rsp)).toEqual(['0']);
});

test('原设备域 916 组装的 MSP 文本保留数值 cid、命令和页面号，调用回执不等于窗口隐藏通知', () => {
  const { request, tab, commands, replies, listenForMsp } = connect('sdk');
  listenForMsp();
  request(916, { cid: '71', funcId: 14 });
  expect(commands).toEqual([
    { description: 'hide_video_window', cmd: 196616, cmd_cover: 65565, param: { cid: 71 }, reqId: tab },
  ]);
  expect(replies.at(-1)?.value).toMatchObject({ funcId: 14, rsp: '0' });
});
