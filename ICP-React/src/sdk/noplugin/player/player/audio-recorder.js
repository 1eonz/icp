/** 麦克风采样和编码。保留浏览器采集回调、静默保活和原采样率换算。 */
import { createCaptureLifecycle } from '../../../bridge/capture-lifecycle.ts';
import { createCaptureDuration } from '../../../audio/capture-pcm.ts';

import { BroadcastRecording, MicrophoneRecording } from '../../lifecycle/recording.ts';
import { connectAudioInput, discardAudioInput, prepareAudioInput } from '../capture/audio-input.js';
import { startBroadcast } from '../capture/broadcast.js';
import { keyToneFrequencies, logInputLevel, microphoneSamples, quantizePcm } from '../capture/pcm-samples.js';
import { loadWorklet, releaseWorklet } from '../capture/worklet-loader.js';
import { finishPlayerStop } from '../../../bridge/retire-link.ts';

// 录音器的打开、等待和释放按实例划分。时长按追加的采样数增量计算，避免每 20 ms 重新遍历整段录音。
const recording = createCaptureLifecycle();
const trackDuration = createCaptureDuration();

// 文件源仍按旧的 15 秒就绪上限处理。
const WAV_READY_TIMEOUT_MS = 15000;

/**
 * 音频录制和处理类
 * 优先使用 AudioWorklet（音频线程，不受主线程阻塞）；不支持时回退 ScriptProcessorNode
 */
export class AudioRecorder {
  #internalProcess;
  #recording;

  /** 第二参数仅由 SDK 的标准采集入口传入。独立录音、静默保活和调试下载保持原数组引用关系。 */
  constructor(config = {}, compactHistory = false) {
    this.#internalProcess = compactHistory ? config.onProcess : undefined;
    this.config = {
      sampleRate: 8000,
      channelCount: 1,
      enableCompressor: true, // 添加开关控制是否启用压缩器
      ...config,
    };

    // 如果启用压缩器且提供了压缩器设置，则使用提供的设置，否则使用默认值
    if (this.config.enableCompressor) {
      this.config.compressorSettings = {
        threshold: -24,
        knee: 30,
        ratio: 12,
        attack: 0.003,
        release: 0.25,
        ...(config.compressorSettings || {}),
      };
      // 沿用旧麦克风的默认线性增益与取值规则，便于按原输入电平比较两条采样路径。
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
    this.isDTMFActive = false; //默认无DTMF插入
    this.dtmfStartTime = 0;
    this.lowfreq = 941; // 发送#号键
    this.highfreq = 1477; // 发送#号键
    this.audioSourceType = config.audioSourceType; // iAudioSourceType标识语音业务音频源类别 0 - 音频源为:麦克风（一般语音业务）; 1 - 音频源为:wav文件（PSTN/PLMN语音广播）; 2 - 音频源为:amr格式base64字符串（PSTN/PLMN语音广播）
    this.audioSourceContent = config.audioSourceContent; //audioSourceType=1 对应wav文件的路径; audioSourceType=2 对应base64的字符串内容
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
    // 普通广播由 open 的轮询直接启动，不经过麦克风的 start。重开广播仍延用这段历史。
    if (this.#internalProcess && this.#isBroadcast()) this.#startHistory();
  }

  /** 循环静默保活由单独入口逐包清空，不属于普通电话广播。 */
  #isBroadcast() {
    return !this.silentLoopSource && (this.audioSourceType === 'file.wav' || this.audioSourceType === 'amr.base64');
  }

  /**
   * 重录替换上一段数据，已经交给外部的数组继续可读。只有 SDK 自己的标准采集回调可启用合并存放。
   * 外部第一次读取或写入 pcmBuffer 时恢复普通自有属性，后续可像旧版一样修改、清空或转移独立数据包。
   */
  #startHistory() {
    this.pcmBuffer = [];
    if (!this.#internalProcess || this.onProcess !== this.#internalProcess) return;
    if (this.audioSourceType === 'mic') this.#recording = new MicrophoneRecording();
    else if (this.#isBroadcast()) this.#recording = new BroadcastRecording();
    else return;
    Object.defineProperty(this, 'pcmBuffer', {
      configurable: true,
      enumerable: true,
      get: () => this.#usePackets(this.#recording.expand()),
      set: (packets) => {
        this.#usePackets(packets);
      },
    });
  }

  /** 恢复原数组后立即撤掉紧凑录音引用。写入新数组不需要先复制被替换的旧样本。 */
  #usePackets(packets) {
    this.#recording = undefined;
    Object.defineProperty(this, 'pcmBuffer', { value: packets, configurable: true, enumerable: true, writable: true });
    return packets;
  }

  /** 在原回调前保存采集结果。上级覆盖回调或切换样本长度时，连同本包在内继续保留真实的逐包数组。 */
  #appendPacket(samples) {
    if (this.#recording && this.onProcess === this.#internalProcess) {
      const index = this.#recording.append(samples);
      if (index >= 0) return index;
    }
    return this.pcmBuffer.push(samples) - 1;
  }

  /** 维持一包一次的同步处理，传入原始数组、音量、累计毫秒、采样率和从零开始的包下标。 */
  #notifyPacket(samples, index) {
    if (this.onProcess) {
      this.onProcess(
        [samples],
        this._calculatePowerLevel(samples),
        this._calculateDuration(),
        this.config.sampleRate,
        index,
      );
    }
  }

  /**
   * 优先使用目标采样率直接连接麦克风。Firefox 等环境可能只允许默认设备采样率，
   * 连接失败后先关掉当前半成品，再按设备时钟建图并使用原有的降采样处理。
   */
  #attachSource(Context, stream) {
    try {
      this.sourceNode = this.audioContext.createMediaStreamSource(stream);
    } catch (error) {
      console.warn(
        'createMediaStreamSource failed (sampleRate ' + this.audioContext.sampleRate + '):',
        error.message,
        '— falling back to default sample rate AudioContext with manual resample',
      );
      discardAudioInput(this);
      this.needResample = true;
      this.audioContext = new Context({ latencyHint: 'interactive' });
      this.sourceNode = this.audioContext.createMediaStreamSource(stream);
    }
    this.sourceSampleRate = this.audioContext.sampleRate;
  }

  /** 模块已注册后同步安装音频线程。已投递的采样包可能迟于换代到达，需同时核对录音和输入节点。 */
  #attachWorklet(current) {
    const input = new AudioWorkletNode(this.audioContext, 'pcm-capture-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      processorOptions: {
        targetSampleRate: this.config.sampleRate,
        enableCompressor: this.config.enableCompressor,
      },
    });
    this.captureNode = input;
    input.port.onmessage = (event) => {
      if (!current() || this.captureNode !== input || this.status !== 'recording') return;
      const samples = new Int16Array(event.data);
      const index = this.#appendPacket(samples);
      logInputLevel(this, samples);
      this.#notifyPacket(samples, index);
    };
    prepareAudioInput(this, true);
    connectAudioInput(this, true);
    this.usingWorklet = true;
    console.log(
      '[AudioRecorder] using AudioWorklet capture (audio thread, target ' +
        this.config.sampleRate +
        'Hz, ctx ' +
        this.audioContext.sampleRate +
        'Hz)',
    );
  }

  /** 音频线程不可用时在主线程处理，保留原 4096 样本节拍、声道数及每批一次的采样回调。 */
  #attachProcessor(current) {
    this.usingWorklet = false;
    prepareAudioInput(this, false);
    const processor = this.audioContext.createScriptProcessor(4096, 1, 1);
    this.scriptProcessor = processor;
    processor.onaudioprocess = (event) => {
      if (!current() || this.scriptProcessor !== processor || this.status !== 'recording') return;
      const samples = microphoneSamples(this, event.inputBuffer.getChannelData(0));
      this.#notifyPacket(samples, this.#appendPacket(samples));
    };
    connectAudioInput(this, false);
  }

  /**
   * 打开借自采集器的麦克风或文件源。麦克风在节点连接后通知就绪，静默文件仍在首个 PCM 到达时通知。
   * @param {Function} successCallback 既有成功回调，节点就绪后由调用者 start()
   * @param {Function} errorCallback 失败时传原错误文本，录音器的 onError 继续接收原异常
   */
  async open(successCallback, errorCallback) {
    // 同一录音器可能在旧模块注册完成前重开。先撤掉旧地址、定时器和上下文，不能拿下一代的字段处理上一次。
    if (this.audioContext) this.close();
    const current = recording.open(this);
    let connected = false;
    try {
      const stream = this.config.sourceStream;
      if (!stream && this.audioSourceType === 'mic') {
        errorCallback?.('No audio stream provided');
        return;
      }
      const Context = window.AudioContext || window.webkitAudioContext;
      try {
        this.audioContext = new Context({ sampleRate: this.config.sampleRate, latencyHint: 'interactive' });
        this.needResample = false;
      } catch {
        this.needResample = true;
        this.audioContext = new Context({ latencyHint: 'interactive' });
      }

      if (this.audioSourceType === 'file.wav' && this.silentLoopSource) {
        this._armSilentSourceReady(successCallback, errorCallback);
        this._loadSilentSourceOnce(errorCallback);
        return;
      }
      if (this.audioSourceType === 'file.wav' || this.audioSourceType === 'amr.base64') {
        startBroadcast(this, current);
        return;
      }
      if (this.audioSourceType === 'mic') this.mediaStream = stream;
      this.#attachSource(Context, stream);
      if (this.audioContext.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
        try {
          await loadWorklet(this, this.audioContext.audioWorklet);
          if (!current()) return;
          this.#attachWorklet(current);
          connected = true;
        } catch (error) {
          if (!current()) return;
          console.warn(
            '[AudioRecorder] AudioWorklet unavailable (' + error.message + '), falling back to ScriptProcessorNode.',
          );
          discardAudioInput(this);
          this.audioContext = new Context({ latencyHint: 'interactive' });
          this.sourceNode = this.audioContext.createMediaStreamSource(stream);
          this.sourceSampleRate = this.audioContext.sampleRate;
          // 默认设备通常为 44.1 或 48 kHz，不能把未转换的声音当作 8 kHz 发送。
          this.needResample = this.sourceSampleRate !== this.config.sampleRate;
        }
      }
      if (!connected) {
        this.#attachProcessor(current);
        connected = true;
      }
      // 宿主回调可能抛错，不能误判为工作线程初始化失败而再建一份采集图。
      if (successCallback) successCallback();
    } catch (error) {
      if (!current()) return;
      if (!connected) discardAudioInput(this);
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
    this.#startHistory();

    // file/base64 源由 open() 内的定时器驱动，无需构建采集链
    if ('mic' !== this.audioSourceType) {
      return;
    }

    // AudioWorklet 路径已在 open() 中建链，start 只需置状态
    if (this.usingWorklet) {
      return;
    }

    connectAudioInput(this, false);
  }

  /**
   * 在当前音频时钟上启动双音多频按键音。合法键先写入原频率字段，设备未打开时返回 -2。
   * 空格与感叹号按原规则忽略并返回 0，其它无效输入返回 -1，都不能中断上一段按键音。
   */
  send_dtmf(num) {
    if (num === '!' || num === ' ') return 0;
    const tone = keyToneFrequencies(num);
    if (!tone) return -1;
    this.lowfreq = tone.low;
    this.highfreq = tone.high;
    if (this.audioContext == null) return -2;

    this.isDTMFActive = true;
    this.dtmfStartTime = this.audioContext.currentTime;
    // 保留原工作线程消息。主线程回退在下一批样本里读取相同字段，不能再混入第二次。
    // 按键及频率可还原用户输入，不在调试控制台记录。
    if (this.usingWorklet && this.captureNode) {
      this.captureNode.port.postMessage({ type: 'dtmf', low: this.lowfreq, high: this.highfreq });
    }
    return 0;
  }

  /**
   * wav文件和amr的base64编码字符串 转换为音频流并发送
   */
  processAndSendPcmFloat32(audioBuffer, dataBitLen = 32) {
    const current = recording.observe(this);
    // 释放上次广播过程使用的资源
    if (this.sendWavScriptNode) {
      this.sendWavScriptNode.disconnect();
      this.sendWavScriptNode.onaudioprocess = null;
      this.sendWavScriptNode = null;
    }
    if (this.sendWavSource) {
      this.sendWavSource.onended = null;
      this.sendWavSource.stop();
      this.sendWavSource.disconnect();
      this.sendWavSource = null;
    }
    // 创建 ScriptProcessorNode 处理流
    this.sendWavScriptNode = this.audioContext.createScriptProcessor(4096, 1, 1);
    this.sendWavScriptNode.onaudioprocess = (e) => {
      if (!current() || e.target !== this.sendWavScriptNode) return;
      // 首个PCM到达：取消超时看门狗并回调成功（file 源真正就绪）
      if (!this._pcmSeen) {
        this._pcmSeen = true;
        if (this._pcmWatchdog) {
          clearTimeout(this._pcmWatchdog);
          this._pcmWatchdog = null;
        }
        const readyCb = this._pendingSuccessCb;
        this._pendingSuccessCb = null;
        if (readyCb) readyCb();
      }
      // 首包成功回调可能同步触发挂断或换源。只有当前广播节点可以继续交付这一批声音。
      if (!current() || e.target !== this.sendWavScriptNode) return;
      const inputData = e.inputBuffer.getChannelData(0);
      let pcmData;
      if (32 == dataBitLen) pcmData = quantizePcm(inputData, this.config.enableCompressor);
      else if (16 == dataBitLen) pcmData = new Int16Array(inputData);
      else pcmData = new Int16Array(inputData.length);
      this.#notifyPacket(pcmData, this.#appendPacket(pcmData));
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
      this.sendWavSource.onended = (event) => {
        if (current() && event.target === this.sendWavSource) this.playWavAgain();
      };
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
  }

  /**
   * 加载一次 WAV 源并解码播放；失败时上报错误，由调用方回退内置静默音。
   */
  async _loadSilentSourceOnce(errorCallback) {
    const current = recording.observe(this);
    try {
      const response = await fetch(this.audioSourceContent);
      if (!current()) return;
      const arrayBuffer = await response.arrayBuffer();
      if (!current()) return;
      const audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer);
      if (!current()) return;
      // 加载期间可能已被停止/关闭（如切回真实设备），避免对已关闭的上下文继续播放
      if (this.status === 'inactive' || !this.audioContext) return;
      this.processAndSendPcmFloat32(audioBuffer);
      console.log((this.silentLoopSource ? '[SilentDbg][audio] ' : '') + '音频源加载完成，loop=true 循环播放.');
    } catch (error) {
      if (!current()) return;
      console.error((this.silentLoopSource ? '[SilentDbg][audio] ' : '') + '静默音频源加载失败:', error);
      if (this._pcmWatchdog) {
        clearTimeout(this._pcmWatchdog);
        this._pcmWatchdog = null;
      }
      if (errorCallback) errorCallback(error.message || String(error));
    }
  }

  /**
   * 静默音源就绪处理：恢复 AudioContext，首个 PCM 产生前不回调成功；
   * 恢复失败或超时仍无 PCM 时上报错误，由调用方回退内置零PCM，避免“静默保活成功但实际无声”。
   */
  _armSilentSourceReady(successCallback, errorCallback) {
    const current = recording.observe(this);
    this._pcmSeen = false;
    this._pendingSuccessCb = successCallback || null;
    if (this.audioContext && this.audioContext.state === 'suspended') {
      this.audioContext.resume().catch((e) => {
        if (!current()) return;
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
      if (!current()) return;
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
        try {
          this.captureNode?.disconnect();
        } catch (e) {
          /* ignore */
        }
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
      connectAudioInput(this, this.usingWorklet);
    }
  }

  /**
   * 停止录音
   */
  stop() {
    this.status = 'inactive';
    // 清理静默音源就绪看门狗与待回调，避免 stop 后仍触发超时 error 或迟到的 success
    if (this._pcmWatchdog) {
      clearTimeout(this._pcmWatchdog);
      this._pcmWatchdog = null;
    }
    this._pendingSuccessCb = null;
    if (this.usingWorklet) {
      try {
        this.captureNode?.disconnect();
      } catch (e) {
        /* ignore */
      }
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
    // 先断开回调资格，再分别撤销尚在加载的工作线程、文件源、采样处理器与声卡节点。
    // 录音样本由旧 getRecordData 读取，不在 close 时截断。重新 start 才建立新录音。
    const { sendWavSource, captureNode, audioContext, sourceNode, gainNode, compressorNode } = this;
    recording.close(this);
    releaseWorklet(this);
    clearInterval(this.sendWavTime);
    this.sendWavTime = this.sendWavSource = null;
    finishPlayerStop([
      () => this.stop(),
      () => sendWavSource?.stop(),
      () => sendWavSource?.disconnect(),
      () => captureNode?.port.close(),
      () => sourceNode?.disconnect?.(),
      () => gainNode?.disconnect?.(),
      () => compressorNode?.disconnect?.(),
      () => {
        this.usingWorklet = false;
        this.captureNode =
          this.audioContext =
          this.sourceNode =
          this.gainNode =
          this.compressorNode =
          this.scriptProcessor =
            null;
        if (audioContext && audioContext.state !== 'closed')
          audioContext.close()?.catch?.(() => console.warn('[AudioRecorder] 关闭采样上下文失败'));
      },
    ]);
  }

  /** 按旧接口将本块样本电平转换为回调中的音量。 */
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
    if (this.#recording) return Math.round((this.#recording.samples / this.config.sampleRate) * 1000);
    return trackDuration(this.pcmBuffer, this.config.sampleRate);
  }

  /**
   * 获取录音数据
   */
  getRecordData() {
    if (this.#recording) return this.#recording.exportSamples();
    if (this.pcmBuffer.length === 0) return null;

    // 计算总长度
    const totalLength = this.pcmBuffer.reduce((acc, curr) => acc + curr.length, 0);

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
