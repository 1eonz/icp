/**
 * 旧上级只记首次接通的 cid。用组合版真实页端、稳定容器和受控时间检查恢复、取消与释放。
 * 仅替换网络、共享线程、播放器及设备边界，不能由此推断真实 BDC 是否接受原 SSRC 重新建链。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { mediaPage, resetMediaPage } from './media-page';

afterEach(resetMediaPage);

/** 明确关闭自动重建也应回收失去收包线程的监控。此处只允许页端失败通知，不能补发信令。 */
test('关闭重连后收包线程异常只在本地退出并通知一次', async () => {
  const { request, context, open, workers, callbacks, release, drained, postMessage } = monitorWall();
  context.cloudICP.config.monitorAutoReconnect = false;
  const notify = vi.fn();
  callbacks[4] = notify;
  const { player } = await open(request('0011'));
  const fail = workers[0]!.onerror!;
  fail(new Event('error'));
  fail(new Event('error'));
  // 持续订阅由上级持有，drained 只检查内部单次回调是否泄漏。
  expect(callbacks[4]).toBe(notify);
  delete callbacks[4];
  await drained();
  expect(player.stop).toHaveBeenCalledOnce();
  expect(notify).toHaveBeenCalledOnce();
  expect(postMessage).not.toHaveBeenCalled();
  expect(release).not.toHaveBeenCalled();
});

type Cid = string | number;

/** 一次创建一张空墙。容器对象固定，测试可单独更换节点，模拟上级复用槽位。 */
function monitorWall() {
  const env = mediaPage();
  const { context, value, workers, links, sdk, read } = env;
  const containers = new Map<string, object>();
  const allCalls: Record<Cid, { callState: number | string }> = {};
  const release = vi.fn(({ callback }: { cid: Cid; callback: (reply: object) => void }) => callback({ rsp: '0' }));
  const monitorVideo = vi.fn();
  context.cloudICP.dispatch.video = { release, monitorVideo };
  context.cloudICP.util.callStatusMgr = { allCalls };
  context.document.getElementById = (id: string) => containers.get(id) ?? null;

  /** 摄像头号码允许相同。媒体表按 cid 严格区分，不能按被叫或字符串化的 cid 复用重试次数。 */
  function request(cid: Cid, callee = 'virtual') {
    const playerContainerID = 'screen-' + typeof cid + '-' + cid;
    if (!containers.has(playerContainerID)) containers.set(playerContainerID, {});
    allCalls[cid] = { callState: '2' };
    return {
      ...value,
      cid,
      callee,
      call: { callType: 4 },
      callStatusMgr: { VIDEO: 1, MONITOR: 4, VIDEOCONF: 8 },
      video_ssrc: '0001',
      audio_ssrc: 0,
      windowInfos: { playerContainerID, fmt: 0, mute: false },
    };
  }

  /** 仅从新线程的 open 和一次有效的 2×2 I420 绘制确认恢复，不能用“发起了重试”代替成功。 */
  async function show(cid: Cid, first = workers.length - 2) {
    await workers[first]!.send({ type: 5, cid });
    await vi.advanceTimersByTimeAsync(0);
    await workers[first + 1]!.send({ type: 112, seq: 1, data: new Uint8Array(6), size: 6, width: 2, height: 2 });
    await vi.advanceTimersByTimeAsync(0);
    const entry = links.get(cid)!;
    expect(entry.player.handleYUVData).toHaveBeenCalledOnce();
    expect(entry.connect.rtpHandleWorker).toBe(workers[first]);
    return entry;
  }

  /** 触发本路的真实关闭入口，按旧约定等待 1 秒再读取当前呼叫记录。 */
  async function interrupt(cid: Cid) {
    links.get(cid)!.connect.onclose({ cid, code: 1006 });
    await vi.advanceTimersByTimeAsync(1000);
  }

  /** 先等停止确认超时，保证没有剩余任务，再推进到超过全部重试窗口，防止延迟复活。 */
  async function drained() {
    await vi.advanceTimersByTimeAsync(501);
    expect(vi.getTimerCount()).toBe(0);
    const total = workers.length;
    await vi.advanceTimersByTimeAsync(120000);
    expect(workers).toHaveLength(total);
    expect(links.size).toBe(0);
    expect(read('icpMediaRecoveries.size')).toBe(0);
    expect(read('icpConnectingMedia.size')).toBe(0);
    expect(read('g_hardwareDecodeSessionCount')).toBe(0);
    expect(Object.keys(env.callbacks)).toEqual([]);
    for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
    expect(monitorVideo).not.toHaveBeenCalled();
  }

  return { ...env, request, show, interrupt, drained, release, monitorVideo, containers, allCalls, sdk };
}

/**
 * 恢复时复用首次 STARTMEDIA 的全部字段。不能根据旧监控摘要重组请求，否则新上级传入的
 * 窗口模式、宽高、显式假值和原类型 SSRC 会丢失，甚至触发另一次平台监控呼叫。
 */
test('监控异常断开后用完整的原参数和原处理器重建，不再发起平台监控', async () => {
  const { request, open, interrupt, sdk, show, drained, release, monitorVideo } = monitorWall();
  const cid = '0071';
  const initial = request(cid);
  const windowInfos = { ...initial.windowInfos, mode: 0, width: 1280, height: 720, confirm: null, camera: false };
  const start = vi.spyOn(sdk, 'buildWebsocketCon');
  // 预期对象不交给 SDK，避免原地删字段后断言只比较同一个引用。
  await open({ ...initial, windowInfos: { ...windowInfos } });
  const [original, type, handler] = start.mock.calls[0]!;
  await interrupt(cid);
  expect(start).toHaveBeenCalledTimes(2);
  const [restored, restoredType, restoredHandler] = start.mock.calls[1]!;
  expect(restored).toBe(original);
  expect(restored).toMatchObject({ cid, windowInfos, audio_ssrc: 0, video_ssrc: '0001' });
  expect(restoredType).toBe(type);
  expect(restoredHandler).toBe(handler);
  await show(cid);
  expect(release).not.toHaveBeenCalled();
  expect(monitorVideo).not.toHaveBeenCalled();
  sdk.closeMspPlayerAndDom(cid);
  await drained();
});

/** 指南中的 2、4、8 秒都相对上一次失败计时。只打开 WebSocket、没有首画时仍应等满 15 秒。 */
test('notify 独占监控三次未出图仅报告原窗口一次，通知时任务已清空且未向平台释放', async () => {
  const { request, open, workers, context, callbacks, release, sdk, read, drained } = monitorWall();
  context.cloudICP.config.monitorReconnectPolicy = 'notify';
  const cid = '0007';
  const initial = request(cid);
  const windowInfos = { ...initial.windowInfos, mode: 0, width: 1280, height: 720 };
  const start = vi.spyOn(sdk, 'buildWebsocketCon');
  const notify = vi.fn(() => read('icpMediaRecoveries.size'));
  callbacks[4] = notify;
  const first = await open({ ...initial, windowInfos });
  first.connect.onclose({ cid, code: 1006 });
  for (const [index, delayMs] of [2000, 4000, 8000].entries()) {
    await vi.advanceTimersByTimeAsync(delayMs - 1);
    expect(start).toHaveBeenCalledTimes(index + 1);
    await vi.advanceTimersByTimeAsync(1);
    expect(start).toHaveBeenCalledTimes(index + 2);
    expect(start.mock.calls[index + 1]![0]).toBe(start.mock.calls[0]![0]);
    await workers.at(-2)!.send({ type: 5, cid });
    await vi.advanceTimersByTimeAsync(14999);
    expect(notify).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
  }
  expect(notify).toHaveBeenCalledExactlyOnceWith({
    eventName: 'onMediaNotify',
    rsp: '-1',
    value: { cid, playerContainerID: windowInfos.playerContainerID, desc: '监控媒体连接恢复失败' },
  });
  expect(notify.mock.results[0]!.value).toBe(0);
  delete callbacks[4];
  await drained();
  expect(release).not.toHaveBeenCalled();
});

/** 首帧已交付、主动关闭和同号重新开通都应撤销旧等待。共享线程记录消失后也不能再建媒体。 */
test.each(['首画恢复', '主动关闭', '同号开通', '平台已结束'])('notify 第二档退避期间%s不再交付失败', async (phase) => {
  const { request, open, workers, show, context, callbacks, release, sdk, allCalls, drained } = monitorWall();
  context.cloudICP.config.monitorReconnectPolicy = 'notify';
  const notify = vi.fn();
  callbacks[4] = notify;
  const cid = 0;
  const first = await open(request(cid));
  first.connect.onclose({ cid, code: 1006 });
  await vi.advanceTimersByTimeAsync(2000);
  await workers[2]!.send({ type: 7, data: { cid, code: 1006 } });
  await vi.advanceTimersByTimeAsync(3999);
  expect(workers).toHaveLength(4);
  if (phase === '主动关闭') sdk.closeMspPlayerAndDom(cid);
  if (phase === '同号开通') await open(request(cid));
  if (phase === '平台已结束') delete allCalls[cid];
  await vi.advanceTimersByTimeAsync(1);
  if (phase === '首画恢复') await show(cid);
  const active = phase === '同号开通' || phase === '首画恢复';
  expect(workers).toHaveLength(active ? 6 : 4);
  if (active) sdk.closeMspPlayerAndDom(cid);
  delete callbacks[4];
  await drained();
  expect(notify).not.toHaveBeenCalled();
  expect(release).not.toHaveBeenCalled();
});

/** 初次握手尚未成功的监控仍按既有 1 秒查询，不使用新版中断通知时序。 */
test('notify 不改首次握手失败时的原号重试', async () => {
  const { request, start, workers, context, show, sdk, drained, release } = monitorWall();
  context.cloudICP.config.monitorReconnectPolicy = 'notify';
  const cid = 92;
  await start({ value: request(cid) });
  await workers[0]!.send({ type: 7, data: { cid, code: 1006 } });
  await vi.advanceTimersByTimeAsync(1000);
  expect(workers).toHaveLength(4);
  await show(cid);
  sdk.closeMspPlayerAndDom(cid);
  await drained();
  expect(release).not.toHaveBeenCalled();
});

/** 默认 3 次均失败时，只允许原编号在旧业务接口结束一次，不能让上级留下看不到的新监控。 */
test('16 路中一路三次重建均失败只释放原 cid，另外 15 路继续出图和正常关闭', async () => {
  const { request, open, links, workers, interrupt, release, monitorVideo, sdk, drained } = monitorWall();
  const fixed = new Map<number, Awaited<ReturnType<typeof open>>>();
  for (let cid = 1; cid < 16; cid++) fixed.set(cid, await open(request(cid)));
  const cid = '0016';
  await open(request(cid));
  await interrupt(cid);
  for (let attempt = 1; attempt <= 3; attempt++) {
    expect(workers).toHaveLength(32 + 2 * attempt);
    await workers.at(-2)!.send({ type: 7, data: { cid, code: 1006 } });
    await vi.advanceTimersByTimeAsync(1999);
    expect(workers).toHaveLength(32 + 2 * attempt);
    await vi.advanceTimersByTimeAsync(1);
  }
  expect(release).toHaveBeenCalledExactlyOnceWith({ cid, callback: expect.any(Function) });
  expect(monitorVideo).not.toHaveBeenCalled();
  expect(links.size).toBe(15);
  for (const [id, original] of fixed) {
    expect(links.get(id)).toBe(original);
    await original.connect.videoDecodeWorker.send({
      type: 112,
      seq: id,
      data: new Uint8Array(6),
      size: 6,
      width: 2,
      height: 2,
    });
    expect(original.player.handleYUVData).toHaveBeenCalledOnce();
    sdk.closeMspPlayerAndDom(id);
  }
  await drained();
});

/** 重建中尚未出图仍按原计时器判断。出图后的呼叫表查询可以持续数秒，此时解码耗尽也必须可见。 */
test.each([false, true])('监控重建已出首帧 %s，解码失败区分重试与已交付的画面', async (shown) => {
  const { request, open, workers, interrupt, callbacks, sdk, links, context, release } = monitorWall();
  const cid = '008';
  const notify = vi.fn();
  callbacks[4] = notify;
  await open(request(cid));
  await interrupt(cid);
  await workers[2]!.send({ type: 5, cid });
  await vi.advanceTimersByTimeAsync(0);
  // 首画后故意推迟呼叫表查询，检验等待上级回包时解码器失败不会被当成尚未出图。
  context.cloudICP.util.callStatusMgr = {};
  if (shown) {
    await workers[3]!.send({ type: 112, seq: 1, data: new Uint8Array(6), size: 6, width: 2, height: 2 });
    await vi.advanceTimersByTimeAsync(0);
  }
  const current = links.get(cid)!;
  expect(current.connect.mediaRebuildProbe).toBeTruthy();
  await current.connect.videoDecodeWorker.send({ type: 133, cid });
  await current.connect.videoDecodeWorker.send({ type: 133, cid });
  expect(notify).toHaveBeenCalledTimes(shown ? 1 : 0);
  expect(release).not.toHaveBeenCalled();
  expect(links.get(cid)).toBe(current);
  sdk.closeMspPlayerAndDom(cid);
  await vi.advanceTimersByTimeAsync(60000);
  expect(release).not.toHaveBeenCalled();
  expect(links.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

/** 开通后异常与开通前握手失败都已收到 3003。只要共享线程确认仍在通话，就使用原 SSRC 和 cid。 */
const interruptedPhases = ['已开通', '握手失败', '收包脚本加载失败', '收包线程运行异常'];
test.each(interruptedPhases)('同号媒体恢复后上级仍按初始编号关闭，断在%s', async (phase) => {
  const { request, start, workers, show, release, sdk, drained, links } = monitorWall();
  const cid = '0007';
  const param = request(cid);
  await start({ value: param });
  const rtp = workers[0]!;
  if (phase === '已开通' || phase === '收包线程运行异常') await show(cid);
  if (phase === '收包脚本加载失败' || phase === '收包线程运行异常') {
    // 脚本加载失败或运行异常后线程已无法服务。此时可能收不到套接字 close，不能一直占着旧播放器。
    const fatal = new Event('error', { cancelable: true });
    rtp.onerror!(fatal);
    expect(fatal.defaultPrevented).toBe(true);
  } else {
    await rtp.send({ type: 8, data: { cid } });
    await rtp.send({ type: 7, data: { cid, code: 1006 } });
  }
  await vi.advanceTimersByTimeAsync(999);
  expect(workers).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(workers).toHaveLength(4);
  const first = rtp.postMessage.mock.calls.find(([message]) => message.type === 4)![0];
  expect(workers[2]!.postMessage).toHaveBeenCalledWith(first);
  const recovered = await show(cid);
  expect([...links.keys()]).toEqual([cid]);
  expect(recovered.connect.mediaRebuildProbe).toBeNull();
  sdk.closeMspPlayerAndDom(cid);
  await drained();
  expect(release).not.toHaveBeenCalled();
});

/** 旧线程出错与挂断可能进入同一轮事件循环。同号新开的通话不得因旧回调到达而被关闭或重复恢复。 */
test.each(['挂断前', '挂断后'])('收包线程异常发生在%s，同号重开后旧消息失效', async (phase) => {
  const { request, open, links, workers, sdk, drained, release } = monitorWall();
  const cid = '0019';
  // 表项退出时会清空 player。提前保留桩才能直接数这个播放器的停止次数。
  const { player: firstPlayer } = await open(request(cid));
  const fail = workers[0]!.onerror!;
  const close = workers[0]!.onmessage;
  if (phase === '挂断前') fail(new Event('error', { cancelable: true }));
  sdk.closeMspPlayerAndDom(cid);
  const next = await open(request(cid));
  // 持有原函数模拟浏览器已经排入的事件，不能用新线程的属性替代。
  fail(new Event('error', { cancelable: true }));
  await close({ data: { type: 7, data: { cid, code: 1006 } }, target: workers[0]! });
  await vi.advanceTimersByTimeAsync(15000);
  expect(firstPlayer.stop).toHaveBeenCalledOnce();
  expect(links.get(cid)).toBe(next);
  expect(next.player.stop).not.toHaveBeenCalled();
  expect(workers).toHaveLength(4);
  sdk.closeMspPlayerAndDom(cid);
  await drained();
  expect(release).not.toHaveBeenCalled();
});

/** 取消发生在不同的异步窗口，故意保留“平台仍在通话”的旧记录，验证本地停止具有优先权。 */
test.each(['首次握手', '错误后关闭前', '延迟查询', '查询中', '重建握手', '重试间隔', '首画前', '首画复查'])(
  '上级在%s关闭原号，立即取消尚未登记的连接、计时和查询',
  async (phase) => {
    const { request, start, show, workers, links, sdk, context, release, callbacks, drained } = monitorWall();
    const cid = 7;
    await start({ value: request(cid) });
    const rtp = workers[0]!;
    if (phase !== '首次握手') {
      const first = await show(cid);
      if (phase === '错误后关闭前') await rtp.send({ type: 8, data: { cid } });
      else first.connect.onclose({ cid, code: 1006 });
      if (phase === '查询中') delete context.cloudICP.util.callStatusMgr;
      if (phase !== '延迟查询' && phase !== '错误后关闭前') await vi.advanceTimersByTimeAsync(1000);
      if (phase === '重试间隔') await workers[2]!.send({ type: 7, data: { cid, code: 1006 } });
      if (phase === '首画前') await workers[2]!.send({ type: 5, cid });
      if (phase === '首画复查') {
        delete context.cloudICP.util.callStatusMgr;
        await show(cid);
      }
    }
    const pending = Object.values(callbacks);
    expect(pending).toHaveLength(Number(phase === '查询中' || phase === '首画复查'));
    sdk.closeMspPlayerAndDom(cid);
    if (phase === '错误后关闭前') await rtp.send({ type: 7, data: { cid, code: 1006 } });
    for (const reply of pending) reply({ data: { 7: { callState: 2 } } });
    await drained();
    expect(links.size).toBe(0);
    expect(release).not.toHaveBeenCalled();
  },
);

/** 本路 15 秒首画上限、两次间隔和总次数取旧配置。平台已经挂断时不应再多请求一次释放。 */
test.each([true, false])('出图超时后确认原号是否仍在通话，通话中 %s', async (active) => {
  const { request, open, interrupt, context, workers, allCalls, release, drained } = monitorWall();
  context.cloudICP.config.monitorReconnectMaxRetries = 2;
  context.cloudICP.config.monitorReconnectDelayMs = 600;
  const cid = 0;
  await open(request(cid));
  await interrupt(cid);
  await workers[2]!.send({ type: 5, cid });
  await vi.advanceTimersByTimeAsync(15599);
  expect(workers).toHaveLength(4);
  await vi.advanceTimersByTimeAsync(1);
  expect(workers).toHaveLength(6);
  if (!active) delete allCalls[cid];
  await vi.advanceTimersByTimeAsync(14999);
  expect(release).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(release).toHaveBeenCalledTimes(Number(active));
  await drained();
});

/** 已经重建成功的连接继承连续失败记录，同一台设备的另一路及同号新业务有各自的预算。 */
test('按连接累计短时重建，稳定一分钟重置，数字和字符串编号互不覆盖', async () => {
  const { request, open, interrupt, context, show, links, sdk, release, drained } = monitorWall();
  context.cloudICP.config.monitorReconnectMaxRetries = 1;
  await open(request(7));
  await open(request('7'));
  for (const cid of [7, '7']) {
    await interrupt(cid);
    await show(cid);
  }
  await interrupt(7);
  expect(release).toHaveBeenCalledExactlyOnceWith({ cid: 7, callback: expect.any(Function) });
  expect(links.has('7')).toBe(true);
  await open(request(7));
  await interrupt(7);
  await show(7);
  await vi.advanceTimersByTimeAsync(60001);
  await interrupt('7');
  await show('7');
  sdk.closeMspPlayerAndDom(7);
  sdk.closeMspPlayerAndDom('7');
  await drained();
  expect(release).toHaveBeenCalledOnce();
});

/** 旧状态尚未返回时平台重新开通或宿主重新分配容器，旧尝试不能拿另一通话的资源。 */
test.each(['同号重开', '容器换代', '退出页面', '一键关闭'])(
  '%s撤销旧恢复，延迟回包不得重占已交出去的窗口',
  async (phase) => {
    const { request, open, interrupt, context, callbacks, workers, sdk, release, drained, containers } = monitorWall();
    const cid = 19;
    const param = request(cid);
    await open(param);
    delete context.cloudICP.util.callStatusMgr;
    await interrupt(cid);
    const [reply] = Object.values(callbacks);
    expect(reply).toBeTypeOf('function');
    if (phase === '同号重开') await open({ ...param, video_ssrc: '0002' });
    if (phase === '容器换代') containers.set(param.windowInfos.playerContainerID, {});
    if (phase === '退出页面') {
      for (const [type, handle] of context.addEventListener.mock.calls) if (type === 'pagehide') handle();
    }
    if (phase === '一键关闭') sdk.stopAllRingingAndCloseConnections_wrequst();
    if (phase !== '容器换代') expect(Object.keys(callbacks)).toEqual([]);
    reply!({ data: { 19: { callState: 2 } } });
    await vi.advanceTimersByTimeAsync(0);
    expect(workers).toHaveLength(phase === '同号重开' ? 4 : 2);
    if (phase === '同号重开') sdk.closeMspPlayerAndDom(cid);
    await drained();
    // 不再使用的容器若仍有原业务需要结束，只能通知平台释放它的原编号。
    expect(release).toHaveBeenCalledTimes(Number(phase === '容器换代'));
  },
);

/** 关闭自动恢复或设置零次时仍按已开通连接的原行为结束。共享读者不能只重建其中一个窗口。 */
test.each(['配置关闭', '次数为零', '共享窗口'])('%s时不尝试重拨或单窗覆盖其它窗口', async (phase) => {
  const { request, open, context, links, interrupt, release, workers, drained } = monitorWall();
  if (phase === '配置关闭') context.cloudICP.config.monitorAutoReconnect = false;
  if (phase === '次数为零') context.cloudICP.config.monitorReconnectMaxRetries = 0;
  const first = await open(request(5));
  if (phase === '共享窗口') {
    const player = new context.MspPlayer();
    first.connect.videoPlayers.push(player);
    links.set(6, { connect: first.connect, player, monitorRepeatsCid: 5 });
  }
  await interrupt(5);
  expect(workers).toHaveLength(2);
  expect(release).toHaveBeenCalledExactlyOnceWith({ cid: 5, callback: expect.any(Function) });
  await drained();
});

/** 断线时拆表早于 close，第二代也会碰到这个间隙。停止确认不能让已经关闭的恢复任务再开第三代。 */
test.each(['关闭原号', '页面退出'])('重建已经开通但 error 和 close 分两次送达，%s不会复活', async (phase) => {
  const { request, open, workers, interrupt, sdk, release, context, drained } = monitorWall();
  const cid = 81;
  await open(request(cid));
  await interrupt(cid);
  const receiver = workers[2]!;
  await receiver.send({ type: 5, cid });
  await vi.advanceTimersByTimeAsync(0);
  await receiver.send({ type: 8, data: { cid } });
  if (phase === '关闭原号') sdk.closeMspPlayerAndDom(cid);
  else for (const [type, handle] of context.addEventListener.mock.calls) if (type === 'pagehide') handle();
  await receiver.send({ type: 7, data: { cid, code: 1006 } });
  await drained();
  expect(release).not.toHaveBeenCalled();
});

/** 首窗的旧 stop 由宿主实现，抛错要照常交还调用者，已经摘下的连接不能再保留一份临时记录。 */
test('停止抛错和缺少真实 close 的 error 都不会留下等待表', async () => {
  const { request, open, workers, drained, release } = monitorWall();
  const first = await open(request(81));
  first.player.stop.mockImplementationOnce(() => {
    throw new Error('宿主停止失败');
  });
  expect(() => first.connect.onclose({ cid: 81, code: 1006 })).toThrow('宿主停止失败');
  await open(request(82));
  await workers[2]!.send({ type: 8, data: { cid: 82 } });
  await drained();
  expect(release).not.toHaveBeenCalled();
});

/** 同路仍在等握手，另一 cid 已经借走原 DOM。迟到的 open 不能把画面交给新使用者。 */
test('重试中同一节点被另一通话占用，旧路只结束原编号', async () => {
  const { request, open, workers, interrupt, links, sdk, release, drained, context } = monitorWall();
  context.cloudICP.config.monitorReconnectMaxRetries = 1;
  const param = request(81);
  await open(param);
  await interrupt(81);
  const replacement = await open({ ...request(82), windowInfos: param.windowInfos });
  await workers[2]!.send({ type: 5, cid: 81 });
  await vi.advanceTimersByTimeAsync(0);
  expect(links.get(82)).toBe(replacement);
  expect(links.has(81)).toBe(false);
  expect(release).toHaveBeenCalledExactlyOnceWith({ cid: 81, callback: expect.any(Function) });
  sdk.closeMspPlayerAndDom(82);
  await drained();
});

/**
 * 重试已收到 open，仍可能在等 DOM 或探测解码器。异步返回前把同一节点交给另一通话，
 * 旧路必须停止在播放器构造之前，不能靠随后清空容器来修复，否则会一并抹掉新的画面。
 */
test.each(['等待容器', '探测解码器'])('重建期间%s时窗口被另一通话接管，取消旧路且不再创建播放器', async (phase) => {
  const { request, open, interrupt, workers, links, players, context, sdk, release, drained } = monitorWall();
  context.cloudICP.config.monitorReconnectMaxRetries = 1;
  const param = request(81);
  await open(param);
  await interrupt(81);
  let resume!: () => void;
  const gate = new Promise<boolean>((resolve) => {
    resume = () => resolve(true);
  });
  const edge = phase === '等待容器' ? 'waitForDom' : 'checkVideoDecodeSupport';
  const pending = vi.spyOn(sdk, edge).mockReturnValueOnce(gate);
  const opening = workers[2]!.send({ type: 5, cid: 81 });
  await vi.advanceTimersByTimeAsync(0);
  expect(pending).toHaveBeenCalledOnce();
  const replacement = await open({ ...request(82), windowInfos: param.windowInfos });
  resume();
  await opening;
  pending.mockRestore();
  await vi.advanceTimersByTimeAsync(0);
  expect(links.get(82)).toBe(replacement);
  expect(replacement.player.stop).not.toHaveBeenCalled();
  expect(players).toHaveLength(2);
  expect(links.has(81)).toBe(false);
  expect(release).toHaveBeenCalledExactlyOnceWith({ cid: 81, callback: expect.any(Function) });
  sdk.closeMspPlayerAndDom(82);
  await drained();
});

/**
 * 模拟平台断连后页面先拆掉整墙，三路先收到挂机，另十三路仍在呼叫表中。
 * 已经挂载过的窗口消失后，不能误走首次建链等待 DOM 的分支，为每路白建两只 Worker。
 */
test('16 路关窗早于媒体断开，延迟到达的挂机不触发 13 路重建', async () => {
  const { request, open, containers, workers, sdk, release, drained } = monitorWall();
  for (let cid = 1; cid <= 16; cid++) await open(request(cid));
  containers.clear();
  for (let cid = 1; cid <= 16; cid++) {
    const receiver = workers[(cid - 1) * 2]!;
    // 覆盖先 error 再 close 和直接 close，保证拆表之后不会重新认领一个同名空窗。
    if (cid % 2) await receiver.send({ type: 8, data: { cid } });
    await receiver.send({ type: 7, data: { cid, code: 1006 } });
  }
  await vi.advanceTimersByTimeAsync(30);
  for (let cid = 1; cid <= 3; cid++) sdk.closeMspPlayerAndDom(cid);
  await vi.advanceTimersByTimeAsync(1000);
  expect(workers).toHaveLength(32);
  expect(release.mock.calls.map(([param]) => param.cid)).toEqual(Array.from({ length: 13 }, (_, i) => i + 4));
  await drained();
});

/** 宿主在断线通知之前已经把同一 id 交给新节点。只能以播放器真正挂载的节点为准。 */
test('播放器仍指向原节点，断线前出现的同名新窗口不能接收旧监控', async () => {
  const { request, open, containers, workers, release, interrupt, drained } = monitorWall();
  const param = request(24);
  const id = param.windowInfos.playerContainerID;
  const entry = await open(param);
  Object.assign(entry.player, { containerBox: containers.get(id) });
  containers.set(id, {});
  await interrupt(24);
  expect(workers).toHaveLength(2);
  expect(release).toHaveBeenCalledExactlyOnceWith({ cid: 24, callback: expect.any(Function) });
  await drained();
});

/** 首次握手异常时容器可能尚未渲染。只有在最初没有节点且无人占用时，才允许晚到的第一个节点接入。 */
test('监控初次握手失败且容器稍后出现，仍按原编号恢复', async () => {
  const { request, start, containers, workers, show, release, sdk, drained } = monitorWall();
  const value = request('0006');
  const id = value.windowInfos.playerContainerID;
  containers.delete(id);
  await start({ value });
  await workers[0]!.send({ type: 7, data: { cid: value.cid, code: 1006 } });
  containers.set(id, {});
  await vi.advanceTimersByTimeAsync(1000);
  expect(workers).toHaveLength(4);
  await show(value.cid);
  expect(release).not.toHaveBeenCalled();
  sdk.closeMspPlayerAndDom(value.cid);
  await drained();
});
