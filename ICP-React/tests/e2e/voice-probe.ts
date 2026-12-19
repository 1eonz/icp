/**
 * 在原多窗口模拟器预热后，沿真实 Worker、打包 VideoCapture、MspPlayer 与页面处理器进行纯音频回归。
 * 设备数组保持为空，允许无设备静默编码，WSS 只在模拟器壳内回报长度，不连接服务器。
 */
import type { MediaWindow } from './call-probe';

type VoiceCapture = {
  init: (options: object) => Promise<boolean>;
  start: () => Promise<void>;
  stop: () => Promise<void>;
};
type VoicePlayer = { stop: () => void };
type Params = { cid: number; speaker: string; rsp: number };
type Link = {
  readyState?: number;
  closedByRelease?: boolean;
  MspPlayer?: VoicePlayer | null;
  rtpHandleWorker?: Worker | null;
};
type Handle = (link: Link, data: Params, config: object) => Promise<VoicePlayer | null>;
type Host = MediaWindow & {
  MspPlayer: new (options: object) => VoicePlayer;
  VideoCapture: new (options: { onData: (data: Uint8Array) => void }) => VoiceCapture;
  cloudICP: {
    dispatch: {
      noplugin: {
        buildWebsocketCon: (param: Params, type: 'audio', create: Handle) => Link;
        closeMspPlayerAndDom: (cid: number) => void;
        hanndleData_1006: Handle;
        hanndleData_1011: (data: Params) => Promise<void>;
        hanndleData_2003_2007: Handle;
        hanndleData_2045: (data: Params) => Promise<void>;
        stopCaptureByCid_wrequst: (value: { value: number }) => void;
      };
    };
  };
};

/** 暂缓 init 的返回，不替换真实初始化。释放每一道闸门后检查该连接仍在工作还是已经归还。 */
export async function exerciseVoice() {
  const host = window as unknown as Host;
  const runtime = host.cloudICP.dispatch.noplugin;
  const NativeCapture = host.VideoCapture;
  const NativePlayer = host.MspPlayer;
  const gates: (() => void)[] = [];
  const captures: { starts: number; stops: number; send: (bytes: Uint8Array) => void }[] = [];
  const players: { stopped: boolean }[] = [];
  const links: Link[] = [];
  const initial = { ...host.callStats };
  const cid = 9102;
  const marker = new Uint8Array([23, 14, 9]);
  let wrongLink = 0;

  /** 连接和挂断由浏览器任务驱动。只在确定状态可观察时继续，失败信息保留阶段名。 */
  async function until(ready: () => boolean, stage: string) {
    const end = performance.now() + 10000;
    while (!ready()) {
      if (performance.now() >= end) throw new Error('语音处理未完成 ' + stage);
      await new Promise((done) => setTimeout(done, 10));
    }
  }

  /** 等待一轮事件循环，让原处理器的后台 Promise 先于测试断言完成。 */
  const settle = () => new Promise<void>((done) => setTimeout(done, 0));

  /** 同号连接使用同一组原字段，远端与本端只改变讲话人。媒体地址由本机壳线程截断。 */
  function params(rsp: number, speaker = 'local') {
    return {
      cid,
      rsp,
      user: 'local',
      speaker,
      audio: '8',
      audio_ssrc: 81357,
      audioVolume: '50',
      grpid: 'local-group',
      server: '127.0.0.1,8443',
      websocketType: 'audio',
    };
  }

  /** 记录实际打开的连接。用同一数据对象的引用判断旧 onData 是否进入新链的 111，不记录任何字节。 */
  function open(rsp: number) {
    const handle = rsp === 1006 ? runtime.hanndleData_1006 : runtime.hanndleData_2003_2007;
    const link = runtime.buildWebsocketCon(params(rsp), 'audio', handle);
    links.push(link);
    const worker = link.rtpHandleWorker!;
    worker.postMessage = new Proxy(worker.postMessage, {
      apply(original, target, args) {
        if (args[0]?.type === 111 && args[0].data === marker) {
          wrongLink++;
          return;
        }
        return Reflect.apply(original, target, args);
      },
    });
    return link;
  }

  /** 等待原实现终止专用线程，并核对上一代不会滞留播放器或采集器。 */
  async function closed(link: Link) {
    await until(
      () =>
        !!link.closedByRelease &&
        !link.rtpHandleWorker &&
        host.callStats.workersClosed === host.callStats.workersCreated,
      '释放',
    );
  }

  host.VideoCapture = new Proxy(NativeCapture, {
    construct(target, args) {
      const capture = Reflect.construct(target, args) as VoiceCapture;
      const states = { starts: 0, stops: 0, send: args[0].onData };
      captures.push(states);
      const init = capture.init.bind(capture);
      const start = capture.start.bind(capture);
      const stop = capture.stop.bind(capture);
      capture.init = async (options) => {
        const result = await init(options);
        if (!result) throw new Error('无设备静默初始化失败');
        await new Promise<void>((release) => gates.push(release));
        return result;
      };
      capture.start = () => {
        states.starts++;
        return start();
      };
      capture.stop = () => {
        states.stops++;
        return stop();
      };
      return capture;
    },
  });
  host.MspPlayer = new Proxy(NativePlayer, {
    construct(target, args) {
      const instance = Reflect.construct(target, args) as VoicePlayer;
      const state = { stopped: false };
      players.push(state);
      const stop = instance.stop.bind(instance);
      instance.stop = () => {
        state.stopped = true;
        return stop();
      };
      return instance;
    },
  });
  try {
    // 1006 本端只有采集。空播放器是合法结果，必须保留连接等待随后的 1011。
    const group = open(1006);
    await until(() => gates.length === 1, '组呼上行初始化');
    gates.shift()!();
    await until(() => group.MspPlayer === null && captures[0]?.starts === 1, '本端讲话');
    await settle();
    const speakerAlive = group.readyState === 1 && !group.closedByRelease;
    await runtime.hanndleData_1011(params(1011, 'remote'));
    const receiving = group.MspPlayer;
    const changing = runtime.hanndleData_1011(params(1011));
    await until(() => gates.length === 1, '抢权等待');
    await runtime.hanndleData_1011(params(1011, 'other'));
    const changed = group.MspPlayer;
    gates.shift()!();
    await changing;
    const roleKept =
      !!receiving && !!changed && receiving !== changed && group.MspPlayer === changed && players[0]?.stopped;
    runtime.closeMspPlayerAndDom(cid);
    await closed(group);

    // 初始建链还在等待采集，此时没有播放器可挂断，必须让本地关闭意图能找到该连接。
    const early = open(1006);
    await until(() => gates.length === 1, '组呼建链提前挂断');
    runtime.closeMspPlayerAndDom(cid);
    gates.shift()!();
    await closed(early);

    // 点呼先接收下行。挂断时取消未完成的上行，旧回调不能通过下一通的同号连接发出。
    const dial = open(2003);
    await until(() => gates.length === 1 && !!dial.MspPlayer, '点呼下行就绪');
    runtime.closeMspPlayerAndDom(cid);
    await closed(dial);
    const pending = gates.shift()!;
    const answer = open(2007);
    await until(() => gates.length === 1 && !!answer.MspPlayer, '同号重开');
    const next = answer.MspPlayer;
    pending();
    await settle();
    captures[3]!.send(marker);
    gates.shift()!();
    await until(() => captures[4]?.starts === 1, '新上行启动');
    runtime.stopCaptureByCid_wrequst({ value: cid });
    const resume = runtime.hanndleData_2045(params(2045));
    await until(() => gates.length === 1, '重开麦克风');
    gates.shift()!();
    await resume;
    const answerAlive = !!next && answer.MspPlayer === next && !answer.closedByRelease;
    runtime.closeMspPlayerAndDom(cid);
    await closed(answer);
    await until(() => host.callStats.audioClosed === host.callStats.audioCreated, '音频上下文退出');
    return {
      initial,
      final: { ...host.callStats },
      speakerAlive,
      roleKept,
      answerAlive,
      wrongLink,
      players: players.map((state) => state.stopped),
      captures: captures.map(({ starts, stops }) => ({ starts, stops })),
      closed: links.filter((entry) => entry.closedByRelease).length,
    };
  } finally {
    for (const release of gates) release();
    if (links.some((entry) => !entry.closedByRelease)) runtime.closeMspPlayerAndDom(cid);
    host.VideoCapture = NativeCapture;
    host.MspPlayer = NativePlayer;
  }
}
