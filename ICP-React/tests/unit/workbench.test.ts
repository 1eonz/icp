/**
 * 旧版菜单按展示业务分组，实际发送仍以完整样例为准。输出断言使用本地会话和合成回调，
 * 覆盖同步拒绝、跨接口切换、同名样例与回执逆序，避免只检查最后一条日志导致假阳性。
 */
import { expect, test } from 'vitest';
import { menuGroups, menuTitle, searchMenu } from '@/pages/workbench/menu-titles';
import { readOutput } from '@/pages/workbench/read-output';
import { findCamera, getAction } from '@/services/monitor';
import { entries, harness } from './fixture';

/** 索引与本次设备查询同寿命。同号以首条为准，重复查询不能复用旧名称。 */
test('设备查询保留同号第一项、前导零和整批换代', () => {
  const list = [
    { target: '001', name: '首项' },
    { target: '1', name: '短号' },
    { target: '001', name: '重复' },
  ];
  expect(findCamera(list, '001')).toBe(list[0]);
  expect(findCamera(list, '1')).toBe(list[1]);
  expect(findCamera(list, '01')).toBeUndefined();
  expect(findCamera(list.slice(1), '001')).toBe(list[2]);
});

/** 时间线和业务快照同步可读。无关持续事件不能让目录重画，有关通话进度仍须触发业务更新。 */
test('日志订阅保留每条事件，只有业务变化才更换主视图引用', () => {
  const { services, session, notify, answer, snapshot } = harness('original');
  services.video.monitor('8801001', 0, '1080P', 'normal');
  answer(0, { rsp: '0' });
  const accepted = session.getView();
  const previous = session.getLogs();
  for (let i = 0; i < 20; i++) notify(0, 'OnDisConnection');
  expect(session.getLogs()).toHaveLength(previous.length + 20);
  expect(session.getView()).toBe(accepted);
  notify(0, 'OnCallConnect');
  expect(session.getView()).not.toBe(accepted);
  expect(session.getView().calls[0]?.status).toBe('connected');
  expect(session.getLogs()).toBe(snapshot().logs);
  session.clear();
  expect(session.getLogs()).toEqual([]);
  expect(session.getView().latestOperations).toEqual({});
  session.close();
});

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
  // 多窗口回执可以对照 SDK 原字段，认证令牌始终隐藏。
  expect(next?.output?.content).toContain('not-public');
  expect(next?.output?.content).not.toContain('do-not-show');
  for (let i = 0; i < 202; i++) answer(0, { rsp: '0' });
  expect(readOutput(snapshot(), second!.id)).toBeUndefined();
  expect(Object.keys(snapshot().latestOperations)).toHaveLength(2);
  session.close();
});

/** 只强制本次手动登录。账号冲突与网络错误分别给出排查动作，回执码保持原值。 */
test('登录按旧字符串传 Force，失败不自动重试', () => {
  const { services, answer, snapshot, session, requests, update } = harness('original');
  update(false);
  services.auth.login('local', 'test');
  answer(0, { rsp: 4100 });
  expect(snapshot().error).toContain('该账号已在别处登录');
  services.auth.login('local', 'test', true);
  answer(1, { rsp: '-1' });
  expect(snapshot().error).toContain('检查服务地址');
  expect(requests.map((entry) => entry.input.force)).toEqual(['false', 'true']);
  session.close();
});

/** 真实媒体表独立于工作台。重复请求要到达 SDK，但原窗口不能随测试请求的失败丢失。 */
test('原监控重复调用保留旧 cid 和实际回执', () => {
  const { services, answer, snapshot, session, requests, notify } = harness('original');
  services.video.monitor('8801001', 0, '1080P', 'normal');
  answer(0, { rsp: '0' });
  notify(0, 'OnCallConnect', '0042');
  services.video.monitor('8801002', 0, '1080P', 'normal');
  expect(requests).toHaveLength(2);
  answer(1, { rsp: '-2', desc: 'SDK 容器占用' });
  expect(snapshot().logs[0]?.content).toContain('SDK 容器占用');
  expect(snapshot().calls).toMatchObject([{ target: '8801001', cid: '0042', status: 'connected' }]);
  services.video.stop(snapshot().calls[0]!);
  expect(requests[2]?.input.cid).toBe('0042');
  session.close();
});

/** 旧 DNS 在登录前直接分发回执。页面仅显示安装包地址，不把其它网址或认证资料写入历史。 */
test('下载地址只在 DNS 原回执展示，带用户信息或查询串的地址仍隐藏', () => {
  const { services, answer, snapshot, session } = harness('original');
  const downloadUrl = 'http://192.0.2.1:8009/123_confSdkDNS.exe';
  services.invoke(getAction(entries, 'auth.configSdkserverDNS'), {}, 'normal');
  answer(0, { rsp: '0', downloadUrl, desc: 'link is downloading...', secret: 'private', address: '192.0.2.2' });
  expect(snapshot().logs[0]?.content).toContain(downloadUrl);
  expect(snapshot().logs[0]?.content).not.toMatch(/private|192\.0\.2\.2/);
  answer(0, { downloadUrl: downloadUrl + '?token=test' });
  expect(snapshot().logs[0]?.content).not.toContain('token=test');
  services.query.cameras();
  answer(1, { downloadUrl });
  expect(snapshot().logs[0]?.content).not.toContain(downloadUrl);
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
