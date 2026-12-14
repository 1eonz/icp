
  /**
   * 处理视频流
   * @async
   * @description
   *  - 如果 dataFormat === H264, 配置 H.264 编码器
   *  - 如果 dataFormat === YUV,  将视频帧转换为 YUV
   *  - 如果 renderConverterYUV,  在 canvas 上显示转换后的 YUV
   *  - 使用 wasm 将 YUV 转换为 RTP
   * @throws {Error} VIDEO_PROCESSING_ERROR - 处理视频帧时出错
   */
  async processVideoStream() {
    // 真实视频可用：先停止静默帧，避免静默流与真实流并存
    this.stopSilentVideo("real-device");
    console.log('[processVideoStream] entry, time:\t', Date.now());
    const videoTrack = this.mediaStream.getVideoTracks()[0];
    // Firefox 等不支持 MediaStreamTrackProcessor / VideoEncoder 的浏览器：
    // 回退到隐藏 video + 定时抓帧 + wasm 软编码（RGB->YUV->_YUVToRTP）
    if (typeof MediaStreamTrackProcessor === 'undefined') {
      console.warn('[processVideoStream] MediaStreamTrackProcessor not supported, fallback to canvas capture + wasm soft encode.');
      return this.processVideoStreamByCanvas();
    }
    // 浏览器支持 MSTP 但不支持 VideoEncoder 时，H264 硬编码降级为 wasm 软编码
    if (this.dataFormat === VideoCapture.COVERT_DATA_FORMAT.H264
        && !('VideoEncoder' in window)) {
      console.warn('[processVideoStream] VideoEncoder not supported, fallback to wasm soft encode (YUV).');
      this.dataFormat = VideoCapture.COVERT_DATA_FORMAT.YUV;
    }
    // dataFormat 非法（如页面未写入 encodeType 导致 null）时按浏览器能力兜底；
    // 否则下面 H264/YUV 两条分支都不会进入，导致完全不编码、对端看不到画面
    if (this.dataFormat !== VideoCapture.COVERT_DATA_FORMAT.H264
        && this.dataFormat !== VideoCapture.COVERT_DATA_FORMAT.YUV) {
      this.dataFormat = ('VideoEncoder' in window)
        ? VideoCapture.COVERT_DATA_FORMAT.H264
        : VideoCapture.COVERT_DATA_FORMAT.YUV;
      console.warn('[processVideoStream] invalid dataFormat, fallback to', this.dataFormat);
    }
    const trackProcessor = new MediaStreamTrackProcessor({ track: videoTrack });
    this.inputVideoStream = trackProcessor.readable;

    // 获取视频设置
    const settings = videoTrack.getSettings();

    // 根据 dataFormat 初始化不同的编码器
    if (this.dataFormat === VideoCapture.COVERT_DATA_FORMAT.H264) {//硬编码
      const config = {
        codec: "avc1.640028",//L1T1: 42002A    L3T3: 640032 High Profile Level 4.0 :640028
        width: settings.width,
        height: settings.height,
        alpha: "discard",
        avc: {
            "format": "annexb"
        },
        bitrate: "2000000", //比特率 2M bps
        bitrateMode: "variable",//constant: 严格保持比特率稳定，画质可能波动 variable: 根据画面复杂度动态分配比特率，画质更稳定
        decHwAcceleration: "prefer-hardware",
        framerate: 25,//每秒25帧
        // hardwareAcceleration: "prefer-hardware",
        keyInterval: "50",  //每50帧一次关键帧
        latencyMode: "realtime",//quality: 质量优先     realtime: 实时性、速度优先
        pt: 102,
        ssrc: this.ssrcVideo
      };
      
      // 创建视频流 硬编码处理流程
      try {
        const encoderSupport = await VideoEncoder.isConfigSupported(config);
        if (!encoderSupport.supported) {
            console.warn('不支持的分辨率，自动降低分辨率, 原始分辨率:', settings.width, 'x', settings.height );
            config.width = Math.min(settings.width, 640);
            config.height = Math.min(settings.height, 480);
            console.warn('自动降低分辨率结束, 分辨率:', config.width, 'x', config.height);
            config.bitrate = "250000"; //比特率 250kbps
            config.decHwAcceleration = "prefer-software";
            config.codec = "avc1.42001E";
            config.framerate = 15;
        }
        console.log('inputVideoStream pipeThrough by HardEncodeVideoStream start.');
        await this.inputVideoStream
          .pipeThrough(this.HardEncodeVideoStream(config))
          .pipeTo(this.outputHardEncodeVideoStream);
          console.log('inputVideoStream pipeThrough by HardEncodeVideoStream success.');
      } catch (e) {
        console.error('inputVideoStream pipeThrough by HardEncodeVideoStream get fatal, error:', `${e.message}`);
      }
    } else if (this.dataFormat === VideoCapture.COVERT_DATA_FORMAT.YUV) {      
      const config = {};
      // 创建视频流 软编码处理流程
      try {
        console.log('inputVideoStream pipeThrough by SoftEncodeVideoStream start.');
        await this.inputVideoStream
          .pipeThrough(this.SoftEncodeVideoStream(config))
          .pipeTo(this.outputSoftEncodeVideoStream);
          console.log('inputVideoStream pipeThrough by SoftEncodeVideoStream success.');
      } catch (e) {
        console.error('inputVideoStream pipeThrough by SoftEncodeVideoStream get fatal, error:', `${e.message}`);
      }
    }
    console.log('[processVideoStream] leave, time:\t', Date.now());
  }

  /**
   * 无 MediaStreamTrackProcessor 浏览器（如 Firefox）的视频采集回退：
   * 隐藏 video 元素播放 mediaStream，定时抓帧到 canvas，
   * RGB->YUV 后交给 wasm 软编码（_YUVToRTP），输出 RTP 走 onData。
   */
  async processVideoStreamByCanvas() {
    const wasmInstance =
      this.wasmInstance ||
      window[MSP_GLOBAL.wasmInstance] ||
      (await loadWasm());
    if (!wasmInstance) {
      console.error('[processVideoStreamByCanvas] wasm instance unavailable, fallback encode failed.');
      this.handleError('LOADING_WASM_FAILED');
      return;
    }
    this.wasmInstance = wasmInstance;
    // 重入保护：先释放上一轮 canvas 回退的定时器/DOM/函数表槽位，避免旧定时器继续向同一编码器喂帧
    this._stopCanvasFallbackCapture();
    const videoTrack = this.mediaStream.getVideoTracks()[0];
    const settings = videoTrack.getSettings();
    let frameWidth = settings.width || this.frameWidth || 1280;
    let frameHeight = settings.height || this.frameHeight || 720;
    // 软编回退路径主线程开销大（drawImage+getImageData+rgbToYUV 逐像素），
    // 采集分辨率超过 640x480 时钳制（与硬编回退降分辨率同策略），降低主线程负担
    if (frameWidth > 640 || frameHeight > 480) {
      frameWidth = Math.min(frameWidth, 640);
      frameHeight = Math.min(frameHeight, 480);
      console.warn('[processVideoStreamByCanvas] soft encode fallback: clamp capture size to',
        frameWidth, 'x', frameHeight, ' (same policy as hard encode fallback), reduce main-thread cost');
    }
    // 采集帧率固定用编码帧率：wasm 的 RTP 时间戳按固定帧率递增，采集变慢会使视频时间轴快于实际，影响音视频同步
    const encodeFps = this.encodeFrameRate || DEFAULT_ENCODE_FPS;
    const intervalMs = Math.max(MIN_CAPTURE_INTERVAL_MS, Math.round(1000 / encodeFps));

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.style.display = 'none';
    video.srcObject = new MediaStream([videoTrack]);
    document.body.appendChild(video);
    this.fallbackVideoEl = video;

    const canvas = document.createElement('canvas');
    canvas.width = frameWidth;
    canvas.height = frameHeight;
    this.fallbackCanvas = canvas;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    // wasm 编码器输出回调 -> onData 发送 RTP
    const handleRtpData = (start, length) => {
      const u8s = this.wasmInstance.HEAP8.subarray(start, start + length);
      const rtpStream = new Uint8Array(u8s);
      this.onData(rtpStream);
    };
    const callbackPtrRtp = this.wasmInstance.addFunction(handleRtpData, 'vii');
    this._canvasRtpCbPtr = callbackPtrRtp;
    this.wasmInstance._InitEncoder(
      callbackPtrRtp,
      frameWidth,
      frameHeight,
      encodeFps
    );
    // 记录编码器实际宽高：钳制后与 this.frameWidth/frameHeight 可能不同，静默帧必须按此构建
    this._encoderFrameWidth = frameWidth;
    this._encoderFrameHeight = frameHeight;

    await video.play().catch(() => {});
    console.log('[processVideoStreamByCanvas] fallback capture loop start,',
      frameWidth, 'x', frameHeight, '@', intervalMs, 'ms');
    this.fallbackTimerId = setInterval(() => {
      try {
        if (video.readyState < 2) return; // 还没有可绘制帧
        ctx.drawImage(video, 0, 0, frameWidth, frameHeight);
        const imageData = ctx.getImageData(0, 0, frameWidth, frameHeight);
        const yuvData = this.rgbToYUV(imageData.data, frameWidth, frameHeight);
        if (yuvData) {
          const yuvDataPtr = this.wasmInstance._malloc(yuvData.length);
          this.wasmInstance.HEAP8.set(yuvData, yuvDataPtr);
          this.wasmInstance._YUVToRTP(yuvDataPtr, yuvData.length, this.ssrcVideo);
          this.wasmInstance._free(yuvDataPtr);
        }
      } catch (error) {
        this.handleError('[fatal] processVideoStreamByCanvas loop get error:', error);
      }
    }, intervalMs);
  }

  showConverterYUV(yuvData) {
    this.gl.renderImg(this.frameWidth, this.frameHeight, yuvData);
  }

  initConverterYUVBox() {
    const testCanvasBox =
      this.renderConverterYUVBox instanceof Element
        ? this.renderConverterYUVBox
        : document.getElementById(this.renderConverterYUVBox);
    this.testCanvasBox = testCanvasBox;
    const UUID = uuidv4();
    const playerUUIDString = "msp-player-" + UUID;
    const canvas = document.createElement("canvas");
    canvas.id = playerUUIDString;
    this.canvasId = playerUUIDString;

    // 设置画布样式
    Object.assign(canvas.style, {
      aspectRatio: "16:9",
      width: "100%",
      display: "block",
      backgroundColor: "#000",
    });

    // 将画布添加到容器
    testCanvasBox.appendChild(canvas);

    // 保存画布引用
    this.canvas = canvas;
    this.gl = new WebglScreen(this.canvas);
  }

  async processAudioStream() {
    try {
      // 真实音频可用：先停止静默音，避免静默流与真实流并存
      this.stopSilentAudio("real-device");
      if (this.recorder) {
        try {
          this.recorder.stop?.();
          this.recorder.close?.();
        } catch (e) {
          console.warn("Failed to cleanup old recorder:", e);
        }
        this.recorder = null;
      }
      console.log('[processAudioStream] entry, time:\t', Date.now());
      // 从媒体流中只获取音频轨道
      const audioTrack = this.mediaStream.getAudioTracks()[0];
      if (!audioTrack) {
        throw new Error("No audio track found");
      }

      if (audioTrack.readyState !== "live") {
        console.warn("Audio track not live yet, waiting...");
        await new Promise((r) => setTimeout(r, 300));
      }
 
      const audioSettings = audioTrack.getSettings();
      console.log("Audio track settings:", audioSettings);

      // 创建一个只包含音频轨道的新 MediaStream
      const audioStream = new MediaStream([audioTrack]);

      // 创建 AudioRecorder 实例
      this.recorder = new AudioRecorder({
        sampleRate: 8000,
        channelCount: 1,
        sourceStream: audioStream,
        audioSourceType: this.audioSourceType,
        audioSourceContent: this.audioSourceContent,
        onProcess: (buffers, powerLevel, duration, sampleRate, bufferIndex) => {
          try {
            // 直接处理 PCM 数据
            const pcmData = buffers[0]; // 获取当前的 PCM 数据

            // 用于调试时下载 PCM 数据
            if (this.debugH264AndPcm.downloadPCMAndH265) {
              this.pcmChunks8000.push(pcmData);
            }

            // 处理音频帧
            const FRAME_SIZE = 160; // AMR 帧大小为 160 采样点
            // AudioWorklet 每个渲染量子仅 128 采样（8kHz AudioContext），单次回调常不足一帧：
            // 必须跨回调缓存残余样本，凑够 160 采样再编码；否则 while 永不成立、
            // _EncodePcm 不被调用，上行没有 RTP，对端完全静音。
            const pending = this._pcmRemainder || new Int16Array(0);
            const merged = new Int16Array(pending.length + pcmData.length);
            merged.set(pending, 0);
            merged.set(pcmData, pending.length);
            let offset = 0;

            while (offset + FRAME_SIZE <= merged.length) {
              const frame = merged.slice(offset, offset + FRAME_SIZE);
              const frameDataInt8 = new Uint8Array(frame.buffer);
              const pcmDataPtr = this.wasmInstance._malloc(FRAME_SIZE * 2); // *2 因为是 16 位采样

              try {
                this.wasmInstance.HEAP8.set(frameDataInt8, pcmDataPtr);
                this.wasmInstance._EncodePcm(
                  pcmDataPtr,
                  FRAME_SIZE * 2,
                  this.ssrcAudio,
                  this.audioOutputFormat
                );
              } finally {
                this.wasmInstance._free(pcmDataPtr);
              }

              offset += FRAME_SIZE;
            }
            // 保存不足一帧的残余样本，供下次回调拼接
            this._pcmRemainder = merged.slice(offset);
          } catch (error) {
            console.error("Audio processing error:", error);
          }
        },
        onError: (error) => {
          console.error("AudioRecorder error:", error);
        },
      });

      // 打开录音器
      this.recorder.open(
        () => {
          console.log("AudioRecorder opened successfully");
          this.recorder.start();
        },
        (error) => {
          console.error("Failed to open AudioRecorder:", error);
        }
      );

      // 用于收集PCM数据
      if (this.debugH264AndPcm.downloadPCMAndH265) {
        this.pcmChunks8000 = [];
      }
    } catch (error) {
      console.error("Failed to start AudioRecorder:", error);
    }
    console.log('[processAudioStream] leave, time:\t', Date.now());
  }

  send_dtmf(num) {
    if (this.recorder) {
      let ret = this.recorder.send_dtmf(num);
      return ret;
    }
    return -2;
  }

  async frameToYUV(videoFrame) {
    const canvas = new OffscreenCanvas(
      videoFrame.displayWidth,
      videoFrame.displayHeight
    );
    const ctx = canvas.getContext("2d");
    ctx.drawImage(videoFrame, 0, 0);
    videoFrame.close();
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return this.rgbToYUV(imageData.data, canvas.width, canvas.height);
  }

  rgbToYUV(rgbaData, width, height) {
    const yuvData = new Uint8Array((width * height * 3) / 2); // YUV420P
    let yIndex = 0;
    let uIndex = width * height;
    let vIndex = (width * height * 5) / 4;

    for (let i = 0; i < height; i++) {
      for (let j = 0; j < width; j++) {
        const index = (i * width + j) * 4;
        const r = rgbaData[index];
        const g = rgbaData[index + 1];
        const b = rgbaData[index + 2];

        // RGB to YUV conversion
        const y = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
        const u = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
        const v = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;

        yuvData[yIndex++] = Math.max(0, Math.min(255, y));

        // 4:2:0 subsampling
        if (i % 2 === 0 && j % 2 === 0) {
          yuvData[uIndex++] = Math.max(0, Math.min(255, u));
          yuvData[vIndex++] = Math.max(0, Math.min(255, v));
        }
      }
    }
    return yuvData;
  }

  // async saveRGBData() {
  //   try {
  //     const firstFrame = this.rgbFrames[0];

  //     // 计算总大小
  //     const frameSize = firstFrame.width * firstFrame.height * 3;
  //     const totalSize = frameSize * this.rgbFrames.length;

  //     // 创建最终缓冲区
  //     const finalBuffer = new Uint8Array(totalSize);
  //     let offset = 0;

  //     // 写入每一帧的 RGB 数据
  //     for (const frame of this.rgbFrames) {
  //       const rgbBuffer = new Uint8Array(frameSize);
  //       let rgbIndex = 0;

  //       // 转换 RGBA 到 RGB
  //       for (let i = 0; i < frame.data.length; i += 4) {
  //         rgbBuffer[rgbIndex++] = frame.data[i]; // R
  //         rgbBuffer[rgbIndex++] = frame.data[i + 1]; // G
  //         rgbBuffer[rgbIndex++] = frame.data[i + 2]; // B
  //       }

  //       finalBuffer.set(rgbBuffer, offset);
  //       offset += frameSize;
  //     }

  //     // 创建并下载文件
  //     const blob = new Blob([finalBuffer], {
  //       type: "application/octet-stream",
  //     });
  //     const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  //     const filename = `rgb_sequence_${firstFrame.width}x${firstFrame.height}_${timestamp}.rgb`;

  //     const url = URL.createObjectURL(blob);
  //     const a = document.createElement("a");
  //     a.href = url;
  //     a.download = filename;
  //     document.body.appendChild(a);
  //     a.click();
  //     document.body.removeChild(a);
  //     URL.revokeObjectURL(url);

  //     // 清理帧缓存
  //     this.rgbFrames = [];
  //     console.log(`RGB 序列已保存: ${filename}`);
  //   } catch (error) {
  //     console.error("保存 RGB 序列失败:", error);
  //   }
  // }

  addFrame(yuvData) {
    try {
      // 创建帧数据
      const frameData = new Uint8Array(
        yuvData.length
      );
      // 添加 YUV 数据
      frameData.set(yuvData, 0);
      this.yuvFrames.push(frameData);
    } catch (error) {
      // console.error('添加 YUV 帧错误:', error);
    }
  }

  // 停止 canvas 抓帧回退并释放相关资源（定时器、编码回调、隐藏 video/canvas）
  _stopCanvasFallbackCapture() {
    if (this.fallbackTimerId != null) {
      clearInterval(this.fallbackTimerId);
      this.fallbackTimerId = null;
      console.log('[videoCapture] fallback canvas capture loop stopped.');
    }
    if (this._canvasRtpCbPtr !== null && this.wasmInstance &&
        typeof this.wasmInstance.removeFunction === "function") {
      try { this.wasmInstance.removeFunction(this._canvasRtpCbPtr); } catch (e) { /* ignore */ }
    }
    this._canvasRtpCbPtr = null;
    if (this.fallbackVideoEl) {
      try { this.fallbackVideoEl.pause(); } catch (e) { /* ignore */ }
      if (this.fallbackVideoEl.parentNode) {
        this.fallbackVideoEl.parentNode.removeChild(this.fallbackVideoEl);
      }
      this.fallbackVideoEl = null;
    }
    this.fallbackCanvas = null;
  }

  async stop() {
    this.showTips(
      VideoCapture.MESSAGES[this.lang].STOP_RECORDING,
      2000,
      "warning"
    );
    // 停止静默保活并释放资源
    this.stopSilentAudio("stopped");
    this.stopSilentVideo("stopped");
    // 显示 摄像头视频流数据
    const len = this.encqueue_aggregate.all.length;
    console.log('[videoCapture] stop entry, time:\t', Date.now());
    console.log('[videoCapture] encqueue_aggregate.len:', len);
    if (len > 1) {
      const enc_stats = this.enc_report(this.enc_aggregate, this.enc_time);
      const encqueue_stats = this.encqueue_report(this.encqueue_aggregate);
      console.log('Encoder Time report: ' + JSON.stringify(enc_stats));
      console.log('Encoder Queue report: ' + JSON.stringify(encqueue_stats));
    }
    // 停止 AudioRecorder
    if (this.recorder) {
      this.recorder.stop();
      this.recorder.close();
      this.recorder = null;
    }

    // 保存RTP 收到的AMR数据
    if (this.rtpARMDataChunks && this.rtpARMDataChunks.length > 0) {
      // 计算总长度
      const totalLength = this.rtpARMDataChunks.reduce(
        (acc, chunk) => acc + chunk.length,
        0
      );
      const amrBuffer = new Uint8Array(totalLength);

      // 合并所有AMR数据
      let offset = 0;
      for (const chunk of this.rtpARMDataChunks) {
        amrBuffer.set(chunk, offset);
        offset += chunk.length;
      }

      // 创建Blob并下载
      const amrBlob = new Blob([amrBuffer], { type: "audio/amr" });
      const amrUrl = URL.createObjectURL(amrBlob);
      const pcmLink = document.createElement("a");
      pcmLink.href = amrUrl;
      pcmLink.download = `capture_rtp_amr_audio_${Date.now()}.amr`;
      pcmLink.click();
      URL.revokeObjectURL(amrUrl);
    }

    // 保存PCM数据（JS转换后的8000采样率的PCM）
    if (this.pcmChunks8000 && this.pcmChunks8000.length > 0) {
      // 计算总长度
      const totalLength = this.pcmChunks8000.reduce(
        (acc, chunk) => acc + chunk.length,
        0
      );
      const pcmBuffer = new Int16Array(totalLength);

      // 合并所有PCM数据
      let offset = 0;
      for (const chunk of this.pcmChunks8000) {
        pcmBuffer.set(chunk, offset);
        offset += chunk.length;
      }

      // 创建Blob并下载
      const pcmBlob = new Blob([pcmBuffer], { type: "audio/pcm" });
      const pcmUrl = URL.createObjectURL(pcmBlob);
      const pcmLink = document.createElement("a");
      pcmLink.href = pcmUrl;
      pcmLink.download = `recorded_8000_audio_${Date.now()}.pcm`;
      pcmLink.click();
      URL.revokeObjectURL(pcmUrl);
    }
    // 保存PCM数据（JS从麦克风获取的441000采样率的PCM）
    if (this.pcmChunks44100 && this.pcmChunks44100.length > 0) {
      // 计算总长度
      const totalLength = this.pcmChunks44100.reduce(
        (acc, chunk) => acc + chunk.length,
        0
      );
      const pcmBuffer = new Int16Array(totalLength);

      // 合并所有PCM数据
      let offset = 0;
      for (const chunk of this.pcmChunks44100) {
        pcmBuffer.set(chunk, offset);
        offset += chunk.length;
      }

      // 创建Blob并下载
      const pcmBlob = new Blob([pcmBuffer.buffer], { type: "audio/pcm" });
      const pcmUrl = URL.createObjectURL(pcmBlob);
      const pcmLink = document.createElement("a");
      pcmLink.href = pcmUrl;
      pcmLink.download = `recorded_44100_audio_${Date.now()}.pcm`;
      pcmLink.click();
      URL.revokeObjectURL(pcmUrl);
    }

    // 保存H264数据
    if (this.h264Chunks && this.h264Chunks.length > 0) {
      const totalLength = this.h264Chunks.reduce((acc, chunk) => {
        return acc + 4 + chunk.data.length;
      }, 0);

      const h264Data = new Uint8Array(totalLength);

      let offset = 0;
      for (const chunk of this.h264Chunks) {
        // 添加H264起始码 (0x00 0x00 0x00 0x01)
        const startCode = new Uint8Array([0x00, 0x00, 0x00, 0x01]);
        h264Data.set(startCode, offset);
        offset += startCode.length;

        // 添加H264数据
        h264Data.set(chunk.data, offset);
        offset += chunk.data.length;
      }

      // 创建Blob并下载
      const h264Blob = new Blob([h264Data], { type: "video/h264" });
      const h264Url = URL.createObjectURL(h264Blob);
      const h264Link = document.createElement("a");
      h264Link.href = h264Url;
      h264Link.download = `recorded_video_${Date.now()}.h264`;
      h264Link.click();
      URL.revokeObjectURL(h264Url);
    }

    // 保存yuv数据
    if (this.yuvFrames && this.yuvFrames.length > 0) {
      const totalLength = this.yuvFrames.reduce(
        (acc, chunk) => acc + chunk.length,
        0
      );
      const yuvBuffer = new Uint8Array(totalLength);

      // 合并所有AMR数据
      let offset = 0;
      for (const chunk of this.yuvFrames) {
        yuvBuffer.set(chunk, offset);
        offset += chunk.length;
      }
      let yuvBlob = new Blob([yuvBuffer], { type: "application/octet-stream" });

      // 创建一个下载链接
      let url = URL.createObjectURL(yuvBlob);

      // 创建一个临时的下载链接
      let a = document.createElement("a");
      a.href = url;
      a.download = "capture_output.yuv"; // 设置文件名
      a.click(); // 模拟点击触发下载

      // 释放 URL 对象
      URL.revokeObjectURL(url);
    }

    // 清理资源
    this.pcmChunks8000 = [];
    this.pcmChunks44100 = [];
    this.h264Chunks = [];
    this.yuvFrames = [];
    this.pcmCache = [];

    // 原有的清理代码
    this.mymspPlayer?.stop();
    console.log('[videoCapture] videoEncoder close start, this.videoEncoder:', this.videoEncoder);
    if (this.videoEncoder && this.videoEncoder.state !== "closed") {
      console.log('[videoCapture] videoEncoder close end, time:\t', Date.now());
      this.videoEncoder.close();
      this.videoEncoder = null;
    }

    // 清理 canvas 抓帧回退资源（Firefox 等浏览器）
    this._stopCanvasFallbackCapture();
    // 回调指针绑定 wasm 实例，停止前先释放，避免 wasm 函数表槽位泄漏
    if (this._rtpCbPtr !== null && this._rtpCbOwner === this.wasmInstance &&
        this.wasmInstance && typeof this.wasmInstance.removeFunction === "function") {
      try { this.wasmInstance.removeFunction(this._rtpCbPtr); } catch (e) { /* ignore */ }
    }
    this._rtpCbPtr = null;
    this._rtpCbOwner = null;

    if (this.audioContext && this.audioContext.state !== "closed") {
      this.audioContext.close();
      this.audioContext = null;
    }

    // 移除 devicechange 兜底监听，避免 stop 后设备变更重新拉起静默流及多实例监听累积
    if (this._deviceChangeHandler && navigator.mediaDevices &&
        typeof navigator.mediaDevices.removeEventListener === "function") {
      navigator.mediaDevices.removeEventListener("devicechange", this._deviceChangeHandler);
    }
    this._deviceChangeHandler = null;

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }

    if (this.videoElement && this.videoElement.parentNode) {
      this.videoElement.parentNode.removeChild(this.videoElement);
      this.videoElement = null;
    }
    if (this.gl) this.gl.destroy();
    if (this.testCanvasBox) this.testCanvasBox.innerHTML = '';
  }

  handleMediaError(error) {
    let messageKey = "UNKNOWN_ERROR";

    switch (error.name) {
      case "NotAllowedError":
        messageKey = "PERMISSION_DENIED";
        break;
      case "NotFoundError":
        messageKey = "DEVICE_NOT_FOUND";
        break;
      case "ConstraintNotSatisfiedError":
        messageKey = "CONSTRAINT_NOT_SATISFIED";
        break;
    }

    this.handleError(messageKey, error);
  }

  handleError(messageKey, error = null) {
    console.log("handleError:", messageKey, error);
    const message = VideoCapture.MESSAGES[this.lang][messageKey] || messageKey;
    this.onError(message, error);
  }

  handleSuccess(messageKey) {
    const message = VideoCapture.MESSAGES[this.lang][messageKey];
    this.onSuccess(message);
  }

  defaultErrorHandler(message, error) {
    console.error(message, error);
  }

  defaultSuccessHandler(message) {
    console.log(message);
  }

  defaultDataHandler(data) {
    console.log("Received media data:", data);
  }

  /**
   * 设置WASM是否打印日志
   * @param {*} logType 102 - 视频；101 - 音频；103 - 带时间戳的日志
   * @param {*} switchValue 1 - 开；0 - 关
   */
  setWasmLog(logType = 102, switchValue = 1) {
    this.wasmInstance?._SetWasmLogFlag(logType, switchValue);
  }

  // 获取可用的媒体设备列表
  static async getDevices() {
    try {
        // 1. 首先请求音频权限，这样设备标签才不会为空
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ 
                audio: true, 
                video: false 
            });
            // 立即停止流，释放资源
            stream.getTracks().forEach(track => track.stop());
        } catch (permissionError) {
            console.warn('用户拒绝了音频权限请求，设备名称可能无法显示');
        }
        
        // 2. 现在枚举设备，此时 label 应该包含实际的设备名称
        const devices = await navigator.mediaDevices.enumerateDevices();
        
        return {
            videoDevices: devices.filter((device) => device.kind === "videoinput"),
            audioDevices: devices.filter((device) => device.kind === "audioinput" || device.kind === "audiooutput"),
        };
    } catch (error) {
        this.handleError("UNKNOWN_ERROR", error);
        return { videoDevices: [], audioDevices: [] };
    }
}

  // 添加一个新的静态方法用于获取设备支持的分辨率，否则传入的分辨率会导致黑边存在
  static async getSupportedConstraints(deviceId = null) {
    try {
      const constraints = {
        video: deviceId ? { deviceId: { exact: deviceId } } : true,
      };

      console.log('[init_debug] VideoCapture.getSupportedConstraints() start, time:\t', Date.now());
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const track = stream.getVideoTracks()[0];
      const capabilities = track.getCapabilities();

      // 清理流
      stream.getTracks().forEach((track) => track.stop());
      console.log('[init_debug] VideoCapture.getSupportedConstraints() end, time:\t', Date.now());

      return {
        width: {
          min: capabilities.width.min,
          max: capabilities.width.max,
          step: capabilities.width.step,
        },
        height: {
          min: capabilities.height.min,
          max: capabilities.height.max,
          step: capabilities.height.step,
        },
        frameRate: {
          min: capabilities.frameRate.min,
          max: capabilities.frameRate.max,
          step: capabilities.frameRate.step,
        },
      };
    } catch (error) {
      console.error("Failed to get supported constraints:", error);
      return null;
    }
  }

  showTips(text, duration = 1500, type = "info", ...args) {
    if (!this.showToast || !text) return;
    const bgColors = [
      "linear-gradient(to right,rgb(7, 127, 226),rgb(15, 18, 214))",
      "linear-gradient(to right,rgb(27, 212, 111),rgb(7, 158, 75))",
      "linear-gradient(to right, #ff5f6d, #ffc371)",
      "linear-gradient(to right,rgb(216, 25, 66),rgb(117, 8, 35))",
    ];
    const indexMaps = {
      info: 0,
      success: 1,
      warning: 2,
      error: 3,
    };
    const index = indexMaps[type] || 0;
    return Toastify({
      text,
      duration,
      close: true,
      style: {
        background: bgColors[index],
      },
      ...args,
    }).showToast();
  }

   /**
   * 切换音频输入设备
   * @param {string} deviceId - 要切换的音频设备ID
   * @returns {Promise<boolean>} - 返回是否切换成功
   */
   async switchMicrophone(deviceId) {
    try {
      // 1. 检查麦克风设备是否存在
      const devices = await navigator.mediaDevices.enumerateDevices();
      const audioDevices = devices.filter((d) => d.kind === "audioinput");
      const deviceExists = audioDevices.some((d) => d.deviceId === deviceId);

      if (!deviceExists) {
        console.error("未找到指定的音频设备:", deviceId);
        return false;
      }

      // 2. 保存旧视频轨配置（如果有）
      let currentVideoConstraints = null;
      if (this.mediaStream) {
        const videoTrack = this.mediaStream.getVideoTracks()[0];
        if (videoTrack) {
          const settings = videoTrack.getSettings?.();
          currentVideoConstraints = {
            width: settings?.width || { ideal: 1280 },
            height: settings?.height || { ideal: 720 },
            frameRate: settings?.frameRate || { ideal: 25 },
            facingMode: settings?.facingMode || "user",
          };
        }
      }

      // 3. 停止旧媒体流（全部 track）
      if (this.mediaStream) {
        this.mediaStream.getTracks().forEach((track) => track.stop());
        this.mediaStream = null;
      }

      // 4. 清理旧 AudioRecorder
      if (this.recorder) {
        try {
          this.recorder.stop?.();
          this.recorder.close?.();
        } catch (e) {
          console.warn("关闭旧 AudioRecorder 失败:", e);
        }
        this.recorder = null;
      }

      // 5. 构造 getUserMedia 约束
      const constraints = {
        audio: {
          deviceId: { exact: deviceId },
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: currentVideoConstraints ? currentVideoConstraints : false,
      };

      // 6. 重新获取媒体流
      this.mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
      this._bindMediaTrackGuard(this.mediaStream);

      // 7. 视频预览逻辑（如有）
      if (this.preview && this.previewElement) {
        this.previewElement = getDomElement(this.previewElement);
        this.setupPreview(); // 自定义函数，绑定 video 元素
      }

      // 8. 处理音频
      await this.processAudioStream(); // 使用改进过的音频处理函数

      console.log("麦克风切换成功:", deviceId);
      return true;
    } catch (err) {
      console.error("切换麦克风失败:", err);
      return false;
    }
  }
}
