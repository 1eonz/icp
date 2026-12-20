/**
 * 免插件专用 Worker 主动停流候选。调用方仍同步摘除连接引用、撤销业务映射并关闭原通道。
 * 这里只为本次终止转移一只独立端口，不在旧消息对象上增减字段，不等待服务器或更改上层回调。
 * 本模块不管理 SharedWorker，不介入解码线程在内部直接调用 onmessage 的自愈重置。
 */

type StopResult = 'acknowledged' | 'failed' | 'timeout' | 'unavailable' | 'unstarted';

/**
 * 仅用于解码初始化刚投递、页端同步挂载就失败的连接。Firefox 实测此时并发停止可能留下
 * 无法执行任务的解码线程记录，单纯调换投递顺序仍会复现。先切断旧 RTP 回调，等解码端退出
 * 后立即通知 RTP 端清理，两个阶段共用原有的本地超时预算（毫秒），不依赖固定的启动等待。
 * 只捕获这两只专用线程，既不保留连接和播放器，也不按号码查找后来重开的通话。
 */
export function stopFailedVideoWorkers(
  transport: Worker,
  decoder: Worker,
  command: { type: number },
  timeoutMs: number,
  stop: typeof stopMediaWorker,
) {
  const deadline = performance.now() + timeoutMs;
  transport.onmessage = null;
  stop(decoder, command, timeoutMs, () => {
    // 解码端超时或确认端口创建失败也会进入本回调。剩余时间耗尽仍投递一次原 101 并安排立即回收。
    const remaining = Math.max(0, deadline - performance.now());
    stop(transport, command, remaining);
  });
}

/**
 * 发出原 CMD_STOP 并给专用线程一次执行清理分支的机会。默认 500 ms 为本地实验兜底时间，
 * 非服务器超时。每次调用的闭包只持有该 Worker 和私有端口，绝不按 cid 回查或终止下一代会话。
 * 可选的 onSettled 只供隔离实验记录原因。旧线程不认识附带端口时由超时强制回收。
 * unstarted 仅限上层已取消且从未投递编解码初始化的专用线程，直接按原时序结束。
 */
export function stopMediaWorker(
  worker: Worker,
  command: { type: number },
  timeoutMs = 500,
  onSettled?: (reason: StopResult) => void,
  unstarted = false,
) {
  let settled = false;
  let timer: number | undefined;
  let channel: MessageChannel | undefined;

  /** 终止前先取消确认与超时。即使关闭端口时浏览器已撤走文档，也继续尝试终止本线程。 */
  function finish(reason: StopResult) {
    if (settled) return;
    settled = true;
    window.clearTimeout(timer);
    if (channel) {
      channel.port1.onmessage = null;
      channel.port1.onmessageerror = null;
      for (const port of [channel.port1, channel.port2]) {
        try {
          port.close();
        } catch {
          // 已转移或被浏览器丢弃的端口可能不可用，另一端和专用线程仍需独立处理。
        }
      }
    }
    worker.onerror = null;
    try {
      worker.terminate();
    } finally {
      onSettled?.(reason);
    }
  }

  // 释放当下切断旧业务回调。等待确认期间可能仍有已转移到页面的 115 帧，最后持有者必须归还。
  worker.onmessage = ({ data }) => {
    // 停止前已排入浏览器的 112 可能晚于本地摘链到达。此时不再绘制，但沿用原丢帧分支，
    // 向实际发送这块 I420 的旧线程回一次 130 和原序号。不得按 cid 找新路，也不能为 115 补发 131。
    if (data?.type === 112) {
      try {
        worker.postMessage({ type: 130, seq: data.seq });
      } catch {
        // 线程已退出时没有在途窗口可解除。仍按原有私有端口或超时完成本次停止。
      }
      return;
    }
    const frame = data?.frameDecData;
    if (typeof frame?.close === 'function') frame.close();
  };
  worker.onerror = () => finish('failed');
  if (unstarted) {
    try {
      worker.postMessage(command);
    } catch {
      finish('unavailable');
      return;
    }
    finish('unstarted');
    return;
  }
  try {
    channel = new MessageChannel();
    const local = channel.port1;
    local.onmessage = ({ data }) => finish(data === true ? 'acknowledged' : 'failed');
    local.onmessageerror = () => finish('failed');
    timer = window.setTimeout(() => finish('timeout'), timeoutMs);
    // MessageEvent.ports 是浏览器原生转移列表。event.data 仍然只有 { type: 101 }。
    worker.postMessage(command, [channel.port2]);
  } catch {
    // 创建通道失败时仍按原方式投递一次 101。已尝试转移则不能盲目重发，避免重复清理。
    if (!channel) {
      try {
        worker.postMessage(command);
      } catch {
        // 发送端也已失效。继续终止，不阻塞另一只独立线程的清理。
      }
    }
    finish('unavailable');
  }
}

/**
 * 在真实 Worker 的停止分支末尾调用。仅向主动停止携带的端口确认分支执行结果。
 * 内部自愈会传入普通对象且没有 ports，不应触发页面终止，也不能影响后续重新初始化。
 */
export function confirmWorkerStop(event: { ports?: readonly MessagePort[] }, completed: boolean) {
  const port = event.ports?.[0];
  if (!port) return;
  try {
    port.postMessage(completed);
  } finally {
    port.close();
  }
}
