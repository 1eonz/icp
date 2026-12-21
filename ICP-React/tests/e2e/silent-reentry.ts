/**
 * 在本机隔离页驱动 .090 的静音保活。使用合成的 PCMA 编码出口和真实 VideoCapture 交付函数，
 * 让上级在第一包里停流、同对象重开，或在发送条件检查时取消。只记录计数，不调用设备或传输接口。
 */
interface Capture {
  wasmInstance: object;
  silentAudioTimerId: number | null;
  silentAudioRecorder: { onProcess: (data: Int16Array[]) => void } | null;
  _silentAudioRemainder: Int16Array | null;
  startSilentAudio: (reason: string) => void;
  stopSilentAudio: (reason: string) => void;
  handleRtpData: (address: number, length: number) => void;
  setSendGate: (test: () => boolean) => void;
  stop: () => Promise<void>;
}

/** 同步部分不等真实时钟。每轮保留浏览器原计时器的编号，额外手动调用一次已排队的回调。 */
export async function exerciseSilentReentry(path: string) {
  const { VideoCapture } = (await import(path)) as { VideoCapture: new (options: object) => Capture };
  const schedule = window.setInterval;
  const cancel = window.clearInterval;
  const fetch = window.fetch;
  const timers = new Map<number, () => void>();
  const pending: Promise<void>[] = [];
  const owners: Capture[] = [];
  // 只观察本次保活的 20 ms 间隔，不改变计时参数。最外层 finally 负责回收旧版遗留的计时器。
  window.setInterval = new Proxy(schedule, {
    apply(original, receiver, args) {
      const id = Reflect.apply(original, receiver, args) as number;
      if (args[1] === 20) timers.set(id, args[0]);
      return id;
    },
  });
  window.clearInterval = new Proxy(cancel, {
    apply(original, receiver, args) {
      timers.delete(args[0]);
      return Reflect.apply(original, receiver, args);
    },
  });
  // 文件只负责创建真实录音器，合成样本从其 onProcess 入口同步送入。所有录音器关闭后再完成本次请求，
  // 避免把悬空 Promise 当成没有迟到通知的证据，也不加载外部素材。
  let releaseWave!: (response: Response) => void;
  const wave = new Promise<Response>((resolve) => {
    releaseWave = resolve;
  });
  window.fetch = (url, init) => (url === 'local-wave' ? wave : fetch.call(window, url, init));

  /** 所有轮次都复用地址 32。指针相等不能作为同一代仍可发送的依据。 */
  function run(mode: 'stop' | 'restart' | 'late' | 'gate' | 'source') {
    const heap = new Int8Array(1024);
    let live = false;
    let input = 0;
    let freed = 0;
    let invalid = 0;
    let packets = 0;
    const audio = mode === 'source' ? { type: 'file', content: 'local-wave' } : { type: 'silence' };
    const capture = new VideoCapture({
      audioOutputFormat: 8,
      showToast: false,
      silentConfig: { enable: true, audio },
      onData() {
        packets++;
        if (packets !== 1) return;
        if (mode === 'stop' || mode === 'source') pending.push(capture.stop());
        if (mode === 'restart') {
          capture.stopSilentAudio('stopped');
          capture.startSilentAudio('paused');
        }
      },
    });
    owners.push(capture);
    capture.wasmInstance = {
      HEAP8: heap,
      _malloc(length: number) {
        if (length !== 320 || live) throw new Error('静音保活分配未配对');
        live = true;
        input++;
        return 32;
      },
      _free(address: number) {
        if (address !== 32 || !live) throw new Error('静音保活重复归还');
        live = false;
        freed++;
      },
      _EncodePcm(address: number, length: number) {
        // 用替身记录失效输入。永远不把它交给真正的原生模块。
        if (!live || address !== 32 || length !== 320) {
          invalid++;
          return;
        }
        heap[512] = -128;
        heap[513] = 8;
        capture.handleRtpData(512, 172);
      },
    };
    if (mode === 'gate')
      capture.setSendGate(() => {
        capture.stopSilentAudio('stopped');
        return true;
      });
    capture.startSilentAudio(mode === 'source' ? 'no-device' : 'paused');
    if (mode === 'source') {
      if (!capture.silentAudioRecorder) throw new Error('缺少合成文件录音器');
      capture.silentAudioRecorder.onProcess([new Int16Array(479).fill(18)]);
    }
    if (mode === 'late') {
      const queued = timers.get(capture.silentAudioTimerId!);
      if (!queued) throw new Error('未安装第一代保活定时器');
      capture.stopSilentAudio('stopped');
      capture.startSilentAudio('paused');
      queued();
    }
    const during = timers.size;
    const remainder = capture._silentAudioRemainder?.length ?? 0;
    capture.stopSilentAudio('stopped');
    const remaining = timers.size;
    // 先记录实际残留，再兜底清理，防止旧版故障向下一轮串包。
    for (const id of timers.keys()) window.clearInterval(id);
    return { packets, input, freed, invalid, during, remaining, remainder };
  }

  try {
    const results = {
      stop: run('stop'),
      restart: run('restart'),
      late: run('late'),
      gate: run('gate'),
      source: run('source'),
    };
    await Promise.all(pending);
    return results;
  } finally {
    try {
      await Promise.all(owners.map((capture) => capture.stop()));
    } finally {
      for (const id of timers.keys()) cancel.call(window, id);
      window.setInterval = schedule;
      window.clearInterval = cancel;
      window.fetch = fetch;
      releaseWave(new Response());
    }
  }
}

/** 使用保活原有的第一帧缓存与周期回放。两个合成 RTP 包只用来触发分片标志和回调，不能作为可解码图像。 */
export async function exerciseSilentVideo({ path, gop }: { path: string; gop: number }) {
  interface Video {
    wasmInstance: object;
    frameWidth: number;
    frameHeight: number;
    _silentVideoRequired: boolean;
    _silentVideoCache: Uint8Array[][] | null;
    _silentCaptureCur: Uint8Array[];
    silentVideoTimerId: number | null;
    startSilentVideo: (reason: string) => void;
    stopSilentVideo: (reason: string) => void;
    setSendGate: (check: () => boolean) => void;
    stop: () => Promise<void>;
  }
  const { VideoCapture } = (await import(path)) as { VideoCapture: new (options: object) => Video };
  const schedule = window.setInterval;
  const ticks = new Map<number, () => void>();
  window.setInterval = new Proxy(schedule, {
    apply(original, receiver, args) {
      const id = Reflect.apply(original, receiver, args) as number;
      ticks.set(id, args[0]);
      return id;
    },
  });
  /** 先用完整一组帧（每帧两包）填满缓存，再精确触发一次周期回放。记录时第二代尚未主动生成任何 RTP。 */
  async function run(mode: 'normal' | 'stop' | 'restart' | 'gate' | 'first') {
    const heap = new Int8Array(4096);
    let encoded = 0;
    let allocations = 0;
    let freed = 0;
    let gate = 0;
    let send!: (address: number, length: number) => void;
    const packets: number[] = [];
    const capture = new VideoCapture({
      showToast: false,
      silentConfig: { enable: true, video: { fps: 1, gopFrames: 1 } },
      onData(data: Uint8Array) {
        packets.push(data[13]!);
        if (packets.length === 1 && mode === 'first') {
          // 第一帧仍在同步编码，保活停止不会注销语音也要用的公共回调。同一回调还会收到旧帧第二包。
          capture.stopSilentVideo('stopped');
          capture.startSilentVideo('device-lost');
        } else if (packets.length === gop * 2 + 1 && (mode === 'stop' || mode === 'restart')) {
          capture.stopSilentVideo('stopped');
          if (mode === 'restart') capture.startSilentVideo('device-lost');
        }
      },
    });
    // 省略设备枚举和摄像头初始化，仅提供已经确认需要上行视频的状态和一个极小的输入。
    capture._silentVideoRequired = true;
    capture.frameWidth = 32;
    capture.frameHeight = 24;
    capture.wasmInstance = {
      HEAP8: heap,
      addFunction(callback: typeof send) {
        send = callback;
        return 1;
      },
      removeFunction() {},
      _InitEncoder: () => 0,
      _malloc(bytes: number) {
        if (bytes !== 32 * 24 * 1.5) throw new Error('保活画面尺寸不符');
        allocations++;
        return 32;
      },
      _free() {
        freed++;
      },
      _YUVToRTP() {
        // 第一轮缓存按 IDR 开始，后续 P 帧。重开只记录编码次数，不向第二代注入旧测试包。
        if (++encoded > gop || (mode === 'first' && encoded > 1)) return;
        for (const marker of [1, 2]) {
          // 项目 H.264 PT 为 102。第一个包含 IDR，第二个包带帧尾标志。JS 交付前必须复制这块复用区。
          heap.set(
            [128, marker === 1 ? 102 : 230, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, encoded === 1 ? 101 : 65, marker],
            2048,
          );
          send(2048, 14);
        }
      },
    };
    capture.setSendGate(() => {
      if (++gate === gop + 1 && mode === 'gate') {
        capture.stopSilentVideo('stopped');
        capture.startSilentVideo('device-lost');
      }
      return true;
    });
    try {
      capture.startSilentVideo('device-lost');
      if (mode !== 'first') {
        const replay = ticks.get(capture.silentVideoTimerId!);
        if (!replay) throw new Error('未启动静默保活');
        for (let frame = 1; frame < gop; frame++) replay();
        if (capture._silentVideoCache?.length !== gop || capture._silentVideoCache.some((frame) => frame.length !== 2))
          throw new Error('未形成完整两包一帧的静默 GOP');
        replay();
      }
      const cache = capture._silentVideoCache?.[0]?.length ?? 0;
      const partial = capture._silentCaptureCur.length;
      capture.stopSilentVideo('stopped');
      return { packets, encoded, allocations, freed, cache, partial, stopped: capture.silentVideoTimerId === null };
    } finally {
      await capture.stop();
    }
  }
  try {
    return {
      normal: await run('normal'),
      stop: await run('stop'),
      restart: await run('restart'),
      gate: await run('gate'),
      first: await run('first'),
    };
  } finally {
    for (const id of ticks.keys()) clearInterval(id);
    window.setInterval = schedule;
  }
}

/**
 * 真实内联 WASM 的黑帧可能产生多次同步 RTP 交付。只停保活，仍让公共回调服务随后的语音和下一轮黑帧。
 * 按原版本导出的加载器取模块，不使用实体设备。记录第一轮被截断前后的包数，第二轮完整 RTP 只保留头部统计。
 */
export async function exerciseEncodedSilence(path: string) {
  interface Sender {
    wasmInstance: object;
    _silentVideoRequired: boolean;
    frameWidth: number;
    frameHeight: number;
    silentVideoTimerId: number | null;
    silentAudioTimerId: number | null;
    startSilentVideo: (reason: string) => void;
    stopSilentVideo: (reason: string) => void;
    startSilentAudio: (reason: string) => void;
    stopSilentAudio: (reason: string) => void;
    stop: () => Promise<void>;
  }
  const { VideoCapture, loadWasm } = (await import(path)) as {
    VideoCapture: new (options: object) => Sender;
    loadWasm: () => Promise<object>;
  };
  const module = await loadWasm();
  const types: number[] = [];
  const units: number[] = [];
  let markers = 0;
  const device = new VideoCapture({
    showToast: false,
    audioOutputFormat: 8,
    silentConfig: { enable: true, video: { fps: 1, gopFrames: 1 } },
    onData(packet: Uint8Array) {
      types.push(packet[1]! & 127);
      // 本夹具的单个小黑帧只有固定 12 字节 RTP 头。记录 NAL 类型以区分停止后透出的 SEI 与正常帧。
      if ((packet[1]! & 127) === 102) units.push(packet[12]! & 31);
      if (packet[1]! & 128) markers++;
      if (types.length === 1) device.stopSilentVideo('stopped');
    },
  });
  device.wasmInstance = module;
  device._silentVideoRequired = true;
  device.frameWidth = 320;
  device.frameHeight = 180;
  try {
    device.startSilentVideo('device-lost');
    const first = types.length;
    const stopped = device.silentVideoTimerId === null;
    device.startSilentAudio('paused');
    device.stopSilentAudio('stopped');
    const audio = types.slice(first);
    const before = types.length;
    const ends = markers;
    device.startSilentVideo('device-lost');
    const next = types.slice(before);
    await device.stop();
    const cleared = device.silentVideoTimerId === null && device.silentAudioTimerId === null;
    return {
      first,
      stopped,
      audio,
      next,
      firstUnits: units.slice(0, first),
      nextUnits: units.slice(first),
      markers: markers - ends,
      cleared,
    };
  } finally {
    await device.stop();
  }
}
