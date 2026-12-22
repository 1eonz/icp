/**
 * 仅供原模拟器的隔离页面使用。通过同一个 3003 / 3006 建链入口覆盖监控、视频电话和视频会议。
 * 沿用原 MspPlayer、VideoCapture、Worker 和 WASM。上行使用原脚本的无设备静默分支，
 * 禁止真正请求摄像头、麦克风或远程服务。不把任何音频、像素或网络正文写入报告。
 */
export type MediaBusiness = 'monitor' | 'video' | 'conference';

interface Counts {
  calls: number;
  mounted: number;
  playersStopped: number;
  captures: number;
  capturesStarted: number;
  capturesStopped: number;
  audioCreated: number;
  audioClosed: number;
  requestedDevices: number;
  workersCreated: number;
  workersClosed: number;
  stopsSent: number;
  invalidStops: number;
  // 只统计实际投递过 1 或 2 的解码线程。多次配置、重建编码器仍按本线程一次计算。
  initializedDecoders: number;
  unstartedStopped: number;
  stopPorts: number;
  stopAcknowledged: number;
  intervals: number;
  earlyRequests: number;
  closeCalls: number;
}

export interface MediaWindow extends Window {
  callStats: Counts;
  chooseCall: (kind: MediaBusiness, early: boolean, rsp?: number) => void;
  closeCall: () => void;
  /** 指定复用已有容器时保留 DOM 对象，以便核对迟到的清理不会移除新一代。 */
  startEarly: (reuseBox?: boolean) => void;
}
type Method = (...args: never[]) => unknown;
type Constructor = new (...args: never[]) => Record<string, Method>;

/**
 * 在真实 mount 已成功、尚未喂首包时走原关闭。分别覆盖同一调用栈、同一轮微任务和下一个定时任务。
 * 由调用者先完成 observeBusiness。此处只选择挂断时机，不能代替原停止工具关端口、终止线程或应答。
 */
export function closeAfterMount({ kind, phase }: { kind: MediaBusiness; phase: 'mount' | 'microtask' | 'timer' }) {
  const host = window as unknown as MediaWindow & { MspPlayer: Constructor };
  const Player = host.MspPlayer;
  const before = { ...host.callStats };
  host.chooseCall(kind, false, kind === 'conference' ? 3006 : 3003);
  host.MspPlayer = new Proxy(Player, {
    construct(original, args) {
      const player = Reflect.construct(original, args) as Record<string, Method>;
      host.MspPlayer = Player;
      const mount = player.mount!;
      player.mount = function (...params) {
        const result = Reflect.apply(mount, player, params);
        if (phase === 'mount') host.closeCall();
        if (phase === 'microtask') queueMicrotask(host.closeCall);
        if (phase === 'timer') window.setTimeout(host.closeCall, 0);
        return result;
      };
      return player;
    },
  });
  host.startEarly(true);
  return before;
}

/**
 * 在下一次真实挂载后的微任务中模拟同号换源。旧路已在正式表中，零延时的登记任务尚未退出。
 * 只拒绝为新路创建的第一对端口，随后恢复浏览器构造器，确保旧路正常挂断仍可以等待停止确认。
 * 给测试返回计数和对象比较结果，不保留帧、连接或设备引用。
 */
export function failSourceSwitch() {
  type Link = { closedByRelease?: boolean; rtpHandleWorker?: Worker; videoDecodeWorker?: Worker };
  type Build = (param: { video_ssrc: number }, type: string, handler: Method) => Link;
  const host = window as unknown as MediaWindow & {
    MspPlayer: Constructor;
    cloudICP: { dispatch: { noplugin: { buildWebsocketCon: Build } } };
  };
  const runtime = host.cloudICP.dispatch.noplugin;
  const build = runtime.buildWebsocketCon;
  const Player = host.MspPlayer;
  const before = { ...host.callStats };
  const result = { rejected: false, reused: false, originalWorkers: false };
  runtime.buildWebsocketCon = function (param, type, handle) {
    runtime.buildWebsocketCon = build;
    const first = build.call(this, param, type, handle);
    const receiver = first.rtpHandleWorker;
    const decoder = first.videoDecodeWorker;
    host.MspPlayer = new Proxy(Player, {
      construct(original, args) {
        host.MspPlayer = Player;
        const player = Reflect.construct(original, args) as Record<string, Method>;
        const mount = player.mount!;
        player.mount = function (...values) {
          const mounted = Reflect.apply(mount, player, values);
          queueMicrotask(() => {
            const Channel = window.MessageChannel;
            window.MessageChannel = new Proxy(Channel, {
              construct() {
                window.MessageChannel = Channel;
                throw new DOMException('模拟同号换源端口申请失败', 'QuotaExceededError');
              },
            });
            try {
              build.call(runtime, { ...param, video_ssrc: param.video_ssrc + 1 }, type, handle);
            } catch (error) {
              result.rejected = error instanceof DOMException && error.name === 'QuotaExceededError';
            } finally {
              window.MessageChannel = Channel;
            }
            // 失败后同一监控再下发原参数，必须直接取回旧连接，不能另外建立第三套媒体。
            result.reused = build.call(runtime, { ...param }, type, handle) === first;
            result.originalWorkers =
              !first.closedByRelease && first.rtpHandleWorker === receiver && first.videoDecodeWorker === decoder;
          });
          return mounted;
        };
        return player;
      },
    });
    return first;
  };
  return () => ({
    ...result,
    created: host.callStats.workersCreated - before.workersCreated,
    closed: host.callStats.workersClosed - before.workersClosed,
    invalidStops: host.callStats.invalidStops - before.invalidStops,
    acknowledged: host.callStats.stopAcknowledged - before.stopAcknowledged,
  });
}

/**
 * 短暂延后真实容器的交付，观察正在建链的原解码线程在收到配置之前发出的退出消息。
 * 仅本次开通被拦截，重建仍由原 SDK 完成。返回的控制器不持有连接、线程或画布。
 */
export function holdVideoContainer() {
  type Runtime = {
    waitForDom: (id: string) => Promise<Element | null>;
    buildWebsocketCon: (...args: unknown[]) => { videoDecodeWorker: Worker };
  };
  const host = window as unknown as { cloudICP: { dispatch: { noplugin: Runtime } } };
  const runtime = host.cloudICP.dispatch.noplugin;
  const build = runtime.buildWebsocketCon;
  const wait = runtime.waitForDom;
  const status = { waiting: false, exits: [] as (string | number)[] };
  let resume!: () => void;
  const blocked = new Promise<void>((resolve) => {
    resume = resolve;
  });
  runtime.buildWebsocketCon = function (...args) {
    runtime.buildWebsocketCon = build;
    const link = build.apply(this, args);
    link.videoDecodeWorker.addEventListener('message', ({ data }) => {
      if (data.type === 133 || data.type === 'workerShutdownComplete') status.exits.push(data.type);
    });
    return link;
  };
  runtime.waitForDom = async function (id) {
    runtime.waitForDom = wait;
    const container = await wait.call(this, id);
    status.waiting = true;
    await blocked;
    return container;
  };
  return { status, resume };
}

/** 先于原模拟页加载，统计定时器、线程与音频上下文生命周期。仅保存计数和仍在使用的定时器编号。 */
export function trackMediaResources() {
  const host = window as unknown as MediaWindow;
  const stats: Counts = {
    calls: 0,
    mounted: 0,
    playersStopped: 0,
    captures: 0,
    capturesStarted: 0,
    capturesStopped: 0,
    audioCreated: 0,
    audioClosed: 0,
    requestedDevices: 0,
    workersCreated: 0,
    workersClosed: 0,
    stopsSent: 0,
    invalidStops: 0,
    initializedDecoders: 0,
    unstartedStopped: 0,
    stopPorts: 0,
    stopAcknowledged: 0,
    intervals: 0,
    earlyRequests: 0,
    closeCalls: 0,
  };
  host.callStats = stats;
  // 有意拒绝意外硬件访问。测试规定两份设备列表都为空，只检查无设备静默编码与播放端。
  if (navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = () => {
      stats.requestedDevices++;
      return Promise.reject(new DOMException('本地合成测试不访问采集设备', 'NotAllowedError'));
    };
  const timers = new Set<number>();
  window.setInterval = new Proxy(window.setInterval, {
    apply(original, target, args) {
      const id = Reflect.apply(original, target, args);
      timers.add(id);
      stats.intervals = timers.size;
      return id;
    },
  });
  for (const key of ['clearTimeout', 'clearInterval'] as const) {
    window[key] = new Proxy(window[key], {
      apply(original, target, args) {
        timers.delete(args[0]);
        stats.intervals = timers.size;
        return Reflect.apply(original, target, args);
      },
    });
  }
  // 仅观察真实转移的 101 对端，不代替 SDK 启用端口或回应确认。其它通道仍然是原生 MessageChannel。
  // WeakMap 不保活停止端口。先登记监听，以便候选在收到回报后马上关闭端口时仍能核对结果。
  const pairs = new WeakMap<MessagePort, { sent: boolean }>();
  const Channel = window.MessageChannel;
  window.MessageChannel = class extends Channel {
    constructor() {
      super();
      const state = { sent: false };
      pairs.set(this.port2, state);
      this.port1.addEventListener(
        'message',
        ({ data }) => {
          if (state.sent && data === true) stats.stopAcknowledged++;
        },
        { once: true },
      );
    }
  };
  // 模拟页本身也会 terminate，重复调用只计一次。实际退出另用 Playwright page.workers 核对。
  const Native = window.Worker;
  window.Worker = class extends Native {
    ended = false;
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      stats.workersCreated++;
      // 从真实发送处核对每个线程的最终 101。端口属于浏览器转移列表，不能出现在业务数据对象中。
      // 即使另一个线程恰好少发一次，也不能让同一线程重复发送抵消计数差异。
      let stopped = false;
      const decoder = String(url).includes('video.play.worker.js');
      let initialized = false;
      this.postMessage = new Proxy(this.postMessage, {
        apply(original, target, args) {
          const result = Reflect.apply(original, target, args);
          if (decoder && (args[0]?.type === 1 || args[0]?.type === 2)) {
            if (!initialized) stats.initializedDecoders++;
            if (stopped) stats.invalidStops++;
            initialized = true;
          }
          if (args[0]?.type === 101) {
            if (decoder && !initialized) stats.unstartedStopped++;
            stats.stopsSent++;
            if (stopped || Object.keys(args[0]).length !== 1) stats.invalidStops++;
            const ports = args[1];
            if (ports !== undefined) {
              const state = Array.isArray(ports) && ports.length === 1 ? pairs.get(ports[0]) : undefined;
              if (!state || state.sent) stats.invalidStops++;
              else {
                state.sent = true;
                stats.stopPorts++;
              }
            }
            stopped = true;
          }
          return result;
        },
      });
    }
    override terminate() {
      if (!this.ended) stats.workersClosed++;
      this.ended = true;
      super.terminate();
    }
  };
  window.AudioContext = new Proxy(window.AudioContext, {
    construct(original, args) {
      const audio = Reflect.construct(original, args) as AudioContext;
      stats.audioCreated++;
      const observe = () => {
        if (audio.state === 'closed') {
          stats.audioClosed++;
          audio.removeEventListener('statechange', observe);
        }
      };
      audio.addEventListener('statechange', observe);
      return audio;
    },
  });
}

/**
 * 先按原模拟器成功启停一路，使包内模块就绪。随后只在测试用的原入口上切换合成业务参数。
 * early 在原处理器已经开始、尚未登记播放器时调用一次原释放入口。该时机由处理器入口确定，
 * 不依赖机器速度或随机延时。每次只创建一路，便于区分迟到的调用和下一代同号通话。
 */
export function observeBusiness() {
  const host = window as unknown as MediaWindow & {
    VideoCapture: Constructor;
    MspPlayer: Constructor;
    cloudICP: {
      dispatch: {
        noplugin: {
          buildWebsocketCon: Method;
          closeMspPlayerAndDom: (cid: number) => void;
          hanndleData_3003_3006: Method;
        };
      };
    };
  };
  const stats = host.callStats;
  let kind: MediaBusiness = 'monitor';
  let early = false;
  let response = 3003;
  let cid = 0;
  const runtime = host.cloudICP.dispatch.noplugin;
  host.chooseCall = (next, requestEarly, rsp = 3003) => {
    kind = next;
    early = requestEarly;
    response = rsp;
  };
  host.closeCall = () => {
    stats.closeCalls++;
    runtime.closeMspPlayerAndDom(cid);
  };
  // 提前挂断没有首帧可等。单独调用原建链逻辑，使用已装好的本地 MockWebSocket，不启动喂包定时器。
  // 每次复用同一个容器和号码，可以检测上一轮播放器、定时任务或通话条目没有收干净的情况。
  host.startEarly = (reuseBox = false) => {
    const previous = document.getElementById('early-test-player');
    const box = (reuseBox && previous) || document.createElement('div');
    if (box !== previous) {
      box.id = 'early-test-player';
      box.style.cssText = 'width:480px;height:270px';
      previous?.remove();
      document.body.appendChild(box);
    }
    const param = {
      rsp: 3003,
      cid: 4001,
      video_ssrc: 520001,
      audio_ssrc: 520002,
      server_video: '127.0.0.1,8443',
      websocketType: 'audioAndVideo',
      fmt: '4',
      videopttype: '102',
      windowInfos: { playerContainerID: box.id, videoResizeMode: '0' },
    };
    Reflect.apply(runtime.buildWebsocketCon, runtime, [param, 'audioAndVideo', runtime.hanndleData_3003_3006]);
  };
  // 只在实例上包一层计数，不保留旧实例。保持 this、返回值和原方法执行顺序。
  for (const key of ['VideoCapture', 'MspPlayer'] as const) {
    const capture = key === 'VideoCapture';
    host[key] = new Proxy(host[key], {
      construct(original, args) {
        const instance = Reflect.construct(original, args) as Record<string, Method>;
        if (capture) stats.captures++;
        const start = capture ? 'start' : 'mount';
        const onStart = instance[start]!;
        const onStop = instance.stop!;
        let stopped = false;
        instance[start] = function (...params) {
          const result = Reflect.apply(onStart, instance, params);
          if (capture) stats.capturesStarted++;
          else stats.mounted++;
          return result;
        };
        instance.stop = function (...params) {
          const result = Reflect.apply(onStop, instance, params);
          if (!stopped) {
            if (capture) stats.capturesStopped++;
            else stats.playersStopped++;
          }
          stopped = true;
          return result;
        };
        return instance;
      },
    });
  }
  runtime.buildWebsocketCon = new Proxy(runtime.buildWebsocketCon, {
    apply(original, target, args) {
      const [param, type, handle] = args;
      // 两种接通码均沿用样本内的无 opt 分支，避免模拟为不带画面的 audioAccept。
      param.rsp = response;
      cid = param.cid;
      stats.calls++;
      // .090 worker.js 的 callStatusMgr 规定 VIDEO=1、MONITOR=4、VIDEOCONF=8。
      const callType = { video: 1, monitor: 4, conference: 8 }[kind];
      param.call = { callType };
      param.callStatusMgr = { VIDEO: 1, MONITOR: 4, VIDEOCONF: 8 };
      param.audio = kind === 'monitor' ? '0' : '1';
      if (kind === 'conference') param.confId = 7001;
      if (kind === 'video') param.isVideoDial = 1;
      const dispatch = new Proxy(handle, {
        apply(fn, receiver, values) {
          const result = Reflect.apply(fn, receiver, values);
          if (early) {
            stats.earlyRequests++;
            host.closeCall();
          }
          return result;
        },
      });
      return Reflect.apply(original, target, [param, type, dispatch]);
    },
  });
}
