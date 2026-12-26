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

/** 每路错开一秒。后发目标可能先被普通监控占用，也可能已有电话或会议，不能重复申请或误挂别的窗口。 */
test.each(['同号监控', '视频电话', '会议'] as const)('第二路发出前新增%s，只撤销已启动的轮巡成员', (business) => {
  const { services, notify, requests, snapshot } = harness();
  services.video.startPolling({ ...one, numbers: '0001 0002', count: 2 });
  notify(0, 'OnCallConnect', '001', '0001');
  if (business === '同号监控') services.video.monitor('0002', 0, '720P', 'normal');
  else services.video.rehearse(business === '会议' ? 'conference' : 'video', '0003', 0, '720P', 'normal');
  notify(1, 'OnCallConnect', '002', '0002');
  vi.advanceTimersByTime(1000);
  expect(requests.map((request) => request.entry.method)).toHaveLength(3);
  expect(requests[2]?.input).toEqual({ cid: '001' });
  notify(2, 'OnCallRelease', '001');
  vi.advanceTimersByTime(20000);
  expect(requests).toHaveLength(3);
  expect(snapshot().calls.find((call) => call.cid === '002')?.status).toBe('connected');
  expect(snapshot().poll.phase).toBe('idle');
  expect(snapshot().poll.message).toContain('占用');
  expect(vi.getTimerCount()).toBe(0);
});

/** 页面没有记录的旧播放器也可能在一秒内占用下一个容器。只核验当前待发格，不把正在显示的第一格判为冲突。 */
test('错峰中第二格被占用时，不再对该容器发起监控', () => {
  let occupied = false;
  const { services, requests, notify, snapshot } = harness(
    'original',
    (hosts) => !occupied || !hosts.includes('pollCell2'),
  );
  services.video.startPolling({ ...one, numbers: '0001 0002', count: 2 });
  notify(0, 'OnCallConnect', '004', '0001');
  occupied = true;
  vi.advanceTimersByTime(1000);
  expect(requests[1]?.input).toEqual({ cid: '004' });
  notify(1, 'OnCallRelease', '004', '0001');
  vi.advanceTimersByTime(20000);
  expect(snapshot().poll.phase).toBe('idle');
  expect(requests).toHaveLength(2);
});

/** 轮次间旧窗口已归还，但普通监控在等待清理时使用了同一目标。自动重开必须复查页面通话。 */
test('轮次之间同目标被普通监控接管，不重复发起也不代替它释放', () => {
  const { services, requests, notify, answer, snapshot } = harness('original', () => true);
  services.video.startPolling(one);
  answer(0, { rsp: '0' });
  notify(0, 'OnCallConnect', 'old', one.numbers);
  vi.advanceTimersByTime(5300);
  notify(1, 'OnCallRelease', 'old', one.numbers);
  services.video.monitor(one.numbers, 0, '720P', 'normal');
  notify(2, 'OnCallConnect', 'current', one.numbers);
  vi.advanceTimersByTime(20000);
  expect(requests).toHaveLength(3);
  expect(snapshot().poll.phase).toBe('idle');
  expect(snapshot().calls.find((call) => call.cid === 'current')?.status).toBe('connected');
  expect(vi.getTimerCount()).toBe(0);
});

/** 页面订阅、同步回执或宿主按钮可在同一栈请求停止。原调用栈退出后不能覆盖停止定时器或遗漏已申请的通话。 */
test.each(['首次发布', '请求登记', '已发一路', '倒计时'])('%s同步请求停止，计划不再启动或覆盖释放', (when) => {
  const { services, requests, notify, answer, snapshot, session } = harness();
  let stopped = false;
  session.subscribe(() => {
    const { poll, calls } = snapshot();
    if (stopped) return;
    const shouldStop = {
      首次发布: poll.phase === 'starting',
      请求登记: calls.length === 1,
      已发一路: poll.launched === 1,
      倒计时: poll.remainingSeconds === 5,
    }[when];
    if (!shouldStop) return;
    stopped = true;
    services.video.stopPolling();
  });
  const input = when === '倒计时' ? one : { ...one, numbers: '0001 0002', count: 2 };
  services.video.startPolling(input);
  if (when !== '首次发布') {
    answer(0, { rsp: '0' });
    notify(0, 'OnCallConnect', '006', one.numbers);
    vi.advanceTimersByTime(300);
    expect(requests[1]?.input).toEqual({ cid: '006' });
    notify(1, 'OnCallRelease', '006');
  }
  vi.advanceTimersByTime(30000);
  expect(stopped).toBe(true);
  expect(requests).toHaveLength(when === '首次发布' ? 0 : 2);
  expect(snapshot().poll.phase).toBe('idle');
  expect(vi.getTimerCount()).toBe(0);
});
