/**
 * 同步预览的异常和重入测试。替身只核对画布的持有区间、提交次数和异常，不代替浏览器像素对照。
 * 每例使用独立画布池，结束时撤销 document 替身，防止影响其它测试。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { createVideoSurfaces } from '@/sdk/bridge/video-surface';

afterEach(() => vi.unstubAllGlobals());

/** 模拟上下文丢失和恢复。目标回调发生在中间表面已写入、最终画布尚未读完之间。 */
function fixture() {
  const pool = createVideoSurfaces();
  const created: { width: number }[] = [];
  const lost = vi.fn(() => false);
  vi.stubGlobal('document', {
    createElement() {
      const canvas = {
        width: 0,
        getContext: () => ({ isContextLost: lost, drawImage: vi.fn() }),
      };
      created.push(canvas);
      return canvas;
    },
  });
  const frame = { format: 'I420' } as VideoFrame;
  /** 以普通监控墙的 1080p 输入测试缩小绘制，帧生命周期由调用方管理。 */
  function draw(player: object, submit: (canvas: HTMLCanvasElement) => void) {
    const target = { drawImage: submit } as unknown as CanvasRenderingContext2D;
    pool.draw(player, target, frame, 1920, 1080, 0, 0, 320, 180);
  }
  return { draw, release: pool.release, created, lost };
}

test('嵌套绘制与停止同时发生，两张临时画布分别在读完后才被清空', () => {
  const { draw, release, created } = fixture();
  const first = {};
  const second = {};
  draw(first, (outside) => {
    draw(second, (inside) => {
      expect(inside).not.toBe(outside);
      release(first);
      release(second);
      expect([outside.width, inside.width]).toEqual([1920, 1920]);
    });
    expect(created.map((canvas) => canvas.width)).toEqual([1920, 0]);
  });
  expect(created.map((canvas) => canvas.width)).toEqual([0, 0]);
  release(second);
});

test('上下文失效不提交上一格，恢复后可继续绘制，提交异常仍可归还', () => {
  const { draw, release, created, lost } = fixture();
  const first = {};
  const second = {};
  const submit = vi.fn();
  draw(first, submit);
  lost.mockReturnValueOnce(true);
  expect(() => draw(second, submit)).toThrow('缩放上下文不可用');
  expect(submit).toHaveBeenCalledOnce();
  draw(second, submit);
  expect(submit).toHaveBeenCalledTimes(2);
  release(first);
  expect(() =>
    draw(second, () => {
      release(second);
      throw new Error('目标画布失效');
    }),
  ).toThrow('目标画布失效');
  expect(created.map((canvas) => canvas.width)).toEqual([0]);
});
