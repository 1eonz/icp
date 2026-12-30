/**
 * 页面级旧脚本加载器。按原始经典脚本/模块边界执行，禁止把 UMP 的 ICPSDK 实例带到裸 SDK 页。
 * 仅在用户主动选择原运行时后使用，加载脚本本身不会构造 SDK 或申请权限。
 */
import type { DemoProfile } from '@/contracts/mock';
import type { Fields } from '@/contracts/runtime';

type LegacyMethod = (input: Fields) => unknown;
/** 原多窗口实例持有页端配置，工作台仅在握手完成后设置本地媒体选项。 */
export type SdkInstance = { dispatch: Record<string, Record<string, LegacyMethod>>; config?: Fields };
export interface UmpInstance {
  pendingLoginData?: Fields;
  /** UMP 在建立监控弹窗时异步补全 cid 和 DOM；此字段只读，不接管它的实例映射。 */
  idMap?: ReadonlyArray<{ id: string; target: string; cid?: string; dialogDom?: unknown }>;
  wedcSDK?: SdkInstance;
  monitor: { dial: (...args: unknown[]) => unknown; dialCloseAll: (cid: string) => unknown };
  logout: () => void;
  loginUdc: (user: string, password: string) => void;
}
export type UmpConstructor = { new (config: Fields): UmpInstance; sdkRegister: (args: Fields) => void };
export type LegacyWindow = Window & {
  ICPSDK?: (new (config: Fields) => SdkInstance) | SdkInstance;
  cloudICP?: SdkInstance;
  UMPSDK?: UmpConstructor;
  ICPUISDK?: UmpConstructor;
  myWorker?: SharedWorker;
  /** 原经典脚本的握手编号和发送入口。只在工作台尚未收到编号就离开页面时使用。 */
  tabPageId?: string | number;
  sendMsg2ShareWorker?: (type: string, operation: number, value: unknown) => unknown;
  MessageType?: { LIFECYCLE: string };
  ReqEnum?: { LIFECYCLE: { DESTRUCTPAGE: number } };
  Config?: Fields;
  MspPlayer?: unknown;
  VideoCapture?: unknown;
  MSP_GLOBAL_WASM_INSTANCE?: unknown;
};
export const legacy = window as LegacyWindow;
const registry = new Map<string, Promise<void>>();

/**
 * 原 ICPSDK_ALL 在加载时就监听离页，收到共享线程握手后才有 tabPageId。两者之间刷新时，
 * 旧发送函数会在检查端口前读取 undefined.funcId。此时尚无可注销的编号，也不能伪造空编号发给其它页。
 * 必须在插入脚本前登记，确保先于原脚本的离页监听运行。已有编号时完全沿用原注销和主从移交。
 */
function guardEarlyUnload() {
  const send = legacy.sendMsg2ShareWorker;
  const lifecycle = legacy.MessageType?.LIFECYCLE;
  const destroy = legacy.ReqEnum?.LIFECYCLE?.DESTRUCTPAGE;
  if (legacy.tabPageId !== undefined || !send || lifecycle === undefined || destroy === undefined) return;

  // 原监听一旦请求销毁就立即归还入口。若其它监听阻止了后续监听并取消导航，下一任务也要恢复。
  // 微任务可能在两个原生监听之间执行，提前归还会让刷新再次报错。不要覆盖宿主自行替换的新函数。
  const restore = () => {
    if (legacy.sendMsg2ShareWorker === guarded) legacy.sendMsg2ShareWorker = send;
  };
  const guarded: typeof send = function (this: unknown, type, operation, value) {
    if (type === lifecycle && operation === destroy && value === undefined && legacy.tabPageId === undefined) {
      restore();
      return;
    }
    // 透传其它业务及注册时的空串，保留原参数对象、调用上下文、同步返回和异常。
    return send.call(this, type, operation, value);
  };
  legacy.sendMsg2ShareWorker = guarded;
  window.setTimeout(restore, 0);
}

/** 以文档为基准保存旧 URL。加载失败移除相应节点和缓存，成功的全局脚本绝不重复执行。 */
function append(path: string): Promise<void> {
  const url = new URL(path, document.baseURI).href;
  const cached = registry.get(url);
  if (cached) return cached;
  const promise = new Promise<void>((resolve, reject) => {
    const el = path.endsWith('.css') ? document.createElement('link') : document.createElement('script');
    if (el instanceof HTMLLinkElement) {
      el.rel = 'stylesheet';
      el.href = url;
    } else {
      el.async = false;
      el.src = url;
      if (path.endsWith('/ICPSDK_ALL.js')) {
        el.id = 'icpsdk-script';
        // 同一文档使用固定监听引用，重试不会重复登记。即使后续 UMP 资源仍在下载也允许安全离开。
        window.addEventListener('beforeunload', guardEarlyUnload, true);
      }
    }
    el.onload = () => resolve();
    el.onerror = () => {
      if (el.id === 'icpsdk-script') window.removeEventListener('beforeunload', guardEarlyUnload, true);
      el.remove();
      registry.delete(url);
      reject(new Error('旧资源加载失败 ' + path));
    };
    document.head.appendChild(el);
  });
  registry.set(url, promise);
  return promise;
}

/** 有装配顺序的经典脚本必须串行。旧 script.js 会自行启动业务，React 页不执行它。 */
export async function loadLegacy(profile: DemoProfile) {
  const paths =
    profile === 'sdk'
      ? [
          'js/OpenSource/jquery.min.js',
          'js/amrnb.min.js',
          'js/yuv-render/msp-yuv-player.umd.js',
          'js/yuv-render/demo.js',
          'js/strings_zh.properties.js',
          'js/strings_en.properties.js',
          'js/huaweiSDK/ICPSDK_ALL.js',
        ]
      : [
          'css/ump-demo.css',
          'js/huaweiSDK/UMP_JS_SDK.css',
          'js/huaweiSDK/ICPSDK_ALL.js',
          'js/huaweiSDK/yuv-player.js',
          'js/huaweiSDK/UMP_JS_SDK.js',
          'js/huaweiSDK/jquery.min.js',
          'js/huaweiSDK/sha256.min.js',
          'js/huaweiSDK/lang.js',
          'js/huaweiSDK/i18n-handler.js',
        ];
  for (const path of paths) await append(path);
  if (typeof legacy.ICPSDK !== 'function') throw new Error('未获得原 ICPSDK 构造函数');
  if (profile === 'ump' && (!legacy.UMPSDK || legacy.UMPSDK !== legacy.ICPUISDK)) throw new Error('UMP 旧别名不完整');
}

/** 免插件由原播放器负责初始化 WASM。避免在离线目录页和 UMP 内部再创建第二份实例。 */
export async function preparePlayer() {
  const url = new URL('./js/msp-plugin.js', document.baseURI).href;
  const player = await import(/* @vite-ignore */ url);
  legacy.MspPlayer = player.MspPlayer;
  legacy.VideoCapture = player.VideoCapture;
  if (!legacy.MSP_GLOBAL_WASM_INSTANCE) legacy.MSP_GLOBAL_WASM_INSTANCE = await player.loadWasm();
  if (!legacy.MSP_GLOBAL_WASM_INSTANCE) throw new Error('播放器 WASM 加载失败');
}
