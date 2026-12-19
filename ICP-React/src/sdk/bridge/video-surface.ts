/**
 * .090 多窗口缩放中间画布。仅给同一模块内同步消费的播放器使用，真实显示画布仍由每路独占。
 * 保留原尺寸两步高质量缩放与旋转。压缩流、解码帧、截图和录制均不在本模块保存或转移。
 * 构建器把工厂原文嵌入播放器 ESM，所有依赖由参数和局部闭包提供。
 */
interface Surface {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  users: number;
  busy: boolean;
}

/** 每个模块创建一份池。相同输入尺寸共用一个临时表面，不同尺寸互不触发重分配。 */
export function createVideoSurfaces() {
  const slots = new Map<string, Surface>();
  const owners = new WeakMap<object, string>();

  /** 缩放路径退出、分辨率切换、正常停止及重复清理共用。最后一位离开后撤掉像素缓冲。 */
  function release(player: object) {
    const key = owners.get(player);
    if (!key) return;
    owners.delete(player);
    const slot = slots.get(key);
    if (!slot || --slot.users > 0) return;
    slots.delete(key);
    // 同步绘制中重入停止时，当前 draw 的 finally 负责收尾，不能提前将正在读取的画布清空。
    if (!slot.busy) slot.canvas.width = 0;
  }

  /** 首次使用时申请画布。拿不到上下文按原绘制异常上抛，不能让半初始化的画布进入池。 */
  function allocate(width: number, height: number): Surface {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建视频缩放画布');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    return { canvas, context, users: 0, busy: false };
  }

  /**
   * 输入为原 115 分支的 VideoFrame，目标矩形和变换已由原播放器计算。这里借用帧，同步返回后
   * 仍由上层 handleFrame 或 renderFrame 关闭。主线程同一时刻只执行一条绘制，重入时使用一次性画布。
   */
  function draw(
    player: object,
    target: CanvasRenderingContext2D,
    frame: VideoFrame,
    width: number,
    height: number,
    x: number,
    y: number,
    outWidth: number,
    outHeight: number,
  ) {
    const key = width + 'x' + height;
    const previous = owners.get(player);
    if (previous !== key) release(player);
    let slot = slots.get(key);
    if (!slot) {
      slot = allocate(width, height);
      slots.set(key, slot);
    }
    if (previous !== key) {
      slot.users++;
      owners.set(player, key);
    }
    if (slot.busy) slot = allocate(width, height);
    slot.busy = true;
    try {
      // 有透明通道或浏览器不报告格式时先清空。若丢失上下文禁止把上一位的内容提交到下一路。
      const format = frame.format;
      if (slot.context.isContextLost?.()) throw new Error('视频缩放上下文不可用');
      if (format !== 'I420' && format !== 'NV12' && format !== 'I422' && format !== 'I444')
        slot.context.clearRect(0, 0, width, height);
      slot.context.drawImage(frame, 0, 0, width, height);
      target.drawImage(slot.canvas, x, y, outWidth, outHeight);
    } finally {
      slot.busy = false;
      if (!slot.users) slot.canvas.width = 0;
    }
  }

  return { draw, release };
}
