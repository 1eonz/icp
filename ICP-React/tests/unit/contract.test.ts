/** 对照实际运行文件和随站点分发的脱敏样例，验证参数、加载约定与事件。测试不会执行任何远程请求。 */
import { test, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fields } from '@/contracts/runtime';
import { dispatch, subscribeEvents, lifecycleEvents, endsSession } from '@/runtime/sdk/dispatch';
import { filterCatalog, findDuplicates, indexCatalog } from '@/runtime/mock/catalog';
import { prepare, rejection, notice, expand } from '@/runtime/mock/response';
import { monitorInput, monitorHosts, parseInput } from '@/services/monitor';
import { command, entries, files } from './fixture';

/** 同名断开事件含不同模块。逐项对照 worker.js 的 delModuleNotify、sendHeartbeat 与 dealMSPEvent。 */
test('模块断线与明确登出分开处理，恢复通知不能自动把账号置为登录', () => {
  for (const moduleType of ['1', '2', '4', '12', undefined])
    expect(endsSession('OnDisConnection', { moduleType })).toBe(false);
  for (const moduleType of ['3', 5]) expect(endsSession('OnDisConnection', { moduleType })).toBe(true);
  expect(endsSession('OnConnection', { moduleType: '3' })).toBe(false);
  for (const event of ['OnDispatchKickOutNotifyEvent', 'OnModifyPasswordNotify', 'OnDeleteAccountNotify']) {
    expect(endsSession(event, {})).toBe(true);
    expect(lifecycleEvents).toContainEqual(['ModuleNotify', event]);
  }
});

test('十域记录保持原顺序和重复来源，目录以 dispatch 方法分组', () => {
  expect(files).toHaveLength(10);
  expect(entries).toHaveLength(209);
  expect(new Set(entries.map((item) => item.id)).size).toBe(209);
  expect([...findDuplicates(entries).keys()]).toEqual(['conf.exitVideoConf']);
  expect(filterCatalog(entries, ' exitVIDEOCONF ').map((r) => r.occurrence)).toEqual([1, 2]);
  expect(entries.filter((r) => r.sourceConfidence === 'captured')).toHaveLength(58);
  expect(entries.filter((r) => r.sample.modes.includes('explore_more'))).toHaveLength(193);
  expect(() =>
    indexCatalog([
      { domain: 'video', records: [{ ...entries[0]!.sample, call: 'cloudICP.dispatch.video.constructor(param)' }] },
    ]),
  ).toThrow();
});

// 同名方法在不同域可能含义不同，如语音和视频的 release。只看方法名会误判支持情况。
test.each(['sdk', 'ump'])('%s 样本的域和方法与页面原型相符，唯一例外为旧 Demo 轮巡面板', (profile) => {
  const source = readFileSync('vendor/' + profile + '/js/huaweiSDK/ICPSDK_ALL.js', 'utf8');
  const declared = new Set(
    [...source.matchAll(/ICP_Dispatch_(\w+)\.prototype\.(\w+)\s*=/g)].map(
      ([, domain, method]) => domain!.toLowerCase() + '.' + method,
    ),
  );
  const missing = entries.filter((e) => !declared.has(e.domain + '.' + e.method));
  expect(missing.map((e) => e.id)).toEqual(['video.videoPoll#1']);
});

test('原方法的 this、立即拒绝、再次回调、返回值和嵌套对象隔离', () => {
  const action = command('video.monitorVideo');
  const expected = structuredClone(action.input);
  const events: unknown[] = [];
  const group = {
    monitorVideo(param: Record<string, unknown>) {
      expect(this).toBe(group);
      fields(param.monitorParam).fmt = 'legacy';
      param.funcId = 1000;
      const callback = param.callback as (v: unknown) => void;
      callback({ rsp: '-2' });
      callback({ rsp: '0' });
      return 7;
    },
  };
  const result = dispatch({ dispatch: { video: group } }, action, (data) => events.push(data));
  expect(events).toEqual([{ rsp: '-2' }, { rsp: '0' }]);
  expect(result).toBe(7);
  expect(action.input).toEqual(expected);
});

test('未写 (param) 的 switchWindow 仍按原签名传对象，事件每种只登记一次且可连续通知', () => {
  const method = vi.fn();
  const callback = vi.fn();
  dispatch({ dispatch: { video: { switchWindow: method } } }, command('video.switchWindow'), callback);
  expect(method).toHaveBeenCalledWith({ callback });
  const register = vi.fn();
  subscribeEvents(register, callback);
  expect(register).toHaveBeenCalledTimes(lifecycleEvents.length);
  const proceed = register.mock.calls[0]![0].callback;
  proceed({ value: { cid: '1' } });
  proceed({ value: { cid: '2' } });
  expect(callback.mock.calls).toEqual([
    ['OnDialOutProceeding', { value: { cid: '1' } }],
    ['OnDialOutProceeding', { value: { cid: '2' } }],
  ]);
});

test('301 监控 URL、请求号层级、缺省和后续通知保留样例语义', () => {
  const action = command('video.monitorVideo');
  delete fields(action.input.monitorParam).fmt;
  delete fields(action.input.monitorParam).videooffer;
  const { preview, values } = prepare(action, 'tab-a', '8800001', '79');
  expect(preview.operateId).toBe(301);
  expect(preview.requests[0]).toEqual({
    method: 'PUT',
    path: '/v1/video/8800001',
    body: {
      opt: 'monitor',
      to: '8801001',
      param: { fmt: '4K', mute: '0', confirm: '0', camera: '0', videooffer: '2', reqId: 'tab-a' },
    },
  });
  expect(action.input.monitorParam).not.toHaveProperty('fmt');
  expect(action.entry.sample.notifications.map((n) => notice(action, n, values).eventName)).toEqual([
    'OnDialOutProceeding',
    'OnCallConnect',
  ]);
  expect(rejection(action, false)).toMatchObject({ rsp: '-3' });
  fields(action.input.monitorParam).mute = 0;
  expect(rejection(action, true)).toMatchObject({ rsp: '-2' });
});

test('快捷参数按路隔离，模板不会把 0、false、空字符串还原成默认值', () => {
  const { entry } = command('video.monitorVideo');
  const first = monitorInput(entry, 'a', 0, 'window', '720P');
  const second = monitorInput(entry, 'b', 1, 'explore_more');
  expect(first).toMatchObject({
    to: 'a',
    playerContainerID: 'playerDiv1',
    monitorParam: { mode: 'window', fmt: '720P' },
  });
  expect(second.monitorParam).not.toBe(first.monitorParam);
  expect(entry.sample.input.monitorParam).toHaveProperty('mode', 'wssflow');
  // 多窗口免插件扩充至 16 个独立挂载点。其它入口仍只允许四个常规窗口。
  expect(monitorInput(entry, 'b', 15, 'explore_more')).toMatchObject({ playerContainerID: 'playerDiv16' });
  expect(() => monitorInput(entry, 'b', 16, 'explore_more')).toThrow();
  for (const mode of ['window', 'wssflow', 'explore_one'] as const)
    expect(() => monitorInput(entry, 'b', 4, mode)).toThrow();
  expect(monitorHosts({ profile: 'ump', mode: 'explore_more' })).toHaveLength(4);
  const values = { isdn: '1', cid: '2', tabPageId: 'a', input: { off: false, num: 0, empty: '' } };
  expect(expand(['{input.off}', '{input.num}', '{input.empty}', '/{cid}'], values)).toEqual([false, 0, '', '/2']);
});

test('手工 JSON 只接收业务对象，不允许调用者注入回调或页面内部关联字段', () => {
  expect(parseInput('{"flag":false,"count":0,"id":"00"}')).toEqual({ flag: false, count: 0, id: '00' });
  for (const value of ['null', '[]', '{"callback":"fn"}', '{"tabPageId":1}', '{"funcId":1}', '{"__proto__":{}}', '{']) {
    expect(() => parseInput(value)).toThrow();
  }
});
