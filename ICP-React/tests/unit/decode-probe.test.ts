/** 使用受控毫秒时钟核对分段统计。只使用数字时间戳，不创建解码器或占用测试机媒体资源。 */
import { expect, test } from 'vitest';
import { createDecodeProbe } from '../e2e/decode-probe';
import { createFrameWindow } from '../../src/runtime/media/frame-window';

/** 跨窗口未输出的帧计入下个窗口的输出。输入输出按键匹配，时间戳回绕、乱序均不影响毫秒计时。 */
test('解码计时跨边界按本路时间戳匹配，稳定期计数不继承预热峰值', () => {
  let time = 0;
  const probe = createDecodeProbe(() => time);
  probe.submit(0xffffff00, true, 7);
  time = 5;
  expect(probe.take()).toMatchObject({ elapsedMs: 5, pendingEnd: 1, output: 0, meanMs: null, keys: 1 });
  probe.submit(3344, false, 2);
  time = 11;
  probe.output(3344);
  time = 16;
  probe.output(0xffffff00);
  probe.output(3344);
  expect(probe.take()).toMatchObject({
    elapsedMs: 11,
    submitted: 1,
    keys: 0,
    output: 3,
    unmatched: 1,
    queuePeak: 2,
    pendingStart: 1,
    pendingPeak: 2,
    pendingEnd: 0,
    meanMs: 11,
    maxMs: 16,
  });
});

/** 无输出时也只保留最近的 128 个提交。重复键和容量淘汰都要计入报告，不制造虚假的零延迟。 */
test('过载和重复时间戳不会让探针无界增长或混用旧时刻', () => {
  let time = 0;
  const probe = createDecodeProbe(() => time);
  for (let i = 0; i < 129; i++) probe.submit(i, false, i);
  time = 20;
  probe.submit(128, false, 1);
  time = 28;
  probe.output(0);
  probe.output(128);
  expect(probe.take()).toMatchObject({ evicted: 2, unmatched: 1, pendingPeak: 128, pendingEnd: 127, meanMs: 8 });
  expect(probe.take()).toMatchObject({ evicted: 0, unmatched: 0, pendingStart: 127, output: 0, meanMs: null });
});

/** 每个解码线程分别限流。乱序和重复 131 只能归还一次原序号，窗口满时应跳过输出。 */
test('三帧窗口按本路序号归还，满时不再发送', () => {
  const first = createFrameWindow(1000);
  const second = createFrameWindow(1000);
  for (let seq = 1; seq <= 3; seq++) {
    expect(first.blocked(seq)).toBe(false);
    first.sent(seq, seq);
  }
  second.acknowledge(2);
  expect(first.blocked(100)).toBe(true);
  first.acknowledge(2);
  expect(first.blocked(101)).toBe(false);
  first.sent(4, 101);
  first.acknowledge(2);
  expect(first.blocked(102)).toBe(true);
  expect(first.stats).toEqual({ peak: 3, skipped: 2, expired: 0, acknowledged: 1 });
  expect(second.stats.acknowledged).toBe(0);
});

/** 满一秒只替换最老的序号。失败发送不登记，超时后旧帧才来的确认不得放开新发送。 */
test('三帧窗口沿用毫秒超时，旧确认不挤占新帧', () => {
  const window = createFrameWindow(1000);
  window.sent(10, 0);
  window.sent(11, 100);
  window.sent(12, 200);
  expect(window.blocked(999)).toBe(true);
  expect(window.blocked(1000)).toBe(false);
  expect(window.blocked(1001)).toBe(false);
  window.sent(14, 1001);
  window.acknowledge(10);
  expect(window.blocked(1050)).toBe(true);
  expect(window.stats).toEqual({ peak: 3, skipped: 2, expired: 1, acknowledged: 0 });
});
