/**
 * 主线程换麦。设备和录音节点分两步准备，成功交接前旧录音器仍持续上行。
 * 视频轨及其处理管线由原采集器持有，不重启相机、不修改预览节点、不重新登记 WASM 编码回调。
 */
import { browserProbe } from '../../lifecycle/browser-wait.ts';
import { releaseInputRecorder } from './audio-input.js';
import { createInputRecorder, isMicrophonePaused } from './microphone.js';
import { captureGuard } from './session.js';

const opening = new WeakMap();

/** 仅停止不再使用的轨道。设备复用时浏览器或宿主可能把同一轨道交给多个流。 */
export function releaseUnusedTracks(stream, active) {
  if (!stream) return;
  const retained = new Set(active?.getTracks());
  for (const track of stream.getTracks()) {
    if (retained.has(track) || track.readyState === 'ended') continue;
    try {
      track.stop();
    } catch (error) {
      console.warn('[VideoCapture] 归还设备轨道失败', error?.name);
    }
  }
}

/** 录音器和轨道分开回收。录音器的 stop 出错时 close 仍须执行。 */
function discard(input, retained) {
  releaseInputRecorder(input, 'recorder', (error) => console.warn('[VideoCapture] 关闭录音器失败', error?.name));
  releaseUnusedTracks(input.stream, retained);
}

/** 需要在再次 init、再次选择和整通 stop 三条路径同步撤销。模块注册可能尚未完成。 */
export function cancelMicrophone(capture) {
  const next = opening.get(capture);
  if (!next) return;
  opening.delete(capture);
  next.cancel?.();
  discard(next, capture.mediaStream);
}

/** 只在录音器确实启动后交接。取消时立即结束等待，迟到的工作线程回调不再获得启动资格。 */
function prepareRecorder(capture, next, audioTrack) {
  let active = () => false;
  next.activate = () => {
    active = captureGuard.input(capture);
  };
  const recorder = createInputRecorder(capture, audioTrack, () => active());
  next.recorder = recorder;
  return new Promise((resolve, reject) => {
    next.cancel = () => resolve(false);
    recorder
      .open(
        () => {
          if (opening.get(capture) !== next) return resolve(false);
          recorder.start();
          resolve(true);
        },
        () => resolve(false),
      )
      .catch(reject);
  });
}

/** 仅向浏览器申请麦克风。用户正在响应授权时继续使用原设备，后来的选择和挂断始终优先。 */
export async function switchInput(capture, deviceId, useBuiltInRecorder) {
  cancelMicrophone(capture);
  const selected = captureGuard.select(capture);
  let next;
  try {
    const devices = await browserProbe(navigator.mediaDevices.enumerateDevices());
    if (!selected() || !devices.some((d) => d.kind === 'audioinput' && d.deviceId === deviceId)) return false;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true },
      video: false,
    });
    if (!captureGuard.accept(capture, selected, stream)) return false;
    next = { stream };
    opening.set(capture, next);
    const audio = stream.getAudioTracks()[0];
    if (!audio || audio.readyState !== 'live') return false;
    // 到这里用户已经授权，只等待本地采样模块。加载卡住时由 finally 关闭候选图，保留原声源。
    if (useBuiltInRecorder && !(await browserProbe(prepareRecorder(capture, next, audio)))) return false;
    if (!selected() || audio.readyState !== 'live') return false;

    const previous = { stream: capture.mediaStream, recorder: capture.recorder };
    // 暂停可能早于录音器就绪，零样本缓冲也可能申请失败，两种情况都应保留用户的静音选择。
    const paused = isMicrophonePaused(capture) || previous.recorder?.status === 'paused';
    if (paused) next.recorder?.pause();
    const videoTracks = previous.stream?.getVideoTracks() || [];
    // 新的流对象只借原视频轨。旧 video.srcObject 继续渲染同一轨道，避免闪屏及重新触发播放权限判断。
    const input = videoTracks.length ? new MediaStream([audio, ...videoTracks]) : stream;
    if (!selected()) return false;
    opening.delete(capture);
    capture.mediaStream = input;
    capture._pcmRemainder = undefined;
    capture.recorder = next.recorder || null;
    // 原监听解绑会撤销旧采样凭证，必须在它完成后再激活新录音器。交接后的清理错误不能撤回新流。
    try {
      capture._bindMediaTrackGuard(input);
    } catch (error) {
      console.warn('[VideoCapture] 绑定麦克风监听失败', error?.name);
    }
    try {
      if (capture.mediaStream === input) {
        next.activate?.();
        if (!paused) capture.stopSilentAudio('real-device');
      }
    } catch (error) {
      console.warn('[VideoCapture] 结束静默音失败', error?.name);
    } finally {
      discard(previous, input);
      if (input !== stream) releaseUnusedTracks(stream, input);
    }
    if (!selected()) return false;
    // 宿主自有处理器和文件广播沿用原入口，不能等待只在真实麦克风模式才触发的 ready 回调。
    if (!useBuiltInRecorder) await capture.processAudioStream();
    // 宿主等待期间可能挂断或再次换麦。仅成功的当前请求更新本实例的首选项，
    // 使下次 init 沿用新设备，调用方显式传入的 audio.deviceId 仍由 deviceConstraints 优先采用。
    if (!selected()) return false;
    capture.microphoneDeviceId = deviceId;
    return true;
  } catch (error) {
    console.warn('[VideoCapture] 切换麦克风失败', error?.name);
    return false;
  } finally {
    if (next && opening.get(capture) === next) cancelMicrophone(capture);
  }
}
