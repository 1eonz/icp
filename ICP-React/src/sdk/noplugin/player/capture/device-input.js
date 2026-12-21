/**
 * VideoCapture 的设备选择和接管。浏览器还没交出音轨时由 captureGuard.prepare 管理，
 * 接管后由采集器持有，任何一步失败都必须能找到这条流。普通换麦只更替输入，不注销整通的编码回调。
 */
import { finishPlayerStop } from '../../../bridge/retire-link.ts';
import { releaseInputRecorder } from './audio-input.js';
import { camera, captureGuard, defaultEncodeFps } from './session.js';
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

/** 换麦前读取旧视频轨的实际参数，旧轨道关闭后再访问设置可能已拿不到真实宽高。 */
export function previousVideoConstraints(capture) {
  const track = capture.mediaStream?.getVideoTracks()[0];
  if (!track) return false;
  const settings = track.getSettings?.();
  return {
    width: settings?.width || { ideal: preferredWidth },
    height: settings?.height || { ideal: preferredHeight },
    frameRate: settings?.frameRate || { ideal: defaultEncodeFps },
    facingMode: settings?.facingMode || 'user',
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
  module._InitEncoder(pointer, capture.frameWidth, capture.frameHeight, capture.encodeFrameRate);
  if (!selected()) return false;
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

/** 确定新设备存在后才关闭旧输入。一个轨道停止抛错时也要继续关闭其它轨道和旧的采样节点。 */
export function stopSelectedInput(capture) {
  const stream = capture.mediaStream;
  capture.mediaStream = null;
  finishPlayerStop([
    () => camera.finish(capture),
    () => camera.unlink(capture.videoElement),
    () => captureGuard.unbindStream(capture),
    () => {
      if (stream) finishPlayerStop(stream.getTracks().map((track) => () => track.stop()));
    },
    () => stopMicrophone(capture),
  ]);
}

/**
 * 只撤销已经失效的这次选麦。保留公共编码器、连接和静默保活，后续可在原会话再选麦克风。
 * 先拆掉本代登记，再使用保存的句柄清理。异常只能记录，不能覆盖换麦失败原来的 false 返回。
 */
export function rollbackMicrophone(capture) {
  const { videoElement, previewElement, _deviceChangeHandler } = capture;
  capture.videoElement = capture._deviceChangeHandler = null;
  try {
    finishPlayerStop([
      () => camera.unlink(videoElement),
      () => {
        if (videoElement && previewElement && videoElement.parentNode === previewElement)
          previewElement.removeChild(videoElement);
      },
      () => {
        if (_deviceChangeHandler) navigator.mediaDevices.removeEventListener?.('devicechange', _deviceChangeHandler);
      },
      () => stopSelectedInput(capture),
    ]);
  } catch (error) {
    console.warn('[VideoCapture] 关闭失败的麦克风输入时发生异常', error?.name);
  }
}
