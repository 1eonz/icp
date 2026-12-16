/**
 * 音频录制和处理类
 * 基于 ScriptProcessorNode 实现音频录制和PCM格式转换
 */
export class AudioRecorder {
  constructor(config = {}) {
    this.config = {
      sampleRate: 8000,
      channelCount: 1,
      enableCompressor: true, // 添加开关控制是否启用压缩器
      ...config
    };

    // 如果启用压缩器且提供了压缩器设置，则使用提供的设置，否则使用默认值
    if (this.config.enableCompressor) {
      this.config.compressorSettings = {
        threshold: -24,
        knee: 30,
        ratio: 12,
        attack: 0.003,
        release: 0.25,
        ...(config.compressorSettings || {})
      };
      this.config.gainValue = config.gainValue || 0.7;
    }

    this.status = 'inactive'; // 'inactive' | 'recording' | 'paused'
    this.audioContext = null;
    this.mediaStream = null;
    this.scriptProcessor = null;
    this.sourceNode = null;
    this.gainNode = null;
    this.compressorNode = null;

    // PCM数据缓冲
    this.pcmBuffer = [];

    // 回调函数
    this.onProcess = config.onProcess || null;
    this.onError = config.onError || null;
  }

  /**
   * 打开录音设备
   * @param {Function} successCallback 成功回调
   * @param {Function} errorCallback 错误回调
   */
  async open(successCallback, errorCallback) {
    try {
      // 如果提供了外部音频流，直接使用
      const stream = this.config.sourceStream;
      if (!stream) {
        errorCallback?.('No audio stream provided');
        return;
      }

      this.mediaStream = stream;

      // 创建音频上下文,直接设置采样率为8000
      this.audioContext = new (window.AudioContext ||
        window.webkitAudioContext)({
        sampleRate: this.config.sampleRate,
        latencyHint: 'interactive'
      });

      // 创建音频处理节点
      this.sourceNode = this.audioContext.createMediaStreamSource(stream);
      this.gainNode = this.audioContext.createGain();
      this.gainNode.gain.value = this.config.enableCompressor
        ? this.config.gainValue
        : 1.0;

      if (this.config.enableCompressor) {
        // 创建压缩器节点
        this.compressorNode = this.audioContext.createDynamicsCompressor();
        const comp = this.compressorNode;
        comp.threshold.value = this.config.compressorSettings.threshold;
        comp.knee.value = this.config.compressorSettings.knee;
        comp.ratio.value = this.config.compressorSettings.ratio;
        comp.attack.value = this.config.compressorSettings.attack;
        comp.release.value = this.config.compressorSettings.release;
      }

      // 创建 ScriptProcessorNode
      this.scriptProcessor = this.audioContext.createScriptProcessor(
        4096,
        1,
        1
      );

      // 处理音频数据
      this.scriptProcessor.onaudioprocess = audioProcessingEvent => {
        if (this.status !== 'recording') return;

        const inputBuffer = audioProcessingEvent.inputBuffer;
        const inputData = inputBuffer.getChannelData(0);
        const pcmData = new Int16Array(inputData.length);

        for (let i = 0; i < inputData.length; i++) {
          let sample = inputData[i];

          if (this.config.enableCompressor) {
            // 启用压缩器时使用软削波处理
            if (Math.abs(sample) > 0.8) {
              sample =
                Math.sign(sample) * (0.8 + Math.tanh(Math.abs(sample) - 0.8));
            }
            pcmData[i] = Math.floor(sample * 0x6000);
          } else {
            // 不启用压缩器时使用原来的处理方式
            if (sample > 1) sample = 1;
            else if (sample < -1) sample = -1;
            pcmData[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
          }
        }

        // 存储PCM数据
        this.pcmBuffer.push(pcmData);

        // 调用处理回调
        if (this.onProcess) {
          this.onProcess(
            [pcmData],
            this._calculatePowerLevel(pcmData),
            this._calculateDuration(),
            this.config.sampleRate,
            this.pcmBuffer.length - 1
          );
        }
      };

      // 根据是否启用压缩器来配置音频处理链
      if (this.config.enableCompressor) {
        this.sourceNode
          .connect(this.compressorNode)
          .connect(this.gainNode)
          .connect(this.scriptProcessor)
          .connect(this.audioContext.destination);
      } else {
        this.sourceNode
          .connect(this.gainNode)
          .connect(this.scriptProcessor)
          .connect(this.audioContext.destination);
      }

      if (successCallback) successCallback();
    } catch (error) {
      if (errorCallback) errorCallback(error.message);
      if (this.onError) this.onError(error);
    }
  }

  /**
   * 开始录音
   */
  start() {
    if (this.status !== 'inactive') {
      throw new Error('录音已经开始');
    }

    this.status = 'recording';
    this.pcmBuffer = [];

    if (this.config.enableCompressor) {
      this.sourceNode
        .connect(this.compressorNode)
        .connect(this.gainNode)
        .connect(this.scriptProcessor)
        .connect(this.audioContext.destination);
    } else {
      this.sourceNode
        .connect(this.gainNode)
        .connect(this.scriptProcessor)
        .connect(this.audioContext.destination);
    }
  }

  /**
   * 暂停录音
   */
  pause() {
    if (this.status === 'recording') {
      this.status = 'paused';
      this.scriptProcessor.disconnect();
    }
  }

  /**
   * 恢复录音
   */
  resume() {
    if (this.status === 'paused') {
      this.status = 'recording';
      if (this.config.enableCompressor) {
        this.sourceNode
          .connect(this.compressorNode)
          .connect(this.gainNode)
          .connect(this.scriptProcessor)
          .connect(this.audioContext.destination);
      } else {
        this.sourceNode
          .connect(this.gainNode)
          .connect(this.scriptProcessor)
          .connect(this.audioContext.destination);
      }
    }
  }

  /**
   * 停止录音
   */
  stop() {
    this.status = 'inactive';
    if (this.scriptProcessor) {
      this.scriptProcessor.disconnect();
    }
  }

  /**
   * 关闭录音
   */
  close() {
    this.stop();
    if (this.audioContext && this.audioContext.state !== 'closed') {
      this.audioContext.close();
    }
    this.audioContext = null;
    this.sourceNode = null;
    this.gainNode = null;
    this.scriptProcessor = null;
  }

  /**
   * 计算音量级别
   * @private
   */
  _calculatePowerLevel(audioData) {
    let sum = 0;
    for (let i = 0; i < audioData.length; i++) {
      const normalized = audioData[i] / 32768.0; // 将 Int16 转换回 [-1,1] 范围
      sum += normalized * normalized;
    }
    const rms = Math.sqrt(sum / audioData.length);
    return Math.max(0, Math.min(100, Math.round(rms * 100)));
  }

  /**
   * 计算录音时长
   * @private
   */
  _calculateDuration() {
    const totalSamples = this.pcmBuffer.reduce(
      (acc, curr) => acc + curr.length,
      0
    );
    return Math.round((totalSamples / this.config.sampleRate) * 1000);
  }

  /**
   * 获取录音数据
   */
  getRecordData() {
    if (this.pcmBuffer.length === 0) return null;

    // 计算总长度
    const totalLength = this.pcmBuffer.reduce(
      (acc, curr) => acc + curr.length,
      0
    );

    // 合并所有PCM数据
    const mergedPcm = new Int16Array(totalLength);
    let offset = 0;
    for (const buffer of this.pcmBuffer) {
      mergedPcm.set(buffer, offset);
      offset += buffer.length;
    }

    return mergedPcm;
  }
}
