/**
 * .090 的隔离实验。解码线程已经转移 VideoFrame，页面从接收直到绘制或断开都要有唯一的释放责任。
 * 只处理 115 的帧，112 的 YUV 字节仍由原处理器确认。此文件不在旧 SDK 或正式站点启用。
 */
interface RenderLink {
  bitmap?: { frameDecData?: VideoFrame } | null;
  renderingFlag: boolean;
}

/** 断链或绘制抛错时归还尚未交出的帧。先移除引用，避免迟到的定时任务再次取同一张帧。 */
export function closePendingFrame(link: RenderLink) {
  const frame = link.bitmap?.frameDecData;
  if (!frame) return;
  link.bitmap = null;
  link.renderingFlag = false;
  frame.close();
}

/**
 * 给本批仍在原列表中的每个播放器提供独立可关闭的句柄。克隆共享媒体数据，首个播放器的 close 不会使下一位失效。
 * .090 的 handleFrame 同步绘制，正常完成会自行关闭。异常或跳过时检查句柄再兜底，不能用于异步消费者。
 */
export function renderFrame(
  frame: VideoFrame,
  players: { handleFrame: (input: VideoFrame, close: boolean) => void }[],
) {
  let failed = false;
  let firstError: unknown;
  try {
    // 窗口内可以同步停流。原列表 splice 会让下一位前移，还可能在末尾加入新一代。
    // 先固定本次人数与多窗口成员，即使最后只剩一位也要继续使用克隆，不能把仍需借出的原帧交给它。
    const count = players.length;
    const readers = count > 1 ? players.slice() : players;
    for (let index = 0; index < count; index++) {
      const player = readers[index]!;
      if (count > 1 && !players.includes(player)) continue;
      const input = count === 1 ? frame : frame.clone();
      try {
        player.handleFrame(input, true);
      } catch (error) {
        if (!failed) firstError = error;
        failed = true;
      } finally {
        if (input.displayWidth) input.close();
      }
    }
  } finally {
    if (frame.displayWidth) frame.close();
  }
  if (failed) throw firstError;
}
