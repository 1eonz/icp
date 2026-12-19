/**
 * .090 免插件输出侧的两项保护，分别装配到解码 Worker 和页面。输入均已解码，
 * 不丢压缩包、不碰参考帧和 RTP 时标。函数由构建器按原文嵌入，不能引用模块顶层的运行时变量。
 */
type Copier = { copy: (input: VideoFrame) => Promise<void>; reset: () => void };

/**
 * 每个解码 Worker 只允许一张 I420 处在 copyTo。原 112 的在途标记在复制成功后才置位，
 * 首次 130 前甚至还没启用限流。此处在申请像素内存前拦截重叠调用，原输入由解码回调的 finally 关闭。
 * 复制超过原 YUV 在途超时且仍有新帧到达时，撤销旧结果并请求原降级，避免持续分配或永久黑屏。
 */
export function limitSoftwareCopies(copier: Copier, timeoutMs: number, skipped: () => void, unavailable: () => void) {
  let current: { since: number } | undefined;
  let failed = false;

  /** 停流、内部重建和 WASM 切换都会清除这一代令牌，旧 Promise 收尾不能解开新一代的限制。 */
  function reset() {
    current = undefined;
    failed = false;
    copier.reset();
  }

  /** 忙时只放弃本次软件显示副本。没有额外队列、定时器或新的线程消息。 */
  async function copy(input: VideoFrame) {
    const now = performance.now();
    if (current || failed) {
      skipped();
      if (current && now - current.since >= timeoutMs) {
        current = undefined;
        failed = true;
        copier.reset();
        unavailable();
      }
      return;
    }
    const token = { since: now };
    current = token;
    try {
      await copier.copy(input);
    } finally {
      if (current === token) current = undefined;
    }
  }

  return { copy, reset };
}

interface FrameMessage {
  cid: string | number;
  seq: number;
  frameDecData: VideoFrame;
}

/**
 * 页面同一连接已安排一次绘制时，只换掉尚未读取的 115。已在绘制中的帧、112、跨代或乱序消息仍走原分支。
 * 返回 true 表示新帧归现有定时任务持有，旧帧已归还。false 时调用方继续按原逻辑关闭新帧。
 */
export function refreshPendingFrame(
  link: { bitmap?: FrameMessage | null; closedByRelease?: boolean },
  next: FrameMessage,
) {
  const previous = link.bitmap;
  if (
    link.closedByRelease ||
    !previous?.frameDecData ||
    previous.cid !== next.cid ||
    !Number.isSafeInteger(next.seq) ||
    !Number.isSafeInteger(previous.seq) ||
    next.seq <= previous.seq ||
    previous.frameDecData === next.frameDecData ||
    !next.frameDecData.displayWidth
  )
    return false;
  link.bitmap = next;
  previous.frameDecData.close();
  return true;
}
