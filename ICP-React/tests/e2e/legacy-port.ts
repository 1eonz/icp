/**
 * 仅在 Playwright 隔离页使用。保留原版 SDK 与 UMP 的构造、参数写入、回调和 DOM 行为。
 * 用 MessageChannel 模拟业务 Worker 的另一端，使登录、查询与监控测试完全离线。
 * 不保存原始登录输入，记录仅限断言所需的操作号、参数类型及虚构目标。
 */
export interface WireRecord {
  type: string;
  op: number;
  tab: string;
  funcId?: string | number;
  args?: Record<string, unknown>;
}
export interface TestWindow extends Window {
  wireRecords: WireRecord[];
  /** 仅原版联调台回归注入的下一批登录回执码，端口不保留用户输入。 */
  localLoginReplies?: string[];
  /** 仅独立宿主使用。把下一批合成请求暂存到指定数量，按请求下标生成失败码并倒序回送。 */
  reverseResponses?: string[];
  /** 十域专项才按原始 SDK 的操作号顺序核对。握手、旧用例和没有合成标记的请求不进入此分支。 */
  catalogOperations?: number[];
  deliverCall: (name: string, rsp: string) => void;
  deliverModule: (name: string, moduleType: string) => void;
  /** 仅监控故障隔离页显式登记。按真实共享线程的 13 / 6 下发开通、关闭和按原编号查询的通话表。 */
  mediaCalls?: Record<string, { callState: number }>;
  /** 除监控开停外，仅显式启用设备测试的宿主会用 39 号回调请求页面枚举。 */
  deliverMedia: (funcId: 6 | 13 | 39, value: unknown) => void;
}

/** 必须在 page.addInitScript 调用。浏览器运行此函数时没有测试进程的 import 环境。 */
export function installPort(operations?: number[]) {
  const host = window as unknown as TestWindow;
  const tab = 'local-test-tab';
  const log: WireRecord[] = [];
  host.wireRecords = log;
  class LoopbackWorker {
    readonly port: MessagePort;
    constructor(url: string) {
      if (url !== './js/huaweiSDK/worker.js') throw new Error('原 Worker 相对路径发生变化');
      const channel = new MessageChannel();
      this.port = channel.port1;
      const server = channel.port2;
      const pending: { rsp: string; funcId: number }[] = [];
      // 只保留真实 1001 设备事件登记的键，不能用预设的键掩盖上级注册消息缺失。
      let soundEventId: string | undefined;
      /** 按原页面接收方向发送 JSON 字符串，保留持续事件的字符串 funcId。 */
      function reply(value: Record<string, unknown>, type = 'response') {
        server.postMessage(JSON.stringify({ type, tabPageId: tab, value }));
      }
      // 模块号位于事件顶层，不能按视频的 value.cid 结构读取。原页端按事件注册名查找回调。
      host.deliverModule = (eventName, moduleType) =>
        reply({ funcId: 'ModuleNotify' + eventName, eventName, moduleType }, 'event');
      host.deliverMedia = (funcId, value) => reply({ funcId, value }, 'worker_request');
      host.deliverCall = (eventName, rsp) => {
        reply(
          {
            funcId: 'VoiceNotify' + eventName,
            eventName,
            rsp,
            value: { cid: '71', callee: '8801001', to: '8801001', calltype: 'monitor' },
          },
          'event',
        );
      };
      server.onmessage = (event) => {
        const [body] = event.data;
        const { type, operateId: op, tabPageId, value } = JSON.parse(body);
        const { funcId, ...input } = value;
        const packet: WireRecord = { type, op, tab: tabPageId, funcId };
        // 注销的 value 是握手分配的字符串，不能像普通业务参数一样展开。仅保留已知模拟编号供离页检查。
        if (type === 'lifecycle' && op === 3 && value === tab) packet.args = { value: tab };
        if (host.mediaCalls && type === 'getCloudICP' && input.path === 'util.callStatusMgr.allCalls') {
          // 只回应一次本地结构读取，不能替页端拼接状态判断。普通宿主测试仍沿用原消息脚本。
          log.push(packet);
          reply({ ret: 0, msg: 'success', data: host.mediaCalls, funcId });
          return;
        }
        if (
          operations?.includes(901) &&
          op === 1001 &&
          input.eventType === 'MSPNotify' &&
          input.eventName === 'OnGetSoundDeviceResult'
        ) {
          soundEventId = funcId;
        }
        // 多窗口 901 先让原页端按已登记的事件键查询设备，再独立返回受理结果。
        // 查询输出始终由 SDK 本身构造，端口不代填设备数据，不记录设备名称和标识。
        if (op === 901 && operations?.includes(901)) {
          log.push(packet);
          host.deliverMedia(39, {
            eventName: 'OnGetSoundDeviceResult',
            funcId: soundEventId,
            reqId: tab,
          });
          reply({ rsp: '0', desc: '', funcId });
          return;
        }
        // 独立 SDK 宿主显式指定的合成业务才回送测试回执。旧页面继续使用下方各自的握手和事件脚本。
        // 在创建端口前已限定操作号，禁止将初始化、登录、媒体或其它未知调用的参数持久化。
        // 十域专项复用同一条 MessageChannel，必须同时命中预期操作号、下标和测试标记才可登记参数。
        // 只在隔离宿主内使用无业务含义的合成对象，不放宽其它用例的登录、设备与媒体参数记录范围。
        const catalogRequest =
          host.reverseResponses &&
          host.catalogOperations?.[pending.length] === op &&
          input.probe === 'local-business' &&
          input.index === pending.length;
        const sampleRequest =
          operations?.includes(op) && [201, 204, 302, 305, 413, 417, 502, 508, 601, 701, 702, 902].includes(op);
        if (catalogRequest || sampleRequest) {
          log.push({ ...packet, args: input });
          const responses = host.reverseResponses;
          if (responses) {
            pending.push({ rsp: responses[pending.length]!, funcId });
            if (pending.length === responses.length) {
              delete host.reverseResponses;
              delete host.catalogOperations;
              // 同一端口按发送顺序交付，最后一项作结束标记。中途重复的单次回执不能影响其他请求。
              for (const item of pending.splice(0).reverse()) {
                reply(item);
                if (item.rsp !== '0') reply(item);
              }
            }
            return;
          }
          reply({ rsp: '0', funcId });
          // 此处仅模拟共享线程确认释放后按原编号通知页端退出。是否请求 305、是否误发 301 由被测 SDK 决定。
          if (host.mediaCalls && op === 305) {
            delete host.mediaCalls[input.cid];
            host.deliverMedia(6, input.cid);
          }
          return;
        }
        if (op === 2) {
          // 原构造器会根据架构补默认值。只保留断言所需的枚举，不能把 SDK 初始化原配置挂在窗口上。
          packet.args = { mode: input.mode, systemType: input.systemType, decodeType: input.decodeType };
        }
        if (op === 301 || op === 305 || op === 810 || op === 315) packet.args = input;
        if (op === 101)
          packet.args = { force: input.force, userType: typeof input.user, passwordType: typeof input.password };
        log.push(packet);
        if (op === 1) reply({ tabPageId: tab }, 'lifecycle');
        else if (op === 2) reply({ status: '0', funcId });
        else if (op === 101) reply({ rsp: host.localLoginReplies?.shift() ?? '0', funcId });
        else if (op === 810) reply({ rsp: '0', funcId, list: [{ isdn: '8801001', name: '模拟入口' }], _listTotal: 1 });
        else if (op === 301) reply({ rsp: '0', funcId });
        else if (op === 916) {
          // 已受理和窗口真的隐藏是两次消息，后者通过事件注册的字符串 funcId 路由。
          reply({ rsp: '0', funcId });
          reply(
            {
              eventName: 'OnHideVideoWindowResult',
              funcId: 'MSPNotifyOnHideVideoWindowResult',
              rsp: '0',
              value: { cid: input.cid },
            },
            'event',
          );
        } else if (op === 305) {
          reply({ rsp: '0', funcId });
          host.deliverCall('OnCallRelease', '3009');
        } else if (op === 102) reply({ rsp: '0', funcId });
      };
    }
  }
  Object.defineProperty(window, 'SharedWorker', { value: LoopbackWorker, configurable: true });
}
