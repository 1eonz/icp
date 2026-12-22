/**
 * 给测试页的样本对账工具提供可预测的调度序列，核对跨包裁剪、设备时钟和自然排空。
 * 只改变模拟计数，没有真实音频节点。真实回放由 sdk-speech.spec.ts 按同一接口观测。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { installSpeechMeter, type SpeechWindow } from '../e2e/sdk-speech-quality';

afterEach(() => vi.unstubAllGlobals());

/** 只提供调度器可公开读取的计数，返回每次独立快照，避免写入后更新到送包前的读数。 */
function counters() {
  const host = {} as SpeechWindow;
  vi.stubGlobal('window', host);
  installSpeechMeter();
  const clock = { currentTime: 0 };
  const state = { queuedFrames: 0, droppedFrames: 0, failedScheduleFrames: 0, totalPendingMs: 0 };
  const output = {
    get stats() {
      return { ...state, queuedMs: state.queuedFrames / 8, activeSources: 0, scheduledAheadMs: 0, resyncs: 0 };
    },
  };
  const meter = host.__measureSpeech!(output, clock);

  /** 模拟同步入队。每次只传本包写入量和被顶出的旧样本数，允许部分包被周期匹配缩短。 */
  function feed(level: number, written = 160, removed = 0) {
    meter.feed(new Int16Array(160).fill(level), () => {
      state.queuedFrames += written - removed;
      state.droppedFrames += removed;
    });
  }
  return { state, clock, meter, feed };
}

test('分别统计整包静音、周期缩短、送包裁剪与排程前跨包裁剪', () => {
  const { state, meter, feed } = counters();
  feed(8, 0);
  feed(0);
  feed(9, 112);
  feed(-12, 160, 120);
  // 此时剩余 40 点静音、112 点缩短后的声音和 160 点新声音。排程前再裁 80 点，只有 40 点来自非静音包。
  state.droppedFrames += 80;
  state.queuedFrames -= 80 + 72;
  meter.start(0.05, 72);
  state.queuedFrames -= 160;
  meter.start(0.069, 160);
  expect(meter.finish()).toMatchObject({
    gaps: 1,
    quietFrames: 160,
    overlapFrames: 48,
    trimmedFrames: 200,
    trimmedFromNonQuietFrames: 40,
    remainingFrames: 0,
    failedFrames: 0,
  });
});

test('只有持续送包期间跨越两个水位才计算恢复时间，断档或自然排空不抵扣', () => {
  const { state, clock, meter, feed } = counters();
  state.totalPendingMs = 240;
  feed(50);
  clock.currentTime = 0.1;
  state.totalPendingMs = 120;
  feed(50);
  expect(meter.finish().catchUpMs).toBeNull();
  state.totalPendingMs = 255;
  feed(60);
  clock.currentTime = 0.12;
  state.totalPendingMs = 160;
  feed(50);
  expect(meter.finish().catchUpMs).toBeCloseTo(20);
  expect(meter.finish().peakPendingMs).toBe(255);
});
