/**
 * 浏览器音频渲染线程的独立处理器，以原始源码内联进 msp-plugin.js，不额外发布脚本。
 * 麦克风 Float32 单声道按原节拍线性降采样，混入 0.5 秒按键音后转成有符号 16 位 PCM。
 */
class PcmCaptureProcessor extends AudioWorkletProcessor {
  /** 初始化输入输出比、保留样本和由主线程驱动的双音多频按键状态。 */
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.targetSampleRate = opts.targetSampleRate || 8000;
    this.enableCompressor = !!opts.enableCompressor;
    // 浏览器一次通常给 128 个采样。用固定工作区跨批次保留末尾，避免每个音频渲染周期复制此前整段历史。
    this.ratio = sampleRate / this.targetSampleRate;
    this.minSamples = Math.max(Math.floor(this.ratio * 320), 128);
    this.samples = new Float32Array(this.minSamples + 128);
    this.pending = 0;
    this.resampled = new Float32Array(Math.ceil(this.samples.length / this.ratio));
    // DTMF 状态（由主线程 port 消息驱动）
    this.dtmfActive = false;
    this.dtmfStartPos = 0; // DTMF 起始已输出样本位置
    this.dtmfLow = 941;
    this.dtmfHigh = 1477;
    this.outSampleCount = 0; // 已输出样本累计数
    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === 'dtmf') {
        this.dtmfActive = true;
        this.dtmfLow = d.low || 941;
        this.dtmfHigh = d.high || 1477;
        this.dtmfStartPos = this.outSampleCount;
      }
    };
  }
  /** 线性插值沿用原取整位置及块尾补零规则。返回视图只在本次 process 有效，剩余输入原地移到开头。 */
  resample(size) {
    const count = Math.floor(size / this.ratio);
    for (let i = 0; i < count; i++) {
      const pos = i * this.ratio;
      const index = Math.floor(pos);
      const first = this.samples[index] || 0;
      const next = index + 1 < size ? this.samples[index + 1] || 0 : 0;
      this.resampled[i] = first + (next - first) * (pos - index);
    }
    const consumed = Math.floor(count * this.ratio);
    this.samples.copyWithin(0, consumed, size);
    this.pending = size - consumed;
    return this.resampled.subarray(0, count);
  }

  /** 浏览器音频线程入口。只向主线程转交独占 Int16 PCM，未攒够一块时保留当前处理器。 */
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    // 目标采样率相同时沿用浏览器原本的提交节拍。输入是浏览器借出的只读视图，按键音不能直接写回。
    let ch = input[0];
    if (this.ratio !== 1) {
      const size = this.pending + ch.length;
      if (size > this.samples.length) {
        // 某些浏览器会给更长的渲染块。只在首次遇到新上限时扩容，不把已消费的部分带入下一轮。
        const grown = new Float32Array(this.minSamples + ch.length);
        grown.set(this.samples.subarray(0, this.pending));
        this.samples = grown;
        this.resampled = new Float32Array(Math.ceil(grown.length / this.ratio));
      }
      this.samples.set(ch, this.pending);
      this.pending = size;
      if (size < this.minSamples) return true;
      ch = this.resample(size);
    } else if (this.dtmfActive) {
      ch = ch.slice();
    }

    // DTMF 混音（0.5 秒，音量 0.3，与 ScriptProcessor 路径一致）
    if (this.dtmfActive) {
      const dtmfDuration = Math.floor(0.5 * this.targetSampleRate);
      for (let i = 0; i < ch.length; i++) {
        const t = (this.outSampleCount + i - this.dtmfStartPos) / this.targetSampleRate;
        if (t >= 0 && t < 0.5) {
          ch[i] += 0.3 * (Math.sin(2 * Math.PI * this.dtmfLow * t) + Math.sin(2 * Math.PI * this.dtmfHigh * t));
        }
      }
      if (this.outSampleCount + ch.length - this.dtmfStartPos >= dtmfDuration) {
        this.dtmfActive = false;
      }
    }
    this.outSampleCount += ch.length;

    // Float32 → Int16（与原 ScriptProcessor 路径相同的削波/软压逻辑）
    const pcm = new Int16Array(ch.length);
    for (let i = 0; i < ch.length; i++) {
      let s = ch[i];
      if (this.enableCompressor) {
        if (Math.abs(s) > 0.8) {
          s = Math.sign(s) * (0.8 + Math.tanh(Math.abs(s) - 0.8));
        }
        pcm[i] = Math.floor(s * 0x6000);
      } else {
        if (s > 1) s = 1;
        else if (s < -1) s = -1;
        pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
    }

    // 转移所有权，避免结构化克隆拷贝开销
    this.port.postMessage(pcm.buffer, [pcm.buffer]);
    return true;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
