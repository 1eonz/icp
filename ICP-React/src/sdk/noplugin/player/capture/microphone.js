/** 真实麦克风输入交给录音器。只在本代仍持有输入时才向 WASM 转交样本。 */
import { releaseInputRecorder } from './audio-input.js';
import { captureGuard } from './session.js';
import { AudioRecorder } from '../player/audio-recorder.js';
import { sendCapturePcm } from '../../../audio/capture-pcm.ts';

/** 主动暂停由采集器持有，不能依赖某个录音器或保活缓冲存在。兼容旧入口直接启动 paused 占位音。 */
export function isMicrophonePaused(capture) {
  return capture._audioPausedByUser === true || capture._audioSilentReason === 'paused';
}

/**
 * 普通启动和换麦使用完全相同的 8 kHz 单声道录制参数。只借用音轨，录音器不接管摄像头。
 * current 由调用者决定何时放行，候选设备在交接完成前不能向同一 SSRC 发第二路声音。
 */
export function createInputRecorder(capture, audioTrack, current) {
  // 调试下载要求保留逐包引用，其它内部采集按音源选择合并或复用完全相同的样本。
  const compactHistory = !capture.debugH264AndPcm.downloadPCMAndH265;
  // 主线程可能已收到一批样本。首包的同步回调里暂停后，后续整包和半包都不能穿过暂停边界。
  // 文件广播有自己的播放时序，仍由原来的文件处理器控制。
  const microphone = capture.audioSourceType === 'mic';
  const canSend = () => current() && (!microphone || !isMicrophonePaused(capture));
  return new AudioRecorder(
    {
      sampleRate: 8000,
      channelCount: 1,
      sourceStream: new MediaStream([audioTrack]),
      audioSourceType: capture.audioSourceType,
      audioSourceContent: capture.audioSourceContent,
      onProcess: (buffers) => {
        if (!canSend()) return;
        try {
          const pcm = buffers[0];
          if (capture.debugH264AndPcm.downloadPCMAndH265) capture.pcmChunks8000.push(pcm);
          // 每包 160 个样本。跨包不足的部分只属于当前采集，编码时若挂断就不再保留尾部。
          sendCapturePcm(capture, pcm, canSend);
        } catch (error) {
          console.error('Audio processing error:', error?.name);
        }
      },
      onError: (error) => console.error('AudioRecorder error:', error?.name),
    },
    compactHistory,
  );
}

/**
 * 启动当前输入。保持原 open 回调时机，不让文件广播等待只属于麦克风的就绪通知。
 * 真实麦克风未就绪时保留已有占位，失败只撤销本次录音图，轨道留给同一通话重试。
 */
export async function processAudioStream(capture) {
  const current = captureGuard.input(capture);
  const microphone = capture.audioSourceType === 'mic';
  let recorder;
  let settled = false;

  /** 打开失败、启动失败及异步拒绝共用一个出口。关闭回调可能重开设备，补音前再核对一次归属。 */
  const failed = (error) => {
    if (settled || !current() || (recorder && capture.recorder !== recorder)) return;
    settled = true;
    console.error('[VideoCapture] 录音器启动失败', error?.name || 'Error');
    if (!microphone) return;
    if (recorder) releaseInputRecorder(capture, 'recorder', () => console.warn('[VideoCapture] 关闭录音节点失败'));
    if (!current() || error?.name === 'NotAllowedError' || error?.name === 'SecurityError') return;
    // 节点故障不代表轨道已掉线，不能停止仍在使用的音视频轨或自动重申请权限。
    // 仅主动暂停可以忽略无设备保活开关，普通失败仍由原权限和配置判断。
    capture.startSilentAudio(isMicrophonePaused(capture) ? 'paused' : 'input-failed');
  };

  /** 打开回调可能晚于暂停、恢复或再次换麦。只有当前录音器可以结束占位，且以当下的暂停意图为准。 */
  const opened = () => {
    if (settled || !current() || capture.recorder !== recorder) return;
    try {
      recorder.start();
      if (!current() || capture.recorder !== recorder) return;
      if (microphone) {
        if (isMicrophonePaused(capture)) {
          recorder.pause();
          capture.startSilentAudio('paused');
        } else {
          capture.stopSilentAudio('real-device');
        }
      }
      settled = true;
    } catch (error) {
      failed(error);
    }
  };

  try {
    // 160 个样本才组成一个上行包。旧输入的半包不得拼入新设备首包。
    capture._pcmRemainder = undefined;
    if (!microphone) capture.stopSilentAudio('real-device');
    releaseInputRecorder(capture, 'recorder', () => console.warn('[VideoCapture] 关闭旧录音节点失败'));
    if (!current()) return;
    const audioTrack = capture.mediaStream?.getAudioTracks()[0];
    if (!audioTrack) {
      // 迟到的宿主转调可能发生在挂断之后，不能在已经释放的采集器上启动新的保活。
      if (capture.mediaStream) failed(new Error('没有音频轨道'));
      return;
    }
    if (audioTrack.readyState !== 'live') {
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (!current()) return;
      if (microphone && audioTrack.readyState !== 'live') {
        failed(new Error('音频轨道不可用'));
        return;
      }
    }
    recorder = createInputRecorder(capture, audioTrack, () => current() && capture.recorder === recorder);
    capture.recorder = recorder;
    if (capture.debugH264AndPcm.downloadPCMAndH265) capture.pcmChunks8000 = [];
    // 宿主包装可能返回 undefined、同步抛错或拒绝 Promise，不能因此把原入口改成等待录音就绪。
    recorder.open(opened, failed)?.catch?.(failed);
  } catch (error) {
    failed(error);
  }
}
