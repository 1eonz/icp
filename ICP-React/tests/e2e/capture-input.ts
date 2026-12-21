/**
 * 在浏览器音频线程产生 440 Hz 合成源，经过原 VideoCapture 及其录音器，逐样本核对编码入口。
 * 流不来自硬件，编码器仅保留本页内存，测试结果不写音频正文。报告以毫秒和采样点为单位。
 */
type Process = (chunks: Int16Array[], power: number, duration: number, rate: number, index: number) => void;
type Recorder = {
  onProcess: Process;
  pcmBuffer: Int16Array[];
  status: string;
  usingWorklet: boolean;
  captureNode?: AudioWorkletNode | null;
  scriptProcessor?: ScriptProcessorNode | null;
  audioContext: AudioContext | null;
  getRecordData: () => Int16Array | null;
};
type Capture = {
  recorder: Recorder | null;
  mediaStream: MediaStream | null;
  wasmInstance: object;
  switchMicrophone: (id: string) => Promise<boolean>;
  send_dtmf: (digit: string) => number;
  stop: () => Promise<void>;
};
type PlayerModule = { VideoCapture: new (options: object) => Capture };

/** 由 Playwright 单独序列化。首选路径使用真实模块，第二组仅让 addModule 拒绝以验证原回退行为。 */
export async function exerciseCaptureInput({
  path,
  fallback,
  internal = false,
}: {
  path: string;
  fallback: boolean;
  internal?: boolean;
}) {
  const { VideoCapture } = (await import(path)) as PlayerModule;
  const Native = window.AudioContext;
  const source = new Native();
  const tone = source.createOscillator();
  const volume = source.createGain();
  const outlet = source.createMediaStreamDestination();
  const track = outlet.stream.getAudioTracks()[0]!;
  tone.frequency.value = 440;
  volume.gain.value = 0.1;
  tone.connect(volume).connect(outlet);
  const opened: AudioContext[] = [];
  const closing = new Map<AudioContext, Promise<void>>();
  const devices = navigator.mediaDevices;
  const originalEnumerate = devices.enumerateDevices;
  const originalGet = devices.getUserMedia;
  const requests: unknown[] = [];
  let modules = 0;
  let allocated = 0;
  let freed = 0;
  const heap = new Int8Array(512);
  const frames: Int16Array[] = [];
  const errors: string[] = [];
  const timings: number[] = [];
  let samples = 0;
  const capture = new VideoCapture({ showToast: false, audioOutputFormat: 8, ssrcAudio: 41 });
  // 旧采集器按 160 个 8 kHz 单声道样本分包，放入 WASM 堆后必须在 finally 中归还同一地址。
  capture.wasmInstance = {
    HEAP8: heap,
    _malloc: (bytes: number) => {
      if (bytes !== 320 || allocated !== freed) errors.push('内存申请大小或顺序变化');
      allocated++;
      return 64;
    },
    _free: (pointer: number) => {
      if (pointer !== 64) errors.push('归还地址不符');
      freed++;
    },
    _EncodePcm: (pointer: number, bytes: number, ssrc: number, format: number) => {
      if (pointer !== 64 || bytes !== 320 || ssrc !== 41 || format !== 8) errors.push('编码参数变化');
      frames.push(new Int16Array(heap.buffer, pointer, bytes / 2).slice());
    },
  };
  devices.enumerateDevices = async () => [{ kind: 'audioinput', deviceId: 'sine' } as MediaDeviceInfo];
  devices.getUserMedia = async (args) => {
    requests.push(args);
    return outlet.stream;
  };
  // 观察录音器每个上下文的实际关闭承诺。不同采样率可能触发一次原有的上下文重建。
  window.AudioContext = new Proxy(Native, {
    construct(target, args) {
      const context = Reflect.construct(target, args) as AudioContext;
      opened.push(context);
      const close = context.close.bind(context);
      context.close = () => {
        const pending = close();
        closing.set(context, pending);
        return pending;
      };
      if (context.audioWorklet) {
        const load = context.audioWorklet.addModule.bind(context.audioWorklet);
        context.audioWorklet.addModule = (url, options) => {
          modules++;
          return fallback ? Promise.reject(new Error('模拟不支持 AudioWorklet')) : load(url, options);
        };
      }
      return context;
    },
  });
  try {
    const started = performance.now();
    await source.resume();
    tone.start();
    const switched = await capture.switchMicrophone('sine');
    const recorder = capture.recorder;
    if (!switched || !recorder) throw new Error('合成麦克风切换失败');
    // 外部接管组观察 onProcess 次序。内部组禁止包裹回调，否则会改变被测的紧凑存储路径。
    if (!internal) {
      const process = recorder.onProcess;
      recorder.onProcess = function (chunks, power, duration, rate, index) {
        const block = chunks[0]!;
        samples += block.length;
        if (index !== timings.length || chunks.length !== 1) errors.push('回调块次序变化');
        if (rate !== 8000 || Math.round((samples / rate) * 1000) !== duration) errors.push('时长或采样率变化');
        if (!Number.isFinite(power) || power < 0 || power > 100) errors.push('音量越界');
        timings.push(performance.now() - started);
        process.call(this, chunks, power, duration, rate, index);
      };
    }
    // 内部组覆盖两个完整的存储区和末尾不足整帧的样本。外部组保留原来四次回调与非零输入条件。
    while (
      (internal ? frames.length < 210 : timings.length < 4) ||
      !frames.some((frame) => frame.some((value) => value !== 0))
    ) {
      if (performance.now() - started > 10000)
        throw new Error(
          '未收到合成上行 ' + JSON.stringify({ modules, frames: frames.length, status: recorder.status }),
        );
      if (recorder.audioContext?.state === 'suspended') await recorder.audioContext.resume();
      await new Promise((done) => setTimeout(done, 10));
    }
    const worklet = recorder.usingWorklet;
    const port = recorder.captureNode?.port;
    const node = recorder.scriptProcessor;
    const contextRate = recorder.audioContext?.sampleRate;
    const dtmf = [capture.send_dtmf('!'), capture.send_dtmf('x'), capture.send_dtmf('2')];
    const delivered = frames.length;
    const before = timings.length;
    await capture.stop();
    await Promise.all(closing.values());
    await new Promise((done) => setTimeout(done, 150));
    // 保留原录音接口可导出的全部字节，包含不足 20 ms 的尾部。编码器只能收到完整的 160 样本块。
    const compact = typeof Object.getOwnPropertyDescriptor(recorder, 'pcmBuffer')?.get === 'function';
    const recorded = recorder.getRecordData();
    if (!recorded) throw new Error('停流后录音读取为空');
    // 导出后再主动读取原数组，逐包核对展开边界和全部尾部。仅写入长度与差异数，不在报告里保留声音。
    const sizes = new Set<number>();
    let mismatch = 0;
    if (internal) {
      for (const packet of recorder.pcmBuffer) {
        sizes.add(packet.length);
        for (let i = 0; i < packet.length; i++) if (recorded[samples + i] !== packet[i]) mismatch++;
        samples += packet.length;
      }
    }
    for (let i = 0; i < delivered * 160; i++) {
      if (recorded[i] !== frames[Math.floor(i / 160)]![i % 160]) mismatch++;
    }
    return {
      fallback,
      worklet,
      contextRate,
      modules,
      requests,
      allocated,
      freed,
      delivered,
      compact,
      sizes: [...sizes],
      samples,
      recorded: recorded.length,
      mismatch,
      errors,
      dtmf,
      timings,
      contexts: opened.length,
      closed: opened.filter((item) => item.state === 'closed').length,
      lateFrames: frames.length - delivered,
      lateCallbacks: timings.length - before,
      attached: !!capture.recorder || !!capture.mediaStream,
      handler: !!port?.onmessage || !!node?.onaudioprocess,
      track: track.readyState,
      afterStopDtmf: capture.send_dtmf('2'),
    };
  } finally {
    window.AudioContext = Native;
    devices.enumerateDevices = originalEnumerate;
    devices.getUserMedia = originalGet;
    await capture.stop();
    for (const context of opened) {
      const pending = closing.get(context);
      if (pending) await pending;
      else if (context.state !== 'closed') await context.close();
    }
    tone.stop();
    tone.disconnect();
    volume.disconnect();
    track.stop();
    await source.close();
  }
}
