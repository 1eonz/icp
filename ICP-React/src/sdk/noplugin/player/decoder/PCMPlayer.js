/** 音频输出适配。采集格式、通道数与采样率由播放器传入。 */
import { finishPlayerStop } from '../../../bridge/retire-link.ts';
import { createCallAudio } from '../../lifecycle/call-audio.ts';

class PCMPlayer {
  /** 构造当前扬声器的播放节点。途中失败须撤销已创建的定时器和上下文。 */
  constructor(option) {
    try {
      this.init(option);
      this.output = createCallAudio(this.option, this.audioCtx, this.gainNode, this.analyserNode);
    } catch (error) {
      // init 可能在设备创建前已绑定 interval。尚未交给播放器的实例由构造器回滚。
      this.destroy();
      throw error;
    }
  }

  /** 按旧选项初始化采样、增益和刷新节拍。startDelay、maxDelay 使用秒，flushTime 使用毫秒。 */
  init(option) {
    const defaultOption = {
      inputCodec: 'Int16',
      channels: 1,
      sampleRate: 8000,
      flushTime: 20,
      fftSize: 2048,
      volume: 0.1,
      deviceId: null,
      startDelay: 0.05,
      // 待播音频（缓存中 + 已排期）的总时长上限（秒），超过时丢弃最旧的音频
      maxDelay: 0.35,
    };

    this.option = Object.assign({}, defaultOption, option);
    // 初次播放和换扬声器都会转发 audioConfig.flushTime。缺省字段会覆盖上面的 20 ms，
    // 导致浏览器频繁唤醒且无法识别标准通话。显式传 0 或其它节拍仍交给原兼容分支。
    if (this.option.flushTime === undefined) this.option.flushTime = defaultOption.flushTime;
    // 延迟上限沿用原规则，缺省或没有正数预算时恢复默认值。
    if (!(this.option.maxDelay > 0)) {
      this.option.maxDelay = defaultOption.maxDelay;
    }
    // 非标准音频配置仍由原 onended 回调驱动，每个节点都必须能在换扬声器或挂断时解除引用。
    this.sources = new Set();
    this.samples = new Float32Array();
    this.interval = setInterval(this.flush.bind(this), this.option.flushTime);
    this.convertValue = this.getConvertValue();
    this.typedArray = this.getTypedArray();
    this.initAudioContext();
    this.bindAudioContextEvent();
  }

  // 设置输出设备
  async setOutputDevice(deviceId) {
    if (this.audioCtx && deviceId) {
      try {
        // 设置音频设备
        await this.audioCtx.setSinkId(deviceId);
      } catch (err) {
        console.error('切换扬声器失败:', err);
      }
    }
  }

  /** 根据输入采样类型取归一化除数，保留旧默认编码行为。 */
  getConvertValue() {
    const inputCodecs = {
      Int8: 128,
      Int16: 32768,
      Int32: 2147483648,
      Float32: 1,
    };
    if (!inputCodecs[this.option.inputCodec]) {
      throw new Error('Invalid codec. Please use one of: Int8, Int16, Int32, Float32');
    }
    return inputCodecs[this.option.inputCodec];
  }

  /** 返回与 inputCodec 对应的样本视图构造器。 */
  getTypedArray() {
    const typedArrays = {
      Int8: Int8Array,
      Int16: Int16Array,
      Int32: Int32Array,
      Float32: Float32Array,
    };
    if (!typedArrays[this.option.inputCodec]) {
      throw new Error('Invalid codec. Please use one of: Int8, Int16, Int32, Float32');
    }
    return typedArrays[this.option.inputCodec];
  }

  /** 按请求的采样率打开音频设备。浏览器不支持时回退到默认采样率，仍按输入音频速率创建播放块。 */
  initAudioContext() {
    // 优先让设备时钟和输入采样率一致，降低逐段重采样在块边界产生杂音的风险。
    // 浏览器若拒绝该频率，由默认上下文负责重采样，实际听感仍需用目标声卡对照。
    try {
      this.audioCtx = new (window.AudioContext || window.webkitAudioContext)({
        sampleRate: this.option.sampleRate,
      });
    } catch (e) {
      console.warn('create AudioContext with sampleRate failed, fallback to default', e);
      this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    this.gainNode = this.audioCtx.createGain();
    this.gainNode.gain.value = this.option.volume;
    this.gainNode.connect(this.audioCtx.destination);
    this.startTime = this.audioCtx.currentTime + this.option.startDelay;
    this.analyserNode = this.audioCtx.createAnalyser();
    this.analyserNode.fftSize = this.option.fftSize;
    this.audioCtx.onstatechange = () => {
      if (this.option.deviceId) {
        this.setOutputDevice(this.option.deviceId);
      }
    };
  }

  /** 沿用旧的可播放数据判断，识别 ArrayBuffer 和有底层缓冲的视图。 */
  static isTypedArray(data) {
    return (
      (data.byteLength && data.buffer && data.buffer.constructor === ArrayBuffer) || data.constructor === ArrayBuffer
    );
  }

  /** 不支持的格式沿用原接口的同步异常，避免按未知字节序播放。 */
  isSupported(data) {
    if (!PCMPlayer.isTypedArray(data)) {
      throw new Error('Please provide ArrayBuffer or any TypedArray');
    }
    return true;
  }

  /** 将一块输入样本交给当前调度器。设备已退出时忽略迟到输入，不保存调用方的临时缓冲。 */
  feed(data) {
    if (this.closed) return;
    this.isSupported(data);
    if (this.output) {
      // 调度器同步存入本路环形缓冲，只读有效样本范围。WASM 子视图不能按整块底层堆重建。
      this.output.push(data instanceof Int16Array ? data : this.getFormattedValue(data));
      return;
    }
    const incoming = this.getFormattedValue(data);
    const chunk = Math.round((this.option.sampleRate * 0.04) / this.option.channels) * this.option.channels;
    const budget = this.option.maxDelay * this.option.sampleRate * this.option.channels;
    const total = this.samples.length + incoming.length;
    // 自定义 onended 等兼容路径也要在收包时限长。按原 40 ms 整块舍弃最早部分，不改变剩余块的声道边界。
    let discard = 0;
    if (chunk > 0 && Number.isFinite(budget) && total > budget + chunk)
      discard = Math.floor((total - budget) / chunk) * chunk;
    const next = new Float32Array(total - discard);
    const retained = this.samples.subarray(discard);
    next.set(retained);
    next.set(incoming.subarray(Math.max(0, discard - this.samples.length)), retained.length);
    this.samples = next;
  }

  /** 兼容独立播放的多种采样类型。以视图的字节边界和对齐要求构造样本，避免播放相邻的无关字节。 */
  getFormattedValue(data) {
    if (data.constructor === ArrayBuffer) {
      data = new this.typedArray(data);
    } else {
      const size = this.typedArray.BYTES_PER_ELEMENT;
      const length = Math.floor(data.byteLength / size);
      if (data.byteOffset % size === 0) data = new this.typedArray(data.buffer, data.byteOffset, length);
      else data = new this.typedArray(new Uint8Array(data.buffer, data.byteOffset, length * size).slice().buffer);
    }

    const float32 = new Float32Array(data.length);
    for (let i = 0; i < data.length; i++) {
      float32[i] = data[i] / this.convertValue;
    }
    return float32;
  }

  /** 写入本路增益节点的线性音量。 */
  volume(volume) {
    this.gainNode.gain.value = volume;
  }

  /** 读取本路实际设置的线性增益。 */
  getVolume() {
    return this.gainNode.gain.value;
  }

  /** 先让迟到的 feed/flush 失效，再断开活动节点，最后释放设备。快速换扬声器时不能操作新上下文。 */
  destroy() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.interval);
    const output = this.output;
    const context = this.audioCtx;
    this.output = this.samples = this.audioCtx = null;
    if (context) context.onstatechange = null;
    finishPlayerStop([
      () => output?.destroy(),
      ...Array.from(this.sources || [], (source) => () => this.releaseSource(source, true)),
      () => this.gainNode?.disconnect?.(),
      () => this.analyserNode?.disconnect?.(),
      () => {
        if (context && context.state !== 'closed') context.close()?.catch?.(() => {});
      },
    ]);
  }

  /** 已自然结束的节点只断开一次；提前挂断先摘回调再 stop，不能向重开后的设备发送结束通知。 */
  releaseSource(source, abort) {
    if (!this.sources.delete(source)) return;
    source.onended = null;
    try {
      if (abort) source.stop();
    } finally {
      source.disconnect?.();
    }
  }

  /** 设备每个 flushTime 毫秒触发一次。实时音频由统一调度器按设备时钟排程，特殊参数保持原回调形式。 */
  flush() {
    if (this.closed) return;
    if (this.output) {
      if (this.audioCtx.state === 'running') this.output.scheduleNext();
      return;
    }
    // 固定分段长度：40ms（8k 下 320 样点），不足一段不送，避免段长随定时器抖动
    const chunkSamples = Math.round((this.option.sampleRate * 0.04) / this.option.channels) * this.option.channels;
    if (!this.samples || this.samples.length < chunkSamples) return;

    // startTime 落后说明中间出现了播放缺口，本段开头做 2ms 淡入，避免缺口处咔哒声
    let fadeIn = false;
    if (this.startTime < this.audioCtx.currentTime) {
      this.startTime = this.audioCtx.currentTime + this.option.startDelay;
      fadeIn = true;
    }

    // 延迟控制：缓存中与已排期的音频总时长超过 maxDelay 时丢弃最旧的音频。
    // 音频只按到达顺序排期播放，起呼突发、主线程卡顿积压的音频若不丢弃，
    // 其时长会成为整通通话一直保持的延迟
    // samples 为交织存储，每秒样本数 = 采样率 × 声道数
    const samplesPerSec = this.option.sampleRate * this.option.channels;
    const scheduledSamples = Math.max(0, this.startTime - this.audioCtx.currentTime) * samplesPerSec;
    const excessSamples = this.samples.length + scheduledSamples - this.option.maxDelay * samplesPerSec;
    if (excessSamples > 0) {
      const dropSamples = Math.ceil(excessSamples / chunkSamples) * chunkSamples;
      this.samples = this.samples.slice(dropSamples);
      fadeIn = true;
      if (this.samples.length < chunkSamples) return;
    }

    const chunk = this.samples.subarray(0, chunkSamples);
    this.samples = this.samples.slice(chunkSamples);

    const length = chunk.length / this.option.channels;
    const audioBuffer = this.audioCtx.createBuffer(this.option.channels, length, this.option.sampleRate);

    for (let channel = 0; channel < this.option.channels; channel++) {
      const audioData = audioBuffer.getChannelData(channel);
      let offset = channel;
      for (let i = 0; i < length; i++) {
        audioData[i] = chunk[offset];
        offset += this.option.channels;
      }
    }

    if (fadeIn) {
      const fadeSamples = Math.min(Math.round(this.option.sampleRate * 0.002), length);
      const audioData = audioBuffer.getChannelData(0);
      for (let i = 0; i < fadeSamples; i++) {
        audioData[i] *= i / fadeSamples;
      }
    }

    const bufferSource = this.audioCtx.createBufferSource();
    this.sources.add(bufferSource);
    bufferSource.onended = (event) => {
      // 自然结束和挂断可能先后抵达。已撤销的旧处理器不得向宿主重复报告结束。
      if (!this.sources.has(bufferSource)) return;
      try {
        if (!this.closed && typeof this.option.onended === 'function') this.option.onended(bufferSource, event);
      } finally {
        this.releaseSource(bufferSource, false);
      }
    };
    try {
      bufferSource.buffer = audioBuffer;
      bufferSource.connect(this.gainNode);
      bufferSource.connect(this.analyserNode);
      bufferSource.start(this.startTime);
    } catch (error) {
      this.releaseSource(bufferSource, false);
      throw error;
    }
    this.startTime += audioBuffer.duration;
  }

  /** 暂停本路设备时钟，保留浏览器返回的异步失败。 */
  async pause() {
    await this.audioCtx.suspend();
  }

  /** 恢复本路设备时钟，仍受浏览器用户手势限制。 */
  async continue() {
    await this.audioCtx.resume();
  }

  /** 只在提供自定义状态回调时按旧方式覆盖设备状态处理器。 */
  bindAudioContextEvent() {
    if (typeof this.option.onstatechange === 'function') {
      this.audioCtx.onstatechange = (event) => {
        if (this.audioCtx) {
          this.option.onstatechange(this.audioCtx, event, this.audioCtx.state);
        }
      };
    }
  }
}

export default PCMPlayer;
