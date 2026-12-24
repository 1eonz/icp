/**
 * 不支持逐帧读取摄像头时走原画布兼容路径。隐藏 video 借用当前视频轨，canvas 与编码回调只归本代。
 * 画布每次只交付当前帧，不保存旧像素。原生编码器同步回调期间复制有效 RTP 字节给原有 onData。
 */
import { camera, defaultEncodeFps, minCaptureIntervalMs } from './session.js';

/** 只影响上行画布回退。沿用原主线程软件编码上限与帧率时基，不改变远端收流或预览清晰度。 */
function canvasSettings(capture, track) {
  const settings = track.getSettings();
  let width = settings.width || capture.frameWidth || 1280;
  let height = settings.height || capture.frameHeight || 720;
  if (width > 640 || height > 480) {
    width = Math.min(width, 640);
    height = Math.min(height, 480);
    console.warn('[processVideoStreamByCanvas] soft encode fallback: clamp capture size to', width, 'x', height);
  }
  // WASM 以固定帧率递增 RTP 时间戳，抓帧节拍必须采用同一配置，避免采集持续落后。
  const fps = capture.encodeFrameRate || defaultEncodeFps;
  return { width, height, fps, intervalMs: Math.max(minCaptureIntervalMs, Math.round(1000 / fps)) };
}

/** 在播放前登记视频、位图与回调。任一步失败时由外层 camera.finish 收回已经成功的部分。 */
export function openCanvasInput(capture, input, wasm, sendPacket) {
  const track = capture.mediaStream.getVideoTracks()[0];
  const { width, height, fps, intervalMs } = canvasSettings(capture, track);
  const video = document.createElement('video');
  capture.fallbackVideoEl = video;
  video.muted = true;
  video.playsInline = true;
  video.style.display = 'none';
  video.srcObject = new MediaStream([track]);
  document.body.appendChild(video);

  const canvas = document.createElement('canvas');
  capture.fallbackCanvas = canvas;
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('无法创建摄像头采集画布');

  const pointer = camera.attachVideo(capture, input, wasm, (start, length) => {
    if (!input.active) return;
    // WASM 的输出仅在当前同步回调内有效。原生输入中断时，由原写端续写序号、时钟并交付
    // 独占 ArrayBuffer。原本就使用画布或 YUV 的路径仍按旧约定交付 Uint8Array。
    const packet = new Uint8Array(wasm.HEAP8.subarray(start, start + length));
    if (sendPacket) sendPacket(packet);
    else capture.onData(packet);
  });
  capture._canvasRtpCbPtr = pointer;
  const status = wasm._InitEncoder(pointer, width, height, fps);
  if (typeof status === 'number' && status !== 0) throw new Error('摄像头画布编码初始化失败');
  // 设备实际分辨率可能大于回退尺寸。拔掉摄像头后，保活帧必须使用编码器已经接受的大小。
  capture._encoderFrameWidth = width;
  capture._encoderFrameHeight = height;
  return { video, context, width, height, intervalMs };
}

/** 播放异步完成后只启动当前代。失败仍按原采集错误通道通知，旧视频被移除后不再读取帧。 */
export function startCanvasInput(capture, input, wasm, source) {
  const { video, context, width, height, intervalMs } = source;
  if (!input.active || capture.fallbackVideoEl !== video) return;
  capture.fallbackTimerId = setInterval(() => {
    if (!input.active || capture.fallbackVideoEl !== video || video.readyState < 2) return;
    try {
      context.drawImage(video, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height);
      const yuv = capture.rgbToYUV(pixels.data, width, height);
      // 上级可覆盖颜色转换方法，并在内部同步挂断。已停止的输入不得再把一张旧图送进新的编码器。
      if (yuv && input.active) camera.encodeVideo(capture, input, wasm, yuv);
    } catch (error) {
      capture.handleError('[fatal] processVideoStreamByCanvas loop get error:', error);
    }
  }, intervalMs);
}

/** 独立转换器才有临时编号，由 camera.clearCanvas 持有。普通采集仍需保留基础语音回调。 */
export function stopCanvasInput(capture) {
  camera.clearCanvas(capture);
  const video = capture.fallbackVideoEl;
  if (capture.fallbackTimerId != null) clearInterval(capture.fallbackTimerId);
  capture._canvasRtpCbPtr = capture.fallbackTimerId = null;
  capture.fallbackVideoEl = capture.fallbackCanvas = null;
  if (!video) return;
  try {
    video.pause();
  } catch {
    // 部分浏览器在轨道已退出时不再接受 pause。无论如何都要移走采集器创建的隐藏视频。
  }
  video.parentNode?.removeChild(video);
}
