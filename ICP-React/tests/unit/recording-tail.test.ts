/**
 * 临时解码线程不读取现场文件。用可控的时钟、解码缓存与在途状态验证尾帧对照的观察边界，
 * 保证在排空之前不提前调用 flush，普通控制台文本和跨代数据不能进入数字摘要。
 */
import { runInNewContext } from 'node:vm';
import { expect, test, vi } from 'vitest';
import { installTailProbe, readTailProbe } from '../baseline/recording-tail';

test('只接受同代同一输入数且送达与丢弃守恒的排空样本', () => {
  const marker = 'ICP_RECORDING_TAIL=';
  expect(readTailProbe(marker + '1115,1109,0,968,141,1115,1115,0,969,146')).toEqual({
    calls: 1115,
    before: 1109,
    after: 1115,
    extra: 6,
    sent: 1,
    dropped: 5,
  });
  expect(readTailProbe(marker + '8,8,0,6,2,8,8,0,6,2')).toMatchObject({ extra: 0, sent: 0, dropped: 0 });
  for (const payload of [
    'private-name',
    '1,2,3',
    '8,8,0,6,2,8,8,0,6,2 private-name',
    '8,8,0,6,2,9,9,0,7,2',
    '8,7,1,5,2,8,8,0,6,2',
    '8,7,0,5,2,8,8,1,6,2',
    '8,7,0,5,2,8,8,0,5,2',
    '8,7,0,5,2,8,8,0,4,4',
  ])
    expect(readTailProbe(marker + payload)).toBeUndefined();
  expect(readTailProbe('other-' + marker + '8,7,0,5,2,8,8,0,6,2')).toBeUndefined();
});

test.each([false, true])('收齐后等解码与回执结束才排空，原生实例换代时放弃样本，换代 %s', async (replace) => {
  const path = 'sdk/recording/js/worker/video.play.worker.js';
  const initial = Buffer.from('// 测试用的解码线程副本');
  const files = new Map([[path, initial]]);
  expect(() => installTailProbe(files, 0)).toThrow();
  installTailProbe(files, 4);
  expect(() => installTailProbe(files, 4)).toThrow();
  expect(initial.toString()).not.toContain('endProbe');
  let now = 500;
  let queued = 0;
  let sample = () => {};
  const warn = vi.fn();
  const clearInterval = vi.fn();
  const decoder = {
    decoder: { state: 'configured' },
    readyFlag: true,
    webcodecDecodeCount: 4,
    decodingStats: { totalFrames: 3 },
    getDecodeQueueSize: () => queued,
    flush: vi.fn(async () => {
      decoder.decodingStats.totalFrames++;
      state.g_demuxSeq++;
      if (replace) decoder.decoder = { state: 'configured' };
    }),
  };
  const state = {
    recordingInputs: 3,
    g_lastDemuxMs: 0,
    g_demuxInFlight: false,
    g_rtpCacheBuffer: [] as number[],
    g_demuxSeq: 3,
    recordingDrops: 0,
    webVideoCodecsDecoder: decoder,
    performance: { now: () => now },
    console: { warn },
    setInterval: (fn: () => void) => {
      sample = fn;
      return 7;
    },
    clearInterval,
  };
  runInNewContext(files.get(path)!.toString('utf8'), state);
  // 每次只留一个未满足的条件，避免多个保护叠加掩盖某一项提前放行。
  sample();
  state.recordingInputs++;
  now = 499;
  sample();
  now = 500;
  state.g_demuxInFlight = true;
  sample();
  state.g_demuxInFlight = false;
  state.g_rtpCacheBuffer.push(1);
  sample();
  state.g_rtpCacheBuffer.length = 0;
  queued = 1;
  sample();
  queued = 0;
  expect(decoder.flush).not.toHaveBeenCalled();
  sample();
  await Promise.resolve();
  expect(clearInterval).toHaveBeenCalledWith(7);
  expect(decoder.flush).toHaveBeenCalledOnce();
  if (replace) {
    expect(warn).not.toHaveBeenCalled();
    return;
  }
  expect(warn).toHaveBeenCalledOnce();
  expect(readTailProbe(warn.mock.calls[0]![0])).toMatchObject({ before: 3, after: 4, sent: 1, dropped: 0 });
});
