/**
 * 多窗口 .090 纯语音点呼初始化、重新开启麦克风与组呼换权使用的本地归属检查。
 * 不发送信令。每个媒体连接只记录当前等待中的一次上行启动，等待结束立即移除。
 */
type Capture = { stop: () => unknown };
type Connection = {
  readyState?: number;
  closedByRelease?: boolean;
  cancelVoiceOpening?: () => void;
};
type Entry = { connect?: Connection | null; capture?: Capture | null };

/**
 * 调用时为原连接登记一个可撤销的启动。抢权建的新采集器在交接前只由这里持有。
 * 点呼与重开沿用已经登记的采集器，撤销时由原 stop 负责，不能误关同一实例后续的再次初始化。
 * 返回的完成检查在原 await 之后调用，只有仍是同一连接、同一代的请求才允许启动。
 */
export function observeVoiceOpening(entry: Entry, capture: Capture, switching: boolean) {
  const link = entry.connect;
  if (!link) throw new Error('无法登记没有连接的语音采集');
  link.cancelVoiceOpening?.();

  /** 原挂断或后一次抢权可以先撤销本代。先移除标记再停止，避免 stop 重入时误清新一代。 */
  function cancel() {
    if (link?.cancelVoiceOpening !== cancel) return;
    delete link.cancelVoiceOpening;
    if (!switching) return;
    // 此函数也会单独嵌入旧页端。临时抢权采集由这里独占，停止拒绝不能打断后一次抢权或再次释放。
    const stopped = capture.stop();
    if (stopped == null) return;
    // 宿主可能重写 console.warn。单独接住日志异常，避免停止失败又产生未处理的拒绝。
    void Promise.resolve(stopped)
      .catch(() => console.warn('[ICP][capture] 撤销抢权时异步停止失败'))
      .catch(() => undefined);
  }
  // 该对象仅为页内连接。使用不可枚举字段，避免原日志、对象展开或参数复制携带本地函数。
  Object.defineProperty(link, 'cancelVoiceOpening', { value: cancel, configurable: true });
  return (current: Entry | undefined) => {
    if (link.cancelVoiceOpening !== cancel) return false;
    if (
      current?.connect !== link ||
      link.readyState !== 1 ||
      link.closedByRelease ||
      (!switching && current.capture !== capture)
    ) {
      cancel();
      return false;
    }
    delete link.cancelVoiceOpening;
    return true;
  };
}
