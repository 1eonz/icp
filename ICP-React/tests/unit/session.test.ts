/** 按业务阶段逐项断言。回执、接通、首绘与释放分别到达，任何阶段都不能替代另一个阶段。 */
import { test, expect, vi } from 'vitest';
import { harness } from './fixture';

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
