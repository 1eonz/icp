/** 点呼、会议和共享监控的重复开通、迟到关闭及按实例回收。 */
import { afterEach, expect, test, vi } from 'vitest';
import { mediaPage, resetMediaPage } from './media-page';
afterEach(resetMediaPage);

/**
 * 现场窗口为 927×640，合成视频为 16:9。旧会议未指定窗口模式时保持比例。
 * 通过完整的 3003/3006 开通路径检查实际传给播放器和解码器的配置，不能改写信令对象或全局值。
 */
test.each([
  [3003, 8, undefined, 0],
  [3006, '8', undefined, 0],
  [3003, 8, '1', 1],
  [3006, 8, 1, 1],
  [3006, 8, '0', 0],
  [3003, 8, 0, 0],
  [3003, 4, undefined, 1],
  [3006, 1, undefined, 1],
  [3003, 4, 0, 0],
] as const)('操作 %i，业务 %s，窗口适配 %s，播放器使用 %i', async (rsp, callType, mode, expected) => {
  const { context, open, read, sdk, value } = mediaPage();
  context.cloudICP.config.videoResizeMode = '1';
  const windowInfos = Object.freeze({
    playerContainerID: 'box',
    ...(mode === undefined ? {} : { videoResizeMode: mode }),
  });
  await open({ rsp, call: { callType }, callStatusMgr: { VIDEO: 1, MONITOR: 4, VIDEOCONF: 8 }, windowInfos });
  expect(read('_mediaWssMap.get(42).connect.mspPlayConfig.videoResizeMode')).toBe(expected);
  expect(context.cloudICP.config.videoResizeMode).toBe('1');
  sdk.closeMspPlayerAndDom(value.cid);
});

/** 同号已经建了收包线程但还没收到 open 时，正式表里没有它。旧的重试不得挤掉这条新连接。 */
test('监控重试遇到尚未挂载的新通话时取消，建链结束和停止后不保留等待记录', async () => {
  const { read, start, value, workers, links, sdk } = mediaPage();
  await start({ value });
  const previous = {
    cid: value.cid,
    monitorRequest: { to: 'virtual' },
    startParam: value,
    busnessType: 'audioAndVideo',
    hanndleData: sdk.hanndleData_3003_3006,
  };
  const outcome = read('rebuildMonitorMedia')(previous, { maxRetries: 1, delayMs: 2000 }, vi.fn());
  expect(workers).toHaveLength(2);
  expect(await outcome).toBe('cancel');
  await workers[0]!.send({ type: 5, cid: value.cid });
  expect(links.get(value.cid)!.connect.rtpHandleWorker).toBe(workers[0]);
  expect(read('icpConnectingMedia.size')).toBe(0);
  sdk.closeMspPlayerAndDom(value.cid);
  await start({ value });
  await workers[2]!.send({ type: 7, data: { cid: value.cid, code: 1000 } });
  expect(read('icpConnectingMedia.size')).toBe(0);
});

test('16 路反复收到相同 3003 后仍只有一套资源，关闭后全部归还', async () => {
  const { open, sdk, workers, links, players, captures, read } = mediaPage();
  for (let cid = 1; cid <= 16; cid++) {
    const first = await open({ cid });
    await open({ cid });
    expect(links.get(cid)).toBe(first);
  }
  expect(workers).toHaveLength(32);
  expect(read('g_hardwareDecodeSessionCount')).toBe(16);
  for (const cid of links.keys()) sdk.closeMspPlayerAndDom(cid);
  await vi.advanceTimersByTimeAsync(500);
  expect(links.size).toBe(0);
  expect(read('g_hardwareDecodeSessionCount')).toBe(0);
  for (const resource of [...players, ...captures]) expect(resource.stop).toHaveBeenCalledOnce();
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});

/**
 * 16 个窗口满占时，仅第 16 窗反复切换业务。用固定时钟验证会话隔离和资源所有权。
 * 线程与设备均为替身，不申请真实解码器，也不据此评价 16 路逐路收包的帧率和内存。
 */
test('保留 15 路监控，第 16 窗同号交替监控、视频电话和会议 24 轮，迟到帧只回原线程', async () => {
  const { open, sdk, workers, links, players, captures, read } = mediaPage();
  const fixed = new Map<number, Awaited<ReturnType<typeof open>>>();
  const rounds = 24;
  const slot = 16;
  const callStatusMgr = { VIDEO: 1, MONITOR: 4, VIDEOCONF: 8 };
  for (let cid = 1; cid < slot; cid++) {
    const windowInfos = { playerContainerID: 'monitor-' + cid };
    fixed.set(cid, await open({ cid, windowInfos, callStatusMgr, call: { callType: callStatusMgr.MONITOR } }));
  }
  // 2×2 I420 含 4 个亮度和各 1 个色度样本。仅检查交付对象和原序号，不保留业务画面。
  const frame = (seq: number) => ({ type: 112, seq, data: new Uint8Array(6), size: 6, width: 2, height: 2 });
  for (let round = 1; round <= rounds; round++) {
    let previous: (typeof workers)[number] | undefined;
    for (const callType of [callStatusMgr.MONITOR, callStatusMgr.VIDEO, callStatusMgr.VIDEOCONF]) {
      const request = {
        cid: slot,
        rsp: callType === callStatusMgr.VIDEOCONF ? 3006 : 3003,
        call: { callType },
        callStatusMgr,
        windowInfos: { playerContainerID: 'changing' },
      };
      const current = await open(request);
      expect(await open(request)).toBe(current);
      expect(links.size).toBe(16);
      expect(read('g_hardwareDecodeSessionCount')).toBe(16);
      if (previous) {
        // 已交接而未退出的旧线程仍可送来最后一帧，既不能进新播放器，也不能占用新线程的序号。
        await previous.send(frame(round));
        expect(previous.postMessage).toHaveBeenCalledWith({ type: 130, seq: round });
        expect(current.player.handleYUVData).not.toHaveBeenCalled();
      }
      previous = current.connect.videoDecodeWorker;
      await previous.send(frame(round));
      expect(current.player.handleYUVData).toHaveBeenCalledOnce();
    }
    sdk.closeMspPlayerAndDom(slot);
    await vi.advanceTimersByTimeAsync(500);
    expect(read('icpConnectingMedia.size')).toBe(0);
    expect(read('g_hardwareDecodeSessionCount')).toBe(15);
    expect(links.size).toBe(15);
    for (const [cid, entry] of fixed) {
      expect(links.get(cid)).toBe(entry);
      await entry.connect.videoDecodeWorker.send(frame(round));
      expect(entry.player.handleYUVData).toHaveBeenCalledTimes(round);
    }
  }
  for (const cid of fixed.keys()) sdk.closeMspPlayerAndDom(cid);
  await vi.advanceTimersByTimeAsync(500);
  expect(links.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  expect(read('g_hardwareDecodeSessionCount')).toBe(0);
  expect(players).toHaveLength(15 + rounds * 3);
  expect(captures).toHaveLength(rounds * 2);
  expect(workers).toHaveLength(players.length * 2);
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
  for (const resource of [...players, ...captures]) expect(resource.stop).toHaveBeenCalledOnce();
});

/**
 * 挂载返回后、零延时登记任务执行前也可能收到会议切换通知。模拟浏览器拒绝为新路创建消息端口，
 * 此时新建的两只线程须退出，旧路仍能接收画面。对照登记任务已结束的同一操作，结果必须一致。
 */
test.each([false, true])('新路创建端口失败时仍保留旧路，登记等待表已退出 %s', async (settled) => {
  const { start, value, workers, links, context, sdk, read } = mediaPage();
  await start({ value });
  await workers[0]!.send({ type: 5, cid: value.cid });
  if (settled) await vi.advanceTimersByTimeAsync(0);
  const first = links.get(value.cid)!;
  const original = context.MessageChannel;
  context.MessageChannel = class {
    constructor() {
      throw new Error('模拟端口创建失败');
    }
  };
  await expect(start({ value: { ...value, video_ssrc: 2 } })).rejects.toThrow('模拟端口创建失败');
  context.MessageChannel = original;
  await vi.advanceTimersByTimeAsync(500);
  expect(links.get(value.cid)).toBe(first);
  expect(first.player.stop).not.toHaveBeenCalled();
  expect(first.capture!.stop).not.toHaveBeenCalled();
  expect(read('g_hardwareDecodeSessionCount')).toBe(1);
  expect(workers).toHaveLength(4);
  for (const worker of workers.slice(2)) expect(worker.terminate).toHaveBeenCalledOnce();
  await workers[1]!.send({ type: 112, seq: 8, data: new Uint8Array(6), size: 6, width: 2, height: 2 });
  expect(first.player.handleYUVData).toHaveBeenCalledOnce();
  sdk.closeMspPlayerAndDom(value.cid);
  await vi.advanceTimersByTimeAsync(500);
  expect(links.size).toBe(0);
  expect(read('g_hardwareDecodeSessionCount')).toBe(0);
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});

test('会议改变媒体源时按旧连接回收，保留开通应答，字符串 cid 和迟到 close 相互隔离', async () => {
  const { open, links, restfulRequest, read } = mediaPage();
  const first = await open();
  const other = await open({ cid: '42' });
  const second = await open({ rsp: 3006, call: { callType: 2 }, video_ssrc: '17', ackReplyParam: {} });
  expect(restfulRequest).toHaveBeenCalledExactlyOnceWith({ cid: 42, ackflag: true, callback: expect.any(Function) });
  expect(first.player).toBeNull();
  expect(first.connect.closedByRelease).toBe(true);
  first.connect.onclose({ cid: 42, code: 1006 });
  expect(links.get(42)).toBe(second);
  expect(links.get('42')).toBe(other);
  expect(second.player.stop).not.toHaveBeenCalled();
  expect(read('g_hardwareDecodeSessionCount')).toBe(2);
});

/** 相同参数携带应答仍要新建连接。只在本代首次收到 open 时投递一次原对象，不能复用旧回执。 */
test('刚挂载即收到同源带应答的开通，旧回调和重复打开均不重复回执', async () => {
  const { start, value, workers, links, restfulRequest, players, captures, sdk, read } = mediaPage();
  const request = { ...value, video_ssrc: '17' };
  await start({ value: request });
  await workers[0]!.send({ type: 5, cid: value.cid });
  const first = links.get(value.cid)!;
  const ackReplyParam = {};
  await start({ value: { ...request, ackReplyParam } });
  expect(restfulRequest).not.toHaveBeenCalled();
  expect(players[0]!.stop).toHaveBeenCalledOnce();
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(workers).toHaveLength(4);
  first.connect.onclose({ cid: value.cid, code: 1006 });
  for (let i = 0; i < 2; i++) await workers[2]!.send({ type: 5, cid: value.cid });
  await vi.advanceTimersByTimeAsync(500);
  expect(restfulRequest).toHaveBeenCalledExactlyOnceWith({ cid: 42, ackflag: true, callback: expect.any(Function) });
  expect(restfulRequest.mock.calls[0]![0]).toBe(ackReplyParam);
  expect(links.get(value.cid)!.connect.rtpHandleWorker).toBe(workers[2]);
  expect(read('g_hardwareDecodeSessionCount')).toBe(1);
  sdk.closeMspPlayerAndDom(value.cid);
  await vi.advanceTimersByTimeAsync(500);
  expect(read('g_hardwareDecodeSessionCount')).toBe(0);
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});

test('共享监控退出首窗后，同号重复事件不会覆盖余下窗口的连接索引', async () => {
  const { open, links, context, sdk, workers } = mediaPage();
  const one = await open({ call: { callType: 4 } });
  const player = new context.MspPlayer();
  one.connect.videoPlayers.push(player);
  links.set(43, { connect: one.connect, player, monitorRepeatsCid: 42 });
  sdk.closeMspPlayerAndDom(42);
  await open({ call: { callType: 4 } });
  expect(links.get(42)).toBe(one);
  expect(workers).toHaveLength(2);
  sdk.closeMspPlayerAndDom(43);
  expect(player.stop).toHaveBeenCalledOnce();
  expect(links.size).toBe(0);
});

/** 退出从窗不是主窗挂断。随后主窗收到重复的 3003，不能因为共用过连接就重新申请一对线程。 */
test('共享监控只关从窗后，主窗仍复用原连接', async () => {
  const { open, links, context, sdk, workers } = mediaPage();
  const first = await open({ call: { callType: 4 } });
  const player = new context.MspPlayer();
  first.connect.videoPlayers.push(player);
  links.set(43, { connect: first.connect, player, monitorRepeatsCid: 42 });
  sdk.closeMspPlayerAndDom(43);
  expect(player.stop).toHaveBeenCalledOnce();
  expect(await open({ call: { callType: 4 } })).toBe(first);
  expect(workers).toHaveLength(2);
  sdk.closeMspPlayerAndDom(42);
  expect(links.size).toBe(0);
});

/** 显式挂断不能因同号重新申请端口失败而撤销。旧路、半建的新路和所有等待任务均需退出。 */
test('主动挂断紧接同号重开失败，旧路照常退出', async () => {
  const { start, value, workers, links, context, sdk, read, players, captures } = mediaPage();
  await start({ value });
  await workers[0]!.send({ type: 5, cid: value.cid });
  sdk.closeMspPlayerAndDom(value.cid);
  const original = context.MessageChannel;
  context.MessageChannel = class {
    constructor() {
      throw new Error('重开申请端口失败');
    }
  };
  await expect(start({ value })).rejects.toThrow('重开申请端口失败');
  context.MessageChannel = original;
  await vi.advanceTimersByTimeAsync(500);
  expect(links.size).toBe(0);
  expect(read('icpConnectingMedia.size')).toBe(0);
  expect(read('g_hardwareDecodeSessionCount')).toBe(0);
  expect(workers).toHaveLength(4);
  for (const resource of [...players, ...captures]) expect(resource.stop).toHaveBeenCalledOnce();
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

/** 前两种时序仍有待退的登记任务。先挂断再同号重开与换源一样，都要让最后发起的第三代生效。 */
test.each(['刚挂载', '已请求挂断', '登记已结束'])(
  '换代时旧 stop 同步启动第三代，第二代不能抢占登记 %s',
  async (phase) => {
    const { open, links, start, value, workers, captures, sdk, read } = mediaPage();
    await start({ value });
    await workers[0]!.send({ type: 5, cid: value.cid });
    const first = links.get(value.cid)!;
    if (phase === '登记已结束') await vi.advanceTimersByTimeAsync(0);
    if (phase === '已请求挂断') sdk.closeMspPlayerAndDom(value.cid);
    first.player.stop.mockImplementationOnce(() => {
      void start({ value: { ...value, video_ssrc: 3 } });
    });
    await open({ video_ssrc: 2 });
    expect(workers).toHaveLength(6);
    await workers[4]!.send({ type: 5, cid: 42 });
    await vi.advanceTimersByTimeAsync(500);
    expect(links.get(42)!.connect.rtpHandleWorker).toBe(workers[4]);
    expect(read('_mediaWssMap.get(42).connect.startParam.video_ssrc')).toBe(3);
    expect(captures).toHaveLength(2);
    expect(workers.slice(0, 4).every((w) => w.terminate.mock.calls.length === 1)).toBe(true);
  },
);

test('播放器构造返回错误对象时释放已申请资源，不登记或尝试挂载错误', async () => {
  const { context, open, links, captures, workers } = mediaPage();
  context.MspPlayer = class {
    constructor() {
      return new Error('无效容器');
    }
  };
  await open();
  await vi.advanceTimersByTimeAsync(500);
  expect(links.size).toBe(0);
  expect(captures[0]!.stop).toHaveBeenCalledOnce();
  expect(workers.every((w) => w.terminate.mock.calls.length === 1)).toBe(true);
});
