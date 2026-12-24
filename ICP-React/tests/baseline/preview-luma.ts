/**
 * 只测 WebGL 预览，不接触本机录像。先在同一页逐像素比较原尺寸和小窗上传，再隔页反转顺序测整墙吞吐。
 * 缺省不含收包、解码和回执。--paced 加入合成的逐路时钟与确认。两种均保留 16 格显示内存预算与读回检查。
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Browser } from '@playwright/test';
import { previewResources } from '../../build/preview-resources.ts';
import { project } from '../../build/runtime.ts';
import { monitorWall, wallResolution } from '../e2e/sdk-wall-memory.ts';
import { fullTexture, playerPath } from './full-texture.ts';
import { previewLoad } from './preview-load.ts';
import mixed from '../../mock/recordings/mixed16.json' with { type: 'json' };

type Renderer = {
  gl: WebGLRenderingContext;
  renderImg: (width: number, height: number, data: Uint8Array, fit: string) => void;
  destroy: () => void;
};
type ScreenHost = { __MSP_GLRenderer: new (canvas: HTMLCanvasElement) => Renderer };

/** 只响应播放器、合成源脚本和空白页，不启外部服务或使用现场文件。 */
async function openPage(browser: Browser, baseline: Buffer, current: Buffer) {
  const page = await browser.newPage({
    viewport: { width: Math.max(1440, tileWidth * 4), height: Math.max(900, tileHeight * 4) },
  });
  const root = 'http://127.0.0.1:49298/';
  await page.route('**/*', (route) => route.abort());
  await page.route(root, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.route(root + 'source.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '(' + previewLoad.toString() + ')();' }),
  );
  for (const [name, body] of Object.entries({ baseline, current }))
    await page.route(root + name + '.js', (route) => route.fulfill({ contentType: 'text/javascript', body }));
  await page.goto(root);
  return page;
}

/** 错位、读回全黑或 GL 丢失必须明确失败。高频随机色对非整数采样的误差比纯色更敏感。 */
async function comparePixels() {
  const host = window as unknown as ScreenHost;
  const screens: Renderer[] = [];
  let neighbor: Renderer | undefined;
  try {
    for (const name of ['baseline', 'current']) {
      await import('/' + name + '.js');
      screens.push(new host.__MSP_GLRenderer(document.body.appendChild(document.createElement('canvas'))));
    }
    // 同一版播放器再开一格，真实产生并发绘制。原尺寸对照和当前组都不能仅靠像素相同判定优化已命中。
    const small = document.body.appendChild(document.createElement('canvas'));
    small.width = small.height = 2;
    neighbor = new host.__MSP_GLRenderer(small);
    const smallFrame = new Uint8Array([78, 78, 78, 78, 128, 128]);
    let seed = 0;
    const rows = [];
    for (const [width, height, cw, ch, fit] of [
      [960, 540, 320, 180, 'contain'],
      [1280, 720, 360, 205, 'contain'],
      [1920, 1080, 432, 203, 'contain'],
      [1920, 1080, 391, 227, 'cover'],
      [1920, 1080, 480, 270, 'fill'],
      [1920, 1080, 357, 201, 'fill'],
      [640, 360, 370, 203, 'contain'],
      [2560, 1440, 400, 265, 'contain'],
    ] as const) {
      const data = new Uint8Array(width * height * 1.5);
      for (let i = 0; i < data.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[i] = seed >>> 24;
      }
      const outputs = screens.map((screen, index) => {
        const gl = screen.gl;
        gl.canvas.width = cw;
        gl.canvas.height = ch;
        if (index) neighbor?.renderImg(2, 2, smallFrame, 'fill');
        const planes: number[][] = [];
        const upload = gl.texImage2D;
        gl.texImage2D = new Proxy(upload, {
          apply(method, target, args) {
            const bytes = args[8] as Uint8Array;
            planes.push([args[3], args[4], bytes.byteOffset, Number(bytes.buffer === data.buffer)]);
            return Reflect.apply(method, target, args);
          },
        });
        try {
          screen.renderImg(width, height, data, fit);
        } finally {
          gl.texImage2D = upload;
        }
        const [, , w, h] = gl.getParameter(gl.VIEWPORT) as Int32Array;
        // 组内 640 × 360 一项未达缩放比，其余均应按照真实视口缩小。色度面仍必须借用原起点。
        const optimized = index === 1 && width !== 640;
        const y = width * height;
        const expected = [
          optimized ? [w, h, 0, 0] : [width, height, 0, 1],
          [width / 2, height / 2, y, 1],
          [width / 2, height / 2, y * 1.25, 1],
        ];
        if (JSON.stringify(planes) !== JSON.stringify(expected)) throw new Error('三平面尺寸、偏移或借用关系不符');
        const pixels = new Uint8Array(cw * ch * 4);
        // 画布没有开启 preserveDrawingBuffer，必须在同一任务内读回，不能等下一次合成。
        gl.readPixels(0, 0, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR || !pixels.some((value, i) => i % 4 === 0 && value))
          throw new Error('像素读回失败');
        return pixels;
      });
      let sum = 0;
      let max = 0;
      for (let i = 0; i < outputs[0]!.length; i++) {
        const error = Math.abs(outputs[0]![i]! - outputs[1]![i]!);
        if (i % 4 === 3 && error) throw new Error('透明通道发生变化');
        max = Math.max(max, error);
        sum += error;
      }
      const mean = sum / (cw * ch * 3);
      if (max > 3 || mean > 0.5 || (width === 640 && max > 0)) throw new Error('颜色对照超出本机观察范围');
      rows.push({ width, height, cw, ch, fit, max, mean: Number(mean.toFixed(4)) });
    }
    return rows;
  } finally {
    neighbor?.destroy();
    for (const screen of screens) screen.destroy();
  }
}

/** 缺省每轮画完 16 格，末轮同步读回。节拍组先逐格验证，再按 Worker 的单调时钟测同步提交与确认。 */
async function drawWall({
  width,
  height,
  mode,
  rates,
  tileWidth,
  tileHeight,
}: {
  width: number;
  height: number;
  mode: string;
  rates: number[];
  tileWidth: number;
  tileHeight: number;
}) {
  await import('/' + mode + '.js');
  const Screen = (window as unknown as ScreenHost).__MSP_GLRenderer;
  const all: { screen: Renderer; src: Uint8Array }[] = [];
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const total = 85;
  const spans: number[] = [];
  const times: number[] = [];
  document.body.style.cssText = 'display:grid;grid-template-columns:repeat(4,' + tileWidth + 'px);margin:0';
  /** 每个窗口的亮度互异，逐轮改变局部像素，三平面均走真实提交。 */
  function draw(round: number) {
    for (const { screen, src } of all) {
      src.fill(55 + round, 0, 90);
      screen.renderImg(width, height, src, 'contain');
    }
  }
  /** 检查各窗都拿到自己的纹理。中点不在左上角的变化带，前后两轮必须相同。 */
  function sample() {
    const colors = new Set<number>();
    const pixel = new Uint8Array(4);
    for (const { screen } of all) {
      const gl = screen.gl;
      gl.readPixels(Math.floor(tileWidth / 2), Math.floor(tileHeight / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) throw new Error('图形上下文失效');
      colors.add(pixel[0]!);
    }
    if (colors.size !== 16) throw new Error('窗口颜色重复');
    return [...colors].join(',');
  }
  /** 排序副本保留原采样顺序，按最近秩计算整墙每轮耗时分位数。 */
  function percentile(values: number[], ratio: number) {
    const ordered = values.slice().sort((a, b) => a - b);
    return Number(ordered[Math.ceil(values.length * ratio) - 1]!.toFixed(2));
  }

  /** 合成源逐路送入独占 I420，成功绘制后立即确认本序号。禁止在主线程忙时用本页定时器暂停模拟时钟。 */
  async function measurePaced() {
    const source = new Worker('/source.js');
    const drawn = all.map(() => 0);
    let timer: number | undefined;
    try {
      return await new Promise((resolve, reject) => {
        const fail = () => reject(new Error('合成时钟、回执、绘制或总数不一致'));
        timer = window.setTimeout(fail, 25000);
        source.onerror = fail;
        source.onmessage = ({ data }) => {
          if (data.result) {
            const { elapsedMs, sent, dropped, late, pending, ack95Ms } = data.result;
            const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
            if (
              pending ||
              sent.length !== 16 ||
              drawn.some((n, i) => !n || n !== sent[i] || n + dropped[i] + late[i] !== rates[i]! * 10) ||
              all.some(({ screen }) => screen.gl.isContextLost() || screen.gl.getError() !== screen.gl.NO_ERROR)
            )
              return fail();
            const fps = drawn.map((n) => Number(((n * 1000) / elapsedMs).toFixed(2)));
            resolve({
              mode,
              elapsedMs: Math.round(elapsedMs),
              drawn: sum(drawn),
              dropped: sum(dropped),
              sourceLate: sum(late),
              averageFps: Number((sum(fps) / fps.length).toFixed(2)),
              minFps: Math.min(...fps),
              draw95Ms: percentile(spans, 0.95),
              ack95Ms: Number(ack95Ms.toFixed(2)),
            });
            return;
          }
          const { id, seq } = data;
          const lane = all[id];
          if (!lane || drawn[id]! + 1 !== seq) return fail();
          const started = performance.now();
          try {
            lane.screen.renderImg(width, height, data.data, 'contain');
          } catch {
            return fail();
          }
          spans.push(performance.now() - started);
          drawn[id] = seq;
          source.postMessage({ id, seq });
        };
        const inputs = all.map((lane, i) => ({ picture: lane.src, fps: rates[i] }));
        source.postMessage(
          { inputs },
          inputs.map((item) => item.picture.buffer),
        );
      });
    } finally {
      clearTimeout(timer);
      source.terminate();
    }
  }
  try {
    for (let i = 0; i < 16; i++) {
      const canvas = document.body.appendChild(document.createElement('canvas'));
      canvas.width = tileWidth;
      canvas.height = tileHeight;
      const screen = new Screen(canvas);
      const y = width * height;
      const src = new Uint8Array(y * 1.5);
      src.fill(30 + i * 11, 0, y);
      src.fill(120, y, y * 1.25);
      src.fill(137, y * 1.25);
      all.push({ screen, src });
    }
    for (let i = 0; i < 8; i++) {
      draw(i);
      await wait(40);
    }
    draw(8);
    const colors = sample();
    await wait(100);
    if (rates.length) return await measurePaced();
    const start = performance.now();
    for (let i = 0; i < total; i++) {
      const at = performance.now();
      times.push(at);
      draw(i);
      spans.push(performance.now() - at);
      if (i !== total - 1) await wait(1);
    }
    if (sample() !== colors) throw new Error('同一窗口读回发生变化');
    const elapsed = performance.now() - start;
    return {
      mode,
      total,
      roundsPerSecond: Number(((total * 1000) / elapsed).toFixed(2)),
      p50Ms: percentile(spans, 0.5),
      p95Ms: percentile(spans, 0.95),
      gap95Ms: percentile(
        times.slice(1).map((v, i) => v - times[i]!),
        0.95,
      ),
    };
  } finally {
    for (const { screen } of all) screen.destroy();
  }
}

const engine = process.env.ICP_BROWSER || 'chrome';
if (engine !== 'chrome' && engine !== 'firefox') throw new Error('只支持 chrome 或 firefox');
const cache = resolve(project, '.cache/browsers');
if (engine === 'firefox' && !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(cache))
  process.env.PLAYWRIGHT_BROWSERS_PATH = cache;
// Playwright 在加载模块时就确定浏览器安装路径。先选本工程缓存，再加载启动器。
const { chromium, firefox } = await import('@playwright/test');
const size = wallResolution(process.env.ICP_SDK_WALL_HEIGHT || '540');
// 允许另测非整数缩放，避免把 960 缩到 320 的整数特例外推到全部窗口。每次保持两组实际视口相同。
const tileWidth = Number(process.env.ICP_PREVIEW_WIDTH || '320');
if (!Number.isInteger(tileWidth) || tileWidth < 160 || tileWidth > 480)
  throw new Error('ICP_PREVIEW_WIDTH 需要 160 到 480 之间的整数像素');
const tileHeight = Math.round((tileWidth * 9) / 16);
if (process.argv.length > 3 || (process.argv.length === 3 && process.argv[2] !== '--paced'))
  throw new Error('本测试只支持可选参数 --paced');
// 只复用时标段密度，整路造帧率取整至 20 或 25。画面、时相和突发分片都不等价于原录像。
const rates =
  process.argv[2] === '--paced' ? mixed.map((row) => Math.round(((row.timestamps - 1) * 1000) / row.durationMs)) : [];
const sdk = await previewResources('player');
const baseline = fullTexture(sdk);
const browser = engine === 'chrome' ? await chromium.launch({ channel: 'chrome' }) : await firefox.launch();
try {
  console.log(engine, browser.version(), size, { tileWidth, tileHeight }, rates.length ? rates : '无节拍上限');
  const order =
    engine === 'chrome'
      ? ['baseline', 'current', 'current', 'baseline']
      : ['current', 'baseline', 'baseline', 'current'];
  for (const mode of ['pixels', ...order]) {
    const page = await openPage(browser, baseline, sdk.get(playerPath)!);
    // Chrome 和 Firefox 回收上一页的图形内存可能晚于 close 返回。仅重读启动计数器，不改变准入和运行底线。
    const monitor = () => monitorWall(size.height, () => void page.close().catch(() => undefined));
    let guard = monitor();
    try {
      let reason = await guard.begin();
      for (let retry = 0; reason && retry < 6; retry++) {
        guard.dispose();
        await page.waitForTimeout(2500);
        guard = monitor();
        reason = await guard.begin();
      }
      // 只有完成且未触发保护的组才能输出测量值。运行时内存保护会由 Node 主动关闭页面，
      // 需要区分这一类中止与实际的绘制断言失败，不能将未测到的组计为零帧。
      if (!reason) {
        if (mode === 'pixels') {
          const pixels = await page.evaluate(comparePixels);
          if (!guard.summary().reason) console.table(pixels);
        } else {
          const result = await page.evaluate(drawWall, { ...size, mode, rates, tileWidth, tileHeight });
          if (!guard.summary().reason) console.log(result);
        }
      }
    } catch (error) {
      if (!guard.summary().reason) throw error;
    } finally {
      guard.dispose();
      await page.close();
    }
    const summary = guard.summary();
    if (summary.reason) {
      console.error('独立小窗对照未完成', mode, summary.reason, summary.samples.at(-1));
      process.exitCode = 2;
      break;
    }
  }
} finally {
  await browser.close();
}
