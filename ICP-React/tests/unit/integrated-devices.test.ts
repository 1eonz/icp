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

/** 单路切换会产生一份会话快照。后续全局切换必须能在设备查询中读到，不能被旧快照挡住。 */
test('单路切换后全局切换清除旧偏好，事件保留 number 且只删全局的 callbackFuncId', async () => {
  const { context, sdk, callback, event, change } = devices();
  await change();
  await vi.advanceTimersByTimeAsync(100);
  const input = {
    cid: '-1',
    inputDev: '备用',
    outputDev: '耳机',
    number: '0012',
    funcId: 'result',
    callbackFuncId: 'response',
  };
  await sdk.switchAudioDevice_wrequst(input);
  expect(event).toHaveBeenLastCalledWith({ rsp: '0', value: { inputDev: '备用', outputDev: '耳机', number: '0012' } });
  expect(event.mock.calls[1]![0]).toBe(input);
  expect(callback.mock.invocationCallOrder[1]!).toBeLessThan(event.mock.invocationCallOrder[1]!);
  expect(context.cloudICP.config.devInfo.micId).toBe('备用ID');
  sdk.querySoundDevice_wrequst({ funcId: 'response' });
  expect(callback).toHaveBeenLastCalledWith({
    rsp: '0',
    value: { devices: [{ mediaInfo: { inputDev: '备用ID', outputDev: '耳机ID' }, number: '' }] },
  });
});

/** 逐路操作中，宿主可在首个设备的回调里替换下一路，甚至新增一路。旧批次不得控制这两台新设备。 */
test.each(['setVolume_wrequst', 'muteMic_wrequst', 'unmuteGroup_wrequst'])(
  '%s 只操作本次取得且仍在用的设备',
  (method) => {
    const { context, sdk, event } = devices();
    const entries = context._mediaWssMap;
    const changed = vi.fn();
    const next = { volume: changed, pauseAudio: changed, pauseStatus: true, pause: changed };
    const replace = () => {
      entries.get(43).capture = entries.get(43).player = next;
      entries.set(44, { player: next, capture: next, grpid: 12 });
      first.pauseStatus = false;
    };
    const first = { volume: replace, pauseAudio: replace, pauseStatus: true, pause: replace };
    entries.set(42, { player: first, capture: first, grpid: 12 });
    entries.set(43, { player: {}, capture: {}, grpid: 12 });
    sdk[method]({ cid: '-1', grpid: 12, volume: 0, funcId: 'result', callbackFuncId: 'response' });
    expect(entries.has(44)).toBe(true);
    expect(changed).not.toHaveBeenCalled();
    expect(event).toHaveBeenCalledOnce();
  },
);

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

/** 四种静音事件会原地删除请求标识。模拟上级回调清空结果，确认日志仍取本次原值且不增加事件字段。 */
test.each([
  ['muteSpeaker_wrequst', 'cid', 42],
  ['unmuteSpeaker_wrequst', 'cid', 42],
  ['muteGroup_wrequst', 'grpid', '00042'],
  ['unmuteGroup_wrequst', 'grpid', '00042'],
] as const)('%s 在事件交付后记录原标识及结果', async (method, field, id) => {
  const { sdk, event, log, context } = devices();
  const muted = method.startsWith('mute');
  context._mediaWssMap.set(42, { grpid: '00042', player: { pauseStatus: muted } });
  // 群组静音需先读取已静音列表，测试直接送入本机结果，避免请求共享线程。
  sdk.callCloudICP = (_key: string, _args: unknown[], reply: (value: object) => void) => reply({ data: [] });
  event.mockImplementationOnce((result) => {
    expect(result).not.toHaveProperty(field);
    expect(result.value.cid).toBe(id);
    result.value = null;
    result.rsp = '已被上级改写';
  });
  await sdk[method]({ [field]: id, funcId: 'result', callbackFuncId: 'response' });
  expect(event).toHaveBeenCalledOnce();
  expect(log).toHaveBeenLastCalledWith(
    '[' + method + '] ' + (muted ? '静音' : '解除静音') + '完成，' + field + ' =',
    id,
    ', result =',
    '0',
    ', time =',
    expect.any(Number),
  );
  expect(event.mock.invocationCallOrder[0]!).toBeLessThan(log.mock.invocationCallOrder.at(-1)!);
});

/** 实际页面分片的枚举拒绝只走原结果事件，保留业务附加字段，错误正文不能携带设备详情。 */
test.each(['reject', 'throw', 'missing', 'invalid'])('设备提供者 %s 时仍交付一次空列表失败事件', async (failure) => {
  const { context, sdk, callback, event } = devices();
  const error = new Error('仅测试的设备序列号');
  context.VideoCapture.getDevices = () => {
    if (failure === 'reject') return Promise.reject(error);
    if (failure === 'throw') throw error;
    if (failure === 'missing') return undefined;
    return { audioDevices: {} };
  };
  await sdk.getSoundDevice_wrequst({
    funcId: 'result',
    reqId: 'tab',
    eventName: 'OnGetSoundDeviceResult',
    number: '0010',
  });
  expect(event.mock.calls).toEqual([
    [
      {
        eventName: 'OnGetSoundDeviceResult',
        number: '0010',
        rsp: '-1',
        value: { speaker: [], mic: [] },
      },
    ],
  ]);
  expect(callback).not.toHaveBeenCalled();
});

/** 成功空设备与枚举失败必须分开。原 SDK 交换 label 和 deviceId，并按旧中文前缀过滤别名。 */
test('设备查询保留原对象及回调，空列表仍成功，后续有效结果保持旧字段和顺序', async () => {
  const { context, sdk, event } = devices();
  const input = { kind: 'audioinput', label: '话筒', deviceId: 'a', groupId: 'g' };
  const output = { kind: 'audiooutput', label: '扬声器', deviceId: 'b' };
  const alias = { ...input, label: '默认 - 话筒' };
  const other = { ...output, deviceId: '通讯 - 扬声器' };
  const query = () => sdk.getSoundDevice_wrequst({ reqId: 't', funcId: 'result' });
  context.VideoCapture.getDevices = async () => ({ audioDevices: [] });
  await query();
  context.VideoCapture.getDevices = async () => ({ audioDevices: [alias, input, other, output] });
  await query();
  expect(event.mock.calls).toEqual([
    [{ rsp: '0', value: { speaker: [], mic: [] } }],
    [
      {
        rsp: '0',
        value: {
          speaker: [{ ...output, label: 'b', deviceId: '扬声器' }],
          mic: [{ ...input, label: 'a', deviceId: '话筒' }],
        },
      },
    ],
  ]);
  expect(input.label).toBe('话筒');
});

/** 只收集枚举与转换失败。业务回调自身抛出的异常仍应由宿主看到，绝不能再次调用同一订阅。 */
test('设备结果处理器抛错时维持单次交付', async () => {
  const { sdk, event } = devices();
  const error = new Error('上级处理错误');
  event.mockImplementation(() => {
    throw error;
  });
  await expect(sdk.getSoundDevice_wrequst({ funcId: 'result' })).rejects.toBe(error);
  expect(event).toHaveBeenCalledOnce();
});

/** 131077 已有独立的输入输出数组通知，成功回调失败不能被误认为设备枚举失败。 */
test('音频列表通知失败不会再次送出空列表', async () => {
  const { context, sdk } = devices();
  const error = new Error('上级处理错误');
  const deliver = vi.fn(() => {
    throw error;
  });
  context.cloudICP.dispatch.event = { delMSPNotify: deliver };
  await expect(sdk.getAudioDeviceList_wrequst()).rejects.toBe(error);
  expect(deliver).toHaveBeenCalledOnce();
});

/**
 * 原 3 号页端处理器允许直接取参数或外包一层 value。合成登录状态和编号校验，
 * 只观察同步结果及播放器，不在测试里构造实际平台连接或用通话号猜测角色。
 */
function monitorControl() {
  const page = mediaPage();
  const { context, sdk } = page;
  const callback = vi.fn();
  context.cloudICP.userInfo.isdn = 'local';
  context.cloudICP.util.LogInputParam = vi.fn();
  context.cloudICP.util.checkCid = (cid: unknown) => cid === '0042' || cid === 42;
  const control = (opType: string, cid: string | number = '0042', wrapped = false) => {
    const value = { cid, opType, callback };
    return sdk.pauseMonitorVideo(wrapped ? { tabPageId: 1, value } : value);
  };
  return { ...page, callback, control };
}

/** 语音上行合法地只有采集器，过渡中的监控可能还没有可调用的播放器，两者都不能让上级无限等待。 */
test.each(['play', 'pause'])('监控 %s 在缺记录、仅采集、停止或缺少方法时同步返回原错误且不误操作同号话路', (op) => {
  const { context, control, callback } = monitorControl();
  const entries = context._mediaWssMap;
  const pause = vi.fn();
  const stop = vi.fn();
  entries.set(42, { player: { pause, pauseStatus: op === 'play' } });
  for (const player of [undefined, null, { stopStatus: true, pause }, {}]) {
    if (player !== undefined) entries.set('0042', { player, capture: { stop } });
    const returned = control(op, '0042', player === null);
    expect(returned).toBeUndefined();
    expect(callback.mock.calls).toEqual([[{ rsp: '-7', desc: 'pauseMonitorVideo: The monitor does not exist' }]]);
    callback.mockClear();
  }
  expect(pause).not.toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();
  expect(entries.has('0042')).toBe(true);
});

/** 旧同步成功、重复操作拒绝及登录和参数校验的优先级不会因补齐缺播放器回执而变化。 */
test('正常暂停与恢复各翻转一次，重复操作、登录和参数错误仍按原类型返回', () => {
  const { context, callback, control } = monitorControl();
  const player = {
    pauseStatus: false,
    pause: vi.fn(() => {
      player.pauseStatus = !player.pauseStatus;
    }),
  };
  context._mediaWssMap.set('0042', { player });
  control('pause');
  control('pause');
  control('play', '0042', true);
  control('play');
  control('bad');
  control('pause', 'x');
  context.cloudICP.config.mode = 'window';
  control('play');
  context.cloudICP.userInfo.isdn = '';
  control('pause');
  expect(player.pause).toHaveBeenCalledTimes(2);
  expect(callback.mock.calls.map(([item]) => item.rsp)).toEqual(['0', '-2', '0', '-2', '-2', '-2', '-3', '-3']);
  expect(callback.mock.calls[1]![0].desc).toBe('pauseMonitorVideo: The monitoring video has been paused');
  expect(callback.mock.calls[3]![0].desc).toBe('pauseMonitorVideo: The monitoring video is playing');
});

/** 失败回调内可同步重新挂入播放器，旧请求不得继续控制新播放器或多发一次成功。 */
test('监控失败回调里重新挂载同号播放器，只响应下一次操作', () => {
  const { context, callback, control } = monitorControl();
  const player = { pauseStatus: false, pause: vi.fn() };
  context._mediaWssMap.set('0042', { player: null });
  callback.mockImplementationOnce(() => context._mediaWssMap.set('0042', { player }));
  control('pause');
  expect(callback).toHaveBeenCalledOnce();
  expect(player.pause).not.toHaveBeenCalled();
  control('pause');
  expect(player.pause).toHaveBeenCalledOnce();
  expect(callback.mock.calls.map(([result]) => result.rsp)).toEqual(['-7', '0']);
});

/** 内部刷新没有事件编号。枚举拒绝后清掉旧列表和尺寸，不能借失败额外请求摄像头权限。 */
test.each(['枚举拒绝', '无列表', '能力拒绝'])('设备详情%s，清理失效缓存且保留已成功的列表', async (reason) => {
  const { context, sdk, callback, event, log } = devices();
  const device = context.cloudICP.dispatch.device;
  const audioDevices = [{ deviceId: 'local', kind: 'audioinput' }];
  const videoDevices = [{ deviceId: 'local-video', kind: 'videoinput' }];
  Object.assign(device, { audioDevices: ['旧'], videoDevices: ['旧'], frameRate: 30, width: 1280, height: 720 });
  const error = new Error('本机测试设备的私有字段');
  context.VideoCapture.getDevices = async () => {
    if (reason === '枚举拒绝') throw error;
    if (reason === '无列表') return null;
    return { audioDevices, videoDevices };
  };
  const probe = vi.fn().mockRejectedValue(error);
  context.VideoCapture.getSupportedConstraints = probe;
  sdk.initMicPermission = vi.fn();
  sdk.refreshMicPermissionAfterGum = vi.fn();
  await expect(sdk.getDeciveDetail()).resolves.toBeUndefined();
  const enumerated = reason === '能力拒绝';
  expect(device.audioDevices).toEqual(enumerated ? audioDevices : []);
  expect(device.videoDevices).toEqual(enumerated ? videoDevices : []);
  expect([device.frameRate, device.width, device.height]).toEqual([undefined, undefined, undefined]);
  expect(probe).toHaveBeenCalledTimes(enumerated ? 1 : 0);
  expect(sdk.initMicPermission).toHaveBeenCalledTimes(enumerated ? 1 : 0);
  expect(sdk.refreshMicPermissionAfterGum).toHaveBeenCalledOnce();
  expect(JSON.stringify(log.mock.calls)).not.toContain('本机测试设备的私有字段');
  expect(callback).not.toHaveBeenCalled();
  expect(event).not.toHaveBeenCalled();
});

/** 两次后台刷新先后跨过两个异步边界，上一代的失败或成功都不能覆盖新设备与新尺寸。 */
test.each([
  ['枚举', '成功'],
  ['枚举', '拒绝'],
  ['能力', '成功'],
  ['能力', '拒绝'],
])('过期的%s回包%s不覆盖新登录的设备，也不重复初始化权限监听', async (phase, outcome) => {
  const { context, sdk } = devices();
  const device = context.cloudICP.dispatch.device;
  const latest = { audioDevices: [{ kind: 'audioinput' }], videoDevices: [] };
  const limits = { width: { max: 960 }, height: { max: 540 }, frameRate: { max: 25 } };
  let reject!: (error: Error) => void;
  let resolve!: (value: object) => void;
  const wait = new Promise<object>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  const enumerate = vi.fn().mockResolvedValue(latest);
  const constraints = vi.fn().mockResolvedValue(limits);
  if (phase === '枚举') enumerate.mockReturnValueOnce(wait);
  else constraints.mockReturnValueOnce(wait);
  context.VideoCapture.getDevices = enumerate;
  context.VideoCapture.getSupportedConstraints = constraints;
  sdk.initMicPermission = vi.fn();
  sdk.refreshMicPermissionAfterGum = vi.fn();
  const previous = sdk.getDeciveDetail();
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
  await sdk.getDeciveDetail();
  if (outcome === '拒绝') reject(new Error('旧选择已取消'));
  else resolve(phase === '枚举' ? { audioDevices: [], videoDevices: [] } : { width: { max: 1 } });
  await expect(previous).resolves.toBeUndefined();
  expect(device).toMatchObject({ ...latest, width: 960, height: 540, frameRate: 25 });
  expect(sdk.initMicPermission).toHaveBeenCalledOnce();
  expect(sdk.refreshMicPermissionAfterGum).toHaveBeenCalledOnce();
});

/** 旧通知保留默认别名、原数值类型及历史 error 字段，不能借用 39 号事件表回送。 */
test('131077 在拒绝后可再枚举全部别名，缺少旧通知方法时不抛出未处理拒绝', async () => {
  const { context, sdk, event, callback } = devices();
  const deliver = vi.fn();
  context.cloudICP.dispatch.event = { delMSPNotify: deliver };
  const alias = { kind: 'audioinput', label: '默认 - 语音', deviceId: 'mic' };
  const output = { kind: 'audiooutput', label: '通讯 - 耳机', deviceId: 'speaker' };
  context.VideoCapture.getDevices = vi
    .fn()
    .mockRejectedValueOnce(new Error('本地拒绝'))
    .mockResolvedValue({
      audioDevices: [alias, output, { kind: 'videoinput' }],
    });
  await sdk.getAudioDeviceList_wrequst();
  await sdk.getAudioDeviceList_wrequst();
  expect(deliver.mock.calls).toEqual([
    [{ rsp: 131077, input: [], output: [], error: '本地拒绝' }],
    [
      {
        rsp: 131077,
        input: [{ ...alias, label: 'mic', deviceId: alias.label }],
        output: [{ ...output, label: 'speaker', deviceId: output.label }],
      },
    ],
  ]);
  context.cloudICP.dispatch.event = {};
  await expect(sdk.getAudioDeviceList_wrequst()).resolves.toBeUndefined();
  expect(event).not.toHaveBeenCalled();
  expect(callback).not.toHaveBeenCalled();
});

/** 旧播放器和空白宿主都可能未提供枚举接口。成功枚举后读不到相机能力，音频列表仍然有效。 */
test('缺设备提供者时 39 号交付一次失败，能力为空时内部刷新保留新列表', async () => {
  const { context, sdk, event } = devices();
  const provider = context.VideoCapture;
  context.VideoCapture = undefined;
  await sdk.getSoundDevice_wrequst({ funcId: 'result', reqId: 'test' });
  expect(event.mock.calls).toEqual([[{ rsp: '-1', value: { speaker: [], mic: [] } }]]);
  context.VideoCapture = provider;
  const audioDevices = [{ kind: 'audioinput' }];
  provider.getDevices = () => ({ videoDevices: [], audioDevices });
  provider.getSupportedConstraints = () => null;
  sdk.initMicPermission = vi.fn();
  sdk.refreshMicPermissionAfterGum = vi.fn();
  await sdk.getDeciveDetail();
  const device = context.cloudICP.dispatch.device;
  expect(device.audioDevices).toEqual(audioDevices);
  expect([device.width, device.height, device.frameRate]).toEqual([undefined, undefined, undefined]);
  expect(sdk.initMicPermission).toHaveBeenCalledOnce();
  expect(event).toHaveBeenCalledOnce();
});

/** 相同订阅并发查询时各自持有结果和附加字段，不按最后一次查询统一覆盖。 */
test('两个 39 号查询倒序返回，先成功的空设备与迟到的失败按各自请求回送', async () => {
  const { context, sdk, event } = devices();
  let reject!: (reason: Error) => void;
  const first = new Promise<never>((_, fail) => {
    reject = fail;
  });
  context.VideoCapture.getDevices = vi.fn().mockReturnValueOnce(first).mockResolvedValueOnce({ audioDevices: [] });
  const query = (number: string) => sdk.getSoundDevice_wrequst({ number, funcId: 'result', reqId: 'test' });
  const older = query('001');
  await query('002');
  reject(new Error('枚举失败'));
  await older;
  expect(event.mock.calls).toEqual([
    [{ number: '002', rsp: '0', value: { speaker: [], mic: [] } }],
    [{ number: '001', rsp: '-1', value: { speaker: [], mic: [] } }],
  ]);
});

/** 无共享线程工具时沿用旧字符串边界。已提供的校验和日志仍由宿主调用，错误回调重入时不能重发。 */
test('独立页面按既有通话号范围校验，回调抛错不重发', () => {
  const { context, sdk, callback } = devices();
  context.cloudICP.userInfo.isdn = 'local';
  const pause = (cid: unknown) => sdk.pauseMonitorVideo({ cid, opType: 'pause', callback });
  for (const cid of ['0', '1', '2147483647', '01', '00', '2147483648', '', '1.0', 1, '-1', null, undefined]) pause(cid);
  expect(callback.mock.calls.map(([reply]) => reply.rsp)).toEqual([
    '-7',
    '-7',
    '-7',
    '-2',
    '-2',
    '-2',
    '-2',
    '-2',
    '-2',
    '-2',
    '-2',
    '-2',
  ]);
  const check = vi.fn(() => true);
  const report = vi.fn();
  context.cloudICP.util.checkCid = check;
  context.cloudICP.util.LogInputParam = report;
  const error = new Error('业务回调失败');
  callback.mockClear().mockImplementation(() => {
    throw error;
  });
  expect(() => pause('001')).toThrow(error);
  expect(check).toHaveBeenCalledExactlyOnceWith('001');
  expect(report).toHaveBeenCalledOnce();
  expect(callback).toHaveBeenCalledOnce();
});

/** 两轮内部刷新都在枚举阶段失败时，前一次被动权限查询的晚到结果不能覆盖当前状态。 */
test('连续枚举失败后只接受最后一次被动权限查询，不追加录音授权', async () => {
  const { context, sdk } = devices();
  const pending: ((result: object) => void)[] = [];
  const request = vi.fn();
  context.navigator = {
    permissions: { query: () => new Promise((done) => pending.push(done)) },
    mediaDevices: { getUserMedia: request },
  };
  context.VideoCapture.getDevices = () => {
    throw new Error('同步枚举失败');
  };
  sdk.syncMicPermissionToWorker = vi.fn();
  await sdk.getDeciveDetail();
  await sdk.getDeciveDetail();
  expect(pending).toHaveLength(2);
  pending[1]!({ state: 'denied' });
  await vi.advanceTimersByTimeAsync(0);
  pending[0]!({ state: 'granted' });
  await vi.advanceTimersByTimeAsync(0);
  expect(context.cloudICP.dispatch.device.micPermission).toBe('denied');
  expect(sdk.syncMicPermissionToWorker).toHaveBeenCalledExactlyOnceWith('denied');
  expect(request).not.toHaveBeenCalled();
});

/** 先发起的权限初始化晚于下次失败的枚举结束时，不得恢复旧权限或在后台再申请录音。 */
test.each(['成功', '拒绝', '探测'])(
  '上一轮权限%s迟到时不覆盖本轮枚举失败后的状态，已取得的临时轨道仍归还',
  async (outcome) => {
    const { context, sdk } = devices();
    const pending: { done: (status: object) => void; fail: (error: Error) => void }[] = [];
    let complete!: (stream: object) => void;
    const getUserMedia = vi.fn(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    context.navigator = {
      permissions: { query: () => new Promise((done, fail) => pending.push({ done, fail })) },
      mediaDevices: { getUserMedia },
    };
    context.VideoCapture.getDevices = vi
      .fn()
      .mockResolvedValueOnce({ audioDevices: [], videoDevices: [] })
      .mockRejectedValueOnce(new Error('枚举被拒绝'));
    context.VideoCapture.getSupportedConstraints = () => null;
    sdk.syncMicPermissionToWorker = vi.fn();
    await sdk.getDeciveDetail();
    const first = pending[0]!;
    const stop = vi.fn();
    if (outcome === '探测') {
      first.fail(new Error('不支持权限查询'));
      await vi.advanceTimersByTimeAsync(0);
      expect(getUserMedia).toHaveBeenCalledOnce();
    }
    await sdk.getDeciveDetail();
    expect(pending).toHaveLength(3);
    pending[2]!.done({ state: 'denied' });
    await vi.advanceTimersByTimeAsync(0);
    pending[1]!.done({ state: 'granted' });
    if (outcome === '成功') first.done({ state: 'granted' });
    if (outcome === '拒绝') first.fail(new Error('已失效的权限请求'));
    if (outcome === '探测') complete({ getTracks: () => [{ stop }] });
    await vi.advanceTimersByTimeAsync(0);
    expect(getUserMedia).toHaveBeenCalledTimes(outcome === '探测' ? 1 : 0);
    expect(stop).toHaveBeenCalledTimes(outcome === '探测' ? 1 : 0);
    expect(context.cloudICP.dispatch.device.micPermission).toBe('denied');
    expect(sdk.syncMicPermissionToWorker).toHaveBeenCalledExactlyOnceWith('denied');
  },
);

/** 已经生效的权限监听仍能接收真实的权限变化。失败刷新不能额外发起授权或废弃唯一的有效监听。 */
test('新枚举失败时保留已登记的权限监听，成功重试后只用新监听', async () => {
  const { context, sdk } = devices();
  const initial = { state: 'prompt', onchange: null as null | (() => void) };
  const current = { state: 'granted', onchange: null as null | (() => void) };
  const query = vi
    .fn()
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce({ state: 'denied' })
    .mockResolvedValue(current);
  context.navigator = { permissions: { query } };
  const list = { audioDevices: [], videoDevices: [] };
  context.VideoCapture.getDevices = vi
    .fn()
    .mockResolvedValueOnce(list)
    .mockRejectedValueOnce(new Error('拒绝枚举'))
    .mockResolvedValue(list);
  context.VideoCapture.getSupportedConstraints = () => null;
  sdk.syncMicPermissionToWorker = vi.fn();
  await sdk.getDeciveDetail();
  await vi.advanceTimersByTimeAsync(0);
  const original = initial.onchange;
  expect(original).toBeTypeOf('function');
  await sdk.getDeciveDetail();
  await vi.advanceTimersByTimeAsync(0);
  expect(context.cloudICP.dispatch.device.micPermission).toBe('denied');
  expect(initial.onchange).toBe(original);
  initial.state = 'prompt';
  original!();
  expect(context.cloudICP.dispatch.device.micPermission).toBe('prompt');
  await sdk.getDeciveDetail();
  await vi.advanceTimersByTimeAsync(0);
  expect(initial.onchange).toBeNull();
  expect(current.onchange).toBeTypeOf('function');
  original!();
  expect(context.cloudICP.dispatch.device.micPermission).toBe('granted');
  expect(query).toHaveBeenCalledTimes(5);
});
