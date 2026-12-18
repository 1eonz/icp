/**
 * 解码专用 Worker 的异步初始化与最终停止边界。原处理器会在 WebCodecs 探测、加载 WASM 时让出事件循环。
 * 这段时间若直接执行清理，异步返回后仍可能重建编码器、解码器和看门狗，且确认早于初始化收尾。
 * 只等待该线程已有的两种初始化，页面仍有独立停止超时。内部自愈没有私有确认端口，严格沿用原顺序。
 */
interface DecoderCommand {
  data: { type?: number };
  ports?: readonly MessagePort[];
}

type DecoderHandler = (this: unknown, event: DecoderCommand) => Promise<unknown>;

/**
 * 在线程脚本初始化结束后包装原 onmessage。普通消息同步调用原入口，返回其原 Promise。
 * 主动停止后拒绝重入。异步初始化失败仍执行原停止，最后由 Worker 内的分支向独占端口确认。
 */
export function guardDecoderShutdown(
  handle: DecoderHandler,
  types: { INIT_WORKER_VIDEO_DECODER: number; INIT_CAMERA_VIDEO_ENCODER: number; CMD_STOP: number },
): DecoderHandler {
  const initializing = new Set<Promise<unknown>>();
  let retiring = false;
  return function (event) {
    if (retiring) return Promise.resolve();
    const type = event.data?.type;
    if (type === types.CMD_STOP && event.ports?.length) {
      retiring = true;
      if (initializing.size) return Promise.allSettled(initializing).then(() => handle.call(this, event));
    }
    const result = handle.call(this, event);
    if (type === types.INIT_WORKER_VIDEO_DECODER || type === types.INIT_CAMERA_VIDEO_ENCODER) {
      initializing.add(result);
      // 同一个移除函数覆盖成功与失败，避免另外创建一个未被观察的 rejected Promise。
      const remove = () => initializing.delete(result);
      result.then(remove, remove);
    }
    return result;
  };
}
