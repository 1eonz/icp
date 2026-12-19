/**
 * 独立宿主的十六路页端断链测试。真实 .090 连接处理器消费合成的 112 或 115，媒体线程只模拟发送与确认。
 * 同一个任务内先让全部连接持帧，再逆序断开并同号重开。此处不做 RTP、解码、显存或吞吐评估。
 */
export async function exercisePendingWall(mode: 'software' | 'video') {
  const original = window.Worker;
  let retired = 0;
  // 浏览器内仅保留操作号和序号。用真实 MessagePort 回复停止，以便旧连接可以在确认前收到迟到像素。
  class LocalWorker {
    onmessage!: (event: { target: LocalWorker; data: object }) => void;
    actions: string[] = [];
    postMessage(message: { type: number; seq?: number }, ports?: MessagePort[]) {
      if (message.type === 130) this.actions.push('130/' + message.seq);
      if (message.type === 131) this.actions.push('131/' + message.seq);
      if (message.type === 101) {
        this.actions.push('101');
        ports?.[0]?.postMessage(true);
      }
    }
    terminate() {
      retired++;
    }
  }
  type Link = {
    cid: number;
    videoDecodeWorker: LocalWorker;
    videoPlayers: {
      rtpCID: number;
      handleYUVData?: (data: Uint8Array) => void;
      handleFrame?: (input: VideoFrame, close: boolean) => void;
    }[];
    bitmap: { data?: Uint8Array; frameDecData?: VideoFrame } | null;
    cancelPendingVideo?: () => void;
    renderingFlag: boolean;
    onclose: (event: { code: number; cid: number }) => void;
  };
  const host = window as unknown as {
    localDispatch: { noplugin: { buildWebsocketCon: (param: object, type: string) => Link } };
  };

  /** 两条测试路径都经由原免插件建链入口创建同号的新旧连接。 */
  function connect(cid: number) {
    return host.localDispatch.noplugin.buildWebsocketCon({ cid, server_video: '127.0.0.1,8443' }, 'audioAndVideo');
  }

  /** 每一路各占一份紧凑 1080p I420。首点区分两代和不同窗口，标记错误或重复消费均会使数量断言失败。 */
  function open(cid: number, seq: number) {
    const link = connect(cid);
    const decoder = link.videoDecodeWorker;
    const draws: number[] = [];
    link.videoPlayers = [{ rtpCID: cid, handleYUVData: (pixels) => draws.push(pixels[0]!) }];
    const data = new Uint8Array(3110400);
    data[0] = seq;
    decoder.onmessage({
      target: decoder,
      data: { type: 112, width: 1920, height: 1080, data, size: data.length, seq },
    });
    return { link, decoder, draws, seq };
  }

  /** 跳过连接建立和建表，只触发页端原有的 onclose 清理，不构造监控重连或向业务端口发送挂断请求。 */
  function disconnect(link: Link) {
    link.onclose({ code: 1000, cid: link.cid });
  }

  /** 两张同路帧共用原任务。时间戳只作为标记，2×2 原生句柄用于检查关闭与克隆，不测像素处理性能。 */
  function send(decoder: LocalWorker, cid: number, seq: number) {
    const frame = new VideoFrame(new Uint8Array(6), { format: 'I420', codedWidth: 2, codedHeight: 2, timestamp: seq });
    decoder.onmessage({ target: decoder, data: { type: 115, seq, cid, frameDecData: frame } });
    return frame;
  }

  /** 第一个消费者关闭自己的克隆并同步断链，第二个仍应获得有效帧。退出时由 SDK 回收第二个未关闭的句柄。 */
  function openVideo(cid: number, seq: number) {
    const link = connect(cid);
    const decoder = link.videoDecodeWorker;
    const reads: VideoFrame[] = [];
    link.videoPlayers = [0, 1].map((index) => ({
      rtpCID: cid,
      handleFrame(frame, close) {
        if (!close || frame.displayWidth !== 2 || frame.timestamp !== seq + 1) throw new Error('115 画面串路或已失效');
        reads.push(frame);
        if (!index) {
          frame.close();
          disconnect(link);
        }
      },
    }));
    const first = send(decoder, cid, seq);
    const cancel = link.cancelPendingVideo;
    const latest = send(decoder, cid, seq + 1);
    if (!cancel || cancel !== link.cancelPendingVideo || first.displayWidth || latest.displayWidth !== 2)
      throw new Error('115 未沿用定时任务或未及时归还旧帧');
    return { link, decoder, reads, latest, cancel };
  }

  /** 只等待模拟线程实际收到 terminate，端口回执通过真实 MessageChannel 异步抵达。 */
  async function awaitRetirement() {
    const deadline = performance.now() + 2000;
    while (retired < 64 && performance.now() < deadline) await new Promise((done) => setTimeout(done, 10));
  }

  window.Worker = LocalWorker as unknown as typeof Worker;
  try {
    if (mode === 'video') {
      const previous = Array.from({ length: 16 }, (_, i) => openVideo(8000 + i, i * 2));
      for (const { link } of [...previous].reverse()) disconnect(link);
      const released = previous.filter(
        ({ link, latest }) => !link.cancelPendingVideo && !link.bitmap && !link.renderingFlag && !latest.displayWidth,
      ).length;
      const current = previous.map(({ link }, i) => openVideo(link.cid, 100 + i * 2));
      for (const { link, decoder, cancel } of previous) {
        cancel();
        if (send(decoder, link.cid, 200).displayWidth) throw new Error('迟到的 115 未关闭');
      }
      await new Promise((done) => setTimeout(done, 0));
      const redrawn = current.filter(
        ({ link, latest, reads }) =>
          !link.renderingFlag &&
          !link.bitmap &&
          !link.cancelPendingVideo &&
          !latest.displayWidth &&
          reads.length === 2 &&
          reads[0] !== reads[1] &&
          reads.every((frame) => !frame.displayWidth),
      ).length;
      await awaitRetirement();
      const stopped = [...previous, ...current].filter(({ decoder }) => decoder.actions.join(',') === '101').length;
      const stale = previous.reduce((total, item) => total + item.reads.length, 0);
      return { released, redrawn, retired, stopped, stale };
    }
    const previous = Array.from({ length: 16 }, (_, i) => open(8000 + i, i + 1));
    const pendingBytes = previous.reduce((bytes, { link }) => bytes + (link.bitmap?.data?.byteLength ?? 0), 0);
    for (const { link } of [...previous].reverse()) disconnect(link);
    const released = previous.filter(
      ({ link, decoder, seq }) =>
        !link.renderingFlag && link.bitmap === null && decoder.actions.join(',') === '130/' + seq + ',101',
    ).length;
    const current = previous.map(({ link, seq }) => open(link.cid, seq + 16));
    // 此刻同号新一代已持有另一张图。旧线程最后一个迟到包不得借新线程回复，也不能解锁新一代。
    for (const { decoder, seq } of previous) {
      decoder.onmessage({ target: decoder, data: { type: 112, seq: seq + 32, data: new Uint8Array(6) } });
    }
    await new Promise((done) => setTimeout(done, 0));
    for (const { decoder, seq, draws } of previous) {
      if (draws.length || decoder.actions.join(',') !== '130/' + seq + ',101,130/' + (seq + 32))
        throw new Error('旧连接绘制或确认串路，序号 ' + seq);
    }
    const redrawn = current.filter(
      ({ link, decoder, seq, draws }) =>
        draws.length === 1 &&
        draws[0] === seq &&
        !link.renderingFlag &&
        !link.bitmap &&
        decoder.actions.join(',') === '130/' + seq,
    ).length;
    for (const { link } of current) disconnect(link);
    await awaitRetirement();
    return { pendingBytes, released, redrawn, retired };
  } finally {
    window.Worker = original;
  }
}
