/**
 * 固定本地锁定播放器的缩放分支与模拟喂流时基。只核对静态插入位置和数字快照，
 * 实际目标像素、Worker 退出及画面帧关闭由 Playwright 分档用例覆盖。
 */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { withFeedClock } from '../e2e/media-fixture';
import { summarizeScaling, withPacingProbe, withScaleProbe, type ScaleSample } from '../e2e/scale-probe';

test('锁定样本只有一处缩放路径，缺失或重复必须拒绝插入', () => {
  const player = readFileSync('vendor/sdk/js/msp-plugin.js', 'utf8');
  const staged = withScaleProbe(player, false);
  const direct = withScaleProbe(player, true);
  // 两组同样记录计数和目标，除了短路判断外必须完全相同，保留原 restore 与帧关闭。
  expect(staged).toContain('if(P>2||V>2){const _=this._downsampleCanvas');
  expect(
    staged.replace('if(P>2||V>2){const _=this._downsampleCanvas', 'if(false){const _=this._downsampleCanvas'),
  ).toBe(direct);
  expect(direct).toContain('targets.add(this.canvasCtx.canvas);this.canvasCtx.restore(),I&&B.close()');
  expect(() => withScaleProbe('', true)).toThrow('唯一');
  expect(() => withScaleProbe(player + player, false)).toThrow('唯一');
  const mock = withFeedClock(readFileSync('vendor/sdk/js/mock-monitor.js', 'utf8'));
  expect(withPacingProbe(mock)).toContain('pacing.rebased++');
  expect(() => withPacingProbe(mock + mock)).toThrow('唯一');
});

/** 包含两轮预热的页面累积快照，送包每轮一次，渲染为多路合计。 */
function sample(ticks: number, staged: number, direct: number): ScaleSample {
  return {
    staged,
    direct,
    pacing: { ticks, late: ticks - 1, rebased: 1, maxWaitMs: 438.4 },
    costs: {
      feed: { n: ticks, ms: ticks / 2 },
      onmsg: { n: ticks, ms: ticks },
      render: { n: staged + direct, ms: (staged + direct) * 2 },
      flush: { n: 0, ms: 0 },
    },
  };
}

test('两种缩放路径独立核算稳态差，峰值保留预热期，混用路径和漏计都报错', () => {
  const from = sample(2, 5, 0);
  expect(summarizeScaling(from, sample(8, 21, 0), false)).toMatchObject({
    ticks: 6,
    late: 6,
    rebased: 0,
    staged: 16,
    direct: 0,
    maxWaitMs: 438,
    costs: { feed: { n: 6, ms: 3 }, render: { n: 16, ms: 32 } },
  });
  expect(summarizeScaling(from, sample(8, 5, 16), true).direct).toBe(16);
  expect(() => summarizeScaling(from, sample(8, 6, 15), true)).toThrow('分支');
  const mismatch = sample(8, 21, 0);
  mismatch.costs!.render.n++;
  expect(() => summarizeScaling(from, mismatch, false)).toThrow('分支');
  mismatch.pacing.ticks++;
  expect(() => summarizeScaling(from, mismatch, false)).toThrow('节拍');
});
