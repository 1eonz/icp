/**
 * 浏览器原运行时。装载脚本、握手、登录和媒体接通均有独立状态。
 * 默认离线页不调用此模块。多窗口从已校验的本机配置初始化，认证参数仅在手动登录时转交原接口。
 */
import type { DemoProfile } from '@/contracts/mock';
import {
  fields,
  initialState,
  type Action,
  type Environment,
  type Fields,
  type Report,
  type Runtime,
} from '@/contracts/runtime';
import { legacy, loadLegacy, preparePlayer, type SdkInstance, type UmpInstance } from './loader';
import { dispatch, endsSession, subscribeEvents } from './dispatch';
import { createUmpReleases, invokeUmp, startUmp } from '../ump/adapter';
import { createFakeCamera } from './fake-camera';

// 原页面经典脚本以顶层 const 声明映射，不能从 window 同名属性读取。仅声明类型，不向全局写入。
declare const _mediaWssMap: ReadonlyMap<unknown, { playerContainerID?: string }>;

/** 与原 monitorVideo 的容器占用检查对应。只返回布尔值，不保留播放器、连接或其他标签页的 cid。 */
export function pollHostsFree(hosts: readonly string[]) {
  if (typeof _mediaWssMap === 'undefined' || !(_mediaWssMap instanceof Map)) return false;
  for (const item of _mediaWssMap.values()) {
    if (item?.playerContainerID && hosts.includes(item.playerContainerID)) return false;
  }
  return hosts.every((id) => document.getElementById(id)?.childElementCount === 0);
}

/** 原版按标签路由，主从关系交给其 SharedWorker。状态不够确定时保留“SDK 管理”，不另选一次主页。 */
export function createOriginalRuntime(profile: DemoProfile): Runtime {
  let state = initialState(profile, 'original');
  let report: Report | undefined;
  let sdk: SdkInstance | undefined;
  let ump: UmpInstance | undefined;
  let env: Environment | undefined;
  let observeApi: ReturnType<typeof subscribeEvents> | undefined;
  let guard: number | undefined;
  // 认证超时后用户可以重试。只持有操作号，旧回执仍需原样交付给时间线，不再改写后一次登录状态。
  let latestAuth = '';
  let disposed = false;
  const releases = createUmpReleases();
  const camera = createFakeCamera();
  const publish = (changes: Partial<typeof state>) => {
    // 主从标签都可能先登出、再收到迟到包。登录状态每次切换都要清空批次，避免把旧包记到下一会话。
    if (changes.isLoggedIn !== undefined && state.isLoggedIn !== changes.isLoggedIn) observeApi?.resetMedia();
    state = { ...state, ...changes };
    report?.({ kind: 'state', state });
  };

  /** 错误只显示处理建议，不能把认证或 SDK 原始配置传入日志。 */
  function fail() {
    if (disposed) return;
    window.clearTimeout(guard);
    publish({ status: 'failed' });
    report?.({
      kind: 'trace',
      phase: 'error',
      method: 'SDK',
      id: 'init',
      data: '初始化失败或超时，请核对配置、网络和权限后重新进入。',
    });
  }
  /** 局部模块断线仍要向日志分发。只有确认会话结束时才撤销延迟释放并清空登录态。 */
  function notify(name: string, data: Fields) {
    if (disposed) return;
    // 退出后旧播放器的最后一次事件不能写入登录页，尤其不能误报新账号的设备授权失败。
    if (name === 'onMediaNotify' && !state.isLoggedIn) return;
    const cid = fields(data.value).cid;
    if (cid != null && (name === 'OnCallRelease' || name === 'OnDialOutFailure')) releases.cancel(String(cid));
    if (endsSession(name, data)) {
      releases.cancel();
      // UMP 执行过一次登录后会忽略再次 loginUdc。沿用原 Demo 的重新进入流程，不重置组件内部标志。
      const needsReload = profile === 'ump' || (name === 'OnDisConnection' && String(data.moduleType) === '3');
      publish({ isLoggedIn: false, status: needsReload ? 'failed' : 'ready' });
    }
    report?.({ kind: 'trace', phase: 'event', eventName: name, method: 'dispatch.event', id: 'event', data });
  }

  /** 首次成功的 status=0 与继承共享线程的握手分开处理；status=1 单独出现也可能是插件失败。 */
  function onStatus(data: Fields) {
    if (disposed) return;
    if (data.status === undefined) return;
    const inherited = String(data.status) === '1' && !!data.serverAddress;
    if (String(data.status) !== '0' && !inherited) {
      fail();
      return;
    }
    window.clearTimeout(guard);
    const instance = sdk ?? legacy.cloudICP;
    // 本机联调跟随新版监控中断通知。只在握手结束后写页端配置，不能把本地策略混入操作 2 的报文。
    if (env?.mode === 'explore_more' && instance?.config) instance.config.monitorReconnectPolicy = 'notify';
    const events = instance?.dispatch.event;
    if (!events?.register) {
      fail();
      return;
    }
    if (!observeApi) {
      observeApi = subscribeEvents((config) => events.register?.(config), notify, 'sdk', env?.mode);
    }
    publish({ status: 'ready', isLoggedIn: state.isLoggedIn || Boolean(inherited && data.rsp === '0') });
  }

  /** 只观察原页面端口的生命周期消息，原 onmessage、回调和跨页选主逻辑保持不变。 */
  function onLifecycle(e: MessageEvent) {
    // SDK 已在 onmessage 解析全部消息。旁路只观察跨页登录广播，避免对媒体消息和大查询结果再次 JSON.parse。
    if (disposed || typeof e.data !== 'string' || !e.data.includes('"lifecycle"')) return;
    try {
      const packet = JSON.parse(e.data);
      // 原 Worker 在登出失败时也广播相同的 msg。只有 rsp 成功才允许清空其他标签的设备和通话。
      if (packet.msg === 'user is logout!' && String(packet.value?.rsp) === '0') publish({ isLoggedIn: false });
      if (packet.msg === 'cloudICP is Init, user is login!' && packet.isdn && String(packet.value?.rsp) === '0') {
        publish({ isLoggedIn: true });
      }
    } catch {
      /* 其它类型的消息由原 SDK 自行处理。 */
    }
  }

  /** 裸 SDK 由当前页构造一次。UMP 则按其原始约定在显式登录动作中构造。 */
  function init() {
    if (disposed || !env || sdk) return;
    const Constructor = legacy.ICPSDK;
    if (typeof Constructor !== 'function') throw new Error('SDK 未就绪');
    legacy.Config = { i18n: { common: { label: { user: '用户', usernotlogined: '尚未登录' } } } };
    // 只展开合法的 config.js 选项。固定回调和 Demo 宿主开关由这里决定，不向旧构造器传入嵌套 config。
    const { config, ...connection } = env;
    sdk = new Constructor({
      ssl_enable: true,
      ringFlag: '0',
      debugMode: 'false',
      videoConfLocalWindow: true,
      ...config,
      ...connection,
      sdkStatusNotify: onStatus,
      mediaType: '2',
      isDemo: false,
      isOpenEventHandle: env.mode === 'wssflow',
      demo_wssflow_enable: true,
    });
    legacy.myWorker?.port.addEventListener('message', onLifecycle);
  }

  /** 回调原样传递到会话层，不将持续事件 Promise 化。 */
  function invoke(action: Action) {
    if (state.status !== 'ready' || !env) throw new Error('请先完成初始化');
    const method = action.entry.domain + '.' + action.entry.method;
    const id = action.id;
    const auth = method === 'auth.unifiedLogin' || method === 'auth.unifiedLogout';
    if (auth) latestAuth = id;
    const callback = (data: unknown) => {
      if (disposed) return;
      if (auth && latestAuth === id) {
        const login = method === 'auth.unifiedLogin';
        if (String(fields(data).rsp) === '0') publish({ isLoggedIn: login });
        // UMP 在失败后不再响应同一实例的 loginUdc，保留旧提示和整页重入流程。
        else if (profile === 'ump' && login) publish({ status: 'failed', isLoggedIn: false });
      }
      report?.({ kind: 'trace', phase: 'callback', method, id, data });
    };
    report?.({ kind: 'trace', phase: 'request', method, id: action.id, data: action.input });
    // 先登记后调用，即使原方法同步产生回调也不会漏掉。UMP 的事件只通过原组件静态入口转发。
    observeApi?.(action.entry);
    if (profile === 'ump') {
      if (!ump && method === 'auth.unifiedLogin') {
        const Ump = legacy.UMPSDK;
        if (!Ump) throw new Error('请先加载 UMP');
        observeApi ??= subscribeEvents((args) => Ump.sdkRegister(args), notify, 'ump');
        ump = startUmp(env, action.input, callback);
      } else if (ump && method === 'video.release') {
        releases.release(ump, String(action.input.cid ?? ''), () => {
          report?.({
            kind: 'trace',
            phase: 'error',
            method,
            id,
            data: 'UMP 监控窗口尚未就绪，未确认挂断，请检查后重试。',
          });
        });
      } else if (ump) invokeUmp(ump, action, callback);
      else throw new Error('请先登录 UMP');
    } else if (sdk) dispatch(sdk, action, callback);
  }

  return {
    start(listener) {
      report = listener;
      publish({});
    },
    load() {
      if (disposed || state.status !== 'idle') return Promise.resolve();
      publish({ status: 'starting' });
      return loadLegacy(profile)
        .then(() => {
          if (!disposed) publish({ status: 'loaded' });
        })
        .catch(() => fail());
    },
    connect(config) {
      if (disposed || state.status !== 'loaded') return;
      if (!window.SharedWorker || !window.isSecureContext) {
        fail();
        return;
      }
      env = { ...config };
      publish({ status: 'starting', mode: env.mode });
      if (profile === 'ump') {
        publish({ status: 'ready' });
        return;
      }
      guard = window.setTimeout(fail, 30000);
      const player = env.mode === 'explore_more' ? preparePlayer() : Promise.resolve();
      player.then(init).catch(fail);
    },
    invoke,
    pollHostsFree,
    setFakeCamera(enabled) {
      // 必须先成功接管媒体入口再声明有视频源，否则无摄像头时可能误向真实设备申请权限。
      if (disposed || profile !== 'sdk' || env?.mode !== 'explore_more' || state.status !== 'ready' || !sdk?.config)
        return;
      if (enabled) camera.enable();
      else camera.disable();
      sdk.config.enableFakeCamera = enabled;
      publish({ fakeCamera: enabled });
    },
    close() {
      disposed = true;
      camera.disable();
      if (state.fakeCamera && sdk?.config) sdk.config.enableFakeCamera = false;
      releases.cancel();
      window.clearTimeout(guard);
      legacy.myWorker?.port.removeEventListener('message', onLifecycle);
      observeApi?.close();
      observeApi = undefined;
      report = undefined;
      // 原 SDK 负责 beforeunload 的页面注销。此处不能登出、关闭共享端口或终止其它标签使用的线程。
    },
  };
}
