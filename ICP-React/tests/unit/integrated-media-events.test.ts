/**
 * 组合 SDK 的持续媒体订阅。按公开 register 的字符串键和旧数字键分别登记，
 * 用合成的 114 / 124 消息检查会议、点呼和监控的透传，纯语音则沿用播放器入口。
 * 这里只模拟已经解码的字节，不访问录制文件、设备或真实共享线程。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { mediaPage, resetMediaPage } from './media-page';

afterEach(resetMediaPage);

// 与 .090 的共享线程一致，用同一份映射分别进入点呼、监控与会议，不能仅按 3003/3006 推断业务类型。
const callStatusMgr = { VIDEO: 1, MONITOR: 4, VIDEOCONF: 8 };

/** 一包 PCMU 解出 160 个 16 位样本。pts 仍是原生 32 位编号，透传须保留订阅时的字符串编号。 */
function pcm(cid: string | number) {
  return { type: 114, cid, start: new Uint8Array(320).fill(7), size: 320, pts: 16, format: 'PCM' };
}

/** 114 只有在打开透传时才携带 cid。数字 0 是已带编号的报文，不能与未订阅时省略的字段混为一谈。 */
test('数字零号的会议 PCM 仍按原类型回调，未订阅报文只播放', async () => {
  const { open, callbacks, sdk } = mediaPage();
  const entry = await open({ cid: 0, callStatusMgr, call: { callType: callStatusMgr.VIDEOCONF } });
  const feed = vi.fn();
  Object.assign(entry.player, { handleAudioData: feed });
  const notify = vi.fn();
  callbacks.MSPNotifyonMediaNotify = notify;
  const packet = pcm(0);
  const decoder = entry.connect.videoDecodeWorker;
  await decoder.send({ type: 114, start: packet.start, size: packet.size, pts: 0 });
  sdk.setMediaMode({ value: { cid: 0, type: '0', switch: '1' } });
  await decoder.send(packet);
  expect(feed).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ rsp: '0', value: expect.objectContaining({ cid: 0, format: 'PCM' }) }),
  );
});

/** 换权时上级包装的订阅方法也可能失败。不能因为一次透传登记异常，让旧话筒一直保持采集。 */
test('组呼移交下行订阅抛错，旧上行仍停止，新路仍可正常挂断', async () => {
  const { open, context, sdk, captures, links, players } = mediaPage();
  const group = { cid: '007', rsp: 1006, user: 'A', speaker: 'A', websocketType: 'audio', server: '0.0.0.0,1' };
  const entry = await open(group);
  sdk.setMediaMode({ value: { cid: group.cid, type: '0', switch: '1' } });
  const failure = new Error('宿主订阅失败');
  context.MspPlayer.prototype.setMediaMode = () => {
    throw failure;
  };
  await expect(sdk.hanndleData_1011({ ...group, rsp: 1011, speaker: 'B' })).rejects.toBe(failure);
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(entry.connect.videoPlayers).toEqual([players[0]]);
  sdk.closeMspPlayerAndDom(group.cid);
  expect(players[0]!.stop).toHaveBeenCalledOnce();
  expect(links.size).toBe(0);
});

test.each(Object.values(callStatusMgr))(
  '通话类型 %i 的公开订阅连续收到音视频，改写副本不影响本地播放',
  async (callType) => {
    const { open, callbacks, context, sdk } = mediaPage();
    const cid = '0016';
    const entry = await open({ cid, callStatusMgr, call: { callType } });
    const decoder = entry.connect.videoDecodeWorker;
    const feed = vi.fn();
    Object.assign(entry.player, { handleAudioData: feed });
    const legacy = vi.fn();
    context.cloudICP.dispatch.event = { EVENT_LIST: { MSPNotify: { onMediaNotify: legacy } } };
    context.mediadataFuncId = -1;
    const registered = vi.fn((event: unknown) => {
      const { value } = event as { value: { data: Uint8Array; format: string } };
      if (value.format === 'PCM') value.data[0] = 99;
    });
    callbacks.MSPNotifyonMediaNotify = registered;
    sdk.setMediaMode({ value: { cid, type: '2', switch: '1' } });
    expect(decoder.postMessage).toHaveBeenLastCalledWith({ type: 122, cid, dataType: '2', switch: '1' });
    const packet = pcm(cid);
    await decoder.send(packet);
    await decoder.send(packet);
    const video = { type: 124, cid, format: 'H264', data: Int8Array.of(0, 0, 0, 1, 101) };
    await decoder.send(video);
    // 经典脚本在独立 VM 中创建 Uint8Array，跨上下文比较前像浏览器一样先做结构化克隆。
    expect(structuredClone(registered.mock.calls.map(([event]) => event))).toEqual([
      ...Array(2).fill({
        eventName: 'onMediaNotify',
        rsp: '0',
        value: { cid, format: 'PCM', data: new Uint8Array(320).fill(7).fill(99, 0, 1) },
      }),
      { eventName: 'onMediaNotify', rsp: '0', value: { cid, format: video.format, data: video.data } },
    ]);
    expect(legacy).not.toHaveBeenCalled();
    expect(feed).toHaveBeenCalledTimes(2);
    expect(feed).toHaveBeenCalledWith(packet.start, 320, 16, 1);
    expect(packet.start[0]).toBe(7);
  },
);

/** 未订阅、重复登记、主动关闭都可能发生在相邻两帧之间，不能缓存已被覆盖的回调。 */
test('无事件表仍可播放，数字键优先，重新注册后同步挂断不再向原播放器交包', async () => {
  const { open, callbacks, sdk, links } = mediaPage();
  const cid = '0016';
  const entry = await open({ cid });
  const decoder = entry.connect.videoDecodeWorker;
  const feed = vi.fn();
  Object.assign(entry.player, { handleAudioData: feed });
  await decoder.send(pcm(cid));
  expect(feed).toHaveBeenCalledOnce();
  const first = vi.fn();
  const numeric = vi.fn();
  callbacks.MSPNotifyonMediaNotify = first;
  callbacks[4] = numeric;
  await decoder.send(pcm(cid));
  expect(numeric).toHaveBeenCalledOnce();
  expect(first).not.toHaveBeenCalled();
  delete callbacks[4];
  await decoder.send(pcm(cid));
  expect(first).toHaveBeenCalledOnce();
  const last = vi.fn(() => sdk.closeMspPlayerAndDom(cid));
  callbacks.MSPNotifyonMediaNotify = last;
  await decoder.send(pcm(cid));
  expect(last).toHaveBeenCalledOnce();
  expect(links.size).toBe(0);
  expect(feed).toHaveBeenCalledTimes(3);
});

/** 纯语音在页端 WASM 解码。播放器持有订阅到显式关闭，但公开重注册应从下一包开始生效。 */
test.each([1006, 2003, 2007])('语音 %i 开启与关闭透传均沿用原播放器且支持更新回调', async (rsp) => {
  const { open, callbacks, sdk, context } = mediaPage();
  const cid = '0016';
  const entry = await open({ cid, rsp, websocketType: 'audio', server: '0.0.0.0,1', user: 'local', speaker: 'remote' });
  const setMediaMode = vi.fn();
  Object.assign(entry.player, { setMediaMode });
  const first = vi.fn();
  context.mediadataFuncId = -1;
  callbacks.MSPNotifyonMediaNotify = first;
  sdk.setMediaMode({ value: { cid, type: '0', switch: '1' } });
  const [notice, notify] = setMediaMode.mock.calls[0]!;
  expect(notice).toEqual({ eventName: 'onMediaNotify', rsp: '0', value: { cid } });
  Object.assign(notice.value, { format: 'PCM', data: pcm(cid).start });
  notify(notice);
  const next = vi.fn();
  callbacks.MSPNotifyonMediaNotify = next;
  notify(notice);
  expect(first).toHaveBeenCalledExactlyOnceWith(notice);
  expect(next).toHaveBeenCalledExactlyOnceWith(notice);
  sdk.setMediaMode({ value: { cid, type: '0', switch: '0' } });
  expect(setMediaMode).toHaveBeenLastCalledWith(null, null);
  notify(notice);
  expect(next).toHaveBeenCalledOnce();
});

/** 组呼本地讲话期间没有下行播放器。既有透传应随话路保留，明确关闭后新讲话人不能自动重新打开。 */
test.each(['打开', '关闭'])('组呼换权期间%s透传，后续只接收当前播放器的 PCM', async (action) => {
  const { open, callbacks, context, sdk, players, links } = mediaPage();
  const cid = '0007';
  const remote = { cid, rsp: 1011, user: 'local', speaker: 'remote', audioVolume: 50 };
  const local = { ...remote, speaker: 'local' };
  const notify = vi.fn();
  callbacks[4] = notify;
  const subscriptions: ReturnType<typeof vi.fn>[] = [];
  context.MspPlayer = class extends context.MspPlayer {
    setMediaMode = vi.fn();
    constructor(config: unknown) {
      super(config);
      subscriptions.push(this.setMediaMode);
    }
  };
  const entry = await open({ ...remote, rsp: 1006, audio: '0', websocketType: 'audio', server: '0.0.0.0,1' });
  sdk.setMediaMode({ value: { cid, type: '2', switch: '1' } });
  const [oldNotice, oldSend] = subscriptions[0]!.mock.calls[0]!;
  await sdk.hanndleData_1011(local);
  expect(players[0]!.stop).toHaveBeenCalledOnce();
  expect(entry.connect.videoPlayers).toEqual([]);
  sdk.setMediaMode({ value: { cid, type: '0', switch: action === '打开' ? '1' : '0' } });
  await sdk.hanndleData_1011(remote);
  expect(entry.connect.videoPlayers).toEqual([players[1]]);
  expect(entry.connect).toMatchObject({ MspPlayer: players[1] });
  oldSend(oldNotice);
  expect(notify).not.toHaveBeenCalled();
  if (action === '打开') {
    const [notice, send] = subscriptions[1]!.mock.calls[0]!;
    Object.assign(notice.value, { format: 'PCM', data: pcm(cid).start });
    send(notice);
    expect(notify).toHaveBeenCalledExactlyOnceWith(notice);
    sdk.closeMspPlayerAndDom(cid);
    send(notice);
    expect(notify).toHaveBeenCalledOnce();
    expect(links.size).toBe(0);
  } else {
    expect(subscriptions[1]).not.toHaveBeenCalled();
  }
});

/** 窗口控制和队列中的旧消息可以跨过挂断。按原编号选中时保留枚举类型，不因过期、空闲组呼而抛错。 */
test('视频适配方式只作用于仍持有播放器的对应窗口', async () => {
  const { sdk, open } = mediaPage();
  const resize = vi.fn();
  const entry = await open({ cid: '007' });
  Object.assign(entry.player, { setVideoWindowMode: resize });
  const change = (cid: string | number) => sdk.setVideoWindowMode({ param: { cid, mode: '0' } });
  change('007');
  change(7);
  sdk.closeMspPlayerAndDom('007');
  change('007');
  expect(resize).toHaveBeenCalledExactlyOnceWith('0');
});

/** 业务接通早于媒体握手时，原开关可以先到。只给本代新线程一次最后的有效订阅，不能跨同号重开。 */
test.each(['开启', '关闭', '重开'] as const)('会议握手期%s媒体订阅，解码器初始化后才接收最新指令', async (action) => {
  const { sdk, start, workers, value } = mediaPage();
  const input = { ...value, cid: '0007', callStatusMgr, call: { callType: callStatusMgr.VIDEOCONF } };
  const { cid } = input;
  await start({ value: input });
  sdk.setMediaMode({ value: { cid, type: '1', switch: '1' } });
  sdk.setMediaMode({ value: { cid, type: '2', switch: '1' } });
  if (action === '关闭') sdk.setMediaMode({ value: { cid, type: '2', switch: '0' } });
  if (action === '重开') {
    sdk.closeMspPlayerAndDom(cid);
    await start({ value: input });
  }
  const decoder = workers.at(-1)!;
  expect(decoder.postMessage.mock.calls.map(([data]) => data.type)).toEqual([3]);
  await workers.at(-2)!.send({ type: 5, cid });
  const expected = action === '开启' ? [3, 1, 122] : [3, 1];
  expect(decoder.postMessage.mock.calls.map(([data]) => data.type)).toEqual(expected);
  if (action === '开启')
    expect(decoder.postMessage).toHaveBeenLastCalledWith({ type: 122, cid, dataType: '2', switch: '1' });
});

/** 语音开关在 1006 登记之前到达时，只交给当前讲话人对应的播放器，不能凭空启动视频或上行。 */
test('组呼先订阅后握手，不丢第一位远端讲话人的 PCM 开关', async () => {
  const { start, sdk, context, workers, captures } = mediaPage();
  const cid = '0007';
  const setMediaMode = vi.fn();
  context.MspPlayer.prototype.setMediaMode = setMediaMode;
  await start({
    value: { cid, rsp: 1006, websocketType: 'audio', server: '0.0.0.0,1', user: 'local', speaker: 'remote' },
  });
  sdk.setMediaMode({ value: { cid, type: '0', switch: '1' } });
  sdk.setMediaMode({ value: { cid, type: '1', switch: '1' } });
  await workers[0]!.send({ type: 5, cid });
  expect(workers).toHaveLength(1);
  expect(captures).toHaveLength(0);
  expect(setMediaMode).toHaveBeenCalledExactlyOnceWith(
    { eventName: 'onMediaNotify', rsp: '0', value: { cid } },
    expect.any(Function),
  );
});
