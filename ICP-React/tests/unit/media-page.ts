/**
 * 以正式顺序运行免插件经典脚本。仅在边界替换浏览器、信令和设备，使用真实的登记、停止、路由和重建逻辑。
 * 每例独立于其它话路，模拟的线程只收集消息。停止确认超时后须实际调用 terminate 才计入回收。
 */
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { vi } from 'vitest';
import { modules } from '../../build/integrated/fragments';
import * as lifecycle from '@/sdk/noplugin/lifecycle/page';

const page = modules.page.map((name) => readFileSync('src/sdk/noplugin/page/' + name + '.js', 'utf8')).join('\n;\n');

/** 模拟旧媒体项可被重挂的引用，通话号严格分开字符串与数字。 */
type Cid = number | string;

export function mediaPage() {
  vi.useFakeTimers();
  const log = vi.fn();
  const restfulRequest = vi.fn();
  const postMessage = vi.fn();
  const workers: Thread[] = [];
  const players: Player[] = [];
  const captures: Capture[] = [];
  const callbacks: Record<string, (data: unknown) => unknown> = {};
  class Thread {
    postMessage = vi.fn();
    terminate = vi.fn();
    onmessage!: (event: { data: unknown; target: Thread }) => Promise<void> | void;
    // 脚本尚未执行就加载失败时只派发 error，不能依赖线程内部发出 133。
    onerror?: ((event: Event) => void) | null;

    /** 模拟浏览器从对应 Worker 回送消息，保留 target 身份以测试旧代消息。 */
    send(data: unknown) {
      return this.onmessage({ data, target: this });
    }
    constructor() {
      workers.push(this);
    }
  }
  class Player {
    mount = vi.fn();
    stop = vi.fn();
    handleYUVData = vi.fn();
    handleFrame = vi.fn();
    decodeMode = 0;
    useWebcodecs = false;
    constructor() {
      players.push(this);
    }
  }
  class Capture {
    /** 启动与停止分别计数，数字回零无法说明旧设备究竟有没有停止。 */
    init = vi.fn();
    start = vi.fn();
    stop = vi.fn();
    videoWorker: Thread | null = null;
    setVideoWorker = vi.fn((worker: Thread | null) => {
      this.videoWorker = worker;
    });
    constructor() {
      captures.push(this);
    }
  }
  type Connection = {
    videoDecodeWorker: Thread;
    rtpHandleWorker: Thread;
    closedByRelease?: boolean;
    videoPlayers: Player[];
    onclose: (event: object) => void;
    mediaRebuildProbe?: { firstFrame: () => void };
  };
  const links = new Map<
    Cid,
    { connect: Connection; player: Player; capture?: Capture; videoDecodeWorker?: Thread; monitorRepeatsCid?: Cid }
  >();
  const context = createContext({
    _mediaWssMap: links,
    Worker: Thread,
    MspPlayer: Player,
    VideoCapture: Capture,
    MessageChannel: class {
      port1 = { close: vi.fn(), postMessage: vi.fn(), start: vi.fn() };
      port2 = { close: vi.fn(), postMessage: vi.fn(), start: vi.fn() };
    },
    document: { getElementById: (id: string) => ({ id }) },
    console: { log, info: log, warn: log, error: log, debug: log },
    setTimeout,
    clearTimeout,
    Date,
    performance,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    tabPageId: 1,
    serverLogger: log,
    json2String: JSON.stringify,
    sessionStorage: { getItem: () => null },
    cloudICP: {
      config: { mode: 'explore_more' },
      userInfo: {},
      util: { log, getCurrentDate: () => 1, restfulRequest },
      dispatch: { util: { log }, device: { audioDevices: [], videoDevices: [], width: 640, height: 480 } },
    },
    ICP_Dispatch_Util: function () {},
    funcMap: callbacks,
    mediadataFuncId: 4,
    getMicAudioConstraintsSafe: (value: unknown) => value,
    myWorker: { port: { postMessage } },
    icpMediaLifecycle: lifecycle,
  });
  context.window = context;
  vi.stubGlobal('window', context);
  vi.stubGlobal('MessageChannel', context.MessageChannel);
  /** 只执行测试提供的固定表达式，避免将生产变量挂到 window。 */
  const read = (script: string) => runInContext(script, context);
  const sdk = read(page + '\n;cloudICP.dispatch.noplugin = new ICPSDK_Dispatch_NoPlugin()');
  Object.assign(sdk, {
    waitForDom: async () => true,
    createDom: () => 'preview',
    getUploadEncodeFormat: () => 1,
    getFmt: () => ({ width: 640, height: 480 }),
  });
  const start = read('ICP_Dispatch_Util.prototype.startMedia');
  const value = {
    cid: 42,
    server_video: '0.0.0.0,1',
    rsp: 3003,
    websocketType: 'audioAndVideo',
    call: { callType: 1 },
    callStatusMgr: { VIDEO: 1, VIDEOCONF: 2 },
    windowInfos: { playerContainerID: 'box' },
    videopttype: '102',
    fmt: 2,
  };
  /** 已开通的相同通知允许复用。新建时精确推进到登记等待表退出，避免总是只测到提前取消分支。 */
  async function open(changes: { cid?: Cid } & Record<string, unknown> = {}) {
    const index = workers.length;
    const request = { ...value, ...changes };
    await start({ value: request });
    await workers[index]?.send({ type: 5, cid: request.cid });
    await vi.advanceTimersByTimeAsync(0);
    return links.get(request.cid)!;
  }
  return {
    read,
    context,
    sdk,
    links,
    players,
    workers,
    captures,
    log,
    callbacks,
    postMessage,
    restfulRequest,
    start,
    value,
    open,
  };
}

/** 销毁时撤销计时器和主机桩，真实逻辑是否及时释放在各自用例内断言。 */
export function resetMediaPage() {
  vi.useRealTimers();
  vi.unstubAllGlobals();
}
