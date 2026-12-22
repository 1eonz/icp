/**
 * 页端经典脚本按构建顺序借用同一作用域，测试替换浏览器外设和原生端口。
 * 不访问真实麦克风、MSP 或服务器，明确区分内部回收和上级业务响应。
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test, vi } from 'vitest';
import { retireMediaLink, rollbackRegisteredVideo } from '@/sdk/bridge/retire-link';
import { pcmBytes, readPcmSamples } from '@/sdk/noplugin/lifecycle/pcm-input';
import { postDecoderInit } from '@/sdk/noplugin/lifecycle/page-module';

/** 从实际参与构建的页面分片读取源码。隔离环境外不创建全局属性。 */
function fragment(name: string) {
  return readFileSync('src/sdk/noplugin/page/' + name + '.js', 'utf8');
}

test('浏览器无 Chrome 格式错误堆栈时，持续回调仍按原对象触发，找不到函数只记诊断', () => {
  class Dispatch {}
  const notify = vi.fn(),
    log = vi.fn();
  const page = runInNewContext(fragment('device-control') + '\nnew ICPSDK_Dispatch_NoPlugin()', {
    ICPSDK_Dispatch_NoPlugin: Dispatch,
    funcMap: { a: notify },
    Error: class {
      stack = 'functionName@sample.js:3:6';
    },
    cloudICP: { dispatch: { util: { log } } },
  });
  const message = { value: { cid: 11 }, rsp: '0' };
  page.funcMap_callback('a', message);
  page.funcMap_callback('a', message);
  page.funcMap_callback('missing', message);
  expect(notify).toHaveBeenCalledTimes(2);
  expect(notify.mock.calls.every((call) => call[0] === message)).toBe(true);
  expect(log).toHaveBeenCalledOnce();
});

test('连续获取麦克风状态只保留最新监听，过期查询和迟到的 onchange 均不能覆盖新结果', async () => {
  class Dispatch {}
  const device = { micPermission: 'unknown' };
  const pending: ((value: object) => void)[] = [];
  const page = runInNewContext(fragment('permissions') + '\nnew ICPSDK_Dispatch_NoPlugin()', {
    ICPSDK_Dispatch_NoPlugin: Dispatch,
    cloudICP: { dispatch: { device } },
    navigator: { permissions: { query: () => new Promise((done) => pending.push(done)) } },
  });
  const sync = vi.fn();
  page.syncMicPermissionToWorker = sync;
  page.initMicPermission();
  const first = { state: 'prompt', onchange: null as null | (() => void) };
  pending.shift()!(first);
  await Promise.resolve();
  const late = first.onchange;
  expect(late).toBeTypeOf('function');
  page.initMicPermission();
  page.initMicPermission();
  expect(first.onchange).toBeNull();
  const latest = { state: 'granted', onchange: null as null | (() => void) };
  pending[1]!(latest);
  pending[0]!({ state: 'denied' });
  await Promise.resolve();
  late!();
  expect(device.micPermission).toBe('granted');
  latest.state = 'denied';
  latest.onchange!();
  expect(sync.mock.calls.map((call) => call[0])).toEqual(['prompt', 'granted', 'denied']);
});

test.each(['success', 'init-failed', 'port-failed', 'changed'])('128 重建的资源交接 %s', (failure) => {
  const sent: number[] = [];
  const old = { onmessage: vi.fn() };
  const capture = { setVideoWorker: vi.fn() };
  const rtp = {
    postMessage: vi.fn(() => {
      if (failure === 'port-failed') throw new Error('旧端口已失效');
    }),
  };
  const owner = {
    cid: 42,
    videoDecodeWorker: old,
    rtpHandleWorker: rtp,
    mspPlayConfig: { decodeMode: 1, useWebcodecs: true, videoPtType: 102 },
    channel: { port1: {}, port2: {} },
  };
  const entry = { capture, connect: owner, videoDecodeWorker: old };
  const links = new Map([[42, entry]]);
  const created: object[] = [];
  class Decoder {
    /** 记录构造次数，同时区分临时线程和原有线程。 */
    constructor() {
      created.push(this);
    }
    /** 记录真实消息编号。第二次投递时有机会模拟浏览器失败或同步重开。 */
    postMessage(data: { type: number }) {
      sent.push(data.type);
      if (data.type !== 1) return;
      if (failure === 'init-failed') throw new Error('投递失败');
      if (failure === 'changed') links.set(42, { ...entry, connect: { ...owner } });
    }
  }
  const stop = vi.fn(),
    dispose = vi.fn(),
    release = vi.fn(),
    tier = vi.fn();
  const rebuild = runInNewContext(
    fragment('protocol') + '\n;' + fragment('decoder-fallback') + '\nrebuildDecoderToWasm',
    {
      Worker: Decoder,
      MessageChannel: class {
        port1 = {};
        port2 = {};
      },
      _mediaWssMap: links,
      cloudICP: { config: { systemType: 'window' }, util: { log: vi.fn() } },
      sessionStorage: { getItem: () => null },
      icpMediaLifecycle: { stopMediaWorker: stop, discardUnpublishedVideo: dispose, postDecoderInit },
      releaseDecodeAcceleration: release,
      applyDecodeTier: tier,
    },
  );
  rebuild(owner, old, 'probe');
  expect(created).toHaveLength(1);
  const [temporary] = created;
  expect(sent).toEqual([3, 1]);
  expect(stop).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
  if (failure === 'success') {
    expect(owner.videoDecodeWorker).toBe(temporary);
    expect(entry.videoDecodeWorker).toBe(temporary);
    expect(owner.mspPlayConfig).toMatchObject({ decodeMode: 0, useWebcodecs: false, videoPtType: 102 });
    expect(stop.mock.calls[0]![0]).toBe(old);
    expect(release).toHaveBeenCalledOnce();
    expect(tier).toHaveBeenCalledWith(owner, temporary, 2);
    rebuild(owner, old, 'duplicate');
    expect(stop).toHaveBeenCalledOnce();
  } else {
    expect(owner.videoDecodeWorker).toBe(old);
    expect(owner.mspPlayConfig.useWebcodecs).toBe(true);
    expect(stop.mock.calls[0]![0]).toBe(temporary);
    expect(tier).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
    if (failure !== 'changed') expect(capture.setVideoWorker).toHaveBeenLastCalledWith(old);
    else expect(rtp.postMessage).not.toHaveBeenCalled();
  }
});

test('PCM 对齐、奇数偏移和调试副本都只使用视图中的完整小端样本', () => {
  const area = new Uint8Array([90, 99, 255, 127, 0, 128, 1, 0, 48, 73]);
  const view = pcmBytes(area.subarray(2, 9), 7);
  const live = readPcmSamples(view, false);
  const saved = readPcmSamples(view, true);
  expect([...live]).toEqual([32767, -32768, 1]);
  expect([...readPcmSamples(pcmBytes(area.subarray(3), 4), false)]).toEqual([127, 384]);
  area.fill(0);
  expect([...saved]).toEqual([32767, -32768, 1]);
});

/** 宿主包装的构造器、线程发送、采集器及挂载方法都可能同步进入下一通同号会议。 */
test.each(['waiting', 'decoder', 'capture', 'mount', 'released', 'normal'])('开通交接时发生同号重入 %s', (at) => {
  const sessions = new Map<number, object>();
  const next = { connect: {}, player: { stop: vi.fn() }, capture: { setVideoWorker: vi.fn() } };
  const replace = () => sessions.set(27, next);
  const player = {
    mount: vi.fn(() => {
      if (at === 'mount') replace();
    }),
    stop: vi.fn(),
  };
  const capture = {
    setVideoWorker: vi.fn(() => {
      if (at === 'capture') replace();
    }),
    stop: vi.fn(),
  };
  const decoder = {
    postMessage: vi.fn(() => {
      if (at === 'decoder') replace();
    }),
  };
  const owner = {
    readyState: 1,
    videoPlayers: [],
    busnessType: 'audioAndVideo',
    videoDecodeWorker: decoder,
    closedByRelease: false,
  };
  const entry = { cid: 27, connect: owner, player, capture };
  // 挂载前要看该解码线程是否报告了加载失败。按整包顺序引入真实的 WeakSet，不另造兼容分支。
  const { mountOpenedMedia, registerOpeningVideo } = runInNewContext(
    fragment('decoder-fallback') +
      '\n;' +
      fragment('connection-setup') +
      '\n;({ mountOpenedMedia, registerOpeningVideo })',
    {
      _mediaWssMap: sessions,
      cloudICP: { config: { mode: 'explore_more' }, util: { log: vi.fn() } },
      icpMediaLifecycle: { rollbackRegisteredVideo, postDecoderInit },
      acquireDecodeAcceleration: () => 'prefer-hardware',
      ACTION_MSG_TYPE: { DATA_TYPE: { INIT_WORKER_VIDEO_DECODER: 1 } },
      sessionStorage: { getItem: () => null },
    },
  );
  const release = vi.fn();
  registerOpeningVideo(entry);
  if (at === 'waiting' || at === 'released') replace();
  // 连接在前一微任务已经释放时，其采集器也已归还，只剩尚未挂载的播放器。
  if (at === 'released') owner.closedByRelease = true;
  const registered = mountOpenedMedia(owner, { cid: 27, rsp: 3003 }, {}, player, (owned: typeof entry) => {
    expect(owned).toBe(entry);
    retireMediaLink(sessions, 27, owner, new WeakSet(), release, vi.fn(), owned);
  });
  const normal = at === 'normal';
  expect(registered).toBe(normal);
  expect(sessions.get(27)).toBe(normal ? entry : next);
  expect(player.mount).toHaveBeenCalledTimes(normal || at === 'mount' ? 1 : 0);
  expect(player.stop).toHaveBeenCalledTimes(normal ? 0 : 1);
  expect(owner.videoPlayers).toHaveLength(normal ? 1 : 0);
  expect(next.player.stop).not.toHaveBeenCalled();
  expect(next.capture.setVideoWorker).not.toHaveBeenCalled();
  expect(next).not.toHaveProperty('videoDecodeWorker');
  expect(release).toHaveBeenCalledTimes(normal || at === 'released' ? 0 : 1);
  expect(capture.stop).toHaveBeenCalledTimes(normal || at === 'released' ? 0 : 1);
});
