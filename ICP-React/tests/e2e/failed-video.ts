/**
 * 模拟多窗口 .090 处理器失败。使用原 RTP 打开事件、等待时钟及 SDK 停止路径。
 * 在本页逐次注入明确的本地异常，单独接收原外层异步事件的拒绝，不能忽略其它脚本异常。
 */
import type { MediaWindow } from './call-probe';

type Reason = 'missing' | 'closed' | 'constructor' | 'init' | 'player' | 'reentry';
type FailedMedia = {
  eventName: string;
  rsp: string;
  value: { cid: number; playerContainerID: string; desc: string };
};

/**
 * 在预热过的本地模拟页建立一次视频电话，电话号和 DOM ID 与同号重开用例一致。
 * 返回的读数供 Playwright 分别核对资源、原异常和上级通知。dispose 还原测试替换的入口。
 */
export function failVideoOpening({ reason, openType }: { reason: Reason; openType: number }) {
  const host = window as unknown as MediaWindow & {
    VideoCapture: new (...args: never[]) => { init: () => Promise<boolean> };
    MspPlayer: new (...args: never[]) => object;
    cloudICP: {
      dispatch: {
        noplugin: {
          buildWebsocketCon: (...args: never[]) => { rtpHandleWorker: Worker };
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
  let waiting = false;
  let settled = false;
  let rejected = false;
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
  // 原打开处理器是 async，原生 Worker 不会消费它返回的 Promise。只捕捉本次注入的异常对象，
  // 任何其它异常继续交给页面的 pageerror 断言。启动和停止都由实际生产函数完成。
  noplugin.buildWebsocketCon = function (...args) {
    const link = build.apply(this, args);
    const worker = link.rtpHandleWorker;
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
          settled = true;
        },
      );
    };
    return link;
  };
  host.chooseCall('video', false, 3003);
  host.startEarly();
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
        waitMs,
        notices,
        unexpected,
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
        audio: stats.audioCreated - before.audioCreated - (stats.audioClosed - before.audioClosed),
        intervals: stats.intervals - before.intervals,
        devices: stats.requestedDevices - before.requestedDevices,
      };
    },
    /** 下一种故障仍从相同的原始入口开始，失败时也不污染后续模拟。 */
    dispose() {
      host.VideoCapture = Capture;
      host.MspPlayer = Player;
      noplugin.buildWebsocketCon = build;
      noplugin.waitForDom = waitForDom;
      target.onMediaNotify = originalNotice;
    },
  };
}
