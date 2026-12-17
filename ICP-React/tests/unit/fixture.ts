/** 测试只读项目中随站点提供的脱敏资料。分域解析方式与浏览器一致，不从用户原资料目录加载。 */
import { readFileSync, readdirSync } from 'node:fs';
import type { MockModuleFile } from '@/contracts/mock';
import { initialState, type Action, type Report, type Runtime, type Source } from '@/contracts/runtime';
import { indexCatalog } from '@/runtime/mock/catalog';
import { getAction } from '@/services/monitor';
import { PageSession } from '@/session';
import { createServices } from '@/services';

export const files: MockModuleFile[] = readdirSync('mock/data')
  .sort()
  .map((file) => JSON.parse(readFileSync('mock/data/' + file, 'utf8')));
export const entries = indexCatalog(files);

/** 独立请求副本用来检查原 SDK 修改入参后，下一次使用的模板仍保持不变。 */
export function command(name: string): Action {
  const entry = getAction(entries, name);
  return { id: 'test', entry, input: structuredClone(entry.sample.input), scenario: 'normal' };
}

/**
 * 可控的回调顺序。生产适配器保留多次回调，测试里主动投递迟到事件和同步拒绝，
 * 无需依赖 setTimeout 抢在浏览器或设备之前发送下一条消息。
 */
export function harness(source: Source = 'mock', pollHostsFree?: Runtime['pollHostsFree']) {
  const requests: Action[] = [];
  let emit: Report = () => {
    throw new Error('未启动测试会话');
  };
  let starts = 0;
  let closes = 0;
  const runtime: Runtime = {
    // 原 SDK 的释放事件和媒体映射可分步清理，轮巡用例单独控制映射是否可复用。
    pollHostsFree,
    start(listener) {
      starts++;
      emit = listener;
    },
    invoke(action) {
      requests.push(action);
    },
    close() {
      closes++;
    },
  };
  const session = new PageSession('sdk', source, runtime);
  const services = createServices(session, entries);
  session.start();
  const update = (loggedIn: boolean) =>
    emit({ kind: 'state', state: { ...initialState('sdk', source), isLoggedIn: loggedIn, status: 'ready' } });
  update(true);
  function answer(index: number, data: unknown) {
    const { id, entry } = requests[index]!;
    emit({ kind: 'trace', method: entry.domain + '.' + entry.method, phase: 'callback', id, data });
  }
  function notify(index: number, name: string, cid = '42', callee = '8801001') {
    // 原版可有不对应任何页面请求的持续事件。离线演练按操作号关联，不给电话或会议补监控类型。
    const request = requests[index];
    const method = request ? request.entry.domain + '.' + request.entry.method : 'video.monitorVideo';
    emit({
      kind: 'trace',
      method,
      phase: 'event',
      id: source === 'mock' ? requests[index]!.id : 'event',
      eventName: name,
      data: { value: { cid, callee, ...(method === 'video.monitorVideo' ? { calltype: 'monitor' } : {}) } },
    });
  }
  return {
    session,
    services,
    requests,
    answer,
    notify,
    update,
    snapshot: session.getSnapshot,
    counts: () => ({ starts, closes }),
  };
}
