/** 业务服务组装一次性调用。异步订阅由 PageSession 持有，UI 不直接访问任何 window SDK 全局。 */
import type { ApiEntry } from '@/contracts/mock';
import type { Action, Fields } from '@/contracts/runtime';
import type { Monitor, PageSession } from '@/session';
import { containers, getAction, monitorInput } from './monitor';

/** 所有快捷入口和手工 JSON 调用共用相同的契约，禁止复用旧 SDK 已改写的对象。 */
export function createServices(session: PageSession, catalog: ApiEntry[]) {
  const lookup = (method: string) => getAction(catalog, method);
  const send = (method: string, params: Fields) => session.invoke(lookup(method), params);
  return {
    auth: {
      login: (user: string, password: string) => send('auth.unifiedLogin', { user, password, force: 'false' }),
      logout: () => send('auth.unifiedLogout', {}),
    },
    query: { cameras: () => send('query.queryCameras', {}) },
    video: {
      monitor(to: string, slot: number, fmt: string, scenario: Action['scenario']) {
        const entry = lookup('video.monitorVideo');
        session.invoke(entry, monitorInput(entry, to, slot, session.getSnapshot().mode, fmt), scenario);
      },
      // 服务创建保持纯函数。只有用户选择释放时才登记意图，React 重渲染不会重绑回调。
      stop: (call: Monitor) => session.stop(call, lookup('video.release')),
    },
    invoke(entry: ApiEntry, input: Fields, scenario: Action['scenario']) {
      if (entry.method === 'monitorVideo' && !containers.some((id) => id === input.playerContainerID))
        throw new Error('请选择 playerDiv1 至 playerDiv4 中的一个挂载点');
      if (entry.method === 'videoPoll') throw new Error('videoPoll 是旧页面的轮巡面板，未登记为 SDK 方法。');
      session.invoke(entry, input, scenario);
    },
  };
}
export type Services = ReturnType<typeof createServices>;
