/**
 * 为正在播放的通话试开下一台扬声器。切换中的候选设备不接收 PCM，挂断、再次切换或失败时独立关闭。
 * 页面每次只读取 player.pcmPlayer，整个过程始终有一个可用输出。对外保留 Promise<void>。
 */
import PCMPlayer from './PCMPlayer.js';
import { browserProbe } from '../../lifecycle/browser-wait.ts';

const opening = new WeakMap();

/** 关闭可能只完成了一部分的音频图。旧声卡回收失败不能撤回已经就绪的新设备。 */
function closeOutput(output) {
  try {
    output.destroy();
  } catch (error) {
    console.warn('[MspPlayer] 关闭音频输出失败', error?.name);
  }
}

/** 立即撤销等待 setSinkId 或暂停的上下文，同时唤醒未完成的切换。迟到的拒绝由 race 接收。 */
export function cancelSpeaker(player) {
  const candidate = opening.get(player);
  if (!candidate) return;
  opening.delete(player);
  candidate.cancel();
  closeOutput(candidate.output);
}

/** 新设备成功选中后继承交接瞬间的音量和暂停状态，失败时保留原声卡、时钟和待播放队列。 */
export async function switchOutput(player, deviceId) {
  cancelSpeaker(player);
  const previous = player.pcmPlayer;
  if (!previous || player.stopStatus) return;
  let candidate;
  try {
    const { inputCodec, channels, sampleRate, flushTime, maxDelay } = player.audioConfig;
    const output = new PCMPlayer({ inputCodec, channels, sampleRate, flushTime, maxDelay });
    let cancel;
    const cancelled = new Promise((resolve) => {
      cancel = () => resolve(false);
    });
    candidate = { output, cancel };
    opening.set(player, candidate);
    const current = () => opening.get(player) === candidate && player.pcmPlayer === previous && !player.stopStatus;
    // 切到已选定的设备无需用户确认。设备驱动一直不应答时也要归还候选声卡及其音频刷新定时器。
    const wait = (operation) => browserProbe(Promise.race([operation, cancelled]));
    // 初始声卡仍由 PCMPlayer 自身设置；换设备在此明确等待一次，避免只靠不保证触发的状态变化事件。
    if (deviceId) await wait(output.audioCtx.setSinkId(deviceId));
    if (!current()) return;
    if (player.pauseStatus) {
      await wait(output.pause());
      if (!current()) return;
      if (!player.pauseStatus) await wait(output.continue());
    }
    if (!current()) return;
    output.volume(previous.getVolume());
    output.option.deviceId = deviceId;
    opening.delete(player);
    player.pcmPlayer = output;
    closeOutput(previous);
  } catch (error) {
    console.warn('[MspPlayer] 无法切换扬声器', error?.name);
  } finally {
    if (candidate && opening.get(player) === candidate) cancelSpeaker(player);
  }
}
