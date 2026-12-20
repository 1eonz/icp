/**
 * 用合成时刻验证软解时间线。覆盖跨切换的长间隔、两端时钟原点、RTP 回绕和相同计数下的错误归还。
 * 不加载浏览器或运行媒体线程，实际提交另由打包链交错对照核验。
 */
import { expect, test } from 'vitest';
import { summarizeYuvTiming, yuvGaps, type YuvPageTimes } from '../e2e/yuv-timing';

/** 以源首帧为 100 ms。给解码时钟原点加 10 ms，第二张图落在另一组的预热期。 */
function fixture() {
  const page: YuvPageTimes = {
    origin: 1000,
    feed: [
      { at: 100, ticks: 0x100000000 - 3600, idr: true },
      { at: 142, ticks: 0, idr: false },
      { at: 185, ticks: 3600, idr: true },
    ],
    received: [
      { at: 112, seq: 1 },
      { at: 613, seq: 2 },
    ],
    completedMs: [115, 615],
    ack: [
      { at: 116, seq: 1 },
      { at: 616, seq: 2 },
    ],
  };
  const decoder = {
    origin: 1010,
    sent: [
      { at: 101, seq: 1 },
      { at: 599, seq: 2 },
    ],
    guards: [{ at: 150, lagMs: 1502 }],
  };
  const rows = [
    { pair: 1, copy: true, switchedMs: 30, startMs: 90, endMs: 120 },
    { pair: 1, copy: false, switchedMs: 130, startMs: 630, endMs: 700 },
  ];
  return { page, decoder, rows };
}

test('切换前后各一张单独无法算间隔，连续时间线仍能识别 500 毫秒停顿并匹配原告警', () => {
  const { page, decoder, rows } = fixture();
  expect(yuvGaps([115])).toBeNull();
  const result = summarizeYuvTiming(page, decoder, rows);
  expect(result).toMatchObject({
    feedDriftMs: 5,
    idrCount: 2,
    toPageMs: { count: 2, max: 4 },
    toAckMs: { count: 2, max: 4 },
    gapMs: { feed: { max: 43 }, sent: { max: 498 }, received: { max: 501 }, upload: { max: 500 } },
    guards: [{ atMs: 60, lagMs: 1502 }],
    stalls: [
      {
        startMs: 15,
        endMs: 515,
        from: { copy: true, warming: false },
        to: { copy: false, warming: true },
        fed: 2,
        idrBeforeEndMs: [430],
        sent: 1,
        received: 1,
        ack: 1,
        guardLagMs: [1502],
      },
    ],
  });
});

test('交付按序号配对，不把未到页的最后一帧当作零延迟，保留时钟精度造成的负差', () => {
  const { page, decoder, rows } = fixture();
  decoder.sent[0]!.at = 103;
  decoder.sent.push({ seq: 3, at: 700 });
  const result = summarizeYuvTiming(page, decoder, rows);
  expect(result.unmatched).toBe(1);
  expect(result.toPageMs).toMatchObject({ negative: 1, count: 2, median: -1 });
});

test('相同帧数下的错号、重复确认及异常源时间戳不能当作正常结果', () => {
  const { page, decoder, rows } = fixture();
  const run = () => summarizeYuvTiming(page, decoder, rows);
  page.ack[1]!.seq = 3;
  expect(run).toThrow('不匹配');
  page.ack[1]!.seq = 1;
  expect(run).toThrow('序号重复');
  page.feed[1]!.ticks++;
  expect(run).toThrow('RTP 时间戳异常');
});
