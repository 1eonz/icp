/**
 * 独立 SDK 的 16 路显示开销对照。只测播放器收到已解码画面之后的主线程路径，绕开 RTP 与解码器。
 * 固定 16 个容器、16 份不同亮度的原生 I420。每轮新建帧句柄，同步交给实际 MspPlayer。
 * 帧间隔包含计时器漂移与页面调度，drawImage 的返回不保证显示器已经扫描输出。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { playerBaseline, playerPath } from '../../build/player-candidate';
import { installPageDecoderProbe, type DecoderProbeWindow } from './page-decoder-probe';

/** 原播放器和候选各自运行在空白文档，避免其它 JS、日志或混用模块影响中间画布计数。 */
async function exerciseWall(url: string) {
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
  const drawImage = CanvasRenderingContext2D.prototype.drawImage;
  /** 记录最终画布实际读取过的中间画布数量。测试保留引用至停止后，单独检查是否显式归零。 */
  CanvasRenderingContext2D.prototype.drawImage = new Proxy(drawImage, {
    apply(original, target, args) {
      const done = Reflect.apply(original, target, args);
      if (visible.has(target.canvas)) {
        if (args[0] instanceof HTMLCanvasElement) stage.add(args[0]);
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
      const data = new Uint8Array(3110400).fill(128);
      data.fill(32 + i * 12, 0, 1920 * 1080);
      inputs.push(new VideoFrame(data, { format: 'I420', codedWidth: 1920, codedHeight: 1080, timestamp: i * 40000 }));
    }
    let closed = 0;
    const costs: number[] = [];
    // 首批可能触发画布初始化。保留全程最大值，再单列首批之后的间隔与唤醒超时，便于定位慢批次。
    const gaps: number[] = [];
    const late: number[] = [];
    let worst = { batch: 0, workMs: 0, waitMs: 0, lateMs: 0 };
    const start = performance.now();
    let due = start;
    let gap = 0;
    let previous = start;
    // 按单调钟每 40 ms 请求一轮。忙时不补发积压，记录实际吞吐，不能把目标速率写成实测值。
    while (performance.now() - start < 10000) {
      const now = performance.now();
      if (costs.length) {
        const interval = now - previous;
        const overrun = Math.max(0, now - due);
        const workMs = costs[costs.length - 1]!;
        if (interval > gap) {
          gap = interval;
          worst = { batch: costs.length, workMs, waitMs: interval - workMs, lateMs: overrun };
        }
        // 第 1 批完成至第 2 批启动的间隔仍计入全程最大值。这里从第 2 批启动之后开始统计。
        if (costs.length > 1) {
          gaps.push(interval);
          late.push(overrun);
        }
      }
      previous = now;
      for (const [i, player] of players.entries()) {
        const frame = inputs[i]!.clone();
        player.handleFrame(frame);
        if (frame.displayWidth === 0) closed++;
        else frame.close();
      }
      const end = performance.now();
      costs.push(end - now);
      due = Math.max(end, due + 40);
      await new Promise((done) => setTimeout(done, due - end));
    }
    const elapsedMs = performance.now() - start;
    const levels = players.map(({ canvas }) => canvas.getContext('2d')!.getImageData(80, 80, 1, 1).data[0]);
    const count = costs.length;
    /** 按样本数向上取整，计时只保留数字，不把画布或帧引入报告。 */
    function p95(values: number[]) {
      values.sort((a, b) => a - b);
      return values[Math.ceil(values.length * 0.95) - 1];
    }
    const firstBatchMs = costs[0];
    const p95GapMs = p95(gaps);
    const surfaces = Array.from(stage);
    const pixels = surfaces.reduce((sum, canvas) => sum + canvas.width * canvas.height, 0);
    for (const player of players.splice(0)) player.stop();
    return {
      count,
      elapsedMs,
      perLaneFps: (count * 1000) / elapsedMs,
      gap,
      firstBatchMs,
      worst,
      p95BatchMs: p95(costs),
      afterFirst: {
        samples: gaps.length,
        p95GapMs,
        maxGapMs: gaps.at(-1),
        p95LateMs: p95(late),
        stalls: gaps.filter((value) => value >= 500).length,
      },
      lanes: draws.size,
      slowest: Math.min(...draws.values()),
      levels,
      closed,
      surfaces: surfaces.length,
      pixels,
      explicitRelease: surfaces.filter((canvas) => !canvas.width).length,
    };
  } finally {
    CanvasRenderingContext2D.prototype.drawImage = drawImage;
    for (const player of players) player.stop();
    for (const input of inputs) input.close();
    document.body.replaceChildren();
  }
}

test('@media-sdk 16 个播放器各自绘制 1080p 合成输入并停止', async ({ page, browser, browserName, baseURL }) => {
  const hash = JSON.parse(process.env.ICP_TEST_FILES!)[playerPath];
  const original = hash === playerBaseline;
  // 单项退回只改变中间画布的持有方式，记录为第三组，不能覆盖完整候选和原件的显示开销。
  const noSurface = process.env.ICP_SDK_NO_SURFACE === '1';
  const label = original ? 'original' : noSurface ? 'per-player' : 'candidate';
  // 只允许本机测试站点。独立播放器无需登录、远端媒体或日志服务。
  const origin = new URL(baseURL!).origin;
  await page
    .context()
    .route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
  await page.context().routeWebSocket('**/*', (socket) => socket.close());
  await page.route('**/sdk/multi/wall.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  );
  await page.addInitScript(installPageDecoderProbe);
  await page.goto('sdk/multi/wall.html');
  const result = await page.evaluate(exerciseWall, new URL(playerPath, baseURL!).href);
  const pageDecoders = await page.evaluate(() => (window as unknown as DecoderProbeWindow).pageDecoders);
  const report = { browser: browser.version(), hash, pageDecoders, ...result };
  console.log('仅显示时页端解码器', JSON.stringify(pageDecoders));
  expect(pageDecoders.decoded).toBe(0);
  // 每个原播放器各配置一份闲置解码器，候选只对已由 Worker 解码的分支免去这一步。
  const expected = original ? 16 : 0;
  expect(pageDecoders).toEqual({ created: expected, configured: expected, decoded: 0, closed: expected });
  // 单独构建 SDK 后可直接运行，不依赖工作台或其它套件事先生成报告目录。
  mkdirSync('dist/reports', { recursive: true });
  writeFileSync('dist/reports/sdk-wall-' + browserName + '-' + label + '.json', JSON.stringify(report, null, 2) + '\n');
  expect(result.lanes).toBe(16);
  expect(result.afterFirst.samples).toBeGreaterThan(0);
  expect(result.afterFirst.samples).toBe(result.count - 2);
  expect(result.worst.workMs + result.worst.waitMs).toBeCloseTo(result.gap, 4);
  expect(result.afterFirst.maxGapMs).toBeLessThanOrEqual(result.gap);
  expect(result.slowest).toBe(result.count);
  expect(result.closed).toBe(16 * result.count);
  expect(new Set(result.levels).size).toBe(16);
  expect(result.surfaces).toBe(original || noSurface ? 16 : 1);
  expect(result.pixels).toBe(result.surfaces * 1920 * 1080);
  // 即使回退为每路一张临时画布，也应在停止时归还全部 16 份像素。
  expect(result.explicitRelease).toBe(original ? 0 : result.surfaces);
});
