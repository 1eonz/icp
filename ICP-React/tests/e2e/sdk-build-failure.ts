/**
 * 在无 React 的上级宿主内注入建链同步异常。分开核对计数替身和浏览器原生线程，不连接网络或访问设备。
 * 原 buildWebsocketCon 完成前，外层建链表还没有拿到返回对象，必须由建链函数自己归还局部资源。
 */
interface OpeningHost {
  localDispatch: {
    noplugin: {
      buildWebsocketCon: (param: object, type: string, create: unknown) => unknown;
      hanndleData_3003_3006: unknown;
    };
  };
}

/** 逐个枚举所有同步失败点，按原调用顺序返回创建、消息和关闭记录。 */
export function exerciseBuildFailure() {
  const original = { worker: window.Worker, channel: window.MessageChannel };
  const host = window as unknown as OpeningHost;
  const runtime = host.localDispatch.noplugin;
  const rows = [];
  // 每轮复用同一号码，最后一组在释放第一只线程、关闭第一只端口时也抛错，仍应传出原建链错误。
  for (const fault of ['rtp', 'decoder', 'channel', 'port1', 'port2', 'socket', 'cleanup']) {
    const failure = new Error(fault);
    const steps: string[] = [];
    const closed: string[] = [];
    const sent: number[] = [];
    let same = false;
    /** 记录已尝试的步骤，避免先跳过一项再通过回收总数的断言。 */
    function enter(step: string) {
      steps.push(step);
      if (step === fault || (step === 'socket' && fault === 'cleanup')) throw failure;
    }
    /** 只在明确的清理异常组抛错，便于验证后续的独立回收仍能执行。 */
    function close(step: string) {
      closed.push(step);
      if (fault === 'cleanup' && (step === 'rtp' || step === 'port1')) throw new Error('模拟关闭失败');
    }
    class LocalWorker {
      kind: string;
      constructor(url: string) {
        this.kind = url.includes('rtp.handle.worker') ? 'rtp' : 'decoder';
        enter(this.kind);
      }
      /** 3 传递通道端口，4 通知 RTP 建连。同步失败前并未启动编解码或建立媒体连接。 */
      postMessage(data: { type: number }) {
        sent.push(data.type);
        if (data.type === 3) enter(this.kind === 'rtp' ? 'port1' : 'port2');
        if (data.type === 4) enter('socket');
      }
      terminate() {
        close(this.kind);
      }
    }
    class LocalChannel {
      port1 = { close: () => close('port1') };
      port2 = { close: () => close('port2') };
      constructor() {
        enter('channel');
      }
    }
    window.Worker = LocalWorker as unknown as typeof Worker;
    window.MessageChannel = LocalChannel as unknown as typeof MessageChannel;
    try {
      const param = { cid: 4101, rsp: 3003, server_video: '127.0.0.1,8443' };
      runtime.buildWebsocketCon(param, 'audioAndVideo', runtime.hanndleData_3003_3006);
    } catch (error) {
      same = error === failure;
    } finally {
      window.Worker = original.worker;
      window.MessageChannel = original.channel;
    }
    rows.push({ fault, steps, closed, same, sent });
  }
  return rows;
}

/**
 * 真实专用线程和端口，分别在第一次握手、第二次握手和建连命令上触发原生结构化克隆异常。
 * 只允许有效的端口握手成功。建连命令一定带不可克隆的函数，浏览器不会把它交给 RTP 线程。
 */
export function exerciseNativeBuildFailure(fault: 'rtp' | 'decoder' | 'socket') {
  const original = window.Worker;
  const runtime = (window as unknown as OpeningHost).localDispatch.noplugin;
  const created: string[] = [];
  const sent: string[] = [];
  const stopped: string[] = [];
  let failure: unknown;
  let same = false;
  window.Worker = class extends original {
    kind: string;
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      const role = String(url).includes('rtp.handle.worker') ? 'rtp' : 'decoder';
      this.kind = role;
      created.push(role);
      this.postMessage = new Proxy(this.postMessage, {
        apply(method, target, args) {
          const stage = args[0]?.type === 3 ? role : 'socket';
          // 无论前一步是否按预期失败，都不能让测试投递真实建连请求。
          if (fault === stage || stage === 'socket') args[0] = { ...args[0], invalid: () => {} };
          try {
            const result = Reflect.apply(method, target, args);
            sent.push(stage);
            return result;
          } catch (error) {
            failure = error;
            throw error;
          }
        },
      });
    }
    override terminate() {
      super.terminate();
      stopped.push(this.kind);
    }
  };
  try {
    const param = { cid: 4102, rsp: '3006', server_video: '127.0.0.1,8443' };
    runtime.buildWebsocketCon(param, 'audioAndVideo', runtime.hanndleData_3003_3006);
  } catch (error) {
    same = error === failure && error instanceof DOMException && error.name === 'DataCloneError';
  } finally {
    window.Worker = original;
  }
  return { created, stopped, sent, same };
}
