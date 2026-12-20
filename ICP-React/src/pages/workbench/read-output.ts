/**
 * 中栏只跟踪所选样例最后一次调用的输出。按发起时登记的操作号读取已脱敏的有限日志，
 * 既不持有原始回调，也不按到达顺序猜测哪个事件是响应。多次回调仍可在右栏逐条检查。
 */
import type { Snapshot } from '@/session';

/** 本地拒绝可能没有请求记录。原 SDK 的持续通知没有本地操作号，不能拿最近一条通知充当回执。 */
export function readOutput(state: Pick<Snapshot, 'logs' | 'latestOperations'>, entryId: string) {
  const id = state.latestOperations[entryId];
  if (!id) return;
  const output = state.logs.find((row) => row.id === id && (row.phase === 'callback' || row.phase === 'error'));
  if (output) return { id, output };
  // 请求和回执都滚出日志上限后，回到空状态，避免永久显示“等待回执”。
  if (state.logs.some((row) => row.id === id && row.phase === 'request')) return { id };
}
