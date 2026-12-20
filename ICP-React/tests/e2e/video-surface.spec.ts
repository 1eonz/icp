/**
 * 同一个文档中的 16 个真实 .090 播放器，只送合成 VideoFrame，不创建网络和采集设备。
 * 同帧、同目标尺寸逐像素对照旧版缩放，另查旋转、直绘和同号停止。此用例不计 RTP 或解码吞吐。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { playerPath } from '../../build/player-candidate';
import { verifyResource, targets } from '../../build/runtime';

type Player = {
  mount: () => void;
  canvas: HTMLCanvasElement;
  rotationAngle: number;
  handleFrame: (frame: VideoFrame, close?: boolean) => void;
  handleResize: (width: number, height: number) => void;
  stop: () => void;
};

/** 原播放器和候选在不同的模块作用域加载，两边收到同一引用的独立克隆。 */
async function compare({ path, original }: { path: string; original: string }) {
  type Module = { MspPlayer: new (config: object) => Player };
  const before = (await import(original)) as Module;
  const after = (await import(path)) as Module;
  const boxes: HTMLElement[] = [];
  const stage = new Set<HTMLCanvasElement>();
  const originals = new Map<HTMLCanvasElement, HTMLCanvasElement>();
  const oldDraw = CanvasRenderingContext2D.prototype.drawImage;
  let observing = false;
  let different = 0;
  let comparisons = 0;
  let released = 0;
  const colors = new Set<string>();

  /** 仅统计最终画布本次实际读取的中间表面。测试持有表面直到确认尺寸归零，防止 GC 掩盖泄漏。 */
  CanvasRenderingContext2D.prototype.drawImage = new Proxy(oldDraw, {
    apply(method, target, args) {
      if (args[0] instanceof HTMLCanvasElement) {
        if (observing) stage.add(args[0]);
        else originals.set(target.canvas, args[0]);
      }
      return Reflect.apply(method, target, args);
    },
  });
  const active = new Set<Player>();
  function open(module: Module, cid: number) {
    const box = document.createElement('div');
    box.style.cssText = 'width:160px;height:90px';
    boxes.push(box);
    document.body.appendChild(box);
    const player = new module.MspPlayer({
      containerBox: box,
      showControls: false,
      audioDecodedInWorker: true,
      rtpConfig: { cid },
      playerConfig: {
        mediaMode: { audio: false, video: true },
        playConfig: { decodeType: false, systemType: 'window' },
      },
    });
    active.add(player);
    player.mount();
    player.handleResize(160, 90);
    return player;
  }
  function stop(player: Player) {
    active.delete(player);
    player.stop();
  }

  /** 每个窗口使用独立底色和偏心图形。透明输入只画图形，检查上一位的底色是否泄漏。 */
  function measure(control: Player, player: Player, lane: number, rotation: number, transparent = false, width = 640) {
    const source = document.createElement('canvas');
    source.width = width;
    source.height = (width * 9) / 16;
    const paint = source.getContext('2d')!;
    paint.fillStyle = 'rgb(' + (lane * 13 + 20) + ',110,44)';
    if (!transparent) paint.fillRect(0, 0, source.width, source.height);
    paint.fillStyle = '#e34782';
    paint.fillRect(40 + lane * 7, 50, 88, 112);
    const frame = new VideoFrame(source, { timestamp: lane * 40000 });
    const copy = frame.clone();
    try {
      player.rotationAngle = control.rotationAngle = rotation;
      control.handleFrame(frame);
      observing = true;
      player.handleFrame(copy);
      observing = false;
      if (!frame.displayWidth && !copy.displayWidth) released++;
      const pixels = (item: Player) =>
        item.canvas.getContext('2d')!.getImageData(0, 0, item.canvas.width, item.canvas.height).data;
      const a = pixels(control);
      const b = pixels(player);
      if (a.length !== b.length || !b.length) throw new Error('画布尺寸错误');
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) different++;
      if (rotation === 0 && !transparent) colors.add(b.slice(0, 3).join(','));
      comparisons++;
    } finally {
      observing = false;
      frame.close();
      copy.close();
      source.width = 0;
    }
  }
  try {
    // 旋转和黑边使用上次绘制的画面及 _clearKey。每路对照必须经历相同的尺寸和前帧，
    // 否则重复使用一个对照播放器时，边缘混合到的是其它路的像素。
    const controls = Array.from({ length: 16 }, (_, index) => open(before, 1 + index));
    const players = Array.from({ length: 16 }, (_, index) => open(after, 101 + index));
    players.forEach((player, lane) => measure(controls[lane]!, player, lane, 0));
    // 同宽赋值会清空画布并重置 2D 状态。只在首轮与下一轮之间执行一次，不把它算成真实显卡掉线。
    // 同步重置对应的原件中间画布，避免读取到不同的旧像素。Firefox 可能没有原生质量属性，单列是否支持。
    const shared = Array.from(stage)[0]!;
    const originalStage = originals.get(controls[0]!.canvas)!;
    const sharedContext = shared.getContext('2d')!;
    const controlContext = originalStage.getContext('2d')!;
    const supported = 'imageSmoothingQuality' in CanvasRenderingContext2D.prototype;
    const beforeReset = sharedContext.imageSmoothingQuality;
    shared.width = originalStage.width = 640;
    const reset = sharedContext.imageSmoothingQuality;
    measure(controls[0]!, players[0]!, 0, 0);
    const quality = {
      supported,
      beforeReset,
      reset,
      original: controlContext.imageSmoothingQuality,
      resumed: sharedContext.imageSmoothingQuality,
      smooth: sharedContext.imageSmoothingEnabled,
    };
    // 单独开一格接收第一张透明输入。原件的中间画布从空白开始，候选刚画过第 16 路实色底图。
    const overlay = open(after, 117);
    const blank = open(before, 17);
    measure(blank, overlay, 0, 0, true);
    stop(overlay);
    stop(blank);
    players.forEach((player, lane) => measure(controls[lane]!, player, lane, 90));
    const concurrent = stage.size;
    const control = controls[0]!;
    for (const player of controls.slice(1)) stop(player);
    for (const player of players.slice(1)) stop(player);
    const last = players[0]!;
    const beforeLast = Array.from(stage).filter((canvas) => canvas.width > 0).length;
    // 保持显示大小不变，原地切换输入分辨率，旧尺寸的最后一位使用者应立即归还旧表面。
    measure(control, last, 0, 0, false, 1280);
    const resized = Array.from(stage, (canvas) => canvas.width).filter(Boolean);
    control.handleResize(640, 360);
    last.handleResize(640, 360);
    measure(control, last, 0, 0);
    const direct = Array.from(stage).filter((canvas) => canvas.width > 0).length;
    last.handleResize(160, 90);
    control.handleResize(160, 90);
    measure(control, last, 2, 0);
    stop(last);
    const remaining = Array.from(stage).filter((canvas) => canvas.width > 0).length;
    return {
      concurrent,
      beforeLast,
      resized,
      direct,
      remaining,
      different,
      comparisons,
      released,
      colors: colors.size,
      quality,
    };
  } finally {
    CanvasRenderingContext2D.prototype.drawImage = oldDraw;
    for (const player of active) stop(player);
    for (const box of boxes) box.remove();
  }
}

if (process.env.ICP_TEST_SURFACE === '1')
  test('@media-bridge 十六个播放器复用缩放表面且逐帧像素一致', async ({ page, baseURL, browserName }) => {
    const origin = new URL(baseURL!).origin;
    await page
      .context()
      .route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
    await page.context().routeWebSocket('**/*', (socket) => socket.close());
    const locked = targets.get(playerPath)!;
    verifyResource(locked);
    const original = new URL('control/' + playerPath, baseURL!).href;
    await page.route(original, (route) =>
      route.fulfill({ body: readFileSync(locked.source), contentType: 'text/javascript' }),
    );
    await page.goto(baseURL!);
    const result = await page.evaluate(compare, { path: new URL(playerPath, baseURL!).href, original });
    writeFileSync('dist/reports/surface-' + browserName + '.json', JSON.stringify(result, null, 2) + '\n');
    const { quality, ...rendering } = result;
    expect(quality.beforeReset).toBe('high');
    if (quality.supported) expect(quality.reset).toBe('low');
    expect(quality.original).toBe('high');
    expect(quality.resumed).toBe(quality.original);
    expect(quality.smooth).toBe(true);
    expect(rendering).toEqual({
      concurrent: 1,
      beforeLast: 1,
      resized: [1280],
      direct: 0,
      remaining: 0,
      different: 0,
      comparisons: 37,
      released: 37,
      colors: 16,
    });
  });
