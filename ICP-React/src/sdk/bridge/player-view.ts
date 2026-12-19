/**
 * .090 主线程播放器的 DOM 和定时任务。容器由上级长期持有，用户可在 onStop 内同步重用同一个容器。
 * 记录每个 SDK 子节点所属的独立标记，避免旧播放器退出时清空新一代。标记本身不引用播放器。
 */
interface PlayerView {
  containerBox: Element | null;
  statusTextDiv: HTMLElement | null;
  resolutionButton?: HTMLElement | null;
  canvas: HTMLCanvasElement | null;
  _downsampleCanvas?: HTMLCanvasElement | null;
  _downsampleCtx?: CanvasRenderingContext2D | null;
}

/** 模块私有状态，不新增 DOM 属性或上级接口。每个播放器的定时器、监听与清理重入单独管理。 */
export function createPlayerViews() {
  const tokens = new WeakMap<PlayerView, object>();
  const nodes = new WeakMap<Node, object>();
  const timers = new WeakMap<PlayerView, Set<number>>();
  const restored = new WeakMap<PlayerView, EventListener>();
  const stopping = new WeakSet<PlayerView>();

  /** 状态栏、画布、分辨率按钮随构造创建，操作栏在 mount 时再加入。同一容器中的其它实例各自独立。 */
  function track(player: PlayerView, ...children: (Node | null | undefined)[]) {
    const token = tokens.get(player) ?? {};
    tokens.set(player, token);
    for (const child of children) if (child) nodes.set(child, token);
  }

  /** 复用原恢复处理，停止时移除同一函数。即使上级仍持有画布，监听也不会持续引用旧播放器。 */
  function listen(player: PlayerView, listener: EventListener) {
    restored.set(player, listener);
    player.canvas!.addEventListener('contextrestored', listener);
  }

  /** 保留每次显示的原延时（毫秒）和覆盖顺序。到期后摘除编号，避免长会话的历史任务无限累积。 */
  function clearLater(player: PlayerView, delayMs: number) {
    const pending = timers.get(player) ?? new Set<number>();
    timers.set(player, pending);
    const id = window.setTimeout(() => {
      pending.delete(id);
      if (player.statusTextDiv) player.statusTextDiv.textContent = '';
    }, delayMs);
    pending.add(id);
  }

  /** 仅拦截同步重入的同一实例。不同播放器可以在回调内独立开停，原上级异常仍由外层收到。 */
  function stop(player: PlayerView, finish: () => void) {
    if (stopping.has(player)) return;
    stopping.add(player);
    try {
      finish();
    } finally {
      stopping.delete(player);
    }
  }

  /** 在原画布和上下文置空前执行。选择逐路缩放的版本也显式归还中间像素，不等播放器本身被回收。 */
  function release(player: PlayerView) {
    const pending = timers.get(player);
    if (pending) {
      for (const id of pending) window.clearTimeout(id);
      timers.delete(player);
    }
    const listener = restored.get(player);
    if (listener) {
      player.canvas?.removeEventListener('contextrestored', listener);
      restored.delete(player);
    }
    if (player._downsampleCanvas) {
      player._downsampleCanvas.width = 0;
      player._downsampleCanvas = null;
      player._downsampleCtx = null;
    }
    if (player.resolutionButton) player.resolutionButton = null;
  }

  /** 保留普通停止清空容器的旧行为，只跳过已确认属于其它播放器的子节点。用快照避免遍历中删除导致漏项。 */
  function clear(player: PlayerView) {
    const box = player.containerBox;
    if (!box) return;
    const token = tokens.get(player);
    for (const child of Array.from(box.childNodes)) {
      const owner = nodes.get(child);
      if (owner && owner !== token) continue;
      if (child.parentNode === box) box.removeChild(child);
      nodes.delete(child);
    }
    tokens.delete(player);
  }

  return { track, listen, clearLater, stop, release, clear };
}
