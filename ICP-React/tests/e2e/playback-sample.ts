/**
 * 读取原模拟器已有的同步计时，独立区分喂流、接收和画面提交。只在本机打包媒体对照中使用。
 * 计数全部由页面主线程同一次执行取得，避免分别跨进程取值时碰到不同视频帧。
 */
import { expect, type Page } from '@playwright/test';
import type { ProbeWindow } from './frame-probe';
import type { DrawCosts } from './draw-cost';

type Timing = { ms: number; n: number };
type PlaybackWindow = ProbeWindow & {
  __tdiag: { feed: Timing; render: Timing; onmsg: Timing };
  icpDrawCosts?: DrawCosts;
};

/** performance.now 以毫秒计。面板每秒才刷新一次，每路累计输出只用于确认两路均在连续工作。 */
export async function playbackSample(page: Page) {
  return page.evaluate(() => {
    const { __tdiag, icpMediaProbe, icpDrawCosts } = window as unknown as PlaybackWindow;
    return {
      clockMs: performance.now(),
      feed: __tdiag.feed,
      render: __tdiag.render,
      onmsg: __tdiag.onmsg,
      frames: icpMediaProbe,
      // 分段计时须与 render 同一任务取值，不能在两次跨进程读取之间多算一张图。
      drawCosts: icpDrawCosts,
      perStream: [...document.querySelectorAll('.m-total')].map((node) => Number(node.textContent)),
    };
  });
}

type Sample = Awaited<ReturnType<typeof playbackSample>>;

/**
 * 原 feedTick 每次给每路各送一帧，feed.n 本身就是单路累计输入量。
 * 消息和绘制计数来自所有工作线程，按路数求平均。两端异步，有在途帧时输入和输出允许有小幅差异。
 * render.ms 是播放器同步段，可能包含在 onmsg.ms 内，二者不能直接相加。
 */
export function playbackDelta(
  from: Sample,
  to: Sample,
  mode: 'wasm' | 'webcodecs',
  streams: number,
  noRender: boolean,
) {
  const elapsedMs = to.clockMs - from.clockMs;
  const fps = (frames: number) => Number(((frames * 1000) / elapsedMs).toFixed(2));
  const fed = to.feed.n - from.feed.n;
  const field = mode === 'wasm' ? 'yuvReceived' : 'frameReceived';
  const received = to.frames[field] - from.frames[field];
  const rendered = to.render.n - from.render.n;
  const drawn = to.frames.frameDrawn - from.frames.frameDrawn;
  expect(fed).toBeGreaterThan(0);
  expect(received).toBeGreaterThan(0);
  expect(to.perStream).toHaveLength(streams);
  to.perStream.forEach((value, index) => expect(value).toBeGreaterThan(from.perStream[index]!));
  if (noRender) {
    expect(rendered).toBe(0);
    expect(drawn).toBe(0);
  } else {
    expect(rendered).toBeGreaterThan(0);
    if (mode === 'webcodecs') expect(drawn).toBeGreaterThan(0);
  }
  if (mode === 'webcodecs') expect(to.frames.yuvReceived).toBe(0);
  else expect(to.frames.yuvAck).toBeGreaterThan(from.frames.yuvAck);
  return {
    elapsedMs,
    feedFps: fps(fed),
    receiveFps: fps(received / streams),
    // WASM 走 YUV 渲染，无法用 VideoFrame 的 drawImage 计数代替，明确返回空值。
    drawFps: mode === 'wasm' ? null : fps(drawn / streams),
    renderCalls: rendered,
    renderSyncMs: Number((to.render.ms - from.render.ms).toFixed(2)),
    feedSyncMs: Number((to.feed.ms - from.feed.ms).toFixed(2)),
    handlerSyncMs: Number((to.onmsg.ms - from.onmsg.ms).toFixed(2)),
  };
}
