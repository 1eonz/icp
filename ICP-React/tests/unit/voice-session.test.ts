/**
 * 直接执行 .090 的 1006、1011、2003/2007、2045 和停止片段。用可延后的采集器模拟权限等待，
 * 比对原版及装配版的通话登记、音频格式、回调时序、RTP 字节去向、同号重建和组呼换权。
 */
import { readFileSync } from 'node:fs';
import { setImmediate as settle } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { expect, test, vi } from 'vitest';
import { withVoiceSessions } from '../../build/voice-session';

const original = readFileSync('vendor/sdk/js/huaweiSDK/ICPSDK_ALL.js', 'utf8');
const guarded = withVoiceSessions(original);
const prefix = 'ICPSDK_Dispatch_NoPlugin.prototype.';
type Id = string | number;
type Link = {
  readyState: number;
  send: ReturnType<typeof vi.fn>;
  MspPlayer?: Player | null;
  closedByRelease?: boolean;
};
type Data = { cid: Id; speaker: string; user: string; audio?: string; audio_ssrc?: number; grpid?: string };
type Options = {
  audioOutputFormat: number;
  ssrcAudio: number;
  onData: (bytes: Uint8Array) => void;
  audioSourceType: string;
};

/** 只保存权限请求，不申请设备。resolve 的位置用于组合原版实际存在的异步顺序。 */
class Capture {
  options: Options;
  pending: { finish: () => void; fail: (error: Error) => void }[] = [];
  gate?: () => boolean;
  start = vi.fn();
  stop = vi.fn();

  /** 保留原构造选项和回调引用，后续检查没有重写编码参数或数据内容。 */
  constructor(options: Options) {
    this.options = options;
  }

  /** 每次重新初始化都得到一个独立的完成入口，不能用同一个 Promise 隐藏同号重叠。 */
  init = vi.fn(() => new Promise<void>((finish, fail) => this.pending.push({ finish, fail })));

  /** 记录静默源触发前的门控，手动在原代、退权后和同号重建后执行。 */
  setSendGate(gate: () => boolean) {
    this.gate = gate;
  }
}

/** 受控下行只验证生命周期和原初始化参数。 */
class Player {
  options: object;
  stop = vi.fn();

  /** 保留原音量、暂停和解码模式以便与锁定入口逐字段比较。 */
  constructor(options: object) {
    this.options = options;
  }
}

type Entry = {
  connect: Link;
  player: Player | null;
  capture: Capture | null;
  audioPayload?: string;
  audioSsrc?: number;
};
type Dispatch = {
  hanndleData_1006: (link: Link, value: Data) => Promise<Player | null>;
  hanndleData_1011: (value: Data) => Promise<void>;
  hanndleData_2003_2007: (link: Link, value: Data) => Promise<Player>;
  hanndleData_2045: (value: Data) => Promise<void>;
  stopCaptureByCid_wrequst: (value: { value: Id }) => void;
};

/** 为每次对照创建独立的 Map 和假设备。测试只拼接已检查的原函数块，不启动原 SharedWorker。 */
function fixture(source: string) {
  function section(from: string, to: string) {
    const start = source.indexOf(from);
    const end = source.indexOf(to, start);
    if (start < 0 || end <= start) throw new Error('缺少原语音段 ' + from);
    return source.slice(start, end);
  }
  const map = new Map<Id, Entry>();
  const captures: Capture[] = [];
  const players: Player[] = [];
  const prototype = {} as Dispatch;
  const receiveRTPData = vi.fn();
  const table = {
    _mediaWssMap: map,
    ICPSDK_Dispatch_NoPlugin: { prototype },
    console: { log: vi.fn(), error: vi.fn(), warn: vi.fn() },
    sessionStorage: { getItem: () => null },
    cloudICP: {
      config: { systemType: 'test' },
      dispatch: { device: { audioDevices: ['local'] }, noplugin: { receiveRTPData } },
    },
    getMicAudioConstraintsSafe: (value: object) => value,
    window: {
      VideoCapture: class extends Capture {
        constructor(options: Options) {
          super(options);
          captures.push(this);
        }
      },
      MspPlayer: class extends Player {
        constructor(options: object) {
          super(options);
          players.push(this);
        }
      },
    },
  };
  const raw = [
    section(prefix + 'hanndleData_3003_3006 =', prefix + 'stopAllRingingAndCloseConnections_wrequst ='),
    section(prefix + 'stopCaptureByCid_wrequst =', prefix + 'queryCameraAbility_wrequst ='),
    section('function releaseMediaSdkServerWs(', 'function ipToDomainCustom('),
    source.slice(source.indexOf('function bindCaptureSendGate(')),
    'releaseMediaSdkServerWs',
  ].join('\n');
  const release = runInNewContext(raw, table) as (link: Link) => void;
  const link: Link = { readyState: 1, send: vi.fn() };
  const data: Data = { cid: '9', user: '本端', speaker: '本端', audio: '8', audio_ssrc: 49, grpid: '合成' };
  return { map, captures, players, prototype, release, receiveRTPData, link, data };
}

test('1006 本端只建采集，1011 远端接听再抢权，先前协商的格式、SSRC、原始字节及挂接顺序保持不变', async () => {
  async function scenario(source: string) {
    const { map, captures, prototype, link, data, receiveRTPData } = fixture(source);
    const opening = prototype.hanndleData_1006(link, data);
    const capture = captures[0]!;
    expect(map.has(data.cid)).toBe(false);
    capture.pending[0]!.finish();
    expect(await opening).toBeNull();
    expect(map.get(data.cid)).toMatchObject({ connect: link, player: null, capture, audioPayload: '8', audioSsrc: 49 });
    expect(capture.start).toHaveBeenCalledOnce();
    expect(capture.gate?.()).toBe(true);
    const payload = new Uint8Array([19, 201, 37]);
    capture.options.onData(payload);
    expect(link.send.mock.calls[0]![0]).toBe(payload);
    await prototype.hanndleData_1011({ ...data, speaker: '远端' });
    const player = map.get(data.cid)!.player!;
    expect(link.MspPlayer).toBe(player);
    expect(capture.stop).toHaveBeenCalledOnce();
    expect(receiveRTPData).toHaveBeenCalledExactlyOnceWith(data.cid);
    const speaking = prototype.hanndleData_1011({ ...data, audio: '114', audio_ssrc: undefined });
    const next = captures[1]!;
    expect(next.options.audioOutputFormat).toBe(8);
    expect(next.options.ssrcAudio).toBe(49);
    expect(link.MspPlayer).toBe(player);
    next.pending[0]!.finish();
    await speaking;
    expect(link.MspPlayer).toBeNull();
    expect(player.stop).toHaveBeenCalledOnce();
    expect(next.start).toHaveBeenCalledOnce();
    next.options.onData(payload);
    return structuredClone([Object.keys(link), player.options, link.send.mock.calls, next.init.mock.calls]);
  }
  expect(await scenario(guarded)).toStrictEqual(await scenario(original));
});

test('2003/2007 下行不等待麦克风，2045 复用同一采集器，停流后的旧回调不能向同号新连接发送', async () => {
  for (const source of [original, guarded]) {
    const { map, captures, prototype, link, data } = fixture(source);
    const player = await prototype.hanndleData_2003_2007(link, data);
    expect(map.get(data.cid)!.player).toBe(player);
    const capture = captures[0]!;
    expect(capture.options.audioSourceType).toBe('mic');
    expect(capture.start).not.toHaveBeenCalled();
    capture.pending[0]!.finish();
    // 跨 VM 采集 Promise 的 then 在两个上下文间排队，需让旧方法自己的后台任务执行完。
    await settle();
    expect(capture.start).toHaveBeenCalledOnce();
    const restarting = prototype.hanndleData_2045(data);
    expect(captures).toHaveLength(1);
    capture.pending[1]!.finish();
    await restarting;
    expect(capture.start).toHaveBeenCalledTimes(2);
    const replacement = { readyState: 1, send: vi.fn() };
    map.set(data.cid, { connect: replacement, capture: null, player: null });
    const bytes = new Uint8Array([49, 7]);
    capture.options.onData(bytes);
    expect(capture.gate?.()).toBe(source === original);
    expect(replacement.send).toHaveBeenCalledTimes(source === original ? 1 : 0);
    expect(link.send).not.toHaveBeenCalled();
  }
});

test('挂断、停止采集和两次重开交错，只有最后仍有效的初始化能启动上行', async () => {
  for (const action of ['close', 'stop', 'resume']) {
    const { map, captures, prototype, release, link, data } = fixture(guarded);
    await prototype.hanndleData_2003_2007(link, data);
    const capture = captures[0]!;
    let reopened: Promise<void> | undefined;
    if (action === 'close') {
      capture.stop();
      release(link);
      map.delete(data.cid);
    }
    if (action === 'stop') prototype.stopCaptureByCid_wrequst({ value: data.cid });
    if (action === 'resume') {
      reopened = prototype.hanndleData_2045(data);
      capture.pending[1]!.finish();
      await reopened;
    }
    capture.pending[0]!.finish();
    // 跨 VM 采集 Promise 的 then 在两个上下文间排队，需让旧方法自己的后台任务执行完。
    await settle();
    expect(capture.start).toHaveBeenCalledTimes(action === 'resume' ? 1 : 0);
    expect(capture.stop).toHaveBeenCalledTimes(action === 'resume' ? 0 : 1);
    expect('cancelVoiceOpening' in link).toBe(false);
  }
});

test('等待本端抢权期间放权、同号重建、连接释放、连续抢权和失败都不允许过期结果覆盖现役设备', async () => {
  for (const action of ['remote', 'replace', 'release', 'next', 'reject']) {
    const { map, captures, players, prototype, release, link, data } = fixture(guarded);
    const remote = { ...data, speaker: '远端' };
    await prototype.hanndleData_1006(link, remote);
    const waiting = prototype.hanndleData_1011(data);
    const old = captures[0]!;
    expect(Object.keys(link)).not.toContain('cancelVoiceOpening');
    if (action === 'remote') await prototype.hanndleData_1011(remote);
    if (action === 'replace')
      map.set(data.cid, { connect: { readyState: 1, send: vi.fn() }, capture: null, player: null });
    if (action === 'release') release(link);
    if (action === 'next') {
      const next = prototype.hanndleData_1011({ ...data, audio_ssrc: 63 });
      expect(captures[1]!.options.ssrcAudio).toBe(63);
      captures[1]!.pending[0]!.finish();
      await next;
    }
    if (action === 'reject') {
      old.pending[0]!.fail(new Error('设备不可用'));
      await expect(waiting).rejects.toThrow('设备不可用');
    } else {
      old.pending[0]!.finish();
      await waiting;
    }
    expect(old.stop).toHaveBeenCalledOnce();
    expect(old.start).not.toHaveBeenCalled();
    expect(map.get(data.cid)!.capture).not.toBe(old);
    if (action === 'remote') {
      expect(players[0]!.stop).toHaveBeenCalledOnce();
      expect(map.get(data.cid)!.player).toBe(players[1]);
    }
    if (action === 'next') expect(map.get(data.cid)!.capture).toBe(captures[1]);
    expect('cancelVoiceOpening' in link).toBe(false);
  }
});

test('缺失通话或已关闭的连接不再申请新麦克风，重复装配与边界不明拒绝输出', async () => {
  const { prototype, captures, players, data } = fixture(guarded);
  await prototype.hanndleData_1011(data);
  await prototype.hanndleData_1011({ ...data, speaker: '远端' });
  await prototype.hanndleData_2045(data);
  expect(captures).toHaveLength(0);
  expect(players).toHaveLength(0);
  expect(() => withVoiceSessions(guarded)).toThrow('重复装配');
  expect(() => withVoiceSessions(original.replace(prefix + 'hanndleData_1011 =', ''))).toThrow('缺少语音');
});
