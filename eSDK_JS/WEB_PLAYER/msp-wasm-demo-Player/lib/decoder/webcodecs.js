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
    this.codecString = '';
    this.keyFrameReceived = false;
    this.decodingStats = {
      totalFrames: 0,
      errorFrames: 0,
      lastFrameTimestamp: 0,
      firstFrameDecoded: false,
      startTime: 0
    };
  }
  /**
   * 检查环境支持情况
   * @returns {boolean} 是否支持所需的API
   * @throws {Error} 当环境不支持时抛出具体原因
   */
  static checkEnvironment(checkEnvironment = false) {
    // 检查是否为HTTPS环境
    if (
      window.location.protocol !== 'https:' &&
      window.location.hostname !== 'localhost'
    ) {
      if (checkEnvironment) throw new Error('VideoDecoder API requires HTTPS');
      else console.warn('VideoDecoder API requires HTTPS');
    }

    // 检查是否支持 VideoDecoder
    if (!('VideoDecoder' in window)) {
      throw new Error('VideoDecoder is not supported in this browser');
    }

    // 检查是否支持 EncodedVideoChunk
    if (!('EncodedVideoChunk' in window)) {
      throw new Error('EncodedVideoChunk is not supported in this browser');
    }

    return true;
  }

  /**
   * 初始化解码器
   * @param {string} codec - 'h264' 或 'h265'
   * @param {Function} frameCallback - 处理解码后视频帧的回调函数
   * @throws {Error} 当初始化失败时抛出错误
   */
  async init(codec, frameCallback) {
    try {
      // 首先检查环境支持情况
      VideoStreamDecoder.checkEnvironment();

      if (!frameCallback || typeof frameCallback !== 'function') {
        throw new Error('frameCallback must be a function');
      }
      this.frameCallback = frameCallback;

      // 设置编解码格式
      switch (codec.toLowerCase()) {
        case 'h264':
          this.codecString = 'avc1.42E01F';
          break;
        case 'h265':
          this.codecString = 'hev1.1.6.L93.B0';
          break;
        default:
          throw new Error(
            `Unsupported codec: ${codec}. Only h264 and h265 are supported.`
          );
      }

      // 检查浏览器是否支持该编解码格式
      const support = await VideoDecoder.isConfigSupported({
        codec: this.codecString
      });

      if (!support) {
        throw new Error(`Codec ${codec} is not supported in this browser`);
      }

      // 修改解码器配置
      const decoderConfig = {
        codec: this.codecString,
        hardwareAcceleration: 'prefer-hardware',
        optimizeForLatency: true,
        allowIncompleteStream: true
      };

      // 创建解码器
      this.decoder = new VideoDecoder({
        output: frame => {
          console.log("硬解frame", frame)
          try {
            if (this.isFrameValid(frame)) {
              if (!this.decodingStats.firstFrameDecoded) {
                this.decodingStats.firstFrameDecoded = true;
                this.decodingStats.startTime = performance.now();
                this.onFirstFrameDecoded();
              }

              this.decodingStats.totalFrames++;
              this.decodingStats.lastFrameTimestamp = frame.timestamp;
              frameCallback(frame);
            } else {
              this.decodingStats.errorFrames++;
              this.onDecodeError(new Error('Invalid frame detected'));
            }
          } catch (e) {
            console.error('Frame callback error:', e);
            this.onDecodeError(e);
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
      await this.decoder.configure(decoderConfig);

      return true;
    } catch (error) {
      const errorMessage = this.getErrorMessage(error);
      console.error(`Decoder initialization failed: ${errorMessage}`);
      throw error;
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
        '当前浏览器不支持WebCodecs API，请使用最新版Chrome浏览器',
      'VideoDecoder is not supported in this browser':
        '当前浏览器不支持VideoDecoder，请使用最新版Chrome浏览器',
      'EncodedVideoChunk is not supported in this browser':
        '当前浏览器不支持EncodedVideoChunk，请使用最新版Chrome浏览器'
    };

    return errorMessages[error.message] || error.message;
  }

  /**
   * 处理解码器错误
   * @param {Error} error - 解码器错误
   */
  async handleDecoderError(error) {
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

    // 触发错误回调
    this.onDecodeError(errorInfo);

    // 更新状态
    this.onStatusChange({
      status: 'error',
      error: errorInfo
    });

    // 尝试恢复解码器
    if (this?.decoder?.state === 'closed') {
      await this.reset();
      // this.keyFrameReceived = false;
      const isReCreateDecoder = await this.init(
        this.codecString === 'avc1.42E01F' ? 'h264' : 'h265',
        this.frameCallback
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
      codec: this.codecString
    };
    const finalConfig = { ...defaultConfig, ...config };
    this.decoder.configure(finalConfig);
    this.isConfigured = true;
  }

  /**
   * 解码视频数据
   * @param {Uint8Array} chunk - 视频数据
   * @param {number} timestamp - 时间戳
   * @param {boolean} isKeyFrame - 是否为关键帧
   */
  decode(chunk, timestamp, isKeyFrame) {
    if (!this.decoder || this.decoder.state === 'closed') {
      throw new Error('Decoder is not initialized or has been closed');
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
      this.decoder.decode(encodedChunk);

      // 更新解码状态
      this.onStatusChange({
        status: 'decoding',
        stats: {
          ...this.decodingStats,
          currentTimestamp: timestamp,
          errorRate:
            this.decodingStats.errorFrames / this.decodingStats.totalFrames
        }
      });
    } catch (e) {
      console.error('Decode error:', e);
      this.onDecodeError(e);
    }
  }

  /**
   * 重置解码器
   */
  async reset() {
    if (this.decoder && this.decoder.state !== 'closed') {
      await this.decoder.flush();
      this.decoder.reset();
      this.keyFrameReceived = false;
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

/*
const decoder = new VideoStreamDecoder({
  onDecodeError: (error) => {
    console.error('解码错误:', error.message);
    // 可以在这里更新UI显示错误信息
  },
  onStatusChange: (status) => {
    console.log('解码器状态:', status);
    // 可以在这里更新UI显示当前状态
  },
  onFirstFrameDecoded: () => {
    console.log('首帧解码完成！');
    // 可以在这里隐藏加载提示
  }
}); 
 */
