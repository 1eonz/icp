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
  switchMicrophone: (id: string) => Promise<boolean>;
  stop: () => Promise<void>;
};
type Module = { VideoCapture: new (options: object) => Microphone };

/** interrupt 在第一包编码栈内调用真实 stop，普通组仍在整批送完后停止。两组均不回传声音正文。 */
export async function exerciseMicResume({
  path,
  interrupt = false,
  replace = false,
}: {
  path: string;
  interrupt?: boolean;
  replace?: boolean;
}) {
  const { VideoCapture } = (await import(path)) as Module;
  const source = new AudioContext();
  const devices = navigator.mediaDevices;
  const enumerate = devices.enumerateDevices;
  const request = devices.getUserMedia;
  const device = new VideoCapture({ showToast: false, audioSourceType: 'mic', audioOutputFormat: 8, ssrcAudio: 51 });
  const heap = new Int8Array(512);
  const samples: Int16Array[] = [];
  const tracks: MediaStreamTrack[] = [];
  const closing: Promise<void>[] = [];
  let allocations = 0;
  let released = 0;
  let stopped: Promise<void> | undefined;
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
      // 模拟同步上行通知中挂断。测试替身仍接受后续输入，以便单独记录不应送交编码器的旧包。
      if (interrupt && samples.length === 1) stopped = device.stop();
    },
  };

  /** 暂停音频上下文使浏览器不产生额外的采样块。直接调用原录音器的量化完成入口，仍由原逻辑分包。 */
  async function begin(switchDevice = false) {
    const stream = source.createMediaStreamDestination().stream;
    tracks.push(...stream.getTracks());
    if (switchDevice) {
      // 仅替换设备边界，直接执行交付件的完整换麦路径。两次使用同一个采集器和编码器，中途不调用 stop。
      devices.enumerateDevices = async () => [{ kind: 'audioinput', deviceId: 'next' } as MediaDeviceInfo];
      devices.getUserMedia = async () => stream;
      if (!(await device.switchMicrophone('next'))) throw new Error('合成换麦失败');
    } else {
      device.mediaStream = stream;
      await device.processAudioStream();
    }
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
    // 普通组一整包，中途挂断组两整包，二者均剩 159 个样本。后者的第二包和尾部均不允许交给下一次。
    first.onProcess([new Int16Array(interrupt ? 479 : 319).fill(2718)], 1, interrupt ? 60 : 40, 8000, 0);
    if (interrupt && !stopped) throw new Error('没有在首个上行包同步挂断');
    if (!replace) await (stopped ?? device.stop());
    const firstCount = samples.length;
    const next = await begin(replace);
    const start = samples.length;
    // 重开后直接回放旧录音器已取走的回调，验证它不能认领新录音器。普通对照只检查前一轮的尾部。
    if (interrupt || replace) first.onProcess([new Int16Array(160).fill(2718)], 1, 20, 8000, 1);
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
    if (replace) {
      devices.enumerateDevices = enumerate;
      devices.getUserMedia = request;
    }
    await device.stop();
    await Promise.allSettled(closing);
    for (const track of tracks) track.stop();
    await source.close();
  }
}
