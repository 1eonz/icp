/** 验证页端 112 的确认次数、像素引用和定时器所有权。真实 WASM 和原位复用另由浏览器验证。 */
import { afterEach, expect, test, vi } from 'vitest';
import { queueYuvDraw, visitYuvPlayers } from '@/sdk/bridge/yuv-draw';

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

/** 112 的读取与归还分开。窗口列表变化、后继抛错都不应让序号提前放行或重复确认。 */
test('首窗退出后继续绘制幸存窗口，读者抛错也只在退出时确认一次', () => {
  const { link, ack } = prepare();
  const players = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const reads: number[] = [];
  queueYuvDraw(
    link,
    () => {
      visitYuvPlayers(players, (player) => {
        expect(ack).not.toHaveBeenCalled();
        reads.push(player.id);
        if (player.id === 1) {
          players.shift();
          players.splice(1, 1, { id: 4 });
        }
        if (player.id === 2) throw new Error('第二窗绘制失败');
      });
    },
    ack,
  );
  expect(() => vi.runAllTimers()).toThrow('第二窗绘制失败');
  expect(reads).toEqual([1, 2]);
  expect(ack).toHaveBeenCalledOnce();
  expect(link.bitmap).toBeNull();
  expect(link.renderingFlag).toBe(false);
});

test('第一窗绘制出错不能让同批其余旧窗口一直定格，最后只回一个确认并抛回首个原异常', () => {
  const { link, ack } = prepare();
  const players = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
  const reads: number[] = [];
  const firstError = new Error('首窗上下文失效');
  queueYuvDraw(
    link,
    () => {
      visitYuvPlayers(players, (player) => {
        expect(ack).not.toHaveBeenCalled();
        reads.push(player.id);
        if (player.id === 1) {
          // 同步摘掉尚未绘制的第四窗并占用其位置，本批不得把像素交给新窗口。
          players.splice(3, 1, { id: 5 });
          throw firstError;
        }
        if (player.id === 2) throw new Error('第二窗也出错');
      });
    },
    ack,
  );
  let failure: unknown;
  try {
    vi.runAllTimers();
  } catch (error) {
    failure = error;
  }
  expect(failure).toBe(firstError);
  expect(reads).toEqual([1, 2, 3]);
  expect(ack).toHaveBeenCalledOnce();
  expect(link.bitmap).toBeNull();
  expect(link.renderingFlag).toBe(false);
});

test('空列表不调用绘制，单窗口内新开一路只能从下一批开始', () => {
  const players: { id: number }[] = [];
  const draw = vi.fn(() => players.push({ id: 2 }));
  visitYuvPlayers(players, draw);
  expect(draw).not.toHaveBeenCalled();
  players.push({ id: 1 });
  visitYuvPlayers(players, draw);
  expect(draw).toHaveBeenCalledExactlyOnceWith({ id: 1 });
  expect(players).toHaveLength(2);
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
