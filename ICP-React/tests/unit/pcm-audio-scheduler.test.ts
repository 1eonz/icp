/**
 * 用假的 Web Audio 节点验证 PCM 候选调度的排队上限、交错声道转换和资源释放。
 * 这些合成断言不代表浏览器设备的真实扬声器延迟、硬件输出时延或现场通话体验。
 */
import { expect, test, vi } from 'vitest';
import { PcmAudioScheduler } from '@/runtime/media/pcm-audio-scheduler';
import { createCallAudio } from '@/sdk/noplugin/lifecycle/call-audio';
import { PcmRingBuffer } from '@/runtime/media/pcm-ring-buffer';

/** 以采样帧数计算实际秒数，每个声道独立存储，便于核对去交错和淡入。 */
class FakeAudioBuffer {
  readonly duration: number;
  private readonly channels: Float32Array[];

  constructor(channelCount: number, frameCount: number, sampleRateHz: number) {
    this.duration = frameCount / sampleRateHz;
    this.channels = Array.from({ length: channelCount }, () => new Float32Array(frameCount));
  }

  /** 返回可写的声道视图。 */
  getChannelData(channel: number) {
    return this.channels[channel]!;
  }
}

/** 记录连接目标，区分调度器创建的增益与上层借出的增益。 */
class FakeGainNode {
  readonly gain = { value: 1 };
  connectedTo?: AudioNode;
  disconnectCount = 0;

  /** 模拟连接下游节点，返回同一个目的对象。 */
  connect(destination: AudioNode) {
    this.connectedTo = destination;
    return destination;
  }

  /** 记录断开次数，重复释放会被断言发现。 */
  disconnect() {
    this.disconnectCount++;
  }
}

/** 单个播放块，只记录排程和停止，由测试决定何时派发结束事件。 */
class FakeBufferSource {
  buffer: AudioBuffer | null = null;
  onended: ((this: AudioBufferSourceNode, event: Event) => void) | null = null;
  startedAt?: number;
  stopCount = 0;
  disconnectCount = 0;
  failStart = false;

  /** 模拟连接下游节点，返回同一个目的对象。 */
  connect(destination: AudioNode) {
    return destination;
  }

  /** 以秒记录起播时刻，可注入浏览器拒绝启动的异常。 */
  start(when = 0) {
    if (this.failStart) throw new Error('合成 start 失败');
    this.startedAt = when;
  }

  /** 只记录主动停止，不代替浏览器异步的 ended。 */
  stop() {
    this.stopCount++;
  }

  /** 记录断开次数，重复释放会被断言发现。 */
  disconnect() {
    this.disconnectCount++;
  }

  /** 模拟自然播放完毕的通知。 */
  finish() {
    this.onended?.call(this as unknown as AudioBufferSourceNode, {} as Event);
  }
}

/** 可手动推进的音频时钟。保留已创建节点以便在销毁后核对所有权。 */
class FakeAudioContext {
  currentTime = 0;
  readonly destination = {} as AudioNode;
  readonly gainNode = new FakeGainNode();
  readonly sources: FakeBufferSource[] = [];
  closeCount = 0;

  /** 提供上下文内唯一的测试增益。 */
  createGain() {
    return this.gainNode as unknown as GainNode;
  }

  /** 分配有确定时长的音频块。 */
  createBuffer(channelCount: number, frameCount: number, sampleRateHz: number) {
    return new FakeAudioBuffer(channelCount, frameCount, sampleRateHz) as unknown as AudioBuffer;
  }

  /** 返回未启动的一次性节点。 */
  createBufferSource() {
    const source = new FakeBufferSource();
    this.sources.push(source);
    return source as unknown as AudioBufferSourceNode;
  }

  /** 调度器不拥有上下文，测试结束时此计数应为零。 */
  close() {
    this.closeCount++;
    return Promise.resolve();
  }
}

/** 复用设备与节点替身，以实际的播放器参数核对第一阶段 8 kHz 实时音频入口。 */
function realtimeCall(maxDelay: number) {
  const context = Object.assign(new FakeAudioContext(), {
    state: 'running',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  const option = { inputCodec: 'Int16', channels: 1, sampleRate: 8000, flushTime: 20, startDelay: 0.05, maxDelay };
  const audio = createCallAudio(option, context as unknown as AudioContext, context.createGain(), {} as AnalyserNode)!;
  return { context, audio };
}

test.each([0.35, 0.24])('通话实时预算 %s 秒包含已排程节点，暂停换设备时不保留旧监听', (maxDelay) => {
  const { context, audio } = realtimeCall(maxDelay);
  const input = new Int16Array(160).fill(29);
  for (let i = 0; i < 80; i++) {
    audio.push(input);
    audio.scheduleNext();
    expect(audio.stats.totalPendingMs).toBeLessThanOrEqual(maxDelay * 1000 + 0.001);
    expect(audio.stats.scheduledAheadMs).toBeLessThanOrEqual(130.001);
  }
  expect(context.sources.length).toBeGreaterThan(0);
  context.state = 'suspended';
  context.addEventListener.mock.calls[0]![1]();
  audio.push(input);
  const listener = context.addEventListener.mock.calls[0]![1];
  audio.destroy();
  expect(context.removeEventListener).toHaveBeenCalledWith('statechange', listener);
  expect(
    context.sources.every((source) => source.disconnectCount === 1 && source.stopCount === 1 && !source.onended),
  ).toBe(true);
  expect(input.every((value) => value === 29)).toBe(true);
  expect(context.closeCount).toBe(0);
});

/** 160 ms 时已可略过连续静音。只读视图内的样本，首尾任一处超出 ±8 都应送入原队列。 */
test.each([-9, -8, 0, 8, 9])('静默追赶逐样本保持边界，末尾值 %s', (last) => {
  const { audio } = realtimeCall(0.35);
  const storage = new Int16Array(162).fill(30);
  const packet = storage.subarray(1, 161).fill(8);
  for (let i = 0; i < 8; i++) audio.push(packet);
  expect(audio.stats.queuedMs).toBe(160);
  packet[159] = last;
  audio.push(packet);
  expect(audio.stats.queuedMs).toBe(Math.abs(last) > 8 ? 180 : 160);
  expect(storage[160]).toBe(last);
  audio.destroy();
});

test('末尾弱声 20 ms 不足一块时等满 60 ms 补播，后续语音恢复正常 40 ms 块长', () => {
  const { context, audio } = realtimeCall(0.35);
  const packet = new Int16Array(160).fill(9);
  audio.push(packet);
  context.currentTime = 0.059;
  expect(audio.scheduleNext().status).toBe('buffering');
  context.currentTime = 0.061;
  expect(audio.scheduleNext()).toMatchObject({ status: 'scheduled', frames: 160 });
  expect(context.sources[0]!.buffer!.getChannelData(0)[80]).toBeGreaterThan(0);
  context.currentTime = 0.2;
  audio.push(packet);
  expect(audio.scheduleNext().status).toBe('buffering');
  audio.push(packet);
  expect(audio.scheduleNext()).toMatchObject({ status: 'scheduled', frames: 320 });
  audio.destroy();
});

/** 每项测试显式设置队列、块长和排程范围，避免把实验值写成现场默认策略。 */
function createScheduler(context: FakeAudioContext, channels = 1, sampleRateHz = 1000) {
  return new PcmAudioScheduler({
    context: context as unknown as AudioContext,
    sampleRateHz,
    channels,
    maxBufferMs: 120,
    chunkMs: 40,
    startDelayMs: 10,
    maxScheduleAheadMs: 50,
  });
}

test('待播队列与 AudioContext 预排程分别有界，超前时保留 PCM 等下一次调度', () => {
  const context = new FakeAudioContext();
  const scheduler = createScheduler(context);
  scheduler.push(new Float32Array(120).map((_, index) => index / 120));

  expect(scheduler.scheduleNext()).toMatchObject({ status: 'scheduled', frames: 40, startTimeSeconds: 0.01 });
  expect(scheduler.scheduleNext()).toMatchObject({ status: 'backpressure', queuedMs: 80, projectedAheadMs: 90 });
  expect(scheduler.stats).toMatchObject({ queuedMs: 80, activeSources: 1, scheduledAheadMs: 50 });

  context.currentTime = 0.04;
  expect(scheduler.scheduleNext()).toMatchObject({ status: 'scheduled', frames: 40, startTimeSeconds: 0.05 });
  context.currentTime = 0.08;
  expect(scheduler.scheduleNext()).toMatchObject({ status: 'scheduled', frames: 40, startTimeSeconds: 0.09 });
  expect(scheduler.stats.queuedFrames).toBe(0);
  context.sources[0]!.finish();
  expect(scheduler.stats.activeSources).toBe(2);
  expect(context.sources[0]!.disconnectCount).toBe(1);
  // 浏览器仍可能暂时保留已结束节点，节点本身不能再经 onended 引用本路调度器。
  expect(context.sources[0]!.onended).toBeNull();
  context.sources[0]!.finish();
  expect(context.sources[0]!.disconnectCount).toBe(1);
});

/** 区分临时 PCM 和设备必须独占的声道。测试时钟每次推进 40 ms，模拟单路 1 分钟连续播放。 */
test('1500 次排程复用本路工作区，不反复创建整块副本和诊断快照', () => {
  const context = new FakeAudioContext();
  const scheduler = createScheduler(context, 1, 8000);
  const packet = new Int16Array(160);
  const snapshot = vi.spyOn(PcmRingBuffer.prototype, 'stats', 'get');
  const take = vi.spyOn(PcmRingBuffer.prototype, 'take');
  // 在设备替身的 createBuffer 内标记必需的分配，只计其余 JavaScript 播放块。
  let allocated = 0;
  let deviceBuffer = false;
  const createBuffer = context.createBuffer.bind(context);
  context.createBuffer = (...args) => {
    deviceBuffer = true;
    try {
      return createBuffer(...args);
    } finally {
      deviceBuffer = false;
    }
  };
  vi.stubGlobal(
    'Float32Array',
    new Proxy(Float32Array, {
      construct(target, args) {
        if (!deviceBuffer && args[0] === 320) allocated++;
        return Reflect.construct(target, args);
      },
    }),
  );
  try {
    for (let block = 0; block < 1500; block++) {
      context.currentTime = block * 0.04;
      // 8 kHz 单声道，两个 160 点的整包交付同一个 40 ms 播放块。
      scheduler.push(packet.fill(block + 1));
      scheduler.push(packet);
      scheduler.scheduleNext();
      context.sources.at(-1)!.finish();
    }
    // 分配数只测排程内的临时数组，设备每块仍有独立声道，不能改写早先已经排入的声音。
    expect({ allocated, takes: take.mock.calls.length, snapshots: snapshot.mock.calls.length }).toEqual({
      allocated: 1,
      takes: 0,
      snapshots: 0,
    });
  } finally {
    vi.unstubAllGlobals();
    snapshot.mockRestore();
    take.mockRestore();
    scheduler.destroy();
  }
  expect(context.sources).toHaveLength(1500);
  expect(context.sources[0]!.buffer!.getChannelData(0)[319]).toBe(1 / 32768);
  expect(context.sources[1499]!.buffer!.getChannelData(0)[319]).toBe(1500 / 32768);
  expect(context.sources.every((source) => source.onended === null && source.disconnectCount === 1)).toBe(true);
});

test('无可验证媒体时钟时仍按样本容量丢弃旧积压并保持立体声顺序', () => {
  const context = new FakeAudioContext();
  const scheduler = createScheduler(context, 2);
  const interleaved = new Float32Array(300);
  for (let frame = 0; frame < 150; frame++) {
    interleaved[frame * 2] = frame;
    interleaved[frame * 2 + 1] = -frame;
  }
  scheduler.push(interleaved);

  expect(scheduler.stats).toMatchObject({ queuedMs: 120, droppedFrames: 30 });
  expect(scheduler.scheduleNext()).toMatchObject({ status: 'scheduled', frames: 40 });
  const buffer = context.sources[0]!.buffer as unknown as FakeAudioBuffer;
  expect(buffer.getChannelData(0)[0]).toBeCloseTo(30);
  expect(buffer.getChannelData(1)[0]).toBeCloseTo(-30);
  expect(buffer.getChannelData(0)[39]).toBeCloseTo(69);
  expect(buffer.getChannelData(1)[39]).toBeCloseTo(-69);
});

test('销毁清队列、停止并断开活动节点，但不关闭上层拥有的 AudioContext', () => {
  const context = new FakeAudioContext();
  const scheduler = createScheduler(context);
  scheduler.push(new Float32Array(80).fill(0.25));
  scheduler.scheduleNext();

  scheduler.destroy();
  scheduler.destroy();

  expect(context.sources[0]!.stopCount).toBe(1);
  expect(context.sources[0]!.disconnectCount).toBe(1);
  expect(context.gainNode.disconnectCount).toBe(1);
  expect(context.closeCount).toBe(0);
  expect(scheduler.stats).toMatchObject({ queuedFrames: 0, activeSources: 0, scheduledAheadMs: 0, totalPendingMs: 0 });
  expect(() => scheduler.push(new Float32Array(1))).toThrow('已销毁');
  expect(() => scheduler.scheduleNext()).toThrow('已销毁');
});

test('排程失败会立即断开失败节点并计入未播放采样帧', () => {
  const context = new FakeAudioContext();
  const scheduler = createScheduler(context);
  scheduler.push(new Float32Array(40).fill(0.5));
  context.sources.push(new FakeBufferSource());
  const failingSource = context.sources.at(-1)!;
  failingSource.failStart = true;

  // 注入失败节点工厂，模拟浏览器拒绝 start 时仍需把失败量和资源状态暴露出来。
  context.createBufferSource = () => failingSource as unknown as AudioBufferSourceNode;
  expect(() => scheduler.scheduleNext()).toThrow('合成 start 失败');
  expect(scheduler.stats).toMatchObject({ failedScheduleFrames: 40, activeSources: 0, queuedFrames: 0 });
  expect(failingSource.disconnectCount).toBe(1);
});

/** 按每秒 8000 个采样帧模拟上游 350 ms 预算，音量与频谱仍由播放器拥有。 */
test('连续突发会扣除已经排程的部分，保留最新尾段并只给本地播放副本淡入', () => {
  const context = new FakeAudioContext();
  const input = new Int16Array(16_000).fill(16384);
  const scheduler = new PcmAudioScheduler({
    context: context as unknown as AudioContext,
    sampleRateHz: 8000,
    channels: 1,
    maxBufferMs: 350,
    maxTotalDelayMs: 350,
    maxScheduleAheadMs: 130,
    startDelayMs: 50,
    chunkMs: 40,
    fadeInMs: 2,
    output: { gain: context.gainNode as unknown as GainNode, analyser: {} as AnalyserNode },
  });

  scheduler.push(input);
  expect(scheduler.stats).toMatchObject({ queuedFrames: 2400, droppedFrames: 13600 });
  scheduler.scheduleNext();
  scheduler.scheduleNext();
  expect(scheduler.scheduleNext().status).toBe('backpressure');
  scheduler.push(input);
  expect(scheduler.stats).toMatchObject({ queuedFrames: 1760, scheduledAheadMs: 130, totalPendingMs: 350 });
  context.currentTime = 0.04;
  expect(scheduler.scheduleNext().status).toBe('scheduled');
  const output = context.sources[2]!.buffer!.getChannelData(0);
  expect([output[0], output[8], output[16]]).toEqual([0, 0.25, 0.5]);
  expect(input.every((value) => value === 16384)).toBe(true);
  scheduler.destroy();
  expect(context.gainNode.disconnectCount).toBe(0);
  expect(context.sources.every((source) => source.stopCount === 1 && source.disconnectCount === 1)).toBe(true);
});

/** 不合法的取整组合会让调度器一直等待。这类配置须在连接设备前拒绝。 */
test('按取整后的真实块长检查容量和两个预算，长会话断档仍能恢复排程', () => {
  const context = new FakeAudioContext();
  const options = {
    context: context as unknown as AudioContext,
    sampleRateHz: 1000,
    channels: 1,
    maxBufferMs: 40,
    startDelayMs: 10,
    maxScheduleAheadMs: 50,
    chunkMs: 39.9,
  };
  expect(() => new PcmAudioScheduler({ ...options, maxBufferMs: 39.9 })).toThrow('缓冲容量');
  expect(() => new PcmAudioScheduler({ ...options, maxScheduleAheadMs: 49.9 })).toThrow('最大排程');
  expect(() => new PcmAudioScheduler({ ...options, maxTotalDelayMs: 49 })).toThrow('总时长');
  expect(context.gainNode.connectedTo).toBeUndefined();
  const scheduler = new PcmAudioScheduler({ ...options, maxTotalDelayMs: 50 });
  context.currentTime = 65_536.31;
  scheduler.push(new Float32Array(40));
  expect(scheduler.scheduleNext()).toMatchObject({ status: 'scheduled', frames: 40 });
  context.currentTime += 5;
  scheduler.push(new Float32Array(39));
  expect(scheduler.scheduleNext()).toEqual({ status: 'buffering', queuedMs: 39 });
  scheduler.push(new Float32Array(1));
  expect(scheduler.scheduleNext()).toMatchObject({ status: 'scheduled', startTimeSeconds: context.currentTime + 0.01 });
  scheduler.destroy();
});
