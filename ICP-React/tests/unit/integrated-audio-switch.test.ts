/**
 * 单测使用实际播放器和采集器的设备切换入口，只在硬件边界控制授权结果、采样器就绪和设备时钟。
 * 浏览器组合包的合成轨道另由 integrated-capture-release 覆盖。
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('icp:page-codec', () => ({ default: vi.fn() }));
vi.mock('icp:page-binary', () => ({ default: new Uint8Array() }));

const capturePath = '../../src/sdk/noplugin/player/player/video-capture.js';
const playerPath = '../../src/sdk/noplugin/player/player/video-player.js';
const recorderPath = '../../src/sdk/noplugin/player/player/audio-recorder.js';
const { VideoCapture } = await import(capturePath);
const { MspPlayer } = await import(playerPath);
const { AudioRecorder } = await import(recorderPath);

/** 用稳定的轨道对象区分交接、复用和错误停止。 */
function track(kind: 'video' | 'audio') {
  return {
    kind,
    readyState: 'live',
    stop: vi.fn(function (this: { readyState: string }) {
      this.readyState = 'ended';
    }),
    getSettings: () => ({}),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
}

class Stream extends EventTarget {
  tracks: ReturnType<typeof track>[];
  constructor(tracks: ReturnType<typeof track>[]) {
    super();
    this.tracks = tracks;
  }
  getTracks() {
    return this.tracks;
  }
  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === 'video');
  }
  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === 'audio');
  }
}

const getUserMedia = vi.fn();
const enumerateDevices = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices } });
  vi.stubGlobal('window', {});
  vi.stubGlobal('MediaStream', Stream);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  enumerateDevices.mockResolvedValue([{ deviceId: 'next', kind: 'audioinput' }]);
});

afterEach(() => {
  getUserMedia.mockReset();
  enumerateDevices.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** 预览、视频管线、旧录音器和不足一个包的上行样本都处于使用中。 */
function input() {
  const camera = track('video');
  const previous = track('audio');
  const next = track('audio');
  const recorder = { stop: vi.fn(), close: vi.fn() };
  const mediaStream = new Stream([previous, camera]);
  const videoElement = { srcObject: mediaStream };
  const capture = Object.assign(Object.create(VideoCapture.prototype), {
    mediaStream,
    videoElement,
    recorder,
    debugH264AndPcm: {},
    _pcmRemainder: new Int16Array([1]),
    audioSourceType: 'mic',
    stopSilentAudio: vi.fn(),
    stopSilentVideo: vi.fn(),
    _stopCanvasFallbackCapture: vi.fn(),
    _bindMediaTrackGuard: vi.fn(),
    lang: Object.keys(VideoCapture.MESSAGES)[0],
    showTips: vi.fn(),
  });
  getUserMedia.mockResolvedValue(new Stream([next]));
  return { capture, camera, previous, next, recorder, mediaStream, videoElement };
}

test('换麦拒绝或录音器启动失败时，原音视频、静默配置和 PCM 半包仍然有效', async () => {
  const { capture, camera, previous, next, recorder, mediaStream } = input();
  getUserMedia.mockRejectedValueOnce(new Error('授权失败'));
  vi.spyOn(AudioRecorder.prototype, 'open').mockImplementation(async (...args: unknown[]) => {
    (args[1] as (message: string) => void)('录音器启动失败');
  });
  expect(await capture.switchMicrophone('next')).toBe(false);
  expect(await capture.switchMicrophone('next')).toBe(false);
  expect(capture.mediaStream).toBe(mediaStream);
  expect(capture.recorder).toBe(recorder);
  expect(capture._pcmRemainder[0]).toBe(1);
  expect(capture.stopSilentAudio).not.toHaveBeenCalled();
  expect(camera.stop).not.toHaveBeenCalled();
  expect(previous.stop).not.toHaveBeenCalled();
  expect(recorder.close).not.toHaveBeenCalled();
  expect(next.stop).toHaveBeenCalledTimes(1);
});

test.each([false, true])('换麦仅申请音频且沿用原摄像头、预览和静音状态，静音为 %s', async (paused) => {
  const { capture, camera, previous, videoElement, next, recorder } = input();
  if (paused) capture._audioSilentReason = 'paused';
  const start = vi.spyOn(AudioRecorder.prototype, 'start').mockImplementation(() => {});
  const pause = vi.spyOn(AudioRecorder.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(AudioRecorder.prototype, 'open').mockImplementation(async (...args: unknown[]) => {
    (args[0] as () => void)();
  });
  expect(await capture.switchMicrophone('next')).toBe(true);
  expect(getUserMedia).toHaveBeenCalledWith({
    video: false,
    audio: { deviceId: { exact: 'next' }, echoCancellation: true, noiseSuppression: true },
  });
  expect(capture.mediaStream.getAudioTracks()).toEqual([next]);
  expect(capture.mediaStream.getVideoTracks()).toEqual([camera]);
  expect(capture.videoElement).toBe(videoElement);
  expect(camera.stop).not.toHaveBeenCalled();
  expect(previous.stop).toHaveBeenCalledTimes(1);
  expect(recorder.close).toHaveBeenCalledTimes(1);
  expect(start).toHaveBeenCalledTimes(1);
  expect(pause).toHaveBeenCalledTimes(Number(paused));
  expect(capture.stopSilentAudio).toHaveBeenCalledTimes(Number(!paused));
  expect(capture._pcmRemainder).toBeUndefined();
});

test.each(['挂断', '超时', '再次选择'])(
  '换麦等待录音节点期间%s，原请求迟到不能启动采集或停错当前轨道',
  async (action) => {
    const { capture, next, previous, camera, recorder } = input();
    const start = vi.spyOn(AudioRecorder.prototype, 'start').mockImplementation(() => {});
    const close = vi.spyOn(AudioRecorder.prototype, 'close').mockImplementation(() => {});
    let ready!: () => void;
    vi.spyOn(AudioRecorder.prototype, 'open').mockImplementation(async (...args: unknown[]) => {
      ready = args[0] as () => void;
    });
    const result = capture.switchMicrophone('next');
    await vi.advanceTimersByTimeAsync(0);
    expect(ready).toBeTypeOf('function');
    if (action === '挂断') await capture.stop();
    if (action === '再次选择') expect(await capture.switchMicrophone('missing')).toBe(false);
    if (action === '超时') await vi.advanceTimersByTimeAsync(3000);
    expect(next.stop).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    ready();
    await expect(result).resolves.toBe(false);
    expect(start).not.toHaveBeenCalled();
    expect(previous.stop).toHaveBeenCalledTimes(Number(action === '挂断'));
    expect(camera.stop).toHaveBeenCalledTimes(Number(action === '挂断'));
    expect(recorder.close).toHaveBeenCalledTimes(Number(action === '挂断'));
    expect(vi.getTimerCount()).toBe(0);
  },
);

test('换麦交接后静默清理和旧轨道抛错，仍归还旧录音器且保留新输入和视频', async () => {
  const { capture, next, previous, camera, recorder } = input();
  vi.spyOn(AudioRecorder.prototype, 'open').mockImplementation(async (...args: unknown[]) => {
    (args[0] as () => void)();
  });
  vi.spyOn(AudioRecorder.prototype, 'start').mockImplementation(() => {});
  const fail = () => {
    throw new Error('宿主清理失败');
  };
  capture.stopSilentAudio.mockImplementationOnce(fail);
  previous.stop.mockImplementationOnce(fail);
  expect(await capture.switchMicrophone('next')).toBe(true);
  expect(recorder.close).toHaveBeenCalledTimes(1);
  expect(previous.stop).toHaveBeenCalledTimes(1);
  expect(camera.stop).not.toHaveBeenCalled();
  expect(capture.mediaStream.getAudioTracks()).toEqual([next]);
  expect(next.stop).not.toHaveBeenCalled();
});

test('整通挂断某条轨道停止异常时仍关闭其他轨道、预览和录音器，重复停止不会重复关闭', async () => {
  const { capture, previous, camera, recorder, videoElement } = input();
  const error = new Error('无法停止音频轨');
  previous.stop.mockImplementationOnce(() => {
    throw error;
  });
  await expect(capture.stop()).rejects.toThrow(error);
  expect(camera.stop).toHaveBeenCalledTimes(1);
  expect(videoElement.srcObject).toBeNull();
  expect(capture.mediaStream).toBeNull();
  expect(capture.recorder).toBeNull();
  expect(capture._pcmRemainder).toBeUndefined();
  await capture.stop();
  expect(recorder.close).toHaveBeenCalledTimes(1);
});

test('获取相机能力抛错也应归还临时轨道，静态枚举失败仍返回空列表', async () => {
  const camera = track('video');
  getUserMedia.mockResolvedValueOnce(new Stream([camera])).mockRejectedValue(new Error('权限拒绝'));
  enumerateDevices.mockRejectedValue(new Error('枚举失败'));
  await expect(VideoCapture.getSupportedConstraints()).resolves.toBeNull();
  await expect(VideoCapture.getDevices()).resolves.toEqual({ audioDevices: [], videoDevices: [] });
  expect(camera.stop).toHaveBeenCalledTimes(1);
});

/** 以可关闭的音频上下文模拟浏览器，跟踪所有半成品及已经交给播放器的输出。 */
function speaker() {
  const previous = { destroy: vi.fn(), feed: vi.fn(), getVolume: () => 0.37 };
  const player = Object.assign(Object.create(MspPlayer.prototype), {
    pcmPlayer: previous,
    audioConfig: { inputCodec: 'Int16', channels: 1, sampleRate: 8000 },
  });
  const setSinkId = vi.fn();
  const close = vi.fn();
  window.AudioContext = class {
    setSinkId = setSinkId;
    close = close;
    createGain() {
      return { gain: {}, connect: vi.fn() };
    }
    createAnalyser() {
      return {};
    }
  } as unknown as typeof AudioContext;
  return { previous, player, setSinkId, close };
}

test('新扬声器创建失败和 setSinkId 拒绝时保留旧输出，成功后继承当前音量并按旧约定返回空值', async () => {
  const { previous, player, setSinkId, close } = speaker();
  const Context = window.AudioContext;
  window.AudioContext = class {
    constructor() {
      throw new Error('无法创建');
    }
  } as unknown as typeof AudioContext;
  await expect(player.switchSpeaker('denied')).resolves.toBeUndefined();
  expect(player.pcmPlayer).toBe(previous);
  window.AudioContext = Context;
  setSinkId.mockRejectedValueOnce(new Error('拒绝播放'));
  await player.switchSpeaker('denied');
  expect(player.pcmPlayer).toBe(previous);
  expect(close).toHaveBeenCalledTimes(1);
  expect(previous.destroy).not.toHaveBeenCalled();
  await expect(player.switchSpeaker('ok')).resolves.toBeUndefined();
  expect(previous.destroy).toHaveBeenCalledTimes(1);
  expect(player.pcmPlayer.getVolume()).toBe(0.37);
  player.pcmPlayer.destroy();
  expect(vi.getTimerCount()).toBe(0);
});

test.each([false, true])('选择扬声器未应答时回收候选上下文，后来又切换为 %s', async (replaced) => {
  const { previous, player, setSinkId, close } = speaker();
  let accept!: () => void;
  setSinkId.mockReturnValueOnce(new Promise<void>((resolve) => (accept = resolve)));
  const first = player.switchSpeaker('slow');
  if (replaced) await player.switchSpeaker('current');
  else await vi.advanceTimersByTimeAsync(3000);
  expect(close).toHaveBeenCalledTimes(1);
  accept();
  await first;
  if (replaced) {
    expect(player.pcmPlayer.option.deviceId).toBe('current');
    player.pcmPlayer.destroy();
  } else expect(player.pcmPlayer).toBe(previous);
  expect(previous.destroy).toHaveBeenCalledTimes(Number(replaced));
  expect(vi.getTimerCount()).toBe(0);
});
