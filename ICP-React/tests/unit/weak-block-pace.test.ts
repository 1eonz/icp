/**
 * 只验本机实验的块级播放策略。浏览器中另核对实际速率、排程起点、波形和挂断后释放。
 * 所有数值以 8 kHz 单声道归一化 PCM 为输入，不能从这里推出现场音质。
 */
import { expect, test } from 'vitest';
import { WeakBlockPace } from '@/runtime/media/weak-block-pace';
import { preparePlayerCandidate } from '../../build/player-candidate';
import { compileMedia } from '../../build/media-candidate';

/** 用确定性伪随机符号生成 40 ms 弱信号，128 恰在峰值上界，9 恰高于数字静音。 */
function input(peak = 24) {
  let seed = 59;
  return Float32Array.from({ length: 320 }, () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return (seed < 0x80000000 ? -peak : peak) / 32768;
  });
}

/** 先保留相邻两块，再逐级进入最大速率。缺口和状态切换应强制重新累计。 */
function ramp(guard: WeakBlockPace, pcm = input()) {
  const rates = Array.from({ length: 7 }, () => guard.rate(pcm, 320, 500, true));
  expect(rates).toEqual([1, 1, 64 / 63, 64 / 62, 64 / 61, 16 / 15, 16 / 15]);
}

test('只在连续低电平且积压足够时渐进追赶，按原队列水位退出，保留所有样本', () => {
  for (const peak of [9, 24, 128]) {
    const pace = new WeakBlockPace();
    const pcm = input(peak);
    for (let i = 0; i < 6; i++) expect(pace.rate(pcm, 320, 499.99, true)).toBe(1);
    ramp(pace, pcm);
    expect(pace.rate(pcm, 320, 180.01, true)).toBe(16 / 15);
    expect(pace.rate(pcm, 320, 180, true)).toBe(1);
    expect(pace.rate(pcm, 320, 480, true)).toBe(1);
    expect(pcm).toEqual(input(peak));
  }
});

test('数字静音、半块静音、强瞬态、异常数值或不足整块立即恢复常速', () => {
  const quietFirst = input();
  quietFirst.fill(8 / 32768, 0, 160);
  const quietLast = input();
  quietLast.fill(0, 160);
  const spike = input();
  spike[319] = -129 / 32768;
  const bad = input();
  bad[127] = NaN;
  for (const invalid of [input(8), quietFirst, quietLast, spike, bad, input().slice(0, 160), input(8200)]) {
    const pace = new WeakBlockPace();
    ramp(pace);
    expect(pace.rate(invalid, invalid.length, 900, true)).toBe(1);
    ramp(pace);
    expect(pace.rate(input(), 160, 900, true)).toBe(1);
    expect(pace.rate(input(), 320, NaN, true)).toBe(1);
  }
});

/** 周期门限不能只靠峰值。模拟不同基频、偏置、起始相位和轻微底噪，确认进入时立刻回到原速。 */
test('有明显基频的弱音保持原速，前后两段不共享提速额度', () => {
  const pace = new WeakBlockPace();
  for (const hz of [67, 80, 124, 200, 266, 350, 440, 600, 1400, 2500, 3400, 4000]) {
    const noise = input(12);
    const tone = Float32Array.from(
      { length: 320 },
      (_, i) => (20 + 96 * Math.sin(0.84 + (2 * Math.PI * i * hz) / 8000)) / 32768 + noise[i]!,
    );
    ramp(pace);
    for (let i = 0; i < 8; i++) expect(pace.rate(tone, 320, 1000, true)).toBe(1);
  }
});

test('混入时标或暂停后先排空旧队列，两路、断档及重开不能继承额度', () => {
  const first = new WeakBlockPace();
  const second = new WeakBlockPace();
  ramp(first);
  ramp(second);
  first.noteInput(false, 160);
  for (const remaining of [960, 640, 320, 160]) {
    first.noteInput(true, remaining);
    expect(first.rate(input(), 320, 990, true)).toBe(1);
    expect(second.rate(input(), 320, 990, true)).toBe(16 / 15);
  }
  first.noteInput(true, 0);
  ramp(first);
  expect(first.rate(input(), 320, 990, false)).toBe(1);
  expect(first.rate(input(), 320, 990, true)).toBe(1);
  expect(first.rate(input(), 320, 990, true)).toBe(64 / 63);
  first.reset(true);
  expect(first.rate(input(), 320, 990, false)).toBe(1);
  ramp(new WeakBlockPace());
});

/** 提速不允许单独搭配原播放器、基础候选或不完整的组合，失败必须早于创建输出目录。 */
test('拒绝在未明确开启语音追赶或缺少配套改件时装配弱音实验', async () => {
  await expect(preparePlayerCandidate({ bounded: true, inlineFix: true, weakPace: true })).rejects.toThrow('弱音');
  await expect(compileMedia({ weakPace: true, speech: true })).rejects.toThrow('完整组合');
});
