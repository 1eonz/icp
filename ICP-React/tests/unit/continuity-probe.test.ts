/** 按固定的页面单调毫秒时钟重放长间隔，核对裁切边界、帧计数和多路同时停顿。 */
import { expect, test } from 'vitest';
import { commonGaps, createContinuity } from '../e2e/continuity-probe';

/** 首绘前的启动耗时应与播放中相邻两次绘制之间的空窗分开。 */
test('连续性观测按绘制区间裁切输入和到页空窗，包含末段与尾部', () => {
  const probe = createContinuity(1, 50, 40);
  probe.feed(0, 1, true, 5);
  probe.arrive(0, 20);
  probe.draw(0, 900);
  probe.feed(0, 2, false, 910);
  probe.feed(0, 3, false, 1040);
  probe.arrive(0, 1395);
  probe.draw(0, 1400);
  const state = probe.snapshot(1900);
  expect(state.rows[0]).toMatchObject({
    stalls: 1,
    tailMs: 500,
    gaps: [
      {
        feeds: 2,
        arrivals: 1,
        quietFeedMs: 360,
        quietArrivalMs: 495,
        lastKeyFeedMs: 5,
        feedIndex: 2,
        driftMs: 955,
      },
    ],
  });
  expect(() => probe.feed(0, 6, false, 1910)).toThrow('送帧序号不连续');
});

/** 两路先后停顿 600 ms，只有重叠达到 500 ms 的部分才可归为全部窗口同步停顿。 */
test('取全路空窗交集，不把先后停顿或相邻停顿合并', () => {
  const probe = createContinuity(2, 50, 40);
  for (const lane of [0, 1]) {
    probe.feed(lane, 1, true, 0);
    probe.arrive(lane, 2);
  }
  for (const now of [10, 610, 1210]) probe.draw(0, now);
  for (const now of [110, 710, 1209]) probe.draw(1, now);
  const sample = probe.snapshot(1210);
  expect(commonGaps(sample)).toEqual([{ startMs: 110, endMs: 610 }]);
  expect(sample.rows[0]!.gaps[0]).toMatchObject({ quietFeedMs: 600, quietArrivalMs: 600 });
});

/** 截断后保留总数但返回未知，不能把缺失的窗口当作没有卡顿。之前的快照不能被后续绘制改写。 */
test('累计卡顿数据有上限，超出容量后不计算不完整的交集', () => {
  const probe = createContinuity(1, 50, 40, 1);
  probe.feed(0, 1, true, 0);
  probe.arrive(0, 1);
  probe.draw(0, 5);
  const before = probe.snapshot(6);
  probe.draw(0, 505);
  probe.draw(0, 1005);
  const after = probe.snapshot(1010);
  expect(before.rows[0]!.gaps).toHaveLength(0);
  expect(after.rows[0]!.gaps).toHaveLength(1);
  expect(after.rows[0]!.stalls).toBe(2);
  expect(commonGaps(after)).toBeNull();
});
