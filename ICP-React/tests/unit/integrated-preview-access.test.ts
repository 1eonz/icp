/**
 * 覆盖独立播放器和专用 Worker 共用的 Annex B 读取逻辑。只比较本地预览输入，
 * 上级压缩透传的原始字节和历史帧型由 integrated-decoder-recovery 的真实分片测试另验。
 */
import { expect, test } from 'vitest';
import { PreviewAccess } from '@/sdk/noplugin/lifecycle/preview-access';

/** 混合三、四字节起始码和不同类型的 H.264 单元。尾字节用来辨识跨次输入的参数归属。 */
function avc(type: number, tag: number, four = false) {
  return new Uint8Array([...(four ? [0] : []), 0, 0, 1, type | 0x60, tag]);
}

/** H.265 的头占两字节，第二字节的 temporal_id_plus1 不为零。 */
function hevc(type: number) {
  return new Uint8Array([0, 0, 1, type << 1, 1, 42]);
}

test('完整访问单元按首个图像切片判断，原位借用常规帧，不因前置参数或后置 IDR 误判', () => {
  const access = new PreviewAccess();
  const key = new Uint8Array([...avc(9, 1), ...avc(7, 2, true), ...avc(8, 3), ...avc(5, 4, true)]);
  expect(access.inspect(key, true)).toBe(true);
  expect(access.hasRoot).toBe(true);
  expect(access.forDecode(key)).toBe(key);
  const predicted = new Uint8Array([...avc(1, 5), ...key]);
  expect(access.inspect(predicted, true)).toBe(false);
  expect(access.forDecode(predicted)).toBe(predicted);
});

test('H.265 分时标的 VPS、SPS、PPS 只拼接一次，CRA 和两类 IDR 都可独立起播', () => {
  const access = new PreviewAccess();
  const saved: number[] = [];
  for (const type of [32, 33, 34]) {
    const bytes = hevc(type);
    saved.push(...bytes);
    expect(access.inspect(bytes, false)).toBeUndefined();
    // 原生解码器随后可覆盖同一块 WASM 堆，下一张图像不能继续依赖该视图。
    bytes.fill(0);
  }
  expect(access.inspect(hevc(1), false)).toBe(false);
  for (const type of [21, 20, 19, 18, 17, 16]) {
    const picture = hevc(type);
    expect(access.inspect(picture, false)).toBe(true);
    expect([...access.forDecode(picture)]).toEqual([...saved, ...picture]);
    saved.length = 0;
  }
  expect(access.inspect(hevc(22), false)).toBe(false);
});

test('首张预测帧被跳过时，保留同包中的新参数，不能把预测切片也带给下一张 IDR', () => {
  const access = new PreviewAccess();
  access.inspect(avc(7, 1), true);
  const parameters = [...avc(7, 2, true), ...avc(8, 3)];
  const unplayable = new Uint8Array([...parameters, ...avc(1, 4, true)]);
  expect(access.inspect(unplayable, true)).toBe(false);
  access.skipPicture(unplayable);
  const next = avc(5, 5);
  expect(access.inspect(next, true)).toBe(true);
  expect([...access.forDecode(next)]).toEqual([...parameters, ...next]);
});

test('参数超过 64 KiB、格式切换或停止均撤销旧参数，不能跨代混合', () => {
  const access = new PreviewAccess();
  const full = new Uint8Array(64 * 1024).fill(42);
  full.set(avc(7, 4));
  access.inspect(full, true);
  expect(access.hasRoot).toBe(true);
  access.inspect(avc(8, 5), true);
  expect(access.hasRoot).toBe(false);
  const next = avc(5, 3);
  expect(access.forDecode(next)).toBe(next);
  access.inspect(full, true);
  const different = hevc(19);
  expect(access.inspect(different, false)).toBe(true);
  expect(access.hasRoot).toBe(false);
  expect(access.forDecode(different)).toBe(different);
  access.inspect(full, true);
  access.reset();
  expect(access.hasRoot).toBe(false);
  expect(access.forDecode(next)).toBe(next);
});

test('连续小参数保留原顺序，起始码、图像头不完整或禁用位错误时不能解除等待', () => {
  const access = new PreviewAccess();
  for (const input of [
    [0, 0, 1],
    [0, 0, 1, 0x65],
    [0, 0, 0, 1, 0xe5, 1],
  ]) {
    expect(access.inspect(new Uint8Array(input), true)).toBeUndefined();
  }
  expect(access.inspect(new Uint8Array([0, 0, 1, 38, 1]), false)).toBeUndefined();
  expect(access.inspect(new Uint8Array([0, 0, 1, 38, 0, 55]), false)).toBeUndefined();
  const sps = avc(7, 123);
  access.inspect(sps, true);
  const expected = [...sps];
  for (let i = 0; i < 2048; i++) {
    const part = avc(8, 1 + (i % 251), i % 2 === 0);
    expected.push(...part);
    access.inspect(part, true);
  }
  const next = avc(5, 34);
  expect(access.inspect(next, true)).toBe(true);
  expect(access.forDecode(next)).toEqual(new Uint8Array([...expected, ...next]));
});
