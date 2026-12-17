/** 分段计时使用合成的毫秒数，覆盖前后两端采样不同时、迟到确认、窗口超时和有界记录。 */
import { expect, test } from 'vitest';
import { createFrameWindow } from '../../src/runtime/media/frame-window';
import { createDeliveryTiming, summarizeDelivery } from '../e2e/delivery-timing';

/** 首张在途时不再发送。首条确认使窗口恢复到三张，直到再次建链才重新经过启动阶段。 */
test('明确参与的页面首批只发一张，确认后恢复三张窗口', () => {
  const window = createFrameWindow(1000);
  expect(window.blocked(0, true)).toBe(false);
  window.sent(10, 0);
  expect(window.blocked(999, true)).toBe(true);
  window.acknowledge(10);
  for (const seq of [11, 12, 13]) {
    expect(window.blocked(1000, false)).toBe(false);
    window.sent(seq, 1000);
  }
  expect(window.blocked(1001, false)).toBe(true);
  expect(window.stats).toEqual({ peak: 3, skipped: 2, expired: 0, acknowledged: 1 });
});

/** 接收顺序不参与配对。与页面时钟对齐后，排队、消费和回程三段之和应等于 Worker 自测往返。 */
test('按本路 115 序号关联乱序的关闭和 131，不覆盖首次确认', () => {
  let now = 100;
  const trace = createDeliveryTiming(8, () => now);
  trace.transfer(1, 10);
  trace.transfer(2, 40);
  trace.acknowledge(2);
  trace.transfer(3, 120);
  now = 150;
  trace.acknowledge(1);
  trace.acknowledge(2);
  const row = summarizeDelivery(trace.snapshot(), [
    { seq: 2, received: 65, closed: 80 },
    { seq: 1, received: 70, closed: 90 },
    { seq: 3, received: 160 },
  ]);
  expect(row).toMatchObject({
    sent: 3,
    beforeFirstAck: 2,
    unseen: 1,
    open: 0,
    toPageMs: { count: 2, median: 25, p95: 60 },
    consumeMs: { count: 2, median: 15, p95: 20 },
    toWorkerMs: { count: 2, median: 20, p95: 60 },
    roundTripMs: { count: 2, median: 60, p95: 140 },
  });
});

/** 已让位的序号仍能识别晚到的 131，不能把它当作更新序号的确认。 */
test('超时明细区分晚到页面和确认返回过晚', () => {
  let now = 1010;
  const trace = createDeliveryTiming(8, () => now);
  const window = createFrameWindow(1000, 2, trace.expire);
  for (const seq of [1, 2]) {
    trace.transfer(seq, seq * 10);
    window.sent(seq, seq * 10);
  }
  expect(window.blocked(now)).toBe(false);
  window.sent(3, now);
  now = 1200;
  trace.acknowledge(1);
  const row = summarizeDelivery(trace.snapshot(), [
    { seq: 1, received: 1050, closed: 1110 },
    { seq: 2, received: 1190, closed: 1300 },
  ]);
  expect(row.open).toBe(1);
  expect(row.expired).toEqual([{ seq: 1, expireMs: 1000, receiveMs: 1040, closeMs: 1100, ackMs: 1190 }]);
});

/** 精度误差可令跨线程差略小于零。未启用确认时不能伪造往返时间或零耗时。 */
test('保留负时间差，未确认的链路不产生虚假往返值', () => {
  const trace = createDeliveryTiming(2, () => 300);
  trace.transfer(1, 11);
  const row = summarizeDelivery(trace.snapshot(), [{ seq: 1, received: 10.5, closed: 12 }]);
  expect(row.toPageMs).toMatchObject({ negative: 1, median: -0.5 });
  expect(row.roundTripMs).toBeNull();
  expect(row.toWorkerMs).toBeNull();
});

/** 避免长测本身占用无界内存，超出容量时禁止输出不完整的统计。 */
test('重复序号或超量采样都会明确失败', () => {
  const trace = createDeliveryTiming(1);
  trace.transfer(1, 12);
  const frame = { seq: 1, received: 22 };
  expect(() => summarizeDelivery(trace.snapshot(), [frame, frame])).toThrow('序号重复');
  trace.transfer(2, 42);
  expect(trace.snapshot().sent).toHaveLength(1);
  expect(() => summarizeDelivery(trace.snapshot(), [frame])).toThrow('已满');
});
