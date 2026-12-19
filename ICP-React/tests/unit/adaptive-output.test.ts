/**
 * 验证播放副本的周期重叠，覆盖静音、弱信号、噪声、暂停、旧采样时钟、过载和同号重开。
 * 所有采样来自确定性函数，不能据此声称真人语音质量或设备输出时延。
 */
import { expect, test } from 'vitest';
import { PcmAudioScheduler } from '@/sdk/audio/adaptive-output';
import { PeriodOverlap } from '@/sdk/audio/period-overlap';

/** 固定 200 Hz，一个周期 40 点，20 ms 恰好四个周期。 */
function tone(peak = 8192) {
  return Int16Array.from({ length: 160 }, (_, i) => Math.round(peak * Math.sin((Math.PI * i) / 20)));
}

/** 用不前进的音频时钟模拟突发交付，借用节点不由调度器释放。 */
function create() {
  const context = {
    currentTime: 0,
    state: 'running',
    // 即使尾块不是 20 ms 的整数倍，也严格按实际帧数创建，测试不借用系统声卡。
    createBuffer: (_channels: number, frames: number, rate: number) => ({
      duration: frames / rate,
      getChannelData: () => new Float32Array(frames),
    }),
    createBufferSource: () => ({ start() {}, stop() {}, disconnect() {}, connect() {} }),
  };
  const player = new PcmAudioScheduler({
    context: context as unknown as AudioContext,
    channels: 1,
    sampleRateHz: 8000,
    maxBufferMs: 350,
    maxTotalDelayMs: 350,
    startDelayMs: 50,
    chunkMs: 40,
    maxScheduleAheadMs: 130,
    output: { gain: {} as GainNode, analyser: {} as AnalyserNode },
  });
  return { player, context };
}

test('持续周期只在额度内缩短，原始样本逐点不变，拼接不改变固定音调', () => {
  const pcm = tone();
  const overlap = new PeriodOverlap();
  let removed = 0;
  for (let i = 0; i < 100; i++) {
    const result = overlap.shorten(pcm);
    removed += pcm.length - result.length;
    expect(result).toEqual(tone().slice(0, result.length));
    expect(removed).toBeLessThanOrEqual(20 * (i + 1));
  }
  expect(removed).toBe(2000);
  expect(pcm).toEqual(tone());
});

test('末包只在设备时钟空闲三拍后排程，下一句恢复整块，停止后不能补播', () => {
  const { player, context } = create();
  player.push(tone(48));
  context.currentTime = 0.059;
  expect(player.scheduleNext().status).toBe('buffering');
  context.currentTime = 0.061;
  expect(player.scheduleNext()).toMatchObject({ status: 'scheduled', frames: 160 });
  expect(player.stats.queuedFrames).toBe(0);
  player.push(tone());
  expect(player.scheduleNext().status).toBe('buffering');
  player.push(tone());
  expect(player.scheduleNext()).toMatchObject({ status: 'scheduled', frames: 320 });
  player.push(tone().slice(0, 37));
  context.currentTime += 0.061;
  expect(player.scheduleNext()).toMatchObject({ status: 'scheduled', frames: 37 });
  player.destroy();
  expect(() => player.scheduleNext()).toThrow('销毁');
  expect(player.stats.activeSources).toBe(0);
});

test('不裁低幅声、非周期噪声、直流、非标准块，重新启动先积累额度', () => {
  const overlap = new PeriodOverlap();
  let state = 73;
  const noise = Int16Array.from({ length: 160 }, () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state >>> 16) - 32768;
  });
  for (const block of [tone(50), noise, new Int16Array(160).fill(424), tone().slice(0, 103)]) {
    for (let i = 0; i < 10; i++) expect(overlap.shorten(block)).toBe(block);
  }
  const input = tone();
  expect(overlap.shorten(input)).toBe(input);
  expect(overlap.shorten(input)).toHaveLength(120);
  overlap.reset();
  expect(overlap.shorten(input)).toBe(input);
});

test('常态、暂停和显式时钟均不缩短，超限硬保护与停止后的计数独立', () => {
  const { player, context } = create();
  const input = tone();
  for (let i = 0; i < 18; i++) player.push(input);
  expect(player.stats).toMatchObject({ shortenedFrames: 0, queuedMs: 360 });
  for (let i = 0; i < 20; i++) player.push(input);
  expect(player.stats).toMatchObject({ shortenedFrames: 400, droppedFrames: 0, queuedMs: 710 });
  context.state = 'suspended';
  for (let i = 0; i < 5; i++) player.push(input);
  context.state = 'running';
  for (let i = 0; i < 5; i++) player.push(input, 810000 + i * 20000);
  expect(player.stats.shortenedFrames).toBe(400);
  for (let i = 0; i < 100; i++) player.push(input);
  expect(player.stats.queuedMs).toBeLessThanOrEqual(1450);
  expect(player.stats.droppedFrames).toBeGreaterThan(0);
  const prior = player.stats.shortenedFrames;
  player.destroy();
  expect(() => player.push(input)).toThrow('销毁');
  expect(player.stats).toMatchObject({ shortenedFrames: prior, queuedMs: 0 });
  const next = create().player;
  next.push(input);
  expect(next.stats).toMatchObject({ shortenedFrames: 0, queuedMs: 20 });
  next.destroy();
});
