/**
 * 本地可视化样片。输入为浏览器生成的测试图，输出为独立 Canvas，完全不经过设备或媒体网络。
 * 以 VideoEncoder 生成 Annex B H.264，再由 VideoDecoder 交出 VideoFrame。这里只测试编解码和绘制，
 * RTP、WASM 与生产播放器另在原 mock-monitor.html 验证。不会自动把原视频降分辨率。
 */
export interface SampleStats {
  path: 'H.264' | 'Canvas';
  /** 首次出图时还没有完整统计周期，显示采样中，不能把它当成 0 fps 的黑屏。 */
  fps: number | null;
  dropped: number;
  peak: number;
  drawn: number;
}
const width = 640;
const height = 360;
const fps = 15;
// 以下阈值只控制浏览器生成的 15 fps 测试源。3 个排队任务约对应 200 ms 输入，
// 不包含浏览器内部缓冲，不能当作真实媒体链路的端到端延迟。
const maxQueue = 3;
const keyIntervalMs = 2000;
const stallTimeoutMs = 3500;

/** 静态网格只生成一次。标准色块和移动标记让肉眼也能识别卡帧、缩放或色彩转换异常。 */
function calibration(slot: number) {
  const plate = document.createElement('canvas');
  plate.width = width;
  plate.height = height;
  const ctx = plate.getContext('2d')!;
  ctx.fillStyle = '#12233c';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#304761';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= width; x += 32) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = 4; y <= height; y += 32) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
  ctx.strokeStyle = '#849b9f';
  ctx.strokeRect(32, 36, width - 64, height - 72);
  ctx.beginPath();
  ctx.arc(320, 180, 143, 0, Math.PI * 2);
  ctx.stroke();
  // 校准屏两侧的线对与首页示意图对应，便于肉眼比较不同画幅的缩放结果。
  ctx.fillStyle = '#8da4bf';
  for (const x of [56, 530]) {
    for (let i = 0; i < 10; i++) ctx.fillRect(x + i * 6, 144, 3, 72);
  }
  const colors = ['#d2deda', '#f2ce6c', '#5ed7de', '#5bc09e', '#b684bd', '#d6756e', '#5379b5'];
  colors.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fillRect(124 + i * 56, 106, 56, 60);
  });
  for (let i = 0; i < 14; i++) {
    const l = Math.round((i * 255) / 13);
    ctx.fillStyle = 'rgb(' + l + ',' + l + ',' + l + ')';
    ctx.fillRect(124 + i * 28, 166, 28, 15);
  }
  ctx.fillStyle = '#f1f5f1';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('ICP  /  CH 0' + (slot + 1), 320, 223);
  ctx.fillStyle = '#92aaa9';
  ctx.font = '15px monospace';
  ctx.fillText('LOCAL TEST   640 × 360   15 FPS', 320, 248);
  return plate;
}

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
  const plate = calibration(slot);
  const source = document.createElement('canvas');
  source.width = canvas.width = width;
  source.height = canvas.height = height;
  const paint = source.getContext('2d', { alpha: false })!;
  const start = performance.now();
  let encoder: VideoEncoder | undefined;
  let decoder: VideoDecoder | undefined;
  let pending: VideoFrame | undefined;
  let raf = 0;
  let stopped = false;
  let waitingKey = true;
  let lastKey = -Infinity;
  let previousSample = start;
  let intervalCount = 0;
  let drawn = 0;
  let dropped = 0;
  let peak = 0;
  let lastDraw = start;
  let lastPath: SampleStats['path'] | undefined;

  /** 编码器和解码器按流独立持有。只有已经送出的帧由浏览器接管，待绘帧仍须页面 close。 */
  function releaseCodecs() {
    const oldEncoder = encoder;
    const oldDecoder = decoder;
    encoder = undefined;
    decoder = undefined;
    if (oldEncoder && oldEncoder.state !== 'closed') oldEncoder.close();
    if (oldDecoder && oldDecoder.state !== 'closed') oldDecoder.close();
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    pending?.close();
    pending = undefined;
  }
  /** 计数点在实际 drawImage 之后，统计间隔使用 performance.now 的单调毫秒时钟。 */
  function sample() {
    const now = performance.now();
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

  /** 以微秒给 WebCodecs 打时间戳，独立于真实 RTP 90 kHz 时钟，避免把两种单位直接相减。 */
  function feed() {
    if (stopped || document.hidden) return;
    const now = performance.now();
    const elapsed = now - start;
    if (encoder && decoder) {
      // 即使浏览器没有报告错误，长时间无输出也不能继续无界等待。此回退仅适用于自有测试源。
      if (now - lastDraw > stallTimeoutMs) releaseCodecs();
      else {
        const depth = encoder.encodeQueueSize + decoder.decodeQueueSize;
        peak = Math.max(peak, depth);
        // 在生成画布之前跳过尚未编码的输入，减少过载时无效的绘制和像素复制。
        if (depth >= maxQueue) {
          dropped++;
          return;
        }
      }
    }
    paint.drawImage(plate, 0, 0);
    paint.fillStyle = '#63e3c4';
    paint.fillRect(52 + Math.floor(((elapsed % 4000) / 4000) * 520), 286, 14, 10);
    paint.fillStyle = '#e2faf4';
    paint.font = '14px monospace';
    paint.fillText((elapsed / 1000).toFixed(2) + ' s', 47, 60);
    if (!encoder || !decoder) {
      target.drawImage(source, 0, 0);
      sample();
      return;
    }
    const keyFrame = waitingKey || elapsed - lastKey >= keyIntervalMs;
    if (keyFrame) lastKey = elapsed;
    let input: VideoFrame | undefined;
    try {
      input = new VideoFrame(source, { timestamp: Math.round(elapsed * 1000) });
      encoder.encode(input, { keyFrame });
    } catch {
      releaseCodecs();
    } finally {
      input?.close();
    }
  }

  if (typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined' && typeof VideoFrame !== 'undefined') {
    try {
      const codec = 'avc1.42001e';
      decoder = new VideoDecoder({ output: enqueue, error: releaseCodecs });
      decoder.configure({ codec, optimizeForLatency: true });
      encoder = new VideoEncoder({
        error: releaseCodecs,
        output(chunk) {
          if (!decoder || stopped) return;
          // 解码过慢时从下一关键帧恢复。旧输出仍归 enqueue 释放，积压不能转移到 JS 数组。
          if (decoder.decodeQueueSize >= maxQueue) {
            waitingKey = true;
            dropped++;
            return;
          }
          if (waitingKey && chunk.type !== 'key') {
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
      });
      encoder.configure({
        codec,
        width,
        height,
        framerate: fps,
        bitrate: 750000,
        latencyMode: 'realtime',
        avc: { format: 'annexb' },
      });
    } catch {
      releaseCodecs();
    }
  }
  // 先送一张再建立周期任务。隐藏或卸载共用相同的清理顺序，停止生产再关闭编解码器及待绘帧。
  feed();
  const timer = window.setInterval(feed, 1000 / fps);
  return () => {
    if (stopped) return;
    stopped = true;
    window.clearInterval(timer);
    releaseCodecs();
    target.clearRect(0, 0, width, height);
    // React 在单画面中仍保留其它 canvas。清空位图尺寸让浏览器能够释放背后的绘图缓冲。
    canvas.width = 0;
    plate.width = source.width = 0;
  };
}
