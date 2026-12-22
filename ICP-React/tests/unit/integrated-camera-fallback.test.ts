/**
 * 验证摄像头保底编码、页端能力查询和迟到错误。用真正的 Web Streams 驱动输入，浏览器、堆与帧可观测。
 * 模拟 WASM 每帧吐出两片，检查回调所有权、时间戳和硬件回调迟到时是否出现双发。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { mediaPage, resetMediaPage } from './media-page';

vi.mock('icp:page-codec', () => ({ default: vi.fn() }));
vi.mock('icp:page-binary', () => ({ default: new Uint8Array() }));
const capturePath = '../../src/sdk/noplugin/player/player/video-capture.js';
const { VideoCapture } = await import(capturePath);
const sessionPath = '../../src/sdk/noplugin/player/capture/session.js';
const { camera } = await import(sessionPath);
const outputPath = '../../src/sdk/noplugin/player/capture/video-output.js';
const { installVideoOutputs } = await import(outputPath);
const decoderPath = '../../src/sdk/noplugin/player/decoder/webcodecs.js';
const { default: Decoder } = await import(decoderPath);
afterEach(() => {
  vi.restoreAllMocks();
  resetMediaPage();
});

test('16 路同时探测被挂起时均有界退回 WASM，迟到成功不能覆盖新通话的独立探测', async () => {
  const { context, sdk } = mediaPage();
  const pending: Array<(value: object) => void> = [];
  const probe = vi.fn(() => new Promise((resolve) => pending.push(resolve)));
  context.VideoDecoder = { isConfigSupported: probe };
  const config = () => ({ videoFormat: 'h264', playerConfig: { playConfig: {} as { decodeType?: boolean } } });
  const items = Array.from({ length: 16 }, config);
  let finished = 0;
  const results = items.map((item) => sdk.checkVideoDecodeSupport(item).then(() => finished++));
  await vi.advanceTimersByTimeAsync(3000);
  expect(finished).toBe(16);
  await Promise.all(results);
  expect(items.every((item) => item.playerConfig.playConfig.decodeType)).toBe(true);
  expect(context.cloudICP.h264WebcodecsSupported).toBeUndefined();
  context.VideoDecoder.isConfigSupported = async () => ({ supported: true });
  await sdk.checkVideoDecodeSupport(config());
  for (const done of pending) done({ supported: false });
  await vi.advanceTimersByTimeAsync(0);
  expect(context.cloudICP.h264WebcodecsSupported).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

test('独立页端解码器超时后不再配置，旧的具体配置名和业务编码名称使用相同熔断键', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const probe = () => new Promise(() => {});
  const VideoDecoder = { isConfigSupported: probe };
  vi.stubGlobal('window', { VideoDecoder, EncodedVideoChunk: class {} });
  vi.stubGlobal('VideoDecoder', VideoDecoder);
  const decoder = new Decoder();
  const finish = vi.fn();
  decoder.init('h264', 'windows', vi.fn()).catch(finish);
  await vi.advanceTimersByTimeAsync(3000);
  expect(finish).toHaveBeenCalledWith(expect.objectContaining({ name: 'TimeoutError' }));
  expect(decoder.decoder).toBeNull();
  expect(Decoder.formatKey('avc1.640028')).toBe(Decoder.formatKey('H264'));
  expect(Decoder.formatKey('hev1.1.6.L93.B0')).toBe(Decoder.formatKey('h265'));
  expect(Decoder.formatKey('h264')).not.toBe(Decoder.formatKey('h265'));
});

/**
 * 模拟浏览器已关闭旧实例又延迟交付图像和错误的边界。旧帧必须归还，旧错误不能替新一代计数，
 * 重建、显式排空后也必须重新收到独立画面，不能沿用上一段视频的参考状态。
 */
test('独立页端重建前撤销关键帧资格，旧回调不进入下一代', async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {});
  const hooks: VideoDecoderInit[] = [];
  const decoded = vi.fn();
  const output = vi.fn();
  const failed = vi.fn();
  class Native {
    static isConfigSupported = async () => ({ supported: true });
    state = 'unconfigured';
    constructor(callbacks: VideoDecoderInit) {
      hooks.push(callbacks);
    }
    configure() {
      this.state = 'configured';
    }
    decode = decoded;
    flush = vi.fn(async () => {});
    close() {
      this.state = 'closed';
    }
  }
  class Chunk {}
  vi.stubGlobal('window', { VideoDecoder: Native, EncodedVideoChunk: Chunk });
  vi.stubGlobal('VideoDecoder', Native);
  vi.stubGlobal('EncodedVideoChunk', Chunk);
  const page = new Decoder({ onDecodeError: failed });
  await page.init('H264', 'windows', output);
  const picture = new Uint8Array([0, 0, 1, 101, 42]);
  const delta = new Uint8Array([0, 0, 1, 65, 42]);
  page.decode(picture, 1, true);
  page.decoder.close();
  const recovery = page.handleDecoderError(new Error('模拟浏览器拒绝本路'));
  expect(page.keyFrameReceived).toBe(false);
  await recovery;
  expect(hooks).toHaveLength(2);
  const stale = { codedWidth: 16, codedHeight: 16, close: vi.fn() } as unknown as VideoFrame;
  hooks[0]!.output(stale);
  hooks[0]!.error(new DOMException('过期错误'));
  expect(stale.close).toHaveBeenCalledOnce();
  expect(output).not.toHaveBeenCalled();
  expect(failed).toHaveBeenCalledOnce();
  page.decode(delta, 2, false);
  expect(decoded).toHaveBeenCalledOnce();
  page.decode(picture, 3, true);
  await page.flush();
  page.decode(delta, 4, false);
  expect(decoded).toHaveBeenCalledTimes(2);
  page.decode(picture, 5, true);
  page.configure();
  page.decode(delta, 6, false);
  expect(decoded).toHaveBeenCalledTimes(3);
  await page.close();
});

/** 读取最后一次模拟上行的网络头，仅用于验证序号、时钟和原 SSRC。 */
function packet(data: Uint8Array | ArrayBuffer) {
  const view = new DataView(data instanceof Uint8Array ? data.buffer : data);
  return [view.getUint16(2), view.getUint32(4), view.getUint32(8)];
}

type Failure = 'unsupported' | 'configure' | 'error' | 'timeout' | 'encode' | 'stop' | 'stall';
/** 默认使用很小的方图验证时序，宽高用例传入设备实际分辨率，检查降级时是否拉伸。 */
function cameraSession(failure: Failure, width = 4, height = 4) {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const configure = vi.fn();
  const close = vi.fn();
  let callbacks!: VideoEncoderInit;
  let respond!: (value: unknown) => void;
  class Encoder {
    static isConfigSupported(config: VideoEncoderConfig) {
      if (failure === 'timeout' || failure === 'stop')
        return new Promise((done) => {
          respond = done;
        });
      return Promise.resolve({ config, supported: failure !== 'unsupported' });
    }
    state = 'unconfigured';
    constructor(options: VideoEncoderInit) {
      callbacks = options;
    }
    configure() {
      configure();
      if (failure === 'configure') throw new Error('配置失败');
      this.state = 'configured';
    }
    close() {
      this.state = 'closed';
      close();
    }
    encode() {
      if (failure === 'encode') throw new Error('编码失败');
      if (failure !== 'stall') output();
    }
  }
  const output = () =>
    callbacks.output(
      {
        type: 'key',
        byteLength: 6,
        timestamp: 0,
        copyTo: (bytes: Uint8Array) => bytes.set([0, 0, 0, 1, 101, 1]),
      } as unknown as EncodedVideoChunk,
      {},
    );
  let send!: (start: number, bytes: number) => void;
  const heap = new Int8Array(65536);
  const wasm = {
    HEAP8: heap,
    addFunction: vi.fn((fn) => {
      send = fn;
      return 22;
    }),
    removeFunction: vi.fn(),
    _InitEncoder: vi.fn(),
    _malloc: () => 1024,
    _free: vi.fn(),
    _YUVToRTP: vi.fn(() => {
      for (const marker of [0, 128]) {
        heap.set([128, 102 | marker, 0, 0, 0, 0, 0, 5, 0, 0, 0, 42, 101]);
        send(0, 13);
      }
    }),
  };
  const pictures: number[][] = [];
  const ctx = { clearRect: vi.fn(), drawImage: vi.fn(), getImageData: () => ({ data: new Uint8ClampedArray(64) }) };
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      width = 0;
      height = 0;
      getContext() {
        return ctx;
      }
    },
  );
  vi.stubGlobal('VideoEncoder', Encoder);
  vi.stubGlobal('window', { VideoEncoder: Encoder, MSP_GLOBAL_WASM_INSTANCE: wasm });
  const capture = Object.assign(Object.create(VideoCapture.prototype), {
    wasmInstance: wasm,
    frameWidth: 1280,
    frameHeight: 720,
    ssrcVideo: 42,
    encodeFrameRate: 25,
    debugH264AndPcm: {},
    onData: (data: Uint8Array) => pictures.push(packet(data)),
    rgbToYUV: vi.fn(() => new Uint8Array(24)),
    handleError: vi.fn(),
    enc_update: vi.fn(),
    encqueue_update: vi.fn(),
  });
  camera.sinks(capture, (gate: object) => installVideoOutputs(capture, gate));
  const input = camera.begin(capture);
  const transform = capture.HardEncodeVideoStream({ width, height, framerate: 25, keyInterval: '50' });
  const finished = transform.readable.pipeTo(capture.outputHardEncodeVideoStream);
  const writer = transform.writable.getWriter();
  const frame = { close: vi.fn(), timestamp: 0, displayWidth: 8, displayHeight: 6 };
  return {
    capture,
    input,
    configure,
    close,
    frame,
    wasm,
    ctx,
    pictures,
    writer,
    finished,
    output,
    fail: () => callbacks.error(new DOMException('异步编码失败')),
    resume: () => respond({ supported: true, config: {} }),
  };
}

test.each(['unsupported', 'configure', 'error', 'encode', 'timeout'] as const)(
  '摄像头 %s 后只启用一次软件编码，旧输出不串入，新帧只关闭一次',
  async (stage) => {
    const env = cameraSession(stage);
    const { capture, input, close, frame, wasm, ctx, pictures, writer, finished } = env;
    await vi.advanceTimersByTimeAsync(3000);
    if (stage === 'error') {
      await writer.write(frame);
      await vi.advanceTimersByTimeAsync(0);
      expect(pictures).toEqual([[0, 3000, 42]]);
      env.fail();
    }
    if (stage === 'timeout') env.resume();
    await writer.write(frame);
    await writer.write(frame);
    env.output();
    await writer.close();
    await finished;
    expect(wasm._InitEncoder).toHaveBeenCalledExactlyOnceWith(22, 4, 4, 25);
    expect(ctx.drawImage).toHaveBeenCalledWith(frame, 0, 0, 4, 4);
    expect(wasm._YUVToRTP).toHaveBeenCalledTimes(2);
    expect(wasm._free).toHaveBeenCalledTimes(2);
    expect(frame.close).toHaveBeenCalledTimes(stage === 'error' ? 3 : 2);
    expect(close).toHaveBeenCalledOnce();
    if (stage === 'error')
      expect(pictures).toEqual([
        [0, 3000, 42],
        [1, 6000, 42],
        [2, 6000, 42],
        [3, 9000, 42],
        [4, 9000, 42],
      ]);
    else expect(pictures).toHaveLength(4);
    camera.finish(capture, input);
    expect(wasm.removeFunction).toHaveBeenCalledExactlyOnceWith(22);
  },
);

// 只约束原生失败后新增的 WASM 路径。原生编码可用时的参数和上级显式选择的 YUV 档位不受影响。
test.each([
  [1280, 720, 640, 360],
  [720, 1280, 270, 480],
  [320, 240, 320, 240],
  [641, 481, 638, 480],
])('原生编码失败时 %i×%i 按比例缩放到 %i×%i，I420 使用偶数边', async (width, height, targetWidth, targetHeight) => {
  const { capture, input, frame, writer, finished, wasm, ctx } = cameraSession('configure', width, height);
  try {
    await writer.write(frame);
    await writer.close();
    await finished;
    expect(wasm._InitEncoder).toHaveBeenCalledExactlyOnceWith(22, targetWidth, targetHeight, 25);
    expect(ctx.drawImage).toHaveBeenCalledWith(frame, 0, 0, targetWidth, targetHeight);
    expect(capture.rgbToYUV).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), targetWidth, targetHeight);
    expect([capture._encoderFrameWidth, capture._encoderFrameHeight]).toEqual([targetWidth, targetHeight]);
  } finally {
    camera.finish(capture, input);
  }
});

test('原生编码已接受输入却持续不出包，满队列短时限流，三秒无进展后下一张图转软件', async () => {
  const env = cameraSession('stall');
  const { writer, frame, wasm, close, pictures, finished, capture, input } = env;
  for (let n = 0; n < 31; n++) await writer.write(frame);
  await vi.advanceTimersByTimeAsync(2999);
  await writer.write(frame);
  expect(wasm._InitEncoder).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await writer.write(frame);
  env.output();
  await writer.close();
  await finished;
  expect(frame.close).toHaveBeenCalledTimes(33);
  expect(wasm._YUVToRTP).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
  expect(pictures).toHaveLength(2);
  camera.finish(capture, input);
});

test('配置探测尚未返回即挂断，迟到成功不再配置或申请软件编码回调', async () => {
  const env = cameraSession('stop');
  camera.finish(env.capture, env.input);
  env.resume();
  await env.writer.close();
  await env.finished;
  expect(env.configure).not.toHaveBeenCalled();
  expect(env.wasm.addFunction).not.toHaveBeenCalled();
  expect(env.close).toHaveBeenCalledOnce();
});
