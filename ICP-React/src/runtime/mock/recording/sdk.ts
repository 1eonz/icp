/**
 * 隔离回放只使用组合预览的多窗口免插件媒体入口。没有登录、共享信令、采集或录制上传。
 * 页面仅接收低频数字快照。真实帧仍由 deliverDecodedFrame 在同步读者返回后负责关闭并回执。
 */
import { mockAudioSsrc, mockVideoSsrc, type RecordingRoute } from './format';
import type { ReplayProgress } from './clock';

/** 仅声明本地 mock 用到的旧对象字段。换解码线程时连接对象不变，挂断后原对象不可用于新路。 */
interface MediaLink {
  cid: number;
  rtpHandleWorker: Worker | null;
  videoDecodeWorker: Worker | null;
  releasedByPage?: boolean;
  closedByRelease?: boolean;
  onclose: (event: { code: number; cid: number }) => void;
}

/** 回放只关心下行增益。保留 SDK 原来的三参开通和空播放器失败返回。 */
type OpenPlayer = (
  link: MediaLink,
  data: object,
  config: object,
) => Promise<{
  volume: (gain: number) => Error | undefined;
  getVolume: () => number | Error;
} | null>;

interface NoPlugin {
  hanndleData_3003_3006: OpenPlayer;
  buildWebsocketCon: (data: object, type: string, handle: OpenPlayer) => MediaLink;
  closeMspPlayerAndDom: (cid: number) => void;
}

interface RecordingWindow {
  __icpReplayFullTexture?: boolean;
  getDecodeTypeByArch: () => 0 | 1 | 2;
  MspPlayer: unknown;
  VideoCapture: unknown;
  ICPSDK_Dispatch_NoPlugin: new () => NoPlugin;
  cloudICP: {
    config: { mode: string; systemType: string; decodeType?: number; monitorAutoReconnect: boolean };
    userInfo: object;
    util: object;
    dispatch: { noplugin?: NoPlugin; device: object; util: object; event: object };
  };
  deliverDecodedFrame: (link: MediaLink, event: MessageEvent, pageId: unknown) => void;
  drawWindow: (
    link: MediaLink,
    player: { canvas?: HTMLCanvasElement; gl?: { __icpReplaySampled?: boolean } },
    packet: unknown,
    frame: unknown,
  ) => boolean;
}

const host = window as unknown as RecordingWindow;
let loading: Promise<NoPlugin> | undefined;
let nextId = 700000;

/** 实际绘制统计以 SDK 给出的成功返回为准，未测量显示器合成或物理刷新。 */
export interface ReplayStats extends ReplayProgress {
  route: number;
  pt: 102 | 104;
  durationMs: number;
  received: number;
  wasmFrames: number;
  webCodecsFrames: number;
  drawn: number;
  sampled: number;
  canvasWidth: number;
  canvasHeight: number;
  dropped: number;
  dropBefore5Ms: number;
  dropAtLeast40Ms: number;
  decoderPackets: number;
  /** 会议文件中的 PCMU 总包数。实际送达页面的 PCM 块另计，起播等待超时可能使后者少于文件包数。 */
  audioPackets: number;
  sourceMismatches: number;
  /** 通过起播保护后送入原生解码的 PCMU 包数，采样来自当前解码线程。 */
  pcmuSubmitted: number;
  pcmBlocks: number;
  pcmSamples: number;
  lastPcmMs: number;
  audioGain: number | null;
  lastPacketMs: number;
  lastReportMs: number;
  pending: boolean;
  decoded: number;
  restarts: number;
  ready: boolean;
  firstMs: number | null;
  lastDrawMs: number;
  lastInputMs: number;
  lastDecodeMs: number;
  lastReceivedMs: number;
  resumedMs: number;
  renderMs: number;
  ackCount: number;
  ackAtLeast40Ms: number;
  ackAtLeast50Ms: number;
  ackMs: number;
  ackMaxMs: number;
  maxGapMs: number;
  meanFps: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  failed: boolean;
}

const observers = new WeakMap<MediaLink, { stats: ReplayStats; start: number }>();

/** 隔离文档每个经典脚本只加载一次，失败不会把缺少函数的半套组合交给回放。 */
function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('本地 SDK 加载失败'));
    document.head.append(script);
  });
}

/** 只读观察页端的接收与绘制出口。始终先按原参数交还 SDK，禁止缓存 VideoFrame 或转移 YUV 引用。 */
function observePage() {
  const deliver = host.deliverDecodedFrame;
  const draw = host.drawWindow;
  if (typeof deliver !== 'function' || typeof draw !== 'function') throw new Error('回放页与组合不匹配');
  host.deliverDecodedFrame = (link, event, pageId) => {
    const target = observers.get(link);
    if (target && event.target === link.videoDecodeWorker) {
      // 原生档可能中途切到 WASM。最后一帧的类型只标注当前路径，累计分类便于识别同一路的混合跑次。
      const planar = event.data.type === 112;
      if (planar) target.stats.wasmFrames++;
      else target.stats.webCodecsFrames++;
      target.stats.received++;
      target.stats.lastReceivedMs = performance.now();
      target.stats.codec = planar ? 'WASM' : 'WebCodecs';
      target.stats.width = event.data.width ?? event.data.frameDecData?.displayWidth ?? 0;
      target.stats.height = event.data.height ?? event.data.frameDecData?.displayHeight ?? 0;
    }
    return deliver(link, event, pageId);
  };
  host.drawWindow = (link, player, packet, frame) => {
    const begin = performance.now();
    const drawn = draw(link, player, packet, frame);
    const target = observers.get(link);
    if (target && drawn) {
      const now = performance.now();
      target.stats.drawn++;
      // 画布像素和 CSS 尺寸可能因设备像素比不同。WebCodecs 不读上次 I420 渲染留下的标志。
      if (!frame && player.gl?.__icpReplaySampled) target.stats.sampled++;
      target.stats.canvasWidth = player.canvas?.width ?? 0;
      target.stats.canvasHeight = player.canvas?.height ?? 0;
      if (target.stats.lastDrawMs) {
        target.stats.maxGapMs = Math.max(target.stats.maxGapMs, Math.round(now - target.stats.lastDrawMs));
      }
      target.stats.firstMs ??= Math.round(now - target.start);
      target.stats.lastDrawMs = now;
      target.stats.renderMs += now - begin;
    }
    return drawn;
  };
}

/** 只建本地接收上下文，禁止真实重拨。能力探测、解码降级、ACK 与挂断走原多窗口逻辑。 */
export function loadReplaySdk() {
  if (loading) return loading;
  const url = new URL('./js/msp-plugin.js', location.href);
  loading = import(/* @vite-ignore */ url.href)
    .then((module) => {
      host.MspPlayer = module.MspPlayer;
      host.VideoCapture = module.VideoCapture;
      return loadScript('./js/amrnb.min.js');
    })
    .then(() => loadScript('./js/huaweiSDK/ICPSDK_ALL.js'))
    .then(() => {
      const ignore = () => undefined;
      // 与 .090 的 ICPSDK 构造函数共用架构判定，避免将非 Windows 主机误报为可用原生 H.265。
      // 不创建带登录与共享信令的 ICPSDK，解码偏好由每轮显式选择，后续仍走原探测和降级。
      const systemType = (['windows', 'arm64', 'amd64'] as const)[host.getDecodeTypeByArch()];
      if (!systemType) throw new Error('组合的系统类型与本地回放不匹配');
      host.cloudICP = {
        config: { mode: 'explore_more', systemType, monitorAutoReconnect: false },
        userInfo: { param: 'mock', ws: '127.0.0.1,8443' },
        util: { getCurrentDate: () => new Date().toISOString(), log: ignore },
        dispatch: {
          device: { videoDevices: [], audioDevices: [], width: 1280, height: 720, frameRate: 25 },
          util: { log: ignore, restfulRequest: ignore },
          event: { EVENT_LIST: { MSPNotify: { onMediaNotify: ignore } } },
        },
      };
      observePage();
      const adapter = new host.ICPSDK_Dispatch_NoPlugin();
      host.cloudICP.dispatch.noplugin = adapter;
      return adapter;
    });
  return loading;
}

/** 容器编号仅引用本地顺序，不采用索引里的号码。SDK 持有容器子节点。 */
export function recordingHost(route: number) {
  return 'recording-host-' + route;
}

/** 一路独占一对工作线程。上报送入量、在途丢弃、送达和成功绘制，换代时用累计偏移避免负帧率。 */
function openRoute(adapter: NoPlugin, source: RecordingRoute, playAudio: boolean) {
  const { summary, body } = source;
  const { route, pt } = summary;
  const cid = ++nextId;
  const start = performance.now();
  const ssrc = mockVideoSsrc(route);
  const stats: ReplayStats = {
    route,
    pt,
    durationMs: summary.durationMs,
    decoded: 0,
    received: 0,
    wasmFrames: 0,
    webCodecsFrames: 0,
    drawn: 0,
    sampled: 0,
    canvasWidth: 0,
    canvasHeight: 0,
    dropped: 0,
    dropBefore5Ms: 0,
    dropAtLeast40Ms: 0,
    decoderPackets: 0,
    audioPackets: summary.audioPackets ?? 0,
    sourceMismatches: summary.sourceMismatches ?? 0,
    pcmuSubmitted: 0,
    pcmBlocks: 0,
    pcmSamples: 0,
    lastPcmMs: 0,
    audioGain: null,
    lastPacketMs: start,
    lastReportMs: 0,
    pending: false,
    restarts: 0,
    ready: false,
    firstMs: null,
    lastDrawMs: 0,
    lastInputMs: start,
    lastDecodeMs: start,
    lastReceivedMs: start,
    resumedMs: start,
    renderMs: 0,
    ackCount: 0,
    ackAtLeast40Ms: 0,
    ackAtLeast50Ms: 0,
    ackMs: 0,
    ackMaxMs: 0,
    maxGapMs: 0,
    meanFps: 0,
    width: 0,
    height: 0,
    fps: 0,
    codec: '等待',
    packets: 0,
    positionMs: 0,
    done: false,
    failed: false,
  };
  // 即使是会议录制也只重放下行，不伪造会议信令或传入会触发上行采集的 call。
  // 在开通返回和解码线程初始化之间设置增益。默认静音仍照常解码，避免意外播出现场谈话。
  const openPlayback: OpenPlayer = (owner, data, config) =>
    adapter.hanndleData_3003_3006(owner, data, config).then((player) => {
      if (!player || owner.closedByRelease) return player;
      try {
        // 旧 API 可能返回 Error，也可能由已退出的音频节点抛错。只有读回有效增益才能交出播放器。
        const failure = playAudio ? undefined : player.volume(0);
        const gain = player.getVolume();
        if (!failure && typeof gain === 'number' && Number.isFinite(gain) && gain >= 0 && (playAudio || gain === 0)) {
          stats.audioGain = gain;
          return player;
        }
      } catch {
        // 下方统一中止开通。不能让静音失败的默认增益接收第一块混音。
      }
      stats.failed = true;
      // 此刻原 3003 已登记播放器，外层开通等待表还没接到返回值。只按 cid 请求关闭会被延后，
      // 返回 null 后等待表又会按未登记处理，留下画布和音频节点。走同一个实例退出入口先收回它们。
      close();
      return null;
    });
  const channel = new MessageChannel();
  const link = adapter.buildWebsocketCon(
    {
      rsp: 3003,
      cid,
      video_ssrc: ssrc,
      audio_ssrc: mockAudioSsrc(route),
      server_video: '127.0.0.1,8443',
      websocketType: 'audioAndVideo',
      fmt: '4',
      videopttype: String(pt),
      audio: '0',
      windowInfos: { playerContainerID: recordingHost(route), videoResizeMode: '0' },
    },
    'audioAndVideo',
    summary.audioPackets ? openPlayback : adapter.hanndleData_3003_3006,
  );
  let decoder: Worker | null = null;
  let priorDecoded = 0;
  let priorDropped = 0;
  let priorBefore5Ms = 0;
  let priorAtLeast40Ms = 0;
  let priorPackets = 0;
  let priorPcmu = 0;
  let sampleAt = start;
  let sampleDrawn = 0;
  let closed = false;

  /** 只读取当前代的低频累计量。旧端口已排队的消息不能覆盖新端口的首个样本。 */
  function observe(event: MessageEvent) {
    if (event.target !== link.videoDecodeWorker || closed) return;
    // .090 的 114 消息在主线程携带 8 kHz 单声道 Int16。只数块和采样点，不保留字节，也不把送达当作听感。
    if (event.data?.type === 114) {
      const { size, start } = event.data;
      if (size !== 320 || start?.byteLength !== size) {
        stats.failed = true;
        return;
      }
      stats.pcmBlocks++;
      stats.pcmSamples += size / Int16Array.BYTES_PER_ELEMENT;
      stats.lastPcmMs = performance.now();
      return;
    }
    const data = event.data?.recordingStats;
    if (!data) return;
    const now = performance.now();
    stats.lastReportMs = now;
    stats.pending = !!data.pending;
    const inputs = priorPackets + data.decoderPackets;
    if (stats.decoderPackets !== inputs) stats.lastPacketMs = now;
    stats.decoderPackets = inputs;
    stats.pcmuSubmitted = priorPcmu + data.pcmuSubmitted;
    stats.ready = !!data.ready;
    stats.dropped = priorDropped + data.dropped;
    // 以丢弃时上一张的等待时长计数，与累计丢弃使用相同的代际边界。无需跨线程比较时间原点。
    stats.dropBefore5Ms = priorBefore5Ms + data.dropBefore5Ms;
    stats.dropAtLeast40Ms = priorAtLeast40Ms + data.dropAtLeast40Ms;
    const decoded = priorDecoded + data.delivered + data.dropped;
    if (stats.decoded !== decoded) stats.lastDecodeMs = now;
    stats.decoded = decoded;
    // 确认往返均值只代表当前解码线程。它包括消息排队和调度，不能当成绘制本身耗时。
    stats.ackCount = data.ackCount;
    stats.ackAtLeast40Ms = data.ackAtLeast40Ms;
    stats.ackAtLeast50Ms = data.ackAtLeast50Ms;
    stats.ackMs = data.ackCount ? data.ackTotalMs / data.ackCount : 0;
    stats.ackMaxMs = data.ackMaxMs;
  }

  /** 允许原解码器因降级被替换。只随本路转移观察监听，不替换本来的 onmessage 或出错处理。 */
  function bindDecoder() {
    if (closed || link.videoDecodeWorker === decoder) return;
    if (decoder) {
      decoder.removeEventListener('message', observe);
      priorDecoded = stats.decoded;
      priorDropped = stats.dropped;
      priorBefore5Ms = stats.dropBefore5Ms;
      priorAtLeast40Ms = stats.dropAtLeast40Ms;
      // 旧代最后一次上报与退出之间可能有未计入的尾数，只保留实际收到的计数，不跨代猜值。
      priorPackets = stats.decoderPackets;
      priorPcmu = stats.pcmuSubmitted;
      stats.restarts++;
      stats.lastReportMs = 0;
      stats.pending = false;
      stats.ready = false;
      stats.ackCount = stats.ackAtLeast40Ms = stats.ackAtLeast50Ms = 0;
      stats.ackMs = stats.ackMaxMs = 0;
    }
    decoder = link.videoDecodeWorker;
    decoder?.addEventListener('message', observe);
  }

  /** 已挂载连接交给 SDK 的正常释放入口。未握手的对象尚未登记，需按实例取消，防止迟到开通。 */
  function close() {
    if (closed) return;
    closed = true;
    observers.delete(link);
    channel.port1.close();
    decoder?.removeEventListener('message', observe);
    if (!link || link.closedByRelease) return;
    try {
      adapter.closeMspPlayerAndDom(cid);
    } finally {
      if (!link.closedByRelease) {
        link.releasedByPage = true;
        link.closedByRelease = true;
        link.onclose({ code: 0, cid });
      }
    }
  }

  try {
    if (!link?.rtpHandleWorker || !link.videoDecodeWorker) throw new Error('媒体线程未创建');
    observers.set(link, { stats, start });
    bindDecoder();
    link.rtpHandleWorker.addEventListener(
      'error',
      () => {
        stats.failed = true;
      },
      { once: true },
    );
    channel.port1.onmessage = ({ data }) => {
      if (closed) return;
      if (data.failed) stats.failed = true;
      else {
        if (stats.packets !== data.packets) stats.lastInputMs = performance.now();
        stats.packets = data.packets;
        stats.positionMs = data.positionMs;
        stats.done = data.done;
      }
    };
    link.rtpHandleWorker.postMessage({ recordingBody: body }, [channel.port2]);
  } catch (error) {
    close();
    throw error;
  }

  return {
    close,
    /** 暂停输入只影响本路文件时钟。解码、显示、回执和业务状态均不伪造暂停消息。 */
    pause(value: boolean) {
      if (!value) stats.resumedMs = performance.now();
      channel.port1.postMessage(value ? 'pause' : 'resume');
    },
    /** 以实际取样间隔计算绘制速率，后台合并定时器不会产生按固定一秒除出的虚高值。 */
    snapshot() {
      bindDecoder();
      const now = performance.now();
      // 首末成功绘制之间有 N-1 个间隔，显式暂停也记入间隔。尾部收尾等待不能冲淡整段均值。
      const elapsedMs = stats.lastDrawMs - start - (stats.firstMs ?? 0);
      if (stats.drawn > 1 && elapsedMs > 0) stats.meanFps = Math.round(((stats.drawn - 1) * 10000) / elapsedMs) / 10;
      // 输入停止后的排空期不再用空白窗口冲掉末次实时值，整段均值仍按实际的首末绘制计算。
      if (!stats.done && now - sampleAt >= 1000) {
        stats.fps = Math.round(((stats.drawn - sampleDrawn) * 10000) / (now - sampleAt)) / 10;
        sampleAt = now;
        sampleDrawn = stats.drawn;
      }
      if (link.closedByRelease || !link.videoDecodeWorker || (!stats.packets && now - start > 15000))
        stats.failed = true;
      return { ...stats };
    },
  };
}

/** 先取得所有路的取消句柄，再由页面持有整批。一条同步失败时也必须撤掉已经打开的其余线程。 */
export function playRecording(
  adapter: NoPlugin,
  sources: RecordingRoute[],
  wasm: boolean,
  fullTexture: boolean,
  playAudio = false,
) {
  // 本文档只允许一个活动批次。这一开关仅由 recording-preview.ts 注入的对照分支读取。
  host.__icpReplayFullTexture = fullTexture;
  host.cloudICP.config.decodeType = wasm ? 1 : undefined;
  const active: ReturnType<typeof openRoute>[] = [];
  function close() {
    for (const session of active.splice(0)) {
      try {
        session.close();
      } catch {
        // 某个播放器退出抛错也要继续释放余下各路，不能让第二次关闭影响新一批。
      }
    }
  }
  try {
    for (const source of sources) active.push(openRoute(adapter, source, playAudio));
  } catch (error) {
    close();
    throw error;
  }
  return {
    close,
    pause: (value: boolean) => active.forEach((session) => session.pause(value)),
    snapshot: () => active.map((session) => session.snapshot()),
  };
}
