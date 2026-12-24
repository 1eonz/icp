/**
 * VideoCapture 的设备选择和接管。浏览器还没交出音轨时由 captureGuard.prepare 管理，
 * 接管后由采集器持有，任何一步失败都必须能找到这条流。普通换麦只更替输入，不注销整通的编码回调。
 */
import { releaseInputRecorder } from './audio-input.js';
import { camera, defaultEncodeFps } from './session.js';
import { getDomElement } from '../utils/common.js';

const preferredWidth = 1280;
const preferredHeight = 720;

/** 设备约束可为数值或 { ideal }。仅在确定编码尺寸与帧率时回退，浏览器仍接收上级指定的完整约束。 */
function ideal(constraint, fallback) {
  return (typeof constraint === 'number' ? constraint : constraint?.ideal) || fallback;
}

/** 同尺寸重复接通时可沿用原静默视频循环，避免再次发送相同时间戳的第一帧。 */
export function keepSilentVideo(capture, required, constraints) {
  return (
    !!required &&
    capture._videoSilentActive &&
    ideal(constraints.width, preferredWidth) === capture.frameWidth &&
    ideal(constraints.height, preferredHeight) === capture.frameHeight
  );
}

/** 除 false 关闭的媒体外保留原默认参数和最后覆盖顺序，包括上级提供的设备、回声与降噪选项。 */
export function deviceConstraints(capture, video, audio, requested, facingMode) {
  return {
    video: video
      ? {
          facingMode,
          width: requested.width || { ideal: preferredWidth },
          height: requested.height || { ideal: preferredHeight },
          frameRate: requested.frameRate || { ideal: defaultEncodeFps },
          ...requested,
        }
      : false,
    audio: audio
      ? {
          echoCancellation: true,
          noiseSuppression: true,
          deviceId: capture.microphoneDeviceId ? { exact: capture.microphoneDeviceId } : undefined,
          ...audio,
        }
      : false,
  };
}

/** 必须等本次流写入实例后再挂载。宿主可在设备授权期间替换容器，继续沿用原 id 或节点解析规则。 */
export function mountCaptureInput(capture) {
  if (!capture.preview || !capture.previewElement) return;
  capture.previewElement = getDomElement(capture.previewElement);
  capture.setupPreview();
}

/** 切换或再次 init 后旧声卡不再参与这通采集。没有新麦克风也要关闭旧图，不能等下次有声音才回收。 */
function stopMicrophone(capture) {
  capture._pcmRemainder = undefined;
  releaseInputRecorder(capture, 'recorder', (error) => console.warn('关闭旧 AudioRecorder 失败:', error));
}

/**
 * Promise.all 放行后立即登记当前轨道。后续设备监听、函数表、原生编码器或预览失败时，
 * 外层 init 可通过同一个流对象完整撤销。关闭旧录音器可能同步触发另一轮选择，继续前再核对本代。
 */
export function commitCaptureInput(capture, selected, stream, requested) {
  capture.mediaStream = stream;
  camera.replaceInput(capture);
  camera.unlink(capture.videoElement);
  capture._bindMediaTrackGuard(stream);
  stopMicrophone(capture);
  if (!selected()) return false;

  capture.frameWidth = ideal(requested.width, preferredWidth);
  capture.frameHeight = ideal(requested.height, preferredHeight);
  capture.encodeFrameRate = ideal(requested.frameRate, defaultEncodeFps);
  const module = capture.wasmInstance;
  const pointer = camera.bind(capture, module, capture.handleRtpData);
  capture._rtpCbPtr = pointer;
  capture._rtpCbOwner = module;
  // 页端原生模块用非零值报告失败，宿主旧包装可能不返回状态。明确失败时由外层 init
  // 统一撤销本次轨道与回调，不能把未被接受的尺寸交给保活或继续通知初始化成功。
  const status = module._InitEncoder(pointer, capture.frameWidth, capture.frameHeight, capture.encodeFrameRate);
  if (!selected()) return false;
  if (typeof status === 'number' && status !== 0) throw new Error('采集编码器初始化失败');
  capture._encoderFrameWidth = capture.frameWidth;
  capture._encoderFrameHeight = capture.frameHeight;
  if (capture.ifShowConverterYUVBox) {
    // 同一采集器 stop 后可再 init，调试画布和它的 WebGL 上下文已随上次 stop 归还。
    if (!capture.canvas) capture.initConverterYUVBox();
    capture.canvas.width = capture.frameWidth;
    capture.canvas.height = capture.frameHeight;
  }
  mountCaptureInput(capture);
  return selected();
}
