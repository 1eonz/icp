/**
 * 112 的页端借用条件。用最小 WebGL 替身核对输入所有权，浏览器用例另测原播放器实际上传的三个平面。
 * 每项独立构造上传方法，不把测试替身留在其它用例或构建脚本中。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { createYuvUpload } from '@/sdk/bridge/yuv-upload';

afterEach(() => vi.unstubAllGlobals());

/** 只给一张 2 × 2 的 I420 视图。六个字节分别区分亮度和两个色度，避免值相同掩盖复制错误。 */
function fixture() {
  class Context {
    // 不模拟实际绘制，仅比较上传入口的身份。
    texImage2D() {
      return;
    }
  }
  class Renderer {
    gl = new Context();
    // 模拟同一类默认方法与后来覆盖的自定义方法。
    renderImg() {
      return;
    }
  }
  vi.stubGlobal('WebGLRenderingContext', Context);
  const read = createYuvUpload(Renderer.prototype);
  const player = { gl: new Renderer(), rotationAngle: 0, playerDebug: { isSavedReceivedPCM: false } };
  const bytes = new Uint8Array([16, 32, 48, 64, 128, 172]);
  return { player, bytes, read };
}

test('同一张完整的软件帧可供原同步上传器读取，停止借用不需要另外转移缓冲', () => {
  const { player, bytes, read } = fixture();
  expect(read(player, bytes, bytes.length, 2, 2)).toBe(bytes);
  expect(read(player, bytes, bytes.length, 2, 2)).toBe(bytes);
  expect(bytes.buffer.byteLength).toBe(6);
});

test('旋转、调试导出、上级换掉绘制方法或实际上传函数时继续提供独立副本', () => {
  const { player, bytes, read } = fixture();
  const copy = () => read(player, bytes, 6, 2, 2);
  player.rotationAngle = 90;
  expect(copy().buffer).not.toBe(bytes.buffer);
  player.rotationAngle = 0;
  player.playerDebug.isSavedReceivedPCM = true;
  expect(copy().buffer).not.toBe(bytes.buffer);
  player.playerDebug.isSavedReceivedPCM = false;
  const render = player.gl.renderImg;
  player.gl.renderImg = vi.fn();
  copy().fill(0);
  expect(bytes[0]).toBe(16);
  player.gl.renderImg = render;
  expect(copy()).toBe(bytes);
  player.gl.gl.texImage2D = vi.fn();
  expect(copy().buffer).not.toBe(bytes.buffer);
});

test('子数组、共享或可变内存、尺寸异常和非本类视图不借用，也不改变原先的字节范围', () => {
  const { player, bytes, read } = fixture();
  class Other extends Uint8Array {}
  const prefix = new Uint8Array(8);
  prefix.set(bytes, 2);
  const shared = new Uint8Array(new SharedArrayBuffer(6));
  // 本工程 Node 26 支持可变长缓冲。用反射构造以保持业务 TypeScript 的 ES2023 类型边界。
  const growable = new Uint8Array(Reflect.construct(ArrayBuffer, [6, { maxByteLength: 12 }]));
  const inputs = [prefix.subarray(2), prefix.subarray(0, 6), new Other(bytes), shared, growable];
  for (const input of inputs) {
    const copy = read(player, input, 6, 2, 2);
    expect(copy.buffer).not.toBe(input.buffer);
    expect(Array.from(copy)).toEqual(Array.from(input));
  }
  for (const [size, width, height] of [
    [5, 2, 2],
    [6, 1, 4],
    [6, 4, 2],
    [6, -2, -2],
    [6, 1.6, 2.5],
  ] as const) {
    expect(read(player, bytes, size, width, height)).not.toBe(bytes);
  }
});

test('环境不提供 WebGL 时，导入播放器和原有的输入复制仍然可用', () => {
  const { player, bytes } = fixture();
  vi.stubGlobal('WebGLRenderingContext', undefined);
  const read = createYuvUpload(Object.getPrototypeOf(player.gl));
  expect(read(player, bytes, 6, 2, 2).buffer).not.toBe(bytes.buffer);
});
