/**
 * 旧版菜单按展示业务分组，实际发送仍以完整样例为准。输出断言使用本地会话和合成回调，
 * 覆盖同步拒绝、跨接口切换、同名样例与回执逆序，避免只检查最后一条日志导致假阳性。
 */
import { expect, test } from 'vitest';
import { menuGroups, menuTitle, searchMenu } from '@/pages/workbench/menu-titles';
import { readOutput } from '@/pages/workbench/read-output';
import { getAction } from '@/services/monitor';
import { entries, harness } from './fixture';

test('十组中文旧菜单覆盖 209 条样例，跨域查询使用原 dispatch 名并支持中英文搜索', () => {
  expect(Object.keys(menuGroups)).toEqual([
    'auth',
    'ai',
    'voice',
    'video',
    'group',
    'conf',
    'sms',
    'gis',
    'query',
    'device',
  ]);
  expect(entries).toHaveLength(209);
  expect(entries.filter((entry) => !menuGroups[entry.sourceDomain] || menuTitle(entry) === entry.method)).toEqual([]);
  expect(searchMenu(entries, '  ')).toBe(entries);
  const group = getAction(entries, 'query.queryDynamicGroup');
  expect(group.sourceDomain).toBe('group');
  expect(searchMenu(entries, '查询动态组')).toContain(group);
  expect(searchMenu(entries, '群组业务')).toContain(group);
  expect(searchMenu(entries, '  query.QUERYDYNAMICGROUP ')).toContain(group);
  expect(searchMenu(entries, '视频点呼')).toContain(getAction(entries, 'video.dialVideo'));
  expect(
    searchMenu(entries, '离开视频会议')
      .filter((item) => item.method === 'exitVideoConf')
      .map((item) => item.occurrence),
  ).toEqual([1, 2]);
  expect(searchMenu(entries, '查询摄像头（分页）').map((item) => item.method)).toEqual(['queryCamerasV1']);
});

test('输出跟随最后发起的调用，同请求多次回调可见，通知与迟到的旧回调不覆盖当前结果', () => {
  const { services, requests, answer, notify, snapshot, session } = harness();
  const entry = getAction(entries, 'video.monitorVideo');
  const read = () => readOutput(snapshot(), entry.id);
  expect(read()).toBeUndefined();
  services.video.monitor('8801001', 0, '1080P', 'normal');
  services.video.monitor('8801002', 1, '720P', 'normal');
  answer(1, { rsp: '0', marker: 'new' });
  notify(1, 'OnCallConnect', '21', '8801002');
  answer(0, { rsp: '-5', marker: 'old' });
  expect(read()?.id).toBe(requests[1]!.id);
  expect(read()?.output?.rejected).toBe(false);
  expect(read()?.output?.content).toContain('new');
  answer(1, { rsp: '0', marker: 'second' });
  expect(read()?.output?.content).toContain('second');
  expect(snapshot().logs.filter((row) => row.id === requests[1]!.id)).toHaveLength(3);
  // 同一容器立即拒绝时没有 request 记录，输出仍需显示本次 -2，原通话保持接通。
  services.video.monitor('8801003', 1, '720P', 'normal');
  expect(requests).toHaveLength(2);
  expect(read()?.output?.content).toContain('"-2"');
  expect(read()?.output?.rejected).toBe(true);
  session.clear();
  expect(read()).toBeUndefined();
  expect(snapshot().calls[1]?.status).toBe('connected');
  session.close();
});

test('同名退会接口分开显示输出，已脱敏的回执不另存原件，日志淘汰后不保留正文', () => {
  const { services, answer, snapshot, session } = harness('original');
  const [first, second] = entries.filter((row) => row.method === 'exitVideoConf');
  services.invoke(first!, { cid: '01' }, 'normal');
  services.invoke(second!, { cid: '02' }, 'normal');
  answer(1, { rsp: '0', token: 'do-not-show', user: 'not-public' });
  answer(0, { rsp: '0', httpStatus: 500 });
  const prior = readOutput(snapshot(), first!.id);
  const next = readOutput(snapshot(), second!.id);
  expect(prior?.output?.rejected).toBe(true);
  expect(next?.output?.rejected).toBe(false);
  expect(next?.output).toBe(snapshot().logs[1]);
  expect(next?.output?.content).not.toMatch(/do-not-show|not-public/);
  for (let i = 0; i < 202; i++) answer(0, { rsp: '0' });
  expect(readOutput(snapshot(), second!.id)).toBeUndefined();
  expect(Object.keys(snapshot().latestOperations)).toHaveLength(2);
  session.close();
});

test('分页和旧版查询只更新最后发起的设备列表，独立输出保留原回执，不改用户分页字符串', () => {
  const { services, requests, answer, snapshot, session } = harness();
  const page = getAction(entries, 'query.queryCamerasV1');
  services.query.cameras();
  services.invoke(page, { offset: '004', limit: '002' }, 'normal');
  expect(requests[1]!.input).toEqual({ offset: '004', limit: '002' });
  answer(1, { rsp: '0', list: [{ isdn: '0123', name: '甲' }], totalNum: '42' });
  answer(0, { rsp: '0', list: [{ isdn: '456', name: '乙' }] });
  expect(snapshot().cameras).toEqual([{ target: '0123', name: '甲' }]);
  expect(snapshot().total).toBe(42);
  expect(readOutput(snapshot(), page.id)?.output?.content).toContain('甲');
  expect(readOutput(snapshot(), requests[0]!.entry.id)?.output?.content).toContain('乙');
  session.close();
});
