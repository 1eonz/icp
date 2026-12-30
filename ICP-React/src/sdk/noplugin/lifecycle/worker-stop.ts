/**
 * 第一阶段成对终止专用线程。与历史候选共享私有端口协议，额外支持 131 和尚未完成握手的端口放行。
 * 本模块只在页面执行，不管理共享线程。首次激活后按对象身份收尾，旧端口不会指向下一通电话。
 */
import { releaseDecoderModule } from './page-module.ts';

type StopResult = 'acknowledged' | 'failed' | 'timeout' | 'unavailable' | 'unstarted';

/** 仅用于免插件页面内部调度。各项都留在页面，不随 101 消息发给线程。 */
interface StopOptions {
  /** 私有确认与真实 close 共用一次等待，单位毫秒。 */
  timeoutMs?: number;
  /** 解码线程尚未启动或已退出时，投递后直接终止，不申请确认通道。 */
  unstarted?: boolean;
  /** 收包线程投递成功后交出本地控制端，用于等待解码侧撤下。 */
  onTransferred?: (port: MessagePort) => void;
  /** 仅保留浏览器报错后可能迟到的真实关闭事件，超时不合成关闭码。 */
  pendingClose?: { type: number; deliver: (event: MessageEvent) => void };
  /** 无论独立线程怎样退出，均在尝试终止后通知此回调。 */
  onSettled?: (reason: StopResult) => void;
}

/**
 * 同步投递旧 101，关闭回调前给解码器最多 timeoutMs 毫秒收尾；未初始化时可直接终止。
 * onTransferred 只供本次 RTP 停止记录独立控制端，onSettled 在解码线程退出后放行该端口。
 * pendingClose 仅用于浏览器已报错但真实 close 还在路上的 RTP 连接。两条消息通道没有跨端口的到达顺序保证。
 * 端口不可用、超时或错误时仍清理回调和计时器，绝不为重试重复投递停止命令。
 */
export function stopMediaWorker(
  worker: Worker,
  command: { type: number },
  { timeoutMs = 500, onSettled, unstarted = false, onTransferred, pendingClose }: StopOptions = {},
) {
  // 先撤销等候的编译订阅，再沿用原 101 确认。没有订阅的收包线程和未初始化的解码线程直接略过。
  try {
    releaseDecoderModule(worker);
  } catch {
    // 共享下载的撤销可能在宿主封装中报错。此时仍须发送本路 101 并在确认后放行配对的收包线程。
  }
  let settled = false;
  let confirmation: StopResult | undefined;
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
    // 超时或线程已终止时撤销最后一份业务闭包。迟到的视频帧仍由下方的归还逻辑处理。
    pendingClose = undefined;
    worker.onerror = null;
    try {
      worker.terminate();
    } finally {
      onSettled?.(reason);
    }
  }

  // 释放当下切断旧业务回调。等待确认期间可能仍有已转移到页面的 115 帧，最后持有者必须归还。
  worker.onmessage = (event) => {
    const { data } = event;
    if (pendingClose && data?.type === pendingClose.type) {
      const { deliver } = pendingClose;
      pendingClose = undefined;
      try {
        deliver(event);
      } finally {
        if (confirmation) finish(confirmation);
      }
      return;
    }
    // 旧线程退出前最后一帧可能已经随消息转移到页面。此处是最后的持有者，不能再查询同号会话。
    // 112 是独占像素副本，只需 130。115 是可关闭的帧，必须先归还浏览器，再按其原序号回 131。
    const frame = data?.frameDecData;
    try {
      frame?.close?.();
    } catch {
      // 已经失效的帧仍需释放旧线程的在途名额。这里不调用任何业务回调。
    }
    if (data?.type !== 112 && data?.type !== 115) return;
    try {
      worker.postMessage({ type: data.type === 112 ? 130 : 131, seq: data.seq });
    } catch {
      // 旧线程已退出。终止由私有确认或独立超时完成，不向重开的线程补发。
    }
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
    local.onmessage = ({ data }) => {
      confirmation = data === true ? 'acknowledged' : 'failed';
      // 私有端口先到时仍等真正的 close。两者共用一次超时，超时不合成业务断线或重试。
      if (!pendingClose) finish(confirmation);
    };
    local.onmessageerror = () => finish('failed');
    timer = window.setTimeout(() => finish('timeout'), timeoutMs);
    // MessageEvent.ports 是浏览器原生转移列表。event.data 仍然只有 { type: 101 }。
    worker.postMessage(command, [channel.port2]);
    onTransferred?.(local);
  } catch (error) {
    // 同步模拟端口可能在投递内立即完成确认。终止已执行时保留原异常，避免按发送失败再次收尾。
    if (settled) throw error;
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
 * 音视频或纯语音连接返回前尚无外部持有者。构造、握手或首次建连同步抛错时，Worker 还没有投递编解码初始化。
 * 按局部引用逐项处理，即使某只线程或已转移的端口不能再关闭，也不能妨碍其它资源退出或覆盖原异常。
 */
export function discardUnpublishedVideo(rtp: Worker | null, decoder: Worker | null, channel: MessageChannel | null) {
  for (const step of [
    () => rtp?.terminate(),
    () => decoder?.terminate(),
    () => channel?.port1.close(),
    () => channel?.port2.close(),
  ]) {
    try {
      step();
    } catch {
      // 当前线程和端口未交给上级，不能走按号码挂断或伪造停止确认。异常仍由原入口同步抛出。
    }
  }
}
