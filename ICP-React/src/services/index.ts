/** 业务服务组装一次性调用。异步订阅由 PageSession 持有，UI 不直接访问任何 window SDK 全局。 */
import type { ApiEntry } from '@/contracts/mock';
import { fields, type Action, type Fields } from '@/contracts/runtime';
import type { Monitor, PageSession } from '@/session';
import type { PollInput } from '@/session/video-polling';
import { containers, demoSlots, getAction, monitorHosts, monitorInput } from './monitor';

/** 所有快捷入口和手工 JSON 调用共用相同的契约，禁止复用旧 SDK 已改写的对象。 */
export function createServices(session: PageSession, catalog: ApiEntry[]) {
  const lookup = (method: string) => getAction(catalog, method);
  const send = (method: string, params: Fields) => session.invoke(lookup(method), params);
  /** 预览和执行共享同一个参数工厂，允许预览编辑中的空值，执行时单独校验。 */
  function rehearsalInput(kind: NonNullable<Action['preview']>, number: string, slot: number, fmt: string) {
    const video = kind === 'video';
    const { mode } = session.getSnapshot();
    const sample = lookup(video ? 'video.dialVideo' : 'conf.joinConf').sample.input;
    return {
      ...sample,
      playerContainerID: containers[slot],
      ...(video
        ? { to: number, dialVideoParam: { ...fields(sample.dialVideoParam), fmt, mode } }
        : { confId: number, fmt, windowInfo: { ...fields(sample.windowInfo), mode } }),
    };
  }
  return {
    auth: {
      /** 强制登录只在用户明确勾选后启用，保留原 SDK 的字符串类型，旧调用缺省仍为非强制。 */
      login: (user: string, password: string, force = false) =>
        send('auth.unifiedLogin', { user, password, force: force ? 'true' : 'false' }),
      logout: () => send('auth.unifiedLogout', {}),
    },
    query: { cameras: () => send('query.queryCameras', {}) },
    video: {
      /** 页面轮巡组合两条原方法，不执行目录中只作导航的 videoPoll。 */
      startPolling: (input: PollInput) =>
        session.polling.start(input, lookup('video.monitorVideo'), lookup('video.release')),
      stopPolling: session.polling.stop,
      rehearsalInput,
      /** 每次按最新会话再检查一次。逐路走正常的 monitorVideo 样例、回执与释放，没有批量协议。 */
      fillDemo(fmt: string) {
        const state = session.getSnapshot();
        for (const { slot, to } of demoSlots(state)) {
          const entry = lookup('video.monitorVideo');
          session.invoke(entry, monitorInput(entry, to, slot, state.mode, fmt));
        }
      },
      monitor(to: string, slot: number, fmt: string, scenario: Action['scenario']) {
        const entry = lookup('video.monitorVideo');
        const state = session.getSnapshot();
        if (!monitorHosts(state)[slot]) throw new Error('请选择有效的监控窗口');
        session.invoke(entry, monitorInput(entry, to, slot, state.mode, fmt), scenario);
      },
      // 服务创建保持纯函数。只有用户选择释放时才登记意图，React 重渲染不会重绑回调。
      stop: (call: Monitor) =>
        session.stop(call, lookup(call.preview === 'conference' ? 'conf.exitVideoConf' : 'video.release')),
      /** 离线单次演练沿用入会和点呼样例，给每次调用新的窗口对象。不会主动请求摄像头和麦克风。 */
      rehearse(
        kind: NonNullable<Action['preview']>,
        number: string,
        slot: number,
        fmt: string,
        scenario: Action['scenario'],
      ) {
        const { source, mode } = session.getSnapshot();
        if (source !== 'mock' || mode !== 'explore_more') throw new Error('仅免插件离线入口支持演练');
        if (!monitorHosts(session.getSnapshot())[slot] || !/^\d{1,19}$/.test(number))
          throw new Error('请选择窗口并填写 1 至 19 位模拟号码');
        const entry = lookup(kind === 'video' ? 'video.dialVideo' : 'conf.joinConf');
        const input = rehearsalInput(kind, number, slot, fmt);
        session.invoke(entry, input, scenario, kind);
      },
    },
    invoke(entry: ApiEntry, input: Fields, scenario: Action['scenario']) {
      const hosts = monitorHosts(session.getSnapshot());
      if (entry.method === 'monitorVideo' && !hosts.some((id) => id === input.playerContainerID))
        throw new Error('请选择 playerDiv1 至 playerDiv' + hosts.length + ' 中的一个挂载点');
      if (entry.method === 'videoPoll') throw new Error('请使用视频轮巡面板，videoPoll 未登记为 SDK 方法。');
      session.invoke(entry, input, scenario);
    },
  };
}
export type Services = ReturnType<typeof createServices>;
