/**
 * 隔离实验中的单路解码发送窗口。每个 Worker 独立持有。常规组等 131 协商，启动限流组由测试页明确选择。
 * 只存已经转移的 115 序号和本线程的发送时刻，不保存帧或像素。未启用实验的链路继续执行原协议。
 */
export function createFrameWindow(timeoutMs: number, capacity: 2 | 3 = 3, onExpire?: (seq: number) => void) {
  // 25 fps、约 90 ms 受控慢消费的在途量向上取整是三张，两张用于检查更早限流的影响。
  const pending = new Map<number, number>();
  const stats = { peak: 0, expired: 0, skipped: 0, acknowledged: 0 };
  return {
    stats,
    /**
     * 仅在解码输出回调内、发送前查询。窗口满时跳过这张已解码图，由原回调 finally 归还。
     * 收不到确认时沿用原 1000 ms 超时，单次只放行一个名额。超时不代表页面已经关闭旧帧。
     */
    blocked(nowMs: number, waitingFirstAck = false) {
      // 只有明确会回复 131 的合成测试页才可尝试启动限流。其余组仍按原协商方式启动。
      // 第一张图出发后等页面确认，再恢复多帧窗口。超时沿用同一门限，避免页面无响应时永久停发。
      if (pending.size < (waitingFirstAck ? 1 : capacity)) return false;
      const [oldest, sentMs] = pending.entries().next().value!;
      if (nowMs - sentMs >= timeoutMs) {
        pending.delete(oldest);
        stats.expired++;
        // 可选计时观察器只拿到序号。原帧已交给页面，此处没有可供再次关闭的句柄。
        onExpire?.(oldest);
        return false;
      }
      stats.skipped++;
      return true;
    },
    /** 仅在同步转移成功后登记，与 blocked 在同一个任务内执行，发送失败不能占用名额。 */
    sent(seq: number, nowMs: number) {
      pending.set(seq, nowMs);
      stats.peak = Math.max(stats.peak, pending.size);
    },
    /** 携带序号时精确匹配。沿用原版无序号确认对应最近一次发送的语义，迟到或重复确认不影响别帧。 */
    acknowledge(seq: number) {
      if (pending.delete(seq)) stats.acknowledged++;
    },
  };
}
