/**
 * 多窗口组合版的设备交接。只模拟浏览器选设备的结果，音轨、视频轨、采集、音频节点与编解码均来自本机。
 * 临时站点不连接真实设备或媒体服务器，所有资源先检查 SDK 的归还结果，再由测试撤销合成源。
 */
import { expect, test, type Page } from '@playwright/test';

/** 每个用例使用独立空白宿主。固定加载与 SDK 清单配套的播放器，不经 React 挂载或代理设备操作。 */
async function openPlayer(page: Page, baseURL?: string) {
  const home = new URL('sdk/multi/handoff.html', baseURL);
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === home.origin ? route.continue() : route.abort(),
  );
  await page.routeWebSocket('**/*', (socket) => socket.close());
  await page.route(home.href, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(home.href);
  return new URL('js/msp-plugin.js', home).href;
}

interface Capture {
  init(config: object): Promise<boolean>;
  start(): Promise<void>;
  switchMicrophone(deviceId: string): Promise<boolean>;
  pauseAudio(status: number): void;
  stop(): Promise<void>;
  videoElement: HTMLVideoElement | null;
  mediaStream: MediaStream | null;
  recorder: { status: string; audioContext: AudioContext | null } | null;
  _rtpCbPtr: number | null;
}

/**
 * 用画布和两个不同频率的本地音源模拟视频通话。真实音频只接到合成轨，不接扬声器。
 * 比较每次操作后的新增帧尾和音频序号，防止旧流已静止但最后一帧留在预览中造成误判。
 */
async function switchInput(path: string) {
  const { VideoCapture } = (await import(path)) as { VideoCapture: new (options: object) => Capture };
  const devices = navigator.mediaDevices;
  const get = devices.getUserMedia;
  const enumerate = devices.enumerateDevices;
  const preview = document.createElement('div');
  document.body.appendChild(preview);
  const source = document.createElement('canvas');
  source.width = 320;
  source.height = 180;
  const brush = source.getContext('2d')!;
  const video = source.captureStream(25).getVideoTracks()[0]!;
  const clock = new AudioContext();
  const inputs = [330, 440].map((frequency) => {
    const output = clock.createMediaStreamDestination();
    const oscillator = clock.createOscillator();
    oscillator.frequency.value = frequency;
    oscillator.connect(output);
    oscillator.start();
    return { oscillator, audio: output.stream.getAudioTracks()[0]! };
  });
  const first = inputs[0]!.audio;
  const second = inputs[1]!.audio;
  const requestedVideo: boolean[] = [];
  const requestedAudio: (ConstrainDOMString | undefined)[] = [];
  let picture = 0;
  let audio = 0;
  let voiced = 0;
  let sequence = -1;
  let markers = 0;
  const errors: string[] = [];
  const capture = new VideoCapture({
    preview: true,
    previewElement: preview,
    showToast: false,
    ssrcVideo: 801,
    ssrcAudio: 802,
    microphoneDeviceId: 'previous',
    audioOutputFormat: 0,
    silentConfig: { enable: false },
    onError() {
      errors.push('采集失败');
    },
    /** 只保存计数。PCMU 的正负零分别为 0xff 与 0x7f，静音时的占位包不能当成麦克风泄漏。 */
    onData(packet: Uint8Array | ArrayBuffer) {
      const header =
        packet instanceof Uint8Array
          ? new DataView(packet.buffer, packet.byteOffset, packet.byteLength)
          : new DataView(packet);
      if ((header.getUint8(1) & 127) === 102) {
        if (header.getUint32(8) !== 801) errors.push('视频源变化');
        if (header.getUint8(1) & 128) markers++;
        return;
      }
      if (header.getUint32(8) !== 802) errors.push('音频源变化');
      if ((header.getUint8(1) & 127) !== 0 || header.byteLength !== 172) errors.push('PCMU 包格式异常');
      for (let i = 12; i < header.byteLength; i++) {
        if ((header.getUint8(i) & 127) === 127) continue;
        voiced++;
        break;
      }
      const current = header.getUint16(2);
      if (sequence !== -1 && current !== (sequence + 1) % 65536) errors.push('音频包序号中断');
      sequence = current;
      audio++;
    },
  });
  const painting = setInterval(() => {
    brush.fillStyle = picture++ % 2 ? '#4488aa' : '#22aa11';
    brush.fillRect(0, 0, source.width, source.height);
  }, 40);

  /** 主动静音独立于设备掉线保活开关。换麦期间应继续发送零样本，恢复后则必须有真实波形。 */
  async function observe(stage: string, muted = false) {
    const before = { audio, voiced, markers };
    const deadline = performance.now() + 6000;
    while (markers < before.markers + 3 || audio < before.audio + 3 || (!muted && voiced < before.voiced + 3)) {
      if (performance.now() > deadline)
        throw new Error(stage + ' 未持续出包 ' + JSON.stringify({ before, audio, markers, errors }));
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    if (muted && before.voiced !== voiced) errors.push('换麦后静音失效');
  }

  try {
    devices.enumerateDevices = async () =>
      ['denied', 'next'].map((deviceId) => ({ kind: 'audioinput', deviceId }) as MediaDeviceInfo);
    devices.getUserMedia = async (options) => {
      requestedVideo.push(!!options?.video);
      requestedAudio.push(typeof options?.audio === 'object' ? options.audio.deviceId : undefined);
      if (options?.video) return new MediaStream([first, video]);
      if (requestedVideo.length === 2) throw new DOMException('模拟换麦未授权', 'NotAllowedError');
      // 挂断后的重新申请使用新合成轨，不能把已经结束的第二条轨道交还给采集器。
      if (requestedVideo.length > 3) return clock.createMediaStreamDestination().stream;
      return new MediaStream([second]);
    };
    await clock.resume();
    const videoConstraints = { width: source.width, height: source.height, frameRate: 25 };
    if (!(await capture.init({ videoConstraints }))) throw new Error('合成通话打开失败');
    const local = capture.videoElement;
    const pointer = capture._rtpCbPtr;
    // 逐帧处理器的 start 要到视频流停止后才完成，画布兼容路径则在定时器启动时就返回。
    const sending = capture.start();
    await observe('首次启动');
    const original = capture.recorder!.audioContext!;
    const denied = await capture.switchMicrophone('denied');
    await observe('授权被拒');
    const retained = capture.recorder?.audioContext === original && first.readyState === 'live';
    capture.pauseAudio(0);
    const switched = await capture.switchMicrophone('next');
    await observe('静音中换麦', true);
    const current = capture.recorder!.audioContext!;
    const connected = {
      denied,
      retained,
      switched,
      microphone: capture.mediaStream?.getAudioTracks()[0] === second && first.readyState === 'ended',
      preview: !!local && capture.videoElement === local && local.isConnected && !!local.srcObject,
      video: capture.mediaStream?.getVideoTracks()[0] === video && video.readyState === 'live',
      pointer: !!pointer && pointer === capture._rtpCbPtr,
      paused: capture.recorder?.status === 'paused',
      originalClosed: current !== original && original.state === 'closed',
    };
    capture.pauseAudio(1);
    await observe('恢复采样');
    await capture.stop();
    await sending;
    const stopped = { audio, markers };
    await new Promise((resolve) => setTimeout(resolve, 200));
    // 从浏览器收到的约束检查同一实例重开。临时指定设备只覆盖本次申请，之后仍沿用换麦结果。
    for (const choice of [true, { deviceId: { exact: 'override' } }, true]) {
      if (!(await capture.init({ video: false, audio: choice }))) throw new Error('换麦后重新初始化失败');
      await capture.stop();
    }
    return {
      connected,
      requestedVideo,
      requestedAudio,
      errors,
      stopped: {
        quiet: stopped.audio === audio && stopped.markers === markers,
        tracks: [video, first, second].map((track) => track.readyState),
        closed: current.state === 'closed',
        attached: preview.childElementCount,
        pointer: capture._rtpCbPtr,
      },
    };
  } finally {
    clearInterval(painting);
    devices.getUserMedia = get;
    devices.enumerateDevices = enumerate;
    await capture.stop();
    video.stop();
    for (const { audio, oscillator } of inputs) {
      oscillator.stop();
      audio.stop();
    }
    await clock.close();
    preview.remove();
  }
}

interface Player {
  switchSpeaker(deviceId: string): Promise<void>;
  volume(value: number): void;
  getVolume(): number;
  pause(): void;
  handleAudioData(data: Uint8Array, bytes: number, pts: number, type: number): void;
  pcmPlayer: { audioCtx: AudioContext } | null;
  stop(): void;
}

/**
 * 保留真实的 Web Audio 节点和时钟，模拟系统选择输出时拒绝、成功和一直等待三种状态。
 * 只喂零样本，通过播放节点的 start 核实交接前后仍有声音排程，不向物理设备播放测试音。
 */
async function switchOutput(path: string) {
  const { MspPlayer } = (await import(path)) as { MspPlayer: new (options: object) => Player };
  const NativeAudio = window.AudioContext;
  const devices: AudioContext[] = [];
  const sources = new Map<AudioContext, number>();
  const closing = new Map<AudioContext, Promise<void>>();
  let accept!: () => void;
  window.AudioContext = new Proxy(NativeAudio, {
    construct(target, args) {
      const context = Reflect.construct(target, args) as AudioContext;
      devices.push(context);
      // Firefox 可能在 close 的 Promise 完成后才将 state 更新为 closed。分别检查 SDK 立即发起关闭
      // 和浏览器最终释放两个时点，不能由测试主动 close 来补齐计数。
      const close = context.close.bind(context);
      context.close = () => {
        const pending = close();
        closing.set(context, pending);
        return pending;
      };
      const create = context.createBufferSource.bind(context);
      context.createBufferSource = () => {
        const node = create();
        const start = node.start.bind(node);
        node.start = (...values) => {
          start(...values);
          sources.set(context, (sources.get(context) || 0) + 1);
        };
        return node;
      };
      Object.defineProperty(context, 'setSinkId', {
        async value(id: string) {
          if (id === 'denied') throw new DOMException('模拟输出不可用', 'NotFoundError');
          if (id === 'pending') await new Promise<void>((resolve) => (accept = resolve));
        },
      });
      return context;
    },
  });
  let player: Player | undefined;
  /** 只统计本次送入音频后启动的新播放节点，排除初始化时的预热。 */
  async function scheduled(owner: Player, device: AudioContext) {
    const before = sources.get(device) || 0;
    for (let i = 0; i < 6; i++) owner.handleAudioData(new Uint8Array(320), 320, i * 20, 1);
    const until = performance.now() + 1500;
    while (performance.now() < until && (sources.get(device) || 0) === before) {
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    return (sources.get(device) || 0) > before;
  }
  try {
    player = new MspPlayer({
      audioDecodedInWorker: true,
      playerConfig: { mediaMode: { audio: true, video: false } },
    });
    const original = player.pcmPlayer!.audioCtx;
    player.volume(0.375);
    await player.switchSpeaker('denied');
    const retained = player.pcmPlayer?.audioCtx === original && (await scheduled(player, original));
    player.pause();
    await player.switchSpeaker('selected');
    const next = player.pcmPlayer!.audioCtx;
    const released = closing.get(original);
    await released;
    const replaced = next !== original && !!released && original.state === 'closed' && next.state === 'suspended';
    const volume = player.getVolume();
    player.pause();
    const resumed = await scheduled(player, next);
    const pending = player.switchSpeaker('pending');
    const uninterrupted = player.pcmPlayer?.audioCtx === next && (await scheduled(player, next));
    // 设备尚未返回时直接挂断，必须在系统回执之前结束切换并关闭所有候选图。
    player.stop();
    const stopping = devices.every((device) => closing.has(device));
    await pending;
    await Promise.all(closing.values());
    const retired = stopping && devices.every((device) => device.state === 'closed');
    accept();
    await new Promise((resolve) => setTimeout(resolve, 50));
    return {
      retained,
      replaced,
      volume,
      resumed,
      uninterrupted,
      retired,
      count: devices.length,
      live: !!player.pcmPlayer,
    };
  } finally {
    window.AudioContext = NativeAudio;
    player?.stop();
    for (const device of devices) if (device.state !== 'closed') await device.close();
  }
}

if (process.env.ICP_TEST_INTEGRATED === '1') {
  test('@media-sdk 视频通话换麦拒绝、静音交接与恢复均保留摄像头和上行', async ({ page, baseURL }) => {
    const result = await page.evaluate(switchInput, await openPlayer(page, baseURL));
    expect(result).toEqual({
      connected: {
        denied: false,
        retained: true,
        switched: true,
        microphone: true,
        preview: true,
        video: true,
        pointer: true,
        paused: true,
        originalClosed: true,
      },
      requestedVideo: [true, false, false, false, false, false],
      requestedAudio: ['previous', 'denied', 'next', 'next', 'override', 'next'].map((exact) => ({ exact })),
      errors: [],
      stopped: { quiet: true, tracks: ['ended', 'ended', 'ended'], closed: true, attached: 0, pointer: null },
    });
  });

  test('@media-sdk 扬声器切换拒绝仍可排程，继承暂停与音量并在设备未应答时挂断', async ({ page, baseURL }) => {
    const result = await page.evaluate(switchOutput, await openPlayer(page, baseURL));
    expect(result).toEqual({
      retained: true,
      replaced: true,
      volume: 0.375,
      resumed: true,
      uninterrupted: true,
      retired: true,
      count: 4,
      live: false,
    });
  });
}

/**
 * P3-4 的独立复测。加载组合件的真实采集和编码逻辑，仅替换浏览器设备提供者。
 * 每次申请返回新的合成轨，用非零常量区分麦克风样本和零样本占位，不向声卡或网络输出。
 */
async function observeMutedHandoff({ path, wrapped }: { path: string; wrapped: boolean }) {
  type Input = Capture & { processAudioStream(): Promise<void> };
  const { VideoCapture } = (await import(path)) as { VideoCapture: new (options: object) => Input };
  const devices = navigator.mediaDevices;
  const request = devices.getUserMedia;
  const enumerate = devices.enumerateDevices;
  const clock = new AudioContext();
  const inputs: { marker: ConstantSourceNode; output: MediaStreamAudioDestinationNode }[] = [];
  let packets = 0;
  let voiced = 0;
  let invalid = 0;
  let calls = 0;
  const capture = new VideoCapture({
    showToast: false,
    audioOutputFormat: 0,
    ssrcAudio: 123,
    silentConfig: { enable: false },
    /** 固定 12 字节 RTP 头和 160 字节 PCMU。只统计本路音频，格式异常单计，不能当作静音通过。 */
    onData(data: Uint8Array | ArrayBuffer) {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      if (
        bytes.length !== 172 ||
        bytes[0] !== 0x80 ||
        (bytes[1]! & 127) !== 0 ||
        new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8) !== 123
      ) {
        invalid++;
        return;
      }
      packets++;
      // PCMU 存在正零和负零，任一样本去掉符号位后不等于 127 就表示该包含信号。
      if (bytes.subarray(12).some((byte) => (byte & 127) !== 127)) voiced++;
    },
  });

  /** 给异步录音节点留出初始化时间。未建立有效信号或换麦后始终没有就绪都应单独报错。 */
  async function waitForInput(ready: () => boolean, stage: string) {
    const deadline = performance.now() + 6000;
    while (!ready()) {
      if (performance.now() >= deadline)
        throw new Error(stage + '超时 ' + JSON.stringify({ packets, voiced, invalid }));
      await new Promise((done) => setTimeout(done, 20));
    }
  }

  try {
    devices.enumerateDevices = async () => [{ kind: 'audioinput', deviceId: 'next' } as MediaDeviceInfo];
    devices.getUserMedia = async () => {
      const output = clock.createMediaStreamDestination();
      const marker = clock.createConstantSource();
      inputs.push({ marker, output });
      marker.offset.value = 0.25;
      marker.connect(output);
      marker.start();
      return output.stream;
    };
    if (wrapped) {
      // 宿主只记录调用并转调 SDK，绝不自行启动录音或恢复采集。两组唯一差异是入口函数身份。
      const original = capture.processAudioStream.bind(capture);
      capture.processAudioStream = async () => {
        calls++;
        return original();
      };
    }
    await clock.resume();
    if (!(await capture.init({ video: false, audio: true }))) throw new Error('合成麦克风初始化失败');
    await capture.start();
    await waitForInput(() => capture.recorder?.status === 'recording' && voiced >= 2, '初始信号');
    capture.pauseAudio(0);
    const before = capture.recorder?.status;
    const atPause = voiced;
    const switched = await capture.switchMicrophone('next');
    await waitForInput(() => ['paused', 'recording'].includes(capture.recorder?.status ?? ''), '换麦后录音器');
    // 从发出暂停起就检查非静音包，另要求交接完成后持续有占位包，避免采集彻底中断时误通过。
    const atReady = packets;
    await new Promise((done) => setTimeout(done, 1200));
    const during = { packets: packets - atReady, voiced: voiced - atPause, status: capture.recorder?.status };
    const atResume = voiced;
    capture.pauseAudio(1);
    await waitForInput(() => voiced >= atResume + 2, '恢复信号');
    const resumed = capture.recorder?.status;
    await capture.stop();
    const stopped = packets;
    await new Promise((done) => setTimeout(done, 100));
    const ended = inputs.map(({ output }) => output.stream.getAudioTracks()[0]?.readyState);
    return { before, switched, calls, during, resumed, ended, late: packets - stopped, invalid };
  } finally {
    devices.getUserMedia = request;
    devices.enumerateDevices = enumerate;
    try {
      await capture.stop();
    } finally {
      for (const { marker, output } of inputs) {
        marker.stop();
        marker.disconnect();
        for (const track of output.stream.getTracks()) track.stop();
      }
      await clock.close();
    }
  }
}

/** P2-8 通过原方法观察同步异常。分别执行读写，避免第一处抛错后漏测另一处。 */
async function observeStoppedVolume(path: string) {
  const { MspPlayer } = (await import(path)) as { MspPlayer: new (options: object) => Player };
  const player = new MspPlayer({
    audioDecodedInWorker: true,
    playerConfig: { mediaMode: { audio: true, video: false } },
  });
  /** 区分返回错误对象和同步抛出，测试只回传类型，不将本地异常原文写入报告。 */
  function observe(call: () => unknown) {
    try {
      const result = call();
      return { threw: false, type: result instanceof Error ? 'Error' : typeof result };
    } catch (error) {
      return { threw: true, type: error instanceof Error ? error.name : 'unknown' };
    }
  }
  const inspect = () => [observe(() => player.volume(0.5)), observe(() => player.getVolume())];
  const active = inspect();
  player.stop();
  return { active, stopped: inspect(), released: player.pcmPlayer === null };
}

/**
 * 在合成摄像头已送出一帧之后令逐帧读取失败。先从真实原生写端送入可辨识的测试包，
 * 再由真实画布、页端 WASM 和同一视频轨接管。这里只读取 RTP 头及交付对象类型，不向外发送。
 */
async function recoverCameraPipe(path: string) {
  type Camera = Capture & {
    processVideoStream(): Promise<void>;
    HardEncodeVideoStream: () => TransformStream;
    fallbackVideoEl: HTMLVideoElement | null;
    fallbackTimerId: number | null;
  };
  const { VideoCapture } = (await import(path)) as { VideoCapture: new (options: object) => Camera };
  const source = document.createElement('canvas');
  source.width = 160;
  source.height = 96;
  const brush = source.getContext('2d')!;
  const track = source.captureStream(25).getVideoTracks()[0]!;
  const originalProcessor = Object.getOwnPropertyDescriptor(window, 'MediaStreamTrackProcessor');
  const originalEncoder = Object.getOwnPropertyDescriptor(window, 'VideoEncoder');
  const request = navigator.mediaDevices.getUserMedia;
  const packets: { sequence: number; timestamp: number; last: boolean; buffer: boolean; video: boolean }[] = [];
  let requests = 0;
  let opened = 0;
  let errors = 0;
  let paints = 0;
  const timer = setInterval(() => {
    brush.fillStyle = paints++ % 2 ? '#123456' : '#f2cd89';
    brush.fillRect(0, 0, source.width, source.height);
  }, 40);
  const capture = new VideoCapture({
    showToast: false,
    ssrcVideo: 89,
    dataFormat: 'H264',
    onError() {
      errors++;
    },
    /** 旧原生写端交付独占 ArrayBuffer，软编码接管不能改变其形态、同步源、帧尾或原时钟。 */
    onData(packet: ArrayBuffer | Uint8Array) {
      const view =
        packet instanceof ArrayBuffer
          ? new DataView(packet)
          : new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
      packets.push({
        sequence: view.getUint16(2),
        timestamp: view.getUint32(4),
        last: !!(view.getUint8(1) & 128),
        buffer: packet instanceof ArrayBuffer,
        video: (view.getUint8(1) & 127) === 102 && view.getUint32(8) === 89,
      });
    },
  });
  try {
    navigator.mediaDevices.getUserMedia = async () => {
      requests++;
      return new MediaStream([track]);
    };
    Object.defineProperty(window, 'VideoEncoder', {
      configurable: true,
      value: { isConfigSupported: async () => ({ supported: true }) },
    });
    // 故障固定发生在第一帧写完之后。提前释放写锁，确保观察到的失败来自读取管道。
    Object.defineProperty(window, 'MediaStreamTrackProcessor', {
      configurable: true,
      value: class {
        readable = {
          cancel: async () => {},
          pipeThrough: () => ({
            async pipeTo(target: WritableStream) {
              opened++;
              const writer = target.getWriter();
              try {
                const bytes = new Uint8Array([0, 0, 0, 1, 101, 11, 12]);
                await writer.write({ byteLength: bytes.length, copyTo: (out: Uint8Array) => out.set(bytes) });
              } finally {
                writer.releaseLock();
              }
              throw new Error('模拟逐帧读取中断');
            },
          }),
        };
      },
    });
    capture.HardEncodeVideoStream = () => new TransformStream();
    if (!(await capture.init({ audio: false, video: true }))) throw new Error('合成摄像头初始化失败');
    await capture.processVideoStream();
    const deadline = performance.now() + 6000;
    while (packets.filter((p) => p.last).length < 4 && performance.now() < deadline) {
      await new Promise((done) => setTimeout(done, 20));
    }
    const running = track.readyState === 'live' && capture.fallbackTimerId != null && !!capture.fallbackVideoEl;
    const times = packets.filter((p) => p.last).map((p) => p.timestamp);
    const ordered = packets.every((p, index) => p.sequence === index && p.buffer && p.video);
    await capture.stop();
    const count = packets.length;
    await new Promise((done) => setTimeout(done, 120));
    return {
      requests,
      opened,
      running,
      errors,
      ordered,
      times: times.slice(0, 4),
      stopped: track.readyState === 'ended' && !capture.fallbackVideoEl && capture.fallbackTimerId == null,
      late: packets.length - count,
    };
  } finally {
    clearInterval(timer);
    navigator.mediaDevices.getUserMedia = request;
    if (originalProcessor) Object.defineProperty(window, 'MediaStreamTrackProcessor', originalProcessor);
    else Reflect.deleteProperty(window, 'MediaStreamTrackProcessor');
    if (originalEncoder) Object.defineProperty(window, 'VideoEncoder', originalEncoder);
    else Reflect.deleteProperty(window, 'VideoEncoder');
    await capture.stop();
    track.stop();
  }
}

/**
 * 模拟已经授权的麦克风在创建音频上下文时故障。用真实 WASM 观察零样本占位，
 * 恢复浏览器构造器后复用原轨重新打开，不能重申请设备或在成功后继续发送双路。
 */
async function recoverMicNode(path: string) {
  type Input = Capture & {
    processAudioStream(): Promise<void>;
    silentAudioTimerId: number | null;
    _audioSilentActive: boolean;
  };
  const { VideoCapture } = (await import(path)) as { VideoCapture: new (options: object) => Input };
  const Native = window.AudioContext;
  const clock = new Native();
  const output = clock.createMediaStreamDestination();
  const source = clock.createConstantSource();
  source.offset.value = 0.25;
  source.connect(output);
  source.start();
  const track = output.stream.getAudioTracks()[0]!;
  const request = navigator.mediaDevices.getUserMedia;
  let requests = 0;
  let total = 0;
  let voiced = 0;
  let invalid = 0;
  const capture = new VideoCapture({
    audioSourceType: 'mic',
    showToast: false,
    ssrcAudio: 67,
    audioOutputFormat: 0,
    silentConfig: { enable: true },
    /** 短包、错误载荷类型或错误话路都不得算作正常占位。 */
    onData(data: Uint8Array) {
      if (
        data.byteLength !== 172 ||
        (data[1]! & 127) !== 0 ||
        new DataView(data.buffer, data.byteOffset).getUint32(8) !== 67
      ) {
        invalid++;
        return;
      }
      total++;
      if (data.subarray(12).some((byte) => (byte & 127) !== 127)) voiced++;
    },
  });
  try {
    navigator.mediaDevices.getUserMedia = async () => {
      requests++;
      return output.stream;
    };
    await clock.resume();
    if (!(await capture.init({ video: false, audio: true }))) throw new Error('合成音频初始化失败');
    window.AudioContext = new Proxy(Native, {
      construct() {
        throw new DOMException('模拟录音图不可用', 'NotSupportedError');
      },
    });
    await capture.start();
    await new Promise((done) => setTimeout(done, 200));
    const fallback = capture.recorder === null && capture.silentAudioTimerId != null && total >= 3 && voiced === 0;
    window.AudioContext = Native;
    await capture.processAudioStream();
    const deadline = performance.now() + 6000;
    while (voiced < 3 && performance.now() < deadline) await new Promise((done) => setTimeout(done, 20));
    const resumed = capture.recorder?.status === 'recording' && !capture._audioSilentActive && voiced >= 3;
    await capture.stop();
    const count = total;
    await new Promise((done) => setTimeout(done, 100));
    return { fallback, resumed, requests, invalid, late: total - count, ended: track.readyState === 'ended' };
  } finally {
    window.AudioContext = Native;
    navigator.mediaDevices.getUserMedia = request;
    await capture.stop();
    source.stop();
    source.disconnect();
    track.stop();
    await clock.close();
  }
}

// 两种静音路径和停止后音量调用均加入组合件常规回归，仍可用问题编号单独筛选。
if (process.env.ICP_TEST_INTEGRATED === '1') {
  test('@media-sdk P1-1 麦克风节点故障后用零样本保活，原轨重试后恢复采集', async ({ page, baseURL }) => {
    const result = await page.evaluate(recoverMicNode, await openPlayer(page, baseURL));
    expect(result).toEqual({ fallback: true, resumed: true, requests: 1, invalid: 0, late: 0, ended: true });
  });

  test('@media-sdk P1-2 逐帧管道故障转画布，沿用原生上行格式与时钟', async ({ page, baseURL }) => {
    const result = await page.evaluate(recoverCameraPipe, await openPlayer(page, baseURL));
    expect(result).toEqual({
      requests: 1,
      opened: 1,
      running: true,
      errors: 0,
      ordered: true,
      times: [3000, 6000, 9000, 12000],
      stopped: true,
      late: 0,
    });
  });

  for (const wrapped of [false, true]) {
    const label = wrapped ? '宿主转调' : '内置处理器';
    test('@media-sdk P3-4 ' + label + '静音换麦持续发送占位包且恢复后有信号', async ({ page, baseURL }) => {
      const result = await page.evaluate(observeMutedHandoff, { path: await openPlayer(page, baseURL), wrapped });
      expect(result).toMatchObject({
        before: 'paused',
        switched: true,
        calls: wrapped ? 2 : 0,
        resumed: 'recording',
        ended: ['ended', 'ended'],
        late: 0,
        invalid: 0,
      });
      expect(result.during.packets).toBeGreaterThan(2);
      expect(result.during).toMatchObject({ voiced: 0, status: 'paused' });
    });
  }

  test('@media-sdk P2-8 停止后读写音量均不抛出同步异常', async ({ page, baseURL }) => {
    const result = await page.evaluate(observeStoppedVolume, await openPlayer(page, baseURL));
    expect(result.released).toBe(true);
    expect(result.active).toEqual([
      { threw: false, type: 'undefined' },
      { threw: false, type: 'number' },
    ]);
    // 返回同步错误对象，不再访问已回收的语言字段。页面对错误值的处理另由设备单测检查。
    expect(result.stopped).toEqual([
      { threw: false, type: 'Error' },
      { threw: false, type: 'Error' },
    ]);
  });
}
