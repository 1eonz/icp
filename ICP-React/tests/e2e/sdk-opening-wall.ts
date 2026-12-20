/**
 * 多窗口 .090 的十六路监控建链与取消。在不依赖 React 的上级页面内使用原 3003 处理器，
 * 两代连接共用号码、容器和原本地挂断入口。以本地对象代替专用 Worker，只测页端所有权和停止端口。
 */
type OpeningMessages = { open: number; stop: number; decoder: number; encoder: number; failSetup?: boolean };

/**
 * 让一半窗口等容器、一半等解码探测。第一代逆序主动挂断，在 RTP 停止回报送达前立即开第二代。
 * 先交还第一代结果再用 pagehide 关闭第二代，防止旧结果污染未结束的新窗口。
 * failSetup 分支另测登记后的混合故障，只对失败的半墙重开。两组都不发起网络或设备请求。
 */
export async function exerciseOpeningWall(messages: OpeningMessages) {
  const original = window.Worker;
  let initialized = 0;
  let acknowledgements = 0;
  const failure = new Error('本路监控初始化失败');
  // 失败只施加在首批指定窗口，后续同号重开必须可以正常投递 1 并完成挂载。
  let injecting = false;
  const workers: LocalWorker[] = [];
  class LocalWorker {
    onmessage!: (message: { data: { type: number; cid: number } }) => Promise<void>;
    stops = 0;
    retired = 0;
    withPort = false;
    constructor() {
      workers.push(this);
    }
    /** 原页面仍经原生 MessageChannel 获得异步确认。空闲解码器没有端口，须同步 terminate。 */
    postMessage(data: { type: number; cid?: number }, ports?: MessagePort[]) {
      if (injecting && data.type === messages.decoder && data.cid != null && data.cid % 4 === 0) throw failure;
      if (data.type === messages.decoder || data.type === messages.encoder) initialized++;
      if (data.type !== messages.stop) return;
      this.stops++;
      if (ports?.[0]) {
        this.withPort = true;
        ports[0].postMessage(true);
        ports[0].close();
        acknowledgements++;
      }
    }
    terminate() {
      this.retired++;
    }
  }
  type Link = {
    readyState: number;
    closedByRelease?: boolean;
    rtpHandleWorker: LocalWorker | null;
    videoDecodeWorker: LocalWorker | null;
    channel: MessageChannel | null;
    videoPlayers: unknown[];
    onerror: (event: { cid: number; code: number }) => void;
    onclose: (event: { cid: number; code: number }) => void;
  };
  const host = window as unknown as {
    MspPlayer: unknown;
    localDispatch: {
      noplugin: {
        hanndleData_3003_3006: unknown;
        buildWebsocketCon: (params: object, type: string, handle: unknown) => Link;
        closeMspPlayerAndDom: (cid: number) => void;
        waitForDom: (id: string) => Promise<HTMLElement | null>;
        checkVideoDecodeSupport: (config: { rtpConfig: { cid: number } }) => Promise<void>;
      };
    };
  };
  const runtime = host.localDispatch.noplugin;
  const waitForDom = runtime.waitForDom;
  const probe = runtime.checkVideoDecodeSupport;
  const boxes = Array.from({ length: 16 }, (_, i) => {
    const node = document.createElement('div');
    node.id = 'wall-monitor-' + i;
    document.body.appendChild(node);
    return node;
  });
  /** 两组共用同一条原 3003 建链和登记流程。使用真实 DOM，发给 RTP 线程替身的只有环回地址。 */
  function openSlot(box: HTMLDivElement, index: number) {
    const cid = 6000 + index;
    const param = {
      cid,
      rsp: 3003,
      video_ssrc: 520001 + 2 * index,
      audio_ssrc: 520002 + 2 * index,
      server_video: '127.0.0.1,8443',
      call: { callType: 4 },
      callStatusMgr: { VIDEO: 1, MONITOR: 4, VIDEOCONF: 8 },
      audio: '0',
      fmt: '4',
      videopttype: '102',
      windowInfos: { playerContainerID: box.id, videoResizeMode: '0' },
    };
    const link = runtime.buildWebsocketCon(param, 'audioAndVideo', runtime.hanndleData_3003_3006);
    const rtp = link.rtpHandleWorker!;
    const video = link.videoDecodeWorker!;
    const finished = rtp.onmessage({ data: { type: messages.open, cid } });
    return { cid, link, rtp, video, finished };
  }
  /** 每一代使用自己的放行函数。挂断后释放等待只允许产生原 null，不能再建播放器或初始化线程。 */
  async function openWave() {
    let resume!: () => void;
    const paused = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const dom = new Set<string>();
    const decode = new Set<number>();
    runtime.waitForDom = (id) => {
      const element = document.getElementById(id);
      if (Number(id.split('-').at(-1)) % 2) return Promise.resolve(element);
      dom.add(id);
      return paused.then(() => element);
    };
    runtime.checkVideoDecodeSupport = (config) => {
      decode.add(config.rtpConfig.cid);
      return paused;
    };
    const rows = boxes.map(openSlot);
    // 只等待 DOM 的 Promise 微任务，不跨事件循环。上一代的停止端口回报仍在排队。
    await Promise.resolve();
    if (dom.size !== 8 || decode.size !== 8) throw new Error('监控没有全部进入指定等待点');
    return { rows, resume, dom: dom.size, decode: decode.size };
  }

  /** 挂断要同步切断连接引用和空闲解码器。RTP 只能收到一次带端口的停止命令，等待其异步确认。 */
  function assertRetired(wave: Awaited<ReturnType<typeof openWave>>) {
    for (const { link, rtp, video } of wave.rows) {
      if (!link.closedByRelease || link.readyState || link.rtpHandleWorker || link.videoDecodeWorker || link.channel)
        throw new Error('监控连接未同步断开');
      if (rtp.stops !== 1 || !rtp.withPort || video.stops !== 1 || video.withPort || video.retired !== 1)
        throw new Error('停止端口或空闲解码器的退出顺序不符合预期');
    }
  }

  /** 只给原生端口派发确认留时间。早于本地 500 毫秒强停预算检查，避免把兜底退出计入成功。 */
  async function waitForConfirmations() {
    const deadline = performance.now() + 400;
    while (workers.some((worker) => !worker.retired) && performance.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 5));
  }

  /**
   * 每四格依次为解码投递失败、挂载后失败、正常、正常。用空画布标识实例，不分配视频帧或解码堆。
   * 同一微任务链上重开故障八路，并重放旧错误。用画布身份验证其余八路始终在原位。
   */
  async function exercisePartialFailure() {
    const stopped = new Set<object>();
    let stopCalls = 0;
    runtime.checkVideoDecodeSupport = async () => {};
    host.MspPlayer = class {
      containerBox: HTMLElement | null;
      cid: number;
      canvas = document.createElement('canvas');
      constructor(config: { containerBox: string; rtpConfig: { cid: number } }) {
        this.containerBox = document.getElementById(config.containerBox);
        this.cid = config.rtpConfig.cid;
      }
      mount() {
        this.containerBox!.appendChild(this.canvas);
        if (injecting && this.cid % 4 === 1) throw failure;
      }
      stop() {
        stopCalls++;
        stopped.add(this);
        // 只仿照普通 stop 的清空容器行为。故障时 SDK 必须先保护宿主控件。
        this.containerBox?.replaceChildren();
      }
    };
    const controls = boxes.map((box) => box.appendChild(document.createElement('button')));
    injecting = true;
    const first = boxes.map(openSlot);
    const results = await Promise.allSettled(first.map((row) => row.finished));
    injecting = false;
    const retained = boxes.map((box) => box.querySelector('canvas'));
    const failed = first.filter(({ cid }) => cid % 4 < 2);
    for (const [i, result] of results.entries()) {
      const expectedFailure = i % 4 < 2;
      if (
        expectedFailure !== (result.status === 'rejected') ||
        (result.status === 'rejected' && result.reason !== failure)
      )
        throw new Error('某路失败影响了其他监控或改变了异常');
      if (boxes[i]!.firstChild !== controls[i] || Boolean(retained[i]) === expectedFailure)
        throw new Error('监控清理误删宿主按钮或残留故障画布');
    }
    const second = failed.map(({ cid }) => openSlot(boxes[cid - 6000]!, cid - 6000));
    await Promise.all(second.map((row) => row.finished));
    const pending = failed.filter(({ rtp }) => !rtp.retired).length;
    for (const { cid, link } of failed) {
      link.onerror({ cid, code: 1006 });
      link.onclose({ cid, code: 1000 });
    }
    const unchanged = retained.filter((canvas, i) => canvas && boxes[i]!.lastChild === canvas).length;
    const active = boxes.filter(
      (box, i) => box.firstChild === controls[i] && box.querySelectorAll('canvas').length === 1,
    ).length;
    // 原登记后的主动关闭可延到下一轮任务。仅等待浏览器分派真实确认，不用测试替身主动 terminate。
    for (const { cid } of first.toReversed()) runtime.closeMspPlayerAndDom(cid);
    await waitForConfirmations();
    return {
      pending,
      unchanged,
      active,
      playersStopped: stopped.size,
      stopCalls,
      initialized,
      created: workers.length,
      stoppedOnce: workers.filter((worker) => worker.stops === 1 && worker.retired === 1).length,
      acknowledgements,
      empty: boxes.filter((box) => box.isConnected && !box.childNodes.length).length,
    };
  }

  const player = host.MspPlayer;
  window.Worker = LocalWorker as unknown as typeof Worker;
  try {
    if (messages.failSetup) return await exercisePartialFailure();
    const first = await openWave();
    for (const { cid } of [...first.rows].reverse()) runtime.closeMspPlayerAndDom(cid);
    assertRetired(first);
    const second = await openWave();
    const overlapping = first.rows.filter(({ rtp }) => !rtp.retired).length;
    first.resume();
    await Promise.all(first.rows.map((item) => item.finished));
    // 新路同号且 DOM 完全相同。旧结果不能替新路关闭端口、挂载播放器或触发解码。
    const active = second.rows.filter(
      ({ link, rtp, video }) =>
        link.readyState === 1 &&
        !link.closedByRelease &&
        !link.videoPlayers.length &&
        !rtp.stops &&
        !video.stops &&
        link.rtpHandleWorker === rtp &&
        link.videoDecodeWorker === video,
    ).length;
    window.dispatchEvent(new Event('pagehide'));
    assertRetired(second);
    second.resume();
    await Promise.all(second.rows.map((item) => item.finished));
    // 等待原生端口真正回报；不能用 500 ms 超时强制终止来冒充确认成功。
    await waitForConfirmations();
    return {
      dom: first.dom + second.dom,
      decode: first.decode + second.decode,
      overlapping,
      active,
      created: workers.length,
      stoppedOnce: workers.filter((worker) => worker.stops === 1 && worker.retired === 1).length,
      acknowledgements,
      initialized,
      owned: boxes.filter((box) => document.getElementById(box.id) === box && !box.childNodes.length).length,
    };
  } finally {
    host.MspPlayer = player;
    window.Worker = original;
    runtime.waitForDom = waitForDom;
    runtime.checkVideoDecodeSupport = probe;
    for (const node of boxes) node.remove();
  }
}
