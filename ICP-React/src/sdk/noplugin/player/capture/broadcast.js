/**
 * 普通 WAV 和 AMR 广播按旧版每 300 ms 检查是否可以播放下一次。静默保活使用单次加载与循环播放，
 * 由录音器独立处理首包超时。两者不能共用计时器，也不能因上一代下载迟到而停止本代播放。
 */
const pollMs = 300;

/** 当前代加载失败取消本次周期任务。结束后不更改对外成功和失败回调。 */
function stopPolling(recorder, current, message, error) {
  if (!current()) return;
  console.error(message, error);
  if (recorder.sendWavTime) clearInterval(recorder.sendWavTime);
  recorder.sendWavTime = null;
}

/** 原播放结束事件会重新允许下一次加载。请求、解码和交付各自检查调用资格，避免换源后使用旧的上下文。 */
function loadWav(recorder, current) {
  fetch(recorder.audioSourceContent)
    .then((response) => (current() ? response.arrayBuffer() : undefined))
    .then((data) => (current() ? recorder.audioContext.decodeAudioData(data) : undefined))
    .then((audio) => {
      if (current()) recorder.processAndSendPcmFloat32(audio);
    })
    .catch((error) => stopPolling(recorder, current, 'WAV 源加载失败:', error));
}

/** AMR 使用上级原来加载的解码器。按原采样率把单声道样本交给浏览器缓冲区，不保留解码器和历史音源。 */
async function loadAmr(recorder, current) {
  try {
    const binary = atob(recorder.audioSourceContent);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const amr = new AMR();
    const samples = await amr.decode(bytes);
    if (!current()) return;
    const audio = recorder.audioContext.createBuffer(1, samples.length, recorder.config.sampleRate);
    const channel = audio.getChannelData(0);
    for (let i = 0; i < samples.length; i++) channel[i] = samples[i];
    recorder.processAndSendPcmFloat32(audio);
  } catch (error) {
    stopPolling(recorder, current, '转换失败:', error);
  }
}

/** 为普通广播安装一次检查任务。第一次播放仍在原轮询周期之后，stop 和 close 的职责由录音器保持。 */
export function startBroadcast(recorder, current) {
  const load = recorder.audioSourceType === 'file.wav' ? loadWav : loadAmr;
  recorder.isPlayable = true;
  recorder.sendWavTime = setInterval(() => {
    if (!current() || !recorder.isPlayable) return;
    recorder.isPlayable = false;
    load(recorder, current);
  }, pollMs);
}
