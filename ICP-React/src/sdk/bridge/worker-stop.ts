/**
 * 免插件专用 Worker 主动停流候选。调用方仍同步摘除连接引用、撤销业务映射并关闭原通道。
 * 这里只为本次终止转移一只独立端口，不在旧消息对象上增减字段，不等待服务器或更改上层回调。
 * 本模块不管理 SharedWorker，不介入解码线程在内部直接调用 onmessage 的自愈重置。
 */

type StopResult = 'acknowledged' | 'failed' | 'timeout' | 'unavailable' | 'unstarted';

/**
 * 页端只为这次主动停止保存 RTP 的确认端口，不捕获播放器、号码或下一代连接。
 * 原 101 仍按 RTP、解码的顺序立即投递。解码端确认、失败或超时后，才允许另一端拆掉尚在握手的数据通道。
 * 已就绪的 RTP 不等待此信号。没有专用解码器时直接放行，语音连接不创建额外的端口。
 */
export function createVideoStopSignal(hasDecoder: boolean) {
  let control: MessagePort | undefined;
  /** 只在本次终止后放行一次。RTP 可能已退出或已超时，不补发 101，也不延长原有 500 毫秒。 */
  function release() {
    const port = control;
    control = undefined;
    try {
      port?.postMessage(true);
    } catch {
      // 对端已撤销时继续由各自原有的停止计时器和终止回调收尾。
    }
  }
  return {
    /** 仅在 RTP 的 101 成功投递后绑定页端的本地端点。失败时原停止工具已经终止该线程。 */
    attach(port: MessagePort) {
      control = port;
      if (!hasDecoder) release();
    },
    release,
  };
}

/**
 * RTP 专用线程已经停队列、停止派包并关闭 WebSocket。仅对尚未收到解码端 11 的私有数据通道，
 * 等候页面在原 101 确认端口上放行。Firefox 可能在对端初始化期间过早关闭通道后仍列出无响应的线程。
 * 已收到 11、没有通道或原来的无确认调用仍同步结束。页端保留原有超时，线程内不再加一轮等待。
 */
export function closeStartingVideoPort(
  dataPort: MessagePort | null,
  control: MessagePort | undefined,
  ready: boolean,
  confirm: (completed: boolean) => void,
) {
  let closed = false;
  /** 无论关闭失败还是本地信号无法解读都要给出一次结果，不能继续持有旧端口。 */
  function finish(completed: boolean) {
    if (closed) return;
    closed = true;
    if (control) {
      control.onmessage = null;
      control.onmessageerror = null;
    }
    try {
      dataPort?.close();
    } catch {
      completed = false;
    }
    confirm(completed);
  }
  if (!dataPort || !control || ready) return finish(true);
  control.onmessage = ({ data }) => finish(data === true);
  control.onmessageerror = () => finish(false);
}

/**
 * 发出原 CMD_STOP 并给专用线程一次执行清理分支的机会。默认 500 ms 为本地实验兜底时间，
 * 非服务器超时。每次调用的闭包只持有该 Worker 和私有端口，绝不按 cid 回查或终止下一代会话。
 * 可选的 onSettled 用于释放本代数据通道或记录隔离实验结果。旧线程不认识附带端口时由超时强制回收。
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
