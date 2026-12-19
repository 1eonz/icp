/**
 * 只用停住的音频时钟模拟主线程收到一批迟到 PCMA。区分有声、数字静音与超限，
 * 逐个检查语句间隔、重开隔离和原始解码副本。浏览器端另测实际调度与起音时刻。
 */
import { expect, test } from 'vitest';
import { preparePlayerCandidate } from '../../build/player-candidate';
import { PcmAudioScheduler } from '@/runtime/media/pcm-speech-recovery';

/** 不调用 scheduleNext，也不创建真实设备。只提供基类入队和销毁时需要的时钟与原播放器节点。 */
function setup() {
  const clock = { state: 'running', currentTime: 0 };
  const player = new PcmAudioScheduler({
    context: clock as AudioContext,
    sampleRateHz: 8000,
    channels: 1,
    maxBufferMs: 350,
    maxTotalDelayMs: 350,
    chunkMs: 40,
    startDelayMs: 50,
    maxScheduleAheadMs: 130,
    output: { gain: {} as GainNode, analyser: {} as AnalyserNode },
  });
  return { clock, player };
}

test('仅丢弃第七个及后续全静音包，极弱音与暂停打断连续计数', () => {
  const { clock, player } = setup();
  const quiet = new Int16Array(160).fill(-8);
  const weak = quiet.slice();
  weak[159] = 9;
  // 先送连续 1.2 秒弱信号，已超过 350 ms，不能当静音删除。
  for (let i = 0; i < 60; i++) player.push(weak);
  expect(player.stats).toMatchObject({ queuedMs: 1200, droppedFrames: 0, skippedQuietFrames: 0 });
  for (let i = 0; i < 9; i++) player.push(quiet);
  expect(player.stats).toMatchObject({ queuedMs: 1320, skippedQuietFrames: 480 });
  player.push(weak);
  player.push(quiet);
  clock.state = 'suspended';
  for (let i = 0; i < 4; i++) player.push(quiet);
  expect(player.stats).toMatchObject({ queuedMs: 1440, droppedFrames: 0, skippedQuietFrames: 480 });
  clock.state = 'running';
  player.push(quiet);
  // 加入 20 ms 后超过 1450 ms 可用额度 10 ms。验证恰好裁去 80 点，保留重新起播的 50 ms。
  expect(player.stats).toMatchObject({ queuedMs: 1450, droppedFrames: 80, skippedQuietFrames: 480 });
  expect(weak[159]).toBe(9);
  expect(quiet[159]).toBe(-8);
  player.destroy();
});

test('持续有声超限仍有边界，停流拒绝后续包，下一代重新累计静音', () => {
  const { player } = setup();
  const signal = new Int16Array(160).fill(4000);
  const silence = new Int16Array(160);
  for (let i = 0; i < 100; i++) player.push(signal);
  // 1.5 秒预算需为重新起播留 50 ms，保留最后 1450 ms，不能让持续讲话无限增加内存。
  expect(player.stats).toMatchObject({ queuedMs: 1450, droppedFrames: 4400, skippedQuietFrames: 0 });
  for (let i = 0; i < 7; i++) player.push(silence);
  expect(player.stats.skippedQuietFrames).toBe(160);
  player.destroy();
  expect(player.stats.queuedFrames).toBe(0);
  expect(() => player.push(silence)).toThrow('销毁');
  const next = setup().player;
  next.push(signal);
  next.push(silence);
  expect(next.stats).toMatchObject({ queuedMs: 40, droppedFrames: 0, skippedQuietFrames: 0 });
  next.destroy();
});

test('低积压、显式时标、其它数据类型与非整包输入不触发静音缩短', () => {
  const { player } = setup();
  const quiet = new Int16Array(160);
  for (let i = 0; i < 8; i++) player.push(quiet);
  expect(player.stats).toMatchObject({ queuedMs: 160, skippedQuietFrames: 0 });
  player.push(quiet, 160000);
  for (let i = 0; i < 7; i++) player.push(new Float32Array(160));
  for (let i = 0; i < 7; i++) player.push(new Int16Array(80));
  expect(player.stats).toMatchObject({ queuedMs: 390, skippedQuietFrames: 0 });
  player.destroy();
});

test('不允许把保音实验混入未带诊断的候选产物', async () => {
  await expect(preparePlayerCandidate({ bounded: true, inlineFix: true, speechRecovery: true })).rejects.toThrow(
    '诊断',
  );
});
