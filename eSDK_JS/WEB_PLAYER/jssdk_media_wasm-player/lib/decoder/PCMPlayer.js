class PCMPlayer {
  constructor(option) {
    this.init(option);
  }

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
    };

    this.option = Object.assign({}, defaultOption, option);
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
        console.log("扬声器切换至:", deviceId);
      } catch (err) {
        console.error("切换扬声器失败:", err);
      }
    }
  }

  getConvertValue() {
    const inputCodecs = {
      Int8: 128,
      Int16: 32768,
      Int32: 2147483648,
      Float32: 1
    };
    if (!inputCodecs[this.option.inputCodec]) {
      throw new Error(
        'Invalid codec. Please use one of: Int8, Int16, Int32, Float32'
      );
    }
    return inputCodecs[this.option.inputCodec];
  }

  getTypedArray() {
    const typedArrays = {
      Int8: Int8Array,
      Int16: Int16Array,
      Int32: Int32Array,
      Float32: Float32Array
    };
    if (!typedArrays[this.option.inputCodec]) {
      throw new Error(
        'Invalid codec. Please use one of: Int8, Int16, Int32, Float32'
      );
    }
    return typedArrays[this.option.inputCodec];
  }

  initAudioContext() {
    // 与音频源保持同一采样率（8k），避免每个 40ms 分段在 AudioBufferSourceNode 内被独立重采样，
    // 分段边界的重采样器重启正是"毛刺/沙沙"的主要来源；整条流由浏览器在设备侧统一重采样一次
    try {
      this.audioCtx = new (window.AudioContext || window.webkitAudioContext)({
        sampleRate: this.option.sampleRate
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

  static isTypedArray(data) {
    return (
      (data.byteLength &&
        data.buffer &&
        data.buffer.constructor === ArrayBuffer) ||
      data.constructor === ArrayBuffer
    );
  }

  isSupported(data) {
    if (!PCMPlayer.isTypedArray(data)) {
      throw new Error('Please provide ArrayBuffer or any TypedArray');
    }
    return true;
  }

  feed(data) {
    this.isSupported(data);
    data = this.getFormattedValue(data);
    const tmp = new Float32Array(this.samples.length + data.length);
    tmp.set(this.samples, 0);
    tmp.set(data, this.samples.length);
    this.samples = tmp;
  }

  getFormattedValue(data) {
    if (data.constructor === ArrayBuffer) {
      data = new this.typedArray(data);
    } else {
      data = new this.typedArray(data.buffer);
    }

    const float32 = new Float32Array(data.length);
    for (let i = 0; i < data.length; i++) {
      float32[i] = data[i] / this.convertValue;
    }
    return float32;
  }

  volume(volume) {
    this.gainNode.gain.value = volume;
    console.log("设置扬声器音量",this.gainNode.gain.value)
  }

  getVolume() {
    return this.gainNode.gain.value;
  }

  destroy() {
    if (this.interval) {
      clearInterval(this.interval);
    }
    this.samples = null;
    if (this.audioCtx) {
      this.audioCtx.close();
      this.audioCtx = null;
    }
  }

  flush() {
    // 固定分段长度：40ms（8k 下 320 样点），不足一段不送，避免段长随定时器抖动
    const chunkSamples =
      Math.round((this.option.sampleRate * 0.04) / this.option.channels) *
      this.option.channels;
    if (!this.samples || this.samples.length < chunkSamples) return;

    const chunk = this.samples.subarray(0, chunkSamples);
    this.samples = this.samples.slice(chunkSamples);

    const bufferSource = this.audioCtx.createBufferSource();
    if (typeof this.option.onended === 'function') {
      bufferSource.onended = event => {
        this.option.onended(bufferSource, event);
      };
    }
    const length = chunk.length / this.option.channels;
    const audioBuffer = this.audioCtx.createBuffer(
      this.option.channels,
      length,
      this.option.sampleRate
    );

    for (let channel = 0; channel < this.option.channels; channel++) {
      const audioData = audioBuffer.getChannelData(channel);
      let offset = channel;
      for (let i = 0; i < length; i++) {
        audioData[i] = chunk[offset];
        offset += this.option.channels;
      }
    }

    // startTime 落后说明中间出现了播放缺口，本段开头做 2ms 淡入，避免缺口处咔哒声
    let gapReset = false;
    if (this.startTime < this.audioCtx.currentTime) {
      this.startTime = this.audioCtx.currentTime + this.option.startDelay;
      gapReset = true;
    }
    if (gapReset) {
      const fadeSamples = Math.min(
        Math.round(this.option.sampleRate * 0.002),
        length
      );
      const audioData = audioBuffer.getChannelData(0);
      for (let i = 0; i < fadeSamples; i++) {
        audioData[i] *= i / fadeSamples;
      }
    }

    bufferSource.buffer = audioBuffer;
    bufferSource.connect(this.gainNode);
    bufferSource.connect(this.analyserNode);
    bufferSource.start(this.startTime);
    this.startTime += audioBuffer.duration;
  }

  async pause() {
    await this.audioCtx.suspend();
  }

  async continue() {
    await this.audioCtx.resume();
  }

  bindAudioContextEvent() {
    if (typeof this.option.onstatechange === 'function') {
      this.audioCtx.onstatechange = event => {
        if (this.audioCtx) {
          this.option.onstatechange(this.audioCtx, event, this.audioCtx.state);
        }
      };
    }
  }
}

export default PCMPlayer;
