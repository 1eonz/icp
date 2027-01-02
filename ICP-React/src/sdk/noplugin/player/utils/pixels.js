/** 页端像素转换。保持原整数系数、取样位置和 Y、U、V 排列，避免替换算法引入色偏。 */
/** 输入 RGBA，输出 I420。原路径在每个 2×2 块取左上像素的色度，宽高为偶数。 */
export function rgbaToI420(rgbaData, width, height) {
  const yuvData = new Uint8Array((width * height * 3) / 2); // YUV420P
  let yIndex = 0;
  let uIndex = width * height;
  let vIndex = (width * height * 5) / 4;

  for (let i = 0; i < height; i++) {
    for (let j = 0; j < width; j++) {
      const index = (i * width + j) * 4;
      const r = rgbaData[index];
      const g = rgbaData[index + 1];
      const b = rgbaData[index + 2];

      // RGB to YUV conversion
      const y = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
      const u = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
      const v = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;

      yuvData[yIndex++] = Math.max(0, Math.min(255, y));

      // 4:2:0 subsampling
      if (i % 2 === 0 && j % 2 === 0) {
        yuvData[uIndex++] = Math.max(0, Math.min(255, u));
        yuvData[vIndex++] = Math.max(0, Math.min(255, v));
      }
    }
  }
  return yuvData;
}

/**
 * 按角度旋转紧凑 I420，宽高以亮度像素计，输出由调用方独占。
 * 角度不是 90、180 或 270 度时沿用旧行为，直接返回输入视图。
 */
export function rotateYUV420P(yuvData, width, height, angle) {
  if (angle !== 90 && angle !== 180 && angle !== 270) return yuvData;
  const size = width * height;
  const vOffset = size + (size >> 2);
  // 旧实现的 U、V 各占向下取整的四分之一像素数。非常规尺寸的尾部填充不属于任何平面。
  const planeEnd = vOffset + (size >> 2);
  const result = new Uint8Array(size * 1.5);
  const y = result.subarray(0, size);
  const u = result.subarray(size, vOffset);
  const v = result.subarray(vOffset, planeEnd);

  if (angle === 180) {
    // 每个平面应单独逆序。先复制到自有缓冲再反转，绝不能改写解码线程交出的原图或交换 U、V。
    result.set(yuvData.subarray(0, planeEnd));
    y.reverse();
    u.reverse();
    v.reverse();
    return result;
  }

  // 亮度和两块色度按相同规则单独转置。方向仅决定目标起点和步长，避免热循环内反复算坐标。
  const clockwise = angle === 90;
  rotatePlane(yuvData, y, width, height, clockwise);
  rotatePlane(yuvData.subarray(size), u, width >> 1, height >> 1, clockwise);
  rotatePlane(yuvData.subarray(vOffset), v, width >> 1, height >> 1, clockwise);
  return result;
}

/** 按源图每四行一组转置，目标相邻四字节一次写完，剩余行独立处理。 */
function rotatePlane(source, target, width, height, clockwise) {
  // 源图的列在目标图里变成行。顺时针从右上角向下走，逆时针从左下角向上走。
  const stride = clockwise ? height : -height;
  const base = clockwise ? height - 1 : (width - 1) * height;
  const step = clockwise ? -1 : 1;
  let row = 0;
  for (; row + 3 < height; row += 4) {
    let dst = base + row * step;
    let src = row * width;
    const end = src + width;
    for (; src < end; src++, dst += stride) {
      target[dst] = source[src];
      target[dst + step] = source[src + width];
      target[dst + 2 * step] = source[src + 2 * width];
      target[dst + 3 * step] = source[src + 3 * width];
    }
  }
  // 色度平面高度可能为奇数，末尾不足四行时不能越过当前平面读取。
  for (; row < height; row++) {
    let dst = base + row * step;
    for (let x = 0; x < width; x++, dst += stride) target[dst] = source[row * width + x];
  }
}
