/**
 * 独立多窗口宿主的 901 / 39 设备查询。真实注册、设备映射和请求缓存均来自候选，
 * 测试端口只承担受理和转发，浏览器权限及设备均在本页替换，不访问本机麦克风。
 */
import type { TestWindow } from './legacy-port';

type SoundResult = { rsp: string; value: { mic: object[]; speaker: object[] } };
type SoundPage = TestWindow & {
  localDispatch: {
    device: { getSoundDevice(input: { callback(data: { rsp: string }): void }): void };
    event: { register(input: { eventType: string; eventName: string; callback(event: SoundResult): void }): void };
  };
  VideoCapture: { getDevices(): Promise<{ audioDevices: object[]; videoDevices: object[] }> };
};

/** 先拒绝枚举，再返回真实空列表和一个可用的设备。三次受理不能替代三次异步事件。 */
export async function exerciseSoundQuery() {
  const host = window as unknown as SoundPage;
  const { device, event } = host.localDispatch;
  const media = navigator.mediaDevices;
  const request = media.getUserMedia;
  const enumerate = media.enumerateDevices;
  const receipts: string[] = [];
  const events: SoundResult[] = [];
  let calls = 0;
  let selections = 0;
  event.register({
    eventType: 'MSPNotify',
    eventName: 'OnGetSoundDeviceResult',
    callback: (value) => events.push(value),
  });
  try {
    media.getUserMedia = async () => {
      selections++;
      // 授权拒绝只会使设备名不可见，枚举仍然有机会成功。
      throw new DOMException('合成录音权限拒绝', 'NotAllowedError');
    };
    media.enumerateDevices = async () => {
      calls++;
      if (calls <= 2) throw new DOMException('合成设备私有信息', 'NotReadableError');
      if (calls === 3) return [];
      return [{ kind: 'audioinput', label: 'mic', deviceId: 'dev' } as MediaDeviceInfo];
    };
    // 直接调用公开静态方法时仍只暴露两个数组。失败状态仅供同一页内的请求处理使用。
    const raw = await host.VideoCapture.getDevices();
    for (let i = 1; i <= 3; i++) {
      device.getSoundDevice({ callback: (result) => receipts.push(result.rsp) });
      const limit = performance.now() + 4000;
      while ((receipts.length < i || events.length < i) && performance.now() < limit) {
        await new Promise((done) => setTimeout(done, 10));
      }
      if (receipts.length !== i || events.length !== i) throw new Error('设备受理和事件数量异常 ' + i);
    }
    const requests = host.wireRecords.filter((item) => item.op === 901);
    return { raw: JSON.stringify(raw), receipts, events, calls, selections, requests: requests.length };
  } finally {
    media.getUserMedia = request;
    media.enumerateDevices = enumerate;
  }
}

/**
 * 用浏览器实际加载的 VideoCapture 验证内部刷新。合成的麦克风和相机只记录归还次数，
 * 第一次枚举失败不得触发相机探测，第二次成功才允许读取能力。无浏览器设备或平台访问。
 */
export async function exerciseDeviceRefresh() {
  type DeviceCache = {
    audioDevices: object[];
    videoDevices: object[];
    width?: number;
    height?: number;
    frameRate?: number;
  };
  const host = window as unknown as {
    localDispatch: {
      device: DeviceCache;
      noplugin: { getDeciveDetail(): Promise<void>; getAudioDeviceList_wrequst(): Promise<void> };
    };
  };
  const { device, noplugin } = host.localDispatch;
  const media = navigator.mediaDevices;
  const request = media.getUserMedia;
  const enumerate = media.enumerateDevices;
  const permissions = Object.getOwnPropertyDescriptor(navigator, 'permissions');
  const requested: string[] = [];
  const stopped: string[] = [];
  let count = 0;
  const summary = () => [
    device.audioDevices.length,
    device.videoDevices.length,
    device.width ?? null,
    device.height ?? null,
    device.frameRate ?? null,
  ];
  try {
    // 不读本机真实权限。让初始化和被动刷新都走无需音轨的权限查询，便于计数原有的标签探测。
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: async () => ({ state: 'prompt' }) },
    });
    media.getUserMedia = async (constraints) => {
      const kind = constraints?.video ? 'video' : 'audio';
      requested.push(kind);
      const track = {
        stop() {
          stopped.push(kind);
        },
        getCapabilities() {
          return { width: { max: 960 }, height: { max: 540 }, frameRate: { max: 25 } };
        },
      };
      return {
        getTracks: () => [track],
        getVideoTracks: () => (kind === 'video' ? [track] : []),
      } as unknown as MediaStream;
    };
    media.enumerateDevices = async () => {
      if (++count === 1) throw new DOMException('本地枚举失败', 'NotReadableError');
      return [{ kind: 'audioinput' }, { kind: 'videoinput' }] as MediaDeviceInfo[];
    };
    Object.assign(device, { audioDevices: [{}], videoDevices: [{}], width: 1280, height: 720, frameRate: 30 });
    await noplugin.getDeciveDetail();
    const failed = { list: summary(), requested: requested.slice(), stopped: stopped.slice() };
    await noplugin.getDeciveDetail();
    const restored = summary();
    // 旧通知方法仅部分宿主有。这里不补方法，也不把结果送给 39 号事件。
    await noplugin.getAudioDeviceList_wrequst();
    return { failed, restored, requested, stopped, count };
  } finally {
    media.getUserMedia = request;
    media.enumerateDevices = enumerate;
    if (permissions) Object.defineProperty(navigator, 'permissions', permissions);
    else Reflect.deleteProperty(navigator, 'permissions');
  }
}
