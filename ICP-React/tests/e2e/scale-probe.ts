/**
 * 只在离线 115 单消费者画面核对缩放，锁定脚本经 fixtureScript 校验后才插入观察点。
 * 两组都沿用原目标矩形、变换、平滑质量和帧关闭时机，差别仅为是否先画到原尺寸离屏画布。
 */
import { substitute } from './media-fixture';

interface ScaleStats {
  staged: number;
  direct: number;
  // 弱引用只标记实际绘制成功的目标，不能因为探针保留已停止播放器的画布。
  targets: WeakSet<HTMLCanvasElement>;
}

export interface ScaleWindow extends Window {
  icpScale: ScaleStats;
  icpPacing: { ticks: number; late: number; rebased: number; maxWaitMs: number };
  __tdiag?: Record<'feed' | 'render' | 'onmsg' | 'flush', { n: number; ms: number }>;
}

/** 原分支在任一维度缩小超过两倍时采用中间画布。直接组只跳过这个分支，压缩包和解码配置完全共用。 */
export function withScaleProbe(source: string, direct: boolean) {
  const check = 'if(P>2||V>2){const _=this._downsampleCanvas';
  const staged = 'this.canvasCtx.drawImage(_,u,x,J,t)';
  const target = 'this.canvasCtx.drawImage(B,u,x,J,t)';
  const path = substitute(source, check, direct ? check.replace('P>2||V>2', 'false') : check);
  // 原直接路径为没有花括号的 else，逗号表达式确保每次只累加真正执行的那一支。
  const counted = substitute(path, staged, staged + ',window.icpScale.staged++');
  return substitute(
    counted,
    target,
    target + ',window.icpScale.direct++;window.icpScale.targets.add(this.canvasCtx.canvas)',
  );
}

/** 相对理想送包时刻落后超过一帧（40 ms）才记为迟到。每档首轮建立新时基，避免沿用前一档目标。 */
export function withPacingProbe(source: string) {
  const tick = 'function feedTick() {';
  const sample = 'lastFeedTickAt = now;';
  const branch = 'if (delay < -400) {';
  let script = substitute(source, tick, 'window.icpScale = {staged: 0, direct: 0, targets: new WeakSet()};\n' + tick);
  script = substitute(
    script,
    sample,
    sample +
      `
    if (!streams[0].fedCount) window.icpPacing = { ticks: 0, late: 0, rebased: 0, maxWaitMs: 0 };
    const pacing = window.icpPacing;
    if (pacing.ticks++) {
      const lateMs = now - feedSchedAt;
      if (lateMs > FRAME_MS) pacing.late++;
      pacing.maxWaitMs = Math.max(pacing.maxWaitMs, lateMs);
    }`,
  );
  return substitute(script, branch, branch + '\n      pacing.rebased++;');
}

/** 从页面带回标量快照。稳态采用计数差，最大落后时间取本档含预热的峰值。 */
export interface ScaleSample {
  staged: number;
  direct: number;
  pacing: ScaleWindow['icpPacing'];
  costs: ScaleWindow['__tdiag'];
}

/** 固定合成源和小窗尺寸应始终命中指定路径。送包节拍、渲染与目标绘制任一对不上就中止，避免混组。 */
export function summarizeScaling(from: ScaleSample, to: ScaleSample, direct: boolean) {
  const before = from?.costs;
  const after = to?.costs;
  if (!before || !after || !from.pacing || !to.pacing) throw new Error('缺少缩放或主线程采样');
  const staged = to.staged - from.staged;
  const straight = to.direct - from.direct;
  const ticks = to.pacing.ticks - from.pacing.ticks;
  const renderCount = after.render.n - before.render.n;
  if (ticks <= 0 || ticks !== after.feed.n - before.feed.n) throw new Error('送包计数与节拍不符');
  if (renderCount <= 0 || staged + straight !== renderCount || (direct ? staged : straight) !== 0)
    throw new Error('目标画布绘制计数与预期缩放分支不符');
  const costs = Object.fromEntries(
    (['feed', 'onmsg', 'render', 'flush'] as const).map((key) => {
      const ms = after[key].ms - before[key].ms;
      return [key, { n: after[key].n - before[key].n, ms: Math.round(ms) }];
    }),
  );
  return {
    staged,
    direct: straight,
    costs,
    ticks,
    late: to.pacing.late - from.pacing.late,
    rebased: to.pacing.rebased - from.pacing.rebased,
    maxWaitMs: Math.round(to.pacing.maxWaitMs),
  };
}

/** 只在稳态采样结束后读取每个目标中部的一条横线，检查彩条数量级。返回尺寸和计数，不保存图像。 */
export function readScaleTargets() {
  const probe = (window as unknown as ScaleWindow).icpScale;
  return Array.from(document.querySelectorAll('canvas'))
    .filter((canvas) => probe.targets.has(canvas))
    .map((canvas) => {
      const { width, height } = canvas;
      const row = canvas.getContext('2d')!.getImageData(0, Math.floor(height / 2), width, 1).data;
      let colorful = 0;
      for (let i = 0; i < row.length; i += 4) {
        const r = row[i]!,
          g = row[i + 1]!,
          b = row[i + 2]!;
        if (Math.max(r, g, b) - Math.min(r, g, b) > 60) colorful++;
      }
      return { width, height, colorful };
    });
}
