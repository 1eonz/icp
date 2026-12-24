/**
 * 小窗口 I420 预览。浏览器按目标像素中心线性采样纹理，较大的亮度平面可以在上传前完成同一次采样。
 * 只替代本次 WebGL 的 Y 纹理，U、V 仍用原色度分辨率和滤波。不会修改解码图、订阅字节或截图尺寸。
 */
interface Axis {
  offset: Int32Array;
  weight: Int32Array;
}

interface Preview {
  sourceWidth: number;
  sourceHeight: number;
  width: number;
  height: number;
  x: Axis;
  y: Axis;
  pixels: Uint8Array;
}

// 至少缩小到各边的三分之一且窗口不超过 480×270 的像素量才分担采样。
// 这样 Y 上传量最多为原来的 1/9，逐像素运算也有上限。放大和高像素比屏幕按真实视口判断。
const maxPixels = 480 * 270;

/**
 * 一份播放器模块只记最近两个正在提交 I420 的渲染器标识，绝不持有播放器、画布或解码帧。
 * 半秒内另一个窗口也更新过才启用小窗计算。单路直接上传原三平面，暂停或退回单路无需定时器。
 * 时间来自当前页面的 performance.now()，无需与各路独立的 90 kHz 视频时钟对齐。
 */
export function createPreviewGroup() {
  let latest: symbol | undefined;
  let latestMs = 0;
  let previous: symbol | undefined;
  let previousMs = 0;

  /** 最近一路连续画多帧时只能刷新自己的时间，不能让已静止的邻居继续算作活跃。 */
  function hasNeighbor(id: symbol, nowMs: number) {
    if (id !== latest) {
      previous = latest;
      previousMs = latestMs;
      latest = id;
    }
    latestMs = nowMs;
    return previous !== undefined && nowMs - previousMs <= 500;
  }

  /** 销毁时立即移除标识。更早的活跃窗口会在后续实际绘制时重新登记。 */
  function forget(id: symbol) {
    if (id === latest) {
      latest = previous;
      latestMs = previousMs;
      previous = undefined;
    } else if (id === previous) previous = undefined;
  }

  return { hasNeighbor, forget };
}

/**
 * 把目标像素中心映射到原纹理的相邻两个样本。小窗口限定确保两侧均有完整邻居，不读到下一平面。
 * 横向保存列偏移，纵向直接保存行起点。系数用八位小数，累积结果在 32 位整数范围内。
 */
function axis(source: number, target: number, stride: number): Axis {
  const offset = new Int32Array(target);
  const weight = new Int32Array(target);
  for (let i = 0; i < target; i++) {
    const center = ((i + 0.5) * source) / target - 0.5;
    const left = Math.floor(center);
    offset[i] = left * stride;
    weight[i] = Math.round((center - left) * 256);
  }
  return { offset, weight };
}

/**
 * 一个渲染器只保留上次视口的映射和一块小平面。输入借用至同步上传结束，返回的像素由下次绘制覆盖。
 * 参数已按 gl.viewport 的整数转换截断。切回原图时返回空值，调用方随即放弃上一张小图的缓存。
 */
export function previewLuma(
  previous: Preview | null,
  data: Uint8Array,
  sourceWidth: number,
  sourceHeight: number,
  width: number,
  height: number,
): Preview | null {
  if (
    width < 1 ||
    height < 1 ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    sourceWidth < width * 3 ||
    sourceHeight < height * 3 ||
    width * height > maxPixels ||
    !Number.isInteger(sourceWidth) ||
    !Number.isInteger(sourceHeight) ||
    sourceWidth % 2 ||
    sourceHeight % 2 ||
    !(data instanceof Uint8Array) ||
    data.length !== sourceWidth * sourceHeight * 1.5
  )
    return null;

  let plan = previous;
  if (
    !plan ||
    plan.sourceWidth !== sourceWidth ||
    plan.sourceHeight !== sourceHeight ||
    plan.width !== width ||
    plan.height !== height
  ) {
    plan = {
      sourceWidth,
      sourceHeight,
      width,
      height,
      x: axis(sourceWidth, width, 1),
      y: axis(sourceHeight, height, sourceWidth),
      pixels: new Uint8Array(width * height),
    };
  }
  const { x, y, pixels } = plan;
  let next = 0;
  // 同比例整数缩放的采样位置固定。奇数倍恰好在原像素中心，偶数倍恰好在四个像素正中。
  // 两种结果都和下方双线性公式一致，直接走固定步长可省去每点的查表和权重运算。
  const step = sourceWidth / width;
  if (Number.isInteger(step) && step === sourceHeight / height) {
    const inset = (step - 1) >> 1;
    const first = inset * sourceWidth + inset;
    for (let row = 0; row < height; row++) {
      let index = first + row * step * sourceWidth;
      if (step % 2) {
        for (let col = 0; col < width; col++, index += step) pixels[next++] = data[index]!;
      } else {
        for (let col = 0; col < width; col++, index += step) {
          const below = index + sourceWidth;
          pixels[next++] = (data[index]! + data[index + 1]! + data[below]! + data[below + 1]! + 2) >> 2;
        }
      }
    }
    return plan;
  }
  for (let row = 0; row < height; row++) {
    const first = y.offset[row]!;
    const vertical = y.weight[row]!;
    for (let col = 0; col < width; col++) {
      const horizontal = x.weight[col]!;
      const index = first + x.offset[col]!;
      const below = index + sourceWidth;
      const a = data[index]!;
      const b = data[below]!;
      // 水平插值保留小数，垂直插值完成后只舍入一次。不能改成隔行抽点，细线会随画面移动闪烁。
      const top = (a << 8) + (data[index + 1]! - a) * horizontal;
      const bottom = (b << 8) + (data[below + 1]! - b) * horizontal;
      pixels[next++] = ((top << 8) + (bottom - top) * vertical + 32768) >> 16;
    }
  }
  return plan;
}
