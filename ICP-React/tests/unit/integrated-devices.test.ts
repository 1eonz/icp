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

test('无采集器时保留原本地失败与事件回执的不同含义及次数', async () => {
  const { context, player, event, callback, change } = devices();
  context._mediaWssMap.set(42, { player, connect: { readyState: 1 } });
  await change();
  expect(callback.mock.calls).toEqual([[{ rsp: -1, desc: '' }]]);
  expect(event.mock.calls).toEqual([
    [{ rsp: '0', callbackFuncId: 'response', value: { inputDev: '麦克风', outputDev: '耳机' } }],
  ]);
});
