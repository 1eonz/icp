/** 验证页端 112 的确认次数、像素引用和定时器所有权。真实 WASM 和原位复用另由浏览器验证。 */
import { afterEach, expect, test, vi } from 'vitest';
import { queueYuvDraw } from '@/sdk/bridge/yuv-draw';

/** 用可控时钟代替后台标签页。测试只保留小块标记，避免每次模拟都分配整张画面。 */
function prepare() {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  const link: Parameters<typeof queueYuvDraw>[0] = { bitmap: { data: new Uint8Array(6) }, renderingFlag: true };
  const ack = vi.fn();
  const draw = vi.fn();
  return { link, ack, draw };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('定时器尚未开始就挂断，立即清空引用并且只确认一次', () => {
  const { link, draw, ack } = prepare();
  queueYuvDraw(link, draw, ack);
  const close = link.cancelPendingYuv!;
  close();
  close();
  expect(vi.getTimerCount()).toBe(0);
  expect(link.bitmap).toBeNull();
  expect(link.renderingFlag).toBe(false);
  expect(link.cancelPendingYuv).toBeUndefined();
  expect(ack).toHaveBeenCalledOnce();
  vi.runAllTimers();
  expect(draw).not.toHaveBeenCalled();
});

test('同步绘制中触发挂断与异常，仍在最后读取后确认，旧撤销函数不影响下一帧', () => {
  const { link, draw, ack } = prepare();
  const first = link.bitmap;
  queueYuvDraw(
    link,
    () => {
      link.cancelPendingYuv?.();
      expect(link.bitmap).toBe(first);
      expect(ack).not.toHaveBeenCalled();
      throw new Error('目标窗口已关闭');
    },
    ack,
  );
  const late = link.cancelPendingYuv!;
  expect(() => vi.runAllTimers()).toThrow('目标窗口已关闭');
  expect(ack).toHaveBeenCalledOnce();
  expect(link.bitmap).toBeNull();
  link.bitmap = {};
  link.renderingFlag = true;
  queueYuvDraw(link, draw, ack);
  late();
  expect(link.renderingFlag).toBe(true);
  vi.runAllTimers();
  expect(draw).toHaveBeenCalledOnce();
  expect(ack).toHaveBeenCalledTimes(2);
});

test('连接已关闭或待绘对象已换代时不绘制旧数据，仍向原发送端确认', () => {
  const { link, draw, ack } = prepare();
  queueYuvDraw(link, draw, ack);
  const replacement = {};
  link.bitmap = replacement;
  vi.runAllTimers();
  expect(link.bitmap).toBe(replacement);
  expect(link.renderingFlag).toBe(true);
  queueYuvDraw(link, draw, ack);
  link.closedByRelease = true;
  vi.runAllTimers();
  expect(link.bitmap).toBeNull();
  expect(draw).not.toHaveBeenCalled();
  expect(ack).toHaveBeenCalledTimes(2);
});
