/**
 * 对真实候选播放器投递短合成音。在当前页面借读传给 Web Audio 的缓冲，再用独立的
 * OfflineAudioContext 重放节点时序。报告只记录计数、时长与频率，不导出 PCM 或使用真实声卡录音。
 */
interface LocalPlayer {
  pcmPlayer: { audioCtx: AudioContext; flush: () => void; feed: (data: Int16Array) => void };
  volume: (value: number) => void;
  getVolume: () => number;
  stop: () => void;
  handleAudioData: (data: Uint8Array, bytes: number, cid: number, source: number) => void;
  setMediaMode: (
    mode: { value: { cid: number } },
    handler: (notice: { value: { cid: number; data: Uint8Array; format: string } }) => void,
  ) => void;
}

/** 短时保留本页合成音副本，不持有播放节点，也不在浏览器与 Node 之间传送媒体。 */
interface Block {
  when: number;
  rate: number;
  samples: Float32Array;
}

/**
 * 先送 1.2 s 的 200 Hz 弱正弦，再送同峰值弱噪声，等第二批进入追赶后主动挂断。
 * 200 Hz 每 40 ms 恰好 8 个周期，便于同步核对起音、块边界和实际输出基频。
 */
export async function measureWeakAudio(integrated: boolean) {
  const host = window as unknown as { MspPlayer: new (options: unknown) => LocalPlayer };
  const cid = 893;
  const player = new host.MspPlayer({
    rtpConfig: { cid },
    audioDecodedInWorker: true,
    showControls: false,
    videoFormat: 'h264',
    playerDebug: { isSavedReceivedPCM: false },
    playerConfig: {
      audioConfig: {
        inputCodec: 'Int16',
        channels: 1,
        sampleRate: 8000,
        flushTime: 20,
        audioVolume: 0,
        // 此用例瞬时注入 1.2 秒，单独验证弱音的逐采样保真。默认短队列由积压用例覆盖。
        ...(integrated ? { maxDelay: 1.5 } : {}),
      },
      playConfig: { decodeType: true, systemType: 'window' },
      mediaMode: { video: false, audio: true },
    },
  });
  const pcm = player.pcmPlayer;
  const device = pcm.audioCtx;
  const blocks: Block[] = [];
  const wave = Int16Array.from({ length: 160 }, (_, i) => Math.round(96 * Math.sin((Math.PI * i) / 20)));
  // 同一峰值的非周期信号，不夹带编号或固定间隔的人工空白。用已知种子逐采样比对播放副本。
  let seed = 73;
  const noise = Int16Array.from({ length: 60 * 160 }, () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed < 0x80000000 ? 96 : -96;
  });
  const expected = new Uint8Array(wave.buffer);
  let packet = expected;
  let notices = 0;
  let invalid = 0;
  let ended = 0;
  let disconnected = 0;
  let stopped = false;
  let lastEnd = 0;
  let holes = 0;
  let maxOverlapMs = 0;

  /** 超时使用单调墙钟，避免设备时钟在关闭时停住。 */
  async function until(check: () => boolean) {
    const limit = performance.now() + 5000;
    while (!check()) {
      if (performance.now() > limit) throw new Error('弱音节点未完成 ' + [blocks.length, ended, device.state]);
      await new Promise((done) => setTimeout(done, 8));
    }
  }

  /** 每次独立交付 60 包。核对透传副本与输入字节，之后不再使用本次临时数组。 */
  function burst(signal: 'tone' | 'noise') {
    for (let i = 0; i < 60; i++) {
      packet = signal === 'tone' ? expected : new Uint8Array(noise.buffer, 320 * i, 320);
      const bytes = packet.slice();
      player.handleAudioData(bytes, bytes.length, cid, 1);
      if (bytes.some((value, j) => value !== packet[j])) invalid++;
    }
  }

  /**
   * 按原节点的相对计划时刻重建首批播放。只选第 8～19 块的稳定区间，避开淡入、提速和尾部恢复。
   * 使用跨越正负门限的上升沿间距测频，另用每个 5 ms 窗口的有效值检查是否有整段静音。
   */
  async function render(rateHz: number) {
    const first = blocks[0]!.when;
    const offline = new OfflineAudioContext(1, Math.ceil(rateHz * 1.4), rateHz);
    for (const block of blocks.slice(0, 30)) {
      const source = offline.createBufferSource();
      const buffer = offline.createBuffer(1, block.samples.length, 8000);
      buffer.getChannelData(0).set(block.samples);
      source.buffer = buffer;
      source.playbackRate.value = block.rate;
      source.connect(offline.destination);
      source.start(block.when - first);
    }
    const result = (await offline.startRendering()).getChannelData(0);
    const from = Math.ceil((blocks[7]!.when - first) * rateHz);
    const to = Math.floor((blocks[19]!.when - first) * rateHz);
    const edges: number[] = [];
    let negative = false;
    let minRms = Infinity;
    let power = 0;
    const step = Math.round(rateHz * 0.005);
    for (let i = from; i < to; i++) {
      const sample = result[i]! * 32768;
      if (sample < -32) negative = true;
      if (negative && sample > 32) {
        edges.push(i);
        negative = false;
      }
      power += sample * sample;
      if ((i - from + 1) % step === 0) {
        minRms = Math.min(minRms, Math.sqrt(power / step));
        power = 0;
      }
    }
    if (edges.length < 2) throw new Error('离线渲染未找到连续弱音');
    const toneHz = ((edges.length - 1) * rateHz) / (edges.at(-1)! - edges[0]!);
    return { rateHz, toneHz, minRms, cents: 1200 * Math.log2(toneHz / 200) };
  }

  try {
    player.volume(0);
    if (player.getVolume() !== 0) throw new Error('合成音未静音');
    await device.resume();
    // 等首次设备状态通知发完再开始，避免把设备恢复保护误算为提速缺失。
    await until(() => device.currentTime > 0.1);
    player.setMediaMode({ value: { cid } }, ({ value }) => {
      notices++;
      if (value.cid !== cid || value.format !== 'PCM' || value.data.length !== packet.length) invalid++;
      else if (value.data.some((item, index) => item !== packet[index])) invalid++;
    });
    const create = device.createBufferSource.bind(device);
    device.createBufferSource = () => {
      const source = create();
      const start = source.start.bind(source);
      const disconnect = source.disconnect.bind(source);
      source.addEventListener('ended', () => ended++, { once: true });
      source.disconnect = () => {
        disconnected++;
        disconnect();
      };
      source.start = (when = 0) => {
        const buffer = source.buffer!;
        const samples = buffer.getChannelData(0).slice();
        const rate = source.playbackRate.value;
        const fresh = when - lastEnd > 0.000125;
        if (lastEnd && fresh) holes++;
        maxOverlapMs = Math.max(maxOverlapMs, (lastEnd - when) * 1000);
        lastEnd = when + buffer.duration / rate;
        if (samples.length !== 320 || buffer.sampleRate !== 8000) invalid++;
        for (let i = 0; i < samples.length; i++) {
          const sample = blocks.length < 30 ? wave[i % wave.length]! : noise[(blocks.length - 30) * 320 + i]!;
          const value = sample * (fresh && i < 16 ? i / 16 : 1);
          if (samples[i]! * 32768 !== value) invalid++;
        }
        blocks.push({ rate, when, samples });
        start(when);
      };
      return source;
    };
    burst('tone');
    await until(() => ended === 30 && disconnected === 30 && device.currentTime >= lastEnd + 0.08);
    const renderings = [await render(48000), await render(44100)];
    const rates = blocks.map((block) => block.rate);
    const durationMs = (lastEnd - blocks[0]!.when) * 1000;
    // 第二批仍有待播节点时挂断，随后重放旧 flush 和 feed。它们都不能重新建立输出。
    burst('noise');
    await until(() => blocks.length >= 37);
    const activeRate = blocks.at(-1)!.rate;
    const atStop = blocks.length;
    const playing = atStop - ended;
    player.stop();
    stopped = true;
    pcm.feed(wave);
    pcm.flush();
    await until(() => device.state === 'closed');
    return {
      renderings,
      rates,
      durationMs,
      notices,
      invalid,
      holes,
      maxOverlapMs,
      activeRate,
      atStop,
      playing,
      disconnected,
      late: blocks.length - atStop,
      state: device.state,
    };
  } finally {
    if (!stopped) player.stop();
  }
}
