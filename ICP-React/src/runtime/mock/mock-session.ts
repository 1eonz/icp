/**
 * Mock 适配器负责端口、错误和资源释放。用 Vite 的 sharedworker 入口保证构建后加载 JS，
 * 禁止把 TypeScript 路径拼给浏览器或者把请求发送给真实 SDK Server。
 */
import OfflineHub from './mock-worker?sharedworker';
import type { Command, DemoProfile, MultiMode } from '@/contracts/mock';
import { initialState, type Action, type Runtime, type Report, type Update } from '@/contracts/runtime';

/** 每种回放模式使用独立的共享线程，同入口同模式的多标签页才共享登录和监控。 */
export function createMockRuntime(profile: DemoProfile, mode: MultiMode): Runtime {
  let worker: SharedWorker | undefined;
  let publish: Report | undefined;
  let timeout: number | undefined;
  const post = (message: Command) => worker?.port.postMessage(message);

  /** 关闭时先取消本端回调，再撤销共享会话里的登记，防止握手超时后的迟到消息恢复一个故障页面。 */
  function detach() {
    window.clearTimeout(timeout);
    if (!worker) return;
    worker.onerror = null;
    worker.port.onmessage = null;
    worker.port.onmessageerror = null;
    try {
      post({ kind: 'close' });
    } finally {
      worker.port.close();
      worker = undefined;
    }
  }

  /** Worker 脚本加载失败、消息反序列化异常和握手超时都应给出恢复入口。 */
  function failure() {
    detach();
    publish?.({ kind: 'state', state: { ...initialState(profile, 'mock'), mode, status: 'failed' } });
    publish?.({
      kind: 'trace',
      id: 'worker',
      method: 'SharedWorker',
      phase: 'error',
      data: '无法建立共享会话，请通过本地 HTTP 或 HTTPS 使用支持 SharedWorker 的浏览器并重试。',
    });
  }

  return {
    start(report) {
      if (worker) return;
      publish = report;
      try {
        worker = new OfflineHub({ name: 'icp-offline-' + profile + '-' + mode });
        timeout = window.setTimeout(failure, 8000);
        worker.onerror = failure;
        worker.port.onmessageerror = failure;
        worker.port.onmessage = (event: MessageEvent<Update>) => {
          if (event.data.kind === 'state') window.clearTimeout(timeout);
          publish?.(event.data);
        };
        post({ kind: 'connect', profile, mode });
      } catch {
        failure();
      }
    },
    invoke(action: Action) {
      if (!worker) throw new Error('离线会话尚未连接');
      post({ kind: 'invoke', action });
    },
    close() {
      detach();
      publish = undefined;
    },
  };
}
