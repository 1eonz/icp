/** 模拟视频只交付画布轨道。用可控的麦克风授权和时钟核实关闭、重开、并发与资源归属。 */
import { afterEach, expect, test, vi } from 'vitest';
import { createFakeCamera } from '@/runtime/sdk/fake-camera';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** 设备入口放在原型上，确保撤销后不多留一个自有属性。音轨的停止次数反映真实麦克风的所有权。 */
function fixture() {
  vi.useFakeTimers();
  class Track {
    readyState = 'live';
    stop = vi.fn(() => {
      this.readyState = 'ended';
    });
  }
  class Stream {
    readonly audio: Track[] = [];
    readonly video: Track[] = [];
    addTrack = (track: Track) => this.video.push(track);
    getAudioTracks = () => this.audio;
    getVideoTracks = () => this.video;
  }
  const audio = new Stream();
  const mic = new Track();
  audio.audio.push(mic);
  const original = vi.fn<(request: MediaStreamConstraints) => Promise<Stream>>(async () => audio);
  const devices = Object.create({ getUserMedia: original }) as { getUserMedia: typeof original };
  const draw = vi.fn();
  const captureStream = vi.fn(() => {
    const stream = new Stream();
    stream.addTrack(new Track());
    return stream;
  });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('MediaStream', Stream);
  vi.stubGlobal('navigator', { mediaDevices: devices });
  vi.stubGlobal('document', {
    createElement: () => ({ getContext: () => ({ fillRect: draw, fillText: vi.fn() }), captureStream }),
  });
  const camera = createFakeCamera();
  camera.enable();
  return { camera, original, devices, draw, captureStream, mic, audio };
}

test('纯视频不触发设备授权，多路只使用一个绘制定时器，最后一路停止后释放', async () => {
  const { devices, camera, original, captureStream } = fixture();
  camera.enable();
  const a = await devices.getUserMedia({ video: true });
  const b = await devices.getUserMedia({ video: true });
  expect(original).not.toHaveBeenCalled();
  expect(captureStream).toHaveBeenCalledWith(15);
  expect(vi.getTimerCount()).toBe(1);
  a.video[0]!.stop();
  vi.advanceTimersByTime(100);
  expect(b.video[0]!.readyState).toBe('live');
  b.video[0]!.stop();
  vi.advanceTimersByTime(100);
  expect(vi.getTimerCount()).toBe(0);
  camera.disable();
  expect(Object.hasOwn(devices, 'getUserMedia')).toBe(false);
  expect(devices.getUserMedia).toBe(original);
});

test('混合申请保留麦克风约束，关闭不夺走已移交 SDK 的真实音轨', async () => {
  const { devices, camera, original, mic } = fixture();
  const audio = { deviceId: { exact: 'local-test' } };
  const stream = await devices.getUserMedia({ video: true, audio });
  expect(original).toHaveBeenCalledExactlyOnceWith({ video: false, audio });
  camera.disable();
  camera.disable();
  expect(stream.video[0]!.stop).toHaveBeenCalledOnce();
  expect(mic.stop).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

test('授权返回前关闭再开，旧请求归还麦克风且不能占用新一代画面', async () => {
  const { devices, camera, mic, captureStream } = fixture();
  const pending = devices.getUserMedia({ video: true, audio: true });
  camera.disable();
  camera.enable();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(mic.stop).toHaveBeenCalledOnce();
  expect(captureStream).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  camera.disable();
});
