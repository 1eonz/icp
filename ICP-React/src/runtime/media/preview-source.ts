/**
 * 同一文档的校准图只有一份。只对本地合成样片共享编码器和节拍，不合并 SDK 视频、音频或会话。
 * 每路解码器独立提交相同的只读 EncodedVideoChunk，不转移 ArrayBuffer，不共享可关闭的 VideoFrame。
 */
export const codec = 'avc1.42001e';
export const maxQueue = 3; // 15 fps 下约 200 ms 输入，限制编码与各路解码任务，不代表真实播放延迟。
export const width = 640;
export const height = 360;
const fps = 15;
const keyIntervalMs = 2000;

interface Subscriber {
  prepare: (source: HTMLCanvasElement, depth: number, available: boolean) => boolean;
  needsKey: () => boolean;
  decode: (chunk: EncodedVideoChunk) => void;
}

/** 静态网格只生成一次。标准色块和移动标记让肉眼也能识别卡帧、缩放或色彩转换异常。 */
function calibration() {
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
  ctx.fillStyle = '#92aaa9';
  ctx.font = '15px monospace';
  ctx.fillText('LOCAL TEST   640 × 360   15 FPS', 320, 248);
  return plate;
}

const viewers = new Set<Subscriber>();
let stopSource: (() => void) | undefined;

/** 首个可见窗口创建定时器，最后一个可见窗口退出就同步归还编码器、位图和定时器。 */
export function subscribePreview(viewer: Subscriber) {
  viewers.add(viewer);
  stopSource ??= runSource();
  return () => {
    viewers.delete(viewer);
    if (viewers.size) return;
    stopSource?.();
    stopSource = undefined;
  };
}

/** 每次从零订阅恢复都使用独立闭包，迟到编码结果不能流入下一批刚打开的窗口。 */
function runSource() {
  const plate = calibration();
  const source = document.createElement('canvas');
  source.width = width;
  source.height = height;
  const paint = source.getContext('2d', { alpha: false })!;
  const start = performance.now();
  let lastKey = -Infinity;
  let encoder: VideoEncoder | undefined;

  /** 关闭前先清空引用，让浏览器延迟上报的异常和已排队输出失去交付权限。 */
  function releaseEncoder() {
    const old = encoder;
    encoder = undefined;
    if (old && old.state !== 'closed') old.close();
  }

  if (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') {
    try {
      encoder = new VideoEncoder({
        error: releaseEncoder,
        output(chunk) {
          if (!encoder || document.hidden) return;
          for (const viewer of viewers) viewer.decode(chunk);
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
      releaseEncoder();
    }
  }

  /** 页面使用单调毫秒时钟，WebCodecs 输入换算为微秒。新订阅和个别慢路可请求下一张关键帧。 */
  function feed() {
    if (document.hidden) return;
    const elapsed = performance.now() - start;
    paint.drawImage(plate, 0, 0);
    paint.fillStyle = '#63e3c4';
    paint.fillRect(52 + Math.floor(((elapsed % 4000) / 4000) * 520), 286, 14, 10);
    paint.fillStyle = '#e2faf4';
    paint.font = '14px monospace';
    paint.fillText((elapsed / 1000).toFixed(2) + ' s', 47, 60);

    const depth = encoder?.encodeQueueSize ?? 0;
    let encode = false;
    let keyFrame = elapsed - lastKey >= keyIntervalMs;
    for (const viewer of viewers) {
      // 每路都要执行 prepare，包括已降级的画布，不能用短路判断跳过后面的窗口。
      if (viewer.prepare(source, depth, !!encoder)) encode = true;
      if (viewer.needsKey()) keyFrame = true;
    }
    if (!encode || !encoder || depth >= maxQueue) return;
    let input: VideoFrame | undefined;
    try {
      input = new VideoFrame(source, { timestamp: Math.round(elapsed * 1000) });
      encoder.encode(input, { keyFrame });
      if (keyFrame) lastKey = elapsed;
    } catch {
      releaseEncoder();
    } finally {
      input?.close();
    }
  }
  feed();
  const timer = window.setInterval(feed, 1000 / fps);
  return () => {
    window.clearInterval(timer);
    releaseEncoder();
    plate.width = source.width = 0;
  };
}
