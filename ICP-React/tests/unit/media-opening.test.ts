/**
 * 在两个假 SDK 实例上复核候选原型桥。插件和无关业务必须原样透传，已取消的异步连接按本代独立回收。
 * 浏览器用例另行加载完整的 .090 脚本，核对真实的 Worker、播放器及采集器生命周期。
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { installOpeningRelease } from '@/runtime/media/opening-release';
import { bindMediaOpening } from '@/sdk/bridge/media-opening';

type Media = NonNullable<Parameters<typeof installOpeningRelease>[0]>;
type Link = NonNullable<ReturnType<Media['buildWebsocketCon']>>;

/** 旧方法在自己的实例上被调用。用同一个 prototype 模拟多个页面级实例，观察同号是否产生交叉清理。 */
function instances() {
  const links: Link[] = [];
  const receivers: Media[] = [];
  const close = vi.fn(function (this: Media, cid: number | string) {
    receivers.push(this);
    return cid;
  });
  const build: Media['buildWebsocketCon'] = function (this: Media, data, _type, create) {
    const link = { readyState: 1 };
    links.push(link);
    receivers.push(this);
    create(link, data, {});
    return link;
  };
  const prototype = { buildWebsocketCon: build, closeMspPlayerAndDom: close } as Media;
  const install = vi.fn(installOpeningRelease);
  const release = vi.fn();
  const enabled = vi.fn(() => true);
  bindMediaOpening(prototype, install, release, enabled);
  const first = Object.create(prototype) as Media;
  const other = Object.create(prototype) as Media;
  return { first, other, links, receivers, close, install, release, enabled };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('插件模式、纯音频、无关接通码和空号保留原方法行为，不建立媒体监听', () => {
  const { first, install, enabled, receivers, links } = instances();
  const create = vi.fn(() => Promise.resolve(null));
  enabled.mockReturnValueOnce(false);
  const link = first.buildWebsocketCon({ cid: 1, rsp: 3003 }, 'audioAndVideo', create);
  first.buildWebsocketCon({ cid: 1, rsp: 1006 }, 'audio', create);
  first.buildWebsocketCon({ cid: 1, rsp: 1011 }, 'audioAndVideo', create);
  first.buildWebsocketCon({ cid: null as unknown as number, rsp: 3006 }, 'audioAndVideo', create);
  expect(first.closeMspPlayerAndDom('1')).toBe('1');
  expect(link).toBe(links[0]);
  expect(create).toHaveBeenCalledTimes(4);
  expect(receivers.every((value) => value === first)).toBe(true);
  expect(install).not.toHaveBeenCalled();
  expect(Object.keys(first)).toEqual([]);
  expect(first.buildWebsocketCon.length).toBe(3);
  expect(first.closeMspPlayerAndDom.length).toBe(1);
});

test('不同实例同号分别释放，页隐藏撤销后可重建，旧代回调不能关闭新路', async () => {
  const { first, other, receivers, close, install, release } = instances();
  let resume!: (player: object) => void;
  const create = () =>
    new Promise<object>((resolve) => {
      resume = resolve;
    });
  const params = { cid: 0, rsp: '3006' };
  const old = first.buildWebsocketCon(params, 'audioAndVideo', create);
  const finishOld = resume;
  first.closeMspPlayerAndDom(0);
  other.buildWebsocketCon(params, 'audioAndVideo', create);
  resume({});
  await vi.advanceTimersByTimeAsync(1);
  other.closeMspPlayerAndDom(0);
  expect(close.mock.calls).toEqual([[0]]);
  expect(receivers).toEqual([first, other, other]);
  window.dispatchEvent(new Event('pagehide'));
  expect(release).toHaveBeenCalledExactlyOnceWith(old);
  first.buildWebsocketCon(params, 'audioAndVideo', create);
  finishOld({});
  resume({});
  await vi.runAllTimersAsync();
  expect(install).toHaveBeenCalledTimes(3);
  expect(close).toHaveBeenCalledOnce();
  first.closeMspPlayerAndDom(0);
  expect(receivers.at(-1)).toBe(first);
  expect(close).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});
