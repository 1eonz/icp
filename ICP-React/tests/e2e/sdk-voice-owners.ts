/**
 * 仅浏览器内的页端下行隔离试验。加载本次构建的 MspPlayer 和真实编解码模块，使用零音量。
 * 同一包先单独播放得到逐样本参照，再交错播放。这样既能发现送错窗口，也能发现 AMR 跨通话的状态污染。
 * 测试天生只用合成波形，页面只返回数量和首个错位位置，不上传或落盘音频。
 */
type Payload = 0 | 8 | 114;
type Player = {
  play(data: ArrayBuffer): void;
  stop(): unknown;
  pause(): void;
  getVolume(): number;
  setMediaMode(
    input: object,
    callback: (data: { value: { cid: number | string; format: string; data: Uint8Array } }) => void,
  ): void;
  pcmPlayer: { audioCtx: AudioContext; feed(samples: Int16Array): void };
};

/** 该函数整体在空白宿主的页面线程中执行。用数字和含前导零的字符串区分编号和实际播放器代次。 */
export async function verifyVoiceOwners({ url, pt, second }: { url: string; pt: Payload; second: string }) {
  const media = await import(url);
  const wasm = await media.loadWasm();
  if (!wasm) throw new Error('没有可用的页端编解码模块');
  if ('_PushPageRTPPacket' in wasm || '_StopPageRTPParse' in wasm || '_CameraAllocatedBytes' in wasm)
    throw new Error('私有编解码能力不应写到上级预热对象');
  const active = new Set<Player>();
  const contexts: AudioContext[] = [];
  // '0111' 经 C++ 取整后等于第一路 111，旧业务透传仍要逐路保留原始值和类型。
  const ids = [111, second] as const;
  const perLane = 12;
  const traces: number[] = [];
  let wrongOwner = 0;
  let wrongPcm = 0;
  let invalid = 0;
  let expected = -1;
  let feeds = 0;
  let firstMismatch = -1;
  const reference: Uint8Array[][] = [[], []];

  /** PCMA、PCMU 用符号相反的固定值。AMR-NB 采用八位对齐的单帧 12.2 kbps 载荷，末四位填零。
   * 两条流的参数位模式不同，每次重开重用同样的包，期望从各自独立的解码历史开始。
   */
  function packet(slot: number, index: number) {
    const bytes = new Uint8Array(12 + (pt === 114 ? 33 : 160));
    const view = new DataView(bytes.buffer);
    bytes[0] = 128;
    bytes[1] = pt | (index === 0 ? 128 : 0);
    view.setUint16(2, index + 1);
    view.setUint32(4, 1600 + index * 160);
    view.setUint32(8, 100000 + slot);
    if (pt === 114) {
      bytes[12] = 0xf0;
      bytes[13] = 0x3c;
      for (let i = 14; i < 45; i++) bytes[i] = (i * 31 + slot * 87 + index * 3) & 255;
      bytes[44] = bytes[44]! & 240;
    } else bytes.fill((pt === 8 ? 0xd5 : 0xe1) ^ (slot ? 128 : 0), 12);
    return bytes.buffer;
  }
  /** 只接收同一次 play 同步交出的样本，不能让下一次回调补足本次漏掉的包。 */
  function open(slot: number, baseline = false) {
    const cid = ids[slot]!;
    const player: Player = new media.MspPlayer({
      rtpConfig: { cid },
      showControls: false,
      audioDecodedInWorker: false,
      playerConfig: {
        audioConfig: { inputCodec: 'Int16', channels: 1, sampleRate: 8000, flushTime: 20, audioVolume: 0 },
        playConfig: { decodeType: true, systemType: 'window' },
        mediaMode: { audio: true, video: false },
      },
    });
    active.add(player);
    contexts.push(player.pcmPlayer.audioCtx);
    // 依旧执行真实 feed。只暂停第二路时，透传照常交付，送入播放队列的只能是第一路的样本。
    const feed = player.pcmPlayer.feed.bind(player.pcmPlayer);
    player.pcmPlayer.feed = (samples) => {
      if (slot !== expected || samples.length !== 160) invalid++;
      feeds++;
      feed(samples);
    };
    let position = 0;
    player.setMediaMode({ value: { cid } }, ({ value }) => {
      if (value.cid !== cid || value.format !== 'PCM' || value.data.length !== 320) invalid++;
      if (baseline) {
        reference[slot]!.push(value.data.slice());
        return;
      }
      if (slot !== expected) wrongOwner++;
      const actual = value.data;
      const control = reference[slot]![position++];
      if (!control || actual.some((v, i) => v !== control[i])) {
        if (firstMismatch < 0) firstMismatch = traces.length;
        wrongPcm++;
      }
      traces.push(slot);
    });
    return player;
  }
  /** 每路都在复用同一个模块的条件下独立停止。停止后保留上下文对象，仅为核对浏览器真正完成 close。 */
  function close(player: Player) {
    if (active.delete(player)) player.stop();
  }
  try {
    for (const slot of [0, 1]) {
      const only = open(slot, true);
      expected = slot;
      for (let n = 0; n < perLane; n++) only.play(packet(slot, n));
      close(only);
    }
    if (
      reference.some((row) => row.length !== perLane) ||
      !reference[0]!.some((row, n) => row.some((v, i) => v !== reference[1]![n]![i]))
    )
      throw new Error('两路独立参照未解出可区分的样本');
    feeds = 0;
    const a = open(0);
    const b = open(1);
    b.pause();
    for (let n = 0; n < perLane; n++) {
      if (n === perLane / 2) b.pause();
      for (const slot of [0, 1]) {
        expected = slot;
        const size = traces.length;
        (slot === 0 ? a : b).play(packet(slot, n));
        if (traces.length !== size + 1) invalid++;
      }
    }
    close(b);
    // B 已经释放，A 仍持有模块。原编号的替代播放器不得继承 B 最后一帧的解码历史。
    const next = open(1);
    expected = 1;
    for (let n = 0; n < perLane; n++) next.play(packet(1, n));
    close(next);
    close(a);
  } finally {
    for (const item of active) close(item);
  }
  const until = performance.now() + 2000;
  while (contexts.some((ctx) => ctx.state !== 'closed') && performance.now() < until)
    await new Promise((done) => setTimeout(done, 5));
  return {
    wrongOwner,
    wrongPcm,
    firstMismatch,
    invalid,
    feeds,
    delivered: traces.length,
    firstFour: traces.slice(0, 4),
    closed: contexts.filter((c) => c.state === 'closed').length,
  };
}
