/**
 * 浏览器中的双路独立预览。两路 cid 经原生整数转换后相同，交错送入不同灰度的真实 H.264。
 * 对照 WebCodecs 直接输入与经过 WASM 组帧的输入，预览可拼接参数，不能提前把参数当图像。
 */
type PreviewPlayer = {
  mount(): void;
  stop(): void;
  getWasmLoadingStatus(): boolean;
  handleDemuxData(start: ArrayBuffer, size: number, type: number, timestamp: number, source: number): void;
  play(packet: ArrayBuffer): void;
  canvas: HTMLCanvasElement;
  canvasCtx: CanvasRenderingContext2D;
  webVideoCodecsDecoder: {
    decoder?: VideoDecoder;
    keyFrameReceived: boolean;
    decodingStats: { totalFrames: number };
    flush(): Promise<void>;
  };
};

/** 由 Playwright 注入空白同源文档，导入的是组合版旧相对路径，测试不向外发送码流或真实平台请求。 */
export async function verifySplitPreview({ path, clips }: { path: string; clips: number[][][] }) {
  const { MspPlayer, loadWasm } = (await import(path)) as {
    MspPlayer: new (config: object) => PreviewPlayer;
    loadWasm: () => Promise<unknown>;
  };
  await loadWasm();
  const boxes: HTMLDivElement[] = [];
  const players: PreviewPlayer[] = [];
  /** 同一路所有 IDR 切片共用时标。参数组与画面分别使用 3 个时标，最后再送下一时标触发历史组帧。 */
  function sendRtp(parts: number[][], tick: number, sequence: number) {
    for (const [index, part] of parts.entries()) {
      const packet = new Uint8Array(12 + part.length);
      const header = new DataView(packet.buffer);
      packet.set([128, 102 | (index + 1 === parts.length ? 128 : 0)]);
      header.setUint16(2, sequence++);
      header.setUint32(4, tick);
      header.setUint32(8, 130007);
      packet.set(part, 12);
      players[0]!.play(packet.buffer);
    }
    return sequence;
  }
  /** 另一窗口直接传入 type=1，沿用历史帧型 5，刻意混合三字节和四字节起始码。 */
  function sendDirect(parts: number[][], tick: number) {
    const bytes = new Uint8Array(parts.flatMap((part) => [0, 0, ...(tick === 6000 ? [] : [0]), 1, ...part]));
    players[1]!.handleDemuxData(bytes.buffer, bytes.length, 5, tick, 1);
    bytes.fill(0);
  }
  const select = (slot: number, type: number) => clips[slot]!.filter((part) => (part[0]! & 31) === type);
  try {
    for (const [slot, cid] of [111, '0111'].entries()) {
      const box = document.createElement('div');
      box.style.cssText = 'display:inline-block;width:160px;height:96px';
      document.body.append(box);
      boxes.push(box);
      const player = new MspPlayer({
        containerBox: box,
        rtpConfig: { cid },
        showControls: false,
        videoFormat: slot === 0 ? 'h264' : 'H264',
        playerConfig: {
          mediaMode: { audio: false, video: true },
          playConfig: { systemType: 'linux_x86_64', decodeType: false },
        },
      });
      players.push(player);
      player.mount();
    }
    // 等实际配置，禁止靠固定延时假设 WASM 和原生解码器都已经可用。
    const deadline = performance.now() + 5000;
    while (players.some((p) => p.getWasmLoadingStatus() || p.webVideoCodecsDecoder?.decoder?.state !== 'configured')) {
      if (performance.now() > deadline) throw new Error('独立 H.264 解码未就绪');
      await new Promise((done) => setTimeout(done, 10));
    }
    let next = sendRtp(select(0, 7), 3000, 1);
    sendDirect(select(1, 7), 3000);
    next = sendRtp(select(0, 8), 6000, next);
    sendDirect(select(1, 8), 6000);
    next = sendRtp(select(0, 5), 9000, next);
    const before = players.map((p) => p.webVideoCodecsDecoder.keyFrameReceived);
    sendDirect(select(1, 5), 9000);
    sendRtp(select(0, 7), 12000, next);
    const decoders = players.map((p) => p.webVideoCodecsDecoder.decoder!);
    await Promise.all(players.map((p) => p.webVideoCodecsDecoder.flush()));
    const counts = players.map((p) => p.webVideoCodecsDecoder.decodingStats.totalFrames);
    const gray = players.map((p) => p.canvasCtx.getImageData(p.canvas.width / 2, p.canvas.height / 2, 1, 1).data[0]);
    for (const p of players) p.stop();
    players.length = 0;
    // stop 是同步接口，内部先排空再关闭。观察原生对象和挂载点，不检查已经清空的播放器字段。
    const end = performance.now() + 2000;
    while (decoders.some((decoder) => decoder.state !== 'closed') && performance.now() < end)
      await new Promise((done) => setTimeout(done, 10));
    const closed = decoders.every((decoder) => decoder.state === 'closed');
    return { before, counts, gray, closed, remaining: boxes.map((box) => box.childElementCount) };
  } finally {
    for (const player of players) player.stop();
    for (const node of boxes) node.remove();
  }
}
