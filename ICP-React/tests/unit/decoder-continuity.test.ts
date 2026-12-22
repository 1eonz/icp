/**
 * 用固定的三套时钟验证跨故障点呼统计。消息编号、页面时间和音频设备时间各有用途，
 * 防止用缺包数乘 20 ms 冒充设备空隙，或把正常音频块之间的 20 ms 算成停顿。
 */
import { expect, test } from 'vitest';
import { decoderContinuity } from '../e2e/decoder-continuity';

/** 构造 24 秒连续音频与 25 帧/秒的画面。原点特意不同，音频设备时钟只使用相邻差值。 */
function fixture() {
  const start = 1770000000000;
  const ids = Array.from({ length: 1200 }, (_, index) => index);
  const arrival = ids.map((id) => start + id * 20);
  const armed = [50, 300, 550, 800].map((index) => arrival[index]!);
  const uploads = Array.from({ length: 600 }, (_, index) => start + index * 40 + 10);
  const audio = {
    inputIds: [...ids],
    inputMs: arrival.map((at) => at + 5),
    outputIds: [...ids],
    clockStartsMs: ids.map((index) => index * 20 + 70),
    invalid: 0,
    silence: 0,
    peakAheadMs: 122,
    peakRate: 1,
    holes: 0,
  };
  const summarize = () => decoderContinuity(arrival, armed, uploads, audio);
  return { arrival, armed, uploads, audio, summarize };
}

test('连续输入没有设备空隙，各阶段只报告相对时差', () => {
  const { summarize } = fixture();
  const report = summarize();
  expect(report).toMatchObject({
    sent: 1200,
    received: 1200,
    scheduled: 1200,
    uploaded: 600,
    longestInputMs: 20,
    longestVideoMs: 40,
    longestHoleMs: 0,
    holes: [],
    missingAtPlayer: [],
    missingAtOutput: [],
  });
  expect(report.faults).toHaveLength(4);
  expect(report.faults[3]).toEqual({
    armedMs: 16000,
    input: { gapMs: 20, tenthMs: 185 },
    video: { gapMs: 40, tenthMs: 370 },
  });
  expect(JSON.stringify(report)).not.toContain('1770000');
});

test('故障前最后一帧参与间隔判断，输入缺失和排程省略按原编号分别统计', () => {
  const { audio, uploads, summarize } = fixture();
  // 300～302 在解码前缺失，303 到达后没有排程。原播放器中已有声音能覆盖一部分等待。
  audio.inputIds.splice(300, 3);
  audio.inputMs.splice(300, 3);
  audio.outputIds.splice(300, 4);
  audio.clockStartsMs.splice(300, 4);
  audio.clockStartsMs = audio.clockStartsMs.map((time, i) => (i >= 300 ? time - 50 : time));
  audio.holes = 1;
  uploads.splice(150, 5);
  const result = summarize();
  expect(result.missingAtPlayer).toEqual([{ first: 300, last: 302 }]);
  expect(result.missingAtOutput).toEqual([{ first: 303, last: 303 }]);
  expect(result.holes).toEqual([{ after: 299, durationMs: 30 }]);
  expect(result.faults[1]).toMatchObject({ input: { gapMs: 80 }, video: { gapMs: 240 } });
});

test('拒绝首尾缺失、重排、重复、时钟重叠、计数不一致和故障后无画面', () => {
  const { audio, uploads, summarize } = fixture();
  audio.outputIds[0] = 1;
  expect(summarize).toThrow('首尾');
  audio.outputIds[0] = 0;
  audio.inputIds[500] = 499;
  expect(summarize).toThrow('重复');
  audio.inputIds[500] = 500;
  audio.outputIds[500] = 501;
  expect(summarize).toThrow('倒序');
  audio.outputIds[500] = 500;
  audio.clockStartsMs[302] = audio.clockStartsMs[301]!;
  expect(summarize).toThrow('重叠');
  audio.clockStartsMs[302] = audio.clockStartsMs[301]! + 20;
  audio.holes = 1;
  expect(summarize).toThrow('空隙计数');
  audio.holes = 0;
  uploads.splice(400);
  expect(summarize).toThrow('故障前后');
});
