/**
 * 浏览器本地音频回环。使用合成麦克风、打包的 WASM 编码与解码，原 RTP 包经一个页面私有端口
 * 原样交给纯音频 MspPlayer。喇叭增益为零，只记录时刻、格式与计数，不外发或保存声音。
 */
type Payload = 0 | 8 | 114;
type Recorder = {
  audioContext: AudioContext;
  usingWorklet: boolean;
  status: string;
  getRecordData: () => Int16Array | null;
  onProcess: (blocks: Int16Array[], ...meta: number[]) => void;
};
type Capture = {
  init: (options: object) => Promise<boolean>;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  recorder: Recorder | null;
};
type Player = {
  play: (packet: Uint8Array) => void;
  volume: (value: number) => void;
  getVolume: () => number;
  stop: () => void;
  pcmPlayer: { audioCtx: AudioContext; feed: (pcm: Int16Array) => void };
};
type Module = {
  MspPlayer: new (options: object) => Player;
  VideoCapture: new (options: object) => Capture;
  loadWasm: () => Promise<unknown>;
};
type Marker = { clockMs: number; sample: number };
type Options = { path: string; payload: Payload; fallback: boolean; pulses: number };

/**
 * 三处都用合成源的音频时钟（秒）换算毫秒。排程点另加播放端前方的设备时钟差和起音样本偏移。
 * 由音频信号上升沿顺序匹配，不能把迟到超过一轮的包按墙钟归给下一声。无真实传输和声卡输出测量。
 */
export async function localAudioLoop({ path, payload, fallback, pulses }: Options) {
  const module = (await import(path)) as Module;
  const host = window as Window & { MSP_GLOBAL_WASM_INSTANCE?: unknown };
  const previous = host.MSP_GLOBAL_WASM_INSTANCE;
  const loadStarted = performance.now();
  host.MSP_GLOBAL_WASM_INSTANCE = await module.loadWasm();
  const warmupMs = performance.now() - loadStarted;
  if (!host.MSP_GLOBAL_WASM_INSTANCE) throw new Error('没有可用的编码与解码实例');
  const Native = window.AudioContext;
  const source = new Native();
  const tone = source.createOscillator();
  const volume = source.createGain();
  const stream = source.createMediaStreamDestination();
  tone.frequency.value = 440;
  volume.gain.value = 0;
  tone.connect(volume).connect(stream);
  const devices = navigator.mediaDevices;
  const originalGet = devices.getUserMedia;
  let requests = 0;
  const contexts: AudioContext[] = [];
  const closing: Promise<void>[] = [];
  const channel = new MessageChannel();
  const packets: { sent: number; received?: number }[] = [];
  let received = 0;
  let samples = 0;
  let invalid = 0;
  let previousSequence: number | undefined;
  let previousStamp: number | undefined;
  const lengths = new Set<number>();
  const types = new Set<number>();
  const captured: Marker[] = [];
  const decoded: Marker[] = [];
  const scheduled: Marker[] = [];
  const errors: string[] = [];
  const ssrc = 105031;
  const cid = 304;
  let enableFallback = false;
  let capture: Capture | undefined;
  let player: Player | undefined;
  const rate = 8000;

  /** 以幅值超过满幅 1% 为有信号，先经过至少 100 ms 安静才算下一次起音，避免按正弦过零重复计数。 */
  function detect(markers: Marker[]) {
    let offset = 0;
    let quiet = rate;
    return (data: Int16Array | Float32Array, startMs: number, perSampleMs = 0) => {
      const threshold = data instanceof Int16Array ? 328 : 0.01;
      for (let i = 0; i < data.length; i++) {
        if (Math.abs(data[i]!) > threshold) {
          if (quiet >= rate / 10) markers.push({ clockMs: startMs + i * perSampleMs, sample: offset + i });
          quiet = 0;
        } else quiet++;
      }
      offset += data.length;
    };
  }
  const observeCapture = detect(captured);
  const observeDecoded = detect(decoded);
  const observeScheduled = detect(scheduled);
  /** 等待明确条件，无音频或回调失败时只报告计数与阶段，避免日志出现媒体正文。 */
  async function until(done: () => boolean, stage: string, limitMs = 10000) {
    const start = performance.now();
    while (!done()) {
      if (errors.length || performance.now() - start > limitMs)
        throw new Error(
          stage +
            ' ' +
            JSON.stringify({
              errors,
              packets: packets.length,
              received,
              samples,
              types: [...types],
              counts: [captured.length, decoded.length, scheduled.length],
            }),
        );
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  /** RTP 包头按网络大端读取。序号与采样时标都允许原字段的自然回绕，不依赖 PCM 回调的 cid 计时。 */
  function onData(packet: Uint8Array) {
    if (packet.byteLength < 12) {
      invalid++;
      return;
    }
    const header = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    const sequence = header.getUint16(2);
    const stamp = header.getUint32(4);
    if (previousSequence !== undefined && sequence !== ((previousSequence + 1) & 65535)) invalid++;
    if (previousStamp !== undefined && stamp !== (previousStamp + 160) >>> 0) invalid++;
    if (packet[0]! >> 6 !== 2 || header.getUint32(8) !== ssrc) invalid++;
    previousSequence = sequence;
    previousStamp = stamp;
    lengths.add(packet.byteLength);
    types.add(packet[1]! & 127);
    packets.push({ sent: source.currentTime * 1000 });
    // 跨任务再进共享 WASM，避免在 _EncodePcm 尚未退出时重入 _PushVideoRTPPacket。
    channel.port1.postMessage(packet);
  }

  devices.getUserMedia = async (options) => {
    requests++;
    if (options?.video || !options?.audio) throw new Error('合成麦克风约束异常');
    return stream.stream;
  };
  window.AudioContext = new Proxy(Native, {
    construct(target, args) {
      const context = Reflect.construct(target, args) as AudioContext;
      contexts.push(context);
      const close = context.close.bind(context);
      context.close = () => {
        const pending = close();
        closing.push(pending);
        return pending;
      };
      if (enableFallback && context.audioWorklet) {
        context.audioWorklet.addModule = () => Promise.reject(new Error('模拟录音工作线程不可用'));
      }
      return context;
    },
  });
  try {
    await source.resume();
    tone.start();
    const opening = performance.now();
    player = new module.MspPlayer({
      rtpConfig: { cid },
      showControls: false,
      videoFormat: 'h264',
      playerDebug: { isSavedReceivedPCM: false },
      playerConfig: {
        audioConfig: { inputCodec: 'Int16', channels: 1, sampleRate: rate, flushTime: 20, audioVolume: 0 },
        playConfig: { decodeType: true, systemType: 'window' },
        mediaMode: { video: false, audio: true },
      },
    });
    player.volume(0);
    if (player.getVolume() !== 0) throw new Error('播放端没有静音');
    const pcm = player.pcmPlayer;
    const output = pcm.audioCtx;
    await output.resume();
    const feed = pcm.feed.bind(pcm);
    pcm.feed = (data) => {
      observeDecoded(data, source.currentTime * 1000);
      samples += data.length;
      feed(data);
    };
    // 读取原 BufferSource 的播放时刻，不修改缓冲或重排任何节点。组帧内的起音位置计入排程估计。
    const create = output.createBufferSource.bind(output);
    output.createBufferSource = () => {
      const node = create();
      const start = node.start.bind(node);
      node.start = (when = 0) => {
        const buffer = node.buffer!;
        const ahead = Math.max(0, when - output.currentTime);
        observeScheduled(buffer.getChannelData(0), (source.currentTime + ahead) * 1000, 1000 / buffer.sampleRate);
        start(when);
      };
      return node;
    };
    channel.port2.onmessage = ({ data }) => {
      packets[received++]!.received = source.currentTime * 1000;
      try {
        player!.play(data);
      } catch {
        errors.push('本地 RTP 进入播放端失败');
      }
    };
    enableFallback = fallback;
    capture = new module.VideoCapture({
      preview: false,
      showToast: false,
      audioSourceType: 'mic',
      ssrcAudio: ssrc,
      audioOutputFormat: payload,
      debugH264AndPcm: { debug: false, downloadPCMAndH265: false, rtpARMDataChunks: false },
      onData,
      onError: () => errors.push('采集失败'),
    });
    const active = capture;
    if (!(await active.init({ video: false, audio: { sampleRate: rate, channels: 1 } })))
      throw new Error('合成采集初始化失败');
    await active.start();
    await until(() => active.recorder?.status === 'recording', '等待麦克风');
    const recorder = active.recorder!;
    await recorder.audioContext.resume();
    const process = recorder.onProcess;
    // onProcess 已在原音量和时长计算之后，观察控件本身也占用少量主线程处理时间。
    const captureBase = recorder.getRecordData()?.length ?? 0;
    const initialPackets = packets.length;
    recorder.onProcess = function (blocks, ...meta) {
      observeCapture(blocks[0]!, source.currentTime * 1000);
      process.call(this, blocks, ...meta);
    };
    const openMs = performance.now() - opening;
    const usingWorklet = recorder.usingWorklet;
    const contextRate = recorder.audioContext.sampleRate;
    const startSec = source.currentTime + 0.5;
    const starts: number[] = [];
    for (let i = 0; i < pulses; i++) {
      const tick = startSec + 0.6 * i;
      starts.push(tick * 1000);
      volume.gain.setValueAtTime(0.2, tick);
      volume.gain.setValueAtTime(0, tick + 0.15);
    }
    await until(
      () => scheduled.length >= pulses && source.currentTime > startSec + 0.6 * (pulses - 1) + 0.25,
      '回环起音计数',
      pulses * 800 + 12000,
    );
    await active.stop();
    capture = undefined;
    await until(() => received === packets.length, '端口排空');
    const bytesPerPacket = [...lengths];
    const beforeStop = packets.length;
    await new Promise((done) => setTimeout(done, 200));
    player.stop();
    player = undefined;
    await Promise.all(closing);
    // 热身阶段可能已收到不完整的块。先把录音前缀计入总样本索引，再按每包 160 点定位对应的 RTP 包。
    const aligned = initialPackets === Math.floor(captureBase / 160);
    const marks = starts.map((time, i) => {
      const first = captured[i]!;
      const index = Math.floor((captureBase + first.sample) / 160);
      const packet = aligned ? packets[index] : undefined;
      return {
        inputMs: first.clockMs - time,
        encodedMs: packet ? packet.sent - time : null,
        deliveredMs: packet?.received === undefined ? null : packet.received - time,
        decodedMs: decoded[i]!.clockMs - time,
        scheduledMs: scheduled[i]!.clockMs - time,
      };
    });
    return {
      payload,
      fallback,
      usingWorklet,
      contextRate,
      openMs,
      warmupMs,
      marks,
      bytesPerPacket,
      aligned,
      initialPackets,
      types: [...types],
      requests,
      invalid,
      sent: packets.length,
      received,
      samples,
      errors,
      counts: [captured.length, decoded.length, scheduled.length],
      late: packets.length - beforeStop,
      contexts: contexts.length,
      closed: contexts.filter((c) => c.state === 'closed').length,
    };
  } finally {
    await capture?.stop();
    player?.stop();
    channel.port1.close();
    channel.port2.close();
    devices.getUserMedia = originalGet;
    window.AudioContext = Native;
    host.MSP_GLOBAL_WASM_INSTANCE = previous;
    tone.stop();
    tone.disconnect();
    volume.disconnect();
    for (const track of stream.stream.getTracks()) track.stop();
    await source.close();
  }
}
