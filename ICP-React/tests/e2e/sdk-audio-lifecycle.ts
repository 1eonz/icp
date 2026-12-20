/**
 * 在独立 .090 播放器的真实 AudioContext 上验证无收包暂停和两种结束路径。
 * 与 WAV 中断交付实验分开。这里要暂停设备本身，并由浏览器派发 statechange 和 ended。
 * 测试只在本页观察节点，不装配诊断版播放器，不读取麦克风。输出增益始终为零。
 */
export async function audioLifecycle({ url, original }: { url: string; original: boolean }) {
  const { MspPlayer } = await import(url);
  const cid = 407;
  const pauses: boolean[] = [];
  let stops = 0;
  const player = new MspPlayer({
    rtpConfig: { cid },
    audioDecodedInWorker: true,
    showControls: false,
    videoFormat: 'h264',
    playerDebug: { isSavedReceivedPCM: false },
    onPause: (paused: boolean) => pauses.push(paused),
    onStop: () => stops++,
    playerConfig: {
      audioConfig: { inputCodec: 'Int16', channels: 1, sampleRate: 8000, flushTime: 20, audioVolume: 0 },
      playConfig: { decodeType: true, systemType: 'window' },
      mediaMode: { video: false, audio: true },
    },
  });
  const pcm = player.pcmPlayer;
  const context = pcm.audioCtx as AudioContext;
  const sources: AudioBufferSourceNode[] = [];
  const states: AudioContextState[] = [];
  let scheduled = 0;
  let lastEnd = 0;
  let ended = 0;
  let disconnected = 0;
  let notifications = 0;
  let stopped = false;
  /** 记录真实设备状态事件。不能仅等 state 变化，否则播音层的事件处理器可能尚未执行。 */
  function trackState() {
    states.push(context.state);
  }
  /** 浏览器异步轮询只设失败上限。暂停时 currentTime 不再推进，超时须使用单调墙钟。 */
  async function until(done: () => boolean, phase: string) {
    const start = performance.now();
    while (!done()) {
      if (performance.now() - start > 6000) throw new Error(phase + ' 超时 ' + [context.state, scheduled, ended]);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  /** 一次交付六个 20 ms 包，默认取 A 律数字静音值。播放层收到的每包仍经过 114 对应的原始回调。 */
  function deliver(value = -8) {
    const samples = new Int16Array(160).fill(value);
    for (let i = 0; i < 6; i++) player.handleAudioData(new Uint8Array(samples.buffer), samples.byteLength, cid, 1);
  }
  /** 先等六包 960 点全部排入。只看已创建节点的 ended 会在定时器被推迟时误把首块当作整批。
   * 以末块尾部为准多等 150 ms，让两次交付之间满足 120 ms 的空播条件。
   */
  async function drain() {
    const before = scheduled;
    deliver();
    await until(
      () => scheduled - before >= 960 && ended === sources.length && context.currentTime >= lastEnd + 0.15,
      '静音排程及自然结束',
    );
    return scheduled - before;
  }
  try {
    context.addEventListener('statechange', trackState);
    const create = context.createBufferSource.bind(context);
    context.createBufferSource = () => {
      const source = create();
      sources.push(source);
      // 测试另用一次性监听计完成数，保留 SDK 的 onended 属性，挂断后仍能验证闭包是否断开。
      source.addEventListener('ended', () => ended++, { once: true });
      const start = source.start.bind(source);
      source.start = (when = 0) => {
        start(when);
        scheduled += source.buffer!.length;
        lastEnd = when + source.buffer!.duration;
      };
      const disconnect = source.disconnect.bind(source);
      source.disconnect = () => {
        disconnect();
        disconnected++;
      };
      return source;
    };
    player.volume(0);
    if (player.getVolume() !== 0) throw new Error('静音验证未关闭输出增益');
    player.setMediaMode({ value: { cid } }, () => notifications++);
    await context.resume();
    const beforePause = await drain();
    // 不送任何包，专门覆盖依靠下一包发现暂停会漏掉的设备状态变化。
    states.length = 0;
    player.pause();
    await until(() => states.includes('suspended'), '设备暂停');
    player.pause();
    await until(() => states.at(-1) === 'running', '设备恢复');
    const afterResume = await drain();
    const natural = { nodes: sources.length, ended, disconnected, callbacks: sources.filter((s) => s.onended).length };

    // 最后一组用高于数字静音门限的弱信号，避免空播后的静音抵扣。手动调一次原有 flush，
    // 确保同一任务内挂断时既有已排程但尚未完成的节点，也有未出队的其余声音。
    deliver(128);
    pcm.flush();
    const activeAtStop = sources.length - ended;
    player.stop();
    stopped = true;
    const atStop = sources.length;
    if (!original) {
      // 仅候选定义了停后旧入口的空操作。原版 destroy 会清空 samples，不能要求原件支持迟到的 feed。
      pcm.feed(new Int16Array(160));
      pcm.flush();
    }
    await until(() => context.state === 'closed', '挂断后关闭音频设备');
    return {
      beforePause,
      afterResume,
      pauses,
      stops,
      notifications,
      natural,
      activeAtStop,
      nodes: sources.length,
      lateNodes: sources.length - atStop,
      disconnected,
      callbacks: sources.filter((s) => s.onended).length,
      state: context.state,
    };
  } finally {
    context.removeEventListener('statechange', trackState);
    if (!stopped) player.stop();
  }
}
