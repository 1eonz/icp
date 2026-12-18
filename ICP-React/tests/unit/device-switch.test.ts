/**
 * 取锁定 .090 的查询、切换方法原文，在独立 VM 运行原版及采集候选。
 * 手动调度枚举与两个定时器，检查本地副作用、回调次数、对象删除、查询顺序和号码类型。
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test, vi } from 'vitest';
import { withDeviceSwitch } from '../../build/device-switch';

const locked = readFileSync('vendor/sdk/js/huaweiSDK/ICPSDK_ALL.js', 'utf8');
const first = 'ICPSDK_Dispatch_NoPlugin.prototype.querySoundDevice_wrequst = ';
const last = 'ICPSDK_Dispatch_NoPlugin.prototype.stopAllRingtones_wrequst = function () {';
const script = locked.slice(locked.indexOf(first), locked.indexOf(last) + last.length) + '};';
const candidate = withDeviceSwitch(script);
type Id = number | string;
type Params = Record<string, unknown>;
type Dispatch = {
  switchAudioDevice_wrequst: (data: Params) => Promise<void>;
  querySoundDevice_wrequst: (data: Params) => void;
};

/** 同号重建必须产生全新的连接和设备，避免假对象复用掩盖旧任务误操作。 */
function link() {
  return {
    connect: { readyState: 1, closedByRelease: false },
    player: { switchSpeaker: vi.fn() },
    capture: { switchMicrophone: vi.fn() },
  };
}

/** 设备标识和展示名刻意使用不同值，保留历史参数名及无关的透传字段。 */
function request(cid: Id, inputDev = '话筒', outputDev = '耳机') {
  return { cid, inputDev, outputDev, reqId: 17, callbackFuncId: 'A', funcId: 'B', number: '0012', extra: 0 };
}

/** 模拟经典脚本所在作用域。回调当场快照，避免后续对入参的直接删除影响比较。 */
function runtime(code: string) {
  const map = new Map<Id | undefined, ReturnType<typeof link>>();
  const queue: (() => void)[] = [];
  const log: unknown[] = [];
  const config = {};
  const devices = {
    audioDevices: [
      { label: '耳机', deviceId: 'out' },
      { label: '话筒', deviceId: 'in' },
      { label: '副话筒', deviceId: 'next' },
    ],
  };
  const getDevices = vi.fn(async () => devices);
  const noplugin = { funcMap_callback: (id: string, data: Params) => log.push([id, structuredClone(data)]) };
  const prototype = {} as Dispatch;
  runInNewContext(code, {
    ICPSDK_Dispatch_NoPlugin: { prototype },
    _mediaWssMap: map,
    VideoCapture: { getDevices },
    console: { log: vi.fn() },
    funcMap: { B: (data: Params) => log.push(['B', structuredClone(data)]) },
    cloudICP: { config, dispatch: { noplugin } },
    setTimeout: (fn: () => void, ms: number) => {
      log.push(['setTimeout', ms]);
      return queue.push(fn);
    },
    clearTimeout: (key: number) => log.push(['clearTimeout', key]),
  });
  /** 原查询会在传回对象前删除若干字段，此处保留传入对象以验证引用上的改写。 */
  function query() {
    const data: Params = { cid: '0', funcId: 'B', reqId: 16 };
    prototype.querySoundDevice_wrequst(data);
    return structuredClone(data);
  }
  return { map, log, config, devices, queue, prototype, query, getDevices };
}

test('有效、无效、全局、单向及缺失设备的回执、查询和字段删除逐项对照原方法', async () => {
  /** 同一页先改全局，再切两路，最后再改全局。查询须保留 .090 的单条历史记录及其 number 缺省。 */
  async function roundtrip(code: string) {
    const { map, queue, log, config, prototype, query } = runtime(code);
    const first = link();
    const second = link();
    map.set(0, first);
    map.set('0', second);
    const params = [request(-1), request(0), request('0', '副话筒'), request('-1'), request(5), request(0, '无', '无')];
    for (const param of params) {
      const switched = prototype.switchAudioDevice_wrequst(param);
      const prior = log.length;
      // 枚举由 Promise 完成，不能在异步边界前给 SDK 回执。
      await expect(switched).resolves.toBeUndefined();
      expect(log.length).toBeGreaterThan(prior);
      query();
      while (queue.length) {
        queue.shift()!();
        query();
      }
    }
    const partial = link();
    Reflect.deleteProperty(partial, 'capture');
    map.set(5, partial);
    await prototype.switchAudioDevice_wrequst(request(5));
    queue.shift()!();
    const result = query();
    expect(first.player.switchSpeaker).toHaveBeenCalledExactlyOnceWith('out');
    expect(first.capture.switchMicrophone).toHaveBeenCalledExactlyOnceWith('in');
    expect(second.capture.switchMicrophone).toHaveBeenCalledExactlyOnceWith('next');
    expect(partial.player.switchSpeaker).toHaveBeenCalledExactlyOnceWith('out');
    expect(result.value).toStrictEqual({
      devices: [{ number: undefined, mediaInfo: { inputDev: 'next', outputDev: 'out' } }],
    });
    // 两个 VM 的对象原型不同。结构化克隆后再核对字段与类型，保留值为 undefined 的自有键。
    return { output: structuredClone({ log, params, config, result }), phantom: map.has(undefined) };
  }
  const base = await roundtrip(script);
  const guarded = await roundtrip(candidate);
  expect(guarded.output).toStrictEqual(base.output);
  expect(base.phantom).toBe(true);
  expect(guarded.phantom).toBe(false);
});

test('切换已回执，100 ms 内设备被置空、连接关闭或同号重建，任务均不得操作设备和全局偏好', async () => {
  for (const condition of ['deleted', 'replaced', 'empty', 'closed', 'released']) {
    const { map, prototype, queue, log, config } = runtime(candidate);
    const old = link();
    const current = link();
    map.set('0', old);
    await prototype.switchAudioDevice_wrequst(request('0'));
    expect(log.slice(0, 3)).toStrictEqual([
      ['setTimeout', 100],
      ['setTimeout', 100],
      ['A', { rsp: 0, desc: '' }],
    ]);
    expect(log).toHaveLength(4);
    if (condition === 'deleted') map.delete('0');
    if (condition === 'replaced') map.set('0', current);
    if (condition === 'empty') {
      Reflect.set(old, 'player', null);
      Reflect.set(old, 'capture', null);
    }
    if (condition === 'closed') old.connect.readyState = 0;
    if (condition === 'released') old.connect.closedByRelease = true;
    queue.forEach((run) => run());
    expect(log).toHaveLength(4);
    expect(config).toStrictEqual({});
    expect(map.has(undefined)).toBe(false);
    expect(old.player?.switchSpeaker.mock.calls ?? []).toHaveLength(0);
    expect(old.capture?.switchMicrophone.mock.calls ?? []).toHaveLength(0);
    expect(current.capture.switchMicrophone).not.toHaveBeenCalled();
    expect(current.player.switchSpeaker).not.toHaveBeenCalled();
  }
});

test('枚举未返回时同号重开，原版实际切到新路，保护组保留两次历史结果且不切换', async () => {
  for (const code of [script, candidate]) {
    const { map, prototype, queue, log, devices, getDevices } = runtime(code);
    const next = link();
    map.set(3, link());
    let resolve!: (value: typeof devices) => void;
    getDevices.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const switched = prototype.switchAudioDevice_wrequst(request(3));
    map.set(3, next);
    expect(log).toHaveLength(0);
    resolve(devices);
    await switched;
    expect(log).toHaveLength(4);
    queue.forEach((run) => run());
    expect(next.capture.switchMicrophone).toHaveBeenCalledTimes(code === script ? 1 : 0);
    expect(next.player.switchSpeaker).toHaveBeenCalledTimes(code === script ? 1 : 0);
  }
});

test('组呼只换采集器时保留原播放器的切换，设备操作中同步挂断不再更新偏好', async () => {
  const { map, config, prototype, queue } = runtime(candidate);
  const old = link();
  const next = link();
  map.set(0, old);
  await prototype.switchAudioDevice_wrequst(request(0));
  map.set(0, { ...old, capture: next.capture });
  queue.forEach((run) => run());
  expect(old.player.switchSpeaker).toHaveBeenCalledExactlyOnceWith('out');
  expect(next.capture.switchMicrophone).not.toHaveBeenCalled();
  expect(old.capture.switchMicrophone).not.toHaveBeenCalled();
  const before = structuredClone(config);
  queue.length = 0;
  next.capture.switchMicrophone.mockImplementation(() => map.delete(0));
  await prototype.switchAudioDevice_wrequst(request(0, '副话筒'));
  queue.forEach((run) => run());
  expect(next.capture.switchMicrophone).toHaveBeenCalledExactlyOnceWith('next');
  expect(structuredClone(config)).toStrictEqual(before);
});

test('不能在未锁定的声卡处理器或已装配结果上继续替换', () => {
  expect(() => withDeviceSwitch(candidate)).toThrow('声卡处理器');
  expect(() => withDeviceSwitch(script.replace('await VideoCapture.getDevices()', 'null'))).toThrow('不唯一');
  expect(() => withDeviceSwitch(script.replace(last, ''))).toThrow('声卡处理器');
});
