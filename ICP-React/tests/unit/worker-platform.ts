/**
 * 离线运行锁定的 .090 经典 SharedWorker 脚本，保留原 onconnect、业务分发、请求组装与重试。
 * 浏览器传输使用本测试的内存对象。测试环境不提供真实 fetch、XMLHttpRequest、WebSocket 或业务凭据。
 * 所有入参均为合成值。记录只用于本轮断言，不导出网络内容、不转发 SDK 控制台。
 */
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { legacySources } from '../../build/integrated/sources';
import type { Fields } from '@/contracts/runtime';
import { fields } from '@/contracts/runtime';

interface WorkerPacket {
  type: string;
  tabPageId: string;
  value: Fields;
}
interface Port {
  onmessage?: (event: { data: [string] }) => void;
  postMessage: (message: string) => void;
}
interface Scope {
  onconnect: (event: { ports: Port[] }) => void;
  cloudICP: {
    dispatch: { webSocket: { _medisServerWs?: { send: (value: string) => void } } };
    util: {
      callStatusMgr: {
        GROUP: number;
        VIDEO: number;
        VIDEOCONF: number;
        MONITOR: number;
        CONNECTING: number;
        updateCallStatus(type: number, state: number, data: Fields): void;
      };
    };
  };
}

/**
 * 每个用例启用独立上下文。定时器由 Vitest 虚拟时钟管理，便于精确检查间隔且不实际等几秒。
 * 站点原件通过 verify:runtime 单独校验。Worker 为经典脚本，必须避开 ESM 的模块作用域。
 */
export function createOfflineWorker(profile: 'sdk' | 'ump' | 'integrated') {
  const requests: OfflineRequest[] = [];
  const sockets: OfflineSocket[] = [];
  const replies: WorkerPacket[] = [];
  const commands: Fields[] = [];
  let tab = '';

  /** 保留原调用 open → setRequestHeader → send 的参数，只有测试主动给出结果时才触发就绪回调。 */
  class OfflineRequest {
    url = '';
    method = '';
    timeout = 0;
    headers: Record<string, string> = {};
    body?: Fields;
    readyState = 0;
    status = 0;
    responseText = '';
    onreadystatechange?: () => void;
    ontimeout?: () => void;

    open(method: string, url: string) {
      this.method = method;
      this.url = url;
      this.readyState = 1;
    }
    setRequestHeader(key: string, value: string) {
      this.headers[key] = value;
    }
    send(text?: string) {
      this.body = text === undefined ? undefined : JSON.parse(text);
      requests.push(this);
    }
    /** 模拟浏览器读完完整响应。业务错误用正常 HTTP 状态携带 rsp，网络错误可单独指定 HTTP 状态。 */
    complete(data: Fields, status = 200) {
      this.responseText = JSON.stringify(data);
      this.status = status;
      this.readyState = 4;
      this.onreadystatechange?.();
    }
  }

  /** 仅模拟连接事件和业务文本，不创建网络连接。控制登录成功与后续通知分开发生。 */
  class OfflineSocket {
    readonly url: string;
    readonly sent: Fields[] = [];
    readonly OPEN = 1;
    readyState = 1;
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    constructor(url: string) {
      this.url = url;
      sockets.push(this);
    }
    send(value: string) {
      this.sent.push(JSON.parse(value));
    }
    receive(data: Fields) {
      this.onmessage?.({ data: JSON.stringify(data) });
    }
    close() {
      this.readyState = 3;
    }
  }

  const globals = {
    XMLHttpRequest: OfflineRequest,
    WebSocket: OfflineSocket,
    // 原脚本的 serverLogger 也会走 fetch。直接返回合成状态，不保存它收到的调试正文。
    fetch: () => Promise.resolve({ ok: true, status: 200 }),
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
    navigator: { onLine: true, userAgent: 'Offline', platform: 'Win32' },
  };
  const scope = globals as unknown as Scope;
  // 组合侧执行与构建器相同的已核验源码序列。SDK 和 UMP 分别读取自己的原件，不能混用它们的业务实现。
  const code =
    profile === 'integrated'
      ? legacySources().worker
      : readFileSync('vendor/' + profile + '/js/huaweiSDK/worker.js', 'utf8');
  new Script(code, { filename: 'worker.js' }).runInNewContext(globals, { timeout: 3000 });
  const port: Port = {
    postMessage(message) {
      const packet = JSON.parse(message);
      if (packet.type === 'log') return;
      if (typeof packet.value === 'string') packet.value = JSON.parse(packet.value);
      replies.push(packet);
    },
  };
  scope.onconnect({ ports: [port] });

  /** 对齐原页端的单元素数组和 JSON 字符串格式。只有本地测试自选 funcId，tabPageId 由原握手分配。 */
  function request(operateId: number, value: Fields, type = 'request') {
    const packet = { type, operateId, tabPageId: tab, value };
    port.onmessage?.({ data: [JSON.stringify(packet)] });
  }
  request(1, {}, 'lifecycle');
  tab = replies[0]!.tabPageId;
  request(
    2,
    {
      serverAddress: '127.0.0.1',
      serverDomain: '127.0.0.1',
      serverHttpPort: '8002',
      serverWSPort: '8002',
      mode: 'explore_more',
      ringFlag: '0',
      funcId: 'sdkStatusNotify',
    },
    'lifecycle',
  );

  /** 独立捕获一条本地 MSP 文本命令，只替换末端连接对象。未模拟插件启动、媒体流或硬件设备。 */
  function listenForMsp() {
    scope.cloudICP.dispatch.webSocket._medisServerWs = {
      send(text) {
        const message = fields(JSON.parse(text));
        if (message.description !== 'msp_client_log_out') commands.push(message);
      },
    };
  }
  /** 只合成接通状态的输入，登记和查表均交给本版 Worker。组呼按组号记账，其余通话按 cid 记账。 */
  function connectCall(kind: 'GROUP' | 'VIDEO' | 'VIDEOCONF' | 'MONITOR', cid: string) {
    const manager = scope.cloudICP.util.callStatusMgr;
    manager.updateCallStatus(manager[kind], manager.CONNECTING, {
      grpid: '0073',
      value: { cid, caller: '0001', callee: '0002', fmt: '4' },
    });
  }
  return { requests, sockets, commands, replies, request, tab, listenForMsp, connectCall };
}
