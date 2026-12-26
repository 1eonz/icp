/**
 * 以两份原版 Worker 和多窗口组合源码实测 SDK 将要交给浏览器的请求。离线合成数据和传输替身只在测试里生效。
 * 不用新实现生成“期望请求”，直接核对固定契约，避免适配器和期望值同时写错仍通过。
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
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
function connect(profile: 'sdk' | 'ump' | 'integrated') {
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

/** 多窗口 936 的 45 号通知先于受理回执。真实录制不含此信令，本例用内存中的已接通状态验证原路由。 */
test.each(['sdk', 'ump', 'integrated'] as const)(
  '%s 透传在参数错误或无通话时拒绝，四种接通状态均按原号开关',
  (profile) => {
    const { request, connectCall, replies, requests, sockets, tab } = connect(profile);
    const cid = '0071';
    const base = { cid, type: '2', switch: '1' };
    const before = requests.length;
    const sent = sockets[0]!.sent.length;
    for (const [index, extra] of [{ type: '9' }, { destAudio: 2 }, { bitDepth: 8 }, { direction: '3' }, {}].entries()) {
      const start = replies.length;
      const funcId = 70 + index;
      request(936, { ...base, ...extra, funcId });
      expect(replies.slice(start).map((reply) => reply.value)).toMatchObject([
        { funcId, rsp: index < 4 ? '-2' : '-4' },
      ]);
    }
    for (const [index, kind] of (['VIDEO', 'VIDEOCONF', 'MONITOR', 'GROUP'] as const).entries()) {
      const id = '00' + (71 + index);
      connectCall(kind, id);
      for (const enabled of ['1', '0']) {
        const start = replies.length;
        const funcId = 80 + index * 2 + Number(enabled);
        const input = { cid: id, type: '2', switch: enabled };
        request(936, { ...input, funcId });
        expect(replies.slice(start)).toMatchObject([
          { type: 'worker_request', tabPageId: tab, value: { funcId: 45, value: input } },
          { type: 'response', tabPageId: tab, value: { funcId, rsp: '0' } },
        ]);
      }
    }
    // 透传由页端处理，不能悄悄增加平台请求、远端消息或新的连接。
    expect(requests).toHaveLength(before);
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.sent).toHaveLength(sent);
  },
);

/** 只运行本版本 28 号页端处理方法，给它独立的合成媒体表和事件出口。按语法取完整赋值，不依赖缩进。 */
function tonePage(profile: 'sdk' | 'ump' | 'integrated', funcId: string) {
  const source =
    profile === 'integrated'
      ? readFileSync('src/sdk/noplugin/page/tone-control.js', 'utf8')
      : readFileSync('vendor/' + profile + '/js/huaweiSDK/ICPSDK_ALL.js', 'utf8');
  const file = ts.createSourceFile('page.js', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const methods = file.statements.filter(
    (item) =>
      ts.isExpressionStatement(item) &&
      ts.isBinaryExpression(item.expression) &&
      item.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      item.expression.left.getText(file) === 'ICPSDK_Dispatch_NoPlugin.prototype.sendDTMF_wrequst',
  );
  expect(methods).toHaveLength(1);
  const event = vi.fn();
  const media = new Map();
  const prototype = {} as { sendDTMF_wrequst(data: unknown): void };
  runInNewContext(methods[0]!.getText(file), {
    ICPSDK_Dispatch_NoPlugin: { prototype },
    _mediaWssMap: media,
    funcMap: { [funcId]: event },
  });
  return { event, media, prototype };
}

/** .090 原有行为的对照。28 号指令交给页面后没有 MSP 应答，不能把第一次受理当成后续按键已可用。 */
test.each(['sdk', 'ump', 'integrated'] as const)('%s 二次拨号在多窗口免插件的第二次调用仍被拒绝', (profile) => {
  const { request, replies, tab, connectCall } = connect(profile);
  const eventName = 'OnSendToDTMFResult';
  const funcId = 'MSPNotify' + eventName;
  request(1001, { eventType: 'MSPNotify', eventName, funcId });
  // 910 先按 checkCid 校验，带前导零的字符串在这里被拒。不得把 936 的字段约束套给所有设备操作。
  request(910, { cid: '0071', function: '1', funcId: 90 });
  expect(replies.at(-1)?.value).toMatchObject({ funcId: 90, rsp: '-2', desc: 'sendDTMF: The cid is invalid' });
  connectCall('VIDEO', '71');
  const start = replies.length;
  request(910, { cid: '71', function: '1', funcId: 91 });
  expect(replies.slice(start)).toMatchObject([
    {
      type: 'worker_request',
      value: { funcId: 28, value: { funcId, eventName, cid: '71', function: '1', reqId: tab } },
    },
    { type: 'response', value: { funcId: 91, rsp: '0' } },
  ]);
  // 无设备、按键无效、录音器未就绪和正常受理在 .090 都交付同一结果。保留此项兼容性证据，
  // 不能将 rsp=0 当作对端已收到按键。全部观察均发生在第二次调用之前。
  const { media, prototype, event } = tonePage(profile, funcId);
  for (const code of [null, -1, -2, 0]) {
    const send = vi.fn(() => code);
    if (code !== null) media.set('71', { capture: { send_dtmf: send } });
    // 旧实现把输入原地改成事件。每次只交付一次请求副本，不能复用已被删除的 funcId 或按键。
    prototype.sendDTMF_wrequst(structuredClone(replies[start]!.value.value));
    if (code !== null) expect(send).toHaveBeenCalledExactlyOnceWith('1');
    expect(event).toHaveBeenCalledExactlyOnceWith({ eventName, rsp: '0', value: { cid: '71', function: '1' } });
    event.mockClear();
  }
  vi.advanceTimersByTime(1000);
  request(910, { cid: '71', function: '2', funcId: 92 });
  expect(replies.slice(start + 2)).toMatchObject([
    { type: 'response', value: { funcId: 92, rsp: '-4', desc: 'sendDTMF: last operation is not finished' } },
  ]);
});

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
