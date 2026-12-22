/**
 * 固定本地锁定播放器的缩放分支与模拟喂流时基。只核对静态插入位置和数字快照，
 * 实际目标像素、Worker 退出及画面帧关闭由 Playwright 分档用例覆盖。
 */
import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { traceWorker } from '../e2e/decode-probe';
import { createSurface, withWorkerSurface } from '../e2e/worker-surface';
import { drawDelta, parseDrawMode, withDrawCost } from '../e2e/draw-cost';
import { drawingDelta } from '../e2e/ladder-drawing';
import { alignedMonitor, withFeedClock } from '../../build/monitor-clock';
import { summarizeScaling, withPacingProbe, withScaleProbe, type ScaleSample } from '../e2e/scale-probe';

/** 从累计数中扣掉预热和上一个档位。即使一个浏览器里混合输出格式，也只按最终窗口的绘制计数。 */
test('逐路同步绘制分开核对直接绘制、原尺寸转换和读回，禁止重复计算', () => {
  const before = {
    source: { count: 5, totalMs: 3 },
    scale: { count: 5, totalMs: 2 },
    direct: { count: 3, totalMs: 4 },
    readback: { count: 1, totalMs: 0 },
  };
  const after = {
    source: { count: 8, totalMs: 5 },
    scale: { count: 8, totalMs: 3 },
    direct: { count: 4, totalMs: 8 },
    readback: { count: 2, totalMs: 15 },
  };
  expect(drawingDelta(before, after, 4, 22)).toEqual({
    source: { count: 3, totalMs: 2 },
    scale: { count: 3, totalMs: 1 },
    direct: { count: 1, totalMs: 4 },
    readback: { count: 1, totalMs: 15 },
  });
  const inspect = (change: Partial<typeof after>) => drawingDelta(before, { ...after, ...change }, 4, 22);
  expect(() => inspect({ source: { count: 9, totalMs: 5 } })).toThrow('可见帧');
  expect(() => inspect({ scale: { count: 4, totalMs: 2 } })).toThrow('计数或时间');
  expect(() => inspect({ direct: { count: 4, totalMs: NaN } })).toThrow('计数或时间');
  expect(() => inspect({ readback: { count: 1, totalMs: 15 } })).toThrow('计数或时间');
  expect(() => drawingDelta(undefined, after, 4, 22)).toThrow('缺少');
  expect(() => drawingDelta(before, after, 7, 22)).toThrow('可见帧');
  expect(() => drawingDelta(before, after, 4, 21)).toThrow('采样时长');
});

/** 模拟器替换只发生在内存副本，普通站点与已有候选均保持不变。已替换过的同一目标拒绝重复加工。 */
test('校时预览只覆盖独立送包脚本，保持压缩帧、RTP 序号、时间戳和建链计时', () => {
  const original = new Map([['existing.js', Buffer.from('original')]]);
  const result = alignedMonitor(original);
  const mock = result.get('sdk/multi/js/mock-monitor.js')!.toString();
  expect(original.size).toBe(1);
  expect(result.size).toBe(2);
  expect(result.get('existing.js')).toBe(original.get('existing.js'));
  expect(mock).toContain('if (sent === 1) feedOriginMs = now;');
  expect(mock).toContain('feedOriginMs = next - sent * FRAME_MS;');
  expect(mock).toContain('tStart = performance.now();');
  expect(mock).toContain('st.rtpTs = (st.rtpTs + RTP_TS_PER_FRAME) >>> 0;');
  expect(mock).toContain('packetizeFrame(frame.data, st.seq, st.rtpTs, st.ssrc)');
  expect(mock).toContain('【合成源校时】');
  expect(() => alignedMonitor(result)).toThrow('不匹配');
});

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

/** 分段探针必须命中真实绘制点，并与播放器同步段次数严格相等。未命中不算零耗时。 */
test('小窗分段计时按真实绘制次数核对，拒绝混用直接与中间路径', () => {
  const player = readFileSync('vendor/sdk/js/msp-plugin.js', 'utf8');
  for (const mode of ['staged', 'opaque', 'direct', 'worker'] as const) {
    const script = withDrawCost(player, mode);
    expect(script.match(/window\.icpMeasureDraw\(/g)).toHaveLength(3);
    expect(script.includes('this._downsampleCtx=_.getContext("2d",{alpha:false})')).toBe(mode === 'opaque');
    expect(script.includes('if(false){const _=this._downsampleCanvas')).toBe(mode === 'direct');
    expect(() => withDrawCost(script, mode)).toThrow('唯一');
  }
  const empty = { n: 0, ms: 0, maxMs: 0 };
  const before = { source: empty, scale: empty, direct: empty };
  const after = { source: { n: 2, ms: 13, maxMs: 10 }, scale: { n: 2, ms: 12, maxMs: 7 }, direct: empty };
  expect(drawDelta(before, after, 2, 'staged')).toEqual({ sourceMs: 6.5, scaleMs: 6, directMs: null });
  expect(() => drawDelta(before, after, 1, 'opaque')).toThrow('次数');
  expect(() => drawDelta(before, after, 2, 'direct')).toThrow('次数');
  expect(() => parseDrawMode('unknown')).toThrow('绘制');
  expect(parseDrawMode()).toBe('off');
});

test('离屏画布只用于合成原尺寸。首次失败后本代不重复分配，清理后才重新尝试', () => {
  let attempts = 0;
  const counts = { prepared: 0, fallback: 0, prepareMs: 0, maxPrepareMs: 0 };
  const surface = createSurface();
  const input = { displayWidth: 1920, displayHeight: 1080 } as VideoFrame;
  // 主动模拟平台拒绝。失败时不能让测试工具接管原帧的关闭权。
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor() {
        attempts++;
        throw new Error('不支持');
      }
    },
  );
  try {
    expect(surface.prepare({ ...input, displayHeight: 720 } as VideoFrame, counts)).toBeUndefined();
    expect(attempts).toBe(0);
    expect(surface.prepare(input, counts)).toBeUndefined();
    expect(surface.prepare(input, counts)).toBeUndefined();
    expect(attempts).toBe(1);
    surface.release();
    expect(surface.prepare(input, counts)).toBeUndefined();
    expect(attempts).toBe(2);
    expect(counts).toMatchObject({ prepared: 0, fallback: 4 });
  } finally {
    vi.unstubAllGlobals();
  }
});

test('离屏对照沿用 115 发送和原计数，只有独立画质组才发送额外的同帧副本', () => {
  const raw = readFileSync('vendor/sdk/js/worker/video.play.worker.js', 'utf8');
  const traced = traceWorker(raw);
  const result = withWorkerSurface(traced);
  expect(result).toContain('frameDecData: outgoing, size: 0, cid: g_cid}, [outgoing]);');
  expect(result).toContain('icpSurface.release();');
  expect(result).toContain('trace.counts.transferred++;');
  expect(result).not.toContain('icpSurfacePair');
  expect(withWorkerSurface(traced, true)).toContain('icpSurfacePair');
  expect(() => withWorkerSurface(raw)).toThrow('计数');
  expect(() => withWorkerSurface(result)).toThrow('唯一');
});
