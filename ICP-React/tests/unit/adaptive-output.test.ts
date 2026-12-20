/**
 * 验证播放副本的周期重叠，覆盖静音、弱信号、噪声、暂停、旧采样时钟、过载和同号重开。
 * 所有采样来自确定性函数，不能据此声称真人语音质量或设备输出时延。
 */
import { expect, test, vi } from 'vitest';
import { PcmAudioScheduler } from '@/sdk/audio/adaptive-output';
import { PeriodOverlap } from '@/sdk/audio/period-overlap';

/** 固定 200 Hz，一个周期 40 点，20 ms 恰好四个周期。 */
function tone(peak = 8192) {
  return Int16Array.from({ length: 160 }, (_, i) => Math.round(peak * Math.sin((Math.PI * i) / 20)));
}

/** 用不前进的音频时钟模拟突发交付，借用节点不由调度器释放。 */
function create() {
  const events = new EventTarget();
  const context = {
    currentTime: 0,
    state: 'running',
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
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
  return { player, context, events };
}

test('半秒以上才启用长周期，间隔过长或设备状态切换均断开历史，挂断移除监听', () => {
  for (const boundary of ['continuous', 'gap', 'suspend', 'weak', 'timestamp']) {
    const { player, context, events } = create();
    const off = vi.spyOn(context, 'removeEventListener');
    // 先用弱音积累到 500 ms，之后生成连续的 112 点周期包。跨包之前须先保留完整上一包。
    for (let i = 0; i < 25; i++) player.push(tone(32));
    const input = (start: number) =>
      Int16Array.from({ length: 160 }, (_, i) => Math.round(8192 * Math.sin(((start + i) * Math.PI) / 56)));
    player.push(input(0));
    expect(player.stats.longPeriodFrames).toBe(0);
    if (boundary === 'gap') context.currentTime += 0.07;
    if (boundary === 'suspend') events.dispatchEvent(new Event('statechange'));
    if (boundary === 'weak') player.push(tone(32));
    if (boundary === 'timestamp') player.push(input(0), 100000);
    player.push(input(160));
    expect(player.stats.longPeriodFrames).toBe(boundary === 'continuous' ? 112 : 0);
    player.destroy();
    expect(off).toHaveBeenCalledWith('statechange', expect.any(Function));
  }
});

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

test('全包极差 511 保留原件，达到 512 的方波仍可匹配并使用上一包额度', () => {
  // 偏置与响度分开验证。32 点周期在 64 点窗口内正好两个周期，有效值恰为极差的一半。
  for (const offset of [-32768, -256, 32255]) {
    const overlap = new PeriodOverlap();
    const square = (range: number) => Int16Array.from({ length: 160 }, (_, i) => offset + (i % 32 < 16 ? 0 : range));
    const quiet = square(511);
    expect(overlap.shorten(quiet)).toBe(quiet);
    const boundary = square(512);
    expect(overlap.shorten(boundary)).toEqual(boundary.slice(0, 128));
    expect(boundary).toEqual(square(512));
  }
});

/** 正常播放六包数字静音，设备时间轴最后一块结束于 170 ms。返回空队列，供后续断档对照使用。 */
function afterPause(gapSeconds: number) {
  const { player, context, events } = create();
  const quiet = new Int16Array(160).fill(-8);
  for (let i = 0; i < 3; i++) {
    context.currentTime = i * 0.04;
    player.push(quiet);
    player.push(quiet);
    expect(player.scheduleNext()).toMatchObject({ status: 'scheduled', frames: 320 });
  }
  context.currentTime = 0.17 + gapSeconds;
  expect(player.stats.totalPendingMs).toBe(0);
  return { player, context, quiet, events };
}

/** 设备暂停时可能根本收不到音频包，此时不能依赖后续 push 观察到 suspended 才清掉静音历史。 */
test('设备无收包暂停再恢复，必须重新保留六个静音包，不复用暂停前的抵扣资格', () => {
  const { player, context, quiet, events } = afterPause(0.3);
  context.state = 'suspended';
  events.dispatchEvent(new Event('statechange'));
  context.state = 'running';
  events.dispatchEvent(new Event('statechange'));
  for (let i = 0; i < 6; i++) player.push(quiet);
  expect(player.stats).toMatchObject({ queuedFrames: 960, skippedQuietFrames: 0, gapQuietFrames: 0 });
  player.destroy();
});

test('设备空播后集中补发静音保留起播块，抵扣最多六包，弱音与原输入仍完整', () => {
  const { player, quiet } = afterPause(1.2);
  for (let i = 0; i < 9; i++) player.push(quiet);
  expect(player.stats).toMatchObject({
    queuedFrames: 480,
    skippedQuietFrames: 960,
    gapQuietFrames: 960,
    droppedFrames: 0,
    shortenedFrames: 0,
  });
  const weak = quiet.slice();
  weak[159] = 9;
  player.push(weak);
  expect(player.stats.queuedFrames).toBe(640);
  expect(quiet[159]).toBe(-8);
  expect(weak[159]).toBe(9);
  player.destroy();
  expect(() => player.push(quiet)).toThrow('销毁');
});

test('时钟断档不足、单包迟到或正常间隔恢复均不抵扣，新一代不继承上一次额度', () => {
  for (const gap of [0.119, 1.2]) {
    const { player, context, quiet } = afterPause(gap);
    player.push(quiet);
    expect(player.stats.queuedFrames).toBe(160);
    for (let i = 0; i < 5; i++) {
      if (gap >= 1) context.currentTime += 0.02;
      player.push(quiet);
    }
    expect(player.stats).toMatchObject({ queuedFrames: 960, skippedQuietFrames: 0, gapQuietFrames: 0 });
    player.destroy();
  }
  const { player } = create();
  for (let i = 0; i < 8; i++) player.push(new Int16Array(160));
  expect(player.stats).toMatchObject({ queuedFrames: 1280, gapQuietFrames: 0 });
  player.destroy();
});

test('补包中间的弱音、暂停、时标或非标准块均打断连续静音检测', () => {
  for (const variant of ['weak', 'suspend', 'clock', 'short']) {
    const { player, context, quiet } = afterPause(0.2);
    player.push(quiet);
    player.push(quiet);
    if (variant === 'suspend') context.state = 'suspended';
    if (variant === 'weak') player.push(tone(9));
    else if (variant === 'short') player.push(quiet.subarray(0, 80));
    else player.push(quiet, variant === 'clock' ? 300000 : undefined);
    context.state = 'running';
    for (let i = 0; i < 5; i++) player.push(quiet);
    expect(player.stats).toMatchObject({ skippedQuietFrames: 0, gapQuietFrames: 0, droppedFrames: 0 });
    player.destroy();
  }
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
