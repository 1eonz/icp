/**
 * 验证同一上行采集器在授权、换设备和画布回退时的参数与资源所有权。这里只用同步设备替身。
 * 真实浏览器音轨和宿主节点的失败重开另见 integrated-capture-release.spec.ts。
 */
import { afterEach, expect, test, vi } from 'vitest';

const captureModule = '../../src/sdk/noplugin/player/capture/device-input.js';
const { deviceConstraints, keepSilentVideo } = await import(captureModule);
const cameraModule = '../../src/sdk/noplugin/player/capture/camera-input.js';
const { cameraEncoderConfig, selectCameraFormat, useCameraFallback, pipeCamera } = await import(cameraModule);
const canvasModule = '../../src/sdk/noplugin/player/capture/canvas-input.js';
const { startCanvasInput } = await import(canvasModule);
const sessionModule = '../../src/sdk/noplugin/player/capture/session.js';
const { camera } = await import(sessionModule);
const silentModule = '../../src/sdk/noplugin/player/capture/silent-video.js';
const { startSilentVideo, stopSilentVideo, _beginSilentVideoLoop, _loadSilentImageYUV } = await import(silentModule);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('设备申请保留原覆盖顺序，静默保活仅在同尺寸和本次仍需要视频时复用', () => {
  const owner = { frameWidth: 1280, frameHeight: 720, _videoSilentActive: true, microphoneDeviceId: 'virtual' };
  const requested = { width: 1280, height: { ideal: 720 }, frameRate: 24, facingMode: 'environment' };
  const audio = { noiseSuppression: false, deviceId: { exact: 'override' } };
  expect(deviceConstraints(owner, true, audio, requested, 'user')).toEqual({
    video: requested,
    audio: { echoCancellation: true, ...audio },
  });
  expect(deviceConstraints(owner, true, true, {}, 'user')).toEqual({
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 25 }, facingMode: 'user' },
    audio: { echoCancellation: true, noiseSuppression: true, deviceId: { exact: 'virtual' } },
  });
  expect(deviceConstraints(owner, false, false, requested, 'user')).toEqual({ video: false, audio: false });
  expect(keepSilentVideo(owner, true, requested)).toBe(true);
  expect(keepSilentVideo(owner, false, requested)).toBe(false);
  expect(keepSilentVideo(owner, true, { ...requested, width: { ideal: 960 } })).toBe(false);
});

/**
 * 静态帧和语音共用基础回调。用原画布输入的周期任务标记发送权，失败时它必须继续存活。
 * 第二次调用再允许启动，检查黑帧缓冲、保活定时器和公共回调是否都只归还一次。
 */
test.each([
  { failure: -1, success: 0 },
  { failure: 1, success: undefined },
])('保活编码器返回 $failure 时保留原输入，后续返回 $success 才接管', ({ failure, success }) => {
  vi.useFakeTimers();
  const previous = vi.fn();
  const fallback = setInterval(previous, 40);
  const wasm = {
    addFunction: vi.fn(() => 17),
    removeFunction: vi.fn(),
    _InitEncoder: vi.fn().mockReturnValueOnce(failure).mockReturnValue(success),
    HEAP8: new Int8Array(64),
    _malloc: vi.fn(() => 16),
    _free: vi.fn(),
    _YUVToRTP: vi.fn(),
  };
  const capture = {
    wasmInstance: wasm,
    frameWidth: 1280,
    frameHeight: 720,
    _encoderFrameWidth: 4,
    _encoderFrameHeight: 4,
    _rtpCbOwner: wasm,
    _rtpCbPtr: null as number | null,
    _silentVideoSession: 0,
    _silentVideoRequired: true,
    silentConfig: { enable: true, video: { fps: 5 } },
    ssrcVideo: 42,
    _silentLogV: vi.fn(),
    _silentDbgV: vi.fn(),
    _stopCanvasFallbackCapture: vi.fn(() => clearInterval(fallback)),
    _canSendSilent: () => true,
    _buildBlackYUV: vi.fn(() => new Uint8Array(24)),
    _beginSilentVideoLoop: (bytes: Uint8Array, w: number, h: number, session: number) =>
      _beginSilentVideoLoop(capture, bytes, w, h, session),
  };
  capture._rtpCbPtr = camera.bind(capture, wasm, vi.fn());
  const input = camera.begin(capture, true);
  try {
    startSilentVideo(capture, 'device-lost');
    vi.advanceTimersByTime(40);
    expect(input.active).toBe(true);
    expect(previous).toHaveBeenCalledOnce();
    expect(capture).toMatchObject({ _videoSilentActive: false, _videoSilentReason: null });
    expect(capture._stopCanvasFallbackCapture).not.toHaveBeenCalled();
    expect(capture._buildBlackYUV).not.toHaveBeenCalled();
    expect(wasm._malloc).not.toHaveBeenCalled();
    expect(wasm._YUVToRTP).not.toHaveBeenCalled();
    expect(capture._silentLogV).toHaveBeenCalledWith(
      'warn',
      expect.stringContaining('init silent video encoder failed'),
    );
    expect(vi.getTimerCount()).toBe(1);
    startSilentVideo(capture, 'device-lost');
    startSilentVideo(capture, 'device-lost');
    expect(input.active).toBe(false);
    expect(wasm._InitEncoder).toHaveBeenCalledTimes(2);
    expect(wasm._InitEncoder).toHaveBeenLastCalledWith(17, 4, 4, 25);
    expect(wasm._malloc).toHaveBeenCalledExactlyOnceWith(24);
    expect(wasm._YUVToRTP).toHaveBeenCalledExactlyOnceWith(16, 24, 42);
    expect(wasm.addFunction).toHaveBeenCalledOnce();
    expect(wasm.removeFunction).not.toHaveBeenCalled();
    stopSilentVideo(capture, 'stopped');
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    stopSilentVideo(capture, 'stopped');
    camera.release(capture);
    clearInterval(fallback);
  }
  expect(wasm._free).toHaveBeenCalledExactlyOnceWith(16);
  expect(wasm.removeFunction).toHaveBeenCalledExactlyOnceWith(17);
  expect(vi.getTimerCount()).toBe(0);
});

/** 5 帧每秒的静态视频每 200 ms 尝试一次。即使持续失败，也保留原 6.4 秒缓存超时和指针释放。 */
test('静态视频保活只限制错误日志，不延迟下一帧或取消缓存超时', () => {
  vi.useFakeTimers();
  const report = vi.spyOn(console, 'error').mockImplementation(() => {});
  const wasm = {
    HEAP8: new Int8Array(64),
    _malloc: () => 16,
    _free: vi.fn(),
    _YUVToRTP: vi.fn(() => {
      throw new Error('不可输出的模拟画面信息');
    }),
  };
  const capture = {
    wasmInstance: wasm,
    _silentVideoSession: 1,
    _videoSilentActive: true,
    _videoFrameTs: 0,
    silentConfig: { video: { fps: 5 } },
    ssrcVideo: 42,
    _silentLogV: vi.fn(),
    _silentDbgV: vi.fn(),
    _stopCanvasFallbackCapture: vi.fn(),
    _canSendSilent: () => true,
  };
  try {
    _beginSilentVideoLoop(capture, new Uint8Array(24), 4, 4, 1);
    vi.advanceTimersByTime(4800);
    expect(wasm._YUVToRTP).toHaveBeenCalledTimes(25);
    expect(report).toHaveBeenCalledExactlyOnceWith('[Silent][video] YUVToRTP error');
    vi.advanceTimersByTime(1600);
    expect(report).toHaveBeenCalledTimes(2);
    expect(wasm._YUVToRTP).toHaveBeenCalledTimes(33);
    expect(capture).toMatchObject({ _silentVideoCapturing: false, _videoSilentActive: true });
  } finally {
    stopSilentVideo(capture, 'stopped');
  }
  expect(wasm._free).toHaveBeenCalledExactlyOnceWith(16);
  expect(vi.getTimerCount()).toBe(0);
});

/** 宿主预热模块在初始化栈内同步停流。旧调用成功也不能关新输入，失败也不能清掉下一轮保活。 */
test.each(['停止', '重开后返回错误', '重开后抛错'])('保活初始化期间%s，过期结果不接管后来的输入', (stage) => {
  const wasm = { _InitEncoder: vi.fn(() => 0), _YUVToRTP: vi.fn() };
  const capture = {
    wasmInstance: wasm,
    _rtpCbOwner: wasm,
    _rtpCbPtr: 17,
    _silentVideoSession: 0,
    _silentVideoRequired: true,
    silentConfig: { enable: true, video: { fps: 5, image: 'local' } },
    _silentLogV: vi.fn(),
    _loadSilentImageYUV: vi.fn(),
  };
  // 记录同步停止后新建的真实输入，直接核对它的发送资格，防止仅通过调用次数漏掉旧代误清理。
  let replacement: { active: boolean } | undefined;
  wasm._InitEncoder.mockImplementationOnce(() => {
    stopSilentVideo(capture, 'stopped');
    if (stage === '停止') {
      replacement = camera.begin(capture);
      return 0;
    }
    startSilentVideo(capture, 'no-device');
    if (stage === '重开后抛错') throw new Error('旧调用失败');
    return -1;
  });
  // 只允许新一轮成功的保活调用 finish。单独停止后建立的真实输入仍归当前采集器。
  const finish = vi.spyOn(camera, 'finish');
  try {
    startSilentVideo(capture, 'device-lost');
    const reopened = stage !== '停止';
    expect(capture).toMatchObject({ _videoSilentActive: reopened, _videoSilentReason: reopened ? 'no-device' : null });
    expect(capture._loadSilentImageYUV).toHaveBeenCalledTimes(Number(reopened));
    expect(finish).toHaveBeenCalledTimes(Number(reopened));
    if (!reopened) {
      expect(replacement?.active).toBe(true);
      expect(camera.current(capture)).toBe(replacement);
    }
  } finally {
    stopSilentVideo(capture, 'stopped');
    camera.release(capture);
  }
});

test('编码探测保留原字符串数值和帧率，显式不支持才使用 640×480 上限的兼容档', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const owner = { dataFormat: null };
  const formats = { YUV: 'YUV', H264: 'H264' };
  vi.stubGlobal('window', { VideoEncoder: class {} });
  selectCameraFormat(owner, formats);
  expect(owner.dataFormat).toBe('H264');
  vi.stubGlobal('window', {});
  selectCameraFormat(owner, formats);
  expect(owner.dataFormat).toBe('YUV');
  const raw = { width: 1920, height: 1080 };
  const settings = cameraEncoderConfig(raw, '77');
  expect(settings).toEqual({
    ...raw,
    bitrate: '2000000',
    alpha: 'discard',
    avc: { format: 'annexb' },
    bitrateMode: 'variable',
    codec: 'avc1.640028',
    decHwAcceleration: 'prefer-hardware',
    framerate: 25,
    keyInterval: '50',
    latencyMode: 'realtime',
    pt: 102,
    ssrc: '77',
  });
  useCameraFallback(settings);
  expect(settings).toMatchObject({
    width: 640,
    height: 480,
    codec: 'avc1.42001E',
    bitrate: '250000',
    decHwAcceleration: 'prefer-software',
    framerate: 15,
    pt: 102,
    ssrc: '77',
  });
  expect(raw).toEqual({ width: 1920, height: 1080 });
  const small = cameraEncoderConfig({ width: 480, height: 360 }, 1);
  useCameraFallback(small);
  expect(small).toMatchObject({ width: 480, height: 360 });
});

test.each([true, false])('摄像头管道只选择一条写端并保持原取消信号，浏览器原生编码 %s', (native) => {
  const abort = new AbortController();
  const done = Promise.resolve();
  const pipeTo = vi.fn(() => done);
  const pipeThrough = vi.fn(() => ({ pipeTo }));
  const capture = {
    inputVideoStream: { pipeThrough },
    HardEncodeVideoStream: vi.fn(() => 'h264'),
    SoftEncodeVideoStream: vi.fn(() => 'i420'),
    outputHardEncodeVideoStream: { id: 1 },
    outputSoftEncodeVideoStream: { id: 2 },
  };
  const config = native ? { width: 320 } : null;
  expect(pipeCamera(capture, { abort }, config)).toBe(done);
  expect(capture.HardEncodeVideoStream).toHaveBeenCalledTimes(native ? 1 : 0);
  expect(capture.SoftEncodeVideoStream).toHaveBeenCalledTimes(native ? 0 : 1);
  expect(pipeThrough).toHaveBeenCalledExactlyOnceWith(native ? 'h264' : 'i420', { signal: abort.signal });
  expect(pipeTo).toHaveBeenCalledExactlyOnceWith({ id: native ? 1 : 2 });
});

/** 转色函数可被宿主替换，在同步转换期间挂断，不能把已释放画面的字节交给同号下一通。 */
test('画布转色中途挂断后不分配旧帧，迟到的播放就绪不会重建定时器', () => {
  vi.useFakeTimers();
  const input = { active: true };
  const wasm = { _malloc: vi.fn() };
  const video = { readyState: 2 };
  const source = {
    video,
    context: { drawImage: vi.fn(), getImageData: () => ({ data: new Uint8ClampedArray(16) }) },
    width: 2,
    height: 2,
    intervalMs: 40,
  };
  const capture = {
    fallbackVideoEl: video,
    rgbToYUV: vi.fn(() => {
      input.active = false;
      return new Uint8Array(6);
    }),
    handleError: vi.fn(),
  };
  startCanvasInput(capture, input, wasm, source);
  vi.advanceTimersByTime(100);
  expect(capture.rgbToYUV).toHaveBeenCalledOnce();
  expect(capture.handleError).not.toHaveBeenCalled();
  expect(wasm._malloc).not.toHaveBeenCalled();
  vi.clearAllTimers();
  startCanvasInput(capture, input, wasm, source);
  expect(vi.getTimerCount()).toBe(0);
});

/**
 * 图片等待独立于周期编码和帧组捕获。可控图片只保存事件，不访问网络，
 * 允许在停止、替换和超时后故意调用已排队的旧回调，检查它不能影响新一代。
 */
function silentImageFixture() {
  vi.useFakeTimers();
  class PendingImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() {
      images.push(this);
    }
  }
  const images: PendingImage[] = [];
  vi.stubGlobal('Image', PendingImage);
  const capture = {
    _videoSilentActive: true,
    _silentVideoSession: 1,
    _silentLogV: vi.fn(),
    _buildBlackYUV: vi.fn(() => new Uint8Array([16])),
    rgbToYUV: vi.fn(() => new Uint8Array([45])),
    _beginSilentVideoLoop: vi.fn(),
  };
  const loadImage = () => {
    _loadSilentImageYUV(capture, 'local', 2, 2, capture._silentVideoSession);
    return images.at(-1)!;
  };
  return { capture, loadImage };
}

test('停止立即撤销图片等待，快速重开后旧回调不会清掉新的三秒等待或记录超时', () => {
  const { capture, loadImage } = silentImageFixture();
  try {
    const old = loadImage();
    const late = [old.onload!, old.onerror!];
    expect(vi.getTimerCount()).toBe(1);
    stopSilentVideo(capture, 'stop');
    expect(vi.getTimerCount()).toBe(0);
    expect([old.onload, old.onerror]).toEqual([null, null]);
    capture._videoSilentActive = true;
    const active = loadImage();
    late.forEach((callback) => callback());
    vi.advanceTimersByTime(2999);
    expect(capture._beginSilentVideoLoop).not.toHaveBeenCalled();
    expect(capture._silentLogV.mock.calls.filter(([level]) => level === 'warn')).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(capture._beginSilentVideoLoop.mock.calls).toEqual([[new Uint8Array([16]), 2, 2, 2]]);
    expect([active.onload, active.onerror]).toEqual([null, null]);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

test.each(['成功', '加载失败', '绘制失败', '构造失败', '地址失败'])(
  '静态图片%s只提交一次，解绑事件并释放等待计时器',
  (result) => {
    const { capture, loadImage } = silentImageFixture();
    try {
      // 图片工厂和 src 赋值也可能被浏览器或宿主同步拒绝，仍须沿用原黑帧回退。
      if (result === '构造失败' || result === '地址失败') {
        vi.stubGlobal(
          'Image',
          class {
            constructor() {
              if (result === '构造失败') throw new Error('不能创建图片');
            }
            set src(_src: string) {
              throw new Error('地址无效');
            }
          },
        );
      }
      vi.stubGlobal(
        'OffscreenCanvas',
        class {
          getContext() {
            if (result === '绘制失败') return null;
            return { drawImage: vi.fn(), getImageData: () => ({ data: new Uint8Array(16) }) };
          }
        },
      );
      const image = loadImage();
      if (image) {
        const late = image.onerror!;
        if (result === '加载失败') image.onerror!();
        else image.onload!();
        late();
        expect([image.onload, image.onerror]).toEqual([null, null]);
      }
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(3001);
      expect(capture._beginSilentVideoLoop.mock.calls).toEqual([
        [new Uint8Array([result === '成功' ? 45 : 16]), 2, 2, 1],
      ]);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  },
);

/** 同代再次选图只保留最新请求，另一采集器即使会话号相同也应独立完成。 */
test('同代替换图片和两路并行加载各自撤销，迟到回调不能抢走有效会话', () => {
  const first = silentImageFixture();
  const expired = first.loadImage();
  const late = expired.onerror!;
  const current = first.loadImage();
  expect([expired.onload, expired.onerror]).toEqual([null, null]);
  const second = { ...first.capture, _beginSilentVideoLoop: vi.fn() };
  _loadSilentImageYUV(second, 'second', 2, 2, 1);
  expect(vi.getTimerCount()).toBe(2);
  late();
  expect(vi.getTimerCount()).toBe(2);
  current.onerror!();
  expect(first.capture._beginSilentVideoLoop).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(3000);
  expect(second._beginSilentVideoLoop).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
