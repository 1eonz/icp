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
      if (options?.video) return new MediaStream([first, video]);
      if (requestedVideo.length === 2) throw new DOMException('模拟换麦未授权', 'NotAllowedError');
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
    return {
      connected,
      requestedVideo,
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
      requestedVideo: [true, false, false],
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
