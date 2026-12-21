/** 真实麦克风输入交给录音器。只在本代仍持有输入时才向 WASM 转交样本。 */
import { releaseInputRecorder } from './audio-input.js';
import { captureGuard } from './session.js';
import { AudioRecorder } from '../player/audio-recorder.js';
import { sendCapturePcm } from '../../../audio/capture-pcm.ts';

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

    // 创建一个只包含音频轨道的新 MediaStream
    const audioStream = new MediaStream([audioTrack]);

    // 调试下载直接保留了原始数据包。此时不再创建第二份录音副本。
    const compactMicrophone = capture.audioSourceType === 'mic' && !capture.debugH264AndPcm.downloadPCMAndH265;
    capture.recorder = new AudioRecorder(
      {
        sampleRate: 8000,
        channelCount: 1,
        sourceStream: audioStream,
        audioSourceType: capture.audioSourceType,
        audioSourceContent: capture.audioSourceContent,
        onProcess: (buffers, powerLevel, duration, sampleRate, bufferIndex) => {
          if (!current()) return;
          try {
            // 直接处理 PCM 数据
            const pcmData = buffers[0]; // 获取当前的 PCM 数据

            // 用于调试时下载 PCM 数据
            if (capture.debugH264AndPcm.downloadPCMAndH265) {
              capture.pcmChunks8000.push(pcmData);
            }

            // 每包 160 个样本。跨包不足的部分只属于当前采集，编码时若挂断就不再保留尾部。
            sendCapturePcm(capture, pcmData, current);
          } catch (error) {
            console.error('Audio processing error:', error);
          }
        },
        onError: (error) => {
          console.error('AudioRecorder error:', error);
        },
      },
      compactMicrophone,
    );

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
