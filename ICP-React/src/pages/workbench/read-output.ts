/**
 * 中栏只跟踪所选样例最后一次调用的输出。按发起时登记的操作号读取已脱敏的有限日志，
 * 既不持有原始回调，也不按到达顺序猜测哪个事件是响应。多次回调仍可在右栏逐条检查。
 */
import type { SessionSnapshot } from '@/session';

/** 只返回现有记录的稳定引用。日志最新在前，优先回执或本地拒绝，持续事件不能充当回执。 */
export function outputRow(state: Pick<SessionSnapshot, 'logs' | 'latestOperations'>, entryId: string) {
  const id = state.latestOperations[entryId];
  if (!id) return;
  return state.logs.find(
    (row) => row.id === id && (row.phase === 'callback' || row.phase === 'error' || row.phase === 'request'),
  );
}

/** 仅请求仍在时只返回操作号。两者都滚出日志上限后回到空状态，避免永久显示“等待回执”。 */
export function readOutput(state: Pick<SessionSnapshot, 'logs' | 'latestOperations'>, entryId: string) {
  const row = outputRow(state, entryId);
  if (row) return row.phase === 'request' ? { id: row.id } : { id: row.id, output: row };
}
