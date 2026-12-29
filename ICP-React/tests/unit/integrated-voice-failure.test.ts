/**
 * 使用集成版的真实语音入口与建链等待表，在采集边界模拟授权、旧宿主包装和同步重入。
 * 仅观察页面回调，任何本地初始化失败都不应产生第二次业务回执或替上级挂断通话。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { mediaPage, resetMediaPage } from './media-page';

afterEach(resetMediaPage);

/** 只控制停止时的异步拒绝。每次测试单独持有完成入口，避免影响同号新通话的授权结果。 */
function pendingCaptureStop() {
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((_, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

/** 只在测试指定的时刻解除设备授权等待，控制同号重开与原异步结果的先后。 */
function pendingVoicePermission() {
  let resolve!: (value: boolean) => void;
  const promise = new Promise<boolean>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** 话路与返回结果均由测试指定，模拟采集器始终使用正式入口交付的 onError。 */
function voicePage() {
  const page = mediaPage();
  const { context, callbacks } = page;
  const notify = vi.fn();
  callbacks[4] = notify;
  const initialize = vi.fn<() => Promise<boolean | undefined>>();
  const BaseCapture = context.VideoCapture;
  context.VideoCapture = class extends BaseCapture {
    constructor(options: { onError: (message: string, error: Error) => void }) {
      super();
      this.init.mockImplementation(() => {
        // 浏览器拒绝时先报告本地原因，再以 false 结算。不得直接转发设备异常中的敏感正文。
        const result = initialize();
        return result.then((ok) => {
          if (ok === false)
            options.onError('用户拒绝访问媒体设备', new DOMException('私有设备名称', 'NotAllowedError'));
          return ok;
        });
      });
    }
  };
  const voice = {
    websocketType: 'audio',
    server: '0.0.0.0,1',
    user: 'one',
    speaker: 'one',
    audio: '0',
    audio_ssrc: '001',
    grpid: 'group',
  };
  const failure = {
    eventName: 'onMediaNotify',
    rsp: '-1',
    value: { cid: 42, desc: '用户拒绝访问媒体设备' },
  };
  return { ...page, voice, notify, initialize, failure };
}

test.each([1006, 2003, 2007])('语音 %i 初始化明确失败只通知一次，保留原连接与下次开麦资格', async (rsp) => {
  const { open, sdk, voice, initialize, notify, failure, links, workers, restfulRequest } = voicePage();
  initialize.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const entry = await open({ ...voice, rsp, ackReplyParam: {} });
  expect(entry.capture!.start).not.toHaveBeenCalled();
  expect(notify.mock.calls).toEqual([[failure]]);
  expect(restfulRequest).toHaveBeenCalledOnce();
  expect(workers).toHaveLength(1);
  expect(entry.connect).toMatchObject({ readyState: 1, MspPlayer: entry.player });
  if (rsp === 1006) expect(entry.player).toBeNull();
  else expect(entry.player.mount).toHaveBeenCalledOnce();
  await sdk.hanndleData_2045({ cid: 42 });
  expect(entry.capture!.start).toHaveBeenCalledOnce();
  expect(notify).toHaveBeenCalledOnce();
  sdk.closeMspPlayerAndDom(42);
  await vi.advanceTimersByTimeAsync(500);
  expect(links.size).toBe(0);
  expect(workers[0]!.terminate).toHaveBeenCalledOnce();
});

/** 旧麦克风晚于新通话结束清理。拒绝只能写固定诊断，不得误发设备失败通知或影响同号新路。 */
test.each([1006, 1011, 2007])('语音 %i 同号重开后，旧采集异步停止失败不干预新路', async (rsp) => {
  const { open, start, sdk, voice, initialize, notify, captures, workers, log, links } = voicePage();
  const pending = pendingVoicePermission();
  const stopped = pendingCaptureStop();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    // 1006 在开通表等权限，1011 由抢权操作持有临时采集，2007 已登记并由断链逻辑停止。
    if (rsp === 1011) await open({ ...voice, rsp: 1006, speaker: 'two' });
    initialize.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(true);
    await start({ value: { ...voice, cid: 42, rsp } });
    const opening = rsp === 1011 ? undefined : workers[0]!.send({ type: 5, cid: 42 });
    await vi.advanceTimersByTimeAsync(0);
    const old = captures.at(-1)!;
    old.stop.mockReturnValueOnce(stopped.promise);
    sdk.closeMspPlayerAndDom(42);
    expect(old.stop).toHaveBeenCalledOnce();
    const next = await open({ ...voice, rsp: 2003 });
    stopped.reject(new Error('旧设备私有信息'));
    pending.resolve(false);
    await opening;
    await vi.advanceTimersByTimeAsync(500);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[ICP\]\[capture\]/));
    expect(JSON.stringify([warn.mock.calls, log.mock.calls])).not.toContain('旧设备私有信息');
    expect(notify).not.toHaveBeenCalled();
    expect(links.get(42)).toBe(next);
    expect(next.capture!.start).toHaveBeenCalledOnce();
    expect(next.capture!.stop).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
  }
});

/** 停麦后仍允许 2045 重用原采集器，不得因迟到拒绝而释放新的上行。 */
test('半双工停麦失败仅留本地诊断，重新开麦仍使用原实例', async () => {
  const { open, sdk, voice, initialize, notify, log } = voicePage();
  initialize.mockResolvedValue(true);
  const entry = await open({ ...voice, rsp: 2007 });
  const capture = entry.capture!;
  const stopped = pendingCaptureStop();
  capture.stop.mockReturnValueOnce(stopped.promise);
  sdk.stopCaptureByCid_wrequst({ value: 42 });
  await sdk.hanndleData_2045({ cid: 42 });
  stopped.reject(new Error('旧设备私有信息'));
  await vi.advanceTimersByTimeAsync(0);
  expect(log).toHaveBeenCalledWith('[ICP][capture] 语音采集异步停止失败');
  expect(JSON.stringify(log.mock.calls)).not.toContain('旧设备私有信息');
  expect(capture.start).toHaveBeenCalledTimes(2);
  expect(capture.stop).toHaveBeenCalledOnce();
  expect(entry.capture).toBe(capture);
  expect(notify).not.toHaveBeenCalled();
});

test('1011 抢权失败只收回临时采集，原播放继续，下一次抢权兼容无返回值的旧包装', async () => {
  const { open, sdk, voice, initialize, notify, failure, captures, workers } = voicePage();
  initialize.mockResolvedValueOnce(false).mockResolvedValueOnce(undefined);
  const entry = await open({ ...voice, rsp: 1006, speaker: 'two' });
  const player = entry.player;
  await sdk.hanndleData_1011({ ...voice, cid: 42 });
  expect(captures[0]!.start).not.toHaveBeenCalled();
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(entry.capture).toBeNull();
  expect(player.stop).not.toHaveBeenCalled();
  expect(entry.connect).toMatchObject({ MspPlayer: player });
  expect(notify.mock.calls).toEqual([[failure]]);
  await sdk.hanndleData_1011({ ...voice, cid: 42 });
  expect(entry.capture).toBe(captures[1]);
  expect(entry.capture!.start).toHaveBeenCalledOnce();
  expect(player.stop).toHaveBeenCalledOnce();
  expect(workers).toHaveLength(1);
  expect(notify).toHaveBeenCalledOnce();
});

test.each([false, true])('2045 同一采集器重开，旧授权失败被后次请求取代 %s', async (superseded) => {
  const { open, sdk, voice, initialize, notify, failure } = voicePage();
  const pending = pendingVoicePermission();
  initialize.mockResolvedValueOnce(undefined).mockReturnValueOnce(pending.promise).mockResolvedValueOnce(true);
  const entry = await open({ ...voice, rsp: 2003 });
  const current = entry.capture!;
  expect(current.start).toHaveBeenCalledOnce();
  const previous = sdk.hanndleData_2045({ cid: 42 });
  if (superseded) await sdk.hanndleData_2045({ cid: 42 });
  pending.resolve(false);
  await previous;
  expect(notify.mock.calls).toEqual(superseded ? [] : [[failure]]);
  expect(current.start).toHaveBeenCalledTimes(superseded ? 2 : 1);
  expect(current.stop).not.toHaveBeenCalled();
  expect(entry.player.stop).not.toHaveBeenCalled();
});

test.each([1006, 2007, 1011, 2045])('语音 %i 等待期关闭后同号重开，迟到失败不能通知或触碰新通话', async (rsp) => {
  const { open, start, sdk, workers, voice, initialize, notify, captures, links } = voicePage();
  const pending = pendingVoicePermission();
  if (rsp === 1011 || rsp === 2045) {
    // 1011 之前的远端讲话只建播放器，不消耗初始化结果。只有 2045 的本端采集需要预先成功一次。
    if (rsp === 2045) initialize.mockResolvedValueOnce(true);
    await open({ ...voice, rsp: 1006, speaker: rsp === 1011 ? 'two' : voice.user });
  }
  initialize.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(true);
  const value = { ...voice, cid: 42, rsp };
  await start({ value });
  const opening = rsp === 1006 || rsp === 2007 ? workers[0]!.send({ type: 5, cid: 42 }) : undefined;
  await vi.advanceTimersByTimeAsync(0);
  const previous = captures.at(-1)!;
  const starts = previous.start.mock.calls.length;
  expect(starts).toBe(rsp === 2045 ? 1 : 0);
  expect(initialize.mock.results.at(-1)!.value).toBe(pending.promise);
  sdk.closeMspPlayerAndDom(42);
  const next = await open({ ...voice, rsp: 2003 });
  pending.resolve(false);
  await opening;
  await vi.advanceTimersByTimeAsync(500);
  expect(notify).not.toHaveBeenCalled();
  expect(previous.start).toHaveBeenCalledTimes(starts);
  expect(previous.stop).toHaveBeenCalledOnce();
  expect(links.get(42)).toBe(next);
  expect(next.capture!.start).toHaveBeenCalledOnce();
  expect(next.capture!.stop).not.toHaveBeenCalled();
});

test('点呼初始化拒绝时只发脱敏失败通知，回调同步抛错仍可继续下行与主动停止', async () => {
  const { open, sdk, initialize, voice, notify, links } = voicePage();
  initialize.mockRejectedValueOnce(new Error('私有设备名称'));
  notify.mockImplementationOnce(() => {
    throw new Error('宿主回调失败');
  });
  const entry = await open({ ...voice, rsp: 2003 });
  expect(notify.mock.calls).toEqual([
    [{ eventName: 'onMediaNotify', rsp: '-1', value: { cid: 42, desc: '语音采集初始化失败' } }],
  ]);
  expect(entry.capture!.start).not.toHaveBeenCalled();
  expect(entry.player.mount).toHaveBeenCalledOnce();
  sdk.closeMspPlayerAndDom(42);
  expect(links.size).toBe(0);
});

/** 1006 在交给等待表之前还没有下行对象。上级收到失败后可同步取消，不能留下伪登记或二次停止。 */
test('1006 失败通知中同步挂断，等待表和收包线程只退出一次', async () => {
  const { open, sdk, initialize, voice, notify, workers, captures, links, read } = voicePage();
  initialize.mockResolvedValueOnce(false);
  notify.mockImplementationOnce(() => sdk.closeMspPlayerAndDom(42));
  await open({ ...voice, rsp: 1006 });
  await vi.advanceTimersByTimeAsync(501);
  expect(notify).toHaveBeenCalledOnce();
  expect(captures[0]!.start).not.toHaveBeenCalled();
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(links.size).toBe(0);
  expect(read('icpConnectingMedia.size')).toBe(0);
  expect(workers[0]!.terminate).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

/** 用户明确停麦后通话仍在。旧 2045 的拒绝不应归入下一次请求，失败不得向其它事件表重复交付。 */
test('停麦撤销等待，后续拒绝权限可通过原话路再次通知，宿主抛错不重复转发', async () => {
  const { open, sdk, initialize, voice, notify, context } = voicePage();
  const fallback = vi.fn();
  context.cloudICP.dispatch.event = { EVENT_LIST: { MSPNotify: { onMediaNotify: fallback } } };
  const pending = pendingVoicePermission();
  initialize
    .mockResolvedValueOnce(true)
    .mockReturnValueOnce(pending.promise)
    .mockRejectedValueOnce(new DOMException('私有内容', 'NotFoundError'));
  const entry = await open({ ...voice, rsp: 2007 });
  const waiting = sdk.hanndleData_2045({ cid: 42 });
  sdk.stopCaptureByCid_wrequst({ value: 42 });
  pending.resolve(false);
  await waiting;
  expect(notify).not.toHaveBeenCalled();
  notify.mockImplementationOnce(() => {
    throw new Error('上级处理失败');
  });
  await sdk.hanndleData_2045({ cid: 42 });
  expect(notify.mock.calls).toEqual([
    [{ eventName: 'onMediaNotify', rsp: '-1', value: { cid: 42, desc: '未找到指定的媒体设备' } }],
  ]);
  expect(fallback).not.toHaveBeenCalled();
  expect(entry.capture!.start).toHaveBeenCalledOnce();
  expect(entry.capture!.stop).toHaveBeenCalledOnce();
});

/** 正常宿主允许无返回值，但环境检查明确失败时，真实 init 也会提前返回 undefined。 */
test('不支持采集的宿主即使 init 无返回值也不启动或转发原始异常', async () => {
  const { open, context, voice, notify, initialize } = voicePage();
  const Base = context.VideoCapture;
  context.VideoCapture = class extends Base {
    ifEnvironmentOk = false;
  };
  initialize.mockResolvedValueOnce(undefined);
  const entry = await open({ ...voice, rsp: 2003 });
  expect(entry.capture!.start).not.toHaveBeenCalled();
  expect(notify.mock.calls).toEqual([
    [{ eventName: 'onMediaNotify', rsp: '-1', value: { cid: 42, desc: '浏览器不支持 getUserMedia API' } }],
  ]);
  expect(entry.player.mount).toHaveBeenCalledOnce();
});

/** .090 register 直接使用事件类型和事件名拼接的键，不会为这条订阅再分配数字编号。 */
test('公开注册的字符串事件键持续收到媒体失败，优先级在旧数字登记之后、备用事件表之前', async () => {
  const { open, context, notify, callbacks, initialize, sdk, voice, failure } = voicePage();
  const registered = vi.fn();
  const fallback = vi.fn();
  callbacks.MSPNotifyonMediaNotify = registered;
  context.cloudICP.dispatch.event = { EVENT_LIST: { MSPNotify: { onMediaNotify: fallback } } };
  initialize.mockResolvedValue(false);
  await open({ ...voice, rsp: 1006 });
  expect(notify.mock.calls).toEqual([[failure]]);
  expect(registered).not.toHaveBeenCalled();
  delete callbacks[4];
  context.mediadataFuncId = -1;
  await sdk.hanndleData_2045({ cid: 42 });
  await sdk.hanndleData_2045({ cid: 42 });
  expect(registered.mock.calls).toEqual([[failure], [failure]]);
  expect(fallback).not.toHaveBeenCalled();
});
