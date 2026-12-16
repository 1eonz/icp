/**
 * 基于Webcodecs的视频流解码器
 * @param {Object} params - 配置参数
 * @param {Function} params.onDecodeError - 错误处理函数
 */
export default class VideoStreamDecoder {
  constructor(params = {}) {
    this.decoder = null;
    this.isConfigured = false;
    this.onDecodeError = params.onDecodeError || console.error;
    this.onStatusChange = params.onStatusChange || (() => {});
    this.onFirstFrameDecoded = params.onFirstFrameDecoded || (() => {});
    // 'avc1.42E01F' for H264 or 'hev1.1.6.L93.B0' for H265(https://www.w3.org/TR/webcodecs-codec-registry/#video-codec-registry)
    this.keyFrameReceived = false;
    this.decodingStats = {
      totalFrames: 0,
      errorFrames: 0,
      lastFrameTimestamp: 0,
      firstFrameDecoded: false,
      startTime: 0
    };
    this.webcodecDecodeCount = 0;
    this.decoderConfig = null;
    this.initParam = { codecString : '' };
    this.strDecodeType = 'prefer-software';	// 软硬解码方式：软解码--prefer-software  硬解码--prefer-hardware    
    this.codecDescription = null; 
    // 错误熔断：零成功帧且连续 decode 错误说明浏览器实际不支持该 codec（isConfigSupported 误报），停止重建避免死循环
    this.circuitBroken = false;
    this.consecutiveErrors = 0;
    this.CIRCUIT_BREAK_THRESHOLD = 5;
  }

  getDecodeType() {
    return this.strDecodeType;
  }

  /**
   * 获取解码器内部待解码队列深度（实时性保护用）
   */
  getDecodeQueueSize() {
    return (this.decoder && this.decoder.state === 'configured') ? this.decoder.decodeQueueSize : 0;
  }

  /**
   * 初始化解码器
   * @param {string} codec - 'h264' 或 'h265'
   * @param {Function} frameCallback - 处理解码后视频帧的回调函数
   * @throws {Error} 当初始化失败时抛出错误
   */
  async init(videoTypePt, strSystemType, frameCallback, forceAcceleration) {
    try {
      if (!frameCallback || typeof frameCallback !== 'function') {
        throw new Error('[W.VSDecoder.init] frameCallback must be a function');
      }
      this.frameCallback = frameCallback;
      this.initParam.systemType = strSystemType; // 错误重建时沿用，重建日志需要
      var strVideoFormat = '';
      // 设置编解码格式
      switch (videoTypePt) {
        case 102:
          this.initParam.dataType = videoTypePt;
          strVideoFormat = 'h264';
          this.initParam.codecString = 'avc1.640028';//'avc1.640028':Level 4.1   'avc1.42E01F'
          break;
        case 104:
          this.initParam.dataType = videoTypePt;
          strVideoFormat = 'h265';
          this.initParam.codecString = 'hev1.1.6.L93.B0';
          break;
        default:
          throw new Error(
            `[W.VSDecoder.init] Unsupported codec, pt: ${videoTypePt}. Only 102(h264) and 104(h265) are supported.`
          );
      }

      // 修改解码器配置
      this.decoderConfig = {
        codec: this.initParam.codecString,
        optimizeForLatency: true,
        allowIncompleteStream: true
      };
      if (this.codecDescription) {
        this.decoderConfig.description = this.codecDescription;
      }
      var support = false;
      // 记录当前强制档位：解码器异常重建时必须保持该档位，避免软解档重建时又探测回已失败的硬解
      this.initParam.forceAcceleration = ('prefer-hardware' === forceAcceleration || 'prefer-software' === forceAcceleration) ? forceAcceleration : null;

      // 降级/恢复时强制指定解码档位（跳过探测，避免软解重建又探测回硬解）；仍需 isConfigSupported 校验
      if ('prefer-hardware' === forceAcceleration || 'prefer-software' === forceAcceleration) {
        let probeForce = await VideoDecoder.isConfigSupported({
          codec: this.initParam.codecString,
          hardwareAcceleration: forceAcceleration,
        });
        support = probeForce && probeForce.supported;
        if (support) {
          this.strDecodeType = forceAcceleration;
          this.decoderConfig.hardwareAcceleration = forceAcceleration;
        }
      } else {
        // 先探测硬解、不支持再探测软解（isConfigSupported 需判 .supported）。
        // ARM 同样优先硬解，避免多路 1080P 软解吞吐不足导致队列积压卡顿
        // 检查浏览器是否支持该编解码格式的硬件解码
        var probeHw = await VideoDecoder.isConfigSupported({
          codec: this.initParam.codecString,
          hardwareAcceleration: 'prefer-hardware',
        });
        support = probeHw && probeHw.supported;
        if (support) {
          this.strDecodeType = 'prefer-hardware';
          this.decoderConfig.hardwareAcceleration = 'prefer-hardware';
        } else {
          // 硬解不支持时回退检查软解码
          var probeSw = await VideoDecoder.isConfigSupported({
            codec: this.initParam.codecString,
          });
          support = probeSw && probeSw.supported;
          if (support) {
            this.decoderConfig.hardwareAcceleration = 'prefer-software';
            this.strDecodeType = 'prefer-software';
          }
        }
      }

      if (!support) {
        throw new Error('[W.VSDecoder.init] webcodecs not support dataType(' + strVideoFormat + ') Codec ' + this.initParam.codecString + ' in this browser, both prefer-hardware and prefer-software');
      }
      console.info('[W.VSDecoder.init] systemType:', strSystemType, ', webcodecs support dataType(', strVideoFormat, '), codec:', this.initParam.codecString, ', decodeType:', this.strDecodeType); 


      // 创建解码器
      this.decoder = new VideoDecoder({
        output: frame => {
          try {
            if (!this.decodingStats.firstFrameDecoded) {
              this.decodingStats.firstFrameDecoded = true;
              this.decodingStats.startTime = performance.now();
              this.onFirstFrameDecoded();
            }

            this.consecutiveErrors = 0; // 成功输出一帧，错误计数清零
            this.decodingStats.totalFrames++;
            this.decodingStats.lastFrameTimestamp = frame.timestamp;
            frameCallback(frame);
          } catch (e) {   
            this.onStatusChange({
              status: 'failed',
              message: '[W.VSDecoder] output handler get fatel, error: ' + e.message
            });  
          } finally {
            if (frame && !frame.closed) {
              frame.close();
            }
          }
        },
        error: error => {
          this.handleDecoderError(error);
        }
      });
      await this.decoder.configure(this.decoderConfig);

      console.log('[W.VSDecoder.init] webcodes decoder create success,  codecString=', this.initParam.codecString);
      return true;
    } catch (error) {
      const errorMessage = this.getErrorMessage(error);
      this.onStatusChange({
        status: 'failed',
        message: '[W.VSDecoder.init] Decoder initialization failed: ' + errorMessage
      });  
      throw error;
    }
  }

  /**
   * 强制降级到软解：不 flush（卡死的解码器 flush 可能挂起），直接关闭后按 prefer-software 重建
   * @returns {Promise<boolean>} 软解重建是否成功
   */
  async degradeToSoftware() {
    try {
      if (this.decoder) {
        try { this.decoder.close(); } catch (e) { }
        this.decoder = null;
      }
      this.isConfigured = false;
      this.keyFrameReceived = false;
      this.circuitBroken = false;
      this.consecutiveErrors = 0;
      this.decodingStats = {
        totalFrames: 0,
        errorFrames: 0,
        lastFrameTimestamp: 0,
        firstFrameDecoded: false,
        startTime: 0
      };
      return await this.init(this.initParam.dataType, this.initParam.systemType, this.frameCallback, 'prefer-software');
    } catch (e) {
      return false;
    }
  }

  /**
   * 获取格式化的错误信息
   * @param {Error} error - 错误对象
   * @returns {string} 格式化的错误信息
   */
  getErrorMessage(error) {
    const errorMessages = {
      'VideoDecoder API requires HTTPS': '视频解码需要在HTTPS环境下运行',
      'WebCodecs API is not supported in this browser':
        '当前浏览器不支持WebCodecs API，请使用最新版Chrome或Firefox浏览器',
      'VideoDecoder is not supported in this browser':
        '当前浏览器不支持VideoDecoder，请使用最新版Chrome或Firefox浏览器',
      'EncodedVideoChunk is not supported in this browser':
        '当前浏览器不支持EncodedVideoChunk，请使用最新版Chrome或Firefox浏览器'
    };

    return errorMessages[error.message] || error.message;
  }

  /**
   * 处理解码器错误
   * @param {Error} error - 解码器错误
   */
  async handleDecoderError(error) {
    // 已熔断：浏览器实际不支持该 codec，不再重建
    if (this.circuitBroken) {
      return;
    }
    this.consecutiveErrors++;
    const errorInfo = {
      timestamp: Date.now(),
      error: error,
      decodingStats: { ...this.decodingStats }
    };

    // 根据错误类型进行处理
    switch (error.name) {
      case 'DataError':
        errorInfo.type = 'invalid_data';
        errorInfo.message = '收到无效的视频数据';
        break;
      case 'EncodingError':
        errorInfo.type = 'decoding_error';
        errorInfo.message = '视频解码过程中出错';
        break;
      default:
        errorInfo.type = 'unknown_error';
        errorInfo.message = '解码器发生未知错误';
    }
    // 带上浏览器返回的真实错误名，便于定位（不同浏览器抛出的 name 不一致）
    errorInfo.message += ' [' + (error && error.name ? error.name : 'unknown')
      + (error && error.message ? ': ' + error.message : '') + ']';

    // 触发错误回调
    if (this?.decoder?.state === 'closed') {
      errorInfo.restart = true;
      this.onDecodeError(errorInfo);
    } else {
      this.onStatusChange({
        status: 'failed',
        message: errorInfo.message
      });
    }

    // 错误风暴熔断：一帧都没解出来就连续出错，重建多少次都会立刻再失败，停止重建
    if (this.decodingStats.totalFrames === 0 && this.consecutiveErrors >= this.CIRCUIT_BREAK_THRESHOLD) {
      this.circuitBroken = true;
      console.error('[W.VSDecoder] circuit broken: ' + this.consecutiveErrors
        + ' consecutive decode errors with no frame output, codec ' + this.initParam.codecString
        + ' is not decodable in this browser, stop recreating.');
      this.onStatusChange({
        status: 'failed',
        message: '[W.VSDecoder] codec ' + this.initParam.codecString + ' 持续解码失败且无画面输出, 已停止重建解码器'
      });
      return;
    }

    // 尝试恢复解码器
    if (this?.decoder?.state === 'closed') {
      await this.reset();
      const isReCreateDecoder = await this.init(
        this.initParam.dataType,
        this.initParam.systemType,
        this.frameCallback,
        this.initParam.forceAcceleration
      );

      this.onStatusChange({
        status: isReCreateDecoder ? 'recovered' : 'failed',
        message: isReCreateDecoder ? '解码器已重新创建' : '解码器重建失败'
      });
    }
  }

  /**
   * 配置解码器
   * @param {object} config - 解码器配置
   */
  configure(config = {}) {
    const defaultConfig = {
      codec: this.initParam.codecString
    };
    const finalConfig = { ...defaultConfig, ...config };
    this.decoder.configure(finalConfig);
    this.isConfigured = true;
  }  
  
  /**
   * 重新配置解码器
   * @param {object} config - 解码器配置
   */
  reconfigure(config) {
    if (null != this.decoder && undefined != config.description) {
      this.decoderConfig.description = config.description;
      this.codecDescription = config.description;
      this.decoder.configure(this.decoderConfig);
    }
  }

  /**
   * 解码视频数据
   * @param {Uint8Array} chunk - 视频数据
   * @param {number} timestamp - 时间戳
   * @param {boolean} isKeyFrame - 是否为关键帧
   */
  decode(chunk, timestamp, isKeyFrame) {
    if (this.circuitBroken) {
      return; // 该浏览器实际不支持此 codec，不再喂数据
    }
    // 解码器已关闭，或重建中尚未配置完成时都不能送帧：此时若把"已收到关键帧"置位，关键帧本身却被丢弃，
    // 之后送入新解码器的第一帧会是 P 帧
    if (!this.decoder || this.decoder.state !== 'configured') {
      throw new Error('[W.VSDecoder.decode] Decoder is not initialized or has been closed');
    }

    // 如果是关键帧，标记已收到关键帧
    if (isKeyFrame) {
      this.keyFrameReceived = true;	
    }

    // 只有收到关键帧后才开始解码
    if (!this.keyFrameReceived) {
      this.onStatusChange({
        status: 'waiting_keyframe',
        message: '等待关键帧...'
      });
      return;
    }

    const encodedChunk = new EncodedVideoChunk({
      type: isKeyFrame ? 'key' : 'delta',
      timestamp: timestamp,
      duration: null,
      data: chunk
    });

    try {
      this.webcodecDecodeCount++;
      this.decoder.decode(encodedChunk);
    } catch (e) {      
      this.onStatusChange({
        status: 'failed',
        message: '[W.VSDecoder.decode] ' + (isKeyFrame?'key':'delta') + 'frame failure, data.len= ' + chunk.length + ', webcodecDecodeCount= ' + this.webcodecDecodeCount + ', Decode error: ' + e.message
      });      
    }
  }

  /**
   * 重置解码器
   */
  async reset() {
    // 已关闭的解码器（出错后）不需要 flush/reset，但"已收到关键帧"的标记同样失效：
    // 重建出来的新解码器必须从关键帧开始，否则送入的 P 帧会被浏览器拒绝
    // （A key frame is required after configure() or flush()）
    this.keyFrameReceived = false;
    if (this.decoder && this.decoder.state !== 'closed') {
      await this.decoder.flush();
      this.decoder.reset();
    }
  }

  /**
   * 关闭解码器
   */
  async close() {
    if (this.decoder && this.decoder.state !== 'closed') {
      await this.decoder.flush();
      this.decoder.close();
      this.decoder = null;
      this.isConfigured = false;
      this.keyFrameReceived = false;
    }
  }

  /**
   * 刷新解码器缓冲区
   */
  async flush() {
    if (this.decoder) {
      await this.decoder.flush();
    }
  }

  /**
   * 检查帧的有效性
   * @param {VideoFrame} frame - 视频帧
   * @returns {boolean} 帧是否有效
   */
  isFrameValid(frame) {
    // 检查帧的基本属性
    if (!frame || frame.codedWidth <= 0 || frame.codedHeight <= 0) {
      return false;
    }

    // 检查帧数据是否完整
    try {
      const data = new Uint8Array(frame.allocationSize());
      frame.copyTo(data);

      // 检查是否有异常的像素值（可能表示花屏）
      // 这里只是一个简单的示例，你可以根据实际需求调整检测逻辑
      const invalidPixels = data.filter(
        value => value === 0 || value === 255
      ).length;
      const totalPixels = frame.codedWidth * frame.codedHeight;

      if (invalidPixels / totalPixels > 0.9) {
        // 如果超过90%的像素都是纯黑或纯白
        return false;
      }

      return true;
    } catch (e) {
      console.error('Frame data check failed:', e);
      return false;
    }
  }
}
