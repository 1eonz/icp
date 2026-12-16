/**
 * 页面级旧脚本加载器。按原始经典脚本/模块边界执行，禁止把 UMP 的 ICPSDK 实例带到裸 SDK 页。
 * 仅在用户主动选择原运行时后使用，加载脚本本身不会构造 SDK 或申请权限。
 */
import type { DemoProfile } from '@/contracts/mock';
import type { Fields } from '@/contracts/runtime';

type LegacyMethod = (input: Fields) => unknown;
export type SdkInstance = { dispatch: Record<string, Record<string, LegacyMethod>> };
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
  Config?: Fields;
  MspPlayer?: unknown;
  VideoCapture?: unknown;
  MSP_GLOBAL_WASM_INSTANCE?: unknown;
};
export const legacy = window as LegacyWindow;
const registry = new Map<string, Promise<void>>();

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
      if (path.endsWith('/ICPSDK_ALL.js')) el.id = 'icpsdk-script';
    }
    el.onload = () => resolve();
    el.onerror = () => {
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
