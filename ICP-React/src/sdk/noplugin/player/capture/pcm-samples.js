/**
 * 主线程回退和文件源的样本处理。保留原线性插值、双音多频按键音、削波、量化和时钟单位。
 * AudioWorklet 在独立的音频线程工作，使用自身的连续重采样区，不能把两个线程的剩余样本合并。
 */

// 双音多频按键按电话键盘排列，行选低频、列选高频，单位 Hz。主线程混音和工作线程消息使用同一对数值。
const keypad = ['123A', '456B', '789C', '*0#D'];
const rowHz = [697, 770, 852, 941];
const columnHz = [1209, 1336, 1477, 1633];

/** 原接口只认单个字符。数字、空串和多字符不能隐式转换或被当作子串匹配。 */
export function keyToneFrequencies(key) {
  if (typeof key !== 'string' || key.length !== 1) return;
  for (const [row, keys] of keypad.entries()) {
    const column = keys.indexOf(key);
    if (column >= 0) return { low: rowHz[row], high: columnHz[column] };
  }
}

/** 以设备实际采样率为输入。块尾沿用原来的逐块向下取整与补零规则，不跨回调改变采样个数。 */
function resampleInput(data, sourceRate, targetRate) {
  const ratio = sourceRate / targetRate;
  const result = new Float32Array(Math.floor(data.length / ratio));
  for (let i = 0; i < result.length; i++) {
    const position = i * ratio;
    const left = Math.floor(position);
    const first = data[left] || 0;
    const second = data[left + 1] || 0;
    result[i] = first + (second - first) * (position - left);
  }
  return result;
}

/** 音频时钟以秒为单位。按键音持续半秒，在重采样后的目标频率上混合，不能使用声卡输入频率。 */
function mixKeyTone(recorder, samples) {
  const currentTime = recorder.audioContext.currentTime;
  if (currentTime >= recorder.dtmfStartTime + 0.5) {
    recorder.isDTMFActive = false;
    return;
  }
  const elapsed = currentTime - recorder.dtmfStartTime;
  for (let i = 0; i < samples.length; i++) {
    const time = elapsed + i / recorder.config.sampleRate;
    const low = Math.sin(2 * Math.PI * recorder.lowfreq * time);
    const high = Math.sin(2 * Math.PI * recorder.highfreq * time);
    samples[i] += 0.3 * (low + high);
  }
}

/** 生成一份独占的有符号 16 位 PCM，保留旧版软削波系数、正负满幅差和向下取整方式。 */
export function quantizePcm(input, compress) {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    let value = input[i];
    if (compress) {
      if (Math.abs(value) > 0.8) value = Math.sign(value) * (0.8 + Math.tanh(Math.abs(value) - 0.8));
      output[i] = Math.floor(value * 0x6000);
    } else {
      if (value > 1) value = 1;
      else if (value < -1) value = -1;
      output[i] = value < 0 ? value * 0x8000 : value * 0x7fff;
    }
  }
  return output;
}

/** 输入仅在当前音频事件内可用。按键音混合时不能改写浏览器借出的原始通道。 */
export function microphoneSamples(recorder, input) {
  let samples = input;
  const { sourceSampleRate, config } = recorder;
  if (recorder.needResample && sourceSampleRate !== config.sampleRate) {
    samples = resampleInput(input, sourceSampleRate, config.sampleRate);
  }
  if (recorder.isDTMFActive) {
    if (samples === input) samples = input.slice();
    mixKeyTone(recorder, samples);
  }
  return quantizePcm(samples, config.enableCompressor);
}

/** 只在原诊断开关开启时每 50 批计算一次均方根和峰值，不保留原始录音，禁用本地存储时静默退出。 */
export function logInputLevel(recorder, samples) {
  if (recorder._diagEnabled === undefined) {
    try {
      recorder._diagEnabled = localStorage.getItem('msp_audio_diag') === '1';
    } catch {
      recorder._diagEnabled = false;
    }
  }
  if (!recorder._diagEnabled) return;
  recorder._diagFrameCount = (recorder._diagFrameCount || 0) + 1;
  if (recorder._diagFrameCount % 50 !== 1) return;
  let squares = 0;
  let peak = 0;
  for (const sample of samples) {
    const value = sample / 32768;
    squares += value * value;
    peak = Math.max(peak, Math.abs(value));
  }
  const rms = Math.sqrt(squares / samples.length);
  console.log(
    '[AudioRecorder][diag] uplink rms=' +
      rms.toFixed(4) +
      ' peak=' +
      peak.toFixed(3) +
      ' dbfs=' +
      (20 * Math.log10(Math.max(rms, 1e-9))).toFixed(1) +
      ' ctx=' +
      recorder.audioContext.sampleRate +
      'Hz ec=' +
      (recorder.mediaStream ? 'on' : '?'),
  );
}
