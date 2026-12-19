/** 按业务阶段逐项断言。回执、接通、首绘与释放分别到达，任何阶段都不能替代另一个阶段。 */
import { test, expect, vi } from 'vitest';
import { harness } from './fixture';

/** 原事件不含本地操作号。只有本次的 cid 能解除提前挂断的等待，旧通话结束或接通不能抢占新窗口。 */
test('原版同设备重开后忽略已结束 cid 的迟到通知，挂断只发给新通话', () => {
  const { services, notify, snapshot, requests } = harness('original');
  services.video.monitor('8801001', 0, '720P', 'normal');
  notify(0, 'OnCallConnect', 'old');
  notify(0, 'OnCallRelease', 'old');
  services.video.monitor('8801001', 0, '720P', 'normal');
  services.video.stop(snapshot().calls[0]!);
  notify(0, 'OnCallRelease', 'old');
  notify(0, 'OnCallConnect', 'old');
  expect(requests).toHaveLength(2);
  expect(snapshot().calls[0]).toMatchObject({ status: 'stopping', cid: '' });
  notify(1, 'OnDialOutProceeding', 'new');
  expect(requests).toHaveLength(3);
  expect(requests[2]?.input).toEqual({ cid: 'new' });
  notify(0, 'OnCallRelease', 'old');
  expect(snapshot().calls[0]?.status).toBe('stopping');
  notify(2, 'OnCallRelease', 'new');
  expect(snapshot().calls[0]?.status).toBe('released');
});

/** 同一设备的并发请求可由原 SDK 自行拒绝。回执未返回之前，一条接通不能把两路同时点亮。 */
test('原版并发目标只关联一个窗口，真正的新进度可以重新使用旧 cid', () => {
  const { services, notify, answer, snapshot } = harness('original');
  services.video.monitor('8801001', 0, '720P', 'normal');
  services.video.monitor('8801001', 1, '720P', 'normal');
  notify(0, 'OnCallConnect');
  expect(snapshot().calls.map((call) => call.status)).toEqual(['connected', 'calling']);
  answer(1, { rsp: '-5' });
  notify(0, 'OnCallRelease');
  services.video.monitor('8801001', 1, '720P', 'normal');
  notify(2, 'OnDialOutProceeding');
  notify(2, 'OnCallConnect');
  expect(snapshot().calls[1]).toMatchObject({ cid: '42', status: 'connected' });
});

test('接通先于回执时不退回等待，只有一次首绘，过期绘制不会污染复用窗口', () => {
  const { session, services, notify, answer, snapshot } = harness();
  services.video.monitor('8801001', 0, '720P', 'normal');
  const original = snapshot().calls[0]!;
  session.noteFirstDraw(original.id, 1);
  expect(snapshot().calls[0]?.firstDraw).toBeUndefined();
  notify(0, 'OnCallConnect');
  answer(0, { rsp: '0' });
  expect(snapshot().calls[0]).toMatchObject({ status: 'connected', cid: '42' });
  session.noteFirstDraw(original.id, 123);
  session.noteFirstDraw(original.id, 234);
  expect(snapshot().calls[0]?.firstDraw).toBe(123);
  notify(0, 'OnCallRelease');
  services.video.monitor('8801001', 0, '1080P', 'normal');
  notify(0, 'OnCallConnect');
  session.noteFirstDraw(original.id, 345);
  expect(snapshot().calls[0]?.status).toBe('calling');
  expect(snapshot().calls[0]?.firstDraw).toBeUndefined();
});

test.each(['mock', 'original'] as const)('%s 提前挂断等待 cid，重复通知、连点与旧对象只释放一次', (source) => {
  const { services, requests, notify, answer, snapshot } = harness(source);
  services.video.monitor('8801001', 0, '1080P', 'normal');
  const pending = snapshot().calls[0]!;
  services.video.stop(pending);
  services.video.stop(pending);
  expect(requests).toHaveLength(1);
  answer(0, { rsp: '0' });
  notify(0, 'OnDialOutProceeding');
  notify(0, 'OnCallConnect');
  services.video.stop(pending);
  expect(requests).toHaveLength(2);
  expect(requests[1]!.entry.method).toBe('release');
  expect(requests[1]!.input).toEqual({ cid: '42' });
  expect(snapshot().calls[0]?.status).toBe('stopping');
  answer(1, { rsp: '0' });
  expect(snapshot().calls[0]?.status).toBe('stopping');
  notify(1, 'OnCallRelease');
  notify(0, 'OnCallConnect');
  expect(snapshot().calls[0]?.status).toBe('released');
});

/** 快捷演练只在离线执行。每次复制样例的窗口参数，同号重开时不沿用上次调用修改过的对象。 */
test.each(['video', 'conference'] as const)('%s 取号后仅释放一次，按原方法重开且不污染样例', (kind) => {
  const { services, requests, notify, snapshot } = harness();
  const video = kind === 'video';
  const launch = () => services.video.rehearse(kind, '00123', 2, '720P', 'normal');
  launch();
  const expected = video
    ? { to: '00123', dialVideoParam: { fmt: '720P', mode: 'explore_more' } }
    : { confId: '00123', fmt: '720P', isVideo: 'true', windowInfo: { mode: 'explore_more' } };
  expect(requests[0]!.input).toMatchObject({ ...expected, playerContainerID: 'playerDiv3' });
  const call = snapshot().calls[0]!;
  services.video.stop(call);
  services.video.stop(call);
  expect(requests).toHaveLength(1);
  notify(0, 'OnDialOutProceeding', '001');
  notify(0, 'OnCallConnect', '001');
  expect(requests).toHaveLength(2);
  expect(requests[1]!.entry.method).toBe(video ? 'release' : 'exitVideoConf');
  expect(requests[1]!.input).toEqual({ cid: '001' });
  notify(1, 'OnCallRelease', '001');
  const config = video ? 'dialVideoParam' : 'windowInfo';
  (requests[0]!.input[config] as Record<string, unknown>).mode = 'window';
  launch();
  expect(requests[2]!.input).toMatchObject(expected);
  notify(0, 'OnCallConnect', '001');
  expect(snapshot().calls[0]).toMatchObject({ status: 'calling', cid: '' });
  const real = harness('original');
  expect(() => real.services.video.rehearse(kind, '00123', 2, '720P', 'normal')).toThrow('离线');
  expect(real.requests).toHaveLength(0);
});

test('同步拒绝释放后原路可以重试，另一监控窗口不受影响', () => {
  const { services, requests, notify, answer, snapshot } = harness();
  services.video.monitor('8801001', 0, '720P', 'normal');
  services.video.monitor('8801002', 1, '720P', 'normal');
  notify(0, 'OnCallConnect');
  notify(1, 'OnCallConnect', '43', '8801002');
  services.video.stop(snapshot().calls[0]!);
  answer(2, { rsp: '-2' });
  expect(snapshot().calls[0]).toMatchObject({ status: 'connected', stopRequested: false });
  services.video.stop(snapshot().calls[0]!);
  expect(requests[3]?.input).toEqual({ cid: '42' });
  notify(3, 'OnCallRelease');
  expect(snapshot().calls.map((c) => c.status)).toEqual(['released', 'connected']);
});

test('查询交叠、过期失败与登出时不回填旧设备，明细数量独立于总数', () => {
  const { services, answer, snapshot, update } = harness();
  services.query.cameras();
  services.query.cameras();
  expect(snapshot().queryStatus).toBe('loading');
  answer(1, { rsp: '0', list: [{ isdn: '1', alias: '新设备' }, { isdn: null }], _listTotal: '157' });
  answer(0, { rsp: '0', list: [{ isdn: '0' }] });
  answer(0, { rsp: '-3' });
  expect(snapshot()).toMatchObject({
    total: 157,
    cameras: [{ target: '1', name: '新设备' }],
    error: '',
    queryStatus: 'complete',
  });
  services.query.cameras();
  update(false);
  answer(2, { rsp: '0', list: [{ isdn: '2' }] });
  expect(snapshot()).toMatchObject({ total: 0, cameras: [], queryStatus: 'idle' });
});

test('关闭可重复执行，阻断迟到回调和请求，认证定时器与单个组件订阅分别清理', () => {
  vi.useFakeTimers();
  try {
    const { session, services, requests, counts, answer, snapshot } = harness();
    const listener = vi.fn();
    const unsubscribe = session.subscribe(listener);
    session.start();
    services.auth.login('offline', '');
    services.auth.login('offline', '');
    expect(requests).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);
    unsubscribe();
    listener.mockClear();
    session.clear();
    expect(listener).not.toHaveBeenCalled();
    session.close();
    session.close();
    const end = snapshot();
    services.query.cameras();
    answer(0, { rsp: '0' });
    expect(snapshot()).toBe(end);
    expect(requests).toHaveLength(1);
    expect(counts()).toEqual({ starts: 1, closes: 1 });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

/** 只有主动触发的本地演示补位。原版明确选择第 16 路仍按普通接口单次发送，不派发其余 15 个请求。 */
test('十六路离线补位排除手填号码，原版同一入口不产生批量请求', () => {
  const real = harness('original');
  real.services.video.fillDemo('720P');
  expect(real.requests).toHaveLength(0);
  real.services.video.monitor('001', 15, '1080P', 'normal');
  expect(real.requests).toHaveLength(1);
  expect(real.requests[0]!.input).toMatchObject({
    to: '001',
    playerContainerID: 'playerDiv16',
    monitorParam: { mode: 'explore_more', fmt: '1080P' },
  });

  const { services, requests, snapshot, notify } = harness();
  services.video.monitor('8890001', 1, '1080P', 'normal');
  services.video.fillDemo('720P');
  services.video.fillDemo('720P');
  expect(requests).toHaveLength(16);
  expect(new Set(requests.map(({ input }) => input.to)).size).toBe(16);
  expect(new Set(requests.map(({ input }) => input.playerContainerID)).size).toBe(16);
  expect(new Set(requests.map(({ input }) => input.monitorParam)).size).toBe(16);
  // 连点整组释放后反序到达接通，同号的重复通知不得二次释放或错挂相邻路。
  for (const call of snapshot().calls) {
    services.video.stop(call);
    services.video.stop(call);
  }
  for (let i = 15; i >= 0; i--) {
    const cid = String(700 + i);
    notify(i, 'OnCallConnect', cid);
    notify(i, 'OnCallConnect', cid);
    expect(requests[31 - i]!.input).toEqual({ cid });
  }
  expect(requests).toHaveLength(32);
  for (let i = 16; i < 32; i++) notify(i, 'OnCallRelease', String(requests[i]!.input.cid));
  expect(snapshot().calls.every((call) => call.status === 'released')).toBe(true);
});
