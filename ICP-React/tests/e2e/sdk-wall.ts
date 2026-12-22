/**
 * 独立 SDK 的 16 路显示开销对照。只测播放器收到已解码画面之后的主线程路径，绕开 RTP 与解码器。
 * 固定 16 个容器、16 份不同亮度的原生 I420。每轮新建帧句柄，同步交给实际 MspPlayer。
 * 帧间隔包含计时器漂移与页面调度，drawImage 的返回不保证显示器已经扫描输出。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, type Browser, type Page } from '@playwright/test';
import { installPageDecoderProbe, type DecoderProbeWindow } from './page-decoder-probe.ts';
import { wallTiming, type WallBatch } from './sdk-wall-timing.ts';
import { monitorWall, type wallResolution } from './sdk-wall-memory.ts';

/** 原播放器和候选各自运行在空白文档，避免其它 JS、日志或混用模块影响中间画布计数。 */
async function exerciseWall({
  url,
  periodMs,
  width,
  height,
}: {
  url: string;
  periodMs: number;
  width: number;
  height: number;
}) {
  type Player = {
    mount: () => void;
    handleResize: (width: number, height: number) => void;
    handleFrame: (frame: VideoFrame) => void;
    canvas: HTMLCanvasElement;
    stop: () => void;
  };
  const { MspPlayer } = await import(url);
  const players: Player[] = [];
  const inputs: VideoFrame[] = [];
  const stage = new Set<HTMLCanvasElement>();
  const visible = new Set<HTMLCanvasElement>();
  const draws = new Map<HTMLCanvasElement, number>();
  // 每次渲染机会只记一个单调时钟值。它能发现页面长时间得不到调度，不能证明合成器已把每批画面送到屏幕。
  let animation = 0;
  let previous = 0;
  const ticks = { count: 0, maxGapMs: 0, stalls: 0 };
  const tick = () => {
    const now = performance.now();
    const interval = now - previous;
    ticks.count++;
    ticks.maxGapMs = Math.max(ticks.maxGapMs, interval);
    if (interval >= 500) ticks.stalls++;
    previous = now;
    animation = requestAnimationFrame(tick);
  };
  // 记录受影响的画布，区分目标丢失、中间表面丢失与同色输出。只在事件触发和取样时读取状态。
  const lost = { visible: 0, stage: 0, restored: 0 };
  const observe = (canvas: HTMLCanvasElement, kind: 'visible' | 'stage') => {
    canvas.addEventListener('contextlost', () => lost[kind]++);
    canvas.addEventListener('contextrestored', () => lost.restored++);
  };
  // 只在离线测试供帧期间观察三个同步调用。不会为测量再读像素或修改绘制路径。
  // drawImage 的耗时包含浏览器可能插入的等待，不能据此断言 GPU 实际执行时长。
  const drawImage = CanvasRenderingContext2D.prototype.drawImage;
  const readImage = CanvasRenderingContext2D.prototype.getImageData;
  const parts = { source: [] as number[], target: [] as number[], readback: [] as number[] };
  let feeding = false;
  /** 在供帧结束后再排序。Chrome 和 Firefox 的高精度时钟分辨率不同，短调用可能被记录为零。 */
  function summarize(times: number[]) {
    const count = times.length;
    if (!count) return { count, totalMs: 0, p95Ms: 0, maxMs: 0 };
    times.sort((a, b) => a - b);
    const totalMs = times.reduce((sum, time) => sum + time, 0);
    return { count, totalMs, p95Ms: times[Math.ceil(count * 0.95) - 1]!, maxMs: times[count - 1]! };
  }
  CanvasRenderingContext2D.prototype.getImageData = new Proxy(readImage, {
    apply(original, target, args) {
      if (!feeding || !visible.has(target.canvas)) return Reflect.apply(original, target, args);
      const begin = performance.now();
      try {
        return Reflect.apply(original, target, args);
      } finally {
        parts.readback.push(performance.now() - begin);
      }
    },
  });
  /** 记录最终画布实际读取过的中间画布数量。测试保留引用至停止后，单独检查是否显式归零。 */
  CanvasRenderingContext2D.prototype.drawImage = new Proxy(drawImage, {
    apply(original, target, args) {
      const begin = feeding ? performance.now() : 0;
      const done = Reflect.apply(original, target, args);
      const destination = visible.has(target.canvas);
      if (feeding) {
        const times = destination ? parts.target : parts.source;
        times.push(performance.now() - begin);
      }
      if (destination) {
        if (args[0] instanceof HTMLCanvasElement && !stage.has(args[0])) {
          stage.add(args[0]);
          observe(args[0], 'stage');
        }
        draws.set(target.canvas, (draws.get(target.canvas) ?? 0) + 1);
      }
      return done;
    },
  });
  document.body.style.cssText = 'margin:0;display:grid;grid-template-columns:repeat(4,320px);';
  try {
    for (let i = 0; i < 16; i++) {
      const box = document.createElement('div');
      box.style.cssText = 'width:320px;height:180px;position:relative';
      document.body.appendChild(box);
      const item: Player = new MspPlayer({
        containerBox: box,
        showControls: false,
        audioDecodedInWorker: true,
        rtpConfig: { cid: 101 + i },
        playerConfig: {
          mediaMode: { audio: false, video: true },
          playConfig: { decodeType: false, systemType: 'window' },
        },
      });
      players.push(item);
      item.mount();
      item.handleResize(320, 180);
      visible.add(item.canvas);
      observe(item.canvas, 'visible');
      const data = new Uint8Array(width * height * 1.5).fill(128);
      data.fill(32 + i * 12, 0, width * height);
      inputs.push(
        new VideoFrame(data, { format: 'I420', codedWidth: width, codedHeight: height, timestamp: i * 40000 }),
      );
    }
    let closed = 0;
    // 每批只留下三个数，浏览器内不做排序、读回整屏或按帧写日志。旧测试的供帧节拍保持不变。
    const batches: WallBatch[] = [];
    const start = performance.now();
    let due = start;
    previous = start;
    animation = requestAnimationFrame(tick);
    // 按单调钟每 40 ms 请求一轮。忙时不补发积压，记录实际吞吐，不能把目标速率写成实测值。
    feeding = true;
    while (performance.now() - start < 10000) {
      const now = performance.now();
      for (const [i, player] of players.entries()) {
        const frame = inputs[i]!.clone();
        player.handleFrame(frame);
        if (frame.displayWidth === 0) closed++;
        else frame.close();
      }
      const end = performance.now();
      due = Math.max(end, due + periodMs);
      batches.push({ startMs: now - start, workMs: end - now, requestedMs: due - end });
      await new Promise((done) => setTimeout(done, due - end));
    }
    feeding = false;
    const elapsedMs = performance.now() - start;
    cancelAnimationFrame(animation);
    const lastTickMs = start + elapsedMs - previous;
    // 最后等待一次计时器也可能跨越设备恢复窗口。另记尾批和读回耗时，既有间隔统计口径不变。
    const last = batches.at(-1)!;
    const tail = { workMs: last.workMs, requestedMs: last.requestedMs, waitMs: elapsedMs - last.startMs - last.workMs };
    const readStart = performance.now();
    // 读回可能阻塞到此前的提交完成。逐格记录等待，区分首格总等候和每路都慢，读过的像素不参与后续绘制。
    const checks = players.map(({ canvas }, index) => {
      const context = canvas.getContext('2d')!;
      const begin = performance.now();
      const rgba = Array.from(context.getImageData(80, 80, 1, 1).data);
      return {
        lane: index + 1,
        readMs: performance.now() - begin,
        width: canvas.width,
        height: canvas.height,
        rgba,
        lost: context.isContextLost?.() ?? null,
      };
    });
    const levels = checks.map((row) => row.rgba[0]);
    const sample = {
      checks,
      readMs: performance.now() - readStart,
      lost,
      stageLost: Array.from(stage).filter((canvas) => canvas.getContext('2d')?.isContextLost?.()).length,
    };
    // contextlost 事件可能排在同步读回之后。额外给事件循环一次机会，独立于 10 秒供帧和读回计时。
    await new Promise((done) => setTimeout(done, 0));
    const count = batches.length;
    const surfaces = Array.from(stage);
    const pixels = surfaces.reduce((sum, canvas) => sum + canvas.width * canvas.height, 0);
    for (const player of players.splice(0)) player.stop();
    return {
      count,
      elapsedMs,
      perLaneFps: (count * 1000) / elapsedMs,
      syncCalls: {
        source: summarize(parts.source),
        target: summarize(parts.target),
        readback: summarize(parts.readback),
      },
      batches,
      lanes: draws.size,
      slowest: Math.min(...draws.values()),
      levels,
      tail,
      tick: { ...ticks, lastTickMs },
      sample,
      closed,
      surfaces: surfaces.length,
      pixels,
      explicitRelease: surfaces.filter((canvas) => !canvas.width).length,
    };
  } finally {
    cancelAnimationFrame(animation);
    CanvasRenderingContext2D.prototype.drawImage = drawImage;
    CanvasRenderingContext2D.prototype.getImageData = readImage;
    for (const player of players) player.stop();
    for (const input of inputs) input.close();
    document.body.replaceChildren();
  }
}

/** 同一实验可从常规测试服务器和单独低开销进程进入。两边共用负载、内存门槛和逐路断言，报告分开。 */
interface DisplayOptions {
  page: Page;
  browser: Browser;
  browserName: string;
  baseURL: string;
  playerPath: string;
  hash: string;
  label: 'integrated' | 'candidate' | 'per-player' | 'original' | 'camera' | 'page' | 'page64';
  directory: string;
  resolution: ReturnType<typeof wallResolution>;
}

/** 返回空串表示已完成所有断言，非空串只代表资源保护未完成。脚本错误或像素回归直接抛错。 */
export async function measureDisplay({
  page,
  browser,
  browserName,
  baseURL,
  playerPath,
  hash,
  label,
  directory,
  resolution,
}: DisplayOptions) {
  const original = label === 'original';
  const noSurface = label === 'per-player';
  const suffix = resolution.height === 1080 ? '' : '-' + resolution.height;
  const path = directory + '/sdk-wall-' + browserName + '-' + label + suffix;
  const info = { at: new Date().toISOString(), browser: browser.version(), hash, resolution, label };
  mkdirSync(directory, { recursive: true });
  // 只允许本机测试站点。独立播放器无需登录、远端媒体或日志服务。
  const origin = new URL(baseURL).origin;
  await page
    .context()
    .route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
  await page.context().routeWebSocket('**/*', (socket) => socket.close());
  await page.route('**/sdk/multi/wall.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  );
  await page.addInitScript(installPageDecoderProbe);
  await page.goto(new URL('sdk/multi/wall.html', baseURL).href);
  // 与原 25 fps 目标对照，统一由本处定义 40 ms，以免统计预算和发帧器的周期分叉。
  const periodMs = 40;
  const memory = monitorWall(resolution.height, () => void page.close().catch(() => {}));
  let response: Awaited<ReturnType<typeof exerciseWall>>;
  try {
    const reason = await memory.begin();
    if (reason) throw new Error(reason);
    response = await page.evaluate(exerciseWall, {
      url: new URL(playerPath, baseURL).href,
      periodMs,
      ...resolution,
    });
    if (memory.summary().reason) throw new Error('内存保护触发');
  } catch (error) {
    // 保护触发属于未完成。保留上一份成功报告，另存本次时间与摘要，不把主动关页记为播放器崩溃。
    const status = memory.summary();
    const incomplete = { ...info, memory: status, completed: false };
    writeFileSync(path + '-incomplete.json', JSON.stringify(incomplete, null, 2) + '\n');
    if (status.reason) {
      console.log('独立显示未完成', status.reason, status.samples.at(-1));
      return status.reason;
    }
    throw error;
  } finally {
    memory.dispose();
  }
  const { batches, ...drawing } = response;
  const result = { ...drawing, ...wallTiming(batches, periodMs) };
  const pageDecoders = await page.evaluate(() => (window as unknown as DecoderProbeWindow).pageDecoders);
  const report = { ...info, memory: memory.summary(), pageDecoders, ...result };
  // 先写完整现场，再核对颜色和句柄。失败时也要保留逐格 RGBA 与最后一批的等待数据。
  writeFileSync(path + '.json', JSON.stringify(report, null, 2) + '\n');
  console.log('仅显示时页端解码器', JSON.stringify(pageDecoders), '读回毫秒', result.sample.readMs);
  expect(pageDecoders.decoded).toBe(0);
  // 每个原播放器各配置一份闲置解码器，候选只对已由 Worker 解码的分支免去这一步。
  const expected = original ? 16 : 0;
  expect(pageDecoders).toEqual({ created: expected, configured: expected, decoded: 0, closed: expected });
  expect(result.lanes).toBe(16);
  expect(result.afterFirst.samples).toBeGreaterThan(0);
  expect(result.afterFirst.samples).toBe(result.count - 2);
  expect(result.timeline).toHaveLength(result.count - 1);
  for (const batch of result.timeline) {
    expect(batch.waitMs).toBeCloseTo(batch.requestedMs + batch.lateMs - batch.earlyMs, 4);
    expect(batch.requestedMs).toBeGreaterThanOrEqual(0);
  }
  expect(result.worst.workMs + result.worst.waitMs).toBeCloseTo(result.gap, 4);
  expect(result.afterFirst.maxGapMs).toBeLessThanOrEqual(result.gap);
  expect(result.slowest).toBe(result.count);
  expect(result.closed).toBe(16 * result.count);
  // 即使最后读回颜色正常，也不能让一次已经恢复的上下文丢失混入基准通过组。
  expect(result.sample.lost).toEqual({ visible: 0, stage: 0, restored: 0 });
  expect(result.sample.stageLost).toBe(0);
  expect(new Set(result.levels).size).toBe(16);
  expect(result.levels).toEqual([...result.levels].sort((left, right) => left! - right!));
  for (const row of result.sample.checks) {
    expect(row.readMs).toBeGreaterThanOrEqual(0);
    expect(row.rgba[3]).toBe(255);
    expect(row.lost).not.toBe(true);
  }
  // 正好两倍缩放走单次绘制。不能把 360p 的零中间画布当作 1080p 共享池的成果。
  const needsStage = resolution.height > 360;
  // 每路灰度各异，每张输入都应独立绘制。共享中间画布只复用存储，不能跳过任何一路的转换。
  expect(result.syncCalls.target.count).toBe(16 * result.count);
  expect(result.syncCalls.source.count).toBe(needsStage ? 16 * result.count : 0);
  for (const part of Object.values(result.syncCalls)) {
    expect(part.p95Ms).toBeGreaterThanOrEqual(0);
    expect(part.maxMs).toBeGreaterThanOrEqual(part.p95Ms);
  }
  expect(result.surfaces).toBe(needsStage ? (original || noSurface ? 16 : 1) : 0);
  expect(result.pixels).toBe(result.surfaces * resolution.width * resolution.height);
  // 即使回退为每路一张临时画布，也应在停止时归还全部 16 份像素。
  expect(result.explicitRelease).toBe(original ? 0 : result.surfaces);
  return '';
}
