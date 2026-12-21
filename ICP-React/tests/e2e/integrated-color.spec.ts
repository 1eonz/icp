/**
 * 组合播放器颜色与缩放验收。给锁定原件、组合件分别送同一张帧的克隆，
 * 逐字节比较显示画布并观察是否真的省去了原尺寸绘制。仅输出计数，不保存图像或原始帧。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { playerPath } from '../../build/player-candidate';
import { targets, verifyResource } from '../../build/runtime';

type Player = {
  mount: () => void;
  canvas: HTMLCanvasElement;
  rotationAngle: number;
  handleFrame: (frame: VideoFrame) => void;
  handleResize: (width: number, height: number) => void;
  stop: () => void;
};

/** 函数整体交给页面。原件和组合件拥有独立模块作用域，比较不依赖 React、真实设备或外部服务。 */
async function compareColors({ url, reference }: { url: string; reference: string }) {
  const rows: {
    source: string;
    format: string;
    height: number;
    angle: number;
    direct: boolean;
    differences: number;
    peak: number;
  }[] = [];
  const active: Player[] = [];
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  let observed = false;
  let direct = false;
  const surfaces = new Set<HTMLCanvasElement>();

  /** 播放器外框与 4×4 监控的单格相同。只给解码后的画面，不开启网络或音频。 */
  async function mount(path: string, cid: number) {
    const { MspPlayer } = await import(path);
    const box = document.createElement('div');
    box.style.cssText = 'width:320px;height:180px;position:relative';
    document.body.appendChild(box);
    const player: Player = new MspPlayer({
      containerBox: box,
      showControls: false,
      audioDecodedInWorker: true,
      rtpConfig: { cid },
      playerConfig: {
        mediaMode: { audio: false, video: true },
        playConfig: { decodeType: false, systemType: 'window' },
      },
    });
    active.push(player);
    player.mount();
    player.handleResize(320, 180);
    return player;
  }

  /** 逐像素生成细线、渐变、锐边和彩色块，能发现先缩放再转换色度导致的边缘偏色。 */
  function pattern(width: number, height: number, format: 'RGBX' | 'BGRX' | 'I420') {
    const size = width * height;
    const planar = format === 'I420';
    const bytes = new Uint8Array(size * (planar ? 1.5 : 4));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = y * width + x;
        const value = x < width / 2 ? 16 + ((x + y) & 1) * 219 : 16 + ((x * 3 + y) % 220);
        if (planar) {
          bytes[index] = value;
          if ((x | y) & 1) continue;
          const offset = size + (y * width) / 4 + x / 2;
          bytes[offset] = 32 + ((x * 3) % 192);
          bytes[offset + size / 4] = 32 + ((y * 7) % 192);
        } else {
          bytes[index * 4] = value;
          bytes[index * 4 + 1] = (x ^ y) & 255;
          bytes[index * 4 + 2] = ((x >>> 3) & 1) * 255;
          bytes[index * 4 + 3] = 255;
        }
      }
    }
    return new VideoFrame(bytes, { format, codedWidth: width, codedHeight: height, timestamp: 40000 });
  }

  /** 一张自包含 H.264 关键帧经浏览器真实编解码，输出的像素格式由当前设备决定。 */
  async function nativePicture(frame: VideoFrame, check: (frame: VideoFrame) => void) {
    const errors: string[] = [];
    const codec = frame.displayHeight === 1080 ? 'avc1.42E028' : 'avc1.42E01F';
    const outputs: VideoFrame[] = [];
    const decoder = new VideoDecoder({
      output: (current) => outputs.push(current),
      error: (error) => errors.push(error.name),
    });
    const encoder = new VideoEncoder({
      output: (chunk) => decoder.decode(chunk),
      error: (error) => errors.push(error.name),
    });
    try {
      decoder.configure({ codec, optimizeForLatency: true });
      encoder.configure({
        codec,
        width: frame.displayWidth,
        height: frame.displayHeight,
        bitrate: 4000000,
        framerate: 25,
        latencyMode: 'realtime',
        avc: { format: 'annexb' },
      });
      encoder.encode(frame, { keyFrame: true });
      await encoder.flush();
      await decoder.flush();
      if (errors.length || outputs.length !== 1) throw new Error('本地彩色关键帧编解码失败 ' + errors.join(','));
      check(outputs[0]!);
    } finally {
      for (const item of outputs) item.close();
      if (encoder.state !== 'closed') encoder.close();
      if (decoder.state !== 'closed') decoder.close();
    }
  }

  try {
    const original = await mount(reference, 1);
    const current = await mount(url, 2);
    // 只观察组合播放器独占的最终目标，记录送入的是 VideoFrame 还是中间画布。
    CanvasRenderingContext2D.prototype.drawImage = new Proxy(draw, {
      apply(method, target, args) {
        if (target.canvas === current.canvas) {
          observed = true;
          direct = args[0] instanceof VideoFrame;
          if (args[0] instanceof HTMLCanvasElement) surfaces.add(args[0]);
        }
        return Reflect.apply(method, target, args);
      },
    });
    /** 每次各交给两只播放器一个独立句柄，异常时也关闭尚未消费的克隆。 */
    function measure(input: VideoFrame, source: string) {
      const read = (player: Player) =>
        player.canvas.getContext('2d')!.getImageData(0, 0, player.canvas.width, player.canvas.height).data;
      for (const angle of [0, 90, 180, 270]) {
        original.rotationAngle = current.rotationAngle = angle;
        const left = input.clone();
        const right = input.clone();
        try {
          observed = false;
          original.handleFrame(left);
          current.handleFrame(right);
          if (!observed || left.displayWidth || right.displayWidth) throw new Error('未绘制或尚未关闭输入');
          const previous = read(original);
          const next = read(current);
          if (previous.length !== next.length || !previous.length) throw new Error('输出画布尺寸不同');
          let differences = 0;
          let peak = 0;
          for (let i = 0; i < previous.length; i++) {
            const difference = Math.abs(previous[i]! - next[i]!);
            if (difference) differences++;
            if (peak < difference) peak = difference;
          }
          rows.push({
            source,
            format: input.format ?? 'unknown',
            height: input.displayHeight,
            angle,
            direct,
            differences,
            peak,
          });
        } finally {
          if (left.displayWidth) left.close();
          if (right.displayWidth) right.close();
        }
      }
    }
    for (const height of [540, 720, 1080]) {
      for (const format of ['BGRX', 'RGBX', 'I420'] as const) {
        const input = pattern((height * 16) / 9, height, format);
        try {
          measure(input, 'raw');
          if (format === 'I420') await nativePicture(input, (frame) => measure(frame, 'h264'));
        } finally {
          input.close();
        }
      }
    }
  } finally {
    CanvasRenderingContext2D.prototype.drawImage = draw;
    for (const item of active) item.stop();
    document.body.replaceChildren();
  }
  return { rows, remaining: [...surfaces].filter((surface) => surface.width > 0).length };
}

if (process.env.ICP_TEST_INTEGRATED === '1')
  test('@media-sdk 非透明 RGB、原始 I420 与实际 H.264 输出逐像素对照', async ({
    page,
    browser,
    browserName,
    baseURL,
  }) => {
    test.setTimeout(90000);
    const origin = new URL(baseURL!).origin;
    await page
      .context()
      .route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
    await page.context().routeWebSocket('**/*', (socket) => socket.close());
    const host = new URL('sdk/multi/check-colors.html', baseURL).href;
    const reference = new URL('reference/' + playerPath, baseURL).href;
    const locked = targets.get(playerPath)!;
    verifyResource(locked);
    await page.route(host, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await page.route(reference, (route) =>
      route.fulfill({ body: readFileSync(locked.source), contentType: 'text/javascript' }),
    );
    await page.goto(host);
    const result = await page.evaluate(compareColors, { url: new URL(playerPath, baseURL).href, reference });
    const hash = JSON.parse(process.env.ICP_TEST_FILES!)[playerPath];
    writeFileSync(
      'dist/reports/color-' + browserName + '-' + hash.slice(0, 12) + '.json',
      JSON.stringify({ browser: browser.version(), hash, ...result }, null, 2) + '\n',
    );
    expect(result.remaining).toBe(0);
    expect(result.rows).toHaveLength(48);
    expect(result.rows.filter((row) => row.differences)).toEqual([]);
    expect(result.rows.filter((row) => row.source === 'raw' && row.direct)).toHaveLength(24);
    expect(result.rows.some((row) => row.format === 'I420' && row.direct)).toBe(false);
  });
