/**
 * 直接执行组合播放器的二维绘制入口。只计原尺寸表面与目标之间的借用关系，
 * 同色、旋转和句柄关闭另由 integrated-color 的真实双浏览器比较负责。
 */
import { afterEach, expect, test, vi } from 'vitest';

const source = '../../src/sdk/noplugin/player/render/canvas.js';
const { drawVideoFrame, releaseSurface } = (await import(source)) as {
  drawVideoFrame: (owner: object, frame: object) => void;
  releaseSurface: (owner: object) => void;
};

afterEach(() => vi.unstubAllGlobals());

/** 模拟宿主拖动中的播放格。第一张画布归本路留存，后面的画布只能用于临时转换，不能跨测试持有。 */
function preview(viewWidth = 320) {
  const makeCanvas = () => {
    const context = {
      drawImage: vi.fn(),
      clearRect: vi.fn(),
      isContextLost: vi.fn(() => false),
      imageSmoothingQuality: 'low',
    };
    return { width: 0, height: 0, getContext: () => context };
  };
  const created: ReturnType<typeof makeCanvas>[] = [];
  vi.stubGlobal('document', {
    createElement() {
      const canvas = makeCanvas();
      created.push(canvas);
      return canvas;
    },
  });
  const width = viewWidth;
  const height = (viewWidth * 9) / 16;
  const target = { drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), fillRect: vi.fn() };
  const player = {
    _pendingResizeWidth: width as number | null,
    _keptFrame: null as object | null,
    canvas: { style: {} },
    canvasCtx: target,
    dpr: 1,
    rotationAngle: 0,
    renderCanvasWidth: width,
    renderCanvasHeight: height,
    calculateRenderDimensions: () => ({ x: 0, y: 0, width, height }),
    playConfig: { videoFitMode: 'contain' },
  };
  return { created, target, player };
}

const image = { format: 'I420', displayWidth: 1920, displayHeight: 1080, visibleRect: { width: 1920, height: 1080 } };

test('等比例不透明画面在拖动中替换位图，尾部重绘只读取自己的最后一张', () => {
  const { player, target, created } = preview();
  drawVideoFrame(player, image);
  const old = player._keptFrame!;
  drawVideoFrame(player, { ...image, format: 'NV12' });
  player._pendingResizeWidth = null;
  drawVideoFrame(player, player._keptFrame!);
  expect(player._keptFrame).not.toBe(old);
  expect(created).toHaveLength(1);
  expect(created[0]!.getContext().drawImage).toHaveBeenCalledTimes(2);
  expect(target.drawImage.mock.calls.map(([source]) => source)).toEqual([created[0], created[0], created[0]]);
});

test('正好缩小两倍仍直接提交输入，透明、方向和非方形像素保留两步转换', () => {
  const small = preview(960);
  drawVideoFrame(small.player, image);
  expect(small.target.drawImage.mock.calls[0]![0]).toBe(image);
  const { player, target, created } = preview();
  try {
    for (const change of [
      { format: 'I420A' },
      { rotation: 90 },
      { flip: true },
      { visibleRect: { width: 1440, height: 1080 } },
    ]) {
      drawVideoFrame(player, { ...image, ...change });
      expect(target.drawImage.mock.lastCall![0]).toBe(created[1]);
    }
    expect(created).toHaveLength(2);
  } finally {
    releaseSurface(player);
  }
  expect(created[1]!.width).toBe(0);
});

test('留存上下文失效时不能重播上一帧，恢复后归还临时表面，抛错也恢复绘制状态', () => {
  const { player, target, created } = preview();
  drawVideoFrame(player, image);
  const context = created[0]!.getContext();
  try {
    context.isContextLost.mockReturnValueOnce(false).mockReturnValueOnce(true);
    drawVideoFrame(player, image);
    expect(player._keptFrame).toBeNull();
    expect(target.drawImage.mock.lastCall![0]).toBe(created[1]);
    drawVideoFrame(player, image);
    expect(created[1]!.width).toBe(0);
    context.drawImage.mockImplementationOnce(() => {
      throw new Error('留存失败');
    });
    expect(() => drawVideoFrame(player, image)).toThrow('留存失败');
    expect(player._keptFrame).toBeNull();
    expect(context.imageSmoothingQuality).toBe('low');
    expect(target.restore).toHaveBeenCalledTimes(4);
  } finally {
    releaseSurface(player);
  }
});
