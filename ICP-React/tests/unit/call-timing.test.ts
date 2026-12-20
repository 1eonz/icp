/**
 * 单路视频点呼下行报告只拼接对齐后的高精度时刻。用手算时间检查各段与分位数，
 * 防止把 40 ms 播放块的第二包算早、把没有排程的静音按零延迟并入均值。
 */
import { expect, test } from 'vitest';
import { callTimingReport } from '../e2e/call-timing';

/** 输入时钟相隔 20 ms。首两包共用一个播放节点，第三包数字静音已省略，第四包单独排程。 */
function fixture() {
  return {
    inputMs: [1002, 1024, 1042, 1065],
    marks: [
      { index: 0, submitMs: 1030, playoutMs: 1070 },
      { index: 1, submitMs: 1030, playoutMs: 1090 },
      { index: 3, submitMs: 1080, playoutMs: 1140 },
    ],
    invalid: 0,
    silence: 0,
    peakAheadMs: 80,
    blockedMs: 0,
  };
}

test('同块第二包按实际样本位置加 20 ms，时间线保留输入序号与各段毫秒数', () => {
  const result = callTimingReport([1000, 1020, 1040, 1060], fixture());
  expect(result.packets).toBe(4);
  expect(result.elapsedMs).toBe(60);
  expect(result.scheduled).toBe(3);
  expect(result.timeline[1]).toEqual({
    index: 1,
    sinceStartMs: 20,
    sourceLateMs: 0,
    toPageMs: 4,
    toSubmitMs: 6,
    aheadMs: 60,
    totalMs: 70,
    fromTickMs: 70,
  });
  for (const item of result.timeline) {
    expect(item.toPageMs + item.toSubmitMs + item.aheadMs).toBe(item.totalMs);
  }
  expect(result.last.index).toBe(3);
  expect(result.toSubmitMs).toEqual({ min: 6, p50: 15, p95: 28, max: 28 });
  expect(result.totalMs).toEqual({ min: 70, p50: 70, p95: 80, max: 80 });
});

/** 后两包同时补发，补发前的等待只有源节拍口径可见，不能算到 RTP 或播放设备。 */
test('实际投递到起播与按首包节拍到起播分开，保留整段积压', () => {
  const data = fixture();
  data.inputMs = [1002, 1024, 2242, 2242];
  data.marks[2] = { index: 3, submitMs: 2250, playoutMs: 2300 };
  const result = callTimingReport([1000, 1020, 2240, 2240], data);
  expect(result.last).toMatchObject({ sourceLateMs: 1180, toPageMs: 2, totalMs: 60, fromTickMs: 1240 });
  expect(result.fromTickMs.max).toBe(1240);
});

test('未收齐输入或没有输出标记时拒绝统计，不能用下一包的时刻填补缺口', () => {
  const packets = [1000, 1020, 1040, 1060];
  expect(() => callTimingReport(packets.slice(1), fixture())).toThrow('音频计时未收齐');
  expect(() => callTimingReport(packets, { ...fixture(), marks: [] })).toThrow('音频计时未收齐');
  const data = fixture();
  data.marks[1]!.index = packets.length;
  expect(() => callTimingReport(packets, data)).toThrow('未知音频标记 4');
});
