/**
 * 多窗口 .090 的十六路监控建链与取消。在不依赖 React 的上级页面内使用原 3003 处理器，
 * 两代连接共用号码、容器和原本地挂断入口。以本地对象代替专用 Worker，只测页端所有权和停止端口。
 */
type OpeningMessages = { open: number; stop: number; decoder: number; encoder: number };

/**
 * 让一半窗口等容器、一半等解码探测。第一代逆序主动挂断，在 RTP 停止回报送达前立即开第二代。
 * 先交还第一代结果再用 pagehide 关闭第二代，防止旧结果污染未结束的新窗口。不发起网络或设备请求。
 */
export async function exerciseOpeningWall(messages: OpeningMessages) {
  const original = window.Worker;
  let initialized = 0;
  let acknowledgements = 0;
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
    postMessage(data: { type: number }, ports?: MessagePort[]) {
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
  };
  const host = window as unknown as {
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
    const rows = boxes.map((box, index) => {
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
    });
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

  window.Worker = LocalWorker as unknown as typeof Worker;
  try {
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
    const deadline = performance.now() + 400;
    while (workers.some((worker) => !worker.retired) && performance.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 5));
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
    window.Worker = original;
    runtime.waitForDom = waitForDom;
    runtime.checkVideoDecodeSupport = probe;
    for (const node of boxes) node.remove();
  }
}
