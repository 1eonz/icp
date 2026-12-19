/** 使用已知基频及确定性干扰验证跨包相关，不能据此直接判断真人通话可懂度。 */
import { expect, test } from 'vitest';
import { LongPeriod } from '@/sdk/audio/long-period';
import { PeriodOverlap } from '@/sdk/audio/period-overlap';

/** 以连续采样序号生成相位连贯的两个 8 kHz 包，第二包从第 160 点开始。 */
function periodic(period: number, offset = 0, peak = 8192) {
  return Int16Array.from({ length: 160 }, (_, i) => Math.round(peak * Math.sin(((i + offset) * 2 * Math.PI) / period)));
}

test('97 至 120 点的基频峰值用上包末尾确认，未攒足额度时不提前取近似值', () => {
  for (let lag = 97; lag <= 120; lag++) {
    const long = new LongPeriod();
    const previous = periodic(lag);
    const current = periodic(lag, 160);
    expect(long.match(previous, 120)).toBe(0);
    expect(long.match(current, lag - 1)).toBe(0);
    expect(long.match(periodic(lag, 320), lag)).toBe(lag);
    // 已经使用一次后不得把本包再当作未缩短的连续输入。
    expect(long.match(periodic(lag, 480), 120)).toBe(0);
    expect(current).toEqual(periodic(lag, 160));
  }
});

test('复制短历史，不持有可被上游重用的输入，重置后首包只登记', () => {
  const long = new LongPeriod();
  const previous = periodic(112);
  long.match(previous, 80);
  previous.fill(0);
  expect(long.match(periodic(112, 160), 120)).toBe(112);
  long.match(periodic(112), 120);
  long.reset();
  expect(long.match(periodic(112, 160), 120)).toBe(0);
});

test('跨包只判断不回写，长周期混合首尾连续，累计额度不超过每包 20 点', () => {
  const overlap = new PeriodOverlap();
  let removed = 0;
  // 选周期为 112 点的低频输入，避免单一正弦的近似匹配先命中 96 点。
  for (let i = 0; i < 80; i++) {
    const samples = periodic(112, i * 160);
    const copy = samples.slice();
    const result = overlap.shorten(samples, true);
    expect(samples).toEqual(copy);
    expect(result[0]).toBe(copy[0]);
    expect(result.at(-1)).toBe(copy.at(-1));
    expect(result).toEqual(copy.slice(0, result.length));
    removed += 160 - result.length;
    expect(removed).toBeLessThanOrEqual((i + 1) * 20);
  }
  expect(removed).toBeGreaterThan(0);
});

test('中间瞬态、弱音、直流偏移变化和低相关边界均保留完整输入', () => {
  for (const kind of ['transient', 'weak', 'bias', 'noise']) {
    const long = new LongPeriod();
    const peak = kind === 'weak' ? 64 : 8192;
    long.match(periodic(108, 0, peak), 120);
    const current = periodic(108, 160, peak);
    if (kind === 'transient') current[80] = 30000;
    if (kind === 'bias') for (let i = 0; i < 55; i++) current[i] = current[i]! + 10000;
    if (kind === 'noise') for (let i = 97; i < 160; i += 2) current[i] = -current[i]!;
    expect(long.match(current, 120)).toBe(0);
  }
});
