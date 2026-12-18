/**
 * 本地纯视频对照。测量原尺寸颜色转换移到每路现有解码线程后的页面耗时和线程耗时。
 * 仍交付一张原大小的 115 帧。新帧格式、颜色空间和裁切元数据可能变化，因此只允许固定合成源。
 */
import { substitute } from './media-fixture';

interface Counters {
  prepared: number;
  fallback: number;
  prepareMs: number;
  maxPrepareMs: number;
}

/**
 * 每只解码 Worker 最多持有一张 1920×1080 中间画布。由构建测试响应的一侧序列化，不能读外部变量。
 * 画布借用解码输出，不持有它。返回的临时帧由调用方负责转移或关闭，原帧始终归原解码回调。
 */
export function createSurface() {
  let surface: OffscreenCanvas | undefined;
  let context: OffscreenCanvasRenderingContext2D | undefined;
  let unsupported = false;
  /** 降级、切换或者 101 到达时放弃缓冲区，不将上一任的像素或失败标记带到下一任。 */
  function release() {
    if (surface) surface.width = 0;
    surface = undefined;
    context = undefined;
    unsupported = false;
  }
  /** 计时包含首次分配和创建帧，不含发送。任一步骤失败后本轮回到原帧，绝不再次解码或补发。 */
  function prepare(input: VideoFrame, counts: Counters) {
    if (unsupported || input.displayWidth !== 1920 || input.displayHeight !== 1080) {
      counts.fallback++;
      return;
    }
    const begin = performance.now();
    try {
      surface ??= new OffscreenCanvas(1920, 1080);
      context ??= surface.getContext('2d') ?? undefined;
      if (!context || context.isContextLost?.()) throw new Error('不可用的离屏画布');
      context.drawImage(input, 0, 0, 1920, 1080);
      const frame = new VideoFrame(surface, {
        timestamp: input.timestamp,
        ...(input.duration === null ? {} : { duration: input.duration }),
      });
      counts.prepared++;
      return frame;
    } catch {
      release();
      unsupported = true;
      counts.fallback++;
    } finally {
      const cost = performance.now() - begin;
      counts.prepareMs += cost;
      counts.maxPrepareMs = Math.max(counts.maxPrepareMs, cost);
    }
  }
  return { prepare, release };
}

/**
 * 在 traceWorker 装配之后调用。只包住原 115 发送点和停止分支。
 * postMessage 失败时也要释放临时帧，由外层原 catch 决定如何恢复，不接管主线程的 130 或 131。
 */
export function withWorkerSurface(source: string, compare = false) {
  const send =
    'self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA, seq: g_demuxInFlightSeq, frameDecData: videoFrame, size: 0, cid: g_cid}, [videoFrame]);';
  const stop = 'case ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP: {';
  if (!source.includes('trace.counts.transferred++;')) throw new Error('未安装解码计数');
  // 仅画质用例在正常 115 前额外克隆一对样本。页面拦截专用消息并关闭两张副本，计时组不承担克隆开销。
  const observe = compare
    ? 'if (prepared && icpPairs < 5) { self.postMessage({icpSurfacePair: [videoFrame, prepared]}); icpPairs++; }'
    : '';
  const script = substitute(
    source,
    send,
    `
      const prepared = icpSurface.prepare(videoFrame, trace.counts);
      const outgoing = prepared || videoFrame;
      try {
        ${observe}
        ${send.replaceAll('videoFrame', 'outgoing')}
      } finally {
        prepared?.close();
      }
    `,
  );
  const result = substitute(script, stop, stop + '\nicpSurface.release();');
  return result + '\nconst icpSurface = (' + createSurface.toString() + ')();\n' + (compare ? 'let icpPairs = 0;' : '');
}

export interface SurfaceCheck extends Window {
  surfacePairs: {
    source: VideoPixelFormat | null;
    output: VideoPixelFormat | null;
    sameGeometry: boolean;
    sameTime: boolean;
    colorful: number;
    changed: number;
    mean: number;
    max: number;
  }[];
}

/**
 * 专门的同帧画质对照。沿用原两次绘制顺序，以固定的 480×270 目标消除视口与缩放比的干扰。
 * 不保存像素或帧。两个副本均由本监听器关闭，原 115 仍由旧播放链按原流程关闭。
 */
export function installSurfaceCheck() {
  const host = window as unknown as SurfaceCheck;
  host.surfacePairs = [];
  /** 每次只保留一份目标图像到本帧比较结束。读取像素会强制浏览器同步，不得在分段计时中启用。 */
  function pixels(frame: VideoFrame) {
    const source = document.createElement('canvas');
    const target = document.createElement('canvas');
    source.width = 1920;
    source.height = 1080;
    target.width = 480;
    target.height = 270;
    try {
      source.getContext('2d')!.drawImage(frame, 0, 0, 1920, 1080);
      const context = target.getContext('2d')!;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(source, 0, 0, 480, 270);
      return context.getImageData(0, 0, 480, 270).data;
    } finally {
      source.width = 0;
      target.width = 0;
    }
  }
  const Original = window.Worker;
  window.Worker = class extends Original {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      if (!String(url).includes('video.play.worker.js')) return;
      this.addEventListener(
        'message',
        (event) => {
          if (!event.data?.icpSurfacePair) return;
          event.stopImmediatePropagation();
          const [a, b] = event.data.icpSurfacePair as [VideoFrame, VideoFrame];
          try {
            const before = pixels(a);
            const after = pixels(b);
            let sum = 0;
            let max = 0;
            let colorful = 0;
            let changed = 0;
            // 色差按每像素 RGB 通道的最大绝对差计，另外用彩色像素比例排除黑屏恰好相等。
            for (let i = 0; i < before.length; i += 4) {
              const r = before[i]!;
              const g = before[i + 1]!;
              const blue = before[i + 2]!;
              const delta = Math.max(
                Math.abs(r - after[i]!),
                Math.abs(g - after[i + 1]!),
                Math.abs(blue - after[i + 2]!),
              );
              if (Math.max(r, g, blue) - Math.min(r, g, blue) > 60) colorful++;
              if (delta) changed++;
              sum += delta;
              max = Math.max(max, delta);
            }
            host.surfacePairs.push({
              source: a.format,
              output: b.format,
              sameGeometry: a.displayWidth === b.displayWidth && a.displayHeight === b.displayHeight,
              sameTime: a.timestamp === b.timestamp && a.duration === b.duration,
              colorful: colorful / (480 * 270),
              changed,
              mean: sum / (480 * 270),
              max,
            });
          } finally {
            a.close();
            b.close();
          }
        },
        true,
      );
    }
  };
}
