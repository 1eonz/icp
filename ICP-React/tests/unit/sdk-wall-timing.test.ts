/**
 * 合成单调时钟下的多路显示批次。同步绘制、主动等待与实际唤醒分开核算，
 * 不依赖浏览器速度，也不把最后一批的测试收尾误当成未显示的一帧。
 */
import { expect, test } from 'vitest';
import { wallTiming } from '../e2e/sdk-wall-timing';

test('首批后的长等待仍进历史最大值，一秒后的统计只取该段内完整的间隔', () => {
  const report = wallTiming(
    [
      { startMs: 0, workMs: 35, requestedMs: 5 },
      { startMs: 640, workMs: 20, requestedMs: 0 },
      { startMs: 1000, workMs: 55, requestedMs: 0 },
      { startMs: 1060, workMs: 18, requestedMs: 2 },
      { startMs: 1140, workMs: 10, requestedMs: 0 },
      { startMs: 1153, workMs: 150, requestedMs: 0 },
    ],
    40,
  );
  expect(report.gap).toBe(640);
  expect(report.worst).toEqual({ batch: 1, workMs: 35, waitMs: 605, lateMs: 600 });
  expect(report.afterFirst).toEqual({ samples: 4, p95GapMs: 360, maxGapMs: 360, p95LateMs: 340, stalls: 0 });
  expect(report.steady).toMatchObject({
    samples: 3,
    workOverPeriod: 1,
    lateOverPeriod: 1,
    longGaps: 1,
    p95GapMs: 80,
    p95WorkMs: 55,
    p95LateMs: 60,
    maxGapMs: 80,
  });
  expect(report.timeline).toHaveLength(5);
  expect(report.timeline[2]).toMatchObject({ batch: 3, workMs: 55, waitMs: 5, requestedMs: 0, lateMs: 5 });
  // 末批 150 ms 没有下一个起点，只进入所有批次工作耗时的分位数。
  expect(report.p95BatchMs).toBe(150);
});

test('定时器提前、准点和迟到独立保留，短测试没有稳定段时不补零', () => {
  const report = wallTiming(
    [
      { startMs: 1, workMs: 24, requestedMs: 16 },
      { startMs: 40.5, workMs: 9, requestedMs: 31 },
      { startMs: 80.5, workMs: 10, requestedMs: 30 },
      { startMs: 580.5, workMs: 8, requestedMs: 0 },
    ],
    40,
  );
  expect(report.timeline[0]).toMatchObject({ earlyMs: 0.5, lateMs: 0 });
  expect(report.timeline[1]).toMatchObject({ earlyMs: 0, lateMs: 0 });
  expect(report.timeline[2]).toMatchObject({ earlyMs: 0, lateMs: 460 });
  expect(report.afterFirst.stalls).toBe(1);
  expect(report.steady).toMatchObject({ samples: 0, p95GapMs: null, maxGapMs: null });
  expect(() => wallTiming([], 40)).toThrow('不足三批');
});
