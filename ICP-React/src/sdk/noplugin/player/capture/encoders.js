/** 视频轨道转换流。外层 this 为采集器，转换器方法内的 this 由 TransformStream 指向各自的状态。 */
import { camera } from './session.js';
import { browserProbe } from '../../lifecycle/browser-wait.ts';
import { encodeSoftwareFrame, startSoftwareEncoder } from './software-encoder.js';

// 保持旧的 30 帧限流条件。只有已经被限流、持续收到摄像头帧且三秒没有输出，才认定原生编码停滞。
const maxPendingOutputs = 30;
const stallTimeoutMs = 3000;

/** 构造 WebCodecs 视频编码流，设备切换后只关闭原代编码器。 */
export function HardEncodeVideoStream(config) {
  return createNativeStream(this, config);
}

/** 保留原方法的 this 和参数个数。转换流方法的 this 属于转换器，自始至终单独持有采集器和输入代。 */
function createNativeStream(capture, config) {
  const input = camera.current(capture);
  return new TransformStream({
    enc_update: capture.enc_update,
    encqueue_update: capture.encqueue_update,
    enc_aggregate: capture.enc_aggregate,
    enc_time: capture.enc_time,
    encqueue_aggregate: capture.encqueue_aggregate,
    videoEncoder: capture.videoEncoder,
    /** 每次换摄像头重新探测实际配置，只允许本代编码器向转换流输出。 */
    async start(controller) {
      this.frameCounter = 0;
      this.seqNo = 0;
      this.keyframeIndex = 0;
      this.deltaframeIndex = 0;
      this.pending_outputs = 0;
      // 初始档和兼容档已由 processVideoStream 选择。这里专门处理最终配置拒绝或运行期编码器失效，
      // 每代最多降级一次，不重开摄像头。先断开原生输出资格，避免迟到回调与软件编码同时发包。
      this.fallback = (reason) => {
        if (!input.active || this.software) return this.software;
        camera.closeEncoder(input);
        console.warn('[VideoCapture] 原生视频编码不可用，切换至 WASM', reason?.name);
        this.software = startSoftwareEncoder(capture, input, controller, input.sourceSize || config)
          .then((encoder) => (this.ready = encoder))
          .catch((error) => {
            if (!input.active) return;
            this.failed = true;
            capture.handleError('[fatal] SoftEncodeVideoStream initialization failed:', error);
          });
        return this.software;
      };
      // 前置能力探测若被拒绝或超时，复用同一软件交接和发包出口，避免第二次查询又阻塞三秒。
      if (input.nativeProbeFailed) {
        await this.fallback();
        return;
      }
      try {
        input.encoder =
          this.encoder =
          this.videoEncoder =
            new VideoEncoder({
              output: (chunk, cfg) => {
                if (!input.active || input.encoder !== this.encoder || this.software) return;
                if (cfg.decoderConfig) {
                  cfg.decoderConfig.hardwareAcceleration = config.decHwAcceleration;
                  cfg.decoderConfig.optimizeForLatency = config.latencyMode == 'realtime';
                  const decoderConfig = JSON.stringify(cfg.decoderConfig);

                  const configChunk = {
                    type: 'config',
                    seqNo: this.seqNo,
                    keyframeIndex: this.keyframeIndex,
                    deltaframeIndex: this.deltaframeIndex,
                    timestamp: 0,
                    pt: 0,
                    config: decoderConfig,
                  };
                  controller.enqueue(configChunk);
                }
                if (chunk.type != 'config') {
                  const after = performance.now();
                  this.enc_update(this.enc_aggregate, { output: 1, timestamp: chunk.timestamp, time: after });
                }
                chunk.temporalLayerId = 0;
                if (cfg.svc) {
                  chunk.temporalLayerId = cfg.svc.temporalLayerId;
                }
                this.seqNo++;
                if (chunk.type == 'key') {
                  this.keyframeIndex++;
                  this.deltaframeIndex = 0;
                } else {
                  this.deltaframeIndex++;
                }
                this.pending_outputs--;
                this.lastProgressMs = performance.now();
                chunk.seqNo = this.seqNo;
                chunk.keyframeIndex = this.keyframeIndex;
                chunk.deltaframeIndex = this.deltaframeIndex;
                controller.enqueue(chunk);
              },
              error: (error) => {
                // 原生错误回调可能晚于换设备或主动 stop，不能再次打开已被移交的软件出口。
                if (input.active && input.encoder === this.encoder) this.fallback(error);
              },
            });
        const support = await browserProbe(VideoEncoder.isConfigSupported(config));
        if (!input.active || input.encoder !== this.encoder) return;
        if (!support.supported) {
          await this.fallback();
          return;
        }
        this.encoder.configure(support.config);
      } catch (error) {
        if (input.active) await this.fallback(error);
      }
    },
    /** 管道自然结束与主动关闭共用同一原生编码器出口。 */
    flush() {
      camera.closeEncoder(input);
    },
    /** 只为已成功提交的原生帧计数，单次同步错误可用同一张未关闭的输入直接做软件编码。 */
    async transform(frame) {
      try {
        if (!input.active || this.failed) return;
        if (!this.software && this.encoder?.state !== 'configured') await this.fallback();
        if (!this.software && this.pending_outputs > maxPendingOutputs) {
          if (performance.now() - this.lastProgressMs < stallTimeoutMs) return;
          // 某些驱动既不报错也不再出包。仍有新帧时借这次输入降级，无输入或挂断后没有定时器唤醒。
          await this.fallback(new DOMException('视频编码长时间无输出', 'TimeoutError'));
        }
        if (!this.software) {
          const keyFrame = this.frameCounter % config.keyInterval === 0;
          this.encqueue_update(this.encoder.encodeQueueSize, this.encqueue_aggregate);
          const before = performance.now();
          try {
            if (this.pending_outputs === 0) this.lastProgressMs = before;
            this.encoder.encode(frame, { keyFrame });
            this.frameCounter++;
            this.pending_outputs++;
            this.enc_update(this.enc_aggregate, { output: 0, timestamp: frame.timestamp, time: before });
            return;
          } catch (error) {
            await this.fallback(error);
          }
        }
        const encoder = this.ready || (await this.software);
        encodeSoftwareFrame(capture, input, encoder, frame);
      } catch (error) {
        if (input.active && !this.failed) {
          this.failed = true;
          capture.handleError('[fatal] SoftEncodeVideoStream transform get error:', error);
        }
      } finally {
        frame.close();
      }
    },
  });
}

/** 原有 WASM 摄像头入口。独立软件模式直接输出原 RTP，保留调试预览及错误路由。 */
export function SoftEncodeVideoStream(config) {
  return createSoftwareStream(this);
}

/** 软件转换流使用采集器的实际尺寸，外部传入的旧配置仍由原入口接收。 */
function createSoftwareStream(capture) {
  const input = camera.current(capture);
  return new TransformStream({
    async start(controller) {
      this.software = await startSoftwareEncoder(capture, input, controller);
    },
    transform(frame) {
      try {
        encodeSoftwareFrame(capture, input, this.software, frame);
      } catch (error) {
        if (input.active) capture.handleError('[fatal] SoftEncodeVideoStream transform get error:', error);
      } finally {
        frame?.close();
      }
    },
  });
}
