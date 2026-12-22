/**
 * 组合版和锁定原件共用十六路 WebCodecs 验收。每次仅使用同一份清单内的 webcodecs.js 与 msp-plugin.js，
 * 十六份合成 H.264、十六个独立 VideoDecoder 和十六个播放器。这里刻意不创建十六份 WASM 堆或网络，
 * 不等同于 32 GB 现场的完整 RTP、采集及解码压力测试。全部输入只在本机页面内存中存活。
 * 仅诊断时允许省略绘制，定位浏览器解码输出阶段的上限。报告单独命名，不进入正式显示验收。
 */
import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { playerBaseline, playerPath } from '../../build/player-candidate';
import { describeQueueOverflow, type QueueOverflow } from '../../build/integrated/decode-queue';
import { monitorWall } from './sdk-wall-memory';

interface Decoder {
  decoder: VideoDecoder | null;
  init(pt: number, system: string, output: (frame: VideoFrame) => void): Promise<boolean>;
  decode(payload: Uint8Array, time: number, key: boolean): void;
  getDecodeType(): string;
  getDecodeQueueSize(): number;
  flush(): Promise<void>;
  close(): Promise<void>;
}
interface Player {
  canvas: HTMLCanvasElement;
  mount(): void;
  handleResize(width: number, height: number): void;
  handleFrame(frame: VideoFrame, close: boolean): void;
  stop(): void;
}

interface DecodeTrial {
  base: string;
  height: number;
  outputOnly: boolean;
}

/** 在同一个本地文档顺序准备不同底色、带移动色块的短片。一次只占一个编码器，计时不含冷启动与制片。 */
async function exerciseDecoders({ base, height, outputOnly }: DecodeTrial) {
  const { default: Adapter } = (await import(base + 'worker/webcodecs.js')) as {
    default: new (settings: object) => Decoder;
  };
  const { MspPlayer } = (await import(base + 'msp-plugin.js')) as { MspPlayer: new (settings: object) => Player };
  // 三档均保留 16:9 画幅与相同的相对运动，画面取样位置也因此无需随分辨率漂移。
  const scale = height / 360;
  const width = 640 * scale,
    fps = 25,
    count = 16,
    framesPerClip = 25;
  const cadenceMs = 1000 / fps;
  const clips: { key: boolean; payload: Uint8Array }[][] = [];
  const errors: string[] = [];
  const config: VideoEncoderConfig = {
    codec: 'avc1.42E01F',
    width,
    height,
    framerate: fps,
    bitrate: 480000 * scale * scale,
    latencyMode: 'realtime',
    avc: { format: 'annexb' },
  };
  if (typeof VideoEncoder === 'undefined' || !(await VideoEncoder.isConfigSupported(config)).supported)
    throw new Error('本机未提供合成短片所需的 H.264 编码器');
  for (let lane = 0; lane < count; lane++) {
    const clip: (typeof clips)[number] = [];
    clips.push(clip);
    const encoder = new VideoEncoder({
      output(chunk) {
        const payload = new Uint8Array(chunk.byteLength);
        chunk.copyTo(payload);
        clip.push({ key: chunk.type === 'key', payload });
      },
      error(error) {
        errors.push(error.name);
      },
    });
    const picture = new Uint8Array(width * height * 1.5).fill(128);
    try {
      encoder.configure(config);
      for (let index = 0; index < framesPerClip; index++) {
        picture.fill(28 + lane * 12, 0, width * height);
        // 底色与移动块位于不同区域，末帧分别检查身份及画面确实更新过。
        for (let y = 96 * scale; y < 192 * scale; y++) {
          const start = y * width + index * 20 * scale;
          picture.fill(224, start, start + 80 * scale);
        }
        const input = new VideoFrame(picture, {
          format: 'I420',
          codedWidth: width,
          codedHeight: height,
          timestamp: index * 40000,
        });
        try {
          encoder.encode(input, { keyFrame: index === 0 });
        } finally {
          input.close();
        }
      }
      await encoder.flush();
    } finally {
      if (encoder.state !== 'closed') encoder.close();
    }
    if (clip.length !== framesPerClip || !clip[0]!.key) throw new Error('合成编码帧不完整，不能进入解码验收');
  }

  document.body.style.cssText = 'margin:0;display:grid;grid-template-columns:repeat(4,320px)';
  const lanes: {
    player: Player;
    codec: Decoder;
    native: VideoDecoder;
    submitted: number;
    decoded: number;
    peak: number;
    last: number;
    firstMs: number;
    worstMs: number;
    worstAtMs: number;
    steadyWorstMs: number;
    gapsAfterStartup: number[];
    time: number;
    sent: number[];
    delays: number[];
  }[] = [];
  let start = 0;
  let submitted = 0;
  let elapsedMs: number;
  let released = 0;
  // 真实原生输出可能已经是 RGB，也可能仍是 YUV。分开统计输出和同步绘制，不能由加速偏好推算实际格式。
  const formats = new Set<string>();
  const drawDurationsMs: number[] = [];
  const levels: number[] = [];
  const bars: number[] = [];
  const nativeInstances = new Set<VideoDecoder>();
  // 原版和组合版都只观察各自播放器的可见画布。临时包装实例方法，不替换全局原型，不读取像素内容。
  // 按调用起点区分首秒和持续播放。只登记相对时间、次数与窗口序号，不读取画面内容，不持有原生帧。
  // 只看首秒后的 P95 会漏掉冷启动停顿。最长的一次 handleFrame 和其中的同步读回需在同一调用内对账。
  const startupReadbacks = { count: 0, totalMs: 0, maxMs: 0 };
  const steadyReadbacks = { count: 0, totalMs: 0, maxMs: 0 };
  const startup: { longest: { lane: number; atMs: number; elapsedMs: number; readMs: number } | null } = {
    longest: null,
  };
  let currentReadMs = 0;
  const restoreReaders: (() => void)[] = [];

  /** 只统计原点单像素的同步检查。原方法抛错时仍按播放器自己的失败分支处理，未完成的检查不计数。 */
  function observeReadbacks(context: CanvasRenderingContext2D) {
    const original = context.getImageData;
    const descriptor = Object.getOwnPropertyDescriptor(context, 'getImageData');
    context.getImageData = function (x, y, sampleWidth, sampleHeight, ...options) {
      if (x !== 0 || y !== 0 || sampleWidth !== 1 || sampleHeight !== 1 || !submitted)
        return original.call(this, x, y, sampleWidth, sampleHeight, ...options);
      const began = performance.now();
      const result = original.call(this, x, y, sampleWidth, sampleHeight, ...options);
      const elapsed = performance.now() - began;
      const sample = began - start < 1000 ? startupReadbacks : steadyReadbacks;
      sample.count++;
      sample.totalMs += elapsed;
      sample.maxMs = Math.max(sample.maxMs, elapsed);
      currentReadMs += elapsed;
      return result;
    };
    restoreReaders.push(() => {
      if (descriptor) Object.defineProperty(context, 'getImageData', descriptor);
      else Reflect.deleteProperty(context, 'getImageData');
    });
  }

  try {
    for (let index = 0; index < count; index++) {
      const box = document.createElement('div');
      box.style.cssText = 'width:320px;height:180px;position:relative';
      document.body.appendChild(box);
      const player = new MspPlayer({
        containerBox: box,
        showControls: false,
        audioDecodedInWorker: true,
        rtpConfig: { cid: 1000 + index },
        playerConfig: {
          mediaMode: { audio: false, video: true },
          playConfig: { decodeType: false, systemType: 'window' },
        },
      });
      player.mount();
      player.handleResize(320, 180);
      observeReadbacks(player.canvas.getContext('2d')!);
      const codec = new Adapter({
        onDecodeError: () => errors.push('decode-' + index),
        onStatusChange: ({ status }: { status: string }) => {
          if (status === 'failed') errors.push('status-' + index);
        },
      });
      const lane = {
        player,
        codec,
        native: null as unknown as VideoDecoder,
        submitted: 0,
        decoded: 0,
        peak: 0,
        last: -1,
        firstMs: 0,
        worstMs: 0,
        worstAtMs: 0,
        steadyWorstMs: 0,
        gapsAfterStartup: [] as number[],
        time: 0,
        sent: [] as number[],
        delays: [] as number[],
      };
      lanes.push(lane);
      await codec.init(102, 'window', (frame) => {
        const now = performance.now();
        // 验证实际解码的时间戳，不能仅对 16 份相同 VideoFrame 的 clone 做显示统计。
        if (frame.timestamp <= lane.last || frame.displayWidth !== width || frame.displayHeight !== height)
          errors.push('时标或尺寸错误');
        // 时标仅用于关联同一帧。延迟按同一页面的单调钟计算，反映提交到原生输出回调，不含网络和显示器。
        const sent = lane.sent[frame.timestamp / 40000];
        if (sent === undefined) errors.push('未登记的帧时标');
        else lane.delays.push(now - sent);
        if (!lane.decoded) {
          lane.firstMs = now - start;
        } else {
          // 记录最长间隔从何时开始。两端都过首秒的回调对才进入稳态统计，跨过边界的长间隔仍计入整场。
          const gapMs = now - lane.time;
          const sinceStartMs = lane.time - start;
          if (gapMs > lane.worstMs) {
            lane.worstMs = gapMs;
            lane.worstAtMs = sinceStartMs;
          }
          if (sinceStartMs >= 1000) {
            lane.steadyWorstMs = Math.max(lane.steadyWorstMs, gapMs);
            lane.gapsAfterStartup.push(gapMs);
          }
        }
        lane.time = now;
        lane.last = frame.timestamp;
        lane.decoded++;
        formats.add(frame.format ?? 'unknown');
        // 保留同样的原生解码、输出回调、时标检查与帧归还。只有绘制调用和末帧读图在对照中省略。
        if (!outputOnly) {
          currentReadMs = 0;
          const drawStarted = performance.now();
          player.handleFrame(frame, false);
          const elapsedMs = performance.now() - drawStarted;
          drawDurationsMs.push(elapsedMs);
          // 原点单像素读取可能等待之前的绘图任务。耗时已包含在本次同步绘制内，不能重复相加。
          const atMs = drawStarted - start;
          if (atMs < 1000 && (!startup.longest || elapsedMs > startup.longest.elapsedMs)) {
            startup.longest = { lane: index + 1, atMs, elapsedMs, readMs: currentReadMs };
          }
        }
        // 回调只借用。由交付的输出处理器在 finally 中关闭，微任务再检查，不额外持有帧。
        queueMicrotask(() => {
          if (!frame.displayWidth) released++;
        });
      });
      if (!codec.decoder) throw new Error('未创建原生解码器');
      lane.native = codec.decoder;
      nativeInstances.add(codec.decoder);
    }
    start = performance.now();
    let due = start;
    // 连续十秒，调度落后时不突发追赶。超过一组未消费立即判失败，避免测试本身制造无界积压。
    for (let i = 0; i < 250 && performance.now() - start < 10000; i++) {
      for (const [index, lane] of lanes.entries()) {
        const item = clips[index]![i % framesPerClip]!;
        lane.sent.push(performance.now());
        lane.codec.decode(item.payload, i * 40000, item.key);
        lane.submitted++;
        lane.peak = Math.max(lane.peak, lane.codec.getDecodeQueueSize());
        if (errors.length) throw new Error('解码错误 ' + errors.slice(0, 3).join(','));
        // 只输出合成通道编号和计数。25 个待解码输入是一秒的媒体量，不等于墙钟真的阻塞了一秒。
        if (lane.peak > framesPerClip) {
          // 提前返回同样会执行下方 finally，先关闭各路解码器和播放器。由 Node 将本轮标为失败，
          // 确保 Playwright 日志被下一次运行覆盖后，仍能在中止报告里查到发生超限的通道和计数。
          return {
            queueOverflow: {
              lane: index + 1,
              atMs: Math.round(performance.now() - start),
              queued: lane.peak,
              submitted: lane.submitted,
              decoded: lane.decoded,
            },
          };
        }
      }
      submitted++;
      due = Math.max(performance.now(), due + cadenceMs);
      await new Promise((done) => setTimeout(done, due - performance.now()));
    }
    await Promise.all(lanes.map(({ codec }) => codec.flush()));
    elapsedMs = performance.now() - start;
    if (!outputOnly) {
      for (const { player } of lanes) {
        const ctx = player.canvas.getContext('2d')!;
        levels.push(ctx.getImageData(12, 12, 1, 1).data[0]!);
        bars.push(ctx.getImageData(((submitted - 1) % framesPerClip) * 10 + 20, 66, 1, 1).data[0]!);
      }
    }
  } finally {
    for (const restore of restoreReaders) restore();
    await Promise.allSettled(lanes.map(({ codec }) => codec.close()));
    for (const { player } of lanes) player.stop();
    document.body.replaceChildren();
  }
  return {
    width,
    height,
    elapsedMs,
    targetFps: fps,
    bitrate: config.bitrate,
    submitted,
    perLaneFps: (submitted * 1000) / elapsedMs,
    released,
    formats: [...formats],
    startupReadbacks,
    startupDraw: startup.longest,
    steadyReadbacks,
    // 只计 handleFrame 同步段，不能与异步解码延迟相加。诊断组没有绘制样本，用 null 和 0 次标明。
    drawCount: drawDurationsMs.length,
    drawTotalMs: drawDurationsMs.reduce((total, ms) => total + ms, 0),
    drawP95Ms: outputOnly ? null : drawDurationsMs.sort((a, b) => a - b)[Math.ceil(drawDurationsMs.length * 0.95) - 1],
    levels,
    bars,
    errors,
    native: nativeInstances.size,
    closed: [...nativeInstances].filter((codec) => codec.state === 'closed').length,
    lanes: lanes.map(
      ({ codec, decoded, peak, firstMs, worstMs, worstAtMs, steadyWorstMs, gapsAfterStartup, delays }) => ({
        decoded,
        peak,
        firstMs,
        worstMs,
        worstAtMs,
        steadyWorstMs,
        steadyIntervals: gapsAfterStartup.length,
        steadyP95Ms: gapsAfterStartup.sort((a, b) => a - b)[Math.ceil(gapsAfterStartup.length * 0.95) - 1],
        outputP95Ms: delays.sort((a, b) => a - b)[Math.ceil(delays.length * 0.95) - 1],
        preference: codec.getDecodeType(),
      }),
    ),
  };
}

// 显式区分输出诊断和显示验收，保留默认 case 的标题和文件。命令行和 JSON 都能看到是否省略绘制。
const outputOnly = process.env.ICP_DECODE_OUTPUT_ONLY === '1';
const title = outputOnly
  ? '十六个独立 WebCodecs 解码器仅计输出与归还，不绘制'
  : '十六个独立 WebCodecs 解码器显示各自的移动 H.264 输入';
test('@media-decode16 ' + title, async ({ page, browser, browserName, baseURL }) => {
  test.setTimeout(100000);
  // 本机站点已重算 37 件清单。另核对播放器摘要，防止原件与组合版的报告被错标或覆盖。
  const files = JSON.parse(process.env.ICP_TEST_FILES!) as Record<string, string>;
  const integrated = process.env.ICP_TEST_INTEGRATED === '1';
  if (Object.keys(files).length !== 37 || !files[playerPath] || (files[playerPath] === playerBaseline) === integrated)
    throw new Error('独立解码的 SDK 清单与所选播放器不匹配');
  const group = integrated ? 'integrated' : 'original';
  const host = new URL('sdk/multi/native.html', baseURL!);
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === host.origin ? route.continue() : route.abort(),
  );
  await page.routeWebSocket('**/*', (socket) => socket.close());
  await page.route(host.href, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(host.href);
  // 十六份原生解码、无逐路 WASM。按较大的 1080p 独立显示组预留启动余量，运行时保持相同的整机底线。
  // 默认样本仍为 360p。较大两档沿用同一 1080p 显示预留，分开写报告，不能覆盖已有的小档证据。
  const height = Number(process.env.ICP_DECODE_HEIGHT || '360');
  if (![360, 540, 720].includes(height)) throw new Error('独立解码高度仅支持 360、540、720');
  mkdirSync('dist/reports', { recursive: true });
  const prefix = outputOnly ? 'output-only-' : '';
  const file = 'dist/reports/' + prefix + group + '-decode16-' + browserName + (height === 360 ? '' : '-' + height);
  const info = {
    outputOnly,
    version: browser.version(),
    files,
    engine: browserName,
    source: '16 个 ' + (height * 16) / 9 + '×' + height + ' 合成 H.264，不含收包与 WASM 解复用',
    at: new Date().toISOString(),
  };
  const memory = monitorWall(1080, () => void page.close().catch(() => {}));
  let queueOverflow: QueueOverflow | undefined;
  try {
    const reason = await memory.begin();
    if (reason) throw new Error(reason);
    const result = await page.evaluate(exerciseDecoders, { base: new URL('js/', host).href, height, outputOnly });
    if (result.queueOverflow) {
      queueOverflow = result.queueOverflow;
      throw new Error(describeQueueOverflow(queueOverflow));
    }
    if (memory.summary().reason) throw new Error(memory.summary().reason);
    expect(result.errors).toEqual([]);
    expect(result.native).toBe(16);
    expect(result.formats.length).toBeGreaterThan(0);
    expect(result.closed).toBe(16);
    // 360p 在 320×180 窗口恰好缩小两倍，不进入多级缩小检查。不给强机器或低帧率设备强加读回次数。
    const reads = result.steadyReadbacks;
    const startup = result.startupReadbacks;
    if (height === 360) expect(startup.count + reads.count).toBe(0);
    // 首秒末尾开始的读取可以跨过 1 秒边界，不能把本次等待截成两个看似更短的数。
    expect(startup.totalMs).toBeGreaterThanOrEqual(startup.maxMs);
    expect(startup.totalMs + reads.totalMs).toBeLessThanOrEqual(result.drawTotalMs + 0.001);
    expect(reads.maxMs).toBeGreaterThanOrEqual(0);
    expect(reads.totalMs).toBeGreaterThanOrEqual(reads.maxMs);
    expect(reads.totalMs).toBeLessThanOrEqual(result.elapsedMs - 1000 + 0.001);
    expect(result.submitted).toBeGreaterThan(25);
    expect(result.released).toBe(result.submitted * 16);
    expect(result.lanes.every((lane) => lane.decoded === result.submitted)).toBe(true);
    if (outputOnly) {
      // 不允许诊断组伪造零耗时样本，也不能在播放器之外额外读图或保留帧。
      expect(result.drawCount).toBe(0);
      expect(result.drawTotalMs).toBe(0);
      expect(result.drawP95Ms).toBeNull();
      expect(startup.count + reads.count).toBe(0);
      expect(result.startupDraw).toBeNull();
      expect(result.levels).toEqual([]);
      expect(result.bars).toEqual([]);
    } else {
      expect(result.drawCount).toBe(result.released);
      // 首个真实解码回调若已晚于 1 秒，允许没有启动期绘制记录，不能当作绘制用时为零。
      const longest = result.startupDraw;
      if (longest) {
        expect(longest.lane).toBeGreaterThanOrEqual(1);
        expect(longest.lane).toBeLessThanOrEqual(16);
        expect(longest.atMs).toBeGreaterThanOrEqual(0);
        expect(longest.atMs).toBeLessThan(1000);
        expect(longest.readMs).toBeLessThanOrEqual(longest.elapsedMs + 0.001);
      }
      expect(Number.isFinite(result.drawP95Ms)).toBe(true);
      expect(new Set(result.levels).size).toBe(16);
      expect(result.levels).toEqual([...result.levels].sort((a, b) => a - b));
      expect(result.bars).toHaveLength(16);
      expect(result.bars.every((value) => value > 222)).toBe(true);
    }
    expect(result.lanes.every((lane) => Number.isFinite(lane.outputP95Ms))).toBe(true);
    // 不使用目标帧率做通过条件。必须取得有效稳态间隔且它不大于整场最大值。
    for (const lane of result.lanes) {
      expect(lane.worstAtMs).toBeGreaterThanOrEqual(lane.firstMs);
      expect(lane.worstAtMs + lane.worstMs).toBeLessThanOrEqual(result.elapsedMs + 0.001);
      expect(lane.steadyIntervals).toBeGreaterThan(0);
      expect(lane.steadyP95Ms).toBeGreaterThan(0);
      expect(lane.steadyWorstMs).toBeGreaterThanOrEqual(lane.steadyP95Ms!);
      expect(lane.steadyWorstMs).toBeLessThanOrEqual(lane.worstMs);
    }
    writeFileSync(
      file + '.json',
      JSON.stringify({ ...info, ...result, memory: memory.summary(), completed: true }, null, 2) + '\n',
    );
    console.log(
      height + 'p',
      outputOnly ? '仅解码输出' : '解码和绘制',
      result.perLaneFps.toFixed(2),
      '帧/秒，归还',
      result.released,
      '帧，关闭',
      result.closed,
      '个解码器',
    );
  } catch (error) {
    const status = memory.summary();
    writeFileSync(
      file + '-incomplete.json',
      JSON.stringify({ ...info, memory: status, queueOverflow, completed: false }, null, 2) + '\n',
    );
    if (status.reason) {
      console.log('独立解码未完成', status.reason, status.samples.at(-1));
      test.skip(true, status.reason);
    }
    throw error;
  } finally {
    memory.dispose();
  }
});
