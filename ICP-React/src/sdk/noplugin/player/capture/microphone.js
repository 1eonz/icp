/** 真实麦克风输入交给录音器。只在本代仍持有输入时才向 WASM 转交样本。 */
import { releaseInputRecorder } from './audio-input.js';
import { captureGuard } from './session.js';
import { AudioRecorder } from '../player/audio-recorder.js';
import { sendCapturePcm } from '../../../audio/capture-pcm.ts';

/**
 * 普通启动和换麦使用完全相同的 8 kHz 单声道录制参数。只借用音轨，录音器不接管摄像头。
 * current 由调用者决定何时放行，候选设备在交接完成前不能向同一 SSRC 发第二路声音。
 */
export function createInputRecorder(capture, audioTrack, current) {
  // 调试下载要求保留逐包引用，其它内部采集按音源选择合并或复用完全相同的样本。
  const compactHistory = !capture.debugH264AndPcm.downloadPCMAndH265;
  return new AudioRecorder(
    {
      sampleRate: 8000,
      channelCount: 1,
      sourceStream: new MediaStream([audioTrack]),
      audioSourceType: capture.audioSourceType,
      audioSourceContent: capture.audioSourceContent,
      onProcess: (buffers) => {
        if (!current()) return;
        try {
          const pcm = buffers[0];
          if (capture.debugH264AndPcm.downloadPCMAndH265) capture.pcmChunks8000.push(pcm);
          // 每包 160 个样本。跨包不足的部分只属于当前采集，编码时若挂断就不再保留尾部。
          sendCapturePcm(capture, pcm, current);
        } catch (error) {
          console.error('Audio processing error:', error?.name);
        }
      },
      onError: (error) => console.error('AudioRecorder error:', error?.name),
    },
    compactHistory,
  );
}

/** 将当前麦克风轨道交给录音器，延迟就绪和旧回调按实例淘汰。 */
export async function processAudioStream(capture) {
  try {
    const current = captureGuard.input(capture);
    // 160 个样本才组成一个上行包。换麦时旧设备最后 1～159 个样本必须随旧录音器退出，
    // 即使沿用同一通话的采集器与编码器，也不能把这段尾音当作新设备的第一包前缀。
    capture._pcmRemainder = undefined;
    // 真实音频可用：先停止静默音，避免静默流与真实流并存
    capture.stopSilentAudio('real-device');
    releaseInputRecorder(capture, 'recorder', (error) => console.warn('Failed to cleanup old recorder:', error));
    if (!current()) return;
    console.log('[processAudioStream] entry, time:\t', Date.now());
    // 从媒体流中只获取音频轨道
    const audioTrack = capture.mediaStream.getAudioTracks()[0];
    if (!audioTrack) {
      throw new Error('No audio track found');
    }

    if (audioTrack.readyState !== 'live') {
      console.warn('Audio track not live yet, waiting...');
      await new Promise((r) => setTimeout(r, 300));
    }

    if (!current()) return;

    capture.recorder = createInputRecorder(capture, audioTrack, current);

    // 打开录音器
    capture.recorder.open(
      () => {
        if (!current()) return;
        console.log('AudioRecorder opened successfully');
        capture.recorder.start();
      },
      (error) => {
        console.error('Failed to open AudioRecorder:', error);
      },
    );

    // 用于收集PCM数据
    if (capture.debugH264AndPcm.downloadPCMAndH265) {
      capture.pcmChunks8000 = [];
    }
  } catch (error) {
    console.error('Failed to start AudioRecorder:', error);
  }
  console.log('[processAudioStream] leave, time:\t', Date.now());
}
