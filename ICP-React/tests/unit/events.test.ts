/**
 * 事件目录与 .090 原件逐项比对。原事件名可能存在历史拼写，不能用大小写猜测所属域，
 * 也不能因底层 SDK 支持某事件就推断 UMP 已向组件使用者转发。
 */
import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import groups from '@/contracts/event-groups.json';
import { eventsFor } from '@/contracts/events';
import { subscribeEvents } from '@/runtime/sdk/dispatch';
import { entries, command } from './fixture';

test.each(['sdk', 'ump'])('%s 的原 Worker 事件表覆盖登记的每个事件及其类型', (profile) => {
  const worker = readFileSync('vendor/' + profile + '/js/huaweiSDK/worker.js', 'utf8');
  const start = worker.indexOf('function ICPSDK_Dispatch_Event()');
  const end = worker.indexOf('ICPSDK_Dispatch_Event.prototype.delGisNotify', start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  const table = worker.slice(start, end);
  for (const [type, group] of Object.entries(groups)) {
    const index = table.indexOf('"' + type + '": {');
    expect(index, type).toBeGreaterThan(0);
    const section = table.slice(index, table.indexOf('}', index));
    for (const name of Object.keys(group)) {
      expect(section, type + '.' + name).toContain('"' + name + '": this.printEvent');
    }
  }
});

test('样例声明的 87 个名称均有映射，按原组件实际转发情况标注 UMP 可观察性', () => {
  const ump = readFileSync('vendor/ump/js/huaweiSDK/UMP_JS_SDK.js', 'utf8');
  const forwarded = new Set(
    [...ump.matchAll(/\.sdkRegisterHandler\(\s*"(\w+)"\s*,\s*"(\w+)"/g)].map((match) => match[1] + '.' + match[2]),
  );
  const known = new Set<string>();
  for (const entry of entries) {
    const registered = eventsFor(entry);
    for (const name of entry.sample.events) {
      known.add(name);
      expect(
        registered.some((binding) => binding.eventName === name),
        name,
      ).toBe(true);
    }
    for (const binding of registered) {
      const key = binding.eventType + '.' + binding.eventName;
      expect(binding.forwardedByUmp, key).toBe(forwarded.has(key));
    }
  }
  expect(known.size).toBe(87);
});

test('首次调用前登记成对成功和失败通知，重复切换与调用时只留一份监听', () => {
  const register = vi.fn();
  const notify = vi.fn();
  const watch = subscribeEvents(register, notify);
  const create = command('conf.createConf').entry;
  watch(create);
  watch(command('video.monitorVideo').entry);
  watch(create);
  watch(command('device.hideVideoWindow').entry);
  const names = register.mock.calls.map(([input]) => input.eventName);
  expect(names).toContain('OnCreateConfSuccess');
  expect(names).toContain('OnCreateConfFailure');
  expect(names).toContain('OnHideVideoWindowResult');
  expect(new Set(names).size).toBe(names.length);
  const handler = register.mock.calls.find(([input]) => input.eventName === 'OnCreateConfSuccess')![0];
  handler.callback({ rsp: '0' });
  expect(notify).toHaveBeenCalledWith('OnCreateConfSuccess', { rsp: '0' });
});

test('UMP 只通过 sdkRegister 接受有转发点的通知，不回写底层同名回调', () => {
  const register = vi.fn();
  const watch = subscribeEvents(register, vi.fn(), 'ump');
  watch(command('conf.createConf').entry);
  watch(command('voice.hold').entry);
  watch(command('device.hideVideoWindow').entry);
  watch(command('device.setMediaMode').entry);
  watch(command('device.sendDTMF').entry);
  const names = register.mock.calls.map(([input]) => input.eventName);
  expect(names).toContain('OnCreateConfSuccess');
  expect(names).not.toContain('OnHoldSuccess');
  expect(names).not.toContain('OnHideVideoWindowResult');
  expect(names).not.toContain('OnModifyPasswordNotify');
  expect(names).not.toContain('onMediaNotify');
  expect(names).not.toContain('OnSetMediaModeResult');
  expect(names).not.toContain('OnSendToDTMFResult');
});

/** 二次拨号的操作受理和按键结果是两个入口。只在有结果路径的模式下登记，重复拨号不覆盖原回调。 */
test.each(['window', 'wssflow', 'explore_more', 'explore_one'] as const)('%s 按模式登记一次二次拨号结果', (mode) => {
  const register = vi.fn();
  const notify = vi.fn();
  const watch = subscribeEvents(register, notify, 'sdk', mode);
  const entry = command('device.sendDTMF').entry;
  const eventName = 'OnSendToDTMFResult';
  const results = () => register.mock.calls.filter(([event]) => event.eventName === eventName);
  expect(results()).toHaveLength(0);
  watch(entry);
  watch(entry);
  expect(results()).toHaveLength(mode === 'explore_one' ? 0 : 1);
  if (mode === 'explore_one') return;
  const event = results()[0]![0];
  expect(event.eventType).toBe('MSPNotify');
  const failure = { eventName, rsp: '-1' };
  event.callback(failure);
  expect(notify).toHaveBeenCalledExactlyOnceWith(eventName, failure);
});

/** 插件的 65561 返回开关结果，免插件直接发给当前页。两种数据通知同名，不能拿回执冒充收到媒体。 */
test.each(['window', 'wssflow', 'explore_more', 'explore_one'] as const)('%s 按模式观察透传结果和后续数据', (mode) => {
  const register = vi.fn();
  const watch = subscribeEvents(register, vi.fn(), 'sdk', mode);
  const entry = command('device.setMediaMode').entry;
  const plugin = mode === 'window' || mode === 'wssflow';
  // 免插件的容器、采集和解码失败可能早于第一次开关请求，包括被叫。插件仅在调用前登记。
  const names = () => register.mock.calls.filter(([v]) => v.eventType === 'MSPNotify').map(([v]) => v.eventName);
  expect(names()).toEqual(mode === 'explore_more' ? ['onMediaNotify'] : []);
  watch(entry);
  watch(entry);
  // 插件额外观察开关结果，单窗口没有已核验的媒体事件。分开写出两条条件，保留登记先后顺序。
  const expected: string[] = [];
  if (plugin) expected.push('OnSetMediaModeResult');
  if (plugin || mode === 'explore_more') expected.push('onMediaNotify');
  expect(names()).toEqual(expected);
  expect(eventsFor(entry, mode).map((event) => event.eventName)).toEqual(expected);
});

/** 只给 React 低频计数。即使插件携带未核验的文本或原始数组，日志、定时器和快照都不应缓存这些内容。 */
test('真实媒体通知每秒汇总，失败立即显示固定原因，退出时撤销待发记录和旧回调', () => {
  vi.useFakeTimers();
  try {
    const register = vi.fn();
    const notify = vi.fn();
    const watch = subscribeEvents(register, notify, 'sdk', 'explore_more');
    const receive = register.mock.calls.find(([v]) => v.eventName === 'onMediaNotify')![0].callback;
    const sample = { rsp: '0', value: { cid: 'private', format: 'PCM', data: new Uint8Array(320) } };
    for (let i = 0; i < 50; i++) receive(sample);
    receive({ rsp: '0', value: { format: 'H264', data: new Int8Array(7) } });
    receive({ rsp: 0, value: { format: 'H265', data: new ArrayBuffer(16) } });
    receive({ rsp: '0', value: { format: 'private', isdn: 'private', data: 'private' } });
    expect(notify).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(notify).toHaveBeenCalledExactlyOnceWith('onMediaNotify', {
      rsp: '0',
      summary: '媒体透传统计',
      count: 53,
      pcm: 50,
      h264: 1,
      h265: 1,
      other: 1,
      typedBytes: 16023,
    });
    receive({ rsp: '-1', value: { desc: '用户拒绝访问媒体设备', playerContainerID: 'private' } });
    expect(notify).toHaveBeenLastCalledWith('onMediaNotify', { rsp: '-1', summary: '用户拒绝访问媒体设备' });
    // 新监控策略只把已知失败类别交给工作台，完整编号仍留在原 SDK 回调。
    receive({ rsp: '-1', value: { desc: '监控媒体连接恢复失败', cid: 'private' } });
    expect(notify).toHaveBeenLastCalledWith('onMediaNotify', { rsp: '-1', summary: '监控媒体连接恢复失败' });
    receive({ rsp: '-1', value: { desc: 'private' } });
    expect(notify).toHaveBeenLastCalledWith('onMediaNotify', { rsp: '-1', summary: '媒体处理失败' });
    receive(sample);
    watch.resetMedia();
    expect(vi.getTimerCount()).toBe(0);
    receive(sample);
    expect(vi.getTimerCount()).toBe(1);
    watch.close();
    receive(sample);
    vi.advanceTimersByTime(2000);
    expect(vi.getTimerCount()).toBe(0);
    expect(notify).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(notify.mock.calls)).not.toContain('private');
  } finally {
    vi.useRealTimers();
  }
});
