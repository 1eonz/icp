/**
 * I420 小窗的逐点对照。用双精度计算独立的双线性参考值，不用同一张映射表验证自己。
 * 浏览器纹理过滤及颜色转换精度另由实际 WebGL 对照核实。
 */
import { expect, test } from 'vitest';
import { createPreviewGroup, previewLuma } from '@/sdk/noplugin/player/render/preview-luma';

test('只有同页近期有其它 I420 窗口时才启用，连续自刷、邻窗退出或静止后恢复整图', () => {
  const group = createPreviewGroup();
  const a = Symbol();
  const b = Symbol();
  const c = Symbol();
  expect(group.hasNeighbor(a, 0)).toBe(false);
  expect(group.hasNeighbor(a, 5)).toBe(false);
  expect(group.hasNeighbor(b, 10)).toBe(true);
  expect(group.hasNeighbor(a, 12)).toBe(true);
  expect(group.hasNeighbor(a, 510)).toBe(true);
  expect(group.hasNeighbor(a, 511)).toBe(false);
  expect(group.hasNeighbor(b, 512)).toBe(true);
  group.forget(b);
  expect(group.hasNeighbor(a, 514)).toBe(false);
  expect(group.hasNeighbor(c, 515)).toBe(true);
  expect(group.hasNeighbor(b, 516)).toBe(true);
  group.forget(c);
  group.forget(c);
  expect(group.hasNeighbor(b, 517)).toBe(false);
  expect(createPreviewGroup().hasNeighbor(a, 517)).toBe(false);
});

/** 用坐标相关的亮度和两种对比色度标识行列位置，最后一行的相邻点也能检测越界。 */
function picture(width: number, height: number) {
  const end = width * height;
  const src = new Uint8Array(end * 1.5);
  for (let i = 0; i < end; i++) src[i] = (i * 137 + (i >> 6) * 191) & 255;
  src.fill(250, end, end * 1.25);
  src.fill(5, end * 1.25);
  return src;
}

/** 模拟归一化纹理坐标，分别取四个邻点。误差包含权重的 8 位定点量化和一次亮度舍入。 */
test.each([
  [960, 540, 320, 180],
  [1920, 1080, 384, 216],
  [1920, 1080, 320, 180],
  [1920, 1080, 384, 270],
  [1920, 1080, 379, 213],
  [1280, 720, 399, 215],
  [1920, 1080, 480, 270],
])('%i × %i 缩到 %i × %i 保留像素中心和原始数据', (w, h, width, height) => {
  const input = picture(w, h);
  const source = input.slice();
  const sampled = previewLuma(null, input, w, h, width, height)!;
  expect(sampled.pixels).toHaveLength(width * height);
  let maxError = 0;
  for (let i = 0; i < width * height; i++) {
    const x = (((i % width) + 0.5) / width) * w - 0.5;
    const y = ((Math.floor(i / width) + 0.5) / height) * h - 0.5;
    const at = Math.floor(y) * w + Math.floor(x);
    const dx = x % 1;
    const dy = y % 1;
    const reference =
      (source[at]! * (1 - dx) + source[at + 1]! * dx) * (1 - dy) +
      (source[at + w]! * (1 - dx) + source[at + w + 1]! * dx) * dy;
    maxError = Math.max(maxError, Math.abs(Math.round(reference) - sampled.pixels[i]!));
  }
  expect(maxError).toBeLessThanOrEqual(1);
  expect(Buffer.compare(input, source)).toBe(0);
});

test('同视口复用亮度平面，换输入尺寸或画布必须重算映射，两个播放器没有共享数据', () => {
  const data = picture(960, 540);
  const current = previewLuma(null, data, 960, 540, 320, 180)!;
  const other = previewLuma(null, data, 960, 540, 320, 180)!;
  data.fill(15);
  const updated = previewLuma(current, data, 960, 540, 320, 180)!;
  expect(updated).toBe(current);
  expect(updated.pixels.every((value) => value === 15)).toBe(true);
  expect(other.pixels).not.toBe(updated.pixels);
  expect(other.pixels[0]).not.toBe(15);
  expect(previewLuma(updated, data, 960, 540, 319, 179)).not.toBe(updated);
  expect(previewLuma(updated, picture(1280, 720), 1280, 720, 320, 180)).not.toBe(updated);
});

test('输入不完整、未缩小三倍、超过像素预算、空画布和非整数尺寸回到原纹理', () => {
  const data = picture(1920, 1080);
  const current = previewLuma(null, data, 1920, 1080, 320, 180);
  for (const [width, height] of [
    [481, 270],
    [0, 180],
    [320, 0],
    [380.5, 180],
    [641, 100],
    [120, 361],
    [NaN, 10],
  ] as const)
    expect(previewLuma(current, data, 1920, 1080, width, height)).toBeNull();
  expect(previewLuma(current, data.subarray(1), 1920, 1080, 320, 180)).toBeNull();
  expect(previewLuma(current, data, 1919, 1080, 320, 180)).toBeNull();
});
