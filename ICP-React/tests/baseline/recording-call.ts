/**
 * 只在 Playwright 的单路隔离回放页启用。原包没有点呼或会控信令，测试补充本机的业务类型和开通号。
 * 沿用回放页原有的下行、读回静音增益和停止逻辑。真实采集请求始终由浏览器内的拒绝替身截住。
 */
interface TestOpening {
  cid: number;
  windowInfos: { playerContainerID: string };
  rsp: number;
  call?: { callType: number };
  callStatusMgr?: { VIDEO: number; MONITOR: number; VIDEOCONF: number };
}
interface MediaNotice {
  eventName: string;
  rsp: string;
  value: { cid: number; playerContainerID?: string; desc?: string };
}
interface ReplayHost {
  ICPSDK_Dispatch_NoPlugin?: {
    prototype: { buildWebsocketCon(input: TestOpening, kind: string, create: unknown): unknown };
  };
  VideoCapture: { prototype: { start(): Promise<void> } };
  cloudICP: {
    dispatch: {
      device: Record<string, unknown>;
      event: { EVENT_LIST: { MSPNotify: { onMediaNotify(input: MediaNotice): void } } };
    };
  };
}
// 经典脚本的私有表只核对释放后的条目数，不向测试进程传递任何连接、参数或媒体。
declare const _mediaWssMap: ReadonlyMap<number, unknown>;

/** 首次开播前选择 3006 会议或 3003 点呼。返回浏览器内读数函数，挂断后恢复测试替身并只交还计数。 */
export function observeRejectedCall(conference: boolean) {
  const host = window as unknown as ReplayHost;
  const devices = navigator.mediaDevices;
  const originalGet = devices.getUserMedia;
  const stats = { openings: 0, requests: 0, starts: 0, failures: 0, invalid: 0 };
  const restore: (() => void)[] = [];
  // 只允许通过这个本地替身验证 NotAllowedError。无法装入时直接拒绝测试，不降级到真实摄像头或麦克风。
  const reject = async () => {
    stats.requests++;
    throw new DOMException('本机合成拒绝', 'NotAllowedError');
  };
  devices.getUserMedia = reject;
  if (devices.getUserMedia !== reject) throw new Error('未能隔离采集');

  /** 经典脚本首次按需加载。只包住媒体入口一次，保留其 this、返回值、原处理器和本地收包线程。 */
  function install() {
    const sdk = host.ICPSDK_Dispatch_NoPlugin?.prototype;
    if (!sdk) return;
    document.removeEventListener('load', install, true);
    const build = sdk.buildWebsocketCon;
    sdk.buildWebsocketCon = function (input, type, create) {
      sdk.buildWebsocketCon = build;
      if (devices.getUserMedia !== reject || type !== 'audioAndVideo' || input.call) throw new Error('开通条件不符');
      stats.openings++;
      const { dispatch } = host.cloudICP;
      const originalDevice = dispatch.device;
      const capture = host.VideoCapture.prototype;
      const start = capture.start;
      const events = dispatch.event.EVENT_LIST.MSPNotify;
      const notice = events.onMediaNotify;
      restore.push(() => {
        dispatch.device = originalDevice;
        capture.start = start;
        events.onMediaNotify = notice;
      });
      // 只给空的本机设备描述，使原 init 进入权限申请。明确拒绝后即使误调 start 也不能打开任何采集源。
      dispatch.device = { ...originalDevice, audioDevices: [{}], videoDevices: [{}], micPermission: 'prompt' };
      capture.start = async () => {
        stats.starts++;
      };
      events.onMediaNotify = (event) => {
        if (event.rsp === '-1') {
          stats.failures++;
          if (
            event.eventName !== 'onMediaNotify' ||
            event.value.cid !== input.cid ||
            event.value.playerContainerID !== input.windowInfos.playerContainerID ||
            event.value.desc !== '用户拒绝访问媒体设备'
          )
            stats.invalid++;
        }
        notice.call(events, event);
      };
      // 使用 .090 共享线程的实际枚举，编号和同步源仍是回放页的本机替代值。两种业务各建一条独立下行。
      const types = { VIDEO: 1, MONITOR: 4, VIDEOCONF: 8 };
      return build.call(
        this,
        {
          ...input,
          rsp: conference ? 3006 : 3003,
          call: { callType: conference ? types.VIDEOCONF : types.VIDEO },
          callStatusMgr: types,
        },
        type,
        create,
      );
    };
    restore.push(() => {
      sdk.buildWebsocketCon = build;
    });
  }
  // 首次播放会动态插入经典脚本。资源 load 的传播路径不包含 window，必须在 document 捕获阶段
  // 安装，才能赶在脚本自身 onload 继续创建适配器之前接管首次开通。后续轮次可直接使用已加载的原型。
  if (host.ICPSDK_Dispatch_NoPlugin) install();
  else document.addEventListener('load', install, true);
  return () => {
    document.removeEventListener('load', install, true);
    devices.getUserMedia = originalGet;
    for (const undo of restore) undo();
    if (typeof _mediaWssMap === 'undefined' || _mediaWssMap.size || document.querySelector('[id^="captureContainer_"]'))
      stats.invalid++;
    return stats;
  };
}
