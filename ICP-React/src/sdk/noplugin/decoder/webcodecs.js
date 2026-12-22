/**
 * 解码 Worker 专用 WebCodecs 适配器，是原 worker/webcodecs.js 的默认导出。
 * 一路呼叫一个实例。每次新建原生解码器都换代，旧探测、旧错误回调和迟到输出不能越过挂断边界。
 * 软件偏好仍走浏览器解码。是否换到 WASM 由上一层 decode-policy 独立判断。
 */
const hardware = 'prefer-hardware';
const software = 'prefer-software';
/**
 * 模块独立交付，不引入新的静态 URL。三秒仅约束本机能力查询，不改变媒体连接、WASM 或信令超时。
 * 浏览器无法取消原查询，超时后即使返回支持也不能再创建本代解码器。
 */
async function probeNativeDecoder(config) {
  let timer;
  try {
    const deadline = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        const error = new Error('WebCodecs 能力查询超时');
        error.name = 'TimeoutError';
        reject(error);
      }, 3000);
    });
    return await Promise.race([VideoDecoder.isConfigSupported(config), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
const codecs = new Map([
  [102, 'avc1.640028'],
  [104, 'hev1.1.6.L93.B0'],
]);

/** 每个档位单独累计成功帧，避免把上一个档位曾经成功当成本档位可用的证据。 */
function emptyStats() {
  return { totalFrames: 0, errorFrames: 0, lastFrameTimestamp: 0, firstFrameDecoded: false, startTime: 0 };
}

/** 从浏览器异常恢复原错误分类、统计快照和时间字段。上层用 restart 标记重置关键帧等待。 */
function describeFailure(error, stats) {
  const kinds = {
    DataError: ['invalid_data', '收到无效的视频数据'],
    EncodingError: ['decoding_error', '视频解码过程中出错'],
  };
  const [type, text] = kinds[error.name] || ['unknown_error', '解码器发生未知错误'];
  const detail = error.message ? ': ' + error.message : '';
  return {
    timestamp: Date.now(),
    error,
    decodingStats: { ...stats },
    type,
    message: text + ' [' + (error.name || 'unknown') + detail + ']',
  };
}

export default class VideoStreamDecoder {
  /** 三个可选回调分别通知浏览器关闭、状态变化和首帧。实际输出回调由 init 指定。 */
  constructor(params = {}) {
    this.decoder = null;
    this.generation = 0;
    // 就绪由本代初始化结果和外部切档共同决定。探测、等待自愈和关闭时均禁止投递。
    this.readyFlag = false;
    this.isConfigured = false;
    this.onDecodeError = params.onDecodeError || console.error;
    this.onStatusChange = params.onStatusChange || (() => {});
    this.onFirstFrameDecoded = params.onFirstFrameDecoded || (() => {});
    this.keyFrameReceived = false;
    this.decodingStats = emptyStats();
    this.webcodecDecodeCount = 0;
    this.decoderConfig = null;
    this.initParam = { codecString: '' };
    this.strDecodeType = software;
    this.codecDescription = null;
    this.circuitBroken = false;
    this.consecutiveErrors = 0;
    // 能力探测成功并不保证可用。首帧前连续五个错误后停止同档重建，由健康检查换档。
    this.CIRCUIT_BREAK_THRESHOLD = 5;
  }

  /** 上报已选的浏览器偏好，实际硬件分配由浏览器决定。 */
  getDecodeType() {
    return this.strDecodeType;
  }

  /** 返回待解码帧数。未配置时上层暂停投递，不将其计入积压。 */
  getDecodeQueueSize() {
    return this.decoder?.state === 'configured' ? this.decoder.decodeQueueSize : 0;
  }

  /** 同步撤销旧回调资格，立即丢弃停止后无消费者的排队帧。要取完尾帧的独立调用方可先显式 flush。 */
  releaseNative() {
    this.generation++;
    this.readyFlag = false;
    const previous = this.decoder;
    this.decoder = null;
    this.isConfigured = false;
    this.keyFrameReceived = false;
    if (previous && previous.state !== 'closed') previous.close();
  }

  /**
   * 102、104 分别是原 RTP H.264、H.265 类型。systemType 原样供自愈复用。
   * 指定档位时只探测该偏好，未指定时先探硬件，再用浏览器默认能力探测软件，保持原协商顺序。
   * 被后来的停止或重建取代时返回 false，当前代配置失败仍通知并抛错，交由调用方降档。
   */
  async init(videoTypePt, strSystemType, frameCallback, forceAcceleration) {
    this.releaseNative();
    const generation = this.generation;
    try {
      if (typeof frameCallback !== 'function') throw new TypeError('需要提供解码输出回调');
      const codec = codecs.get(videoTypePt);
      if (!codec) throw new Error('不支持的视频负载类型 ' + videoTypePt);
      this.frameCallback = frameCallback;
      const forced = [hardware, software].includes(forceAcceleration) ? forceAcceleration : null;
      this.initParam = {
        codecString: codec,
        systemType: strSystemType,
        dataType: videoTypePt,
        forceAcceleration: forced,
      };
      let preference = forced || hardware;
      let probe = await probeNativeDecoder({ codec, hardwareAcceleration: preference });
      if (generation !== this.generation) return false;
      if (!probe?.supported && !forced) {
        preference = software;
        probe = await probeNativeDecoder({ codec });
        if (generation !== this.generation) return false;
      }
      if (!probe?.supported) throw new Error('浏览器不支持 ' + codec + ' 的当前解码档位');
      const config = { codec, optimizeForLatency: true, allowIncompleteStream: true, hardwareAcceleration: preference };
      if (this.codecDescription) config.description = this.codecDescription;
      this.decoderConfig = config;
      this.decoder = new VideoDecoder({
        output: (frame) => this.acceptFrame(frame, generation),
        error: (error) => {
          if (generation !== this.generation) return;
          // 原生错误回调不接收 Promise。init 已报告配置错误，这里还需接住宿主回调抛出的异常。
          this.handleDecoderError(error).catch((cause) => console.warn('[W.VSDecoder] 错误回调失败', cause?.name));
        },
      });
      this.decoder.configure(config);
      this.isConfigured = true;
      this.strDecodeType = preference;
      return true;
    } catch (error) {
      if (generation !== this.generation) return false;
      this.releaseNative();
      this.onStatusChange({
        status: 'failed',
        message: '[W.VSDecoder.init] Decoder initialization failed: ' + this.getErrorMessage(error),
      });
      throw error;
    }
  }

  /** 输出帧只借给同步回调。旧代、异常和成功转移所有权三种分支都关闭本地句柄。 */
  acceptFrame(frame, generation) {
    try {
      if (generation !== this.generation) return;
      if (!this.decodingStats.firstFrameDecoded) {
        this.decodingStats.firstFrameDecoded = true;
        this.decodingStats.startTime = performance.now();
        this.onFirstFrameDecoded();
        if (generation !== this.generation) return;
      }
      this.consecutiveErrors = 0;
      this.decodingStats.totalFrames++;
      this.decodingStats.lastFrameTimestamp = frame.timestamp;
      this.frameCallback(frame);
    } catch (error) {
      if (generation === this.generation)
        this.onStatusChange({ status: 'failed', message: '[W.VSDecoder] 输出回调失败 ' + error.message });
    } finally {
      frame.close();
    }
  }

  /** 降级时不排空已停滞的硬件队列。启动独立的软件偏好尝试，失败由看门狗切到 WASM。 */
  async degradeToSoftware() {
    this.circuitBroken = false;
    this.consecutiveErrors = 0;
    this.decodingStats = emptyStats();
    try {
      return await this.init(this.initParam.dataType, this.initParam.systemType, this.frameCallback, software);
    } catch {
      return false;
    }
  }

  /** 保留原有环境错误的可读文案，未知浏览器错误透传。 */
  getErrorMessage(error) {
    const messages = {
      'VideoDecoder API requires HTTPS': '视频解码需要在HTTPS环境下运行',
      'WebCodecs API is not supported in this browser':
        '当前浏览器不支持WebCodecs API，请使用最新版Chrome或Firefox浏览器',
      'VideoDecoder is not supported in this browser':
        '当前浏览器不支持VideoDecoder，请使用最新版Chrome或Firefox浏览器',
      'EncodedVideoChunk is not supported in this browser':
        '当前浏览器不支持EncodedVideoChunk，请使用最新版Chrome或Firefox浏览器',
    };
    return messages[error.message] || error.message;
  }

  /** 仅浏览器自己关闭的当前解码器允许自愈。回调可能同步挂断，或在能力探测未返回时已切到其他档位。 */
  async handleDecoderError(error) {
    if (!this.decoder || this.circuitBroken) return;
    const generation = this.generation;
    const info = describeFailure(error, this.decodingStats);
    this.consecutiveErrors++;
    const closed = this.decoder.state === 'closed';
    const wasReady = this.readyFlag;
    if (closed) {
      // 重建前立刻暂停喂帧。探测失败后仍保持未就绪，健康检查才会按原时限切换到下一档。
      this.readyFlag = false;
      info.restart = true;
      this.onDecodeError(info);
    } else {
      this.onStatusChange({ status: 'failed', message: info.message });
    }
    if (generation !== this.generation) return;
    if (this.decodingStats.totalFrames === 0 && this.consecutiveErrors >= this.CIRCUIT_BREAK_THRESHOLD) {
      this.circuitBroken = true;
      this.onStatusChange({ status: 'failed', message: '[W.VSDecoder] 持续解码失败且无画面输出，已停止重建解码器' });
      return;
    }
    if (!closed) return;
    const { dataType, systemType, forceAcceleration } = this.initParam;
    try {
      const ok = await this.init(dataType, systemType, this.frameCallback, forceAcceleration);
      if (ok && generation + 1 === this.generation) {
        this.readyFlag = wasReady;
        this.onStatusChange({ status: 'recovered', message: '解码器已重新创建' });
      }
    } catch {
      // 配置失败已由 init 通知一次；等待外层健康检查，避免在同一失败回调内重复重建。
    }
  }

  /** 保留独立调用的增量配置方式，配置变化后必须重新等关键帧。 */
  configure(config = {}) {
    this.decoder.configure({ codec: this.initParam.codecString, ...config });
    this.isConfigured = true;
    this.keyFrameReceived = false;
  }

  /** 重用外部传入的解码描述，错误重建时继续使用同一份。 */
  reconfigure(config) {
    if (this.decoder && config.description != null) {
      this.decoderConfig.description = config.description;
      this.codecDescription = config.description;
      this.configure(this.decoderConfig);
    }
  }

  /**
   * chunk 为一帧压缩数据。timestamp 沿用上游给出的原始值，经 VideoFrame 原样带回做 RTP 积压比较。
   * EncodedVideoChunk 在构造时复制有效字节。只有原生解码器接受关键帧后，才能继续投递依赖它的 P 帧。
   */
  decode(chunk, timestamp, isKeyFrame) {
    if (this.circuitBroken) return;
    if (this.decoder?.state !== 'configured')
      throw new Error('[W.VSDecoder.decode] Decoder is not initialized or has been closed');
    if (!this.keyFrameReceived && !isKeyFrame) {
      this.onStatusChange({ status: 'waiting_keyframe', message: '等待关键帧...' });
      return;
    }
    try {
      const encoded = new EncodedVideoChunk({ type: isKeyFrame ? 'key' : 'delta', timestamp, data: chunk });
      this.webcodecDecodeCount++;
      this.decoder.decode(encoded);
      if (isKeyFrame) this.keyFrameReceived = true;
    } catch (error) {
      this.keyFrameReceived = false;
      this.onStatusChange({ status: 'failed', message: '[W.VSDecoder.decode] ' + error.message });
    }
  }

  /** 只重置发起排空时的原生实例，不能清掉同时启动的新实例。 */
  async reset() {
    const decoder = this.decoder;
    this.keyFrameReceived = false;
    if (decoder?.state !== 'configured') return;
    await decoder.flush();
    if (decoder === this.decoder && decoder.state !== 'closed') {
      decoder.reset();
      this.isConfigured = false;
    }
  }

  /** 保持异步返回约定。停止时直接关闭，避免挂断确认卡在已经无输出的 flush。 */
  async close() {
    this.releaseNative();
  }

  /** 独立使用时可主动等待全部输出。浏览器在 flush 后要求下一份输入从关键帧开始。 */
  async flush() {
    if (this.decoder) {
      this.keyFrameReceived = false;
      await this.decoder.flush();
    }
  }

  /** 同步检查帧能否读取，不把尚未完成的 copyTo 当成黑屏，也不额外申请整张图的内存。 */
  isFrameValid(frame) {
    return Boolean(frame && frame.codedWidth > 0 && frame.codedHeight > 0);
  }
}
