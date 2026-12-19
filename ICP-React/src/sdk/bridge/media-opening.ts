/**
 * .090 多窗口媒体桥。候选构建在原经典脚本的末尾调用一次，把两处本地方法接到建链状态管理。
 * 本模块只依赖注入的原方法与环境判断，不读取登录对象、信令表或播放器全局，也不注册业务事件。
 */
import type { installOpeningRelease, VoiceRegistration } from '../../runtime/media/opening-release';

type Install = typeof installOpeningRelease;
type LocalMedia = NonNullable<Parameters<Install>[0]>;
type Release = NonNullable<Parameters<Install>[1]>;

/**
 * 按原实例隔离同号通话。首次建立已核对的音视频连接时才分配状态和 pagehide 监听。
 * 传入 registeredVoice 时另处理 1006 与 2003/2007，保留组呼只有上行采集器的合法情形。
 * 适配器不在原实例添加属性，保留原型上的方法参数个数、调用对象、返回值、异常和其他模式的直达路径。
 * 页面进入往返缓存时旧表随取消逻辑撤销，恢复后按需重装。未登记的释放仍由原实现决定如何处理。
 */
export function bindMediaOpening(
  prototype: LocalMedia,
  install: Install,
  release: Release,
  enabled: () => boolean,
  registeredVoice?: VoiceRegistration,
) {
  const build = prototype.buildWebsocketCon;
  const close = prototype.closeMspPlayerAndDom;
  const sessions = new WeakMap<LocalMedia, LocalMedia>();

  prototype.buildWebsocketCon = function (this: LocalMedia, params, type, create) {
    // 普通组合仍按视频入口工作，纯音频专用判断只由已核对 1006 空播放器分支的采集组合提供。
    const voice = !!registeredVoice && type === 'audio' && ['1006', '2003', '2007'].includes(String(params?.rsp));
    const video = type === 'audioAndVideo' && ['3003', '3006'].includes(String(params?.rsp));
    if ((!video && !voice) || !enabled() || params?.cid == null || typeof create !== 'function')
      return build.call(this, params, type, create);
    let media = sessions.get(this);
    if (!media) {
      // 原方法可能继续访问 SDK 实例上的其它方法。绑定真正的 this，不能把只有两个方法的代理交给旧代码。
      const local: LocalMedia = { buildWebsocketCon: build.bind(this), closeMspPlayerAndDom: close.bind(this) };
      install(
        local,
        release,
        () => {
          if (sessions.get(this) === local) sessions.delete(this);
        },
        registeredVoice,
      );
      sessions.set(this, local);
      media = local;
    }
    return media.buildWebsocketCon(params, type, create);
  };
  prototype.closeMspPlayerAndDom = function (this: LocalMedia, cid) {
    const media = sessions.get(this);
    if (!media) return close.call(this, cid);
    return media.closeMspPlayerAndDom(cid);
  };
}
