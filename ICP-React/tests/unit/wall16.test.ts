/**
 * 只验证现场报告的完成判断。以下全部是构造计数，用于防止跳过、部分执行或跨组合摘要被当成实测通过。
 */
import { expect, test } from 'vitest';
import { reviewWall } from '../../build/wall16';

const expected = { page: '1', player: '2', rtp: '3', decoder: '4', glue: '5', wasm: '6' };

/** 预期四档预热加三次十六路。每路应有 RTP 和解码线程各一次确认，帧和线程均须归零。 */
function report() {
  const counts = [1, 2, 4, 9, 16, 16, 16];
  return {
    engine: 'chromium',
    browser: '模拟',
    overrides: { ...expected },
    rows: counts.map((count) => ({ count, status: 'complete', reason: '' })),
    summary: counts.map((count) => ({
      count,
      elapsedMs: count === 16 ? 60000 : 10000,
      inputFps: 25,
      slowestFps: 23,
      maxGapMs: 650,
      unclosed: 0,
      stopAcknowledged: count * 2,
      remaining: 0,
    })),
  };
}

test('完整采样不代表流畅，保留停顿数值并独立检查每轮停流结果', () => {
  const data = report();
  expect(reviewWall(data, expected, 'chromium')).toBe('');
  expect(data.summary.at(-1)?.maxGapMs).toBe(650);
  for (const changes of [
    { unclosed: 1 },
    { remaining: 1 },
    { stopAcknowledged: 31 },
    { elapsedMs: 59999 },
    { slowestFps: 0 },
  ]) {
    const changed = report();
    Object.assign(changed.summary[5]!, changes);
    expect(reviewWall(changed, expected, 'chromium')).toContain('第 6 档');
  }
});

test('保护性跳过、缺轮次与重复低档都不计入十六路完成', () => {
  const data = report();
  data.rows[4]!.status = 'blocked';
  data.rows[4]!.reason = '提交余量不足';
  expect(reviewWall(data, expected, 'chromium')).toContain('16 路 提交余量不足');
  const short = report();
  short.summary.pop();
  expect(reviewWall(short, expected, 'chromium')).toContain('三轮');
  const repeated = report();
  repeated.rows[6]!.count = 9;
  expect(reviewWall(repeated, expected, 'chromium')).toContain('第 7 档');
});

test('不混用其它浏览器或同名不同内容的产物', () => {
  expect(() => reviewWall(report(), expected, 'firefox')).toThrow('浏览器');
  expect(() => reviewWall(report(), { ...expected, glue: '另一组' }, 'chromium')).toThrow('六文件');
});
