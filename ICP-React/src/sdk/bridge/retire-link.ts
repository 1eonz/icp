/**
 * .090 页端断链按连接实例回收，避免 Firefox 或 Chromium 迟到的 close 误关同 cid 新会话。
 * 保持本地释放顺序及同步异常，采集停止的异步拒绝只记诊断，不增加自动重试或远端信令。
 */
interface LocalEntry {
  connect?: object;
  player?: { stop: () => void } | null;
  capture?: { stop: () => unknown } | null;
}

/**
 * 在 onclose 和 onerror 原位置调用。当前连接匹配时依次释放播放器、采集器、线程及端口，最后摘表。
 * 仅登记后同步初始化失败时传入 owned，确保 mount 内同号重开后还能清理先前保存的实例。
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
  owned?: LocalEntry,
) {
  if (retiring.has(connection)) return false;
  retiring.add(connection);
  const entry = owned ?? links.get(cid);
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
    // 断链入口也会被单独嵌入经典脚本。同步异常仍由 attempt 保留，异步失败不阻塞摘表和端口回收。
    attempt(() => {
      const stopped = entry.capture!.stop();
      if (stopped == null) return;
      // 宿主可能重写 console.warn。单独接住日志异常，避免停止失败又产生未处理的拒绝。
      void Promise.resolve(stopped)
        .catch(() => console.warn('[ICP][capture] 断链时异步停止失败'))
        .catch(() => undefined);
    });
    entry.capture = null;
  }
  attempt(() => release(connection));
  // 上级 onStop 可能同步启动下一代。旧回调只能删除当初持有的条目。
  const same = links.get(cid) === entry && entry.connect === connection;
  if (same) links.delete(cid);
  if (first) throw first.error;
  return same;
}

/** 多窗口 3003/3006 完成登记后，由页端连接保留一个主播放器和当前显示列表。 */
interface VideoConnection {
  busnessType?: string;
  readyState?: number;
  closedByRelease?: boolean;
  skipDecoderStart?: boolean;
  MspPlayer?: LocalEntry['player'];
  videoPlayers?: NonNullable<LocalEntry['player']>[];
}

/** .090 的 3003/3006 将 showControls 固定为 false。预览由 SDK 创建或沿用，其他节点由播放器创建。 */
interface SetupPlayer {
  stop: () => void;
  containerBox?: Element | null;
  canvas?: Element | null;
  video?: Element | null;
  resolutionButton?: Element | null;
  statusTextDiv?: Element | null;
}

/**
 * 创建函数已完成登记，但原打开事件尚未完成同步初始化和挂载。只归还登记时的连接和播放器。
 * 先禁止发送和再次停止，再走原本地回收。调用者保留打开事件的原异常，停止时的次生异常不能覆盖它。
 * 不调用业务挂断或模拟断线，不改变原监控重建探测的重试时钟。函数由构建器嵌入 .090 局部作用域。
 */
export function rollbackRegisteredVideo(
  owner: VideoConnection,
  rsp: string | number,
  entry: LocalEntry | undefined,
  player: SetupPlayer | null | undefined,
  decoderStarted: boolean,
  retire: () => void,
  preview?: { parent: Element; node: Element },
) {
  if (
    owner.busnessType !== 'audioAndVideo' ||
    !['3003', '3006'].includes(String(rsp)) ||
    owner.closedByRelease ||
    !player ||
    entry?.connect !== owner ||
    entry.player !== player
  )
    return;
  // 只有解码初始化命令确实投递成功才需要等待异步清理。握手只传了端口，尚未启动编解码。
  owner.readyState = 0;
  owner.closedByRelease = true;
  if (!decoderStarted) owner.skipDecoderStart = true;
  // 常规 stop 会清空整个容器。挂载尚未成功时上级可能仍在使用其中的按钮和预置预览。
  // 只撤下能够核对父元素和对象身份的本代节点，不按 ID 查找替身，也不先移走再放回上级控件。
  // 原 stop 仍须执行，它负责撤销监听、断开观察器和销毁 WebGL、音频与中间画布。
  /** 某一个节点已经被上级接管或无法移除时，其余本代节点仍需各自核对和退出。 */
  function detach(parent: Element, node?: Element | null) {
    try {
      if (node?.parentNode === parent) node.remove();
    } catch {
      // 不改为清空整个父元素，否则会破坏仍在使用的宿主控件。
    }
  }
  try {
    if (preview) detach(preview.parent, preview.node);
    const box = player.containerBox;
    if (box) {
      player.containerBox = null;
      for (const node of [player.statusTextDiv, player.resolutionButton, player.canvas, player.video])
        detach(box, node);
    }
  } catch {
    // 自定义播放器也可能限制字段读写。访问失败仍要调用原停止方法，不能阻止线程回收。
  }
  try {
    retire();
  } catch {
    // retireMediaLink 已逐项尝试清理并摘表。外层 catch 将继续抛出更早的初始化错误。
  } finally {
    // 回调中其他显示窗口可能加入列表。只移除这次登记的播放器，不能清空整个共享列表。
    try {
      if (owner.MspPlayer === player) owner.MspPlayer = null;
      const players = owner.videoPlayers;
      const index = players?.indexOf(player) ?? -1;
      if (players && index >= 0) players.splice(index, 1);
    } catch {
      // 显示列表若被外部锁定，仍由打开事件报告最早的失败。此时本代媒体表与线程已经处理完。
    }
  }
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
