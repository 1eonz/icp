/**
 * 独立宿主的十六路页端断链及同连接多窗口测试。真实 .090 连接处理器消费合成的 112、114 或 115。
 * 同一个任务内先让全部连接持帧，再逆序断开并同号重开。此处不做 RTP、解码、显存或吞吐评估。
 */
export async function exercisePendingWall(
  selection:
    | 'software'
    | 'video'
    | 'consumers'
    | 'fault'
    | { mode: 'software' | 'video' | 'consumers' | 'fault'; integrated: boolean },
) {
  // 历史版本有待绘定时器和每读者一个克隆。源码组合在同步回调中借用同一帧，直接检查所有权与确认顺序。
  const integrated = typeof selection === 'object' && selection.integrated;
  const mode = typeof selection === 'object' ? selection.mode : selection;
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
    closedByRelease?: boolean;
    videoDecodeWorker: LocalWorker;
    videoPlayers: {
      rtpCID: number;
      handleYUVData?: (data: Uint8Array) => void;
      handleAudioData?: (data: Uint8Array, size: number, pts: number, source: number) => void;
      handleFrame?: (input: VideoFrame, close: boolean) => void;
    }[];
    bitmap: { data?: Uint8Array; frameDecData?: VideoFrame } | null;
    cancelPendingVideo?: () => void;
    renderingFlag: boolean;
    onclose: (event: { code: number; cid: number }) => void;
  };
  type Notification = { eventName: string; rsp: string; value: { cid: number; data: Uint8Array; format: string } };
  const host = window as unknown as {
    localDispatch: {
      noplugin: { buildWebsocketCon: (param: object, type: string) => Link };
      event: { EVENT_LIST?: { MSPNotify: { onMediaNotify: (event: Notification) => void } } };
    };
  };

  /** 各组都经由原免插件建链入口创建同号的新旧连接。 */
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
  async function awaitRetirement(count = 64) {
    const deadline = performance.now() + 2000;
    while (retired < count && performance.now() < deadline) await new Promise((done) => setTimeout(done, 10));
  }

  /** 原处理器处理一个 114 时先同步通知上级。回调可停止该连接，或原地移除某个窗口再接入新窗口。 */
  async function dispatchWhileClosing() {
    const cid = 8231;
    const event = host.localDispatch.event;
    const previous = event.EVENT_LIST;
    let current = connect(cid);
    const callbacks: string[] = [];
    const first = current.videoDecodeWorker;
    // 114 和 115 分别用首字节及时间戳区分批次，禁止同号新播放器取得加入前已经到页的数据。
    const audio: string[] = [];
    const video: string[] = [];
    const software: string[] = [];
    const frames: VideoFrame[] = [];
    const packet = (marker: number) => ({
      type: 114,
      cid,
      start: new Uint8Array(320).fill(marker),
      size: 320,
      pts: cid,
      format: 'PCM',
    });
    /** 先验证旧时序和字节隔离，再在第二次上级回调内同步断开。 */
    event.EVENT_LIST = {
      MSPNotify: {
        onMediaNotify({ eventName, rsp, value }) {
          if (eventName !== 'onMediaNotify' || rsp !== '0' || value.cid !== cid || value.format !== 'PCM')
            throw new Error('114 透传事件字段发生变化');
          const marker = value.data[0]!;
          callbacks.push('通知' + marker);
          value.data.fill(0);
          if (marker === 2) disconnect(current);
        },
      },
    };
    /** 首位消费者同步撤下本窗口和第三个尚未消费的窗口，随后向原列表末尾追加下一代。 */
    function group() {
      const peers = ['甲', '乙', '丙', '新'].map((name) => ({
        rtpCID: cid,
        handleAudioData(data: Uint8Array, size: number, pts: number, source: number) {
          if (size !== 320 || pts !== cid || source !== 1 || data.length !== 320 || !data.every((v) => v === data[0]))
            throw new Error('114 播放参数不匹配');
          audio.push(name + data[0]);
          if (name === '甲') change();
        },
        handleYUVData(data: Uint8Array) {
          software.push(name + data[0]);
          if (name === '甲') change();
        },
        handleFrame(frame: VideoFrame, close: boolean) {
          if (close !== !integrated || frame.displayWidth !== 2) throw new Error('无效的共享画面');
          frames.push(frame);
          video.push(name + frame.timestamp);
          if (close) frame.close();
          if (name === '甲') change();
        },
      }));
      /** 列表原地缩短一项，原乙从下标 1 前移至 0，新窗口复用下标 1。 */
      function change() {
        current.videoPlayers.splice(0, 1);
        current.videoPlayers.splice(1, 1, peers[3]!);
      }
      current.videoPlayers = peers.slice(0, 3);
    }
    try {
      current.videoPlayers = [
        {
          rtpCID: cid,
          handleAudioData(data: Uint8Array) {
            callbacks.push('播放' + data[0]);
          },
        },
      ];
      first.onmessage({ target: first, data: packet(1) });
      first.onmessage({ target: first, data: packet(2) });
      current = connect(cid);
      const decoder = current.videoDecodeWorker;
      group();
      first.onmessage({ target: first, data: packet(9) });
      decoder.onmessage({ target: decoder, data: packet(3) });
      decoder.onmessage({ target: decoder, data: packet(4) });
      group();
      // 115 延迟到下一任务交付，先等本批绘完再送第二张，避免触发候选正常的同路待绘替换。
      const image = send(decoder, cid, 5);
      await new Promise((done) => setTimeout(done, 0));
      const next = send(decoder, cid, 6);
      await new Promise((done) => setTimeout(done, 0));
      // 112 复用同一像素缓冲，两个窗口处理完后只给该序号一个确认。
      group();
      for (const seq of [7, 8]) {
        decoder.onmessage({
          target: decoder,
          data: { type: 112, seq, data: new Uint8Array(6).fill(seq), width: 2, height: 2, size: 6 },
        });
        await new Promise((done) => setTimeout(done, 0));
      }
      disconnect(current);
      await awaitRetirement(4);
      if (integrated && (frames[0] !== image || frames[1] !== image || frames[2] !== next || frames[3] !== next))
        throw new Error('同步读者应当借用同一帧');
      const closed = [...new Set([image, next, ...frames])].filter((frame) => !frame.displayWidth).length;
      return { callbacks, audio, video, software, actions: decoder.actions, retired, closed };
    } finally {
      if (previous) event.EVENT_LIST = previous;
      else delete event.EVENT_LIST;
      if (!current.closedByRelease) disconnect(current);
      for (const frame of frames) if (frame.displayWidth) frame.close();
    }
  }

  /**
   * 用真实页端的 112 定时任务复现同连接多窗口绘制失败。保留首个原异常并让浏览器照常报告。
   * 第二张在上一张任务收尾后送入，避免把在途丢弃误记为读者跳过。最后对照一次停止和两次序号确认。
   */
  async function drawWithFault() {
    const cid = 8232;
    const link = connect(cid);
    const decoder = link.videoDecodeWorker;
    const draws: string[] = [];
    const accepted: number[] = [];
    const failures: boolean[] = [];
    const initial = new Error('第一窗模拟绘制异常');
    const record = (event: ErrorEvent) => failures.push(event.error === initial);
    window.addEventListener('error', record);
    try {
      const players = ['甲', '乙', '丙', '旧', '新'].map((name) => ({
        rtpCID: cid,
        handleYUVData(data: Uint8Array) {
          draws.push(name + data[0]);
          accepted.push(decoder.actions.length);
          if (data[0] !== 1) return;
          if (name === '甲') {
            // 第一窗换掉第四窗后抛错。新窗口只能从下一帧开始，原第四窗也不应再拿到像素。
            link.videoPlayers.splice(3, 1, players[4]!);
            throw initial;
          }
          if (name === '乙') throw new Error('第二窗模拟绘制异常');
        },
      }));
      link.videoPlayers = players.slice(0, 4);
      for (const seq of [1, 2]) {
        decoder.onmessage({
          target: decoder,
          data: { type: 112, seq, width: 2, height: 2, data: new Uint8Array(6).fill(seq), size: 6 },
        });
        await new Promise((done) => setTimeout(done, 0));
        if (link.bitmap || link.renderingFlag) throw new Error('绘制异常后仍占用 112 待绘位置');
      }
      disconnect(link);
      await awaitRetirement(2);
      return { draws, accepted, failures, actions: decoder.actions, retired };
    } finally {
      window.removeEventListener('error', record);
      if (!link.closedByRelease) disconnect(link);
    }
  }

  window.Worker = LocalWorker as unknown as typeof Worker;
  try {
    if (mode === 'fault') return await drawWithFault();
    if (mode === 'consumers') return await dispatchWhileClosing();
    if (mode === 'video' && integrated) {
      // 32 条实际页端连接。首窗在绘制中同步挂断，第二窗应仍获得可读句柄，调用结束前确认并归还。
      const batches = [];
      let draws = 0;
      let stale = 0;
      for (let generation = 0; generation < 2; generation++) {
        for (let i = 0; i < 16; i++) {
          const cid = 8000 + i;
          const link = connect(cid);
          const decoder = link.videoDecodeWorker;
          const seq = generation * 16 + i + 1;
          link.videoPlayers = [0, 1].map((index) => ({
            rtpCID: cid,
            handleFrame(frame, close) {
              if (close || frame.displayWidth !== 2 || frame.timestamp !== seq) {
                stale++;
                return;
              }
              draws++;
              if (!index) disconnect(link);
            },
          }));
          const frame = send(decoder, cid, seq);
          if (frame.displayWidth || link.bitmap || link.renderingFlag || decoder.actions.join(',') !== '101,131/' + seq)
            throw new Error('同步帧在挂断后未按发送线程确认');
          batches.push({ decoder, cid });
        }
      }
      for (const { decoder, cid } of batches.slice(0, 16)) {
        if (send(decoder, cid, 200).displayWidth || decoder.actions.at(-1) !== '131/200')
          throw new Error('上一代在途帧没有关闭并回复旧线程');
      }
      await awaitRetirement();
      return { draws, retired, stale, stopped: batches.length };
    }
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
      const correctDraw = integrated ? draws.length === 1 && draws[0] === seq : draws.length === 0;
      if (!correctDraw || decoder.actions.join(',') !== '130/' + seq + ',101,130/' + (seq + 32))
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
