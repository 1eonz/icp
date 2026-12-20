/**
 * 浏览器内执行的本地 G.711 播放对照。由 Playwright 注入函数和整数消息表，不依赖页面模块加载器。
 * 纯音频使用页面 WASM 的 play，音视频通过真实解码 Worker 的 114 进入 handleAudioData。
 * 不发起信令、网络通话或录音。扬声器增益始终为零，只回传计数和时长，不带 PCM。
 */
import type { mediaMessages } from '../../src/sdk/protocol/media-messages';
import type { PcmAudioScheduler } from '../../src/runtime/media/pcm-audio-scheduler';

type PcmHost = {
  audioCtx: AudioContext;
  samples: Float32Array | null;
  startTime: number;
  feed: (data: Int16Array) => void;
};
type MediaEvent = { value: { cid: number; format?: string; data?: Uint8Array } };
type Player = {
  pcmPlayer: PcmHost;
  play: (packet: ArrayBuffer) => void;
  handleAudioData: (pcm: Uint8Array, size: number, pts: number, mode: number) => void;
  setMediaMode: (config: MediaEvent, notify: (event: MediaEvent) => void) => void;
  pause: () => unknown;
  getVolume: () => number;
  switchSpeaker: (device?: string) => Promise<void>;
  stop: () => unknown;
};
type AudioPage = Window & {
  MspPlayer: new (config: unknown) => Player;
  __pcmProbes: WeakMap<PcmHost, PcmAudioScheduler>;
};
interface PlaybackOptions {
  workerUrl: string;
  messages: typeof mediaMessages.DATA_TYPE;
  payload: 0 | 8;
  fromWorker: boolean;
  /** 仅单独的 WASM URL 实验读取一次调用栈，正常性能对照不创建大字符串。 */
  inspectStack?: boolean;
}

/** 用原播放链收下稳态、突发、暂停时和恢复后的数据，核对每个包与通知的对应关系。 */
export async function exerciseAudio({ workerUrl, messages, payload, fromWorker, inspectStack }: PlaybackOptions) {
  const host = window as unknown as AudioPage;
  const cid = fromWorker ? 201 : 209;
  const pauseStates: boolean[] = [];
  let stops = 0;
  let played = 0;
  const player = new host.MspPlayer({
    rtpConfig: { cid },
    audioDecodedInWorker: fromWorker,
    showControls: false,
    videoFormat: 'h264',
    playerDebug: { isSavedReceivedPCM: false },
    onPause: (paused: boolean) => pauseStates.push(paused),
    onStop: () => stops++,
    onPlay: () => played++,
    playerConfig: {
      audioConfig: { inputCodec: 'Int16', channels: 1, sampleRate: 8000, flushTime: 20, audioVolume: 0 },
      playConfig: { decodeType: true, systemType: 'window' },
      mediaMode: { video: false, audio: true },
    },
  });
  const pcm = player.pcmPlayer;
  const context = pcm.audioCtx;
  const probe = host.__pcmProbes.get(pcm);
  let worker: Worker | undefined;
  let channel: MessageChannel | undefined;
  let decoderReady = false;
  let failure = '';
  let sent = 0;
  let received = 0;
  let notifications = 0;
  let fed = 0;
  let invalid = 0;
  let runningPeakMs = 0;
  let peakSources = 0;
  let startedSources = 0;
  let disconnected = 0;
  let scheduledPeakMs = 0;
  let stackLength = 0;
  let inlineStack = false;

  /** 原播放器按 samples 和 startTime 计时。两组都不含声卡、网络及解码时间。 */
  function pendingMs() {
    if (probe) return probe.stats.totalPendingMs;
    return ((pcm.samples?.length ?? 0) * 1000) / 8000 + Math.max(0, pcm.startTime - context.currentTime) * 1000;
  }

  /** 只观察已经分配的播放节点。通过实例代理记录实际排程，不替换 Web Audio 的时钟或音频输出。 */
  const createSource = context.createBufferSource.bind(context);
  context.createBufferSource = () => {
    const source = createSource();
    const start = source.start.bind(source);
    source.start = (when = 0) => {
      startedSources++;
      // 对照组恒为一倍速。实验组按实际节点速率计入排程尾部，不能把缩短的部分重复相加。
      const duration = (source.buffer?.duration ?? 0) / source.playbackRate.value;
      const aheadMs = (when + duration - context.currentTime) * 1000;
      scheduledPeakMs = Math.max(scheduledPeakMs, aheadMs);
      start(when);
    };
    const disconnect = source.disconnect.bind(source);
    source.disconnect = () => {
      disconnected++;
      disconnect();
    };
    return source;
  };

  /** PCMU 0xfe/0xfd 和 PCMA 0xd5/0x55 对应已知的两组低幅度值，交替使用便于发现乱序。 */
  function expectedSample(index: number) {
    if (payload === 0) return index % 2 === 0 ? 8 : 16;
    return index % 2 === 0 ? 8 : -8;
  }

  // 暂停只影响本地播放，上传观察仍应完整。检查回调在 feed 之前到达，且原始 PCM 每个采样都正确。
  player.setMediaMode({ value: { cid } }, ({ value }) => {
    if (inspectStack && notifications === 0) {
      // 仅记录一次同步 PCM 回调栈的长度和前缀是否出现，不打印、不保留超长数据 URL。
      const stack = new Error().stack ?? '';
      stackLength = stack.length;
      inlineStack = stack.includes('data:application/wasm;base64,');
    }
    const bytes = value.data;
    if (value.cid !== cid || value.format !== 'PCM' || !bytes || bytes.length !== 320) invalid++;
    else {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 0; i < bytes.byteLength; i += 2) {
        if (view.getInt16(i, true) !== expectedSample(notifications)) invalid++;
      }
    }
    notifications++;
  });
  const feed = pcm.feed.bind(pcm);
  pcm.feed = (data) => {
    if (notifications <= fed || data.length !== 160 || data[0] !== expectedSample(notifications - 1)) invalid++;
    fed++;
    feed(data);
    runningPeakMs = Math.max(runningPeakMs, pendingMs());
    peakSources = Math.max(peakSources, probe?.stats.activeSources ?? 0);
  };

  /** 在本机等待真实异步状态，超时给出最近的计数，禁止把固定睡眠当作解码完成。 */
  async function waitUntil(done: () => boolean, phase: string) {
    const start = performance.now();
    while (!done()) {
      if (failure) throw new Error(failure);
      if (performance.now() - start > 15000) throw new Error(phase + ' 超时 ' + [sent, received, notifications, fed]);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  /** 构造固定 12 字节 RTP 头和 20 ms G.711 数据。每个包的序号和 8 kHz 时间戳独立递增。 */
  function send() {
    const bytes = new Uint8Array(172);
    const view = new DataView(bytes.buffer);
    bytes[0] = 0x80;
    bytes[1] = payload;
    view.setUint16(2, sent + 1);
    view.setUint32(4, 0x01020304 + sent * 160);
    view.setUint32(8, 0x11223344);
    const pair = payload === 0 ? [0xfe, 0xfd] : [0xd5, 0x55];
    bytes.fill(pair[sent % 2]!, 12);
    sent++;
    if (channel) channel.port2.postMessage({ type: messages.RECV_RTP_DATA, data: bytes.buffer }, [bytes.buffer]);
    else player.play(bytes.buffer);
  }

  let stopped = false;
  try {
    await context.resume();
    if (fromWorker) {
      worker = new Worker(workerUrl, { type: 'module' });
      channel = new MessageChannel();
      worker.onerror = () => {
        failure = '解码 Worker 加载或执行失败';
      };
      worker.onmessage = ({ data }) => {
        if (data.type !== messages.AUDIO_DATA) return;
        received++;
        if (data.size !== 320 || data.pts !== cid || data.cid !== cid || data.format !== 'PCM') invalid++;
        player.handleAudioData(data.start, data.size, data.pts, 1);
      };
      channel.port2.onmessage = ({ data }) => {
        if (data.type === messages.DECODE_WORKER_INIT_WASM_OVER) decoderReady = true;
      };
      worker.postMessage({ type: messages.INIT_MESSAGE_CHANNEL, port: channel.port1 }, [channel.port1]);
      worker.postMessage({ type: messages.PROVIDE_MEDIA_DATA_REQUEST, cid, switch: '1', dataType: '0' });
      worker.postMessage({
        type: messages.INIT_WORKER_VIDEO_DECODER,
        cid,
        debug: false,
        mspPlayConfig: {
          decodeMode: 1,
          videoPtType: 102,
          systemType: 0,
          canvasWidth: 640,
          canvasHeight: 360,
          useWebcodecs: false,
        },
      });
      await waitUntil(() => decoderReady, '解码初始化');
    }

    // 稳态 400 ms，随后同一轮任务中连续投递 2 秒的包。两组都使用实际 Web Audio 定时器。
    for (let index = 0; index < 20; index++) {
      send();
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await waitUntil(() => notifications === sent, '稳态解码');
    const steadyPeakMs = runningPeakMs;
    const steadyDrops = probe?.stats.droppedFrames ?? 0;
    for (let index = 0; index < 100; index++) send();
    await waitUntil(() => notifications === sent, '突发解码');
    const burstMs = pendingMs();
    const queuedAfterBurst = probe?.stats.queuedMs ?? ((pcm.samples?.length ?? 0) * 1000) / 8000;
    await new Promise((resolve) => setTimeout(resolve, 200));
    const after200Ms = pendingMs();

    player.pause();
    await waitUntil(() => context.state === 'suspended', '暂停');
    const beforePause = fed;
    send();
    send();
    await waitUntil(() => notifications === sent, '暂停中透传');
    const feedsDuringPause = fed - beforePause;
    player.pause();
    await waitUntil(() => context.state === 'running', '恢复');
    send();
    send();
    await waitUntil(() => notifications === sent, '恢复后透传');
    await new Promise((resolve) => setTimeout(resolve, 60));
    const volume = player.getVolume();
    const beforeSwitch = probe?.stats;

    // 沿用原切换设备入口并传默认设备，不请求真实设备权限。必须新建独立的 PCM 输出和计时器。
    await player.switchSpeaker();
    await waitUntil(() => context.state === 'closed', '切换设备关闭旧上下文');
    const replacement = player.pcmPlayer;
    const nextContext = replacement.audioCtx;
    const nextProbe = host.__pcmProbes.get(replacement);
    // 换扬声器后的两个包同样要先回调后播放，不能只检查旧播放器的计数。
    const nextFeed = replacement.feed.bind(replacement);
    replacement.feed = (data) => {
      if (notifications !== fed + 3 || data.length !== 160 || data[0] !== expectedSample(notifications - 1)) invalid++;
      fed++;
      nextFeed(data);
    };
    await nextContext.resume();
    send();
    send();
    await waitUntil(() => notifications === sent, '切换设备后透传');
    await waitUntil(
      () => (nextProbe ? nextProbe.stats.activeSources > 0 : replacement.samples?.length === 0),
      '切换后排程',
    );
    player.stop();
    stopped = true;
    await waitUntil(() => nextContext.state === 'closed', '挂断关闭新上下文');
    return {
      cid,
      stackLength,
      inlineStack,
      payload,
      fromWorker,
      sent,
      received,
      notifications,
      fed,
      invalid,
      stops,
      played,
      pauseStates,
      feedsDuringPause,
      sampleRate: context.sampleRate,
      steadyPeakMs,
      steadyDrops,
      burstMs,
      queuedAfterBurst,
      after200Ms,
      peakSources,
      scheduledPeakMs,
      startedSources,
      disconnected,
      beforeSwitch,
      afterSwitch: probe?.stats,
      afterStop: nextProbe?.stats,
      volume,
      replaced: replacement !== pcm && nextContext !== context,
    };
  } finally {
    // 成功和失败都关闭独占线程与端口，播放器负责关闭两次创建的上下文。
    channel?.port1.close();
    channel?.port2.close();
    worker?.terminate();
    if (!stopped) player.stop();
  }
}
