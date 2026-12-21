/**
 * 验证同一上行采集器在授权、换设备和画布回退时的参数与资源所有权。这里只用同步设备替身。
 * 真实浏览器音轨和宿主节点的失败重开另见 integrated-capture-release.spec.ts。
 */
import { afterEach, expect, test, vi } from 'vitest';

const captureModule = '../../src/sdk/noplugin/player/capture/device-input.js';
const { deviceConstraints, keepSilentVideo, previousVideoConstraints, stopSelectedInput } = await import(captureModule);
const cameraModule = '../../src/sdk/noplugin/player/capture/camera-input.js';
const { cameraEncoderConfig, selectCameraFormat, useCameraFallback, pipeCamera } = await import(cameraModule);
const canvasModule = '../../src/sdk/noplugin/player/capture/canvas-input.js';
const { startCanvasInput } = await import(canvasModule);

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
  expect(previousVideoConstraints(owner)).toBe(false);
  const track = { getSettings: () => ({ width: 640, frameRate: 15 }) };
  const mediaStream = { getVideoTracks: () => [track] };
  expect(previousVideoConstraints({ mediaStream })).toEqual({
    width: 640,
    height: { ideal: 720 },
    frameRate: 15,
    facingMode: 'user',
  });
});

test('换麦即使一条轨道无法停止，也继续释放同流其他轨道、预览引用与旧录音器', () => {
  const failure = new Error('旧轨道停止异常');
  const stop = vi.fn();
  const close = vi.fn();
  const tracks = [
    {
      stop() {
        throw failure;
      },
    },
    { stop },
  ];
  const stream = { getTracks: () => tracks };
  const owner = {
    mediaStream: stream,
    videoElement: { srcObject: stream },
    recorder: { stop, close },
    _pcmRemainder: new Int16Array(159),
  };
  expect(() => stopSelectedInput(owner)).toThrow(failure);
  expect(stop).toHaveBeenCalledTimes(2);
  expect(close).toHaveBeenCalledOnce();
  expect(owner.videoElement.srcObject).toBeNull();
  expect(owner.mediaStream).toBeNull();
  expect(owner.recorder).toBeNull();
  expect(owner._pcmRemainder).toBeUndefined();
  stopSelectedInput(owner);
  expect(close).toHaveBeenCalledOnce();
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
