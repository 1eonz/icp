/**
 * 固定样率的合成 PCM 验证环形写入、毫秒上限、声道顺序、时钟跟踪和清空。
 * 这里证明缓冲有界与切片正确，不把单元测试推断为真实 AudioContext 的端到端播放时延。
 */
import { expect, test } from 'vitest';
import { PcmRingBuffer } from '@/runtime/media/pcm-ring-buffer';

test('旧 PCM 积压越过容量时只保留最新样本并正确推进播放时间', () => {
  const queue = new PcmRingBuffer({ sampleRateHz: 8000, channels: 1, maxBufferMs: 100 });
  queue.push(new Int16Array(1200).fill(16384), 0);
  expect(queue.stats).toEqual({ queuedMs: 100, queuedFrames: 800, droppedFrames: 400, resyncs: 0 });
  const chunk = queue.take(400)!;
  expect(chunk.frames).toBe(400);
  expect(chunk.samples).toEqual(new Float32Array(400).fill(0.5));
  expect(chunk.timestampUs).toBe(50_000);
  expect(queue.stats).toMatchObject({ queuedMs: 50, droppedFrames: 400 });
});

/** 2 秒连续 20 ms 语音包代表主线程短暂停顿后的积压。候选只留 120 ms，样本时轴仍定位在最新尾部。 */
test('连续输入两秒后最大待播音频仍为 120 ms，不把过时语音补播数秒', () => {
  const queue = new PcmRingBuffer({ sampleRateHz: 8000, channels: 1, maxBufferMs: 120 });
  for (let packet = 0; packet < 100; packet++) queue.push(new Float32Array(160).fill(packet / 100), packet * 20_000);
  expect((100 * 160 * 1000) / 8000).toBe(2000);
  expect(queue.stats).toEqual({ queuedMs: 120, queuedFrames: 960, droppedFrames: 15040, resyncs: 0 });
  const current = queue.take(960)!;
  expect(current.timestampUs).toBe(1_880_000);
  expect(current.samples[0]).toBeCloseTo(0.94);
  expect(current.samples.at(-1)).toBeCloseTo(0.99);
});

test('同一包最多两声道，采样交错与绕环读取顺序不变', () => {
  const queue = new PcmRingBuffer({ sampleRateHz: 1000, channels: 2, maxBufferMs: 4 });
  queue.push(new Float32Array([1, 10, 2, 20, 3, 30]), 0);
  const first = queue.take(2)!;
  expect([...first.samples]).toEqual([1, 10, 2, 20]);
  expect(first.timestampUs).toBe(0);
  queue.push(new Float32Array([4, 40, 5, 50]), 3_000);
  expect(queue.take(2)).toMatchObject({ frames: 2, timestampUs: 2_000 });
  expect([...queue.take(1)!.samples]).toEqual([5, 50]);
  expect(queue.stats.queuedFrames).toBe(0);
});

test('声道错误拒绝，超过缓冲时长的单块也截到有界尾部', () => {
  const queue = new PcmRingBuffer({ sampleRateHz: 1000, channels: 2, maxBufferMs: 3 });
  expect(() => queue.push(new Float32Array([0]))).toThrow('整除');
  queue.push(new Float32Array([1, 10, 2, 20, 3, 30, 4, 40]), 0);
  expect(queue.stats).toMatchObject({ queuedFrames: 3, queuedMs: 3, droppedFrames: 1 });
  expect([...queue.take(3)!.samples]).toEqual([2, 20, 3, 30, 4, 40]);
});

test('时钟远跳时废弃排队旧音频，从最近媒体时刻恢复', () => {
  const queue = new PcmRingBuffer({ sampleRateHz: 8000, channels: 1, maxBufferMs: 120 });
  queue.push(new Float32Array(800).fill(0.1), 10_000);
  queue.push(new Float32Array(160).fill(0.7), 2_010_000);
  expect(queue.stats).toMatchObject({ queuedMs: 20, resyncs: 1, droppedFrames: 800 });
  const latest = queue.take(160)!;
  expect(latest.timestampUs).toBe(2_010_000);
  expect(latest.samples[0]).toBeCloseTo(0.7);
  queue.clear();
  expect(queue.take(1)).toBeUndefined();
  expect(queue.stats.queuedFrames).toBe(0);
});

/** 网络或解码回调有重叠时，只追加尚未进入播放队列的尾段，避免同一段语音被重复播出。 */
test('媒体时间戳部分重叠时裁掉重复采样并保持队列时钟单调', () => {
  const queue = new PcmRingBuffer({ sampleRateHz: 8000, channels: 1, maxBufferMs: 100 });
  queue.push(new Float32Array(320).fill(0.1), 1_000_000);
  queue.push(new Float32Array(240).fill(0.7), 1_020_000);

  expect(queue.stats).toEqual({ queuedMs: 50, queuedFrames: 400, droppedFrames: 160, resyncs: 0 });
  const samples = queue.take(400)!;
  expect(samples.timestampUs).toBe(1_000_000);
  expect(samples.samples.slice(0, 320)).toEqual(new Float32Array(320).fill(0.1));
  expect(samples.samples.slice(320)).toEqual(new Float32Array(80).fill(0.7));
});

/** 反向跳变且整块已过时的样本不得清掉较新的播放队列或让媒体时钟回退。 */
test('整块迟到的旧音频直接丢弃并保留较新的排队样本', () => {
  const queue = new PcmRingBuffer({ sampleRateHz: 8000, channels: 1, maxBufferMs: 100 });
  queue.push(new Float32Array(160).fill(0.8), 2_000_000);
  queue.push(new Float32Array(160).fill(0.2), 1_000_000);

  expect(queue.stats).toEqual({ queuedMs: 20, queuedFrames: 160, droppedFrames: 160, resyncs: 0 });
  const current = queue.take(160)!;
  expect(current.timestampUs).toBe(2_000_000);
  expect(current.samples).toEqual(new Float32Array(160).fill(0.8));
});

test('无时间戳输入可使用容量控制，不捏造采样时钟', () => {
  const queue = new PcmRingBuffer({ sampleRateHz: 48000, channels: 2, maxBufferMs: 80 });
  queue.push(new Float32Array(3840));
  expect(queue.stats.queuedMs).toBe(40);
  expect(queue.take(960)).toMatchObject({ frames: 960, timestampUs: undefined });
});
