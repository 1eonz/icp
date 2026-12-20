/**
 * .090 解码页端的 114，同步透传回调可以先于本地排程结束通话。这里用相同的媒体编号、
 * 独立的播放器对象验证归属，不使用真实 Worker、Web Audio 或服务器。
 */
import { expect, test, vi } from 'vitest';
import { capturePcmListeners, playDecodedPcm } from '@/sdk/bridge/pcm-delivery';

/** 两种 114 都按原第四参数 1 调用播放器。pts 保留原数值，不能在这里换算成设备时间。 */
function input() {
  const start = Uint8Array.of(0, 8, 0, 16);
  return { start, size: start.length, pts: 767 };
}

/** 没有透传配置时也能直接播放。常规单路不需要给每个音频包复制一份播放器列表。 */
test('单个播放器只借用本次输入，透传后被同号替换不能让新播放器吃到原包', () => {
  const previous = { handleAudioData: vi.fn() };
  const current = { handleAudioData: vi.fn() };
  const link = { videoPlayers: [previous] };
  const listeners = capturePcmListeners(link);
  const packet = input();
  expect(listeners).toBe(previous);
  playDecodedPcm(link, listeners, packet);
  expect(previous.handleAudioData).toHaveBeenCalledExactlyOnceWith(packet.start, 4, 767, 1);
  expect(previous.handleAudioData.mock.calls[0]![0]).toBe(packet.start);

  link.videoPlayers = [current];
  playDecodedPcm(link, listeners, packet);
  expect(previous.handleAudioData).toHaveBeenCalledOnce();
  expect(current.handleAudioData).not.toHaveBeenCalled();
  playDecodedPcm(link, capturePcmListeners(link), packet);
  expect(current.handleAudioData).toHaveBeenCalledExactlyOnceWith(packet.start, 4, 767, 1);
});

/** 连接已空或从未拥有播放端时，迟到包不能创建播放器。关闭后仍留着播放器数组也不能继续调用。 */
test('空连接、仅采集和透传期间断链均跳过本地交付', () => {
  const reader = { handleAudioData: vi.fn() };
  const link = { videoPlayers: [reader], closedByRelease: true };
  for (const item of [null, undefined, {}, { videoPlayers: [] }, link]) {
    expect(capturePcmListeners(item)).toBeUndefined();
    playDecodedPcm(item, reader, input());
  }
  expect(reader.handleAudioData).not.toHaveBeenCalled();
});

test('首位回调移除自己和末位，原第二位仍可消费本包，新增窗口从下一包开始', () => {
  const added = { handleAudioData: vi.fn() };
  const middle = { handleAudioData: vi.fn() };
  const last = { handleAudioData: vi.fn() };
  const first = {
    handleAudioData: vi.fn(() => {
      link.videoPlayers.splice(0, 1);
      link.videoPlayers.splice(1, 1, added);
    }),
  };
  const link = { videoPlayers: [first, middle, last] };
  playDecodedPcm(link, capturePcmListeners(link), input());
  expect(first.handleAudioData).toHaveBeenCalledOnce();
  expect(middle.handleAudioData).toHaveBeenCalledOnce();
  expect(last.handleAudioData).not.toHaveBeenCalled();
  expect(added.handleAudioData).not.toHaveBeenCalled();
  playDecodedPcm(link, capturePcmListeners(link), input());
  expect(middle.handleAudioData).toHaveBeenCalledTimes(2);
  expect(added.handleAudioData).toHaveBeenCalledOnce();
});

test('播放器同步结束整条连接或抛错后不再续发，原异常仍由调用者收到', () => {
  const second = { handleAudioData: vi.fn() };
  const link = {
    videoPlayers: [
      {
        handleAudioData: () => {
          link.closedByRelease = true;
        },
      },
      second,
    ],
    closedByRelease: false,
  };
  playDecodedPcm(link, capturePcmListeners(link), input());
  expect(second.handleAudioData).not.toHaveBeenCalled();
  const failure = new Error('原播放器拒绝');
  link.closedByRelease = false;
  link.videoPlayers[0]!.handleAudioData = () => {
    throw failure;
  };
  expect(() => playDecodedPcm(link, capturePcmListeners(link), input())).toThrow(failure);
  expect(second.handleAudioData).not.toHaveBeenCalled();
});
