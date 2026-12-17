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
  const names = register.mock.calls.map(([input]) => input.eventName);
  expect(names).toContain('OnCreateConfSuccess');
  expect(names).not.toContain('OnHoldSuccess');
  expect(names).not.toContain('OnHideVideoWindowResult');
  expect(names).not.toContain('OnModifyPasswordNotify');
});
