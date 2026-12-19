/**
 * 本地可视化样片。输入为浏览器生成的测试图，输出为独立 Canvas，完全不经过设备或媒体网络。
 * 以 VideoEncoder 生成 Annex B H.264，再由 VideoDecoder 交出 VideoFrame。这里只测试编解码和绘制，
 * RTP、WASM 与生产播放器另在原 mock-monitor.html 验证。不会自动把原视频降分辨率。
 */
import { codec, height, maxQueue, subscribePreview, width } from './preview-source';

export interface SampleStats {
  path: 'H.264' | 'Canvas';
  /** 首次出图时还没有完整统计周期，显示采样中，不能把它当成 0 fps 的黑屏。 */
  fps: number | null;
  dropped: number;
  peak: number;
  drawn: number;
}

const stallTimeoutMs = 3500;

/**
 * 获得播放句柄。只保留最新一帧与一个绘制任务。输出帧丢弃、绘制失败和停止时都关闭。
 * WebCodecs 不可用时回到明确标识的直接绘图，避免把 Canvas 动画当作解码成功。
 */
export function startPreview(
  canvas: HTMLCanvasElement,
  slot: number,
  onFirstDraw: (now: number) => void,
  onStats: (stats: SampleStats) => void,
) {
  // 浏览器隐藏标签时保留会话及挂载点，只持有当前可见周期的释放函数。隐藏文档初次进入时不分配媒体资源。
  let stopVisible: (() => void) | undefined;
  let first = true;
  /** 可见周期重建时不重复上报业务首帧，角标独立从新一轮采样开始。 */
  function reportFirst(now: number) {
    if (!first) return;
    first = false;
    onFirstDraw(now);
  }
  function visibility() {
    if (document.hidden) {
      stopVisible?.();
      stopVisible = undefined;
    } else {
      stopVisible ??= runVisiblePreview(canvas, slot, reportFirst, onStats);
    }
  }
  visibility();
  document.addEventListener('visibilitychange', visibility);
  return () => {
    document.removeEventListener('visibilitychange', visibility);
    stopVisible?.();
    stopVisible = undefined;
  };
}

/**
 * 每次从后台恢复都新建一组画布和编解码器，从关键帧开始。闭包隔离上一轮的错误及迟到输出，
 * 旧解码回调只能释放本代帧，不能改写下一代的计时器、帧或回退路径。
 */
function runVisiblePreview(
  canvas: HTMLCanvasElement,
  slot: number,
  onFirstDraw: (now: number) => void,
  onStats: (stats: SampleStats) => void,
) {
  const target = canvas.getContext('2d', { alpha: false })!;
  canvas.width = width;
  canvas.height = height;
  const start = performance.now();
  let decoder: VideoDecoder | undefined;
  let pending: VideoFrame | undefined;
  let raf = 0;
  let stopped = false;
  let waitingKey = true;
  let previousSample = start;
  let intervalCount = 0;
  let drawn = 0;
  let dropped = 0;
  let peak = 0;
  let lastDraw = start;
  let lastPath: SampleStats['path'] | undefined;

  /** 本窗口只管理自己的解码器。释放单路不能影响同一校准源的其他订阅者。 */
  function releaseCodecs() {
    const oldDecoder = decoder;
    decoder = undefined;
    if (oldDecoder && oldDecoder.state !== 'closed') oldDecoder.close();
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    pending?.close();
    pending = undefined;
  }
  /** 计数点在实际 drawImage 之后，统计间隔使用 performance.now 的单调毫秒时钟。 */
  function sample() {
    const now = performance.now();
    // 所有本地窗口收到相同测试图，编号在各自的最终画布上叠加。真实 SDK 帧不经过这里。
    target.save();
    target.fillStyle = '#f1f5f1';
    target.font = 'bold 26px monospace';
    target.textAlign = 'center';
    target.fillText('ICP  /  CH ' + String(slot + 1).padStart(2, '0'), 320, 223);
    target.restore();
    lastDraw = now;
    drawn++;
    intervalCount++;
    if (drawn === 1) onFirstDraw(now);
    const elapsed = now - previousSample;
    const path = decoder ? 'H.264' : 'Canvas';
    const changed = path !== lastPath;
    if (elapsed >= 1000 || changed) {
      onStats({
        path,
        fps: changed ? null : Math.round((intervalCount * 1000) / elapsed),
        dropped,
        peak,
        drawn,
      });
      previousSample = now;
      lastPath = path;
      intervalCount = 0;
    }
  }

  /** 可单独丢弃解码后的图像，未解码的数据仍有帧间依赖，不能任意删除。 */
  function enqueue(frame: VideoFrame) {
    if (stopped || !decoder || document.hidden) {
      frame.close();
      return;
    }
    if (pending) {
      pending.close();
      dropped++;
    }
    pending = frame;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const current = pending;
      pending = undefined;
      if (!current) return;
      try {
        target.drawImage(current, 0, 0, width, height);
        sample();
      } catch {
        // 浏览器丢失解码上下文时改用本地画布，仍然显式标明路径，不能冒充 H.264 出图。
        releaseCodecs();
      } finally {
        current.close();
      }
    });
  }

  // 解码器按可见周期创建。单路不支持、迟迟未出图或超载时，其他路仍可正常处理同一压缩样片。
  if (typeof VideoDecoder !== 'undefined') {
    try {
      decoder = new VideoDecoder({ output: enqueue, error: releaseCodecs });
      decoder.configure({ codec, optimizeForLatency: true });
    } catch {
      releaseCodecs();
    }
  }

  const unsubscribe = subscribePreview({
    /** 每次送图前检查本路健康状态，回退时直接绘制，角标会更新为 Canvas。 */
    prepare(source, depth, available) {
      if (stopped || document.hidden) return false;
      if (!available || performance.now() - lastDraw > stallTimeoutMs) releaseCodecs();
      if (!decoder) {
        target.drawImage(source, 0, 0);
        sample();
        return false;
      }
      peak = Math.max(peak, depth + decoder.decodeQueueSize);
      if (depth >= maxQueue) dropped++;
      return true;
    },
    /** 只在本路缺失压缩帧时等待下一关键帧。跳过已解码帧不破坏参考链。 */
    decode(chunk) {
      if (stopped || !decoder || document.hidden) return;
      if (decoder.decodeQueueSize >= maxQueue) waitingKey = true;
      if (decoder.decodeQueueSize >= maxQueue || (waitingKey && chunk.type !== 'key')) {
        dropped++;
        return;
      }
      waitingKey = false;
      try {
        decoder.decode(chunk);
      } catch {
        releaseCodecs();
      }
    },
    needsKey: () => !!decoder && waitingKey && decoder.decodeQueueSize < maxQueue,
  });
  return () => {
    if (stopped) return;
    stopped = true;
    unsubscribe();
    releaseCodecs();
    target.clearRect(0, 0, width, height);
    // React 在单画面中仍保留其它 canvas。清空位图尺寸让浏览器能够释放背后的绘图缓冲。
    canvas.width = 0;
  };
}
