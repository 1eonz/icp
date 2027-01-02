/**
 * 重构播放器的 I420 转换与保活像素区回归。使用实际原型和受控 WASM 边界替身，
 * 验证调用方持有的画面不被改写，过期的内存申请不会写入新一代的堆。
 */
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('icp:page-codec', () => ({ default: vi.fn() }));
vi.mock('icp:page-binary', () => ({ default: new Uint8Array() }));
const path = '../../src/sdk/noplugin/player/player/video-capture.js';
const { VideoCapture } = await import(path);
const pixels = '../../src/sdk/noplugin/player/utils/pixels.js';
const { rotateYUV420P, rgbaToI420 } = await import(pixels);

afterEach(() => {
  vi.useRealTimers();
});

/** 与原转换器逐字节比较，覆盖非方形画面和非常规尺寸。独立返回值允许调试下载方保留或改写。 */
test.each([
  [2, 2],
  [8, 4],
  [18, 34],
  [77, 39],
])('纯黑 %dx%d 与旧版 RGBA 转换结果一致，保留独立副本', (width, height) => {
  const capture = Object.create(VideoCapture.prototype);
  const old = rgbaToI420(new Uint8Array(width * height * 4), width, height);
  const first = capture._buildBlackYUV(width, height);
  expect(first).toEqual(old);
  first[0] = 255;
  expect(capture._buildBlackYUV(width, height)).toEqual(old);
});

test('上级自定义的转换器仍接收零填充 RGBA 并返回自定义结果', () => {
  const rgbToYUV = vi.fn(() => new Uint8Array([111]));
  expect(VideoCapture.prototype._buildBlackYUV.call({ rgbToYUV }, 2, 2)).toEqual(new Uint8Array([111]));
  expect(rgbToYUV).toHaveBeenCalledExactlyOnceWith(new Uint8Array(16), 2, 2);
});

/** 旧版分别按像素总数的四分之一向下取整写入 U、V。输出多出的末字节必须保留初始零值。 */
test('641×482 旋转 180 度时仅复制三个平面，不把输入尾字节写进输出', () => {
  const width = 641;
  const height = 482;
  const frame = new Uint8Array(width * height * 1.5).fill(122);
  const output = rotateYUV420P(frame, width, height, 180);
  expect(output.length).toBe(frame.length);
  expect(output.at(-2)).toBe(122);
  expect(output.at(-1)).toBe(0);
  expect(frame.at(-1)).toBe(122);
});

/** 各平面以不同区间的序号标记。逐点推导目标位置，防止旋转方向相反或混入邻接色度。 */
// 亮度平面按偶数高度，色度平面为其一半。覆盖整组、末尾 1 到 3 行及不足一组的小图。
test.each([2, 4, 6, 8, 38, 70].flatMap((height) => [0, 90, 180, 270, 360].map((angle) => ({ height, angle }))))(
  '高度 $height 旋转 $angle 度保留三个平面、原始偏移和零旋转引用',
  ({ height, angle }) => {
    const width = 70;
    const frame = Uint8Array.from({ length: width * height * 1.5 + 8 }, (_, index) => index & 255).subarray(8);
    const original = frame.slice();
    const output = rotateYUV420P(frame, width, height, angle);
    if (angle === 0 || angle === 360) expect(output).toBe(frame);
    else expect(output.buffer).not.toBe(frame.buffer);
    let offset = 0;
    const expected = original.slice();
    for (const divider of [1, 2, 2]) {
      const w = width / divider,
        h = height / divider;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const source = y * w + x;
          let target = source;
          if (angle === 90) target = x * h + h - 1 - y;
          if (angle === 180) target = w * h - 1 - source;
          if (angle === 270) target = (w - 1 - x) * h + y;
          expected[offset + target] = frame[offset + source]!;
        }
      }
      offset += w * h;
    }
    expect(output).toEqual(expected);
    expect(frame).toEqual(original);
  },
);

/** 仅替换本地堆和编码器。首轮和重开分别申请 16、48，便于精确核验释放对象及先后顺序。 */
function fixture() {
  vi.useFakeTimers();
  const wasm = {
    _malloc: vi.fn(() => 48),
    _free: vi.fn(),
    _YUVToRTP: vi.fn(),
    HEAP8: new Int8Array(80),
  };
  const capture = Object.assign(Object.create(VideoCapture.prototype), {
    wasmInstance: wasm,
    _silentVideoSession: 1,
    _videoSilentActive: true,
    _silentVideoYuvPtr: null,
    _videoFrameTs: 0,
    silentConfig: { video: { fps: 5 } },
    _canSendSilent: () => true,
    _silentLogV: vi.fn(),
    _silentDbgV: vi.fn(),
    _stopCanvasFallbackCapture: vi.fn(),
  });
  const start = () => capture._beginSilentVideoLoop(capture._buildBlackYUV(4, 4), 4, 4, capture._silentVideoSession);
  const stop = () => capture.stopSilentVideo('stopped');
  return { capture, wasm, start, stop };
}

test('分配时同步停流重开，旧的申请不能占用新地址或产生第二只周期任务', () => {
  const { capture, wasm, start, stop } = fixture();
  wasm._malloc.mockImplementationOnce(() => {
    stop();
    capture._videoSilentActive = true;
    start();
    return 16;
  });
  start();
  expect(wasm._free).toHaveBeenCalledExactlyOnceWith(16);
  expect(capture._silentVideoYuvPtr).toBe(48);
  expect(wasm.HEAP8[16]).toBe(0);
  expect(wasm._YUVToRTP).toHaveBeenCalledOnce();
  stop();
  expect(wasm._free.mock.calls).toEqual([[16], [48]]);
  expect(vi.getTimerCount()).toBe(0);
});

test('视频停止释放像素区时同步再次停止，只归还一次', () => {
  const { wasm, start, stop } = fixture();
  start();
  wasm._free.mockImplementationOnce(stop);
  stop();
  expect(wasm._free).toHaveBeenCalledExactlyOnceWith(48);
  expect(vi.getTimerCount()).toBe(0);
});

test('写入越界仍归还借到的地址并允许重试，原错误同步返回', () => {
  const { capture, wasm, start } = fixture();
  wasm._malloc.mockReturnValueOnce(72);
  expect(start).toThrow(RangeError);
  expect(wasm._free).toHaveBeenCalledExactlyOnceWith(72);
  expect(capture._videoSilentActive).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

/** 保活停流前若宿主切换到另一份 WASM，地址仍归原模块所有，不能传给新模块编码或释放。 */
test('更换模块后旧像素只归还给原分配器', () => {
  const { capture, wasm, start, stop } = fixture();
  start();
  const next = { ...wasm, _free: vi.fn(), _YUVToRTP: vi.fn() };
  capture.wasmInstance = next;
  vi.advanceTimersByTime(200);
  stop();
  expect(wasm._free).toHaveBeenCalledExactlyOnceWith(48);
  expect(next._free).not.toHaveBeenCalled();
  expect(next._YUVToRTP).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

test('画布清理失败时回收尚未交给定时器的像素区', () => {
  const { capture, wasm, start } = fixture();
  capture._stopCanvasFallbackCapture.mockImplementationOnce(() => {
    throw new Error('模拟停止画布失败');
  });
  expect(start).toThrow('模拟停止画布失败');
  expect(wasm._free).toHaveBeenCalledExactlyOnceWith(48);
  expect(capture._videoSilentActive).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});
