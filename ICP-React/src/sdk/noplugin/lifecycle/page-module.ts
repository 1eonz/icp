/**
 * 多窗口免插件的页内 WASM 编译复用。一个 URL 只在有解码线程持有期间缓存编译结果。
 * 页面只接触公开运行文件和只读 WebAssembly.Module，不接收 RTP、堆、实例或回调表。
 * 1 号消息体保持原样，附带的 MessagePort 仅供同套解码脚本按需索取模块，旧端可忽略。
 */
type DecoderFile = {
  active: number;
  pending?: Promise<WebAssembly.Module | null>;
  abort?: AbortController;
  timeout?: ReturnType<typeof setTimeout>;
};

const files = new Map<string, DecoderFile>();
const owners = new WeakMap<Worker, () => void>();

/** 以创建原模块 Worker 的页面基址定位同级资源。跨站、非 HTTP、缺少可选能力时让原胶水自行加载。 */
function decoderFileUrl() {
  try {
    if (
      typeof window === 'undefined' ||
      !window.location ||
      typeof window.fetch !== 'function' ||
      typeof WebAssembly?.compile !== 'function' ||
      typeof AbortController !== 'function'
    )
      return;
    const file = new URL('js/worker/wasm/sdk.wasm', document.baseURI);
    if (file.origin === window.location.origin && ['http:', 'https:'].includes(file.protocol)) return file.href;
  } catch {
    // 文档正在退出或嵌入环境没有可解析基址。不得用猜测的根目录地址发请求。
  }
}

/**
 * 下载和编译共用一个 Promise。标准类型尽量流式编译，其它类型从同一响应编译，
 * 避免服务器把 WASM 配成二进制流时额外下载一次。网络失败不保留拒绝结果。
 */
async function compileFile(url: string, signal: AbortSignal) {
  const response = await fetch(url, { credentials: 'same-origin', signal });
  if (!response.ok) throw new Error('WASM 运行件不可用');
  if (
    typeof WebAssembly.compileStreaming === 'function' &&
    response.headers.get('content-type')?.toLowerCase() === 'application/wasm'
  )
    return WebAssembly.compileStreaming(response);
  const bytes = await response.arrayBuffer();
  if (signal.aborted) return null;
  return WebAssembly.compile(bytes);
}

/** 所有者可能在等待期间全部退出。旧请求不能清除下一轮同地址任务，也不能在页面长期滞留二进制。 */
function sharedModule(file: DecoderFile, url: string) {
  if (file.pending) return file.pending;
  const abort = new AbortController();
  file.abort = abort;
  // 网络长期不返回时不能一直复用同一个未决请求。早于线程的 6 秒等待上限撤销下载。
  file.timeout = setTimeout(() => {
    if (file.abort !== abort) return;
    file.pending = undefined;
    abort.abort();
  }, 5500);
  const pending: Promise<WebAssembly.Module | null> = compileFile(url, abort.signal)
    .catch(() => {
      if (file.pending === pending) file.pending = undefined;
      return null;
    })
    .finally(() => {
      if (file.abort === abort) {
        clearTimeout(file.timeout);
        file.abort = undefined;
      }
    });
  file.pending = pending;
  return pending;
}

/** 专用线程只登记一次，退出、降级和取消均可重复调用。最后一位读者退出立即放弃未完成下载。 */
export function releaseDecoderModule(worker: Worker) {
  owners.get(worker)?.();
}

/**
 * 保持原线程投递顺序。通道申请失败时仍按原消息初始化。端口在交付一次后关闭，
 * 编译结果跟随当前活动线程，重建出错时只撤回本线程的使用权，不影响其它画面。
 */
export function postDecoderInit(worker: Worker, message: object) {
  const url = decoderFileUrl();
  if (!url || owners.has(worker)) return worker.postMessage(message);
  let channel: MessageChannel;
  try {
    channel = new MessageChannel();
  } catch {
    return worker.postMessage(message);
  }
  const port = channel.port1;
  const file: DecoderFile = files.get(url) ?? { active: 0 };
  files.set(url, file);
  file.active++;
  let active = true;
  let asked = false;
  let receiptTimer: ReturnType<typeof setTimeout> | undefined;

  /** 不保留旧端口监听器。停止时仍可能有编译结果在途，异步返回必须先看 active。 */
  function closePort() {
    clearTimeout(receiptTimer);
    port.onmessage = null;
    port.onmessageerror = null;
    try {
      port.close();
    } catch {
      // 回执、超时和停止可能先后关闭同一端口。关闭失败不应阻止最后一位读者释放编译引用。
    }
  }

  /** 成功的同页连接也计入使用者，使第 5 路加入、第 1 路重建时可以沿用同一份只读代码。 */
  function release() {
    if (!active) return;
    active = false;
    owners.delete(worker);
    closePort();
    if (--file.active === 0) {
      files.delete(url!);
      // 取消下载会同步触发宿主监听。先断开旧代引用，避免取消异常时保留未决请求或误用下一代缓存。
      const controller = file.abort;
      file.abort = undefined;
      file.pending = undefined;
      clearTimeout(file.timeout);
      controller?.abort();
    }
  }
  owners.set(worker, release);

  /** 只能回答与当前文档路径匹配的请求。模块不能跨当前浏览器的线程边界克隆时只让这一路回退。 */
  function reply(module: WebAssembly.Module | null) {
    if (!active) return;
    // Firefox 的发送端若在 postMessage 后立刻 close，接收方克隆 Module 会触发 messageerror。
    // 等对端确认已解包后再关。线程卡死或没有确认时保留一次有界清理，不能影响其它订阅者。
    receiptTimer = setTimeout(closePort, 6000);
    port.onmessage = closePort;
    port.onmessageerror = closePort;
    try {
      port.postMessage(module);
    } catch {
      try {
        port.postMessage(null);
      } catch {
        closePort();
      }
    }
  }
  port.onmessageerror = () => reply(null);
  port.onmessage = ({ data }) => {
    if (asked || !active) return;
    asked = true;
    if (data !== url) return reply(null);
    void sharedModule(file, url).then(reply);
  };
  try {
    worker.postMessage(message, [channel.port2]);
  } catch (error) {
    release();
    try {
      channel.port2.close();
    } catch {
      // 初始化投递已失败，归还端口失败不能覆盖原来的克隆拒绝或改变是否允许单参重投。
    }
    // 只有浏览器明确拒绝克隆时才退回旧单参方式。普通投递失败仍走原来按对象回滚的异常路径。
    if (error instanceof DOMException && error.name === 'DataCloneError') return worker.postMessage(message);
    throw error;
  }
}
