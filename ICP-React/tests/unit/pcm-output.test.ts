/**
 * 只用内存替身验证播放器桥接，覆盖原 init 提前绑定定时器、初始化失败、非目标格式和同号重开。
 * 真实 AudioContext、Worker 和 WASM 的输出由独立浏览器套件核对。
 */
import { expect, test, vi } from 'vitest';
import { initPcmOutput, type PcmOutputHost } from '@/sdk/audio/pcm-output';
import { preparePlayerCandidate, replaceOnce } from '../../build/player-candidate';

/** 模拟 20 ms 定时器在 init 中捕获 flush 的旧行为，测试可在 destroy 后手动触发迟到的那一次。 */
function makeOutput(changes: Partial<PcmOutputHost['option']> = {}) {
  let tick: () => void = () => {};
  const destroy = vi.fn();
  const flush = vi.fn();
  const feed = vi.fn();
  const convert = vi.fn(() => new Float32Array(20));
  const config = { inputCodec: 'Int16', sampleRate: 8000, channels: 1, flushTime: 20, startDelay: 0.05, ...changes };
  const host: PcmOutputHost = {
    option: config,
    audioCtx: { currentTime: 0, state: 'suspended' } as AudioContext,
    gainNode: {} as GainNode,
    analyserNode: {} as AnalyserNode,
    init() {
      tick = this.flush.bind(this);
    },
    isSupported: () => true,
    feed,
    flush,
    destroy,
    getFormattedValue: convert,
  };
  return { host, destroy, flush, feed, convert, tick: () => tick() };
}

test('原格式直接读 Int16，保留旧视图转换，挂断不污染同时播放或重开的另一实例', () => {
  const first = makeOutput();
  const second = makeOutput();
  const a = initPcmOutput(first.host, {})!;
  const b = initPcmOutput(second.host, {})!;
  const samples = new Int16Array(320);
  first.host.feed(samples);
  second.host.feed(samples);
  first.host.feed(samples.subarray(1));
  expect(first.convert).toHaveBeenCalledOnce();
  expect(second.convert).not.toHaveBeenCalled();
  expect(a.stats.queuedFrames).toBe(340);
  first.tick();
  expect(first.flush).not.toHaveBeenCalled();
  first.host.destroy();
  first.host.destroy();
  first.tick();
  first.host.feed(samples);
  expect(first.destroy).toHaveBeenCalledOnce();
  expect(a.stats).toMatchObject({ queuedFrames: 0, activeSources: 0 });
  expect(b.stats.queuedFrames).toBe(320);
  second.host.destroy();
});

test('未知格式、非标准节拍和每块回调全部保留原播放路径', () => {
  for (const option of [
    { inputCodec: 'Float32' },
    { sampleRate: 16000 },
    { channels: 2 },
    { flushTime: 15 },
    { onended: vi.fn() },
  ]) {
    const site = makeOutput(option);
    expect(initPcmOutput(site.host, {})).toBeUndefined();
    site.host.feed(new Int16Array(160));
    site.tick();
    site.host.destroy();
    expect(site.flush).toHaveBeenCalledOnce();
    expect(site.feed).toHaveBeenCalledOnce();
    expect(site.destroy).toHaveBeenCalledOnce();
  }
});

test('初始化失败仍清理已绑定的计时器，清理异常不会取代初始异常', () => {
  const site = makeOutput();
  const init = site.host.init;
  const failure = new Error('合成设备创建失败');
  site.host.init = function (options) {
    init.call(this, options);
    throw failure;
  };
  site.destroy.mockImplementation(() => {
    throw new Error('合成销毁异常');
  });
  expect(() => initPcmOutput(site.host, {})).toThrow(failure);
  site.tick();
  expect(site.destroy).toHaveBeenCalledOnce();
  expect(site.flush).not.toHaveBeenCalled();
});

/** 旧 init 已经开启定时器，随后候选读取输出节点也可能失败。检查原始异常及迟到的定时回调。 */
test('旧播放器初始化完成后调度器装配失败，仍收回本次定时器和设备', () => {
  const site = makeOutput();
  const failure = new Error('合成增益节点读取失败');
  Object.defineProperty(site.host, 'gainNode', {
    get() {
      throw failure;
    },
  });
  expect(() => initPcmOutput(site.host, {})).toThrow(failure);
  site.tick();
  expect(site.destroy).toHaveBeenCalledOnce();
  expect(site.flush).not.toHaveBeenCalled();
});

test('候选必须精确匹配原摘要与唯一位置，替换内容按字面写入', async () => {
  const transform = await preparePlayerCandidate({ bounded: false, inlineFix: true });
  expect(() => transform('function UI(A){return A.startsWith(Rg)}')).toThrow('仅支持');
  expect(() => replaceOnce('ABAB', 'AB', 'Z')).toThrow('不唯一');
  expect(() => replaceOnce('ABAB', 'ZZ', 'Z')).toThrow('不唯一');
  expect(replaceOnce('XAX', 'A', '$&')).toBe('X$&X');
});
