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

/** 将紧凑 I420 的三个平面按原角度旋转。角度是度，宽高是亮度像素，零度返回原视图。 */
export function rotateYUV420P(yuvData, width, height, angle) {
  const size = width * height;
  const halfWidth = width >> 1;
  const halfHeight = height >> 1;

  // 计算旋转后的尺寸
  let rotatedWidth, rotatedHeight;

  switch (angle) {
    case 90:
    case 270:
      rotatedWidth = height;
      rotatedHeight = width;
      break;
    case 180:
      rotatedWidth = width;
      rotatedHeight = height;
      break;
    default:
      return yuvData;
  }

  const rotatedSize = (rotatedWidth * rotatedHeight * 3) / 2;
  const rotatedData = new Uint8Array(rotatedSize);

  // 获取各平面
  const yPlane = yuvData.subarray(0, size);
  const uPlane = yuvData.subarray(size, size + (size >> 2));
  const vPlane = yuvData.subarray(size + (size >> 2));

  const rotatedY = rotatedData.subarray(0, size);
  const rotatedU = rotatedData.subarray(size, size + (size >> 2));
  const rotatedV = rotatedData.subarray(size + (size >> 2));

  // 使用更高效的循环方式
  if (angle === 180) {
    // 180度旋转：整体反转数组
    for (let i = 0; i < size; i++) {
      rotatedY[i] = yPlane[size - 1 - i];
    }

    const uvSize = size >> 2;
    for (let i = 0; i < uvSize; i++) {
      rotatedU[i] = uPlane[uvSize - 1 - i];
      rotatedV[i] = vPlane[uvSize - 1 - i];
    }
  } else if (angle === 90) {
    // 90度旋转
    for (let i = 0; i < height; i++) {
      const srcRowStart = i * width;
      const destColStart = height - i - 1;
      for (let j = 0; j < width; j++) {
        rotatedY[destColStart + j * height] = yPlane[srcRowStart + j];
      }
    }

    for (let i = 0; i < halfHeight; i++) {
      const srcRowStart = i * halfWidth;
      const destColStart = halfHeight - i - 1;
      for (let j = 0; j < halfWidth; j++) {
        rotatedU[destColStart + j * halfHeight] = uPlane[srcRowStart + j];
        rotatedV[destColStart + j * halfHeight] = vPlane[srcRowStart + j];
      }
    }
  } else if (angle === 270) {
    // 270度旋转
    for (let i = 0; i < height; i++) {
      const srcRowStart = i * width;
      const destColStart = i;
      for (let j = 0; j < width; j++) {
        rotatedY[destColStart + (width - j - 1) * height] = yPlane[srcRowStart + j];
      }
    }

    for (let i = 0; i < halfHeight; i++) {
      const srcRowStart = i * halfWidth;
      const destColStart = i;
      for (let j = 0; j < halfWidth; j++) {
        rotatedU[destColStart + (halfWidth - j - 1) * halfHeight] = uPlane[srcRowStart + j];
        rotatedV[destColStart + (halfWidth - j - 1) * halfHeight] = vPlane[srcRowStart + j];
      }
    }
  }

  return rotatedData;
}
