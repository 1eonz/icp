/**
 * 使用可控的原生复制替身覆盖软解画面、同步异常、拒绝、停止和同线程自愈。实际像素另由浏览器回归。
 * 原帧不由适配器关闭，副本不得跨代回调、重复释放或进入业务消息。
 */
import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { createSoftwareFrameCopy } from '@/sdk/bridge/software-frame';
import { withSoftwareFrames } from '../../build/software-frame';

/** 4×2 的 I420 占 12 字节。让 copyTo 的结果由调用者控制，以重放先停止后返回的时序。 */
function fixture() {
  const layout = [
    { offset: 0, stride: 4 },
    { offset: 8, stride: 2 },
    { offset: 10, stride: 2 },
  ];
  const deliver = vi.fn();
  const fail = vi.fn();
  const copy = createSoftwareFrameCopy(deliver, fail);
  const clone = {
    close: vi.fn(),
    copyTo: vi.fn((data: Uint8Array) => {
      data.fill(98);
      return Promise.resolve(layout);
    }),
  };
  const raw = {
    format: 'I420',
    displayWidth: 4,
    displayHeight: 2,
    visibleRect: { width: 4, height: 2 },
    timestamp: 1491,
    allocationSize: vi.fn(() => 12),
    clone: vi.fn(() => clone),
    close: vi.fn(),
  };
  return { copy, layout, deliver, fail, clone, raw, frame: raw as unknown as VideoFrame };
}

test('只用原生复制，保留三个紧凑平面、源时间戳和尺寸，只归还克隆句柄', async () => {
  const { frame, raw, copy, clone, deliver, fail } = fixture();
  await copy.copy(frame);
  expect(raw.allocationSize.mock.calls).toEqual([[]]);
  expect(clone.copyTo.mock.calls[0]).toHaveLength(1);
  expect(deliver).toHaveBeenCalledExactlyOnceWith(new Uint8Array(12).fill(98), 1491, 4, 2);
  expect(fail).not.toHaveBeenCalled();
  expect(raw.close).not.toHaveBeenCalled();
  copy.reset();
  expect(clone.close).toHaveBeenCalledOnce();
});

test('颜色格式、可见区、容量和错位平面均不可直接发送，申请失败不能留下 clone', async () => {
  for (const fault of ['color', 'visible', 'capacity', 'allocate', 'offset', 'stride', 'throw', 'reject']) {
    const { frame, raw, copy, clone, deliver, fail, layout } = fixture();
    if (fault === 'color') raw.format = 'NV12';
    if (fault === 'visible') raw.visibleRect.height = 1;
    if (fault === 'capacity') raw.allocationSize.mockReturnValue(14);
    if (fault === 'allocate')
      raw.allocationSize.mockImplementation(() => {
        throw new Error('不支持');
      });
    if (fault === 'offset') layout[2]!.offset = 8;
    if (fault === 'stride') layout[1]!.stride = 4;
    if (fault === 'throw')
      clone.copyTo.mockImplementation(() => {
        throw new Error('同步复制失败');
      });
    if (fault === 'reject') clone.copyTo.mockRejectedValue(new Error('异步复制失败'));
    await copy.copy(frame);
    expect(fail).toHaveBeenCalledOnce();
    expect(deliver).not.toHaveBeenCalled();
    expect(raw.close).not.toHaveBeenCalled();
    expect(clone.close).toHaveBeenCalledTimes(['color', 'visible', 'capacity', 'allocate'].includes(fault) ? 0 : 1);
  }
});

test('101 后旧副本迟到成功或失败均不重建，新的同号帧独立完成', async () => {
  for (const reject of [false, true]) {
    const { copy, frame, clone, deliver, fail, layout } = fixture();
    let finish!: () => void;
    clone.copyTo.mockImplementationOnce(
      () =>
        new Promise((resolve, fail) => {
          finish = () => (reject ? fail(new Error('旧复制失败')) : resolve(layout));
        }),
    );
    const old = copy.copy(frame);
    copy.reset();
    expect(clone.close).toHaveBeenCalledOnce();
    const next = fixture();
    await copy.copy(next.frame);
    finish();
    await old;
    expect(deliver).toHaveBeenCalledOnce();
    expect(fail).not.toHaveBeenCalled();
    expect(clone.close).toHaveBeenCalledOnce();
    expect(next.clone.close).toHaveBeenCalledOnce();
  }
});

test('只接入 .090 旧软件分支，保留 112/130 与 115，禁止重复装配或跳过版本复核', () => {
  const source = readFileSync('vendor/sdk/js/worker/video.play.worker.js', 'utf8');
  const output = withSoftwareFrames(source);
  expect(output).not.toContain("clone.copyTo(data, { format: 'I420' })");
  expect(output).toContain('type: ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA, seq: g_yuvInFlightSeq, data: data');
  expect(output).toContain('case ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA_ACK:');
  expect(output).toContain('type: ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA, seq: g_demuxInFlightSeq');
  expect(output.split('icpSoftwareFrame.reset();')).toHaveLength(3);
  expect(() => withSoftwareFrames(output)).toThrow('边界');
  expect(() => withSoftwareFrames(source.replace('clone.copyTo(data', 'clone.copyTo(other'))).toThrow('已变化');
});
