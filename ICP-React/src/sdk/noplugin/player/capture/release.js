/**
 * 摄像头、麦克风和静默保活的共同出口。所有步骤同步发起，不在释放一半时让异步设备请求插入。
 * 任何一个宿主回调、设备或调试下载失败也要继续回收，最终由原 async stop 返回首个异常。
 */
import { finishPlayerStop } from '../../../bridge/retire-link.ts';
import { camera, captureGuard } from './session.js';
import { cancelMicrophone } from './switch-microphone.js';
import { releaseHostStyles } from '../render/host-style.js';
import { captureNalParts, downloadChunks } from '../utils/debug-download.js';

/** 保留采集端原文件名、格式和先后顺序。调试数组只属于本通话，不能在重复 stop 时重复下载。 */
function saveCaptureDebug(capture, exportFiles) {
  const { rtpARMDataChunks, pcmChunks8000, pcmChunks44100, h264Chunks, yuvFrames } = capture;
  capture.rtpARMDataChunks = [];
  capture.pcmChunks8000 = [];
  capture.pcmChunks44100 = [];
  capture.h264Chunks = [];
  capture.yuvFrames = [];
  capture.pcmCache = [];
  if (!exportFiles) return;
  finishPlayerStop([
    () => downloadChunks(rtpARMDataChunks, 'audio/amr', 'capture_rtp_amr_audio_' + Date.now() + '.amr'),
    () => downloadChunks(pcmChunks8000, 'audio/pcm', 'recorded_8000_audio_' + Date.now() + '.pcm'),
    () => downloadChunks(pcmChunks44100, 'audio/pcm', 'recorded_44100_audio_' + Date.now() + '.pcm'),
    () => downloadChunks(captureNalParts(h264Chunks), 'video/h264', 'recorded_video_' + Date.now() + '.h264'),
    () => downloadChunks(yuvFrames, 'application/octet-stream', 'capture_output.yuv'),
  ]);
}

/** 只清理采集器创建的节点，若宿主把节点移到其它容器则仅清空原媒体引用。 */
function removeCreated(node, container) {
  if (node && container && node.parentNode === container) container.removeChild(node);
}

/** 初始化只对本次取得的调试实例负责。同步关闭异常不应掩盖设备申请失败的原始错误。 */
export function closeDebugPlayer(capture, player = capture.mymspPlayer) {
  if (!player || capture.mymspPlayer !== player) return;
  clearTimeout(capture.debugMountTimer);
  capture.debugMountTimer = capture.mymspPlayer = null;
  try {
    player.stop();
  } catch (error) {
    console.warn('[VideoCapture] 关闭调试播放器失败', error?.name);
  }
}

/**
 * 设备已交付后的启动失败按整通撤销。此时没有一次正常挂断，不弹停止提示或启动额外下载。
 * 原错误由调用方继续按旧规则传回 onError。旧的专用 Worker 仍归连接持有，重试不需重复设置。
 */
export function rollbackCapture(capture) {
  try {
    releaseCapture(capture, null, { openingFailed: true });
  } catch (error) {
    console.warn('[VideoCapture] 撤销未完成采集时发生异常', error?.name);
  }
}

/** 当前实例关闭后仍可按旧接口重新初始化。清理时先摘下句柄，避免 stop 回调重入后重复关闭同一对象。 */
export function releaseCapture(capture, notify, { openingFailed = false } = {}) {
  const {
    recorder,
    mymspPlayer,
    videoEncoder,
    audioContext,
    mediaStream,
    videoElement,
    gl,
    canvas,
    _deviceChangeHandler,
  } = capture;
  capture.recorder = capture.mymspPlayer = capture.videoEncoder = capture.audioContext = null;
  capture._deviceChangeHandler = capture.gl = capture.canvas = null;
  // 同一通话换设备保留暂停，整通退出才清掉用户意图，避免同一采集器下次开通仍然静音。
  if (!openingFailed) capture._audioPausedByUser = false;
  capture._pcmRemainder = undefined;
  if (!openingFailed) capture.videoWorker = null;
  clearTimeout(capture.debugMountTimer);
  capture.debugMountTimer = null;
  finishPlayerStop([
    () => captureGuard.release(capture),
    () => cancelMicrophone(capture),
    () => camera.release(capture),
    () => releaseHostStyles(capture),
    () => {
      capture._rtpCbPtr = capture._rtpCbOwner = null;
      capture.mediaStream = capture.videoElement = capture.inputVideoStream = null;
    },
    () => notify?.(),
    () => capture.stopSilentAudio('stopped'),
    () => capture.stopSilentVideo('stopped'),
    () => recorder?.stop(),
    () => recorder?.close(),
    () => saveCaptureDebug(capture, !openingFailed),
    () => mymspPlayer?.stop(),
    () => {
      if (videoEncoder && videoEncoder.state !== 'closed') videoEncoder.close();
    },
    () => capture._stopCanvasFallbackCapture(),
    () => {
      if (audioContext && audioContext.state !== 'closed')
        audioContext.close()?.catch?.(() => console.warn('[VideoCapture] 采集音频设备关闭失败'));
    },
    () => {
      if (_deviceChangeHandler) navigator.mediaDevices?.removeEventListener?.('devicechange', _deviceChangeHandler);
    },
    () => {
      if (mediaStream) finishPlayerStop(mediaStream.getTracks().map((track) => () => track.stop()));
    },
    () => removeCreated(videoElement, capture.previewElement),
    () => gl?.destroy(),
    () => removeCreated(canvas, capture.testCanvasBox),
    () => {
      if (canvas) canvas.width = canvas.height = 0;
    },
    () => {
      // 仅本地解码统计，不能持有一通已结束会议的样本。对外主动调用报告的方法继续保留。
      for (const group of [capture.enc_aggregate, capture.encqueue_aggregate, capture.enc_time]) {
        if (group?.all) group.all.length = 0;
      }
    },
  ]);
}
