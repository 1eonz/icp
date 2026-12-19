/**
 * 在隔离页复现旧点呼停止后 2045 复用同一采集器。传入两批容易区分的合成样本，
 * 观察第一代不足一包的尾部会不会拼入新一代首包。只看测试编码器的内存，不使用设备和网络。
 */
type Recorder = {
  status: string;
  onProcess: (data: Int16Array[], power: number, duration: number, rate: number, index: number) => void;
  audioContext: AudioContext;
  captureNode?: AudioWorkletNode | null;
};
type Microphone = {
  mediaStream: MediaStream | null;
  wasmInstance: unknown;
  recorder: Recorder | null;
  processAudioStream: () => Promise<void>;
  stop: () => Promise<void>;
};
type Module = { VideoCapture: new (options: object) => Microphone };

/** 同一 VideoCapture 在两次完整停止之间重复建录音器。首包按标志位计数，避免保存或回传声音正文。 */
export async function exerciseMicResume(path: string) {
  const { VideoCapture } = (await import(path)) as Module;
  const source = new AudioContext();
  const device = new VideoCapture({ showToast: false, audioSourceType: 'mic', audioOutputFormat: 8, ssrcAudio: 51 });
  const heap = new Int8Array(512);
  const samples: Int16Array[] = [];
  const tracks: MediaStreamTrack[] = [];
  const closing: Promise<void>[] = [];
  let allocations = 0;
  let released = 0;
  device.wasmInstance = {
    HEAP8: heap,
    _malloc(length: number) {
      if (length !== 320) throw new Error('麦克风包长不符');
      allocations++;
      return 32;
    },
    _free(ptr: number) {
      if (ptr !== 32) throw new Error('没有归还原申请地址');
      released++;
    },
    _EncodePcm(ptr: number, length: number, ssrc: number, format: number) {
      if (ssrc !== 51 || format !== 8) throw new Error('编码参数与申请不符');
      samples.push(new Int16Array(heap.buffer, ptr, length / 2).slice());
    },
  };

  /** 暂停音频上下文使浏览器不产生额外的采样块。直接调用原录音器的量化完成入口，仍由原逻辑分包。 */
  async function begin() {
    const stream = source.createMediaStreamDestination().stream;
    tracks.push(...stream.getTracks());
    device.mediaStream = stream;
    await device.processAudioStream();
    // 录音器在 open 第一次等待 Worklet 模块前就已创建。禁止本测试自行向 onProcess 送入声卡静音，
    // 否则在较慢机器上，被观察的第一包可能已在读取前被真实音频回调消耗。
    const pending = device.recorder?.audioContext;
    if (pending && pending.state !== 'closed') await pending.suspend();
    const end = performance.now() + 8000;
    while (device.recorder?.status !== 'recording') {
      if (performance.now() > end) throw new Error('合成录音器未能进入录音态');
      await new Promise((done) => setTimeout(done, 10));
    }
    const recorder = device.recorder;
    // stop 会安排原生 close，但 Firefox 在 Promise 完成前仍可显示 suspended。
    // 只登记这次调用并等待完成，避免测试清理再次关闭同一上下文，也不能替 SDK 补做关闭。
    const context = recorder.audioContext;
    const close = context.close.bind(context);
    context.close = () => {
      const pending = close();
      closing.push(pending);
      return pending;
    };
    await recorder.audioContext.suspend();
    return recorder;
  }

  try {
    const first = await begin();
    // 第一代输入为一个完整包与 159 个标记。完整包应该立即编码，尾部只属于本次采集。
    first.onProcess([new Int16Array(319).fill(2718)], 1, 40, 8000, 0);
    await device.stop();
    const firstCount = samples.length;
    const next = await begin();
    const start = samples.length;
    next.onProcess([new Int16Array(160).fill(-3141)], 1, 20, 8000, 0);
    await device.stop();
    await Promise.all(closing);
    const fresh = samples.slice(start);
    return {
      allocations,
      released,
      separate: first !== next,
      closes: closing.length,
      ended: tracks.every((track) => track.readyState === 'ended'),
      firstCount,
      packets: fresh.length,
      oldSamples: fresh.reduce((count, chunk) => count + chunk.filter((value) => value === 2718).length, 0),
      newSamples: fresh.reduce((count, chunk) => count + chunk.filter((value) => value === -3141).length, 0),
    };
  } finally {
    await device.stop();
    await Promise.allSettled(closing);
    for (const track of tracks) track.stop();
    await source.close();
  }
}
