/**
 * .090 页端的 115 定时绘制。连接持有一个可撤销的任务，任务执行时才取最新的 VideoFrame。
 * 正常消费由原 renderFrame 接管，停止和异常由 closePendingFrame 归还未交出的句柄。
 */
interface VideoLink {
  bitmap?: { frameDecData?: VideoFrame } | null;
  renderingFlag: boolean;
  closedByRelease?: boolean;
  cancelPendingVideo?: () => void;
}

/**
 * 原处理器已写入 bitmap 并标记忙碌。draw 同步读取、清空待绘位置并交给播放器，discard 仅回收未取走的帧。
 * 保持原零毫秒调度，不能捕获第一张帧，否则同路较新帧到达后会读取已关闭的句柄。
 */
export function queueVideoDraw(link: VideoLink, draw: (owner: VideoLink) => void, discard: (owner: VideoLink) => void) {
  let timer: number | undefined;

  /** 连接释放入口随后立即执行 closePendingFrame。旧代次的撤销函数不能取消新任务。 */
  function cancel() {
    if (link.cancelPendingVideo !== cancel) return;
    delete link.cancelPendingVideo;
    window.clearTimeout(timer);
  }

  /** 开始消费前移交所有权。同步挂断时外层变量可能置空，统计和错误清理仍须指向本连接。 */
  function consume() {
    if (link.cancelPendingVideo !== cancel) return;
    delete link.cancelPendingVideo;
    const pending = link.bitmap;
    try {
      if (!link.closedByRelease) draw(link);
    } finally {
      // 尺寸登记阶段也可能抛错。已交给播放器的句柄由 renderFrame 负责，不触碰后续新入队的帧。
      if (link.bitmap === pending) discard(link);
    }
  }

  link.cancelPendingVideo = cancel;
  try {
    timer = window.setTimeout(consume, 0);
  } catch (error) {
    // 宿主拒绝创建任务时也要恢复忙碌标记，保留原异常供调用方观察。
    cancel();
    discard(link);
    throw error;
  }
}
