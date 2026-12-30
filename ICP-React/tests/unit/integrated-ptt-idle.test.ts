/**
 * 组呼放权跨线程回归。执行组合版实际拼接的 SharedWorker，用内存端口将 36 号请求交给页端，
 * 检查停麦与上级空闲通知的顺序、编号类型、回调内容和其它设备。所有编号及设备均为合成值。
 */
import { createContext, Script } from 'node:vm';
import { afterEach, expect, test, vi } from 'vitest';
import { eventSource, withPttIdleCid } from '../../build/integrated/ptt-idle';
import { legacySources, readSource, versionRoot } from '../../build/integrated/sources';
import { mediaPage, resetMediaPage } from './media-page';

const source = legacySources();
const worker = new Script(source.worker);
afterEach(resetMediaPage);

/** 在媒体页测试环境补上公共转发表，确保 26、27、36 与旧入口使用同一个函数编号。 */
function voicePage() {
  const page = mediaPage();
  page.read(source.forwarders + '\n;\n' + source.common);
  page.read(
    'Object.setPrototypeOf(cloudICP.dispatch.util, ICP_Dispatch_Util.prototype); cloudICP.dispatch.util.initFuncMap()',
  );
  return page;
}

/** 只替换登录态和消息端口。保留原发送函数的 JSON 转换、窗口寻址和事件登记。 */
function groupWorker(mode: string) {
  const context = createContext({ navigator: { userAgent: 'Offline', platform: 'Win32' } });
  worker.runInContext(context);
  const messages: { type: string; tabPageId: string; value: unknown }[] = [];
  const group = { isCurrentPtt: { grpid: '73', isPtt: true } };
  const event = {
    EVENT_LIST: { GroupCallNotify: { OnTalkingGroupCallPTTIdle: { funcId: 'idle' } } },
    delGroupCallNotify: context.ICPSDK_Dispatch_Event.prototype.delGroupCallNotify,
  };
  context.portList['2'] = { postMessage: (text: string) => messages.push(JSON.parse(text)) };
  context.mainPageId = '1';
  context.cloudICP = {
    config: { mode },
    dispatch: { group, event },
    grpCidList: { '73': '0042' },
    util: { sendLogOut: vi.fn() },
  };
  return { event, messages, group };
}

test.each([
  { input: { value: { cid: 0 }, cid: 42 }, expected: 0 },
  { input: { value: { cid: '42' }, cid: 42 }, expected: '42' },
  { input: { value: { cid: null }, cid: 42 }, expected: 42 },
  { input: { cid: 42 }, expected: 42 },
  { input: { value: {} }, expected: '0042' },
  { input: { value: null }, expected: '0042' },
])('1012 放权 $input 优先采用本次事件再查原组号，停麦只匹配 $expected', async ({ input, expected }) => {
  const { event, messages, group } = groupWorker('explore_more');
  const notification = { reqId: '2', opt: 'speaker', rsp: '1012', grpid: '73', isdn: 'local', ...input };
  const before = structuredClone(notification);
  await event.delGroupCallNotify(notification);
  expect(notification).toEqual(before);
  expect(messages).toHaveLength(2);
  expect(messages[0]).toMatchObject({ type: 'worker_request', tabPageId: '2' });
  const command = JSON.parse(String(messages[0]!.value));
  expect(command).toEqual({ funcId: 36, value: expected });
  expect(messages[1]).toMatchObject({
    type: 'event',
    tabPageId: '2',
    value: { eventName: 'OnTalkingGroupCallPTTIdle', rsp: '1012', funcId: 'idle', value: { grpid: '73' } },
  });
  expect(group.isCurrentPtt.isPtt).toBe(false);
  // 数字、数字字符串、带零前缀的字符串在旧 Map 中是不同的会话，停麦不得尝试其它形式。
  const { callbacks, context } = voicePage();
  const routes = [0, '42', 42, '0042'].map((cid) => ({ cid, capture: { stop: vi.fn() } }));
  for (const entry of routes) context._mediaWssMap.set(entry.cid, entry);
  callbacks[36]!(command);
  for (const entry of routes) expect(entry.capture.stop).toHaveBeenCalledTimes(entry.cid === expected ? 1 : 0);
});

/** 原包无匹配时仍通知空闲；插件模式不从免插件组号表恢复编号。 */
test.each(['explore_more', 'wssflow', 'window'])('%s 组呼未指定可用编号时不误停其他设备', async (mode) => {
  const { event, messages } = groupWorker(mode);
  const grpid = mode === 'explore_more' ? '74' : '73';
  await event.delGroupCallNotify({ reqId: '2', opt: 'speaker', rsp: 1012, grpid, value: {} });
  expect(JSON.parse(String(messages[0]!.value))).toEqual({ funcId: 36 });
  expect(messages[1]!.value).toEqual({
    eventName: 'OnTalkingGroupCallPTTIdle',
    rsp: 1012,
    funcId: 'idle',
    value: { grpid },
  });
});

test('旧式及包装停麦参数都保留零编号，半初始化设备和空消息不会抛错', () => {
  const { callbacks, context } = voicePage();
  const stop = vi.fn();
  context._mediaWssMap.set(0, { capture: { stop } });
  context._mediaWssMap.set(1, { capture: {} });
  for (const value of [0, { cid: 0 }, { value: 0 }, { value: { cid: 0 } }]) callbacks[36]!(value);
  for (const value of [null, false, '', { value: null }, { funcId: 36 }, 1]) callbacks[36]!(value);
  expect(stop).toHaveBeenCalledTimes(4);
});

/** 只有上行的采集器也可静音。缺少控制方法时保留单路失败、全部操作跳过的现有回调约定。 */
test.each([
  [26, 0],
  [27, 1],
])('麦克风操作 %i 保留状态 %i 和字符串回执，容忍空转发', (id, state) => {
  const { callbacks, context } = voicePage();
  const pauseAudio = vi.fn();
  context._mediaWssMap.set(0, { capture: { pauseAudio } });
  context._mediaWssMap.set('0', { capture: {} });
  context._mediaWssMap.set(8, null);
  const result = vi.fn();
  callbacks.result = result;
  for (const value of [null, undefined, { funcId: id }, { funcId: id, value: null, cid: 0 }]) callbacks[id]!(value);
  callbacks[id]!({ funcId: id, value: { cid: 0, reqId: '2', funcId: 'result' } });
  callbacks[id]!({ cid: '0', funcId: 'result' });
  callbacks[id]!({ funcId: id, value: { cid: '-1', funcId: 'result' } });
  expect(pauseAudio.mock.calls).toEqual([[state], [state]]);
  expect(result.mock.calls).toEqual([
    [{ rsp: '0', value: { cid: 0 } }],
    [{ rsp: '-1', value: { cid: '0' } }],
    [{ rsp: '0', value: { cid: '-1' } }],
  ]);
});

/** 遇到真实上游已修改的快照必须复核，不能在新的路由或编号解析上再叠加一次。 */
test('拒绝重复适配、缺失 1012 或被转到其它消息号的组呼分支', () => {
  const original = readSource(versionRoot(source.revision), eventSource).toString('utf8');
  for (const changed of [
    withPttIdleCid(original),
    original.replace('"1012"', '"other"'),
    original.replace('FUNCID_ENUM.STOPCAPTUREBYCID', 'FUNCID_ENUM.STARTMEDIA'),
  ])
    expect(() => withPttIdleCid(changed)).toThrow('1012');
});
