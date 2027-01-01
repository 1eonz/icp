/** 缺摄像头时的静态画面保活。用会话编号撤销晚到图片，只复用以 IDR 开始的固定长度帧组。 */
import {
  camera,
  captureGuard,
  defaultEncodeFps as DEFAULT_ENCODE_FPS,
  logSilentEncodeFailure,
  minCaptureIntervalMs as MIN_CAPTURE_INTERVAL_MS,
} from './session.js';
const SILENT_DEFAULT_GOP_FRAMES = 30; // 保持旧编码器关键帧间隔，不能截取任意一段预测帧循环。

// ===== 视频静默帧（无可用摄像头且业务需要视频时发送） =====

/**
 * 启动视频静默帧保活（幂等）。
 * 仅在 enable 开启、业务需要视频且 wasm 编码器就绪时启动；静态帧仅构建一次、复用 wasm 内存。
 * @param {String} reason no-device-无可用摄像头
 */
export function startSilentVideo(capture, reason) {
  const cfg = capture.silentConfig;
  if (!cfg || !cfg.enable) {
    capture._silentLogV('info', 'disabled, skip start (' + reason + ')');
    return;
  }
  if (!capture._silentVideoRequired) {
    capture._silentLogV('info', 'video not required, skip (' + reason + ')');
    return;
  }
  if (capture._videoSilentActive) {
    return;
  }
  if (!capture.wasmInstance || typeof capture.wasmInstance._YUVToRTP !== 'function') {
    capture._silentLogV('warn', 'wasm encoder not ready, skip start (' + reason + ')');
    return;
  }
  capture._videoSilentActive = true;
  capture._videoSilentReason = reason;
  const session = ++capture._silentVideoSession;
  // 尺寸必须与最近一次 _InitEncoder 实际使用的宽高一致（软编兜底会把编码尺寸钳到 640x480）
  const width = capture._encoderFrameWidth || capture.frameWidth || 1280;
  const height = capture._encoderFrameHeight || capture.frameHeight || 720;
  const fps = cfg.video.fps;
  // 静默帧 RTP 必须回到 handleRtpData 出口（预编码缓存/seq/ts 改写/SEI 丢弃）；
  // 只有真实摄像头的同步编码会临时分流到视频写端，此处使用基础回调并恢复保活用的图像尺寸。
  try {
    // 复用 init 注册的回调指针，capture.handleRtpData 可能在采集过程中被上级覆盖。
    // 这里恢复稳定出口指针；wasm 实例变化时按 _rtpCbOwner 重建，避免把旧实例索引传给新实例
    if (capture._rtpCbPtr === null || capture._rtpCbOwner !== capture.wasmInstance) {
      const rtpCbPtr = camera.bind(capture, capture.wasmInstance, capture.handleRtpData);
      if (!rtpCbPtr) {
        // 注册失败需复位，避免把 0 号函数表索引当作有效回调复用
        capture._rtpCbPtr = null;
        capture._rtpCbOwner = null;
        throw new Error('addFunction failed');
      }
      capture._rtpCbPtr = rtpCbPtr;
      capture._rtpCbOwner = capture.wasmInstance;
    }
    const status = capture.wasmInstance._InitEncoder(
      capture._rtpCbPtr,
      width,
      height,
      capture.encodeFrameRate || DEFAULT_ENCODE_FPS,
    );
    // 宿主预热模块可在同步调用中停止或重开。旧结果不能撤销后来者的输入或重置其保活状态。
    if (session !== capture._silentVideoSession) return;
    // 与画布和软件编码路径一致，兼容无返回值的包装。明确失败时保留原输入与语音共用的回调，
    // 只有编码器接管成功后才撤掉旧管道，避免迟到的能力探测覆盖保活。
    if (typeof status === 'number' && status !== 0) throw new Error('静默视频编码器初始化失败');
    camera.finish(capture);
  } catch (e) {
    if (session !== capture._silentVideoSession) return;
    // 先复位再记录失败，确保同一通话可以重新尝试，日志回调也能看到正确状态。
    capture._videoSilentActive = false;
    capture._videoSilentReason = null;
    capture._silentLogV('warn', 'init silent video encoder failed, skip (' + reason + '): ' + (e && (e.message || e)));
    return;
  }
  capture._silentLogV(
    'info',
    'start (' + reason + '), ' + width + 'x' + height + '@' + fps + ', image=' + (cfg.video.image ? 'custom' : 'black'),
  );
  if (cfg.video.image) {
    capture._loadSilentImageYUV(cfg.video.image, width, height, session);
  } else {
    capture._beginSilentVideoLoop(capture._buildBlackYUV(width, height), width, height, session);
  }
}

/** 归还未交付或已摘下的静态帧。释放失败不能掩盖原始分配异常，也不允许按裸地址重复归还。 */
function freePicture(wasm, ptr) {
  if (!ptr) return;
  try {
    wasm._free(ptr);
  } catch {
    logSilentEncodeFailure(freePicture, '[Silent][video] free yuv ptr failed');
  }
}

/** 先摘下指针和对应的分配器，避免同步 _free 触发的停流再次归还同一地址。 */
function releasePicture(capture) {
  const ptr = capture._silentVideoYuvPtr;
  const owner = capture._silentVideoYuvOwner ?? capture.wasmInstance;
  capture._silentVideoYuvPtr = null;
  capture._silentVideoYuvOwner = null;
  freePicture(owner, ptr);
}

/** 停止静态帧保活。先撤销本轮发送资格，再允许宿主释放或输出日志时同步重开。 */
export function stopSilentVideo(capture, reason) {
  // 图片尚在加载时还没有周期编码器。立即摘下事件和三秒超时，避免停止后再记录回退或占用采集器。
  pendingSilentImages.get(capture)?.();
  if (capture.silentVideoTimerId != null) {
    clearInterval(capture.silentVideoTimerId);
    capture.silentVideoTimerId = null;
  }
  // 预编码复用资源：清捕获超时、缓存与中间帧
  if (capture._silentCaptureTimer != null) {
    clearTimeout(capture._silentCaptureTimer);
    capture._silentCaptureTimer = null;
  }
  capture._silentVideoCapturing = false;
  capture._silentVideoCache = null;
  capture._silentCacheFrameIdx = 0;
  capture._silentCaptureFrames = [];
  capture._silentCaptureCur = [];
  capture._silentCaptureSawIdr = false;
  // 递增会话号，丢弃尚未完成的异步图片加载
  capture._silentVideoSession++;
  const wasActive = capture._videoSilentActive;
  capture._videoSilentActive = false;
  capture._videoSilentReason = null;
  releasePicture(capture);
  if (wasActive) capture._silentLogV('info', 'stop (' + (reason || '') + ')');
}

/** 仅当所有真实视频轨道都失效时进入静态图保活。 */
export function _fallbackToSilentVideo(capture, reason) {
  if (!capture.silentConfig || !capture.silentConfig.enable) return;
  if (!capture._silentVideoRequired || capture._videoSilentActive) return;
  const tracks =
    capture.mediaStream && typeof capture.mediaStream.getVideoTracks === 'function'
      ? capture.mediaStream.getVideoTracks()
      : [];
  const live = tracks.filter((t) => t.readyState === 'live').length;
  if (live > 0) return; // 仍有可用摄像头，不降级
  capture._silentLogV('warn', 'camera lost (' + (reason || 'device-lost') + '), fallback to silent video');
  tracks.forEach((t) => {
    try {
      t.stop();
    } catch (e) {
      capture._silentLogV('warn', 'stop video track failed: ' + (e && (e.message || e)));
    }
  });
  // 编码器尚未就绪或初始化失败时保留原画布。初始化成功后 startSilentVideo 会通过 camera.finish
  // 撤销已登记的旧输入，此后的图片等待和 YUV 分配失败都不能保证旧画布仍在发送。
  capture.startSilentVideo(reason || 'device-lost');
}

/**
 * 等待期间只有当前采集器的最新请求可以交出图片。停止、同代重新选图和正常完成共用同一释放入口，
 * 已经排队的回调按请求身份丢弃，不得取消下一代的超时。这里只撤销页面等待，不要求浏览器中止网络传输。
 */
const pendingSilentImages = new WeakMap();

/** 仅在本次会话仍需要保活时加载静态图。三秒内未能读到像素则沿用黑帧，所有出口只提交一次。 */
export function _loadSilentImageYUV(capture, src, width, height, session) {
  const active = () => session === capture._silentVideoSession && capture._videoSilentActive;
  if (!active()) return;
  pendingSilentImages.get(capture)?.();
  let img;
  let timer;

  /** 先撤销所有权再解绑浏览器事件，防止已经入队的超时、加载或错误回调重复提交。 */
  function finish() {
    if (pendingSilentImages.get(capture) !== finish) return false;
    pendingSilentImages.delete(capture);
    clearTimeout(timer);
    if (img) {
      img.onload = null;
      img.onerror = null;
    }
    return active();
  }

  /** 日志可能同步触发停止或重开，只有原会话可以继续分配黑帧。 */
  function useBlackFrame(message) {
    capture._silentLogV('warn', message);
    if (active()) capture._beginSilentVideoLoop(capture._buildBlackYUV(width, height), width, height, session);
  }

  /** 绘图失败包括画布不可用和跨域像素不可读。转换完成后由原循环复核代次并持有 YUV 缓冲。 */
  function load() {
    if (!finish()) return;
    let yuv;
    try {
      const canvas =
        typeof OffscreenCanvas !== 'undefined'
          ? new OffscreenCanvas(width, height)
          : Object.assign(document.createElement('canvas'), { width, height });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, width, height);
      const data = ctx.getImageData(0, 0, width, height).data;
      yuv = capture.rgbToYUV(data, width, height);
    } catch {
      useBlackFrame('image draw failed, fallback black');
      return;
    }
    capture._beginSilentVideoLoop(yuv, width, height, session);
  }

  /** 构造图片或设置地址同步失败，与异步加载失败共用相同的黑帧出口。 */
  function fail() {
    if (finish()) useBlackFrame('image load failed, fallback black');
  }

  pendingSilentImages.set(capture, finish);
  timer = setTimeout(() => {
    if (finish()) useBlackFrame('image load timeout, fallback black');
  }, 3000);
  try {
    img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = load;
    img.onerror = fail;
    img.src = src;
  } catch {
    fail();
  }
}

/**
 * 将静态 YUV 帧写入 wasm 内存并按帧率循环发送。
 * 首段编码完成后缓存一个 GOP 的 RTP 包（1×IDR + N-1×P，N 固定为 SILENT_DEFAULT_GOP_FRAMES(30)），
 * 之后仅循环重发缓存并改写 seq/ts，避免每个 tick 重复跑 x264，也避免每秒重发完整 IDR 的带宽浪费；
 * 捕获超时内未集齐目标帧时回退为逐帧编码。
 */
export function _beginSilentVideoLoop(capture, yuvData, width, height, session) {
  if (session !== capture._silentVideoSession || !capture._videoSilentActive) return;
  if (capture.silentVideoTimerId != null || !yuvData || !yuvData.length) return;
  const len = yuvData.length;
  const wasm = capture.wasmInstance;
  const current = () =>
    session === capture._silentVideoSession && capture._videoSilentActive && capture.wasmInstance === wasm;
  let ptr;
  try {
    ptr = wasm._malloc(len);
    // 分配期间可能同步重开，旧申请仅向原堆归还，不能再写入当前会话。
    if (!current()) return freePicture(wasm, ptr);
    if (!ptr) {
      stopSilentVideo(capture, 'allocation-failed');
      capture._silentLogV('warn', 'malloc silent YUV buffer failed, skip silent video');
      return;
    }
    wasm.HEAP8.set(yuvData, ptr);
    // 画布任务撤销完成后才把地址交给定时器。若清理同步重开或抛错，本次申请仍由本层归还。
    if (current()) capture._stopCanvasFallbackCapture();
  } catch (error) {
    freePicture(wasm, ptr);
    if (current()) stopSilentVideo(capture, 'prepare-failed');
    throw error;
  }
  if (!current()) return freePicture(wasm, ptr);
  capture._silentVideoYuvPtr = ptr;
  capture._silentVideoYuvOwner = wasm;
  const fps = capture.silentConfig.video.fps;
  const interval = Math.max(MIN_CAPTURE_INTERVAL_MS, Math.round(1000 / fps));
  // RTP 时间戳按墙钟基准推进（90kHz）：门控暂停/定时器被节流后恢复，ts 仍与真实时间对齐，
  // 避免对端把恢复帧判为“过期”；基准取当前 ts，保证跨 stop/start 单调连续。
  const tsBaseAt = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  const tsBase = capture._videoFrameTs;
  // 进入首段捕获期：从首个 IDR 帧开始缓存一个 GOP（1×IDR + N-1×P）
  capture._silentVideoCache = null;
  capture._silentCacheFrameIdx = 0;
  capture._silentVideoCapturing = true;
  capture._silentCaptureFrames = [];
  capture._silentCaptureCur = [];
  capture._silentCaptureSawIdr = false;
  // 缓存目标帧数固定与真实视频编码 GOP 一致（wasm gop_size=30），不再支持配置，
  // N=30 时一个 GOP 为 0..29，仅首帧一个 IDR，循环重发即与真实视频保持相同的 IDR 间隔
  capture._silentCaptureTargetFrames = SILENT_DEFAULT_GOP_FRAMES;
  // 捕获超时按目标帧数放宽：给够 N 帧编码时间 + 2 帧余量（@5fps 默认即 6.4s）
  const captureTimeoutMs = Math.max(3000, interval * (capture._silentCaptureTargetFrames + 2));
  if (capture._silentCaptureTimer != null) {
    clearTimeout(capture._silentCaptureTimer);
    capture._silentCaptureTimer = null;
  }
  // 捕获超时从首次真正编码开始计时：通道门控关闭期间不编码，避免误判为无 IDR 而放弃复用
  const armCaptureTimeout = () => {
    if (!capture._silentVideoCapturing || capture._silentCaptureTimer != null) return;
    capture._silentCaptureTimer = setTimeout(() => {
      if (session !== capture._silentVideoSession || !capture._videoSilentActive) return;
      if (capture._silentVideoCapturing) {
        capture._silentVideoCapturing = false;
        capture._silentCaptureFrames = [];
        capture._silentCaptureCur = [];
        capture._silentDbgV('cache fallback to live encode (capture timeout)');
      }
    }, captureTimeoutMs);
  };
  const tick = () => {
    if (!current() || !capture._canSendSilent() || !current()) return;
    const tsNow = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    capture._videoFrameTs = (tsBase + (tsNow - tsBaseAt) * 90) >>> 0;
    // 缓存就绪：每 tick 只重发一帧（整组循环），ts 每帧递增，保持与配置帧率一致的帧时序与码率
    const cache = capture._silentVideoCache;
    if (cache && cache.length) {
      const frame = cache[capture._silentCacheFrameIdx % cache.length];
      capture._silentCacheFrameIdx = (capture._silentCacheFrameIdx + 1) % cache.length;
      for (let i = 0; i < frame.length; i++) {
        const pkt = frame[i];
        capture.handleRtpData(pkt.buffer, pkt.byteLength, 1);
        if (session !== capture._silentVideoSession) return;
      }
      return;
    }
    if (capture._silentVideoYuvPtr == null) return;
    armCaptureTimeout();
    try {
      captureGuard.encodeSilentVideo(capture, len, session);
    } catch {
      // 日志按本轮静态画面独立计时，不影响首组缓存超时或下一帧的发送资格。
      logSilentEncodeFailure(tick, '[Silent][video] YUVToRTP error');
    }
  };
  // 先置定时器再发首帧：handleRtpData 以 silentVideoTimerId 判定静默循环是否真正运行
  if (session !== capture._silentVideoSession || !capture._videoSilentActive) return;
  capture.silentVideoTimerId = setInterval(tick, interval);
  tick();
  capture._silentDbgV(
    'loop started, ' +
      width +
      'x' +
      height +
      ', interval=' +
      interval +
      'ms, gop=' +
      capture._silentCaptureTargetFrames +
      ', reason=' +
      capture._videoSilentReason,
  );
}

/** 判断 H264 RTP 包是否携带 IDR（单 NAL / STAP-A / FU-A 起片）。 */
export function _isH264IdrPacket(capture, u8) {
  if (!u8 || u8.byteLength < 13) return false;
  let off = 12 + (u8[0] & 0x0f) * 4; // 跳过 RTP 头与 CSRC
  if (u8[0] & 0x10) {
    // 扩展头
    if (off + 4 > u8.byteLength) return false;
    const extWords = (u8[off + 2] << 8) | u8[off + 3];
    off += 4 + extWords * 4;
  }
  if (off + 1 > u8.byteLength) return false;
  const type = u8[off] & 0x1f;
  if (type === 5) return true; // 单 NAL IDR
  if (type === 24) {
    // STAP-A
    let p = off + 1;
    while (p + 2 <= u8.byteLength) {
      const size = (u8[p] << 8) | u8[p + 1];
      p += 2;
      if (p + 1 > u8.byteLength) break;
      if ((u8[p] & 0x1f) === 5) return true;
      p += size;
    }
    return false;
  }
  if (type === 28 && off + 2 <= u8.byteLength) {
    // FU-A 起片且内层为 IDR
    return (u8[off + 1] & 0x80) !== 0 && (u8[off + 1] & 0x1f) === 5;
  }
  return false;
}

/**
 * 判断 H264 RTP 包是否“仅包含 SEI”，可安全整包丢弃。
 * STAP-A 需聚合包内所有 NAL 均为 SEI 才返回 true
 * （避免连带丢弃 SPS/PPS）；FU-A 分片保守返回 false（避免只丢首片造成残缺 NAL）；
 * 携带 marker 位的帧尾包返回 false（避免 _captureSilentVideoPacket 丢失帧边界）。
 */
export function _isH264SeiOnlyPacket(capture, u8) {
  if (!u8 || u8.byteLength < 13) return false;
  if ((u8[1] & 0x80) !== 0) return false; // 帧尾 marker 包不丢
  let off = 12 + (u8[0] & 0x0f) * 4; // 跳过 RTP 头与 CSRC
  if (u8[0] & 0x10) {
    // 扩展头
    if (off + 4 > u8.byteLength) return false;
    const extWords = (u8[off + 2] << 8) | u8[off + 3];
    off += 4 + extWords * 4;
  }
  if (off + 1 > u8.byteLength) return false;
  const type = u8[off] & 0x1f;
  if (type === 6) return true; // 单 NAL SEI
  if (type === 24) {
    // STAP-A：聚合包内所有 NAL 均为 SEI 才丢
    let p = off + 1;
    let hasNal = false;
    while (p + 2 <= u8.byteLength) {
      const size = (u8[p] << 8) | u8[p + 1];
      p += 2;
      if (p + 1 > u8.byteLength) break;
      hasNal = true;
      if ((u8[p] & 0x1f) !== 6) return false;
      p += size;
    }
    return hasNal;
  }
  // FU-A（28）分片：保守不整包丢弃，交由上层正常转发
  return false;
}

/** 首段编码期按帧捕获静默帧 RTP 包；从首个 IDR 帧起缓存 targetFrames 帧后切换为复用。 */
export function _captureSilentVideoPacket(capture, u8) {
  if (!capture._silentVideoCapturing || !u8 || u8.byteLength < 12) return;
  capture._silentCaptureCur.push(u8);
  if ((u8[1] & 0x80) === 0) return; // 非帧尾（marker 未置位）
  const frame = capture._silentCaptureCur;
  capture._silentCaptureCur = [];
  const hasIdr = frame.some((p) => capture._isH264IdrPacket(p));
  if (!capture._silentCaptureSawIdr) {
    if (!hasIdr) return; // 丢弃 IDR 之前的帧（可能参考真实摄像头画面）
    capture._silentCaptureSawIdr = true;
  }
  capture._silentCaptureFrames.push(frame);
  if (capture._silentCaptureFrames.length < capture._silentCaptureTargetFrames) return;
  const frames = capture._silentCaptureFrames;
  let packets = 0;
  let bytes = 0;
  for (let i = 0; i < frames.length; i++) {
    for (let j = 0; j < frames[i].length; j++) {
      packets++;
      bytes += frames[i][j].byteLength;
    }
  }
  capture._silentVideoCache = frames;
  capture._silentCacheFrameIdx = 0;
  capture._silentVideoCapturing = false;
  capture._silentCaptureFrames = [];
  if (capture._silentCaptureTimer != null) {
    clearTimeout(capture._silentCaptureTimer);
    capture._silentCaptureTimer = null;
  }
  // 缓存建立后不再需要 YUV 源；释放以降低内存占用（stop 时判空）
  releasePicture(capture);
  capture._silentDbgV('cache built, frames=' + frames.length + ', packets=' + packets + ', bytes=' + bytes);
}

/** 记录视频保活的状态转换。 */
export function _silentLogV(capture, level, msg) {
  capture._silentLogWithPrefix('[Silent][video]', level, msg);
}

/** 按原保活前缀记录视频状态。 */
export function _silentDbgV(capture, msg) {
  console.log('[SilentDbg][video] ' + msg);
}
