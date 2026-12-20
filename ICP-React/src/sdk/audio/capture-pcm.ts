/**
 * .090 免插件麦克风的两项局部计算。输入为录音器已经量化的单声道 Int16 样本，
 * 输出仍由原 WASM 完成编码。历史录音、诊断、DTMF、RTP 与设备请求由原调用者管理。
 */
type Encoder = {
  HEAP8: Int8Array;
  _malloc: (bytes: number) => number;
  _free: (pointer: number) => void;
  _EncodePcm: (pointer: number, bytes: number, ssrc: number, format: number) => void;
};
type Capture = {
  _pcmRemainder?: Int16Array;
  wasmInstance: Encoder;
  ssrcAudio: number;
  audioOutputFormat: number;
};

/**
 * 按当前历史数组维护完整采样点数，交给 onProcess 的时长仍是整段样本数换算后四舍五入的毫秒值。
 * 原录音器只在尾部追加，重录换新数组，静默广播每次回调后清空。直接调用原 _calculateDuration 和
 * getRecordData 时仍遍历真实录音，避免把缓存当成录音正文。弱引用不延长任何一代数组的存活时间。
 */
export function createCaptureDuration() {
  const records = new WeakMap<Int16Array[], { chunks: number; samples: number; last?: Int16Array }>();
  return (history: Int16Array[], rate: number) => {
    let entry = records.get(history);
    // 静默广播会把长度重置为 0，下一次追加后可能与上一批一样长。须同时识别尾块身份。
    if (!entry || entry.chunks > history.length || (entry.chunks > 0 && history[entry.chunks - 1] !== entry.last)) {
      entry = { chunks: 0, samples: 0 };
      records.set(history, entry);
    }
    for (let index = entry.chunks; index < history.length; index++) entry.samples += history[index]!.length;
    entry.chunks = history.length;
    entry.last = history[entry.chunks - 1];
    return Math.round((entry.samples / rate) * 1000);
  };
}

/**
 * 将 8 kHz 的上行 PCM 每 160 样本送给编码器一次。沿用一次申请、一次同步编码和 finally 归还的顺序。
 * 前一次不足 20 ms 的尾部与本块开头直接分两段写入同一块 WASM 内存。中间的整包只建视图，
 * 回调结束后只复制末尾不足一包的数据，不能持有整段录音的底层缓冲。错误仍交给原 onProcess 处理。
 * current 来自本次 processAudioStream，供已进入同步调用栈的编码在每次返回后复核归属。
 */
export function sendCapturePcm(capture: Capture, input: Int16Array, current?: () => boolean) {
  const samplesPerFrame = 160;
  const bytesPerSample = Int16Array.BYTES_PER_ELEMENT;
  const frameBytes = samplesPerFrame * bytesPerSample;
  const previous = capture._pcmRemainder;
  const remaining = previous?.length ?? 0;
  // 输入来自 Worklet 消息或主线程量化的新数组，独立于可能因 malloc 增长的 WASM 线性内存。
  if (remaining + input.length < samplesPerFrame) {
    const tail = new Int16Array(remaining + input.length);
    if (previous) tail.set(previous);
    tail.set(input, remaining);
    capture._pcmRemainder = tail;
    return;
  }
  let offset = 0;
  let carried = remaining;
  while (carried + input.length - offset >= samplesPerFrame) {
    const bytes = (samplesPerFrame - carried) * bytesPerSample;
    const block = new Uint8Array(input.buffer, input.byteOffset + offset * bytesPerSample, bytes);
    const encoder = capture.wasmInstance;
    const pointer = encoder._malloc(frameBytes);
    // 内存不足时原模块可以返回空指针。没有取得地址就不能向堆起点写入，也不能把该包送交编码器。
    if (!pointer) throw new Error('麦克风编码输入分配失败');
    try {
      // 申请后重新读堆，不能复用可能已经脱离的旧 HEAP8。低字节与高字节按原数组内存顺序传递。
      if (previous && carried) {
        const prefix = new Uint8Array(previous.buffer, previous.byteOffset, carried * bytesPerSample);
        encoder.HEAP8.set(prefix, pointer);
      }
      encoder.HEAP8.set(block, pointer + carried * bytesPerSample);
      encoder._EncodePcm(pointer, frameBytes, capture.ssrcAudio, capture.audioOutputFormat);
    } finally {
      encoder._free(pointer);
    }
    // 同步 RTP 通知内可能停麦甚至重开。原 stop 已清空本代余量，旧栈只能归还地址，
    // 不能继续送出本批后面的包，也不能在退出前把旧余量写回下一代。
    if (current && !current()) return;
    offset += samplesPerFrame - carried;
    carried = 0;
  }
  capture._pcmRemainder = input.slice(offset);
}
