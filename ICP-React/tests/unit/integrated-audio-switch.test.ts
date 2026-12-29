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
    microphoneDeviceId: 'previous',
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
  expect(capture.microphoneDeviceId).toBe('previous');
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
  expect(capture.microphoneDeviceId).toBe('next');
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
    expect(capture.microphoneDeviceId).toBe('previous');
    expect(start).not.toHaveBeenCalled();
    expect(previous.stop).toHaveBeenCalledTimes(Number(action === '挂断'));
    expect(camera.stop).toHaveBeenCalledTimes(Number(action === '挂断'));
    expect(recorder.close).toHaveBeenCalledTimes(Number(action === '挂断'));
    expect(vi.getTimerCount()).toBe(0);
  },
);

/** 宿主处理器在交接后仍可异步失败或被下一次选择取代。只有最后成功的调用可以写入下次 init 的首选项。 */
test.each(['拒绝', '被取代', '成功'] as const)('宿主音频处理器%s时只记住成功且仍有效的麦克风', async (stage) => {
  const { capture } = input();
  let complete!: () => void;
  capture.processAudioStream = vi.fn().mockImplementationOnce(
    () =>
      new Promise<void>((resolve, reject) => {
        complete = stage === '拒绝' ? () => reject(new Error('采样失败')) : resolve;
      }),
  );
  const first = capture.switchMicrophone('next');
  await vi.advanceTimersByTimeAsync(0);
  expect(capture.microphoneDeviceId).toBe('previous');
  if (stage === '被取代') {
    enumerateDevices.mockResolvedValueOnce([{ deviceId: 'latest', kind: 'audioinput' }]);
    getUserMedia.mockResolvedValueOnce(new Stream([track('audio')]));
    expect(await capture.switchMicrophone('latest')).toBe(true);
  }
  complete();
  expect(await first).toBe(stage === '成功');
  const expected = { 拒绝: 'previous', 被取代: 'latest', 成功: 'next' };
  expect(capture.microphoneDeviceId).toBe(expected[stage]);
  await capture.stop();
});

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
  expect(capture.microphoneDeviceId).toBe('next');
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

/**
 * 只替换录音节点的打开时机，保留 VideoCapture 的暂停、恢复、保活、设备交接和清理。
 * 用首个样本的标记区分每 20 ms 的静音和真实采样，不依赖浏览器声卡或墙钟。
 */
function controlledMic() {
  const { capture, next, previous } = input();
  const ready: (() => void)[] = [];
  const fail: ((message: string) => void)[] = [];
  const heap = new Int8Array(2048);
  const samples: number[] = [];
  const onError = vi.fn();
  const allocate = vi.fn(() => 32);
  const free = vi.fn();
  const encode = vi.fn((address: number) => {
    samples.push(heap[address]!);
  });
  Object.assign(capture, {
    wasmInstance: { HEAP8: heap, _malloc: allocate, _free: free, _EncodePcm: encode },
    recorder: null,
    audioOutputFormat: 0,
    ssrcAudio: 42,
    silentConfig: { enable: true, audio: { type: 'silence' } },
    _silentLog: vi.fn(),
    _silentDbg: vi.fn(),
    _isMicPermissionDenied: () => false,
    onError,
    stopSilentAudio: VideoCapture.prototype.stopSilentAudio,
  });
  const open = vi.spyOn(AudioRecorder.prototype, 'open').mockImplementation(async (...args: unknown[]) => {
    ready.push(args[0] as () => void);
    fail.push(args[1] as (message: string) => void);
  });
  // 不连接真实节点。根据录音器自身状态做切换，向 onProcess 注入已经到达主线程的迟到数据。
  const start = vi.spyOn(AudioRecorder.prototype, 'start').mockImplementation(function (this: { status: string }) {
    this.status = 'recording';
  });
  vi.spyOn(AudioRecorder.prototype, 'resume').mockImplementation(function (this: { status: string }) {
    if (this.status === 'paused') this.status = 'recording';
  });
  return { capture, ready, fail, open, start, samples, allocate, encode, free, next, previous, onError };
}

test.each(['暂停', '恢复', '挂断'])('录音节点就绪前%s，按最新操作决定是否发送样本', async (action) => {
  const { capture, ready, start, samples } = controlledMic();
  await capture.processAudioStream();
  const recorder = capture.recorder;
  capture.pauseAudio(0);
  if (action === '恢复') capture.pauseAudio(1);
  if (action === '挂断') await capture.stop();
  ready[0]!();
  recorder.onProcess?.([new Int16Array(160).fill(11)]);
  expect(start).toHaveBeenCalledTimes(Number(action !== '挂断'));
  expect(samples.filter((value) => value === 11)).toHaveLength(Number(action === '恢复'));
  if (action === '暂停') {
    expect(recorder.status).toBe('paused');
    expect(capture._audioSilentReason).toBe('paused');
    expect(vi.getTimerCount()).toBe(1);
  }
  await capture.stop();
  expect(vi.getTimerCount()).toBe(0);
});

test('静音缓冲申请失败后包装换麦仍不送采样，恢复后才重新放行，挂断不继承暂停', async () => {
  const { capture, ready, allocate, samples } = controlledMic();
  const original = capture.processAudioStream.bind(capture);
  capture.processAudioStream = vi.fn(() => original());
  await capture.processAudioStream();
  ready[0]!();
  allocate.mockReturnValueOnce(0);
  capture.pauseAudio(0);
  expect(capture._audioSilentActive).toBe(false);
  expect(capture._audioSilentReason).toBeNull();
  expect(await capture.switchMicrophone('next')).toBe(true);
  ready[1]!();
  const recorder = capture.recorder;
  recorder.onProcess([new Int16Array(160).fill(9)]);
  expect(recorder.status).toBe('paused');
  expect(samples).not.toContain(9);
  capture.pauseAudio(1);
  recorder.onProcess([new Int16Array(160).fill(7)]);
  expect(samples.at(-1)).toBe(7);
  capture.pauseAudio(0);
  await capture.stop();
  capture.mediaStream = new Stream([track('audio')]);
  await capture.processAudioStream();
  ready[2]!();
  expect(capture.recorder.status).toBe('recording');
  await capture.stop();
});

test('首个真实包同步触发暂停，丢弃同一批后续样本和半包，避免恢复时出现旧声音', async () => {
  const { capture, ready, samples, encode } = controlledMic();
  await capture.processAudioStream();
  ready[0]!();
  encode.mockImplementationOnce(() => capture.pauseAudio(0));
  capture.recorder.onProcess([new Int16Array(350).fill(5)]);
  expect(capture._pcmRemainder).toBeUndefined();
  expect(samples.every((sample) => sample === 0)).toBe(true);
  capture.pauseAudio(1);
  capture.recorder.onProcess([new Int16Array(160).fill(6)]);
  expect(samples.at(-1)).toBe(6);
  await capture.stop();
});

test.each(['回调', '抛错', '拒绝', '启动失败'])(
  '麦克风录音节点%s时关闭故障图并继续零样本，重试成功后只留新采样',
  async (mode) => {
    const { capture, open, ready, fail, samples, start, previous } = controlledMic();
    const close = vi.spyOn(AudioRecorder.prototype, 'close');
    if (mode === '抛错')
      open.mockImplementationOnce(() => {
        throw new Error('open');
      });
    if (mode === '拒绝') open.mockRejectedValueOnce(new Error('open'));
    if (mode === '启动失败')
      start.mockImplementationOnce(() => {
        throw new Error('start');
      });
    await capture.processAudioStream();
    if (mode === '回调') fail[0]!('open');
    if (mode === '启动失败') ready[0]!();
    await vi.advanceTimersByTimeAsync(40);
    expect(capture.recorder).toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
    expect(previous.stop).not.toHaveBeenCalled();
    expect(samples).toEqual([0, 0, 0]);
    await capture.processAudioStream();
    expect(capture._audioSilentActive).toBe(true);
    ready.at(-1)!();
    expect(capture._audioSilentActive).toBe(false);
    expect(capture.recorder.status).toBe('recording');
    expect(vi.getTimerCount()).toBe(0);
    await capture.stop();
  },
);

test('录音器迟到的失败和成功回调均不能影响已经接管的同路输入', async () => {
  const { capture, fail, ready, start, samples } = controlledMic();
  await capture.processAudioStream();
  await capture.processAudioStream();
  ready[1]!();
  const recorder = capture.recorder;
  fail[0]!('late');
  ready[0]!();
  expect(start).toHaveBeenCalledTimes(1);
  expect(capture.recorder).toBe(recorder);
  expect(samples).toEqual([]);
  await capture.stop();
});

test.each(['disabled', 'denied'])('录音失败时遵守已有的保活限制 %s', async (mode) => {
  const { capture, fail, samples } = controlledMic();
  capture.silentConfig.enable = mode !== 'disabled';
  capture._isMicPermissionDenied = () => mode === 'denied';
  await capture.processAudioStream();
  fail[0]!('unavailable');
  expect(capture.recorder).toBeNull();
  expect(samples).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
  await capture.stop();
});

/** 宿主延后转调时仍在换麦，按真正就绪前最后一次暂停、恢复或退出决定采样资格。 */
test.each(['保持静音', '恢复', '挂断'])('宿主等待中%s，旧操作不能自行恢复声音或在挂断后重开', async (action) => {
  const { capture, ready, samples, start } = controlledMic();
  await capture.processAudioStream();
  ready[0]!();
  capture.pauseAudio(0);
  const original = capture.processAudioStream.bind(capture);
  let proceed!: () => void;
  capture.processAudioStream = vi.fn(async () => {
    await new Promise<void>((resolve) => {
      proceed = resolve;
    });
    await original();
  });
  const pending = capture.switchMicrophone('next');
  await vi.advanceTimersByTimeAsync(0);
  expect(capture.processAudioStream).toHaveBeenCalledTimes(1);
  if (action === '恢复') capture.pauseAudio(1);
  if (action === '挂断') await capture.stop();
  proceed();
  expect(await pending).toBe(action !== '挂断');
  if (action === '挂断') {
    expect(ready).toHaveLength(1);
    expect(start).toHaveBeenCalledTimes(1);
    expect(capture.recorder).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    return;
  }
  ready[1]!();
  capture.recorder.onProcess([new Int16Array(160).fill(12)]);
  expect(samples.includes(12)).toBe(action === '恢复');
  expect(capture.recorder.status).toBe(action === '恢复' ? 'recording' : 'paused');
  await capture.stop();
  expect(vi.getTimerCount()).toBe(0);
});

/** 模拟编码器每次都抛错。首帧立即编码，之后每 20 ms 再试，日志不能连带限制编码或影响新一轮。 */
test('零样本连续失败每五秒只报告一次，重开立即报告且停流后没有延迟任务', async () => {
  const { capture, encode, free } = controlledMic();
  encode.mockImplementation(() => {
    throw new Error('不可输出的模拟设备信息');
  });
  // 首帧同步执行，日志抛错若泄漏会导致下面的 20 ms 发送定时器根本没有启动。
  vi.mocked(console.error).mockImplementationOnce(() => {
    throw new Error('宿主不接收日志');
  });
  capture.startSilentAudio('paused');
  vi.advanceTimersByTime(4999);
  expect(encode).toHaveBeenCalledTimes(250);
  expect(console.error).toHaveBeenCalledExactlyOnceWith('[Silent][audio] encode zero pcm error');
  vi.advanceTimersByTime(1);
  expect(encode).toHaveBeenCalledTimes(251);
  expect(console.error).toHaveBeenCalledTimes(2);
  capture.stopSilentAudio('stopped');
  capture.startSilentAudio('paused');
  expect(console.error).toHaveBeenCalledTimes(3);
  await capture.stop();
  expect(encode).toHaveBeenCalledTimes(252);
  expect(free).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

/** 文件补音从一次回调中拆出多帧。异常后仍只保留不足 160 个采样的尾部，后续回调能继续拼帧。 */
test('文件补音编码异常跨回调限频，尾部样本继续参与下一包', async () => {
  const { capture, encode, free } = controlledMic();
  capture.silentConfig.audio = { type: 'file', content: 'local-fixture' };
  encode.mockImplementation(() => {
    throw new Error('不可输出的模拟文件路径');
  });
  capture.startSilentAudio('no-device');
  capture._encodeSilentPcm(new Int16Array(3 * 160 + 80));
  expect(encode).toHaveBeenCalledTimes(3);
  capture._encodeSilentPcm(new Int16Array(80));
  expect(encode).toHaveBeenCalledTimes(4);
  expect(console.error).toHaveBeenCalledExactlyOnceWith('[Silent][audio] encode source pcm error');
  await capture.stop();
  expect(free).toHaveBeenCalledExactlyOnceWith(32);
  expect(vi.getTimerCount()).toBe(0);
});

test('零样本分配时同步停掉并重开，只归还旧代新取得的地址', async () => {
  const { capture, allocate, free } = controlledMic();
  // 内层重开取得默认地址 32。外层随后返回的 96 必须立即归还，不能覆盖仍在周期发送的 32。
  allocate.mockImplementationOnce(() => {
    capture.stopSilentAudio('stopped');
    capture.startSilentAudio('paused');
    return 96;
  });
  capture.pauseAudio(0);
  expect(capture._silentAudioPcmPtr).toBe(32);
  expect(free.mock.calls).toEqual([[96]]);
  expect(vi.getTimerCount()).toBe(1);
  await capture.stop();
  expect(free.mock.calls).toEqual([[96], [32]]);
  expect(vi.getTimerCount()).toBe(0);
});

test('设备掉线配置了文件保活，录音图失败也只允许零样本，暂停和恢复不得擅自播放文件', async () => {
  const { capture, fail, samples } = controlledMic();
  capture.silentConfig.audio = { type: 'file', content: 'local' };
  capture._startSilentAudioFromSource = vi.fn();
  await capture.processAudioStream();
  fail[0]!('node');
  capture.pauseAudio(0);
  capture.pauseAudio(1);
  await vi.advanceTimersByTimeAsync(40);
  expect(samples.length).toBeGreaterThan(1);
  expect(samples.every((value) => value === 0)).toBe(true);
  expect(capture._startSilentAudioFromSource).not.toHaveBeenCalled();
  await capture.stop();
});

test.each(['NotAllowedError', 'SecurityError'])('录音器拒绝 %s 时不自动开启无设备保活', async (name) => {
  const { capture, open, samples } = controlledMic();
  open.mockRejectedValueOnce(new DOMException('测试拒绝', name));
  await capture.processAudioStream();
  await vi.advanceTimersByTimeAsync(40);
  expect(capture.recorder).toBeNull();
  expect(samples).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
  await capture.stop();
});

/** onStop 执行时旧节点可能还在，异步布局回调抵达时节点已经清空。两个阶段都不能重新挂载。 */
test('播放器运行中可挂载和切换适配模式，停止期间重入及释放后迟到调用都安全返回', () => {
  const appendChild = vi.fn();
  const config = { videoFitMode: 'contain' };
  const player = Object.assign(Object.create(MspPlayer.prototype), {
    mediaMode: { video: true },
    containerBox: { appendChild },
    canvas: {},
    playConfig: config,
    stopStatus: false,
  });
  player.mount();
  player.setVideoFitMode('fill');
  expect(appendChild).toHaveBeenCalledExactlyOnceWith(player.canvas);
  expect(config.videoFitMode).toBe('fill');

  player.stopStatus = true;
  player.mount();
  player.setVideoFitMode('contain');
  expect(appendChild).toHaveBeenCalledTimes(1);
  expect(config.videoFitMode).toBe('fill');
  player.containerBox = player.canvas = player.playConfig = null;
  expect(player.mount()).toBeUndefined();
  expect(player.setVideoFitMode('contain')).toBeUndefined();
});

/** 停止后不再持有语言环境或设备。直接调用仍沿用播放器返回 Error 的同步形式。 */
test.each(['zh-CN', 'en-US', null, 'unknown'])('无播放节点时音量接口用可用语言返回错误对象 %s', (lang) => {
  const player = Object.assign(Object.create(MspPlayer.prototype), { pcmPlayer: null, lang });
  const expected = MspPlayer.i18n[lang === 'en-US' ? lang : 'zh-CN'].pcmPlayerNotInit;
  expect(player.getVolume()).toEqual(new Error(expected));
  expect(player.volume(0.5)).toEqual(new Error(expected));
});

/** 逐帧管道拒绝时只允许当前仍存活的相机借用一次画布，挂断或换代优先。 */
test.each(['拒绝', '构造失败', '掉线', '挂断', '换代'])('摄像头输入%s时按轨道与本代资格恢复', async (mode) => {
  const { capture, camera, previous } = input();
  let reject!: (error: Error) => void;
  const cancel = vi.fn(async () => {});
  const output = new Promise<void>((_, fail) => {
    reject = fail;
  });
  // 构造失败不会到达 pipeTo，只有真正进入管道后才拒绝，防止生成无消费方的拒绝。
  vi.stubGlobal(
    'MediaStreamTrackProcessor',
    class {
      constructor() {
        if (mode === '构造失败') throw new Error('测试构造失败');
      }
      readable = { cancel, pipeThrough: () => ({ pipeTo: () => output }) };
    },
  );
  const canvas = vi.fn();
  const silent = vi.fn();
  Object.assign(capture, {
    dataFormat: VideoCapture.COVERT_DATA_FORMAT.YUV,
    SoftEncodeVideoStream: vi.fn(() => ({})),
    processVideoStreamByCanvas: canvas,
    _fallbackToSilentVideo: silent,
  });
  // 实际构造器会在每个输入上登记写端，从这里取得新的 AbortController。
  const sessionPath = '../../src/sdk/noplugin/player/capture/session.js';
  const { camera: streams } = await import(sessionPath);
  streams.sinks(capture, () => {});
  const job = capture.processVideoStream();
  if (mode === '挂断') await capture.stop();
  if (mode === '换代') streams.begin(capture);
  if (mode === '掉线') camera.readyState = 'ended';
  if (mode !== '构造失败') reject(new Error('测试管道失败'));
  await job;
  expect(canvas).toHaveBeenCalledTimes(Number(mode === '拒绝' || mode === '构造失败'));
  expect(silent).toHaveBeenCalledTimes(Number(mode === '掉线'));
  if (mode !== '挂断') expect(previous.stop).not.toHaveBeenCalled();
  await capture.stop();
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
