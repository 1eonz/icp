/**
 * 跨业务开通时序。信令和媒体线程分别由测试驱动，不依赖录制中并不存在的组呼、放权或登出通知。
 * 通过真实的 startMedia 和本地释放入口核对等待表、线程、播放器与上行资格，尤其检查同号重开。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { mediaPage, resetMediaPage } from './media-page';

afterEach(resetMediaPage);

/** 单独拦住本次权限请求，迟到的结果仍按原 Promise 返回。其它采集器不共享这道等待。 */
function openingCalls() {
  const page = mediaPage();
  const { context, value } = page;
  const Base = context.VideoCapture;
  let resolve!: (value: boolean) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<boolean>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  const pending = { promise, resolve, reject };
  const init = vi.fn<() => Promise<boolean>>().mockReturnValueOnce(pending.promise).mockResolvedValue(true);
  const options: {
    audioOutputFormat: number;
    ssrcAudio: string;
    onData: (data: Uint8Array) => void;
    onError: (message: string, error: Error) => void;
  }[] = [];
  context.VideoCapture = class extends Base {
    constructor(config: (typeof options)[number]) {
      super();
      options.push(config);
      this.init.mockImplementation(init);
    }
  };
  const group = {
    cid: '0042',
    user: 'local',
    speaker: 'local',
    audio: 0,
    audio_ssrc: '0001',
    audioVolume: 50,
    grpid: 'test',
    websocketType: 'audio',
    server: '0.0.0.0,1',
    rsp: 1006,
  };
  // 按真实的共享线程枚举构造会议。即使 3003 开通，会议仍须根据 callType 8 进入对应分支。
  const callStatusMgr = { VIDEO: 1, MONITOR: 4, VIDEOCONF: 8 };
  const conference = { ...value, callStatusMgr, call: { callType: callStatusMgr.VIDEOCONF } };
  return { ...page, group, conference, pending, init, options };
}

/** 收包脚本可能已经排入 open 消息。主动关闭后再送进旧闭包，不能发回执、申请设备或激活解码。 */
test.each(['逐路', '全部'])('%s关闭覆盖握手中的组呼、点呼、会议和监控，迟到打开不能恢复', async (mode) => {
  const { start, group, conference, value, sdk, read, workers, captures, links, restfulRequest } = openingCalls();
  const inputs = [
    group,
    { ...group, cid: 42, rsp: 2003 },
    { ...value, cid: 44 },
    { ...conference, cid: 45, rsp: 3006 },
    { ...value, cid: 46, call: { callType: 4 } },
  ];
  const queued = [];
  for (const input of inputs) {
    const index = workers.length;
    await start({ value: { ...input, ackReplyParam: {} } });
    const thread = workers[index]!;
    const receive = thread.onmessage;
    queued.push(() => receive({ target: thread, data: { type: 5, cid: input.cid } }));
  }
  expect(read('icpConnectingMedia.size')).toBe(5);
  if (mode === '全部') sdk.stopAllRingingAndCloseConnections_wrequst();
  else for (const input of inputs) sdk.closeMspPlayerAndDom(input.cid);
  expect(read('icpConnectingMedia.size')).toBe(0);
  for (const receive of queued) await receive();
  await vi.advanceTimersByTimeAsync(501);
  expect(captures).toHaveLength(0);
  expect(restfulRequest).not.toHaveBeenCalled();
  expect(links.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  expect(workers).toHaveLength(8);
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});

/** 1011、1012 和 2045 来自语音控制分支。旧控制到达时，原编号可能已分配给视频点呼或会议。 */
test.each([3003, 3006])('语音停麦及换权不能接管同号视频 %i 的采集', async (rsp) => {
  const { pending, open, group, value, conference, sdk, init, captures } = openingCalls();
  pending.resolve(true);
  const current = await open({ ...(rsp === 3003 ? value : conference), rsp, cid: group.cid });
  const player = current.player;
  await sdk.hanndleData_1011({ ...group, rsp: 1011, speaker: 'remote' });
  sdk.stopCaptureByCid_wrequst({ value: group.cid });
  await sdk.hanndleData_2045({ rsp: 2045, cid: group.cid });
  expect(current.player).toBe(player);
  expect(init).toHaveBeenCalledOnce();
  expect(captures[0]!.start).toHaveBeenCalledOnce();
  expect(captures[0]!.stop).not.toHaveBeenCalled();
});

test.each(['组呼', '会议', '视频点呼'] as const)('一键关闭撤销%s的授权等待，同号重开不接收旧采集结果', async (kind) => {
  const { group, value, conference, start, open, sdk, read, pending, workers, captures, links } = openingCalls();
  const input = { 组呼: group, 会议: conference, 视频点呼: value }[kind];
  await start({ value: input });
  const opening = workers[0]!.send({ type: 5, cid: input.cid });
  await vi.advanceTimersByTimeAsync(0);
  expect(links.size).toBe(0);
  expect(captures[0]!.init).toHaveBeenCalledOnce();
  sdk.stopAllRingingAndCloseConnections_wrequst();
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(read('icpConnectingMedia.size')).toBe(0);
  const next = await open({ ...group, cid: input.cid, rsp: 2007 });
  pending.resolve(true);
  await opening;
  expect(captures[0]!.start).not.toHaveBeenCalled();
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(links.get(input.cid)).toBe(next);
  expect(next.capture!.start).toHaveBeenCalledOnce();
  sdk.closeMspPlayerAndDom(input.cid);
  await vi.advanceTimersByTimeAsync(501);
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});

/** 1006 建链先于采集授权。1011 改为远端或 1012 无人占权后，都不能让原麦克风继续等待启动。 */
test.each(['握手前', '授权中'])('组呼%s已放权，迟到的本端授权不再开麦，后续仍可正常抢权', async (stage) => {
  const { start, group, pending, workers, captures, sdk, links, init, options } = openingCalls();
  const { cid } = group;
  await start({ value: group });
  const open = () => workers[0]!.send({ type: 5, cid });
  const opening = stage === '授权中' ? open() : undefined;
  sdk.stopCaptureByCid_wrequst({ value: cid });
  const settled = stage === '握手前' ? open() : opening;
  await vi.advanceTimersByTimeAsync(0);
  expect(init).toHaveBeenCalledTimes(stage === '授权中' ? 1 : 0);
  expect(links.get(cid)?.connect).toMatchObject({ readyState: 1 });
  if (stage === '授权中') expect(captures[0]!.stop).toHaveBeenCalledOnce();
  pending.resolve(true);
  await settled;
  for (const capture of captures) expect(capture.start).not.toHaveBeenCalled();
  await sdk.hanndleData_1011({ ...group, rsp: 1011, audio: 114, audio_ssrc: undefined });
  expect(links.get(cid)!.capture!.start).toHaveBeenCalledOnce();
  expect(options.at(-1)).toMatchObject({ audioOutputFormat: 0, ssrcAudio: '0001' });
  expect(workers).toHaveLength(1);
});

/** 远端已经讲话时，下行不能继续等待被撤销的本地权限。125 是纯语音包，114 属于视频解码线程。 */
test.each(['握手前', '授权中'])('组呼%s收到远端 1011，原连接立即可播放且不再上送旧音频', async (stage) => {
  const { start, group, pending, workers, captures, links, init, options, callbacks } = openingCalls();
  const { cid } = group;
  const notify = vi.fn();
  callbacks[4] = notify;
  await start({ value: group });
  const open = () => workers[0]!.send({ type: 5, cid });
  const opening = stage === '授权中' ? open() : undefined;
  await start({ value: { ...group, rsp: 1011, speaker: 'remote' } });
  const settled = stage === '握手前' ? open() : opening;
  await vi.advanceTimersByTimeAsync(0);
  expect(init).toHaveBeenCalledTimes(stage === '授权中' ? 1 : 0);
  const current = links.get(cid)!;
  expect(current?.player).toBeTruthy();
  expect(current.connect).toMatchObject({ MspPlayer: current.player });
  const play = vi.fn();
  Object.assign(current.player, { play });
  const packet = new ArrayBuffer(172);
  await workers[0]!.send({ type: 125, cid, data: packet });
  expect(play).toHaveBeenCalledExactlyOnceWith(packet);
  if (stage === '授权中') pending.reject(new DOMException('模拟旧授权拒绝', 'NotAllowedError'));
  await settled;
  await vi.advanceTimersByTimeAsync(0);
  for (const capture of captures) expect(capture.start).not.toHaveBeenCalled();
  options[0]?.onData(new Uint8Array(172));
  expect(workers[0]!.postMessage.mock.calls.some(([message]) => message.type === 111)).toBe(false);
  expect(notify).not.toHaveBeenCalled();
  expect(workers).toHaveLength(1);
});

/** 2045 是同一采集器的明确重开。比对握手前停麦、停麦后恢复两种顺序，旧控制不得跨 cid 类型传播。 */
test.each([2003, 2007])('半双工 %i 握手期停麦保留下行，2045 只初始化当前一路一次', async (rsp) => {
  const { start, pending, group, sdk, workers, links, init } = openingCalls();
  const { cid } = group;
  await start({ value: { ...group, rsp } });
  sdk.stopCaptureByCid_wrequst({ value: cid });
  await workers[0]!.send({ type: 5, cid });
  const first = links.get(cid)!;
  expect(first.player.mount).toHaveBeenCalledOnce();
  expect(init).not.toHaveBeenCalled();
  pending.resolve(true);
  await sdk.hanndleData_2045({ cid, rsp: 2045 });
  expect(first.capture!.start).toHaveBeenCalledOnce();
  await start({ value: { ...group, cid: 42, rsp } });
  sdk.stopCaptureByCid_wrequst({ value: 42 });
  await start({ value: { cid: 42, rsp: 2045 } });
  await workers[1]!.send({ type: 5, cid: 42 });
  await vi.advanceTimersByTimeAsync(0);
  expect(links.get(42)!.capture!.start).toHaveBeenCalledOnce();
  expect(init).toHaveBeenCalledTimes(2);
  expect(first.capture!.stop).not.toHaveBeenCalled();
});

/** 只模拟明确的拒绝，不申请设备。保留已经建立的下行和原回执，避免把无采集能力误报为整通失败。 */
test.each([3003, 3006])('视频业务 %i 初始化失败不再启动无效采集，仍能接收下行并主动关闭', async (rsp) => {
  const { open, pending, value, conference, callbacks, sdk, workers, restfulRequest, links, options } = openingCalls();
  const notify = vi.fn();
  callbacks[4] = notify;
  const input = rsp === 3003 ? value : conference;
  const opening = open({ ...input, rsp, ackReplyParam: {} });
  await vi.advanceTimersByTimeAsync(0);
  // 内置采集器先报告失败再返回 false。宿主自行抛出的异常另测，不把两种退出合并。
  options[0]!.onError('模拟设备名称不得外传', new DOMException('设备名称不得外传', 'NotAllowedError'));
  pending.resolve(false);
  const entry = await opening;
  expect(entry.capture!.start).not.toHaveBeenCalled();
  expect(entry.player.mount).toHaveBeenCalledOnce();
  expect(notify.mock.calls).toEqual([
    [
      {
        eventName: 'onMediaNotify',
        rsp: '-1',
        value: { cid: input.cid, playerContainerID: 'box', desc: '用户拒绝访问媒体设备' },
      },
    ],
  ]);
  expect(restfulRequest).toHaveBeenCalledOnce();
  sdk.closeMspPlayerAndDom(input.cid);
  await vi.advanceTimersByTimeAsync(501);
  expect(links.size).toBe(0);
  for (const thread of workers) expect(thread.terminate).toHaveBeenCalledOnce();
});

/** 外层宿主仍可包装采集器并拒绝 Promise。应把原异常交还调用方，回收两只线程且不再挂载。 */
test('视频采集包装抛错保留原错误和原回滚语义', async () => {
  const { start, pending, value, workers, captures, links, callbacks } = openingCalls();
  const failure = new Error('测试宿主初始化错误');
  callbacks[4] = vi.fn();
  await start({ value });
  const opening = workers[0]!.send({ type: 5, cid: value.cid });
  await vi.advanceTimersByTimeAsync(0);
  pending.reject(failure);
  await expect(opening).rejects.toBe(failure);
  await vi.advanceTimersByTimeAsync(501);
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(links.size).toBe(0);
  expect(callbacks[4]).not.toHaveBeenCalled();
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});

/** 通知可在原调用栈中挂断，随后不得继续创建播放器或启动已失败的采集。 */
test('视频采集失败通知内主动关闭，资源仅回收一次', async () => {
  const { pending, start, conference, sdk, callbacks, workers, captures, links } = openingCalls();
  callbacks[4] = vi.fn(() => sdk.closeMspPlayerAndDom(conference.cid));
  await start({ value: conference });
  const opening = workers[0]!.send({ type: 5, cid: conference.cid });
  await vi.advanceTimersByTimeAsync(0);
  pending.resolve(false);
  await opening;
  await vi.advanceTimersByTimeAsync(501);
  expect(callbacks[4]).toHaveBeenCalledOnce();
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(captures[0]!.start).not.toHaveBeenCalled();
  expect(links.size).toBe(0);
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});

/** 只有监控可自动重建。其它业务的收包线程异常必须本地收尾，不能留下开着的麦克风或二次发起业务。 */
test.each(['组呼', '会议', '视频点呼'] as const)('%s收包线程致命错误按实例关闭，旧错误不误关新通话', async (kind) => {
  const { value, group, conference, pending, read, open, start, links, callbacks, workers, postMessage } =
    openingCalls();
  const input = { 组呼: group, 会议: conference, 视频点呼: value }[kind];
  const notify = vi.fn();
  callbacks[4] = notify;
  await start({ value: input });
  const fail = workers[0]!.onerror!;
  fail(new Event('error'));
  expect(read('icpConnectingMedia.size')).toBe(0);
  expect(notify).toHaveBeenCalledOnce();
  const index = workers.length;
  pending.resolve(true);
  const { capture, player } = await open(input);
  const failOpen = workers[index]!.onerror!;
  failOpen(new Event('error'));
  expect(capture!.stop).toHaveBeenCalledOnce();
  if (player) expect(player.stop).toHaveBeenCalledOnce();
  expect(links.size).toBe(0);
  const next = await open(input);
  fail(new Event('error'));
  failOpen(new Event('error'));
  await vi.advanceTimersByTimeAsync(60001);
  expect(notify).toHaveBeenCalledTimes(2);
  expect(postMessage).not.toHaveBeenCalled();
  expect(links.get(input.cid)).toBe(next);
  expect(next.capture!.stop).not.toHaveBeenCalled();
  for (const thread of workers.slice(0, index * 2)) expect(thread.terminate).toHaveBeenCalledOnce();
});

/** 录制没有授权事件。用可控的本地等待模拟收包线程提前退出，再让原授权完成，不能重新开麦。 */
test.each(['组呼', '会议'] as const)('%s等待授权时收包线程退出，迟到的权限不启动采集', async (kind) => {
  const { start, group, conference, pending, workers, captures, links, callbacks, read, postMessage } = openingCalls();
  const input = kind === '组呼' ? group : conference;
  const callback = vi.fn();
  callbacks[4] = callback;
  await start({ value: input });
  const opening = workers[0]!.send({ type: 5, cid: input.cid });
  await vi.advanceTimersByTimeAsync(0);
  workers[0]!.onerror!(new Event('error'));
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  pending.resolve(true);
  await opening;
  await vi.advanceTimersByTimeAsync(60001);
  expect(callback).toHaveBeenCalledExactlyOnceWith({
    eventName: 'onMediaNotify',
    rsp: '-1',
    value: { cid: input.cid, desc: '媒体收包线程异常退出' },
  });
  expect(postMessage).not.toHaveBeenCalled();
  expect(read('icpConnectingMedia.size')).toBe(0);
  expect(links.size).toBe(0);
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(captures[0]!.start).not.toHaveBeenCalled();
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});

/** 1006 失败回调内可能立即放权或交给远端。最晚的 1011、1012 比刚失败的旧采集更能代表当前角色。 */
test.each(['放权', '远端讲话'])('组呼授权失败同步%s，不能登记已撤销的采集器', async (change) => {
  const { pending, group, sdk, workers, captures, open, callbacks } = openingCalls();
  callbacks[4] = vi.fn(() => {
    if (change === '放权') sdk.stopCaptureByCid_wrequst({ value: group.cid });
    else void sdk.hanndleData_1011({ ...group, speaker: 'remote', rsp: 1011 });
  });
  pending.resolve(false);
  const entry = await open(group);
  expect(callbacks[4]).toHaveBeenCalledOnce();
  expect(entry.capture).toBeNull();
  expect(Boolean(entry.player)).toBe(change === '远端讲话');
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(workers).toHaveLength(1);
});

/** 连续放权再抢权可能落在同一轮微任务里。旧采集不能复用，新角色可更新 SSRC，但编码沿用建链值。 */
test('组呼授权期间迅速重获话权，只使用最后一次指定的音源编号', async () => {
  const { pending, group, start, sdk, workers, captures, links, options, restfulRequest } = openingCalls();
  await start({ value: { ...group, ackReplyParam: {} } });
  const opening = workers[0]!.send({ type: 5, cid: group.cid });
  sdk.stopCaptureByCid_wrequst({ value: group.cid });
  await sdk.hanndleData_1011({ ...group, rsp: 1011, audio: 114, audio_ssrc: '0002' });
  await vi.advanceTimersByTimeAsync(0);
  expect(captures).toHaveLength(2);
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(captures[1]!.start).toHaveBeenCalledOnce();
  expect(options[1]).toMatchObject({ audioOutputFormat: 0, ssrcAudio: '0002' });
  expect(links.get(group.cid)?.capture).toBe(captures[1]);
  pending.resolve(true);
  await opening;
  expect(captures[0]!.start).not.toHaveBeenCalled();
  expect(workers).toHaveLength(1);
  expect(restfulRequest).toHaveBeenCalledOnce();
});

/** 主动停麦不一定马上归还采集器，2045 仍可复用。停止后的迟到编码回调不能向对端发送。 */
test.each([1006, 2007])('语音 %i 停麦后到达的旧音频不发送，恢复才允许上行', async (rsp) => {
  const { group, pending, sdk, open, workers, options } = openingCalls();
  pending.resolve(true);
  await open({ ...group, rsp });
  const sent = () => workers[0]!.postMessage.mock.calls.filter(([message]) => message.type === 111);
  const packet = new Uint8Array(172);
  options[0]!.onData(packet);
  expect(sent()).toHaveLength(1);
  sdk.stopCaptureByCid_wrequst({ value: group.cid });
  options[0]!.onData(packet);
  expect(sent()).toHaveLength(1);
  await sdk.hanndleData_2045({ cid: group.cid });
  options[0]!.onData(packet);
  expect(sent()).toHaveLength(2);
});

/** 旧麦正在工作，新一轮抢权仍在授权。放权必须先封住旧上行，临时采集器的 stop 可能重入或抛错。 */
test.each(['放权', '远端讲话'])('组呼%s时临时采集器停止异常，原麦克风仍被撤销且不能发送尾包', async (action) => {
  const { open, group, pending, sdk, init, captures, options, workers } = openingCalls();
  // 第一次开通立即成功，仅让第二只麦克风保持等待。
  init.mockReset().mockResolvedValueOnce(true).mockReturnValueOnce(pending.promise);
  await open(group);
  const switching = sdk.hanndleData_1011({ ...group, rsp: 1011, audio_ssrc: '0002' });
  const send = () => options[0]!.onData(new Uint8Array(172));
  const sent = () => workers[0]!.postMessage.mock.calls.filter(([message]) => message.type === 111);
  send();
  expect(sent()).toHaveLength(1);
  const failure = new Error('抢权采集撤销失败');
  captures[1]!.stop.mockImplementation(() => {
    send();
    throw failure;
  });
  if (action === '放权') expect(() => sdk.stopCaptureByCid_wrequst({ value: group.cid })).toThrow(failure);
  else await expect(sdk.hanndleData_1011({ ...group, rsp: 1011, speaker: 'remote' })).rejects.toBe(failure);
  pending.resolve(true);
  await switching;
  send();
  expect(sent()).toHaveLength(1);
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(captures[1]!.stop).toHaveBeenCalledOnce();
  expect(captures[1]!.start).not.toHaveBeenCalled();
  sdk.closeMspPlayerAndDom(group.cid);
});

/** 1011 已结束权限等待，真正交接还要执行旧采集器的 stop。该同步回调中的 1012 同样优先于旧的开麦。 */
test('本端组呼切换采集器时同步放权，不能在原调用栈再次启动已经停止的麦克风', async () => {
  const { open, group, pending, sdk, captures, options, workers } = openingCalls();
  pending.resolve(true);
  await open(group);
  captures[0]!.stop.mockImplementation(() => sdk.stopCaptureByCid_wrequst({ value: group.cid }));
  await sdk.hanndleData_1011({ ...group, rsp: 1011, audio_ssrc: '0002' });
  options[1]!.onData(new Uint8Array(172));
  expect(captures[1]!.stop).toHaveBeenCalledOnce();
  expect(captures[1]!.start).not.toHaveBeenCalled();
  expect(workers[0]!.postMessage.mock.calls.filter(([message]) => message.type === 111)).toHaveLength(0);
  sdk.closeMspPlayerAndDom(group.cid);
});

/** 新讲话人的播放器可能因设备不支持而构造失败。失败不能使已经失权的麦克风继续工作。 */
test('远端换人时播放器构造失败仍停掉原上行，下一次远端通知可以重用本路', async () => {
  const { open, group, pending, sdk, context, captures, options, workers, players } = openingCalls();
  pending.resolve(true);
  const entry = await open(group);
  const Player = context.MspPlayer;
  const failure = new Error('下行构造失败');
  context.MspPlayer = class {
    constructor() {
      options[0]!.onData(new Uint8Array(172));
      throw failure;
    }
  };
  const remote = { ...group, rsp: 1011, speaker: 'remote' };
  await expect(sdk.hanndleData_1011(remote)).rejects.toBe(failure);
  options[0]!.onData(new Uint8Array(172));
  expect(workers[0]!.postMessage.mock.calls.filter(([message]) => message.type === 111)).toHaveLength(0);
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(entry.capture).toBeNull();
  context.MspPlayer = Player;
  await sdk.hanndleData_1011(remote);
  expect(entry.player).toBe(players[0]);
  expect(workers).toHaveLength(1);
  sdk.closeMspPlayerAndDom(group.cid);
});

/** 抢权授权中的采集器还不在通话表里。其 stop 抛错也要给本路收包线程发停止并按时回收。 */
test('挂断时撤销未完成的 1011 失败也不会遗留收包线程', async () => {
  const { open, group, pending, sdk, links, workers, captures, players } = openingCalls();
  await open({ ...group, speaker: 'remote' });
  const switching = sdk.hanndleData_1011({ ...group, rsp: 1011 });
  const failure = new Error('临时采集器停止异常');
  captures[0]!.stop.mockImplementation(() => {
    throw failure;
  });
  expect(() => sdk.closeMspPlayerAndDom(group.cid)).toThrow(failure);
  pending.resolve(true);
  await switching;
  await vi.advanceTimersByTimeAsync(501);
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(captures[0]!.start).not.toHaveBeenCalled();
  expect(players[0]!.stop).toHaveBeenCalledOnce();
  expect(links.size).toBe(0);
  expect(workers[0]!.terminate).toHaveBeenCalledOnce();
});

/** 一路播放器的上级停止回调抛错不应留下其它路的麦克风，批次结束仍要抛回原异常。 */
test('一键关闭遇到播放器异常也完成其它业务的资源归还', async () => {
  const { open, group, pending, sdk, links, workers } = openingCalls();
  pending.resolve(true);
  const first = await open({ cid: 42 });
  const second = await open(group);
  const capture = second.capture!;
  const failure = new Error('测试播放器停止错误');
  first.player.stop.mockImplementation(() => {
    throw failure;
  });
  expect(() => sdk.stopAllRingingAndCloseConnections_wrequst()).toThrow(failure);
  await vi.advanceTimersByTimeAsync(501);
  expect(links.size).toBe(0);
  expect(capture.stop).toHaveBeenCalledOnce();
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});

/** 第一通的 stop 可以同步关闭并重开下一通，批量释放的旧快照没有权限挂断重开的连接。 */
test('一键关闭时前一路同步重开后一路，旧批次不能误关新握手', async () => {
  const { open, group, pending, sdk, start, workers, links, read } = openingCalls();
  pending.resolve(true);
  const first = await open({ cid: 42 });
  const old = await open(group);
  first.player.stop.mockImplementation(() => {
    sdk.closeMspPlayerAndDom(group.cid);
    void start({ value: { ...group, rsp: 2007 } });
  });
  sdk.stopAllRingingAndCloseConnections_wrequst();
  expect(read('icpConnectingMedia.size')).toBe(1);
  await workers.at(-1)!.send({ type: 5, cid: group.cid });
  await vi.advanceTimersByTimeAsync(501);
  expect(links.get(group.cid)?.connect).not.toBe(old.connect);
  expect(links.get(group.cid)?.capture?.start).toHaveBeenCalledOnce();
  expect(links.size).toBe(1);
  sdk.closeMspPlayerAndDom(group.cid);
  await vi.advanceTimersByTimeAsync(501);
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});
