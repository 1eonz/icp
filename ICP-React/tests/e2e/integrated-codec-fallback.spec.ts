/**
 * 组合版播放器的本地降级回归。只拦截浏览器的能力应答和指定的上下文申请，保留 SDK 实际装载的 WASM 和画布。
 * 页面只访问本次构建的相对路径，禁止真实媒体连接。
 */
import { expect, test, type Page } from '@playwright/test';
import { grayClips } from './sdk-monitor';
import { verifySplitPreview } from './sdk-split-preview';

/** 创建独立文档，隔离浏览器能力缓存、共享堆和上一次测试的画布。 */
async function openModule(page: Page, baseURL?: string) {
  const home = new URL('sdk/multi/codec-fallback.html', baseURL);
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === home.origin ? route.continue() : route.abort(),
  );
  await page.routeWebSocket('**/*', (socket) => socket.close());
  await page.route(home.href, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(home.href);
  return new URL('js/msp-plugin.js', home).href;
}

interface LocalPlayer {
  gl: { destroy(): void } | null;
  canvas: HTMLCanvasElement;
  canvasCtx: CanvasRenderingContext2D | null;
  decodeMode: number;
  drawFirstImageOver: boolean;
  setRotationAngle(direction: 0 | 1): void;
  handleYUVData(
    frame: Uint8Array,
    bytes: number,
    pts: number,
    width: number,
    height: number,
    timestamp: number,
    type: number,
  ): void;
  mount(): void;
  stop(): void;
}

/** 令第一次查询明确不支持，第二次新建同编码窗口时应直接走 WASM。从实际接管的画布回读亮度。 */
async function decoderFallback(path: string) {
  const { MspPlayer, loadWasm } = (await import(path)) as {
    MspPlayer: new (config: object) => LocalPlayer;
    loadWasm: () => Promise<unknown>;
  };
  await loadWasm();
  const box = document.createElement('div');
  box.style.cssText = 'width:320px;height:180px';
  document.body.append(box);
  const native = window.VideoDecoder;
  const probe = document.createElement('canvas').getContext('webgl');
  const hasGL = !!probe;
  probe?.getExtension('WEBGL_lose_context')?.loseContext();
  let queries = 0;
  const create = () =>
    new MspPlayer({
      containerBox: box,
      showControls: false,
      playerConfig: {
        mediaMode: { audio: false, video: true },
        playConfig: { systemType: 'window', decodeType: false },
      },
    });
  // 未提供原生解码器的浏览器也覆盖 API 缺失路径，不向它注册额外的全局协议。
  if (native) {
    window.VideoDecoder = class extends native {
      static async isConfigSupported(config: VideoDecoderConfig) {
        queries++;
        return { supported: false, config };
      }
    };
  }
  let active: LocalPlayer | undefined;
  try {
    active = create();
    active.mount();
    const old = active.canvas;
    const had2D = !!active.canvasCtx;
    await new Promise((resolve) => setTimeout(resolve, 50));
    const data = new Uint8Array(32 * 18 * 1.5).fill(128);
    data.fill(215, 0, 32 * 18);
    // 交接成功后旧绘制器的释放异常不得清空新画布，仍须画出本张图。
    if (had2D && hasGL && !active.gl) {
      active.gl = {
        destroy() {
          throw new Error('旧绘制器关闭异常');
        },
      };
    }
    active.handleYUVData(data, data.length, 0, 32, 18, 0, 1);
    const canvas = active.canvas;
    const rgba = new Uint8Array(4);
    const gl = canvas.getContext('webgl');
    gl?.readPixels(canvas.width / 2, canvas.height / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    if (!gl && active.canvasCtx)
      rgba.set(active.canvasCtx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data);
    const first = {
      mode: active.decodeMode,
      drawn: active.drawFirstImageOver,
      bright: rgba[0]! > 140,
      replaced:
        !had2D ||
        !hasGL ||
        (canvas !== old && old.width === 0 && old.height === 0 && !old.isConnected && old.id === canvas.id),
    };
    active.stop();
    active = create();
    const second = active.decodeMode;
    active.stop();
    active = undefined;
    const supported = hasGL || typeof VideoFrame === 'function';
    return { supported, native: !!native, queries, first, second, remaining: box.childElementCount };
  } finally {
    if (native) window.VideoDecoder = native;
    active?.stop();
    box.remove();
  }
}

/**
 * 在浏览器实际创建的画布上模拟 GPU 拒绝分配。左半幅亮、右半幅暗，旋转后再从上下方向采样，
 * 检查确实显示本张 I420。逐张检查临时帧的关闭，恢复 WebGL 后再看三平面输出。
 */
async function blockedCanvas(path: string) {
  const { MspPlayer, loadWasm } = (await import(path)) as {
    MspPlayer: new (options: object) => LocalPlayer;
    loadWasm: () => Promise<unknown>;
  };
  await loadWasm();
  const box = document.createElement('div');
  box.style.cssText = 'width:320px;height:180px';
  document.body.append(box);
  const original = HTMLCanvasElement.prototype.getContext;
  const NativeFrame = window.VideoFrame;
  const generated: VideoFrame[] = [];
  const rejected = new Set<HTMLCanvasElement>();
  const data = new Uint8Array(32 * 18 * 1.5).fill(128);
  for (let row = 0; row < 18; row++) {
    data.fill(215, row * 32, row * 32 + 16);
    data.fill(16, row * 32 + 16, row * 32 + 32);
  }
  let player: LocalPlayer | undefined;
  try {
    // 同一画布可能先后查询 webgl 和 experimental-webgl，按真实画布计数。
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      if (type === 'webgl' || type === 'experimental-webgl') {
        rejected.add(this);
        return null;
      }
      return Reflect.apply(original, this, [type, ...args]);
    } as typeof original;
    player = new MspPlayer({
      containerBox: box,
      showControls: false,
      playerConfig: {
        mediaMode: { audio: false, video: true },
        // 用播放器自身的显式软解开关，不依赖浏览器是否实现 VideoDecoder。
        playConfig: { systemType: 'window', decodeType: true },
      },
    });
    player.mount();
    const initial = player.canvas;
    // 等内联 WASM 与解码回调登记完成，避免把尚未初始化的提前返回算作绘制器限流。
    await new Promise((resolve) => setTimeout(resolve, 50));
    // 模拟只支持传统画布的浏览器。绘制器的外壳仍在，但内部没有 GL，不能逐帧做复制和旋转再丢弃。
    const send = () => player!.handleYUVData(data, data.length, 0, 32, 18, 0, 1);
    const renderer = player.gl as { renderImg(...args: unknown[]): unknown } | null;
    let uploads = 0;
    const render = renderer?.renderImg;
    if (renderer && render) {
      renderer.renderImg = function (...args) {
        uploads++;
        return Reflect.apply(render, this, args);
      };
    }
    Reflect.set(window, 'VideoFrame', undefined);
    for (let index = 0; index < 50; index++) send();
    const waiting = { uploads, drawn: player.drawFirstImageOver };
    if (renderer && render) renderer.renderImg = render;
    // 首次失败后，下一次尝试与 WebGL 共用一秒间隔，不能在这 50 张帧之间创建新画布。
    rejected.clear();
    await new Promise((resolve) => setTimeout(resolve, 1100));
    // 保留浏览器本身的帧构造与像素换算，只在这一小段同步送帧期间记录实例。
    window.VideoFrame = new Proxy(NativeFrame, {
      construct(target, args) {
        const frame = Reflect.construct(target, args) as VideoFrame;
        generated.push(frame);
        return frame;
      },
    });
    const gray = (x: number, y: number) =>
      player!.canvasCtx?.getImageData(player!.canvas.width * x, player!.canvas.height * y, 1, 1).data[0] ?? -1;
    for (let index = 0; index < 49; index++) send();
    const horizontal = [gray(0.25, 0.5), gray(0.75, 0.5)];
    player.setRotationAngle(0);
    send();
    const vertical = [gray(0.5, 0.25), gray(0.5, 0.75)];
    const before = {
      drawn: player.drawFirstImageOver,
      changed: initial !== player.canvas,
      attempts: rejected.size,
      horizontal,
      vertical,
      closed: generated.filter((frame) => !frame.codedWidth).length,
    };
    window.VideoFrame = NativeFrame;
    player.setRotationAngle(1);
    data.fill(215, 0, 32 * 18);
    HTMLCanvasElement.prototype.getContext = original;
    await new Promise((resolve) => setTimeout(resolve, 2100));
    send();
    const gl = player.canvas.getContext('webgl');
    const rgba = new Uint8Array(4);
    gl?.readPixels(player.canvas.width / 2, player.canvas.height / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    const after = { drawn: player.drawFirstImageOver, changed: initial !== player.canvas, bright: rgba[0]! > 140 };
    player.stop();
    player = undefined;
    return { waiting, before, after, remaining: box.childElementCount };
  } finally {
    window.VideoFrame = NativeFrame;
    for (const frame of generated) frame.close();
    HTMLCanvasElement.prototype.getContext = original;
    player?.stop();
    box.remove();
  }
}

interface CameraModule {
  _malloc(bytes: number): number;
  _free(pointer: number): void;
  _EncodePcm(pointer: number, bytes: number, ssrc: number, format: number): void;
  HEAP8: Int8Array;
}
interface Camera {
  mediaStream: MediaStream;
  _encoderFrameWidth: number;
  _encoderFrameHeight: number;
  init(settings: object): Promise<boolean>;
  processVideoStream(): Promise<void>;
  stop(): Promise<void>;
}

/**
 * 只替换摄像头读端和能力探测。真实 VideoFrame、像素转换、WASM H.264 编码和语音编码都在页面内执行。
 * 摄像头转换流自然结束后继续发音频，验证停视频不会注销整通话共用的音频出口。
 */
async function encoderFallback({ path, rejected }: { path: string; rejected: boolean }) {
  const { VideoCapture, loadWasm } = (await import(path)) as {
    VideoCapture: new (config: object) => Camera;
    loadWasm: () => Promise<CameraModule>;
  };
  const wasm = await loadWasm();
  const samples = wasm._malloc(320);
  const audio: number[][] = [];
  const markers: number[] = [];
  const units = new Set<number>();
  const videoSource = document.createElement('canvas');
  // 显式不支持时还会试一次旧兼容档。WASM 回退仍应按设备原始宽高比绘制，不能继承被分别裁限的宽高。
  videoSource.width = 1280;
  videoSource.height = 720;
  const context = videoSource.getContext('2d')!;
  const originalEncoder = Object.getOwnPropertyDescriptor(window, 'VideoEncoder');
  const originalProcessor = Object.getOwnPropertyDescriptor(window, 'MediaStreamTrackProcessor');
  const frames: VideoFrame[] = [];
  const errors: string[] = [];
  let probes = 0;
  let writer!: ReadableStreamDefaultController<VideoFrame>;
  class Processor {
    readable = new ReadableStream<VideoFrame>({
      start(controller) {
        writer = controller;
      },
    });
  }
  class Unavailable {
    static async isConfigSupported() {
      probes++;
      if (rejected) throw new DOMException('模拟驱动拒绝探测', 'OperationError');
      return { supported: false };
    }
    state = 'unconfigured';
    close() {
      this.state = 'closed';
    }
  }
  const capture = new VideoCapture({
    showToast: false,
    ssrcVideo: 42,
    ssrcAudio: 43,
    audioOutputFormat: 0,
    dataFormat: 'H264',
    onError() {
      errors.push('capture');
    },
    onData(packet: Uint8Array | ArrayBuffer) {
      const view =
        packet instanceof Uint8Array
          ? new DataView(packet.buffer, packet.byteOffset, packet.byteLength)
          : new DataView(packet);
      const type = view.getUint8(1) & 127;
      if (type === 102) {
        if (view.getUint32(8) !== 42 || !(packet instanceof ArrayBuffer)) errors.push('video');
        if (view.getUint8(1) & 128) markers.push(view.getUint32(4));
        const unit = view.getUint8(12) & 31;
        units.add(unit === 28 ? view.getUint8(13) & 31 : unit);
      } else {
        if (view.getUint32(8) !== 43 || !(packet instanceof Uint8Array)) errors.push('audio');
        audio.push([view.getUint16(2), view.getUint32(4)]);
      }
    },
  });
  /** 每次指针写入 20ms、8 kHz、单声道 16 位样本；堆扩容后重新取视图。 */
  function speak() {
    wasm.HEAP8.fill(1, samples, samples + 320);
    wasm._EncodePcm(samples, 320, 43, 0);
  }
  const track = videoSource.captureStream(0).getVideoTracks()[0]!;
  try {
    Object.defineProperty(window, 'MediaStreamTrackProcessor', { configurable: true, value: Processor });
    Object.defineProperty(window, 'VideoEncoder', { configurable: true, value: Unavailable });
    if (
      !(await capture.init({
        audio: false,
        video: false,
        videoConstraints: { width: videoSource.width, height: videoSource.height, frameRate: 25 },
      }))
    )
      throw new Error('合成设备未就绪');
    capture.mediaStream.addTrack(track);
    speak();
    const pipe = capture.processVideoStream();
    for (let index = 0; index < 6; index++) {
      context.fillStyle = index % 2 ? 'red' : 'green';
      context.fillRect(0, 0, videoSource.width, videoSource.height);
      const frame = new VideoFrame(videoSource, { timestamp: index * 40000 });
      frames.push(frame);
      writer.enqueue(frame);
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (index === 3) speak();
    }
    writer.close();
    await pipe;
    speak();
    const size = [capture._encoderFrameWidth, capture._encoderFrameHeight];
    await capture.stop();
    return {
      probes,
      size,
      markers,
      units: [...units],
      audio,
      errors,
      closed: frames.every((frame) => !frame.codedWidth),
      ended: track.readyState,
    };
  } finally {
    await capture.stop();
    for (const frame of frames) frame.close();
    track.stop();
    wasm._free(samples);
    if (originalEncoder) Object.defineProperty(window, 'VideoEncoder', originalEncoder);
    else Reflect.deleteProperty(window, 'VideoEncoder');
    if (originalProcessor) Object.defineProperty(window, 'MediaStreamTrackProcessor', originalProcessor);
    else Reflect.deleteProperty(window, 'MediaStreamTrackProcessor');
  }
}

if (process.env.ICP_TEST_INTEGRATED === '1') {
  test('@media-sdk 同号双路独立预览在分时标参数之后各自显示一张 H.264', async ({ page, baseURL }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const path = await openModule(page, baseURL);
    const clips = await page.evaluate(grayClips, 3);
    const result = await page.evaluate(verifySplitPreview, { path, clips: [clips[0]!, clips[2]!] });
    // 亮度输入分别为 40 和 80，容许浏览器对有限/全范围的解释不同，不能黑屏或被同号另一幅覆盖。
    expect(result.before).toEqual([false, false]);
    expect(result.counts).toEqual([1, 1]);
    expect(result.gray[0]).toBeGreaterThanOrEqual(20);
    expect(result.gray[0]).toBeLessThanOrEqual(48);
    expect(result.gray[1]).toBeGreaterThanOrEqual(64);
    expect(result.gray[1]).toBeLessThanOrEqual(88);
    expect(result.remaining).toEqual([0, 0]);
    expect(result.closed).toBe(true);
    expect(errors).toEqual([]);
  });

  test('@media-sdk WebGL 暂不可用时二维画布显示并旋转，逐帧归还，恢复后切回原绘制器', async ({ page, baseURL }) => {
    const result = await page.evaluate(blockedCanvas, await openModule(page, baseURL));
    expect(result.waiting).toEqual({ uploads: 0, drawn: false });
    expect(result.before).toMatchObject({ drawn: true, changed: false, closed: 50 });
    // I420 为有限范围，输入亮度 215 和 16 对应显示约 232 和 0。容忍浏览器取整差异。
    for (const [bright, dark] of [result.before.horizontal, result.before.vertical]) {
      expect(bright).toBeGreaterThanOrEqual(225);
      expect(bright).toBeLessThanOrEqual(239);
      expect(dark).toBeGreaterThanOrEqual(0);
      expect(dark).toBeLessThanOrEqual(6);
    }
    expect(result.before.attempts).toBeGreaterThanOrEqual(1);
    expect(result.before.attempts).toBeLessThanOrEqual(2);
    expect(result.after).toEqual({ drawn: true, changed: true, bright: true });
    expect(result.remaining).toBe(0);
  });

  for (const rejected of [false, true]) {
    const reason = rejected ? '探测被拒绝' : '两个配置均不支持';
    test(`@media-sdk ${reason}，宽屏降级为真实 WASM 后保持音频序号和时钟，停视频后语音仍可用`, async ({
      page,
      baseURL,
    }) => {
      const result = await page.evaluate(encoderFallback, { path: await openModule(page, baseURL), rejected });
      expect(result).toMatchObject({
        probes: rejected ? 1 : 2,
        size: [640, 360],
        closed: true,
        ended: 'ended',
        errors: [],
      });
      expect(result.units).toEqual(expect.arrayContaining([7, 8, 5]));
      expect(result.markers.length).toBeGreaterThanOrEqual(3);
      expect(result.audio).toHaveLength(3);
      for (const index of [1, 2]) {
        expect(result.audio[index]![0]! - result.audio[index - 1]![0]!).toBe(1);
        expect(result.audio[index]![1]! - result.audio[index - 1]![1]!).toBe(160);
      }
    });
  }
  test('@media-sdk 独立播放器原生解码不支持时交接画布、显示 I420 并复用能力结论', async ({ page, baseURL }) => {
    const result = await page.evaluate(decoderFallback, await openModule(page, baseURL));
    expect(result.first).toEqual({ mode: 0, drawn: result.supported, bright: result.supported, replaced: true });
    expect(result.queries).toBe(result.native ? 1 : 0);
    expect(result.second).toBe(0);
    expect(result.remaining).toBe(0);
  });
}
