/**
 * 采集器与录音器的代次、资源所有权和异常清理测试。使用 EventTarget 和可计数的轨道替身，
 * 不依赖设备权限。真实浏览器的异步竞态及上行数据另在 e2e 目录验证。
 */
import { expect, test, vi } from 'vitest';
import { createCaptureLifecycle } from '@/sdk/bridge/capture-lifecycle';
import { withCaptureLifecycle } from '../../build/capture-lifecycle';
import { withSilentCapture } from '../../build/silent-capture';

type Recorder = Parameters<ReturnType<typeof createCaptureLifecycle>['close']>[0];

/** 每条轨道各自记录停止次数，兼顾已结束和由新流保留的共同轨道。 */
function track(ended = false) {
  return Object.assign(new EventTarget(), { readyState: ended ? 'ended' : 'live', stop: vi.fn() });
}

/** 只暴露生命周期管理用到的 MediaStream 入口。 */
function stream(...tracks: ReturnType<typeof track>[]) {
  return Object.assign(new EventTarget(), { getTracks: () => tracks }) as unknown as MediaStream;
}

test('换流撤销旧监听且保留其它消费者，重复绑定、重复挂断和复用同一对象都能正确注销', () => {
  const guard = createCaptureLifecycle();
  const old = stream();
  const owner = { mediaStream: old };
  const target = Object.assign(track(), { __mediaGuardBound: true });
  const notify = vi.fn();
  const independent = vi.fn();
  target.addEventListener('ended', independent);
  expect(() => guard.listen(owner, target, 'ended', notify)).toThrow('尚未绑定');
  guard.bind(owner, old);
  guard.listen(owner, target, 'ended', notify);
  guard.bind(owner, old);
  target.dispatchEvent(new Event('ended'));
  expect(notify).toHaveBeenCalledOnce();
  const previousInput = guard.input(owner);
  owner.mediaStream = stream();
  guard.bind(owner, owner.mediaStream);
  expect(previousInput()).toBe(false);
  expect(target.__mediaGuardBound).toBeUndefined();
  target.dispatchEvent(new Event('ended'));
  expect(notify).toHaveBeenCalledOnce();
  owner.mediaStream = old;
  guard.bind(owner, old);
  guard.listen(owner, target, 'ended', notify);
  target.dispatchEvent(new Event('ended'));
  guard.release(owner);
  guard.release(owner);
  target.dispatchEvent(new Event('ended'));
  expect(notify).toHaveBeenCalledTimes(2);
  expect(independent).toHaveBeenCalledTimes(4);
});

test('更晚的选择和挂断使旧选择失效，迟到媒体只停止过期独占轨道，不影响新旧共有的轨道', () => {
  const guard = createCaptureLifecycle();
  const kept = track();
  const expired = track();
  const stopped = track(true);
  const owner = { mediaStream: stream(kept) };
  const other = { mediaStream: stream() };
  const pending = guard.select(owner);
  const separate = guard.select(other);
  const latest = guard.select(owner);
  expect(guard.accept(owner, pending, stream(kept, expired, stopped))).toBe(false);
  expect(expired.stop).toHaveBeenCalledOnce();
  expect(stopped.stop).not.toHaveBeenCalled();
  expect(kept.stop).not.toHaveBeenCalled();
  expect(guard.accept(owner, latest, owner.mediaStream)).toBe(true);
  guard.bind(owner, owner.mediaStream);
  expect(latest()).toBe(true);
  const first = guard.input(owner);
  const second = guard.input(owner);
  expect(first()).toBe(false);
  expect(second()).toBe(true);
  guard.release(owner);
  expect(latest()).toBe(false);
  expect(second()).toBe(false);
  expect(separate()).toBe(true);
  expect(guard.select(owner)()).toBe(true);
  expect(latest()).toBe(false);
});

test('录音器重开后旧文件回调失效，即使文件节点已经断开仍清理全部回调且可重复关闭', () => {
  const guard = createCaptureLifecycle();
  const handler = vi.fn();
  const source = { onended: handler };
  const node = {
    onaudioprocess: handler,
    disconnect: vi.fn(() => {
      throw new Error('合成节点已断开');
    }),
  };
  const port = { onmessage: handler };
  const processor = { onaudioprocess: handler };
  const recorder = {
    sendWavSource: source,
    sendWavScriptNode: node,
    captureNode: { port },
    scriptProcessor: processor,
  } as unknown as Recorder;
  expect(guard.observe(recorder)()).toBe(false);
  const first = guard.open(recorder);
  expect(guard.observe(recorder)).toBe(first);
  const next = guard.open(recorder);
  expect(first()).toBe(false);
  expect(next()).toBe(true);
  guard.close(recorder);
  guard.close(recorder);
  expect(next()).toBe(false);
  expect(recorder.sendWavScriptNode).toBeNull();
  expect(node.disconnect).toHaveBeenCalledOnce();
  expect([node.onaudioprocess, source.onended, processor.onaudioprocess, port.onmessage]).toEqual([
    null,
    null,
    null,
    null,
  ]);
});

test('同一采集器从文件降级到零音后，仅当代允许发送，停麦与保活分别撤销', () => {
  const guard = createCaptureLifecycle();
  const owner = { mediaStream: null };
  const other = { mediaStream: null };
  const mic = guard.input(owner);
  const another = guard.beginSilent(other);
  expect(guard.currentSilent(owner)()).toBe(false);
  const file = guard.beginSilent(owner);
  expect(guard.currentSilent(owner)).toBe(file);
  const zero = guard.beginSilent(owner);
  expect(file()).toBe(false);
  expect(zero()).toBe(true);
  guard.endSilent(owner);
  expect(zero()).toBe(false);
  expect(mic()).toBe(true);
  const reopened = guard.beginSilent(owner);
  guard.release(owner);
  guard.release(owner);
  expect(reopened()).toBe(false);
  expect(mic()).toBe(false);
  expect(another()).toBe(true);
});

test('保活帧同步重入后恢复旧帧的会话，嵌套或外层抛错也不干扰下一次普通采集', () => {
  const guard = createCaptureLifecycle();
  const encode = vi.fn<(address: number, bytes: number, ssrc: number) => void>();
  const first = {
    wasmInstance: { _YUVToRTP: encode },
    _silentVideoSession: 1,
    _silentVideoYuvPtr: 112,
    ssrcVideo: 81,
  };
  // 第二个采集器复用同一 WASM，另一个模块即便会话号相同也应完全独立。
  const second = { ...first };
  const separate = { ...first, wasmInstance: { _YUVToRTP: vi.fn() } };
  expect(guard.acceptSilentVideo(first)).toBe(true);
  encode.mockImplementationOnce(() => {
    expect(guard.acceptSilentVideo(first)).toBe(true);
    expect(guard.acceptSilentVideo(second)).toBe(false);
    expect(guard.acceptSilentVideo(separate)).toBe(true);
    first._silentVideoSession++;
    expect(guard.acceptSilentVideo(first)).toBe(false);
    encode.mockImplementationOnce(() => {
      expect(guard.acceptSilentVideo(first)).toBe(true);
      throw new Error('内层编码异常');
    });
    expect(() => guard.encodeSilentVideo(first, 96, 2)).toThrow('内层编码异常');
    expect(guard.acceptSilentVideo(first)).toBe(false);
    throw new Error('外层编码异常');
  });
  expect(() => guard.encodeSilentVideo(first, 96, 1)).toThrow('外层编码异常');
  expect(guard.acceptSilentVideo(first)).toBe(true);
  expect(guard.acceptSilentVideo(second)).toBe(true);
  expect(encode.mock.calls).toEqual([
    [112, 96, 81],
    [112, 96, 81],
  ]);
});

test('播放器装配拒绝重复保护或未匹配的原版入口', () => {
  expect(() => withCaptureLifecycle('icpCaptureGuard')).toThrow('重复装配');
  expect(() => withCaptureLifecycle('class Other{}')).toThrow('不唯一');
  expect(() => withSilentCapture('class Other{}')).toThrow('需要唯一');
  expect(() => withSilentCapture('const icpCaptureGuard=icpCaptureGuard.beginSilent(this)')).toThrow('需要唯一');
});

test('权限先获批时等待加载，挂断、加载拒绝、WASM 不可用及后续重开都只清理本次轨道', async () => {
  for (const condition of ['stop', 'reject', 'empty', 'reopen', 'normal']) {
    const guard = createCaptureLifecycle();
    const previous = track();
    const owner = { mediaStream: stream(previous) };
    const current = guard.select(owner);
    const incoming = track();
    const media = Promise.resolve(stream(incoming));
    let ready!: () => void;
    const wasm = new Promise<void>((done, fail) => {
      ready = condition === 'reject' ? () => fail(new Error('合成加载失败')) : done;
    });
    const commit = guard.prepare(owner, current, wasm, media);
    await media;
    expect(incoming.stop).not.toHaveBeenCalled();
    if (condition === 'stop') guard.release(owner);
    if (condition === 'reopen') guard.select(owner);
    if (!current()) expect(incoming.stop).toHaveBeenCalledOnce();
    ready();
    await wasm.catch(() => undefined);
    expect(commit(condition !== 'empty')).toBe(condition === 'normal');
    guard.release(owner);
    expect(incoming.stop).toHaveBeenCalledTimes(condition === 'normal' ? 0 : 1);
    expect(previous.stop).toHaveBeenCalledTimes(condition === 'normal' ? 1 : 0);
  }
});

test('加载器先拒绝后设备才获批，旧流独立归还且不能接管同一实例的新请求', async () => {
  const guard = createCaptureLifecycle();
  const owner = { mediaStream: null };
  const current = guard.select(owner);
  const incoming = track();
  let resolve!: (stream: MediaStream) => void;
  const media = new Promise<MediaStream>((done) => {
    resolve = done;
  });
  const wasm = Promise.reject(new Error('加载器不可用'));
  const commit = guard.prepare(owner, current, wasm, media);
  await expect(Promise.all([wasm, media])).rejects.toThrow('加载器不可用');
  const next = guard.select(owner);
  resolve(stream(incoming));
  await media;
  expect(incoming.stop).toHaveBeenCalledOnce();
  expect(commit(true)).toBe(false);
  expect(next()).toBe(true);
});
