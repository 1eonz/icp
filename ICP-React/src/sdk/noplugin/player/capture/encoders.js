/** 视频轨道转换流。外层 this 为采集器，转换器方法内的 this 由 TransformStream 指向各自的状态。 */
import { camera } from './session.js';
import { MSP_GLOBAL } from '../player/constants.js';
import { loadWasm } from '../player/video-player.js';

/** 构造 WebCodecs 视频编码流，设备切换后只关闭原代编码器。 */
export function HardEncodeVideoStream(config) {
  const input = camera.current(this);
  return new TransformStream({
    enc_update: this.enc_update,
    encqueue_update: this.encqueue_update,
    enc_aggregate: this.enc_aggregate,
    enc_time: this.enc_time,
    encqueue_aggregate: this.encqueue_aggregate,
    videoEncoder: this.videoEncoder,
    /** 每次换摄像头重新探测实际配置，只允许本代编码器向转换流输出。 */
    async start(controller) {
      this.frameCounter = 0;
      this.seqNo = 0;
      this.keyframeIndex = 0;
      this.deltaframeIndex = 0;
      this.pending_outputs = 0;
      input.encoder =
        this.encoder =
        this.videoEncoder =
          new VideoEncoder({
            output: (chunk, cfg) => {
              if (!input.active || input.encoder !== this.encoder) return;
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
              chunk.seqNo = this.seqNo;
              chunk.keyframeIndex = this.keyframeIndex;
              chunk.deltaframeIndex = this.deltaframeIndex;
              controller.enqueue(chunk);
            },
            error: (e) => {
              console.warn({ severity: 'fatal', text: `Encoder error: ${e.message}` });
            },
          });
      try {
        const encoderSupport = await VideoEncoder.isConfigSupported(config);
        if (!input.active || input.encoder !== this.encoder) return;
        if (encoderSupport.supported) {
          this.encoder.configure(encoderSupport.config);
        } else {
          console.warn({ severity: 'fatal', text: 'Config not supported:\n' + JSON.stringify(encoderSupport.config) });
        }
      } catch (e) {
        console.warn({ severity: 'fatal', text: `Configuration error: ${e.message}` });
      }
    },
    // 管道自然结束与主动关闭共用同一原生编码器出口。
    flush() {
      camera.closeEncoder(input);
    },
    /** 一帧只归还一次。原 30 帧门槛不变，未配置或同步失败的请求不得占用等不到的输出名额。 */
    transform(frame) {
      try {
        if (!input.active || this.pending_outputs > 30 || this.encoder.state !== 'configured') return;
        const keyFrame = this.frameCounter % config.keyInterval === 0;
        this.encqueue_update(this.encoder.encodeQueueSize, this.encqueue_aggregate);
        const before = performance.now();
        const timestamp = frame.timestamp;
        this.encoder.encode(frame, { keyFrame });
        this.frameCounter++;
        this.pending_outputs++;
        this.enc_update(this.enc_aggregate, { output: 0, timestamp, time: before });
      } catch (error) {
        if (input.active) console.warn('[VideoCapture] 视频编码失败', error?.name);
      } finally {
        frame.close();
      }
    },
  });
}

/** 构造 WASM 编码流，复用本代离屏画布和回调登记。 */
export function SoftEncodeVideoStream(config) {
  const input = camera.current(this);
  return new TransformStream({
    // 转换器的 this 由浏览器维护，显式保存本路采集器，避免异步初始化时误用转换器字段。
    capture: this,
    /** 只登记属于这次输入流的 RTP 回调。流关闭时由 camera.finish 撤销。 */
    async start(controller) {
      const { capture } = this;
      const wasmInstance = window[MSP_GLOBAL.wasmInstance] || (await loadWasm());
      if (!input.active || !wasmInstance) return;
      this.wasmInstance = wasmInstance;
      const callbackPtrRtp = camera.attach(input, wasmInstance, (pointer, length) => {
        if (!input.active) return;
        const bytes = wasmInstance.HEAP8.subarray(pointer, pointer + length);
        controller.enqueue(new Uint8Array(bytes));
      });

      this.wasmInstance._InitEncoder(callbackPtrRtp, capture.frameWidth, capture.frameHeight, capture.encodeFrameRate);
    },
    /** 将借到的画面转换为紧凑 I420，编码和调试预览共用结果。 */
    async transform(frame) {
      const { capture } = this;
      try {
        if (!input.active || !this.wasmInstance) return;
        // 同一条软编码输入复用画布，换分辨率时才重置像素存储。
        const canvas = camera.surface(input, frame.displayWidth, frame.displayHeight);

        const ctx = canvas.getContext('2d');
        ctx.drawImage(frame, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const yuvData = capture.rgbToYUV(imageData.data, canvas.width, canvas.height);

        // 如果需要显示转换后的 YUV 数据
        if (capture.ifShowConverterYUVBox) {
          capture.showConverterYUV(yuvData);
        }
        if (yuvData) {
          camera.encode(this.wasmInstance, yuvData, capture.ssrcVideo);

          if (capture.debugH264AndPcm.downloadPCMAndH265) capture.addFrame(yuvData);
        }
      } catch (error) {
        if (input.active) capture.handleError('[fatal] SoftEncodeVideoStream transform get error:', error);
      } finally {
        // 输入帧归本次转换所有。停止、编码失败和正常路径都只关闭一次。
        frame?.close();
      }
    },
  });
}
