/**
 * AudioWorklet 采集处理器源码（字符串，运行时经 Blob URL 加载）。
 * 在音频渲染线程跑：取麦克风采样本 → 可选降采样（线性插值）→ Float32 转 Int16 → postMessage 给主线程。
 * 优势：不受主线程阻塞（wasm 软解视频占满主线程时，ScriptProcessorNode 会丢拍导致上行断续）。
 * Firefox 76+ / Chrome 66+ 支持 AudioWorklet。
 */
const PCM_CAPTURE_PROCESSOR_SRC = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.targetSampleRate = opts.targetSampleRate || 8000;
    this.enableCompressor = !!opts.enableCompressor;
    this.leftover = new Float32Array(0); // 跨块累积/残留样本，保证降采样连续
    // DTMF 状态（由主线程 port 消息驱动）
    this.dtmfActive = false;
    this.dtmfStartPos = 0;      // DTMF 起始已输出样本位置
    this.dtmfLow = 941;
    this.dtmfHigh = 1477;
    this.outSampleCount = 0;    // 已输出样本累计数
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
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    // 拼接 leftover + 本块
    let all = new Float32Array(this.leftover.length + input[0].length);
    all.set(this.leftover, 0);
    all.set(input[0], this.leftover.length);

    const srcRate = sampleRate; // AudioWorkletGlobalScope 全局
    let ch = input[0];
    if (srcRate !== this.targetSampleRate) {
      const ratio = srcRate / this.targetSampleRate;
      // 累积约 40ms 输入样本再处理，降低 postMessage 频率
      // （默认每 128 样本一个渲染量子，48kHz 下 2.7ms 一条消息太频繁）
      const minSamples = Math.max(Math.floor(ratio * 320), 128);
      if (all.length < minSamples) {
        this.leftover = all;
        return true;
      }
      const outLen = Math.floor(all.length / ratio);
      const out = new Float32Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const pos = i * ratio;
        const i0 = Math.floor(pos);
        const frac = pos - i0;
        const s0 = all[i0] || 0;
        const s1 = all[i0 + 1] || 0;
        out[i] = s0 + (s1 - s0) * frac;
      }
      // 保留不足一个输出样本的输入尾部（约 ratio 个样本）
      const consumed = Math.floor(outLen * ratio);
      this.leftover = all.slice(consumed);
      ch = out;
    } else {
      this.leftover = new Float32Array(0);
    }

    // DTMF 混音（0.5 秒，音量 0.3，与 ScriptProcessor 路径一致）
    if (this.dtmfActive) {
      const dtmfDuration = Math.floor(0.5 * this.targetSampleRate);
      for (let i = 0; i < ch.length; i++) {
        const t = (this.outSampleCount + i - this.dtmfStartPos) / this.targetSampleRate;
        if (t >= 0 && t < 0.5) {
          ch[i] += 0.3 * (
            Math.sin(2 * Math.PI * this.dtmfLow * t) +
            Math.sin(2 * Math.PI * this.dtmfHigh * t)
          );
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
        if (s > 1) s = 1; else if (s < -1) s = -1;
        pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
    }

    // 转移所有权，避免结构化克隆拷贝开销
    this.port.postMessage(pcm.buffer, [pcm.buffer]);
    return true;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;

let _workletModuleUrl = null;
function getWorkletModuleUrl() {
  if (!_workletModuleUrl) {
    const blob = new Blob([PCM_CAPTURE_PROCESSOR_SRC], { type: 'application/javascript' });
    _workletModuleUrl = URL.createObjectURL(blob);
  }
  return _workletModuleUrl;
}

// 音源就绪超时（毫秒）
const WAV_READY_TIMEOUT_MS = 15000;

/**
 * 音频录制和处理类
 * 优先使用 AudioWorklet（音频线程，不受主线程阻塞）；不支持时回退 ScriptProcessorNode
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
      // 实测 0.85 与 0.7 在手机端听感无差别（瓶颈不在此处），回退保守值
      this.config.gainValue = config.gainValue || 0.7;
    }

    this.status = 'inactive'; // 'inactive' | 'recording' | 'paused'
    this.audioContext = null;
    this.mediaStream = null;
    this.scriptProcessor = null;
    this.sourceNode = null;
    this.gainNode = null;
    this.compressorNode = null;
    // Firefox 不支持非默认采样率的 AudioContext 接 MediaStreamSource
    // （抛 NotSupportedError），需回退默认采样率并手动降采样到目标采样率
    this.needResample = false;
    this.sourceSampleRate = 0;
    this.isDTMFActive = false;  //默认无DTMF插入
    this.dtmfStartTime = 0;
    this.lowfreq = 941;     // 发送#号键
    this.highfreq = 1477;    // 发送#号键
    this.audioSourceType = config.audioSourceType; // iAudioSourceType标识语音业务音频源类别 0 - 音频源为:麦克风（一般语音业务）; 1 - 音频源为:wav文件（PSTN/PLMN语音广播）; 2 - 音频源为:amr格式base64字符串（PSTN/PLMN语音广播）
    this.audioSourceContent = config.audioSourceContent;  //audioSourceType=1 对应wav文件的路径; audioSourceType=2 对应base64的字符串内容
    // 静默保活复用 file 源：加载解码一次并 loop 循环；存量广播保持定时重载
    this.silentLoopSource = !!config.silentLoopSource;

    // 广播wav文件内容给pstn/plmn用户
    this.isPlayable = false;
    this.sendWavSource = null;
    this.sendWavScriptNode = null;
    this.sendWavTime = null;
    // 静默音源就绪监听：file 源在首个PCM产生前不回调成功，超时无PCM则报错回退零PCM
    this._pcmWatchdog = null;
    this._pcmSeen = false;
    this._pendingSuccessCb = null;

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
      if (!stream && 'mic' == this.audioSourceType) {
        errorCallback?.('No audio stream provided');
        return;
      }

      // 创建音频上下文。Chrome 支持 8kHz 直采；
      // Firefox 对非默认采样率的 AudioContext 在 createMediaStreamSource 时
      // 抛 NotSupportedError（"Connecting AudioNodes from AudioContexts with
      // different sample-rate is currently not supported"），需回退默认采样率，
      // 后续在 onaudioprocess 中手动降采样到目标采样率。
      const AC = window.AudioContext || window.webkitAudioContext;
      try {
        this.audioContext = new AC({
          sampleRate: this.config.sampleRate,
          latencyHint: 'interactive'
        });
        this.needResample = false;
      } catch (e) {
        this.needResample = true;
        this.audioContext = new AC({ latencyHint: 'interactive' });
      }

      switch (this.audioSourceType) {
        case 'mic':
          this.mediaStream = stream;
        break;
        case 'file.wav':
          if (this.silentLoopSource) {
            this._armSilentSourceReady(successCallback, errorCallback);
            this._loadSilentSourceOnce(errorCallback);
            return;
          }
          this.isPlayable = true;
          this.sendWavTime = setInterval(() => {
            if (this.isPlayable) {
              this.isPlayable = false;
              // 1. 加载 WAV 文件
              fetch(this.audioSourceContent)
                .then(response => response.arrayBuffer())
                .then(arrayBuffer => this.audioContext.decodeAudioData(arrayBuffer))
                .then(audioBuffer => {
                  // audioBuffer 获取 PCM 数据（Float32Array）
                  this.processAndSendPcmFloat32(audioBuffer);
                })
                .catch(error => {
                  console.error('WAV 源加载失败:', error);
                  if (this.sendWavTime) {
                    clearInterval(this.sendWavTime);
                    this.sendWavTime = null;
                  }
                });
            }
          }, 300);
        return;
        case 'amr.base64':
          this.isPlayable = true;
          this.sendWavTime = setInterval(async () => {
            if (this.isPlayable) {
              this.isPlayable = false;
              try {
                // 1. Base64解码
                const binaryString = atob(this.audioSourceContent);
                const bytes = new Uint8Array(binaryString.length);
                for (let i = 0; i < binaryString.length; i++) {
                    bytes[i] = binaryString.charCodeAt(i);
                }      
                // 2. 解码AMR (使用AMR解码器)
                const amr = new AMR();
                const pcmFloat32 = await amr.decode(bytes); // 获取16-bit PCM          
                // 3. 将PCM Flaot32 转换为 AudioBuffer
                const audioBuffer = this.audioContext.createBuffer(1 /*numberOfChannels: 通道数*/, pcmFloat32.length, this.config.sampleRate);
                const channelData = audioBuffer.getChannelData(0);
                for (let i = 0; i < pcmFloat32.length; i++) {
                    channelData[i] = pcmFloat32[i];
                }
                this.processAndSendPcmFloat32(audioBuffer);
              } catch (error) {
                  console.error('转换失败:', error);
                  if (this.sendWavTime) {
                    clearInterval(this.sendWavTime);
                    this.sendWavTime = null;
                  }
              }
            }
          }, 300);
        return;
        default:
        break;
      }

      // 创建音频处理节点
      // Firefox：非默认采样率的 AudioContext 在此抛 NotSupportedError，回退到默认采样率上下文
      try {
        this.sourceNode = this.audioContext.createMediaStreamSource(stream);
      } catch (e) {
        console.warn('createMediaStreamSource failed (sampleRate ' +
          this.audioContext.sampleRate + '):', e.message,
          '— falling back to default sample rate AudioContext with manual resample');
        this.needResample = true;
        if (this.audioContext.state !== 'closed') {
          try { this.audioContext.close(); } catch (ce) { /* ignore */ }
        }
        this.audioContext = new AC({ latencyHint: 'interactive' });
        this.sourceNode = this.audioContext.createMediaStreamSource(stream);
      }
      this.sourceSampleRate = this.audioContext.sampleRate;

      // ---- 优先尝试 AudioWorklet 采集路径（音频线程，不受主线程阻塞）----
      // Firefox/Chrome 现代版本均支持；不支持时抛错回退 ScriptProcessorNode。
      // 注意：AudioWorklet 路径下 AudioContext 无需非默认采样率
      // （worklet 内部手动降采样），因此 Firefox 也不需要 needResample 回退。
      if (this.audioContext.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
        try {
          const moduleUrl = getWorkletModuleUrl();
          await this.audioContext.audioWorklet.addModule(moduleUrl);
          this.captureNode = new AudioWorkletNode(
            this.audioContext,
            'pcm-capture-processor',
            {
              numberOfInputs: 1,
              numberOfOutputs: 0,
              processorOptions: {
                targetSampleRate: this.config.sampleRate,
                enableCompressor: this.config.enableCompressor
              }
            }
          );
          this.captureNode.port.onmessage = (e) => {
            if (this.status !== 'recording') return;
            const pcmData = new Int16Array(e.data);
            this.pcmBuffer.push(pcmData);
            // 电平诊断日志：每 50 帧（约 1 秒）打一次 RMS/峰值，用于跨浏览器音量对比
            // 默认关闭；页面设置 localStorage.setItem('msp_audio_diag','1') 开启
            this._diagEnabled = this._diagEnabled !== undefined
              ? this._diagEnabled
              : (() => { try { return localStorage.getItem('msp_audio_diag') === '1'; } catch (e) { return false; } })();
            if (this._diagEnabled) {
              this._diagFrameCount = (this._diagFrameCount || 0) + 1;
            }
            if (this._diagEnabled && this._diagFrameCount % 50 === 1) {
              let sumSq = 0, peak = 0;
              for (let i = 0; i < pcmData.length; i++) {
                const v = pcmData[i] / 32768;
                sumSq += v * v;
                const a = Math.abs(v);
                if (a > peak) peak = a;
              }
              const rms = Math.sqrt(sumSq / pcmData.length);
              console.log('[AudioRecorder][diag] uplink rms=' + rms.toFixed(4) +
                ' peak=' + peak.toFixed(3) + ' dbfs=' + (20 * Math.log10(Math.max(rms, 1e-9))).toFixed(1) +
                ' ctx=' + this.audioContext.sampleRate + 'Hz ec=' +
                (this.mediaStream ? 'on' : '?'));
            }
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
          // 压缩器链：source → (compressor) → (gain) → captureNode
          if (this.config.enableCompressor) {
            const comp = this.audioContext.createDynamicsCompressor();
            this.compressorNode = comp;
            comp.threshold.value = this.config.compressorSettings.threshold;
            comp.knee.value = this.config.compressorSettings.knee;
            comp.ratio.value = this.config.compressorSettings.ratio;
            comp.attack.value = this.config.compressorSettings.attack;
            comp.release.value = this.config.compressorSettings.release;
          }
          this.gainNode = this.audioContext.createGain();
          this.gainNode.gain.value = this.config.enableCompressor
            ? this.config.gainValue
            : 1.0;
          if (this.config.enableCompressor) {
            this.sourceNode.connect(this.compressorNode).connect(this.gainNode).connect(this.captureNode);
          } else {
            this.sourceNode.connect(this.gainNode).connect(this.captureNode);
          }
          this.usingWorklet = true;
          console.log('[AudioRecorder] using AudioWorklet capture (audio thread, target ' +
            this.config.sampleRate + 'Hz, ctx ' + this.audioContext.sampleRate + 'Hz)');
          if (successCallback) successCallback();
          return;
        } catch (wkErr) {
          console.warn('[AudioRecorder] AudioWorklet unavailable (' + wkErr.message +
            '), falling back to ScriptProcessorNode.');
          // audioContext 可能处于异常状态，重建干净的默认上下文
          try { this.audioContext.close(); } catch (ce) { /* ignore */ }
          this.audioContext = new AC({ latencyHint: 'interactive' });
          this.sourceNode = this.audioContext.createMediaStreamSource(stream);
          this.sourceSampleRate = this.audioContext.sampleRate;
          // 回退走 ScriptProcessor：若新上下文采样率与目标不同，必须手动降采样，
          // 否则 48kHz 数据会被当 8kHz 上送（手机端快进杂音）
          this.needResample = this.sourceSampleRate !== this.config.sampleRate;
        }
      }
      this.usingWorklet = false;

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
        let inputData = inputBuffer.getChannelData(0);

        // Firefox 回退路径：默认采样率(44.1k/48k)手动降采样到目标采样率(8k)
        if (this.needResample && this.sourceSampleRate !== this.config.sampleRate) {
          const ratio = this.sourceSampleRate / this.config.sampleRate;
          const outLen = Math.floor(inputData.length / ratio);
          const resampled = new Float32Array(outLen);
          for (let i = 0; i < outLen; i++) {
            // 线性插值降采样
            const srcPos = i * ratio;
            const i0 = Math.floor(srcPos);
            const frac = srcPos - i0;
            const s0 = inputData[i0] || 0;
            const s1 = inputData[i0 + 1] || 0;
            resampled[i] = s0 + (s1 - s0) * frac;
          }
          inputData = resampled;
        }

        const pcmData = new Int16Array(inputData.length);
        const outputBuffer = audioProcessingEvent.outputBuffer;
        const outputData = outputBuffer.getChannelData(0);
        
        // 插入 DTMF（注意：降采样后 inputData 已是目标采样率数据，
        // 时间步进须用 config.sampleRate 而非 audioContext.sampleRate）
        if (this.isDTMFActive) {
          const dtmfDuration = 0.5; // DTMF 持续时间（秒）
          const currentTime = this.audioContext.currentTime;
          console.log('audio-recorder send_dtmf() insert dtmf, currentTime:', currentTime, ', this.dtmfStartTime:', this.dtmfStartTime, ', pcmData.length:', pcmData.length, inputData.length, inputBuffer.length, outputBuffer.length, ', this.audioContext.sampleRate:', this.audioContext.sampleRate, ', lowfreq:', this.lowfreq, ', highfreq:', this.highfreq, ', time:\t', Date.now());
          if (currentTime < this.dtmfStartTime + dtmfDuration) {
            const elapsed = currentTime - this.dtmfStartTime;
            for (let i = 0; i < inputData.length; i++) {
              const t = elapsed + i / this.config.sampleRate;
              // 混合 DTMF 到原始音频（音量减半避免爆音）
              inputData[i] += 0.3 * ( 
                Math.sin(2 * Math.PI * this.lowfreq * t) +
                Math.sin(2 * Math.PI * this.highfreq * t)
              );
            }
          } else {
            this.isDTMFActive = false; // DTMF 结束
          }
        }
        
        // PCM 16-bit标准化转换  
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

    // file/base64 源由 open() 内的定时器驱动，无需构建采集链
    if ('mic' !== this.audioSourceType) {
      return;
    }

    // AudioWorklet 路径已在 open() 中建链，start 只需置状态
    if (this.usingWorklet) {
      return;
    }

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
   * 发送 DTMF
   * 
   */
  send_dtmf(num) {
    switch(num){
      case '0':
        this.lowfreq=941;
        this.highfreq=1336;
        break;
      case '1':
        this.lowfreq=697;
        this.highfreq=1209;
        break;
      case '2':
        this.lowfreq=697;
        this.highfreq=1336;
        break;
      case '3':
        this.lowfreq=697;
        this.highfreq=1477;
        break;
      case '4':
        this.lowfreq=770;
        this.highfreq=1209;
        break;
      case '5':
        this.lowfreq=770;
        this.highfreq=1336;
        break;
      case '6':
        this.lowfreq=770;
        this.highfreq=1477;
        break;
      case '7':
        this.lowfreq=852;
        this.highfreq=1209;
        break;
      case '8':
        this.lowfreq=852;
        this.highfreq=1336;
        break;
      case '9':
        this.lowfreq=852;
        this.highfreq=1477;
        break;
      case '*':
        this.lowfreq=941;
        this.highfreq=1209;
        break;
      case '#':
        this.lowfreq=941;
        this.highfreq=1477;
        break;
      case 'A':
        this.lowfreq=697;
        this.highfreq=1633;
        break;
      case 'B':
        this.lowfreq=770;
        this.highfreq=1633;
        break;
      case 'C':
        this.lowfreq=852;
        this.highfreq=1633;
        break;
      case 'D':
        this.lowfreq=941;
        this.highfreq=1633;
        break;
      case '!':   //不发送，忽略
        return 0;
      case ' ':   //不发送，忽略
        return 0;
      default:    //不支持，发送失败
        return -1;
    }
    console.log('audio-recorder send_dtmf(), num:', num, ', lowfreq:', this.lowfreq, ', highfreq:', this.highfreq, ', time:\t', Date.now());
    if (null != this.audioContext) {
      this.isDTMFActive = true;
      this.dtmfStartTime = this.audioContext.currentTime;
      // AudioWorklet 路径：DTMF 在音频线程内混音，通过 port 通知处理器
      if (this.usingWorklet && this.captureNode) {
        this.captureNode.port.postMessage({
          type: 'dtmf',
          low: this.lowfreq,
          high: this.highfreq
        });
      }
      console.log('audio-recorder send_dtmf() set isDTMFActive=true', ', time:\t', Date.now());
      return 0;
    } else {
      return -2;
    }
  }

  /**
   * wav文件和amr的base64编码字符串 转换为音频流并发送
   */
  processAndSendPcmFloat32(audioBuffer, dataBitLen = 32) {  
    // 释放上次广播过程使用的资源 
    if (this.sendWavScriptNode) {
      this.sendWavScriptNode.disconnect();
      this.sendWavScriptNode.onaudioprocess = null;
      this.sendWavScriptNode = null;
    } 
    if (this.sendWavSource) {
      this.sendWavSource.stop();
      this.sendWavSource.disconnect();
      this.sendWavSource = null;
    }
    // 创建 ScriptProcessorNode 处理流
    this.sendWavScriptNode = this.audioContext.createScriptProcessor(4096, 1, 1);
    this.sendWavScriptNode.onaudioprocess = (e) => {
      // 首个PCM到达：取消超时看门狗并回调成功（file 源真正就绪）
      if (!this._pcmSeen) {
        this._pcmSeen = true;
        if (this._pcmWatchdog) { clearTimeout(this._pcmWatchdog); this._pcmWatchdog = null; }
        const readyCb = this._pendingSuccessCb;
        this._pendingSuccessCb = null;
        if (readyCb) readyCb();
      }
      const inputData = e.inputBuffer.getChannelData(0);      
      const pcmData = new Int16Array(inputData.length);
      
      if (32 == dataBitLen) {
        // PCM Float32 转换 16-bit 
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
      } else if (16 == dataBitLen) {        
        for (let i = 0; i < inputData.length; i++) {
          pcmData[i] = inputData[i];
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
    
    // 模拟音频流（将 WAV PCM 数据分批输入）
    this.sendWavSource = this.audioContext.createBufferSource();
    this.sendWavSource.buffer = audioBuffer;
    this.sendWavSource.connect(this.sendWavScriptNode);
    this.sendWavScriptNode.connect(this.audioContext.destination);

    if (this.silentLoopSource) {
      this.sendWavSource.loop = true;
    } else {
      // 监听器结束事件，设置处理函数
      this.sendWavSource.onended = this.playWavAgain.bind(this);
    }

    // 启动事件处理
    this.sendWavSource.start();
  }
  
  /**
   * 再次广播发送wav文件内容
   */
  playWavAgain() {
    console.log('再次PSTN/PLMN广播wav音频文件.');
    this.isPlayable = true; // 允许广播循环播放，除非对端挂断。
  };

  /**
   * 加载一次 WAV 源并解码播放；失败时上报错误，由调用方回退内置静默音。
   */
  async _loadSilentSourceOnce(errorCallback) {
    try {
      const response = await fetch(this.audioSourceContent);
      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer);
      // 加载期间可能已被停止/关闭（如切回真实设备），避免对已关闭的上下文继续播放
      if (this.status === 'inactive' || !this.audioContext) return;
      this.processAndSendPcmFloat32(audioBuffer);
      console.log((this.silentLoopSource ? '[SilentDbg][audio] ' : '') + '音频源加载完成，loop=true 循环播放.');
    } catch (error) {
      console.error((this.silentLoopSource ? '[SilentDbg][audio] ' : '') + '静默音频源加载失败:', error);
      if (this._pcmWatchdog) { clearTimeout(this._pcmWatchdog); this._pcmWatchdog = null; }
      if (errorCallback) errorCallback(error.message || String(error));
    }
  }

  /**
   * 静默音源就绪处理：恢复 AudioContext，首个 PCM 产生前不回调成功；
   * 恢复失败或超时仍无 PCM 时上报错误，由调用方回退内置零PCM，避免“静默保活成功但实际无声”。
   */
  _armSilentSourceReady(successCallback, errorCallback) {
    this._pcmSeen = false;
    this._pendingSuccessCb = successCallback || null;
    if (this.audioContext && this.audioContext.state === 'suspended') {
      this.audioContext.resume().catch((e) => {
        // 恢复失败：清空待回调的成功回调，避免源随后产生 PCM 时再触发 success（先 error 后 success）
        this._pendingSuccessCb = null;
        // 同步清除看门狗，否则超时后会再次触发 errorCallback，形成重复错误回调
        if (this._pcmWatchdog) {
          clearTimeout(this._pcmWatchdog);
          this._pcmWatchdog = null;
        }
        if (errorCallback) errorCallback((e && (e.message || String(e))) || 'audio context resume failed');
      });
    }
    if (this._pcmWatchdog) clearTimeout(this._pcmWatchdog);
    // file 源需下载/解码，超时放宽到 15s
    const readyTimeout = WAV_READY_TIMEOUT_MS;
    this._pcmWatchdog = setTimeout(() => {
      this._pcmWatchdog = null;
      if (!this._pcmSeen) {
        // 超时同样清空，防止迟到 PCM 造成双回调
        this._pendingSuccessCb = null;
        if (errorCallback) errorCallback('silent audio source produced no pcm');
      }
    }, readyTimeout);
  }

  /**
   * 暂停录音
   */
  pause() {
    if (this.status === 'recording') {
      this.status = 'paused';
      if (this.usingWorklet) {
        try { this.captureNode && this.captureNode.disconnect(); } catch (e) { /* ignore */ }
      } else if (this.scriptProcessor) {
        this.scriptProcessor.disconnect();
      }
    }
  }

  /**
   * 恢复录音
   */
  resume() {
    if (this.status === 'paused') {
      this.status = 'recording';
      if (this.usingWorklet) {
        if (this.config.enableCompressor) {
          this.sourceNode.connect(this.compressorNode).connect(this.gainNode).connect(this.captureNode);
        } else {
          this.sourceNode.connect(this.gainNode).connect(this.captureNode);
        }
        return;
      }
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
    // 清理静默音源就绪看门狗与待回调，避免 stop 后仍触发超时 error 或迟到的 success
    if (this._pcmWatchdog) { clearTimeout(this._pcmWatchdog); this._pcmWatchdog = null; }
    this._pendingSuccessCb = null;
    if (this.usingWorklet) {
      try { this.captureNode && this.captureNode.disconnect(); } catch (e) { /* ignore */ }
      return;
    }
    if (this.scriptProcessor) {
      this.scriptProcessor.disconnect();
    }
  }

  /**
   * 关闭录音
   */
  close() {
    if (this.sendWavSource) {
      this.sendWavSource.stop();
      this.sendWavSource.disconnect();
      this.sendWavSource = null;
    }
    if (this.sendWavTime) {
      clearInterval(this.sendWavTime);
    }
    if (this.sendWavScriptNode) {
      this.sendWavScriptNode.disconnect();
      this.sendWavScriptNode.onaudioprocess = null;
      this.sendWavScriptNode = null;
    }
    if (this._pcmWatchdog) { clearTimeout(this._pcmWatchdog); this._pcmWatchdog = null; }
    this._pendingSuccessCb = null;
    this.stop();
    if (this.captureNode) {
      try { this.captureNode.port.close(); } catch (e) { /* ignore */ }
      try { this.captureNode.disconnect(); } catch (e) { /* ignore */ }
      this.captureNode = null;
    }
    this.usingWorklet = false;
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
