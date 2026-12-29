/** 语音保活与设备监听。保活按 20 ms 生产，连接门控仅约束保活，正常采集仍按原回调发送。 */
import { releaseInputRecorder } from './audio-input.js';
import { captureGuard, logSilentEncodeFailure } from './session.js';
import { AudioRecorder } from '../player/audio-recorder.js';
const SILENT_AUDIO_FRAME_SAMPLES = 160; // 8 kHz 单声道 × 20 ms。

/**
 * 设置"通道是否可发送"门控：仅静默音/帧生产端使用。
 * 未设置时默认允许（不影响真实音视频）；仅无可用设备、需要静默保活时由呼叫层注入。
 * @param {Function} fn 返回 true 表示当前可发送
 */
export function setSendGate(capture, fn) {
  capture._sendGate = typeof fn === 'function' ? fn : null;
}

/** 检查当前连接能否发送保活。门控异常时沿用原兼容行为，记录一次警告后放行本拍。 */
export function _canSendSilent(capture) {
  if (typeof capture._sendGate !== 'function') return true;
  try {
    const canSend = !!capture._sendGate();
    capture._sendGateWarned = false;
    return canSend;
  } catch (e) {
    // 门控失败按可发送处理（不影响既有转发），但只提示一次，避免 20ms 周期刷日志
    if (!capture._sendGateWarned) {
      capture._sendGateWarned = true;
      capture._silentLogShared('warn', 'send gate check failed, keep sending: ' + (e && (e.message || e)));
    }
    return true;
  }
}

/**
 * 启动静默音保活（幂等）。
 * @param {String} reason no-device-无可用麦克风 | paused-主动暂停采集
 */
export function startSilentAudio(capture, reason) {
  const cfg = capture.silentConfig;
  // 授权等待、重试或麦克风掉线时也可能已被主动静音。即使没有录音节点，也不能改播文件保活。
  if (capture._audioPausedByUser && capture.audioSourceType === 'mic') reason = 'paused';
  // 主动静音（paused）属于既有能力，不受静默保活开关控制；静默保活仅用于无设备/掉线
  if (reason !== 'paused' && (!cfg || !cfg.enable)) {
    capture._silentLog('info', 'disabled, skip start (' + reason + ')');
    return;
  }
  if (capture._audioSilentActive) {
    // 主动暂停优先于无设备时的文件保活。旧文件由自己的代次撤销，不能继续作为静音内容发送。
    if (reason !== 'paused' || capture._audioSilentReason === 'paused') return;
    capture.stopSilentAudio('paused');
    if (capture._audioSilentActive) return;
  }
  if (!capture.wasmInstance || typeof capture.wasmInstance._EncodePcm !== 'function') {
    capture._silentLog('warn', 'wasm encoder not ready, skip start (' + reason + ')');
    return;
  }
  if (null == capture.audioOutputFormat || isNaN(Number(capture.audioOutputFormat))) {
    capture._silentLog(
      'warn',
      'audioOutputFormat invalid(' + capture.audioOutputFormat + '), skip start (' + reason + ')',
    );
    return;
  }
  // 主动静音不依赖麦克风权限（发送静默包无需采集）
  if (reason !== 'paused' && capture._isMicPermissionDenied()) {
    capture._silentLog('warn', 'mic permission denied, skip silent keepalive (' + reason + ')');
    return;
  }

  capture._audioSilentActive = true;
  capture._audioSilentReason = reason;
  // 主动静音固定使用内置零PCM，避免把保活音源（file）发给对端
  const audioCfg = cfg && cfg.audio ? cfg.audio : {};
  // 录音节点失败时真实轨道可能仍然存活，不能把用户为设备掉线配置的文件当作真实采样。
  const type = reason === 'paused' || reason === 'input-failed' ? 'silence' : audioCfg.type;
  if (type === 'file' && audioCfg.content) {
    capture._silentLog('info', 'start (' + reason + '), source=' + type);
    capture._startSilentAudioFromSource(reason);
  } else {
    if (type === 'file') {
      capture._silentLog('warn', "audio.type 'file' requires audio.content, fallback to silence");
    } else if (type !== 'silence') {
      capture._silentLog(
        'warn',
        "audio.type '" + type + "' invalid or unsupported (only silence/file supported), fallback to silence",
      );
    }
    capture._silentLog('info', 'start (' + reason + '), source=silence');
    capture._startSilentAudioZeroPcm(reason);
  }
}

/**
 * 停止静默音并释放资源（幂等）。
 */
export function stopSilentAudio(capture, reason) {
  captureGuard.endSilent(capture);
  if (capture.silentAudioTimerId != null) {
    clearInterval(capture.silentAudioTimerId);
    capture.silentAudioTimerId = null;
    capture._silentDbg('zero-pcm timer stopped, reason=' + (reason || ''));
  }
  capture._stopSilentAudioSource();
  capture._silentAudioRemainder = null;
  if (capture._silentAudioPcmPtr != null) {
    try {
      capture.wasmInstance?._free(capture._silentAudioPcmPtr);
    } catch (e) {
      console.warn('[Silent][audio] free pcm ptr failed:', e);
    }
    capture._silentAudioPcmPtr = null;
  }
  if (capture._silentAudioSrcPcmPtr != null) {
    try {
      capture.wasmInstance?._free(capture._silentAudioSrcPcmPtr);
    } catch (e) {
      console.warn('[Silent][audio] free source pcm ptr failed:', e);
    }
    capture._silentAudioSrcPcmPtr = null;
  }
  if (capture._audioSilentActive) {
    capture._silentLog('info', 'stop (' + (reason || '') + ')');
  }
  capture._audioSilentActive = false;
  capture._audioSilentReason = null;
}

/** 确认麦克风已全部不可用再停止录音并补音。 */
export function _fallbackToSilentAudio(capture, reason) {
  if (!capture.silentConfig || !capture.silentConfig.enable) return;
  if (capture._audioSilentActive) return;
  const tracks =
    capture.mediaStream && typeof capture.mediaStream.getAudioTracks === 'function'
      ? capture.mediaStream.getAudioTracks()
      : [];
  const live = tracks.filter((t) => t.readyState === 'live').length;
  if (live > 0) return; // 仍有可用麦克风，不降级
  capture._silentLog('warn', 'mic lost (' + (reason || 'device-lost') + '), fallback to silent audio');
  // 先停真实采集，避免与静默音同时 _EncodePcm 造成双路 RTP
  releaseInputRecorder(capture, 'recorder', (error) =>
    capture._silentLog('warn', 'stop recorder failed: ' + (error && (error.message || error))),
  );
  tracks.forEach((t) => {
    try {
      t.stop();
    } catch (e) {
      capture._silentLog('warn', 'stop audio track failed: ' + (e && (e.message || e)));
    }
  });
  capture.startSilentAudio(reason || 'device-lost');
}

/** 内置零PCM静默音：固定 20ms（160 采样/320 字节）一帧经 wasm _EncodePcm 编码上送。 */
export function _startSilentAudioZeroPcm(capture, reason) {
  if (capture.silentAudioTimerId != null) return;
  const active = captureGuard.beginSilent(capture);
  const byteLen = SILENT_AUDIO_FRAME_SAMPLES * 2;
  if (capture._silentAudioPcmPtr == null) {
    const module = capture.wasmInstance;
    let pointer;
    try {
      pointer = module._malloc(byteLen);
    } catch {
      // 有的宿主包装在分配失败时抛错，与返回空指针使用同一套撤销处理。
      pointer = 0;
    }
    // 分配入口也可被包装并同步触发停止。旧代只能退还自己取得的地址，不能覆盖重开后的字段。
    if (!active()) {
      if (pointer) module._free(pointer);
      return;
    }
    if (!pointer) {
      // 当前占位失败仅撤销发送权和分配状态。主动暂停独立保存，不能因此恢复真实麦克风。
      captureGuard.endSilent(capture);
      capture._silentAudioPcmPtr = null;
      capture._audioSilentActive = false;
      capture._audioSilentReason = null;
      capture._silentLog('warn', 'malloc silent audio pcm buffer failed, skip (' + reason + ')');
      return;
    }
    module.HEAP8.fill(0, pointer, pointer + byteLen);
    capture._silentAudioPcmPtr = pointer;
  }
  const tick = () => {
    if (!capture._audioSilentActive) return;
    // 上级提供的发送许可可同步触发挂断或重开，编码前必须再次核对本代。
    if (!active() || !capture._canSendSilent() || !active()) return;
    try {
      capture.wasmInstance._EncodePcm(
        capture._silentAudioPcmPtr,
        byteLen,
        capture.ssrcAudio,
        Number(capture.audioOutputFormat),
      );
    } catch {
      // 仅压缩重复日志。继续按原 20 ms 时钟尝试，避免短时编码异常使整通保活停发。
      logSilentEncodeFailure(active, '[Silent][audio] encode zero pcm error');
    }
  };
  tick();
  if (!active()) return;
  capture.silentAudioTimerId = setInterval(tick, 20);
  capture._silentDbg('zero-pcm timer started, 20ms/frame, reason=' + reason);
}

/** 使用配置的 file 音频源发送静默音，失败回退内置零PCM。 */
export function _startSilentAudioFromSource(capture, reason) {
  const active = captureGuard.beginSilent(capture);
  const audioCfg = capture.silentConfig.audio;
  let recorder = null;
  // 构造失败（如环境不支持音频源）时回退内置零PCM，避免 _audioSilentActive 已置位却无发送源
  try {
    recorder = new AudioRecorder({
      sampleRate: 8000,
      channelCount: 1,
      enableCompressor: false,
      audioSourceType: 'file.wav',
      audioSourceContent: audioCfg.content,
      silentLoopSource: true,
      onProcess: (buffers) => {
        if (!active()) return;
        // 已切换/停止（源被替换或关闭）时丢弃迟到帧，避免与零PCM兜底并存重复发送
        if (capture.silentAudioRecorder !== recorder) return;
        capture._encodeSilentPcm(buffers && buffers[0]);
        // 静默音不需要历史 PCM，及时清理避免长通话内存持续增长
        if (recorder && recorder.pcmBuffer) recorder.pcmBuffer.length = 0;
      },
      onError: (err) => {
        if (!active()) return;
        capture._silentLog('warn', 'audio source error, fallback to zero pcm: ' + err);
        capture._fallbackSilentAudioZeroPcm(reason);
      },
    });
  } catch (e) {
    capture._silentLog('warn', 'audio source init failed, fallback to zero pcm: ' + (e && (e.message || e)));
    capture._fallbackSilentAudioZeroPcm(reason);
    return;
  }
  capture.silentAudioRecorder = recorder;
  recorder.open(
    () => {
      capture._silentDbg('audio source opened, type=' + audioCfg.type + ', reason=' + reason);
    },
    (err) => {
      if (!active()) return;
      capture._silentLog('warn', 'audio source open failed, fallback to zero pcm: ' + err);
      capture._fallbackSilentAudioZeroPcm(reason);
    },
  );
  try {
    if (!active()) return;
    recorder.start();
  } catch (e) {
    if (!active()) return;
    capture._fallbackSilentAudioZeroPcm(reason);
  }
}

/** 将音频源 PCM 按 160 采样/帧经 wasm 编码上送。 */
export function _encodeSilentPcm(capture, pcmData) {
  const active = captureGuard.currentSilent(capture);
  if (!capture._audioSilentActive || !pcmData || !pcmData.length || !capture.wasmInstance) return;
  if (!active() || !capture._canSendSilent() || !active()) return;
  const frameSize = SILENT_AUDIO_FRAME_SAMPLES;
  const pending = capture._silentAudioRemainder || new Int16Array(0);
  const merged = new Int16Array(pending.length + pcmData.length);
  merged.set(pending, 0);
  merged.set(pcmData, pending.length);
  let offset = 0;
  const byteLen = frameSize * 2;
  // 复用常驻源PCM缓冲区，避免对每帧 160 采样反复 _malloc/_free 造成堆抖动与碎片
  if (capture._silentAudioSrcPcmPtr == null) {
    capture._silentAudioSrcPcmPtr = capture.wasmInstance._malloc(byteLen);
    if (!capture._silentAudioSrcPcmPtr) {
      // _malloc 失败返回 0，继续 HEAP8.fill 会写坏 wasm 堆首地址；置回 null 以便后续重试
      // 逐帧路径只提示一次，避免堆持续不足时反复刷日志
      if (!capture._silentAudioSrcPcmWarned) {
        capture._silentAudioSrcPcmWarned = true;
        capture._silentLog('warn', 'malloc silent source pcm buffer failed, skip frame');
      }
      capture._silentAudioSrcPcmPtr = null;
      return;
    }
    capture.wasmInstance.HEAP8.fill(0, capture._silentAudioSrcPcmPtr, capture._silentAudioSrcPcmPtr + byteLen);
  }
  const ptr = capture._silentAudioSrcPcmPtr;
  while (offset + frameSize <= merged.length) {
    const frame = merged.subarray(offset, offset + frameSize);
    try {
      capture.wasmInstance.HEAP8.set(new Uint8Array(frame.buffer, frame.byteOffset, byteLen), ptr);
      capture.wasmInstance._EncodePcm(ptr, byteLen, capture.ssrcAudio, Number(capture.audioOutputFormat));
    } catch {
      // 同一批文件采样可包含多帧，失败仍按原边界推进，避免重发或积压旧采样。
      logSilentEncodeFailure(active, '[Silent][audio] encode source pcm error');
    }
    // 每次编码都能回调 onData，挂断后原指针不再有效。
    if (!active()) return;
    offset += frameSize;
  }
  capture._silentAudioRemainder = merged.slice(offset);
}

/** file 源失败：释放源采集器后用内置零PCM兜底。 */
export function _fallbackSilentAudioZeroPcm(capture, reason) {
  capture._stopSilentAudioSource();
  capture._silentAudioRemainder = null; // 丢弃源路径残留半帧，避免再次起源时首帧错位
  if (!capture._audioSilentActive) return;
  if (capture.silentAudioTimerId == null) {
    capture._startSilentAudioZeroPcm(reason);
  }
}

/** 只关闭补音使用的录音器，不触碰真实麦克风。 */
export function _stopSilentAudioSource(capture) {
  releaseInputRecorder(capture, 'silentAudioRecorder', (error) =>
    console.warn('[Silent][audio] close audio source recorder failed:', error),
  );
}

/** 麦克风权限被拒时不做静默保活（与产品权限提示行为一致）。 */
export function _isMicPermissionDenied(capture) {
  try {
    if (typeof cloudICP !== 'undefined' && cloudICP && cloudICP.dispatch && cloudICP.dispatch.device) {
      return cloudICP.dispatch.device.micPermission === 'denied';
    }
  } catch (e) {
    // ignore
  }
  return false;
}

/** 监听流、轨道及设备变化，挂断由同一代的采集登记解除。 */
export function _bindMediaTrackGuard(capture, stream) {
  if (!stream) return;
  try {
    captureGuard.bind(capture, stream);
    if (typeof stream.addEventListener === 'function' && !stream.__mediaGuardBound) {
      stream.__mediaGuardBound = true;
      captureGuard.listen(capture, stream, 'removetrack', (e) => {
        if (!e.track) return;
        if (e.track.kind === 'video') capture._fallbackToSilentVideo('device-lost');
        else if (e.track.kind === 'audio') capture._fallbackToSilentAudio('device-lost');
      });
    }
    const bindEnded = (t) => {
      if (!t || t.__mediaGuardBound) return;
      t.__mediaGuardBound = true;
      captureGuard.listen(capture, t, 'ended', () => {
        if (t.kind === 'video') capture._fallbackToSilentVideo('track-ended');
        else if (t.kind === 'audio') capture._fallbackToSilentAudio('track-ended');
      });
    };
    if (typeof stream.getVideoTracks === 'function') stream.getVideoTracks().forEach(bindEnded);
    if (typeof stream.getAudioTracks === 'function') stream.getAudioTracks().forEach(bindEnded);
    if (
      !capture._deviceChangeHandler &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.addEventListener === 'function'
    ) {
      capture._deviceChangeHandler = () => {
        // 已 stop（mediaStream 已置空）时忽略设备变更，避免重新拉起静默流
        if (!capture.mediaStream) return;
        const liveAudio =
          capture.mediaStream && typeof capture.mediaStream.getAudioTracks === 'function'
            ? capture.mediaStream.getAudioTracks().filter((t) => t.readyState === 'live').length
            : 0;
        const liveVideo =
          capture.mediaStream && typeof capture.mediaStream.getVideoTracks === 'function'
            ? capture.mediaStream.getVideoTracks().filter((t) => t.readyState === 'live').length
            : 0;
        if (liveAudio === 0) capture._fallbackToSilentAudio('device-lost');
        if (liveVideo === 0) capture._fallbackToSilentVideo('device-lost');
      };
      navigator.mediaDevices.addEventListener('devicechange', capture._deviceChangeHandler);
    }
  } catch (e) {
    capture._silentLogShared('warn', 'bind media track guard failed: ' + (e && (e.message || e)));
  }
}

/** 按原前缀和等级输出保活摘要。 */
export function _silentLogWithPrefix(capture, prefix, level, msg) {
  const line = prefix + ' ' + msg;
  if (level === 'warn') console.warn(line);
  else if (level === 'error') console.error(line);
  else console.log(line);
}

/** 输出补音状态。 */
export function _silentLog(capture, level, msg) {
  capture._silentLogWithPrefix('[Silent][audio]', level, msg);
}

/** 输出共享设备状态。 */
export function _silentLogShared(capture, level, msg) {
  capture._silentLogWithPrefix('[Silent][shared]', level, msg);
}

/** 按原保活前缀输出补音明细。 */
export function _silentDbg(capture, msg) {
  console.log('[SilentDbg][audio] ' + msg);
}
