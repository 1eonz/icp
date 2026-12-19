/** 覆盖页端解码器在浏览器回报异步错误时的释放责任。实际构造和退出另用浏览器验证。 */
import { expect, test, vi } from 'vitest';
import { createPageDecoders } from '@/sdk/bridge/page-decoder';

/** 只模拟原生对象的状态与退出方法。flush 的完成时间由测试决定。 */
function setup(flush: () => Promise<void>) {
  const decoder = { state: 'configured', flush: vi.fn(flush), close: vi.fn() };
  const owner = { decoder: decoder as unknown as VideoDecoder, isConfigured: true, keyFrameReceived: true };
  return { owner, decoder };
}

test('没有原生解码器也要在同步阶段标记退出，不污染新建对象', async () => {
  const pages = createPageDecoders();
  const early = { decoder: null, isConfigured: false, keyFrameReceived: false };
  const done = pages.close(early);
  expect(pages.stopped(early)).toBe(true);
  expect(pages.stopped({ ...early })).toBe(false);
  await done;
});

test('排空期间重复挂断，只关闭最初持有的原生实例', async () => {
  const pages = createPageDecoders();
  let finish!: () => void;
  const { owner, decoder } = setup(
    () =>
      new Promise((done) => {
        finish = done;
      }),
  );
  const done = pages.close(owner);
  await pages.close(owner);
  expect(pages.stopped(owner)).toBe(true);
  expect(decoder.flush).toHaveBeenCalledOnce();
  expect(decoder.close).not.toHaveBeenCalled();
  const other = setup(() => Promise.resolve());
  owner.decoder = other.owner.decoder;
  finish();
  await done;
  expect(decoder.close).toHaveBeenCalledOnce();
  expect(owner.decoder).toBe(other.owner.decoder);
  expect(other.decoder.close).not.toHaveBeenCalled();
});

test('排空拒绝仍关闭，不对浏览器已经关闭的解码器重复调用 close', async () => {
  const pages = createPageDecoders();
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    for (const autoClosed of [false, true]) {
      const { owner, decoder } = setup(() => Promise.reject(new Error('排空失败')));
      const done = pages.close(owner);
      if (autoClosed) decoder.state = 'closed';
      await done;
      expect(decoder.close).toHaveBeenCalledTimes(autoClosed ? 0 : 1);
      expect(owner).toEqual({ decoder: null, isConfigured: false, keyFrameReceived: false });
    }
    expect(warning).toHaveBeenCalledTimes(2);
  } finally {
    warning.mockRestore();
  }
});
