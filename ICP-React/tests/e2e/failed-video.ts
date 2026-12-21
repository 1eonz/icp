/**
 * 模拟多窗口 .090 处理器失败。使用原 RTP 打开事件、等待时钟及 SDK 停止路径。
 * 在本页逐次注入明确的本地异常，单独接收原外层异步事件的拒绝，不能忽略其它脚本异常。
 */
import type { MediaWindow } from './call-probe';

type Reason =
  'missing' | 'closed' | 'constructor' | 'init' | 'player' | 'reentry' | 'decoder' | 'encoder' | 'mount' | 'mounted';
type FailedLink = {
  rtpHandleWorker: Worker | null;
  videoDecodeWorker: Worker | null;
  channel: MessageChannel | null;
  readyState: number;
  closedByRelease?: boolean;
  onerror: (data: object) => void;
  onclose: (data: object) => void;
};
type FailedMedia = {
  eventName: string;
  rsp: string;
  value: { cid: number; playerContainerID: string; desc: string };
};

/**
 * 在预热过的本地模拟页建立一次监控、视频电话或会议，号码和 DOM ID 与同号重开用例一致。
 * 返回的读数供 Playwright 分别核对资源、原异常和上级通知。dispose 还原测试替换的入口。
 */
export function failVideoOpening({
  reason,
  openType,
  meeting = false,
  monitor = false,
  borrowed = false,
  immediate = false,
}: {
  reason: Reason;
  openType: number;
  meeting?: boolean;
  monitor?: boolean;
  borrowed?: boolean;
  immediate?: boolean;
}) {
  const host = window as unknown as MediaWindow & {
    VideoCapture: new (...args: never[]) => { init: () => Promise<boolean> };
    MspPlayer: new (...args: never[]) => { mount: () => void; stop: () => void };
    cloudICP: {
      dispatch: {
        noplugin: {
          buildWebsocketCon: (...args: never[]) => FailedLink;
          waitForDom: (...args: never[]) => Promise<HTMLElement | null>;
        };
        event: { EVENT_LIST: { MSPNotify: { onMediaNotify: (data: FailedMedia) => void } } };
      };
    };
  };
  const { noplugin, event } = host.cloudICP.dispatch;
  const before = { ...host.callStats };
  const Capture = host.VideoCapture;
  const Player = host.MspPlayer;
  const build = noplugin.buildWebsocketCon;
  const waitForDom = noplugin.waitForDom;
  const target = event.EVENT_LIST.MSPNotify;
  const originalNotice = target.onMediaNotify;
  const notices: FailedMedia[] = [];
  const failure = new Error('本地模拟初始化失败');
  let failedLink!: FailedLink;
  let failures = 0;
  let waiting = false;
  let settled = false;
  let rejected = false;
  let overlap: { sent: number; stopped: number; workers: number } | undefined;
  let waitMs = 0;
  // 只记录已知的本地错误结构。旧处理器会捕获上级异常，另记意外通知数，避免被静默吞掉。
  let unexpected = 0;
  target.onMediaNotify = (notice) => {
    if (notice.rsp !== '-1') {
      unexpected++;
      return;
    }
    notices.push(notice);
  };
  // 在真实 3 秒轮询开始前撤下宿主容器。两种情况分别核对自然失败与主动挂断后的原回调。
  if (reason === 'missing' || reason === 'closed') {
    noplugin.waitForDom = function (...args) {
      document.getElementById('early-test-player')?.remove();
      const start = performance.now();
      const task = waitForDom.apply(this, args);
      waiting = true;
      return task.then((result) => {
        waitMs = Math.round(performance.now() - start);
        return result;
      });
    };
  }
  // 只在构造或 init 开始时制造一次故障，保留其它初始化步骤及 stop 方法的原行为。
  if (reason === 'constructor' || reason === 'init' || reason === 'reentry') {
    host.VideoCapture = new Proxy(Capture, {
      construct(original, args) {
        if (reason === 'constructor') throw failure;
        const capture = Reflect.construct(original, args) as InstanceType<typeof Capture>;
        if (reason === 'init') capture.init = () => Promise.reject(failure);
        if (reason === 'reentry') host.closeCall();
        return capture;
      },
    });
  }
  if (reason === 'player') {
    host.MspPlayer = new Proxy(Player, {
      construct() {
        throw failure;
      },
    });
  }
  if (reason === 'mount' || reason === 'mounted') {
    // 保留实际构造和播放端初始化。分别在写 DOM 前、写 DOM 后报错，不能用空播放器绕开音频与画布回收。
    host.MspPlayer = new Proxy(Player, {
      construct(original, args) {
        const player = Reflect.construct(original, args) as InstanceType<typeof Player>;
        const mount = player.mount;
        player.mount = () => {
          if (reason === 'mounted') mount.call(player);
          failures++;
          throw failure;
        };
        return player;
      },
    });
  }
  // 原打开处理器是 async，原生 Worker 不会消费它返回的 Promise。只捕捉本次注入的异常对象，
  // 任何其它异常继续交给页面的 pageerror 断言。启动和停止都由实际生产函数完成。
  noplugin.buildWebsocketCon = function (...args) {
    const link = build.apply(this, args);
    failedLink = link;
    // 本地故障只发生在指定的一次初始化命令。握手、停流 101 和真实停止端口不能由夹具补齐。
    if (reason === 'decoder' || reason === 'encoder') {
      const decoder = link.videoDecodeWorker!;
      const type = reason === 'decoder' ? 1 : 2;
      decoder.postMessage = new Proxy(decoder.postMessage, {
        apply(method, target, args) {
          if (args[0]?.type === type && failures === 0) {
            failures++;
            throw failure;
          }
          return Reflect.apply(method, target, args);
        },
      });
    }
    const worker = link.rtpHandleWorker!;
    const opened = worker.onmessage!;
    worker.onmessage = function (message) {
      const result = opened.call(this, message) as Promise<void>;
      // 端口握手也走这只 Worker，只有旧协议的 ONPEN 才包含等待、创建与登记的完整 Promise。
      if (message.data?.type !== openType) return result;
      return result.then(
        () => {
          settled = true;
        },
        (error: unknown) => {
          if (error !== failure) throw error;
          rejected = true;
          if (immediate) {
            // 同一微任务内重开。不能等待浏览器跑完停止端口的消息后才调用第二次建链。
            reopen();
            const counts = host.callStats;
            overlap = {
              sent: counts.stopsSent - before.stopsSent,
              stopped: counts.workersClosed - before.workersClosed,
              workers: counts.workersCreated - before.workersCreated,
            };
          }
          settled = true;
        },
      );
    };
    return link;
  };
  // 监控走 3003 但没有上行采集器，与点呼的初始化调用不同。
  const business = meeting ? 'conference' : 'video';
  host.chooseCall(monitor ? 'monitor' : business, false, meeting ? 3006 : 3003);
  // 真实上级可能预置同名预览与按钮。用节点身份和焦点检查回收过程中没有先拆下再重建。
  const box = document.getElementById('early-test-player') ?? document.createElement('div');
  const button = document.createElement('button');
  const preview = document.createElement('div');
  if (borrowed) {
    box.id = 'early-test-player';
    if (!box.isConnected) document.body.appendChild(box);
    preview.id = 'captureContainer_early-test-player';
    box.append(button, preview);
    button.focus();
  }
  host.startEarly(borrowed);
  /** 第二代从完全恢复的原入口启动。第一代的迟到事件必须由 SDK 自己隔离。 */
  function dispose() {
    host.VideoCapture = Capture;
    host.MspPlayer = Player;
    noplugin.buildWebsocketCon = build;
    noplugin.waitForDom = waitForDom;
    target.onMediaNotify = originalNotice;
  }
  /** 保留同一宿主节点和 4001，切换到另一种业务，复测旧连接的清理是否会误伤新路。 */
  function reopen() {
    dispose();
    host.chooseCall(meeting ? 'video' : 'conference', false, meeting ? 3003 : 3006);
    host.startEarly(true);
  }
  return {
    /** 仅闭合本次容器缺失的连接，不提前清除计时器或手动构造通知。 */
    close() {
      host.closeCall();
    },
    /** 将媒体资源差额与异步返回结果分开，不能因页面已无线程就推断失败回调已发生。 */
    read() {
      const stats = host.callStats;
      return {
        waiting,
        settled,
        rejected,
        overlap,
        waitMs,
        notices,
        unexpected,
        failures,
        detached:
          !!failedLink.closedByRelease &&
          !failedLink.readyState &&
          !failedLink.rtpHandleWorker &&
          !failedLink.videoDecodeWorker &&
          !failedLink.channel,
        children: document.getElementById('early-test-player')?.childElementCount ?? null,
        hostIntact:
          borrowed && box.firstChild === button && box.lastChild === preview && document.activeElement === button,
        preview: !!document.getElementById('captureContainer_early-test-player'),
        workers: stats.workersCreated - before.workersCreated,
        stopped: stats.workersClosed - before.workersClosed,
        sent: stats.stopsSent - before.stopsSent,
        acknowledged: stats.stopAcknowledged - before.stopAcknowledged,
        earlyDecoders: stats.unstartedStopped - before.unstartedStopped,
        invalid: stats.invalidStops - before.invalidStops,
        captures: stats.captures - before.captures,
        starts: stats.capturesStarted - before.capturesStarted,
        releases: stats.capturesStopped - before.capturesStopped,
        mounted: stats.mounted - before.mounted,
        unmounted: stats.playersStopped - before.playersStopped,
        decoders: stats.initializedDecoders - before.initializedDecoders,
        ports: stats.stopPorts - before.stopPorts,
        closeCalls: stats.closeCalls - before.closeCalls,
        audio: stats.audioCreated - before.audioCreated - (stats.audioClosed - before.audioClosed),
        intervals: stats.intervals - before.intervals,
        devices: stats.requestedDevices - before.requestedDevices,
      };
    },
    reopen,
    /** 同号新路挂载完成后才送达旧错误和关闭，触发点不依赖浏览器异步排队碰巧有多慢。 */
    replay() {
      failedLink.onerror({ cid: 4001, code: 1006 });
      failedLink.onclose({ cid: 4001, code: 1000 });
    },
    /** 验收第二代退出后，只有测试宿主可以移除原先借出的按钮与预览。 */
    dispose() {
      dispose();
      button.remove();
      preview.remove();
    },
  };
}
