/**
 * 固定样率的合成 PCM 验证环形写入、毫秒上限、声道顺序、时钟跟踪和清空。
 * 这里证明缓冲有界与切片正确，不把单元测试推断为真实 AudioContext 的端到端播放时延。
 */
import { expect, test } from 'vitest';
import { PcmRingBuffer } from '@/runtime/media/pcm-ring-buffer';
import { MediaTimestampUnwrapper } from '@/runtime/media/media-timestamp';

/** 四个交错帧从环尾读到环头。容量检查须在读指针、时钟和调用方持有的旧快照发生变化前完成。 */
test('借用工作区跨环尾保持立体声、部分读取的时间戳和独占切片', () => {
  const queue = new PcmRingBuffer({ sampleRateHz: 1000, channels: 2, maxBufferMs: 5 });
  queue.push(Float32Array.of(1, -1, 2, -2, 3, -3, 4, -4), 0);
  const owned = queue.take(3)!;
  queue.push(Float32Array.of(5, -5, 6, -6, 7, -7), 4000);
  const target = new Float32Array(8).fill(99);
  expect(() => queue.takeInto(target.subarray(0, 5), 3)).toThrow('工作区容量不足');
  expect(() => queue.takeInto(target, 0)).toThrow('正整数');
  expect(queue.availableFrames).toBe(4);
  expect(queue.takeInto(target, 3)).toBe(3);
  expect(target).toEqual(Float32Array.of(4, -4, 5, -5, 6, -6, 99, 99));
  expect(queue.durationMs).toBe(1);
  expect(queue.take(1)).toEqual({ samples: Float32Array.of(7, -7), frames: 1, timestampUs: 6000 });
  expect(queue.takeInto(target, 4)).toBe(0);
  expect(queue.discardedFrames).toBe(0);
  expect(owned.samples).toEqual(Float32Array.of(1, -1, 2, -2, 3, -3));
});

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

/** 8 kHz 仅是测试时钟参数，用来证明 32 位计数器回绕后微秒时轴连续。 */
test('媒体时间戳从无符号上界回绕后继续按显式频率展开', () => {
  const clock = new MediaTimestampUnwrapper({ clockRateHz: 8000 });
  const beforeWrapUs = clock.unwrap(0xffff_ff00);
  const afterWrapUs = clock.unwrap(0x100);

  expect(afterWrapUs - beforeWrapUs).toBe(64_000);
});

/** Emscripten i32 可能用负数呈现相同的 32 位位模式，展开时保留连续的低位计数。 */
test('带符号 i32 表示在高位翻转时仍维持相邻时钟', () => {
  const clock = new MediaTimestampUnwrapper({ clockRateHz: 90_000 });
  const beforeSignChangeUs = clock.unwrap(0x7fff_ffff);
  const afterSignChangeUs = clock.unwrap(-0x8000_0000);

  expect(afterSignChangeUs - beforeSignChangeUs).toBeCloseTo(1_000_000 / 90_000);
});

/** 迟到帧不能回退代次锚点，否则下一张正常帧会被误判为跨回绕前的旧流。 */
test('跨回绕后的迟到时间戳只返回旧时刻而不回退后续锚点', () => {
  const clock = new MediaTimestampUnwrapper({ clockRateHz: 8000 });
  const beforeWrapUs = clock.unwrap(0xffff_ff00);
  const afterWrapUs = clock.unwrap(0x100);
  const lateFrameUs = clock.unwrap(0xffff_ff80);
  const nextFrameUs = clock.unwrap(0x180);

  expect(afterWrapUs - beforeWrapUs).toBe(64_000);
  expect(lateFrameUs).toBeLessThan(afterWrapUs);
  expect(nextFrameUs - afterWrapUs).toBe(16_000);
});

test('流重置后重新锚定，拒绝未声明的无效值和时钟参数', () => {
  const clock = new MediaTimestampUnwrapper({ clockRateHz: 8000 });
  expect(clock.unwrap(1000)).toBe(125_000);
  clock.reset();
  expect(clock.unwrap(0)).toBe(0);
  expect(() => clock.unwrap(-0x8000_0001)).toThrow('超出');
  expect(() => new MediaTimestampUnwrapper({ clockRateHz: 0 })).toThrow('频率');
});
