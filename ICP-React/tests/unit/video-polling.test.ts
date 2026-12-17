/** 使用可控的单调时钟逐步推进页面轮巡，不接入真实服务器、MSP 和采集设备。 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { harness } from './fixture';

const one = { numbers: '0001', count: 1, intervalSeconds: 5, format: '720P' };
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** 页面输入校验先于调度，不能将不匹配、重复或超限的设备列表部分下发。 */
test('无效输入、已登出和重复启动不创建额外请求', () => {
  const { services, requests, update, session } = harness();
  const { startPolling } = services.video;
  expect(() => startPolling({ ...one, count: 17 })).toThrow('16');
  expect(() => startPolling({ ...one, count: 2 })).toThrow('ISDN');
  expect(() => startPolling({ ...one, count: 2, numbers: '1，1' })).toThrow('重复');
  expect(() => startPolling({ ...one, intervalSeconds: 4 })).toThrow('5');
  expect(() => startPolling({ ...one, format: '4K' })).toThrow('分辨率');
  update(false);
  expect(() => startPolling(one)).toThrow('登录');
  update(true);
  startPolling(one);
  expect(() => startPolling(one)).toThrow('停止');
  expect(requests).toHaveLength(1);
  session.close();
  expect(vi.getTimerCount()).toBe(0);
});

/** 逐路构造短参数，验证嵌套字段类型和前导零，防止把 runPolling 传入共享线程抢占同号流。 */
test('十六路按秒错峰，离页和登出撤销剩余任务', () => {
  const { services, requests, snapshot, update, session } = harness();
  const targets = Array.from({ length: 16 }, (_, i) => '00' + i);
  services.video.startPolling({ ...one, count: 16, numbers: targets.join('，\n') });
  expect(requests[0]?.input).toEqual({
    to: '000',
    playerContainerID: 'pollCell1',
    monitorParam: {
      fmt: '720P',
      mute: '0',
      confirm: '0',
      camera: '0',
      mode: 'wssflow',
      videooffer: '3',
      videoResizeMode: 0,
    },
  });
  vi.advanceTimersByTime(14999);
  expect(requests).toHaveLength(15);
  vi.advanceTimersByTime(1);
  expect(requests[15]?.input.playerContainerID).toBe('pollCell16');
  expect(requests.map((item) => item.input.to)).toEqual(targets);
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(8000);
  expect(snapshot().poll.message).toContain('超时');
  update(false);
  expect(snapshot().poll.phase).toBe('idle');
  expect(vi.getTimerCount()).toBe(0);
  update(true);
  services.video.startPolling({ ...one, count: 2, numbers: '1 2' });
  session.close();
  vi.advanceTimersByTime(60000);
  expect(requests).toHaveLength(17);
});

/** 未取得 cid 时停止只记意图，后续进度触发一次原 release。晚到的回执与重复停止均不会新增命令。 */
test('首路提前停止，未发出的格子撤销且不影响普通窗口', () => {
  const { services, requests, notify, answer, snapshot } = harness();
  services.video.monitor('other', 0, '1080P', 'normal');
  notify(0, 'OnCallConnect', '55', 'other');
  services.video.startPolling({ ...one, count: 2, numbers: '0001, 0002' });
  services.video.stopPolling();
  services.video.stopPolling();
  vi.advanceTimersByTime(1100);
  expect(requests).toHaveLength(2);
  notify(1, 'OnDialOutProceeding', '56');
  answer(1, { rsp: '0' });
  notify(1, 'OnCallConnect', '56');
  expect(requests).toHaveLength(3);
  expect(requests[2]?.input).toEqual({ cid: '56' });
  notify(2, 'OnCallRelease', '56');
  vi.advanceTimersByTime(10000);
  expect(snapshot().poll.phase).toBe('idle');
  expect(snapshot().calls[0]?.status).toBe('connected');
  expect(vi.getTimerCount()).toBe(0);
});

/** 用可控的原版映射模拟媒体清理滞后，信令成功前后都不能复用仍占用的容器。 */
test('接通先于回执，释放先于清图，旧回执不改变新轮次', () => {
  let free = true;
  const { services, requests, notify, answer, snapshot, session } = harness('original', () => free);
  services.video.startPolling(one);
  notify(0, 'OnCallConnect', 'old', '0001');
  vi.advanceTimersByTime(300);
  expect(snapshot().poll.phase).toBe('starting');
  answer(0, { rsp: '0' });
  vi.advanceTimersByTime(5300);
  expect(requests[1]?.input).toEqual({ cid: 'old' });
  answer(1, { rsp: '0' });
  free = false;
  vi.advanceTimersByTime(300);
  expect(snapshot().poll.phase).toBe('releasing');
  notify(1, 'OnCallRelease', 'old', '0001');
  vi.advanceTimersByTime(900);
  expect(requests).toHaveLength(2);
  free = true;
  vi.advanceTimersByTime(300);
  expect(requests[2]?.input.playerContainerID).toBe('pollCell1');
  answer(0, { rsp: '0' });
  notify(0, 'OnCallRelease', 'old', '0001');
  vi.advanceTimersByTime(300);
  expect(snapshot().poll).toMatchObject({ phase: 'starting', cycle: 2 });
  expect(snapshot().calls[0]?.status).toBe('calling');
  session.close();
});

/** 收不到释放事件时暂停自动重开。手动复查保留原请求，只有失败回执才恢复可重试状态。 */
test('释放超时不重复发送，明确失败后只重试本路', () => {
  const { services, requests, notify, answer, snapshot } = harness();
  services.video.startPolling(one);
  notify(0, 'OnCallConnect');
  services.video.stopPolling();
  vi.advanceTimersByTime(3000);
  expect(snapshot().poll.phase).toBe('blocked');
  expect(vi.getTimerCount()).toBe(0);
  services.video.stopPolling();
  expect(requests).toHaveLength(2);
  answer(1, { rsp: '-2' });
  vi.advanceTimersByTime(3000);
  services.video.stopPolling();
  expect(requests[2]?.input).toEqual({ cid: '42' });
  notify(2, 'OnCallRelease');
  vi.advanceTimersByTime(600);
  expect(snapshot().poll.phase).toBe('idle');
});

/** 停止覆盖已排定的自动重开，挂载点长期占用时不越过 6 秒门限。 */
test('释放期间停止，媒体映射晚清理必须手动复查', () => {
  let free = true;
  const { services, requests, notify, answer, snapshot } = harness('original', () => free);
  services.video.startPolling(one);
  answer(0, { rsp: '0' });
  notify(0, 'OnCallConnect', 'a', '0001');
  vi.advanceTimersByTime(5300);
  free = false;
  notify(1, 'OnCallRelease', 'a', '0001');
  vi.advanceTimersByTime(300);
  services.video.stopPolling();
  expect(snapshot().poll.restart).toBe(false);
  vi.advanceTimersByTime(6000);
  expect(snapshot().poll.phase).toBe('blocked');
  free = true;
  services.video.stopPolling();
  vi.advanceTimersByTime(10000);
  expect(requests).toHaveLength(2);
  expect(snapshot().poll.phase).toBe('idle');
});
