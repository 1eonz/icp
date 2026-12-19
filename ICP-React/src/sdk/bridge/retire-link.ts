/**
 * .090 页端断链按连接实例回收，避免 Firefox 或 Chromium 迟到的 close 误关同 cid 新会话。
 * 只负责本地同步资源。上级仍接收原回调，异常仍在本次调用栈抛出，不增加自动重试或远端信令。
 */
interface LocalEntry {
  connect?: object;
  player?: { stop: () => void } | null;
  capture?: { stop: () => void } | null;
}

/**
 * 在 onclose 原位置调用。当前连接匹配时依次释放播放器、采集器、线程及端口，最后摘表。
 * 即使 onStop 抛错也执行后续步骤，向调用方保留首个错误。返回 false 表示连接已换代或清理重入，
 * 此时旧回调不能再重连。建链尚未完成时仍归还该连接，并让原分支处理这次断线。
 */
export function retireMediaLink(
  links: Map<string | number, LocalEntry>,
  cid: string | number,
  connection: object,
  retiring: WeakSet<object>,
  release: (link: object) => void,
  clearPlayer: () => void,
) {
  if (retiring.has(connection)) return false;
  retiring.add(connection);
  const entry = links.get(cid);
  if (!entry || entry.connect !== connection) {
    release(connection);
    return !entry;
  }
  let first: { error: unknown } | undefined;
  /** 某一项同步关闭失败也必须处理下一项。异步设备和线程的终止仍由各自原实现管理。 */
  function attempt(task: () => void) {
    try {
      task();
    } catch (error) {
      first ??= { error };
    }
  }
  if (entry.player) {
    attempt(() => entry.player!.stop());
    entry.player = null;
    clearPlayer();
  }
  if (entry.capture) {
    attempt(() => entry.capture!.stop());
    entry.capture = null;
  }
  attempt(() => release(connection));
  // 上级 onStop 可能同步启动下一代。旧回调只能删除当初持有的条目。
  const same = links.get(cid) === entry && entry.connect === connection;
  if (same) links.delete(cid);
  if (first) throw first.error;
  return same;
}

/** 旧 onStop 在底层清理前同步执行。依次尝试每个独立步骤，保持原异常优先级且不额外触发任何回调。 */
export function finishPlayerStop(steps: (() => void)[]) {
  let first: { error: unknown } | undefined;
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      first ??= { error };
    }
  }
  if (first) throw first.error;
}
