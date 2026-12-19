/** 页端 115 使用可控时钟模拟后台标签，验证绘制前取消、同步重入和两类失败都只回收自己的句柄。 */
import { afterEach, expect, test, vi } from 'vitest';
import { queueVideoDraw } from '@/sdk/bridge/video-draw';
import { closePendingFrame } from '@/runtime/media/frame-owner';

/** 模拟已通过 .090 忙碌检查的待绘位置，真实帧的独立关闭与替换另有浏览器测试。 */
function prepare() {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  const close = vi.fn();
  const link: Parameters<typeof queueVideoDraw>[0] = {
    bitmap: { frameDecData: { close } as unknown as VideoFrame },
    renderingFlag: true,
  };
  const draw = vi.fn();
  return { link, close, draw };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('断开时同步撤销定时任务，旧撤销函数不能拦截下一次绘制', () => {
  const { link, close, draw } = prepare();
  queueVideoDraw(link, draw, closePendingFrame);
  const cancel = link.cancelPendingVideo!;
  const first = link.bitmap;
  expect(vi.getTimerCount()).toBe(1);
  cancel();
  closePendingFrame(link);
  expect(vi.getTimerCount()).toBe(0);
  expect(link.cancelPendingVideo).toBeUndefined();
  expect(close).toHaveBeenCalledOnce();
  expect(draw).not.toHaveBeenCalled();
  link.bitmap = { frameDecData: { close: vi.fn() } as unknown as VideoFrame };
  link.renderingFlag = true;
  queueVideoDraw(link, draw, closePendingFrame);
  cancel();
  vi.runAllTimers();
  expect(draw).toHaveBeenCalledOnce();
  expect(first?.frameDecData?.close).toHaveBeenCalledOnce();
});

test('登记尺寸抛错时回收未交出的帧，已交出的帧不能在 finally 再关一次', () => {
  const { link, close } = prepare();
  queueVideoDraw(
    link,
    () => {
      throw new Error('登记失败');
    },
    closePendingFrame,
  );
  expect(() => vi.runAllTimers()).toThrow('登记失败');
  expect(link.renderingFlag).toBe(false);
  expect(close).toHaveBeenCalledOnce();
  const next = vi.fn();
  link.bitmap = { frameDecData: { close: next } as unknown as VideoFrame };
  link.renderingFlag = true;
  const replacement = { frameDecData: { close: vi.fn() } as unknown as VideoFrame };
  queueVideoDraw(
    link,
    (owner) => {
      expect(owner.cancelPendingVideo).toBeUndefined();
      closePendingFrame(owner);
      owner.bitmap = replacement;
      owner.renderingFlag = true;
      throw new Error('消费者失败');
    },
    closePendingFrame,
  );
  expect(() => vi.runAllTimers()).toThrow('消费者失败');
  expect(next).toHaveBeenCalledOnce();
  expect(link.bitmap).toBe(replacement);
  expect(replacement.frameDecData.close).not.toHaveBeenCalled();
});

test('宿主拒绝排程时不留下帧、令牌或忙标记，原异常同步抛出', () => {
  const { link, close, draw } = prepare();
  vi.spyOn(window, 'setTimeout').mockImplementationOnce(() => {
    throw new Error('页面已退出');
  });
  expect(() => queueVideoDraw(link, draw, closePendingFrame)).toThrow('页面已退出');
  expect(close).toHaveBeenCalledOnce();
  expect(link.bitmap).toBeNull();
  expect(link.renderingFlag).toBe(false);
  expect(link.cancelPendingVideo).toBeUndefined();
  expect(draw).not.toHaveBeenCalled();
});
