/**
 * 固定 1080p 本地合成源的分段计时。对照原播放器的两次 drawImage，不读取像素、不改变滤镜或目标尺寸。
 * 只观察同步返回时间，浏览器异步栅格化、合成与显示器刷新不在这个计时范围。
 */
import { substitute } from './media-fixture';

export type DrawMode = 'staged' | 'opaque' | 'direct' | 'worker';
type Cost = { n: number; ms: number; maxMs: number };
export interface DrawCosts {
  source: Cost;
  scale: Cost;
  direct: Cost;
}

/** 每页只分配三个定长累加器。参数为原来的图源、目标和 CSS 换算后的画布矩形，调用结束不持有图像。 */
export function installDrawCost() {
  const empty = () => ({ n: 0, ms: 0, maxMs: 0 });
  const costs = { source: empty(), scale: empty(), direct: empty() };
  const measure = (
    key: keyof DrawCosts,
    context: CanvasRenderingContext2D,
    input: CanvasImageSource,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => {
    const begin = performance.now();
    context.drawImage(input, x, y, width, height);
    const elapsed = performance.now() - begin;
    const row = costs[key];
    row.ms += elapsed;
    row.maxMs = Math.max(row.maxMs, elapsed);
    row.n++;
  };
  Object.assign(window, { icpDrawCosts: costs, icpMeasureDraw: measure });
}

/**
 * staged 不改变原条件。opaque 仅对全不透明的合成画面关闭中间画布的透明通道。
 * direct 复用原播放器小倍率分支，保留画布变换与平滑质量。worker 只切换图源，页面仍走原分支。
 */
export function withDrawCost(source: string, mode: DrawMode) {
  const branch = 'if(P>2||V>2){const _=this._downsampleCanvas';
  const context = 'this._downsampleCtx=_.getContext("2d")';
  let script = substitute(source, branch, mode === 'direct' ? branch.replace('P>2||V>2', 'false') : branch);
  script = substitute(
    script,
    context,
    mode === 'opaque' ? 'this._downsampleCtx=_.getContext("2d",{alpha:false})' : context,
  );
  const paths = [
    ['p.drawImage(B,0,0,w,F)', 'window.icpMeasureDraw("source",p,B,0,0,w,F)'],
    ['this.canvasCtx.drawImage(_,u,x,J,t)', 'window.icpMeasureDraw("scale",this.canvasCtx,_,u,x,J,t)'],
    ['this.canvasCtx.drawImage(B,u,x,J,t)', 'window.icpMeasureDraw("direct",this.canvasCtx,B,u,x,J,t)'],
  ] as const;
  for (const [anchor, call] of paths) script = substitute(script, anchor, call);
  return script;
}

/** 按当前稳态采样范围核对渲染路径。无调用的段返回 null，不能把缺失数据解释成零开销。 */
export function drawDelta(from: DrawCosts, to: DrawCosts, rendered: number, mode: DrawMode) {
  function mean(key: keyof DrawCosts, expected: number) {
    const count = to[key].n - from[key].n;
    if (count !== expected || rendered <= 0) throw new Error('缩放路径或次数与渲染计数不符 ' + key);
    return count ? Number(((to[key].ms - from[key].ms) / count).toFixed(4)) : null;
  }
  const staged = mode === 'direct' ? 0 : rendered;
  return {
    sourceMs: mean('source', staged),
    scaleMs: mean('scale', staged),
    directMs: mean('direct', rendered - staged),
  };
}

/** 入口处一次性校验可选条件，将字面量联合传给测试的异步采样闭包，避免未知字符串混入结果。 */
export function parseDrawMode(value?: string): DrawMode | 'off' {
  if (!value || value === 'off') return 'off';
  if (value === 'staged' || value === 'opaque' || value === 'direct' || value === 'worker') return value;
  throw new Error('绘制计时仅支持 staged、opaque、direct 或 worker');
}
