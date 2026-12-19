/**
 * 解码线程内的 WebCodecs 软件档。只允许把原生 I420 帧复制成旧 112 消息要求的紧凑平面。
 * 原 VideoFrame 仍由 WebCodecs 的输出回调关闭。异步副本由本模块在完成、失败或停流时关闭。
 * 本模块不持有播放器、cid 或网络连接，调用方继续负责原 130 确认与下一档解码器的选择。
 */
type Deliver = (bytes: Uint8Array, pts: number, width: number, height: number) => void;

/**
 * 每只解码 Worker 建立一个复制器。输入时间戳原值透传，不在这里假定为 RTP 时钟。
 * 传给 deliver 的数组独立拥有全部像素。若浏览器不能按原布局输出则通知原降级入口，不能发送错位画面。
 */
export function createSoftwareFrameCopy(deliver: Deliver, unavailable: () => void) {
  const pending = new Set<VideoFrame>();

  /** 清理尚未完成的复制，并让迟到的 Promise 失去发送权限。自愈后新帧仍可使用同一个复制器。 */
  function reset() {
    for (const frame of pending) frame.close();
    pending.clear();
  }

  /** 仅接收完整偶数宽高的 I420 可见区。像素宽高和显示尺寸不相等时不能把原字节当作缩放结果。 */
  async function copy(frame: VideoFrame) {
    let clone: VideoFrame | undefined;
    try {
      const width = frame.displayWidth;
      const height = frame.displayHeight;
      const rect = frame.visibleRect;
      if (
        frame.format !== 'I420' ||
        !width ||
        !height ||
        width % 2 ||
        height % 2 ||
        rect?.width !== width ||
        rect.height !== height
      )
        throw new Error('当前帧不能直接作为紧凑 I420 输出');
      // 同格式无需指定 format。部分 Chromium 会把显式 I420 当成不支持的格式转换并同步抛错。
      // 在 clone 前检查容量，不让失败分支泄漏句柄。默认布局为紧凑的可见区，按 Y、U、V 顺序排列。
      const y = width * height;
      const bytes = y + y / 2;
      if (frame.allocationSize() !== bytes) throw new Error('I420 可见区容量与显示尺寸不一致');
      const pts = frame.timestamp;
      const data = new Uint8Array(bytes);
      clone = frame.clone();
      pending.add(clone);
      const planes = await clone.copyTo(data);
      if (!pending.has(clone)) return;
      if (
        planes.length !== 3 ||
        planes[0]?.offset !== 0 ||
        planes[0].stride !== width ||
        planes[1]?.offset !== y ||
        planes[1].stride !== width / 2 ||
        planes[2]?.offset !== y + y / 4 ||
        planes[2].stride !== width / 2
      )
        throw new Error('浏览器未返回紧凑 I420 平面');
      deliver(data, pts, width, height);
    } catch {
      // 停流主动关闭的副本可能产生异步拒绝。此时再触发降级会在断开连接上创建新解码器。
      if (!clone || pending.has(clone)) unavailable();
    } finally {
      if (clone && pending.delete(clone)) clone.close();
    }
  }

  return { copy, reset };
}
