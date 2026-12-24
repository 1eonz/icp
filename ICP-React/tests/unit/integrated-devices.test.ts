/**
 * 页端设备请求以真实经典脚本执行。浏览器枚举、设备和 100 ms 延迟均可控，区分请求回执与实际切换结果。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { mediaPage, resetMediaPage } from './media-page';

afterEach(resetMediaPage);

/** 模拟从话权变更到单向通话，仍沿用同一 cid 和回调表。 */
function devices() {
  const page = mediaPage();
  const { context, callbacks, sdk } = page;
  const callback = vi.fn();
  const event = vi.fn();
  callbacks.response = callback;
  callbacks.result = event;
  const player = { switchSpeaker: vi.fn() };
  const capture = { pauseAudio: vi.fn(), switchMicrophone: vi.fn() };
  const entry = { player, capture, connect: { readyState: 1 } };
  context._mediaWssMap.set(42, entry);
  context.VideoCapture.getDevices = vi.fn(async () => ({
    audioDevices: ['麦克风', '耳机', '备用'].map((label) => ({ label, deviceId: label + 'ID' })),
  }));
  const change = (inputDev = '麦克风') =>
    sdk.switchAudioDevice_wrequst({
      cid: 42,
      funcId: 'result',
      callbackFuncId: 'response',
      inputDev,
      outputDev: '耳机',
      number: '0012',
    });
  return { ...page, callback, event, player, capture, entry, change };
}

test('单路静音按实际采集器判断，只有播放器时仍返回旧字符串失败，全部静音跳过无采集项', () => {
  const { context, sdk, player, capture, callback } = devices();
  const entries = context._mediaWssMap;
  for (const owner of [{ capture }, { player }, { capture, player }, {}]) {
    entries.set(42, owner);
    for (const method of ['muteMic_wrequst', 'unmuteMic_wrequst']) {
      sdk[method]({ cid: 42, funcId: 'response' });
      expect(callback).toHaveBeenLastCalledWith({ rsp: 'capture' in owner ? '0' : '-1', value: { cid: 42 } });
    }
  }
  entries.set(43, { capture });
  sdk.muteMic_wrequst({ cid: '-1', funcId: 'response' });
  expect(capture.pauseAudio.mock.calls).toEqual([[0], [1], [0], [1], [0]]);
  expect(callback).toHaveBeenCalledTimes(9);
});

test('设备提供者拒绝时沿用空列表、空能力回执，保留号码和数值类型且不重复通知', async () => {
  const { context, sdk, callback, event, change } = devices();
  context.VideoCapture.getDevices = async () => {
    throw new Error('拒绝枚举');
  };
  context.VideoCapture.getSupportedConstraints = () => {
    throw new Error('拒绝查询');
  };
  await change();
  await sdk.queryCameraAbility_wrequst({ funcId: 'response' });
  expect(callback.mock.calls).toEqual([
    [
      {
        rsp: -1,
        desc: ' switchAudioDevice_wrequst: inputDev is invalid. switchAudioDevice_wrequst: outputDev is invalid.',
      },
    ],
    [{ rsp: 0, desc: '', camera_ability: '' }],
  ]);
  expect(event).not.toHaveBeenCalled();
});

test('即时回执不等待硬件，录音返回 false、播放拒绝均不得污染设备偏好和查询快照', async () => {
  const { context, player, capture, callback, event, change, sdk } = devices();
  const config = context.cloudICP.config;
  config.devInfo = { micId: 'old', speakerId: 'previous' };
  player.switchSpeaker.mockRejectedValue(new Error('拒绝输出'));
  capture.switchMicrophone.mockResolvedValue(false);
  await change();
  expect(callback.mock.calls).toEqual([[{ rsp: 0, desc: '' }]]);
  expect(event).toHaveBeenCalledWith({
    rsp: '0',
    callbackFuncId: 'response',
    value: { inputDev: '麦克风', outputDev: '耳机' },
  });
  expect(player.switchSpeaker).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  expect(config.devInfo).toEqual({ micId: 'old', speakerId: 'previous' });
  sdk.querySoundDevice_wrequst({ funcId: 'response' });
  expect(callback).toHaveBeenLastCalledWith({
    rsp: '0',
    value: { devices: [{ mediaInfo: { inputDev: 'old', outputDev: 'previous' }, number: '' }] },
  });
  expect(event).toHaveBeenCalledTimes(1);
});

test('同一设备快速切换时迟到的枚举、Promise 和旧实例均不得覆盖新设备', async () => {
  const { context, capture, change, player } = devices();
  let resume!: (ok: boolean) => void;
  capture.switchMicrophone.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resume = done;
      }),
  );
  await change();
  await vi.advanceTimersByTimeAsync(100);
  expect(context.cloudICP.config.devInfo?.micId).toBeUndefined();
  await change('备用');
  await vi.advanceTimersByTimeAsync(100);
  resume(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(context.cloudICP.config.devInfo).toEqual({ micId: '备用ID', speakerId: '耳机ID' });
  const get = context.VideoCapture.getDevices;
  const list = await get();
  let respond!: (result: unknown) => void;
  get.mockImplementationOnce(
    () =>
      new Promise((done) => {
        respond = done;
      }),
  );
  const slow = change();
  await change('备用');
  respond(list);
  await slow;
  await vi.advanceTimersByTimeAsync(100);
  expect(capture.switchMicrophone).toHaveBeenLastCalledWith('备用ID');
  expect(player.switchSpeaker).toHaveBeenCalledTimes(3);
});

/** 停止后的播放器可能仍暂存在连接表里，沿用缺播放器的旧回执及默认音量项。 */
test.each(['stopped', 'absent', 'invalid', 'throws'])('音量操作跳过不可用播放器 %s，不把错误对象换算成音量', (kind) => {
  const { context, sdk, callback, event } = devices();
  const dead = {
    stopStatus: kind === 'stopped',
    getVolume: vi.fn(() => new Error('音频节点已关闭')),
    volume: vi.fn(() => new Error('音频节点已关闭')),
  };
  if (kind === 'throws') {
    // 页面仍可搭配旧宿主。抛错的一路不能吞掉整批查询或后续设置。
    const fail = () => {
      throw new TypeError('已停止');
    };
    dead.getVolume.mockImplementation(fail);
    dead.volume.mockImplementation(fail);
  }
  const live = { getVolume: vi.fn(() => 0.25), volume: vi.fn() };
  context._mediaWssMap.set(42, { cid: 42, player: kind === 'absent' ? null : dead });
  context._mediaWssMap.set(43, { cid: 43, player: live });
  const read = (cid: number | string) => sdk.getVolume_wrequst({ cid, callbackFuncId: 'response', funcId: 'result' });
  const write = (cid: number | string) => sdk.setVolume_wrequst({ cid, volume: 50, funcId: 'result' });
  read(42);
  expect(callback.mock.calls).toEqual([[{ rsp: -1, desc: 'getVolume: The current cid is not exist' }]]);
  expect(event).not.toHaveBeenCalled();
  write(42);
  expect(event).toHaveBeenLastCalledWith({ rsp: '-1', value: { cid: 42, Volume: 50 } });
  read('-1');
  expect(callback).toHaveBeenLastCalledWith({ rsp: 0, desc: '' });
  expect(event).toHaveBeenLastCalledWith({
    rsp: '0',
    value: {
      cid: '-1',
      VolumeDesc: [
        { default: 0, number: '', resID: -1 },
        { resID: 43, Volume: 25, number: '' },
      ],
    },
  });
  write('-1');
  expect(live.volume).toHaveBeenCalledExactlyOnceWith(0.5);
  expect(callback).toHaveBeenCalledTimes(2);
  expect(event).toHaveBeenCalledTimes(3);
  if (kind === 'stopped') {
    expect(dead.getVolume).not.toHaveBeenCalled();
    expect(dead.volume).not.toHaveBeenCalled();
  }
});

test('无采集器时保留原本地失败与事件回执的不同含义及次数', async () => {
  const { context, player, event, callback, change } = devices();
  context._mediaWssMap.set(42, { player, connect: { readyState: 1 } });
  await change();
  // 缺少输入设备时操作回执先报告失败，历史事件随后独立返回。仍存在的输出设备在 100 ms 后
  // 才处理，硬件完成不能追加回执，也不能把先前返回的结果改写为成功。
  expect(callback.mock.invocationCallOrder[0]).toBeLessThan(event.mock.invocationCallOrder[0]!);
  expect(player.switchSpeaker).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  expect(player.switchSpeaker).toHaveBeenCalledExactlyOnceWith('耳机ID');
  expect(callback.mock.calls).toEqual([[{ rsp: -1, desc: '' }]]);
  expect(event.mock.calls).toEqual([
    [{ rsp: '0', callbackFuncId: 'response', value: { inputDev: '麦克风', outputDev: '耳机' } }],
  ]);
});

/**
 * 全量请求使用同一个结果事件，播放器的 pause 是翻转操作。跑到中途遇到坏路也要继续，
 * 同时跳过纯上行、已退出和本来就处在目标状态的播放器，避免重复调用把声音重新打开。
 */
test.each([true, false])('全量扬声器静音目标 %s，中间状态未变或同步抛错均继续且只交付一次汇总', (muted) => {
  const { context, sdk, callback, event } = devices();
  const entries = context._mediaWssMap;
  entries.clear();
  const calls: number[] = [];
  /** 按编号构造真实翻转、无动作和异常三种播放器，验证处理次序和最终状态。 */
  function add(cid: number, status = !muted, stopped = false) {
    const player = {
      pauseStatus: status,
      stopStatus: stopped,
      pause() {
        calls.push(cid);
        if (cid === 3) throw new Error('本路播放节点已释放');
        if (cid !== 2) this.pauseStatus = !this.pauseStatus;
      },
    };
    entries.set(cid, { cid, player });
    return player;
  }
  const first = add(1);
  add(2);
  add(3);
  entries.set(4, { cid: 4, player: null });
  add(5, muted);
  add(6, !muted, true);
  const last = add(7);
  const method = muted ? 'muteSpeaker_wrequst' : 'unmuteSpeaker_wrequst';
  sdk[method]({ cid: '-1', funcId: 'result', callbackFuncId: 'response', reqId: 99, number: '0012' });
  expect(calls).toEqual([1, 2, 3, 7]);
  expect([first.pauseStatus, last.pauseStatus]).toEqual([muted, muted]);
  expect(callback.mock.calls).toEqual([
    [{ rsp: -1, desc: method + ': Failed to ' + (muted ? 'mute' : 'unmute') + ' the speaker' }],
  ]);
  expect(event.mock.calls).toEqual([
    [{ number: '0012', ...(muted ? {} : { callbackFuncId: 'response' }), rsp: '-1', value: { cid: '-1' } }],
  ]);
  expect(callback.mock.invocationCallOrder[0]!).toBeLessThan(event.mock.invocationCallOrder[0]!);
});

/** 缺少下行和已经静音都不构成全量失败。单路失败仍只返回原操作回执，不能多发成功事件。 */
test.each([true, false])('扬声器静音目标 %s，保留全量空操作和单路失败的回调类型', (muted) => {
  const { context, sdk, callback, event } = devices();
  const entries = context._mediaWssMap;
  const pause = vi.fn();
  entries.set(42, { player: { pauseStatus: muted, pause } });
  entries.set(43, { player: null });
  const method = muted ? 'muteSpeaker_wrequst' : 'unmuteSpeaker_wrequst';
  const request = (cid: number | string) => sdk[method]({ cid, funcId: 'result', callbackFuncId: 'response' });
  request('-1');
  expect(pause).not.toHaveBeenCalled();
  expect(callback.mock.calls).toEqual([[{ rsp: 0, desc: '' }]]);
  expect(event.mock.calls).toEqual([
    [{ ...(muted ? {} : { callbackFuncId: 'response' }), rsp: '0', value: { cid: '-1' } }],
  ]);
  entries.get(42).player.pauseStatus = !muted;
  request(42);
  expect(pause).toHaveBeenCalledOnce();
  expect(callback).toHaveBeenLastCalledWith({
    rsp: -1,
    desc: method + ': Failed to ' + (muted ? 'mute' : 'unmute') + ' the speaker',
  });
  expect(event).toHaveBeenCalledOnce();
});

/** 回调可在下一路执行前替换其播放器。历史请求只作用于取得快照时仍有效的对象。 */
test.each([true, false])('全量静音目标 %s 遇到同号替换不控制新路，回执对象被改写也不污染事件', (muted) => {
  const { context, sdk, callback, event } = devices();
  const entries = context._mediaWssMap;
  const before = { pauseStatus: !muted, pause: vi.fn() };
  const after = { pauseStatus: !muted, pause: vi.fn() };
  entries.set(42, {
    player: {
      pauseStatus: !muted,
      pause() {
        entries.set(43, { player: after });
        this.pauseStatus = muted;
        return new Error('失败');
      },
    },
  });
  entries.set(43, { player: before });
  callback.mockImplementationOnce((result) => {
    result.rsp = 0;
  });
  sdk[muted ? 'muteSpeaker_wrequst' : 'unmuteSpeaker_wrequst']({
    cid: '-1',
    funcId: 'result',
    callbackFuncId: 'response',
  });
  expect(before.pause).not.toHaveBeenCalled();
  expect(after.pause).not.toHaveBeenCalled();
  expect(event).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ rsp: '-1' }));
});
