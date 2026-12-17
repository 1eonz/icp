/**
 * 独立于计时组，在合成 H.264 的同一张 115 帧关闭前，同步对照两种缩小方式的 RGB 结果。
 * 只回传误差分布和尺寸，不向报告写入图像、帧实例或码流。读回会强制同步，不能用于性能计时。
 */
import { substitute } from './media-fixture';

interface PixelSample {
  width: number;
  height: number;
  mean: number;
  p99: number;
  max: number;
  stagedColor: number;
  directColor: number;
}
export interface PixelWindow extends Window {
  samples: PixelSample[];
  compareScale: (ctx: CanvasRenderingContext2D, frame: VideoFrame, x: number, y: number, w: number, h: number) => void;
}

/** 仅拦截大比例缩小时实际完成的原目标画布绘制，保留原脚本对帧的关闭权。 */
export function withPixelProbe(source: string) {
  const anchor = 'this.canvasCtx.drawImage(_,u,x,J,t)';
  return substitute(source, anchor, anchor + ',window.compareScale(this.canvasCtx,B,u,x,J,t)');
}

/** 在单路离线页面注册。每帧只借用一次当前帧，前五张之后立即返回，不创建持久的全尺寸副本。 */
export function installPixelProbe() {
  const host = window as unknown as PixelWindow;
  host.samples = [];
  // 用高饱和像素的占比排除两张黑屏恰好一致。色差为 RGB 三通道中最大的绝对差，范围 0 至 255。
  function colorful(row: Uint8ClampedArray, i: number) {
    const r = row[i]!,
      g = row[i + 1]!,
      b = row[i + 2]!;
    return Math.max(r, g, b) - Math.min(r, g, b) > 60 ? 1 : 0;
  }
  host.compareScale = (ctx, frame, x, y, w, h) => {
    if (host.samples.length >= 5) return;
    const { width, height } = ctx.canvas;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    try {
      const direct = canvas.getContext('2d')!;
      direct.setTransform(ctx.getTransform());
      direct.imageSmoothingEnabled = ctx.imageSmoothingEnabled;
      direct.imageSmoothingQuality = ctx.imageSmoothingQuality;
      direct.drawImage(frame, x, y, w, h);
      const a = ctx.getImageData(0, 0, width, height).data;
      const b = direct.getImageData(0, 0, width, height).data;
      const bins = new Uint32Array(256);
      let sum = 0,
        max = 0,
        stagedColor = 0,
        directColor = 0;
      for (let i = 0; i < a.length; i += 4) {
        const diff = Math.max(
          Math.abs(a[i]! - b[i]!),
          Math.abs(a[i + 1]! - b[i + 1]!),
          Math.abs(a[i + 2]! - b[i + 2]!),
        );
        bins[diff] = bins[diff]! + 1;
        sum += diff;
        max = Math.max(max, diff);
        stagedColor += colorful(a, i);
        directColor += colorful(b, i);
      }
      const pixels = width * height;
      let p99 = 0,
        total = bins[0]!;
      while (total < pixels * 0.99) total += bins[++p99]!;
      host.samples.push({
        width,
        height,
        mean: sum / pixels,
        p99,
        max,
        stagedColor: stagedColor / pixels,
        directColor: directColor / pixels,
      });
    } finally {
      // 对照画布不进入 DOM。立即丢弃绘图缓冲区，不能把它留给本次播放的下一帧。
      canvas.width = 0;
    }
  };
}
