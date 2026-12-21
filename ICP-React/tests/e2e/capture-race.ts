/**
 * 免插件上行采集的本地复现。通过原播放器导出的 VideoCapture 进入录音、换源和停流处理。
 * 音轨来自内存中的 MediaStreamDestination，无声、无硬件请求。WASM 边界只统计申请、编码和释放次数。
 */
type Recorder = {
  audioContext: AudioContext | null;
  sendWavScriptNode: ScriptProcessorNode | null;
  processAndSendPcmFloat32: (audio: AudioBuffer) => void;
  close: () => void;
};
type Capture = {
  wasmInstance: unknown;
  mediaStream: MediaStream | null;
  recorder: Recorder | null;
  silentAudioRecorder: Recorder | null;
  silentAudioTimerId: number | null;
  _bindMediaTrackGuard: (stream: MediaStream) => void;
  init: (constraints: object) => Promise<boolean>;
  switchMicrophone: (deviceId: string) => Promise<boolean>;
  processAudioStream: () => Promise<void>;
  stopSilentAudio: (reason: string) => void;
  startSilentAudio: (reason: string) => void;
  stop: () => Promise<void>;
};
type PlayerModule = { VideoCapture: new (options: object) => Capture };

/** 关闭时刻由明确的调用边界控制。先保存观测结果，再回收原版在晚到回调中重新创建的所有本地对象。 */
export async function exerciseCapture({ path, integrated }: { path: string; integrated: boolean }) {
  const { VideoCapture } = (await import(path)) as PlayerModule;
  const Native = window.AudioContext;
  const source = new Native({ sampleRate: 8000 });
  const contexts: AudioContext[] = [];
  const closing = new Map<AudioContext, Promise<void>>();
  const streams: MediaStream[] = [];
  const owners: Capture[] = [];
  const originalFetch = window.fetch;
  const devices = navigator.mediaDevices;
  const originalGet = devices.getUserMedia;
  const originalEnumerate = devices.enumerateDevices;
  let requests = 0;
  let allocations = 0;
  let freed = 0;
  let encoded = 0;
  let nonZero = 0;
  let moduleGate: (() => Promise<void>) | undefined;
  // 禁用意外设备调用，令任何新增真实设备依赖立即暴露。只替换本次测试页上的入口。
  const deny = async () => {
    requests++;
    throw new Error('合成测试禁止打开硬件');
  };
  devices.getUserMedia = deny;
  devices.enumerateDevices = deny;
  window.AudioContext = new Proxy(Native, {
    construct(target, args) {
      const context = Reflect.construct(target, args) as AudioContext;
      contexts.push(context);
      // Gecko 的 close 返回时 state 可能还没有变成 closed，保留浏览器实际返回的异步结果避免兜底重复关闭。
      const close = context.close.bind(context);
      context.close = () => {
        const completed = close();
        closing.set(context, completed);
        return completed;
      };
      if (moduleGate && context.audioWorklet) {
        const gate = moduleGate;
        context.audioWorklet.addModule = () => gate();
      }
      return context;
    },
  });
  /** 只为静默分支提供固定一帧内存。不得真实编码、外发数据或复用上一轮的计数判断。 */
  function owner(audio: object = { type: 'silence' }) {
    const capture = new VideoCapture({
      audioOutputFormat: 0,
      showToast: false,
      silentConfig: { enable: true, audio },
    });
    owners.push(capture);
    const heap = new Int8Array(1024);
    capture.wasmInstance = {
      HEAP8: heap,
      _malloc: (size: number) => {
        if (size !== 320) throw new Error('上行音频块不是 160 个采样');
        allocations++;
        return 64;
      },
      _free: () => freed++,
      _EncodePcm: () => {
        encoded++;
        if (heap.subarray(64, 384).some((byte) => byte !== 0)) nonZero++;
      },
    };
    return capture;
  }
  /** 每一代从同一个空输出节点工厂取独立的流。停止其中一路不能改变另一路的轨道状态。 */
  function stream() {
    const result = source.createMediaStreamDestination().stream;
    streams.push(result);
    return result;
  }
  /** 等待明确的浏览器或模拟事件，不以某个固定延时断言操作已发生。 */
  async function until(done: () => boolean, label: string) {
    const end = performance.now() + 5000;
    while (!done()) {
      if (performance.now() >= end) throw new Error('等待超时 ' + label);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }
  /** 仅放行当前消息之后的 Promise 链，不触发下一次 300 ms 的广播循环。 */
  const settle = () => new Promise<void>((done) => setTimeout(done, 0));

  /** 真实丢失时应切到静默音。挂断后重放已进入事件队列的 ended，不能再申请内存或开始保活。 */
  async function lateTrack() {
    const capture = owner();
    const audio = stream();
    capture.mediaStream = audio;
    const track = audio.getAudioTracks()[0]!;
    // Firefox 不一定把人为 dispatch 的 ended 交给已 stop 的原生轨道。保留注册时的函数，
    // 精确模拟浏览器已取走回调、此后才挂断的顺序，同时检查原监听有没有被删除。
    let queued: EventListener | undefined;
    let listeners = 0;
    track.addEventListener = new Proxy(track.addEventListener, {
      apply(original, receiver, args) {
        if (args[0] === 'ended') {
          queued = args[1];
          listeners++;
        }
        return Reflect.apply(original, receiver, args);
      },
    });
    track.removeEventListener = new Proxy(track.removeEventListener, {
      apply(original, receiver, args) {
        if (args[0] === 'ended' && args[1] === queued) listeners--;
        return Reflect.apply(original, receiver, args);
      },
    });
    capture._bindMediaTrackGuard(audio);
    capture._bindMediaTrackGuard(audio);
    if (!queued || listeners !== 1) throw new Error('同一合成轨道没有唯一 ended 监听');
    track.stop();
    queued.call(track, new Event('ended'));
    const started = capture.silentAudioTimerId !== null;
    await capture.stop();
    const before = { allocations, encoded };
    queued.call(track, new Event('ended'));
    const result = {
      started,
      listeners,
      restarted: capture.silentAudioTimerId !== null,
      lateAllocations: allocations - before.allocations,
      lateEncoded: encoded - before.encoded,
    };
    capture.stopSilentAudio('test-cleanup');
    return result;
  }

  /** 在 addModule 等待中挂断，然后让它成功或拒绝。两者都不应再进入旧 ScriptProcessor 降级分支。 */
  async function lateWorklet(reject: boolean) {
    const capture = owner();
    capture.mediaStream = stream();
    let resume: (() => void) | undefined;
    moduleGate = () =>
      new Promise<void>((ok, fail) => {
        resume = reject ? () => fail(new Error('合成模块延后拒绝')) : ok;
      });
    await capture.processAudioStream();
    await until(() => !!resume, 'AudioWorklet 请求');
    const recorder = capture.recorder!;
    await capture.stop();
    const before = contexts.length;
    resume!();
    await settle();
    moduleGate = undefined;
    const result = {
      reject,
      createdAfterStop: contexts.length - before,
      hasContext: !!recorder.audioContext,
      stopped: !capture.recorder,
    };
    if (recorder.audioContext) recorder.close();
    return result;
  }

  /** 已关闭的 WAV 获取失败时，旧回调可能把刚刚重开的新文件源关掉，再创建静默计时器。 */
  async function lateWave() {
    const capture = owner({ type: 'file', content: 'memory-wave' });
    let fail: (() => void) | undefined;
    // 页面还会异步获取本机工作台资源。只挂起固定的合成文件，不能将无关请求误判为第一批 WAV。
    window.fetch = (url, init) => {
      if (url !== 'memory-wave') return originalFetch.call(window, url, init);
      return new Promise<Response>((_, reject) => {
        fail ??= () => reject(new Error('合成文件延后拒绝'));
      });
    };
    capture.startSilentAudio('no-device');
    await until(() => !!fail, '旧 WAV 请求');
    const old = capture.silentAudioRecorder!;
    const buffer = source.createBuffer(1, 8000, 8000);
    old.processAndSendPcmFloat32(buffer);
    const node = old.sendWavScriptNode!;
    capture.stopSilentAudio('stopped');
    capture.startSilentAudio('no-device');
    const current = capture.silentAudioRecorder!;
    if (!current || old === current) throw new Error('未能重建合成文件源');
    fail!();
    await settle();
    const result = {
      sameRecorder: capture.silentAudioRecorder === current,
      oldNode: !!old.sendWavScriptNode,
      oldHandler: !!node.onaudioprocess,
      fallback: capture.silentAudioTimerId !== null,
    };
    node.onaudioprocess = null;
    node.disconnect();
    capture.stopSilentAudio('test-cleanup');
    window.fetch = originalFetch;
    return result;
  }

  /** 构造一秒的单声道 PCM WAV，让浏览器真实解码并循环。另一路主动拒绝，验证仍会回到零音保活。 */
  async function waveSource(failure: boolean) {
    const capture = owner({ type: 'file', content: 'memory-source' });
    const headerBytes = 44;
    const bytes = new Uint8Array(headerBytes + 8000 * 2);
    const fields = new DataView(bytes.buffer);
    bytes.set(new TextEncoder().encode('RIFF'), 0);
    bytes.set(new TextEncoder().encode('WAVEfmt '), 8);
    bytes.set(new TextEncoder().encode('data'), 36);
    // 线性 PCM 格式，8 kHz、单声道、16 位，小端。音量仅用于识别编码器拿到的不是全零块。
    fields.setUint32(4, bytes.length - 8, true);
    fields.setUint32(16, 16, true);
    fields.setUint16(20, 1, true);
    fields.setUint16(22, 1, true);
    fields.setUint32(24, 8000, true);
    fields.setUint32(28, 16000, true);
    fields.setUint16(32, 2, true);
    fields.setUint16(34, 16, true);
    fields.setUint32(40, bytes.length - headerBytes, true);
    for (let sample = 0; sample < 8000; sample++) {
      fields.setInt16(headerBytes + sample * 2, Math.round(2048 * Math.sin((2 * Math.PI * sample * 440) / 8000)), true);
    }
    let loads = 0;
    const before = nonZero;
    window.fetch = async (url, init) => {
      if (url !== 'memory-source') return originalFetch.call(window, url, init);
      loads++;
      if (failure) throw new Error('合成文件读取失败');
      return new Response(bytes, { headers: { 'Content-Type': 'audio/wav' } });
    };
    try {
      capture.startSilentAudio('no-device');
      if (failure) await until(() => capture.silentAudioTimerId !== null, '文件失败零音回退');
      // 一秒 WAV 对应 50 个 20 ms 的编码块。组合版使用原生 loop，超过一轮仍须有有效采样，且只读一次文件。
      else
        await until(() => (integrated ? nonZero - before > 50 : nonZero > before && loads >= 2), '真实文件处理与循环');
      const fallback = capture.silentAudioTimerId !== null;
      await capture.stop();
      const after = encoded;
      await new Promise((done) => setTimeout(done, 350));
      return { failure, fallback, loads, signal: nonZero - before, late: encoded - after };
    } finally {
      window.fetch = originalFetch;
      await capture.stop();
    }
  }

  /** 只替换本页设备接口，校验原方法真正发出的约束。合成流包含两个轨道，防止遗漏摄像头。 */
  async function lateDevice(stage: 'enumerate' | 'permission' | 'replace' | 'active') {
    const capture = owner();
    const initial = stream();
    capture.mediaStream = initial;
    capture._bindMediaTrackGuard(initial);
    const canvas = document.createElement('canvas');
    const video = canvas.captureStream(1);
    streams.push(video);
    const late = stream();
    late.addTrack(video.getVideoTracks()[0]!);
    const next = stream();
    let resumed = 0;
    let resume: (() => void) | undefined;
    const calls: string[] = [];
    // 本项只计数录音重启。真实 Worklet 和 ScriptProcessor 的上行在正常路径用例独立验证。
    capture.processAudioStream = async () => {
      resumed++;
    };
    const list = ['first', 'second'].map((deviceId) => ({ kind: 'audioinput', deviceId }) as MediaDeviceInfo);
    devices.enumerateDevices = () => {
      if (stage !== 'enumerate') return Promise.resolve(list);
      return new Promise((done) => {
        resume = () => done(list);
      });
    };
    devices.getUserMedia = (args) => {
      const audio = args?.audio as MediaTrackConstraints;
      const id = (audio.deviceId as ConstrainDOMStringParameters).exact;
      if (typeof id !== 'string' || !audio.echoCancellation || !audio.noiseSuppression || args?.video !== false)
        throw new Error('麦克风切换约束变化');
      calls.push(id);
      if (id === 'second') return Promise.resolve(next);
      if (stage === 'enumerate' || stage === 'active') return Promise.resolve(late);
      return new Promise((done) => {
        resume = () => done(late);
      });
    };
    try {
      const first = capture.switchMicrophone('first');
      if (stage !== 'active') {
        await until(() => !!resume, '模拟设备切换 ' + stage);
        if (stage === 'replace') {
          if (!(await capture.switchMicrophone('second'))) throw new Error('第二次切换失败');
        } else await capture.stop();
        resume!();
      }
      const success = await first;
      const result = {
        stage,
        success,
        calls,
        resumed,
        initialStopped: initial.getTracks().every((track) => track.readyState === 'ended'),
        attached: capture.mediaStream === late ? 'first' : capture.mediaStream === next ? 'second' : 'none',
        lateLive: late.getTracks().filter((track) => track.readyState === 'live').length,
        nextLive: next.active,
      };
      await capture.stop();
      return result;
    } finally {
      devices.getUserMedia = deny;
      devices.enumerateDevices = deny;
    }
  }

  /** 延用原方法的 300 ms 等待。轨道已结束时先让它进入 await，再挂断观察是否仍创建录音器。 */
  async function lateInput() {
    const capture = owner();
    const input = stream();
    input.getAudioTracks()[0]!.stop();
    capture.mediaStream = input;
    const starting = capture.processAudioStream();
    await capture.stop();
    const before = contexts.length;
    await starting;
    await settle();
    const result = { recreated: !!capture.recorder, contexts: contexts.length - before };
    await capture.stop();
    return result;
  }

  /** 直接走原 init 同时等待的两个 Promise，测试先到的设备在挂断和加载失败时是否有人回收。 */
  async function initialize(stage: 'device' | 'loader' | 'failure' | 'retry' | 'normal') {
    const host = window as Window & {
      MSP_GLOBAL_WASM_INSTANCE?: unknown;
      MSP_GLOBAL_WASM_INSTANCE_PROMISE?: Promise<unknown>;
    };
    const priorInstance = host.MSP_GLOBAL_WASM_INSTANCE;
    const priorPromise = host.MSP_GLOBAL_WASM_INSTANCE_PROMISE;
    const capture = owner();
    const input = stream();
    const calls: string[] = [];
    let resume!: () => void;
    let initialized = 0;
    let removed = 0;
    const wasm = {
      addFunction: () => 15,
      removeFunction: () => removed++,
      _InitEncoder: () => initialized++,
    };
    host.MSP_GLOBAL_WASM_INSTANCE = null;
    if (stage === 'loader') {
      host.MSP_GLOBAL_WASM_INSTANCE_PROMISE = new Promise((done) => {
        resume = () => done(wasm);
      });
    } else host.MSP_GLOBAL_WASM_INSTANCE_PROMISE = Promise.resolve(stage === 'failure' ? false : wasm);
    devices.getUserMedia = (args) => {
      calls.push((args?.video ? 'v' : '') + (args?.audio ? 'a' : ''));
      if (calls.length > 1 || (stage !== 'device' && stage !== 'retry')) return Promise.resolve(input);
      return new Promise((done, fail) => {
        resume = stage === 'retry' ? () => fail(new DOMException('无合成设备', 'NotFoundError')) : () => done(input);
      });
    };
    try {
      const opening = capture.init({ audio: true, video: stage === 'retry' });
      await settle();
      if (!calls.length) throw new Error('未请求合成媒体流');
      if (stage === 'loader' || stage === 'device' || stage === 'retry') await capture.stop();
      const liveBeforeResume = input.active;
      resume?.();
      const success = await opening;
      const result = {
        stage,
        success,
        calls,
        initialized,
        liveBeforeResume,
        attached: !!capture.mediaStream,
        live: input.active,
      };
      await capture.stop();
      return { ...result, removed };
    } finally {
      devices.getUserMedia = deny;
      host.MSP_GLOBAL_WASM_INSTANCE = priorInstance;
      host.MSP_GLOBAL_WASM_INSTANCE_PROMISE = priorPromise;
    }
  }
  try {
    const track = await lateTrack();
    const worklet = [await lateWorklet(false), await lateWorklet(true)];
    const wave = await lateWave();
    const files = [await waveSource(false), await waveSource(true)];
    const switches = [];
    for (const stage of ['enumerate', 'permission', 'replace', 'active'] as const)
      switches.push(await lateDevice(stage));
    const input = await lateInput();
    const openings = [];
    for (const stage of ['device', 'loader', 'failure', 'retry', 'normal'] as const)
      openings.push(await initialize(stage));
    return { track, worklet, wave, files, switches, input, openings, requests, allocations, freed };
  } finally {
    moduleGate = undefined;
    window.AudioContext = Native;
    window.fetch = originalFetch;
    devices.getUserMedia = originalGet;
    devices.enumerateDevices = originalEnumerate;
    for (const capture of owners) await capture.stop();
    for (const input of streams) for (const track of input.getTracks()) track.stop();
    for (const context of [...contexts, source]) {
      const pending = closing.get(context);
      if (pending) await pending;
      else if (context.state !== 'closed') await context.close();
    }
  }
}
