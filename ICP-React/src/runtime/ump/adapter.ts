/** UMP 单独装配。通过 UMPSDK.sdkRegister 接入通知，防止覆盖 UMP 自己的底层事件回调。 */
import { fields, type Action, type Environment, type Fields } from '@/contracts/runtime';
import { subscribeEvents, dispatch } from '../sdk/dispatch';
import { legacy, type UmpInstance } from '../sdk/loader';

/**
 * UMP 先通过 sdkRegisterHandler 通知 3004，之后 createMonitorDialogDom 才异步填写 idMap。
 * 在这两步之间调用 dialCloseAll(cid) 会被原组件判为不存在。仅等待已登记的那一路，
 * 不调用无参数的“关闭全部”，也不直接操作原组件的 DOM、计时器和播放实例。
 */
export function createUmpReleases() {
  const pending = new Map<string, () => void>();

  /** 远端挂断、断开或页面离开时取消观察，无需再发送一次释放。 */
  function cancel(cid?: string) {
    if (cid) {
      pending.get(cid)?.();
      return;
    }
    for (const dispose of pending.values()) dispose();
  }

  /** 有 cid 且已挂载则同步交回原接口。最长 3 秒只限制页面等待挂载的时间，不修改 SDK 请求超时。 */
  function release(ump: UmpInstance, cid: string, onError: () => void) {
    if (!cid || cid.includes(',')) throw new Error('需要单路通话号');
    if (pending.has(cid)) return;
    const ready = () => ump.idMap?.some((item) => item.cid === cid && item.dialogDom);
    if (ready()) return ump.monitor.dialCloseAll(cid);
    const observer = new MutationObserver(() => {
      if (!pending.has(cid) || !ready()) return;
      cleanup();
      try {
        ump.monitor.dialCloseAll(cid);
      } catch {
        onError();
      }
    });
    const timer = window.setTimeout(() => {
      cleanup();
      onError();
    }, 3000);
    function cleanup() {
      window.clearTimeout(timer);
      observer.disconnect();
      pending.delete(cid);
    }
    pending.set(cid, cleanup);
    observer.observe(document.body, { childList: true, subtree: true });
  }
  return { release, cancel };
}

/** UMP 原版在首次构造时启动登录，异步初始化阶段读取 pendingLoginData。 */
export function startUmp(
  environment: Environment,
  input: Fields,
  callback: (value: unknown) => void,
  notify: (name: string, data: Fields) => void,
) {
  const Ump = legacy.UMPSDK;
  if (!Ump) throw new Error('请先加载 UMP');
  subscribeEvents((args) => Ump.sdkRegister(args), notify);
  const login = { isdn: input.user, isdnPwd: input.password };
  const instance = new Ump({
    ...login,
    mdcIP: environment.serverAddress,
    mode: environment.mode,
    url: '',
    callback,
    // 原 logCallback 可能包含完整配置和业务应答，不把原文并入 React 日志。
    logCallback: () => undefined,
  });
  instance.pendingLoginData = login;
  return instance;
}

/** 保留 UMP 监控位置参数与传入的容器名称。无专属 UMP 方法的摄像头查询走其持有的原 SDK。 */
export function invokeUmp(ump: UmpInstance, action: Action, callback: (value: unknown) => void) {
  const { input, entry } = action;
  const name = entry.domain + '.' + entry.method;
  if (name === 'auth.unifiedLogout') return ump.logout();
  if (name === 'auth.unifiedLogin') return ump.loginUdc(String(input.user), String(input.password));
  if (name === 'video.monitorVideo') {
    const param = fields(input.monitorParam);
    return ump.monitor.dial(input.to, param.fmt, param.mute, param.confirm, param.camera, {}, input.playerContainerID);
  }
  // 单路挂断由同一实例的 createUmpReleases 处理，不能绕过组件的窗口清理走底层 dispatch。
  if (name === 'video.release') throw new Error('请通过 UMP 窗口释放监控');
  const sdk = ump.wedcSDK || legacy.cloudICP;
  if (!sdk) throw new Error('UMP 尚未完成登录');
  return dispatch(sdk, action, callback);
}
