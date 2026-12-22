/**
 * 页端独立 WebCodecs 解码入口，仅在宿主直接送入编码帧时使用。常规视频通话在专用 Worker 中解码。
 * 能力探测和错误恢复跨越异步边界，关闭后旧实例不得继续配置或向下一代播放器发送画面。
 */
import { createPageDecoders } from '../../../bridge/page-decoder.ts';
import { browserProbe } from '../../lifecycle/browser-wait.ts';

// 实例身份比通话号可靠。关闭时立即撤销正在等待的能力查询和恢复任务。
const decoders = createPageDecoders();

/**
 * 按关键帧起播并将解码结果交还页端播放器。能力探测只能说明配置可用，持续解码错误仍会触发降级回调。
 * @param {object} params 原播放器的错误、状态、首帧和熔断回调集合
 */
export default class VideoStreamDecoder {
  /** 仅归一化能力记忆的键。实际配置、原错误回调和码流中的视频格式均保留原写法。 */
  static formatKey(codec) {
    const name = String(codec).toLowerCase();
    if (name === 'avc1.640028') return 'h264';
    if (name === 'hev1.1.6.l93.b0') return 'h265';
    return name;
  }
  /** 创建独立页端解码器的回调与统计。真实视频通话由专用 Worker 解码，不重复申请同路实例。 */
  constructor(params = {}) {
    this.decoder = null;
    this.isConfigured = false;
    this.onDecodeError = params.onDecodeError || console.error;
    this.onStatusChange = params.onStatusChange || (() => {});
    this.onFirstFrameDecoded = params.onFirstFrameDecoded || (() => {});
    // 直到 init 指定 H.264 或 H.265 后才能确定准确的 codec 字符串。
    this.codecString = '';
    this.keyFrameReceived = false;
    this.decodingStats = {
      totalFrames: 0,
      errorFrames: 0,
      lastFrameTimestamp: 0,
      firstFrameDecoded: false,
      startTime: 0,
    };
    this.strSystemType = null;
    this.strDecodeType = 'prefer-software'; // 软硬解码方式：软解码--prefer-software  硬解码--prefer-hardware
    // 连续解码失败且尚无成功帧时尽早停止重试，避免能力探测与实际解码不一致导致高负载。
    // （Firefox 有 VideoDecoder API 且 isConfigSupported 误报支持 H265，但实际 decode 持续失败，
    //  会陷入 "error→reset→recreate→error" 死循环吃满 CPU）
    this.circuitBroken = false; // 是否已熔断
    this.consecutiveErrors = 0; // 连续错误计数（成功输出一帧即清零）
    this.CIRCUIT_BREAK_THRESHOLD = 5; // 连续错误阈值
    this.onCircuitBreak = params.onCircuitBreak || (() => {}); // 熔断回调（上层切换 wasm 软解）
  }
  /**
   * 检查环境支持情况
   * @returns {boolean} 是否支持所需的API
   * @param {boolean} throwOnFailure 播放器选择档位时传 false，直接使用 WASM，显式初始化仍抛原错误。
   * @throws {Error} 默认检查在环境不支持时抛出具体原因
   */
  static checkEnvironment(throwOnFailure = true) {
    // 检查是否支持 VideoDecoder
    if (!window.VideoDecoder) {
      if (!throwOnFailure) return false;
      throw new Error('VideoDecoder is not supported in this browser');
    }

    // 检查是否支持 EncodedVideoChunk
    if (!window.EncodedVideoChunk) {
      if (!throwOnFailure) return false;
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
  async init(codec, strSystemType, frameCallback) {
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
          this.codecString = 'avc1.640028'; // H.264 High Profile，Level 4.0，与专用线程配置一致。
          break;
        case 'h265':
          this.codecString = 'hev1.1.6.L93.B0';
          break;
        default:
          throw new Error(`Unsupported codec: ${codec}. Only h264 and h265 are supported.`);
      }

      // 修改解码器配置
      var decoderConfig = {
        codec: this.codecString,
        optimizeForLatency: true,
        allowIncompleteStream: true,
      };
      var support = false;
      this.strSystemType = strSystemType;

      if ('h264' == codec.toLowerCase()) {
        // 检查浏览器是否支持该编解码格式的硬解码
        if (strSystemType.includes('window')) {
          support = await browserProbe(
            VideoDecoder.isConfigSupported({
              codec: this.codecString,
              hardwareAcceleration: 'prefer-hardware',
            }),
          );
          if (support) {
            this.strDecodeType = 'prefer-hardware';
          }
        } else {
          support = await browserProbe(
            VideoDecoder.isConfigSupported({
              codec: this.codecString,
            }),
          );
          if (support) {
            this.strDecodeType = 'prefer-software';
          }
        }
      } else if ('h265' == codec.toLowerCase()) {
        // 检查浏览器是否支持该编解码格式的软解码
        support = await browserProbe(
          VideoDecoder.isConfigSupported({
            codec: this.codecString,
          }),
        );
        if (support) {
          this.strDecodeType = 'prefer-software';
        }
      }

      if (decoders.stopped(this)) return;
      if (!support || support.supported === false) {
        throw new Error(
          'webcodecs not support dataType(' +
            codec.toLowerCase() +
            ') Codec ' +
            this.codecString +
            ' in this browser, both prefer-hardware and prefer-software',
        );
      }
      console.info(
        'webcodecs support dataType(',
        codec.toLowerCase(),
        '), codec:',
        this.codecString,
        ', decodeType:',
        this.strDecodeType,
      );

      // 包装对象在浏览器报错后原位重建。每个回调还要认领具体的原生实例，旧帧只在 finally 中归还。
      const current = new VideoDecoder({
        output: (frame) => {
          try {
            if (decoders.stopped(this) || current !== this.decoder) return;
            if (this.isFrameValid(frame)) {
              if (!this.decodingStats.firstFrameDecoded) {
                this.decodingStats.firstFrameDecoded = true;
                this.decodingStats.startTime = performance.now();
                this.onFirstFrameDecoded();
                if (decoders.stopped(this) || current !== this.decoder) return;
              }

              this.consecutiveErrors = 0; // 成功输出一帧，错误计数清零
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
        error: (error) => {
          if (decoders.stopped(this) || current !== this.decoder) return;
          // 错误后的重建同样可能超时。旧实例已关闭时不再回调，活跃实例则通知原播放器原位降级。
          this.handleDecoderError(error).catch((failure) => {
            if (!decoders.stopped(this) && !this.circuitBroken) this.onCircuitBreak(this.codecString, failure);
          });
        },
      });
      this.decoder = current;
      this.keyFrameReceived = false;
      await current.configure(decoderConfig);

      return true;
    } catch (error) {
      if (decoders.stopped(this)) return;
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
      'WebCodecs API is not supported in this browser': '当前浏览器不支持WebCodecs API，请使用最新版Chrome浏览器',
      'VideoDecoder is not supported in this browser': '当前浏览器不支持VideoDecoder，请使用最新版Chrome浏览器',
      'EncodedVideoChunk is not supported in this browser':
        '当前浏览器不支持EncodedVideoChunk，请使用最新版Chrome浏览器',
    };

    return errorMessages[error.message] || error.message;
  }

  /**
   * 处理解码器错误
   * @param {Error} error - 解码器错误
   */
  async handleDecoderError(error) {
    if (decoders.stopped(this)) return;
    // 熔断后不再重建解码器（避免错误风暴死循环），decode() 也会拒绝继续喂数据
    if (this.circuitBroken) {
      return;
    }
    this.consecutiveErrors++;
    // 已关闭实例的参考画面随实例一起失效。必须在回调以及任何异步重建前撤销，避免新实例先吃到预测帧。
    if (this.decoder?.state === 'closed') this.keyFrameReceived = false;

    const errorInfo = {
      timestamp: Date.now(),
      error: error,
      decodingStats: { ...this.decodingStats },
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
      error: errorInfo,
    });

    // 错误风暴熔断：连续多次错误即熔断，停止重建，通知上层切换 wasm 软解码。
    // 否则会陷入 error→reset→recreate→error 死循环吃满 CPU。
    // - 尚未成功出帧时连续 5 次失败就停止重建。配置可用并不保证具体码流能解出画面。
    // - 曾成功解码过但随后持续错误（码流异常/驱动崩溃）→ 放宽阈值再熔断，
    //   避免重建循环无限消耗 CPU（旧实现仅覆盖零帧场景，此处放宽）
    const isZeroFrameBreak =
      this.consecutiveErrors >= this.CIRCUIT_BREAK_THRESHOLD && this.decodingStats.totalFrames === 0;
    const isPersistentBreak = this.consecutiveErrors >= this.CIRCUIT_BREAK_THRESHOLD * 6; // 曾可用，给更高容错（30 次连续错误）
    if (isZeroFrameBreak || isPersistentBreak) {
      this.circuitBroken = true;
      console.warn(
        `[VideoStreamDecoder] circuit broken: ${this.consecutiveErrors} consecutive decode errors (frames output: ${this.decodingStats.totalFrames}), codec ${this.codecString} keeps failing in this browser, stop recreating.`,
      );
      this.onStatusChange({
        status: 'circuit_broken',
        error: errorInfo,
        message: '解码器连续错误已熔断，请切换软解码',
      });
      try {
        if (this.decoder && this.decoder.state !== 'closed') {
          this.decoder.close();
        }
      } catch (e) {
        /* ignore */
      }
      this.onCircuitBreak(this.codecString);
      return;
    }

    // 尝试恢复解码器
    if (this?.decoder?.state === 'closed') {
      await this.reset();
      if (decoders.stopped(this)) return;
      const isReCreateDecoder = await this.init(
        this.codecString === 'avc1.640028' ? 'h264' : 'h265',
        this.strSystemType,
        this.frameCallback,
      );

      if (decoders.stopped(this)) return;
      this.onStatusChange({
        status: isReCreateDecoder ? 'recovered' : 'failed',
        message: isReCreateDecoder ? '解码器已重新创建' : '解码器重建失败',
      });
    }
  }

  /**
   * 配置解码器
   * @param {object} config - 解码器配置
   */
  configure(config = {}) {
    const defaultConfig = {
      codec: this.codecString,
    };
    const finalConfig = { ...defaultConfig, ...config };
    this.decoder.configure(finalConfig);
    this.keyFrameReceived = false;
    this.isConfigured = true;
  }

  /**
   * 解码视频数据
   * @param {Uint8Array} chunk - 视频数据
   * @param {number} timestamp - 时间戳
   * @param {boolean} isKeyFrame - 是否为关键帧
   */
  decode(chunk, timestamp, isKeyFrame) {
    // 已熔断：该浏览器实际不支持此 codec，拒绝继续解码（上层应已切换 wasm 软解）
    if (this.circuitBroken) {
      return;
    }
    if (!this.decoder || this.decoder.state === 'closed') {
      throw new Error('Decoder is not initialized or has been closed');
    }

    // 只有浏览器确实接受独立画面，后续预测帧才有可引用的图像。单纯构造输入或提交失败都不算成功。
    if (!this.keyFrameReceived && !isKeyFrame) {
      this.onStatusChange({
        status: 'waiting_keyframe',
        message: '等待关键帧...',
      });
      return;
    }

    const encodedChunk = new EncodedVideoChunk({
      type: isKeyFrame ? 'key' : 'delta',
      timestamp: timestamp,
      duration: null,
      data: chunk,
    });

    try {
      this.decoder.decode(encodedChunk);
      if (isKeyFrame) this.keyFrameReceived = true;

      // 更新解码状态
      this.onStatusChange({
        status: 'decoding',
        stats: {
          ...this.decodingStats,
          currentTimestamp: timestamp,
          errorRate: this.decodingStats.errorFrames / this.decodingStats.totalFrames,
        },
      });
    } catch (e) {
      // 被拒绝的图像可能是后续画面的参考，必须从下一个独立画面恢复。
      this.keyFrameReceived = false;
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
    await decoders.close(this);
  }

  /**
   * 刷新解码器缓冲区
   */
  async flush() {
    if (this.decoder) {
      // WebCodecs 规定 flush 之后下一次 decode 必须为关键帧。在发起排空时就生效。
      this.keyFrameReceived = false;
      await this.decoder.flush();
    }
  }

  /**
   * 检查帧的有效性
   * @param {VideoFrame} frame - 视频帧
   * @returns {boolean} 帧是否有效
   */
  isFrameValid(frame) {
    // 只做轻量校验：帧尺寸合法即可。
    // （原实现对每帧做 allocationSize+copyTo+逐像素 filter，
    //  1280x720 下每帧约 92 万次比较，是明显的 CPU 热点，加重解码卡顿）
    if (!frame || frame.codedWidth <= 0 || frame.codedHeight <= 0) {
      return false;
    }
    return true;
  }
}
