/** 这里使用可观察的同步句柄验证归属，浏览器测试另用真实 VideoFrame 复现挂断。 */
import { expect, test, vi } from 'vitest';
import { closePendingFrame, renderFrame } from '../../src/runtime/media/frame-owner';

/** 每个克隆独立关闭，不复制像素；重复释放直接让测试失败。 */
function handles() {
  const released = vi.fn();
  const create = (): VideoFrame => {
    let open = true;
    return {
      get displayWidth() {
        return open ? 640 : 0;
      },
      clone() {
        if (!open) throw new Error('原帧已经关闭');
        return create();
      },
      close() {
        if (!open) throw new Error('重复关闭');
        open = false;
        released();
      },
    } as VideoFrame;
  };
  return { frame: create(), released };
}

test('未绘制挂断清除引用，重入不重复关闭，YUV 仍由原路径确认', () => {
  const { frame, released } = handles();
  const link = { bitmap: { frameDecData: frame }, renderingFlag: true };
  closePendingFrame(link);
  closePendingFrame(link);
  expect(link).toEqual({ bitmap: null, renderingFlag: false });
  expect(released).toHaveBeenCalledTimes(1);
  const yuv = { bitmap: {}, renderingFlag: true };
  closePendingFrame(yuv);
  expect(yuv.renderingFlag).toBe(true);
});

test('共享帧中一位消费者抛错或先关闭也不影响其他窗口，最终归还三个克隆及原帧', () => {
  const { frame, released } = handles();
  const seen: number[] = [];
  expect(() =>
    renderFrame(frame, [
      {
        handleFrame(input) {
          input.close();
        },
      },
      {
        handleFrame() {
          throw new Error('绘图失败');
        },
      },
      {
        handleFrame(input) {
          seen.push(input.displayWidth);
        },
      },
    ]),
  ).toThrow('绘图失败');
  expect(seen).toEqual([640]);
  expect(released).toHaveBeenCalledTimes(4);
});
