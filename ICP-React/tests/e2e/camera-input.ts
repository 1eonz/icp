/**
 * 摄像头上行原模块回归。以画布生成真实视频轨道，观察 VideoCapture 从 init 到 stop 的资源交接。
 * 不访问物理设备，不连接业务服务器，不保存像素、RTP 正文或设备属性，只核对计数和原 RTP 头。
 */
import type { CameraProbeWindow } from './camera-probe';

type Path = 'hard' | 'soft' | 'canvas';
type Hold = 'normal' | 'probe' | 'configure' | 'play' | 'loader' | 'interrupt';
type Capture = {
  init: (constraints: object) => Promise<boolean>;
  processVideoStream: () => Promise<void>;
  processVideoStreamByCanvas: () => Promise<void>;
  stop: () => Promise<void>;
  mediaStream: MediaStream | null;
  silentVideoTimerId: number | null;
  fallbackTimerId: number | null;
  fallbackVideoEl: HTMLVideoElement | null;
  fallbackCanvas: HTMLCanvasElement | null;
  inputVideoStream: ReadableStream | null;
  wasmInstance: EncoderWasm | null;
  videoElement: HTMLVideoElement | null;
};
type EncoderWasm = {
  HEAP8: Int8Array;
  _malloc: (bytes: number) => number;
  _free: (address: number) => void;
  _InitEncoder: (pointer: number, width: number, height: number, fps: number) => number;
  _YUVToRTP: (pointer: number, length: number, ssrc: number) => void;
  addFunction: (fn: unknown, signature: string) => number;
  removeFunction: (pointer: number) => void;
};
type CaptureModule = {
  VideoCapture: new (options: object) => Capture;
  loadWasm: () => Promise<EncoderWasm>;
};

/**
 * 只在 Playwright 隔离页面执行。保持原 H.264、YUV 和无轨道处理器时的画布路径。
 * 先让设备完成真实的异步工作，再扣住其返回值。挂断并记录现场后才放行，防止漏掉迟到的二次创建。
 */
export async function exerciseCamera({ url, rounds, guarded }: { url: string; rounds: number; guarded: boolean }) {
  const { VideoCapture, loadWasm } = (await import(url)) as CaptureModule;
  const wasm = await loadWasm();
  const nativeProbe = (window as unknown as CameraProbeWindow).nativeCamera;
  if (nativeProbe) nativeProbe.privateVisible = '_RetireCameraEncoder' in wasm || '_CameraAllocatedBytes' in wasm;
  const root = window as unknown as {
    MSP_GLOBAL_WASM_INSTANCE?: EncoderWasm;
    MSP_GLOBAL_WASM_INSTANCE_PROMISE?: Promise<EncoderWasm>;
    cameraRefs?: WeakRef<Capture>[];
  };
  const previousPromise = root.MSP_GLOBAL_WASM_INSTANCE_PROMISE;
  const refs: WeakRef<Capture>[] = [];
  root.cameraRefs = refs;
  const previous = root.MSP_GLOBAL_WASM_INSTANCE;
  root.MSP_GLOBAL_WASM_INSTANCE = wasm;
  const canProcess = typeof Reflect.get(window, 'MediaStreamTrackProcessor') === 'function';
  const native = window.VideoEncoder;
  const play = HTMLMediaElement.prototype.play;
  const get = navigator.mediaDevices.getUserMedia;
  const add = wasm.addFunction;
  const remove = wasm.removeFunction;
  const allocate = wasm._malloc;
  const free = wasm._free;
  const init = wasm._InitEncoder;
  const yuv = wasm._YUVToRTP;
  const nativeCanvas = window.OffscreenCanvas;
  const heapBefore = wasm.HEAP8.byteLength;
  const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
  const width = 320,
    height = 180,
    ssrc = 578901;
  /** 观察同一实例。失败时先存指标，再由夹具兜底，不能把测试方的清理算成 SDK 回收。 */
  async function run(mode: Path, hold: Hold) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const source = canvas.captureStream(25);
    const track = source.getVideoTracks()[0]!;
    let pictures = 0;
    const draw = () => {
      ctx.fillStyle = '#124456';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#23af83';
      ctx.fillRect(pictures++ % 200, 20, 80, 100);
    };
    draw();
    const interval = window.setInterval(draw, 40);
    const instances: VideoEncoder[] = [];
    const slots = new Set<number>();
    const buffers = new Set<number>();
    const surfaces: OffscreenCanvas[] = [];
    const preview = document.createElement('div');
    document.body.appendChild(preview);
    let allocations = 0,
      frees = 0,
      encoded = 0,
      initialized = 0;
    let compared = 0;
    let different = 0;
    let inStop: Promise<void> | undefined;
    // 不保存画面。只核对 I420 尺寸和堆地址，归还后出现的重复 free 也会单独计错。
    wasm._malloc = function (bytes) {
      const pointer = allocate.call(this, bytes);
      if (!pointer || buffers.has(pointer) || bytes !== width * height * 1.5) unexpected++;
      buffers.add(pointer);
      allocations++;
      return pointer;
    };
    wasm._free = function (pointer) {
      if (!buffers.delete(pointer)) unexpected++;
      frees++;
      free.call(this, pointer);
    };
    wasm._InitEncoder = function (pointer, w, h, fps) {
      if (!slots.has(pointer) || w !== width || h !== height || fps !== 25) unexpected++;
      initialized++;
      return init.call(this, pointer, w, h, fps);
    };
    wasm._YUVToRTP = function (pointer, bytes, id) {
      if (!buffers.has(pointer) || bytes !== width * height * 1.5 || id !== ssrc) unexpected++;
      encoded++;
      yuv.call(this, pointer, bytes, id);
    };
    if (mode === 'soft')
      window.OffscreenCanvas = new Proxy(nativeCanvas, {
        construct(target, args) {
          const surface = Reflect.construct(target, args) as OffscreenCanvas;
          // 同一 VideoFrame 额外绘到一张全新的画布，对照复用前后的每个 RGBA 字节。
          // 参考画布绕过代理，测试开销不计作播放器的分配，也不能拿此用例估算帧率。
          const context = surface.getContext('2d')!;
          const drawFrame = context.drawImage.bind(context);
          context.drawImage = ((frame: VideoFrame, x: number, y: number) => {
            drawFrame(frame, x, y);
            const reference = new nativeCanvas(width, height);
            const target = reference.getContext('2d')!;
            target.drawImage(frame, x, y);
            const expected = target.getImageData(0, 0, width, height).data;
            const actual = context.getImageData(0, 0, width, height).data;
            if (actual.some((value, index) => value !== expected[index])) different++;
            compared++;
            reference.width = reference.height = 0;
          }) as typeof context.drawImage;
          surfaces.push(surface);
          return surface;
        },
      });
    let configured = 0,
      closed = 0,
      calls = 0,
      unexpected = 0,
      probes = 0;
    let added = 0,
      removed = 0,
      packets = 0,
      markers = 0,
      invalid = 0,
      late = 0;
    let waiting = false,
      stopped = false,
      returned = false;
    let release!: () => void;
    const gate = new Promise<void>((ready) => {
      release = ready;
    });
    /** 只等待选定的一步，真实原生探测与播放成功后再暂缓交付。 */
    const pause = async <T>(result: T) => {
      waiting = true;
      await gate;
      return result;
    };
    navigator.mediaDevices.getUserMedia = async (query) => {
      calls++;
      if (!query?.video || query.audio) unexpected++;
      return source;
    };
    wasm.addFunction = function (fn, signature) {
      const pointer = add.call(this, fn, signature);
      if (signature !== 'vii' || slots.has(pointer)) unexpected++;
      slots.add(pointer);
      added++;
      return pointer;
    };
    wasm.removeFunction = function (pointer) {
      if (!slots.delete(pointer)) unexpected++;
      removed++;
      // 记录在调用旧 removeFunction 之前，确认原生注销已先于可能重复分配的函数表编号。
      nativeProbe?.events.push({ kind: 'remove', pointer, result: 0 });
      return remove.call(this, pointer);
    };
    // 只观察实际构造的原生编码器。关闭以浏览器实例 state 和显式调用双重核对，防止垃圾回收掩盖问题。
    if (native && mode === 'hard') {
      window.VideoEncoder = new Proxy(native, {
        construct(target, args) {
          const item = Reflect.construct(target, args) as VideoEncoder;
          const configure = item.configure.bind(item);
          const close = item.close.bind(item);
          item.configure = (config) => {
            configured++;
            configure(config);
          };
          item.close = () => {
            closed++;
            close();
          };
          instances.push(item);
          return item;
        },
        get(target, key) {
          if (key !== 'isConfigSupported') return Reflect.get(target, key);
          return async (config: VideoEncoderConfig) => {
            const index = ++probes;
            const result = await native.isConfigSupported(config);
            return (index === 1 && hold === 'probe') || (index === 2 && hold === 'configure') ? pause(result) : result;
          };
        },
      });
    }
    if (hold === 'play')
      HTMLMediaElement.prototype.play = function () {
        return play.call(this).then(() => pause(undefined));
      };
    const capture = new VideoCapture({
      preview: true,
      previewElement: preview,
      audioOutputFormat: 0,
      ssrcVideo: ssrc,
      dataFormat: mode === 'hard' ? 'H264' : 'YUV',
      showToast: false,
      onError: () => {
        unexpected++;
      },
      onData(data: ArrayBuffer | Uint8Array) {
        const packet = ArrayBuffer.isView(data)
          ? new DataView(data.buffer, data.byteOffset, data.byteLength)
          : new DataView(data);
        if (stopped) late++;
        if (
          packet.byteLength <= 12 ||
          packet.getUint8(0) !== 128 ||
          (packet.getUint8(1) & 127) !== 102 ||
          packet.getUint32(8) !== ssrc
        )
          invalid++;
        else if (packet.getUint8(1) & 128) markers++;
        packets++;
        // 在上级第一包里同步挂断，当前帧后续分片和已经排队的输出都属于旧会话。
        if (hold === 'interrupt' && !stopped) {
          stopped = true;
          inStop = capture.stop();
          waiting = true;
        }
      },
    });
    try {
      refs.push(new WeakRef(capture));
      if (!(await capture.init({ video: true, audio: false, videoConstraints: { width, height, frameRate: 25 } })))
        throw new Error('本地摄像头初始化失败');
      const visible = capture.videoElement;
      // 调用已经登记基础回调，第二次加载暂缓返回，模拟设备正常但转换器仍未就绪。
      if (hold === 'loader') {
        delete root.MSP_GLOBAL_WASM_INSTANCE;
        capture.wasmInstance = null;
        root.MSP_GLOBAL_WASM_INSTANCE_PROMISE = gate.then(() => wasm);
      }
      const result = mode === 'canvas' ? capture.processVideoStreamByCanvas() : capture.processVideoStream();
      result.then(
        () => {
          returned = true;
        },
        () => {
          returned = true;
          unexpected++;
        },
      );
      if (hold === 'loader') {
        await sleep(65);
        waiting = true;
        if (returned || added !== 1) unexpected++;
      }
      const deadline = performance.now() + 6000;
      while ((hold === 'normal' ? markers < 3 : !waiting) && performance.now() < deadline) await sleep(20);
      const before = { waiting, packets, markers, instances: instances.length, probes, configured, added };
      const fallback = capture.fallbackVideoEl;
      const pixels = capture.fallbackCanvas;
      stopped = true;
      const readable = capture.inputVideoStream;
      await (inStop ?? capture.stop());
      const atStop = { closed, removed, timer: capture.fallbackTimerId !== null, ended: track.readyState === 'ended' };
      // 重复挂断不应重复归还函数编号，也不应重装旧计时器。
      await capture.stop();
      release();
      await sleep(280);
      return {
        mode,
        hold,
        before,
        atStop,
        returned,
        configured,
        closed,
        probes,
        created: instances.length,
        active: instances.filter((item) => item.state !== 'closed').length,
        added,
        removed,
        slots: slots.size,
        timer: capture.fallbackTimerId !== null,
        hiddenVideo: !!fallback?.isConnected,
        attached: !!fallback?.srcObject,
        canvasPixels: pixels ? pixels.width * pixels.height : 0,
        locked: readable?.locked ?? false,
        previewAttached: !!visible?.srcObject,
        previewLeft: !!visible?.isConnected,
        allocations,
        frees,
        encoded,
        initialized,
        compared,
        different,
        surfaces: surfaces.length,
        surfacePixels: surfaces.reduce((total, item) => total + item.width * item.height, 0),
        calls,
        packets,
        markers,
        invalid,
        late,
        unexpected,
      };
    } finally {
      stopped = true;
      release();
      root.MSP_GLOBAL_WASM_INSTANCE = wasm;
      root.MSP_GLOBAL_WASM_INSTANCE_PROMISE = previousPromise;
      clearInterval(interval);
      if (!returned || capture.fallbackTimerId !== null || track.readyState !== 'ended') await capture.stop();
      if (track.readyState !== 'ended') track.stop();
      for (const encoder of instances) if (encoder.state !== 'closed') encoder.close();
      for (const pointer of slots) remove.call(wasm, pointer);
      preview.remove();
      canvas.width = canvas.height = 0;
      wasm._malloc = allocate;
      wasm._free = free;
      wasm._YUVToRTP = yuv;
      wasm._InitEncoder = init;
      window.OffscreenCanvas = nativeCanvas;
      HTMLMediaElement.prototype.play = play;
      if (native) window.VideoEncoder = native;
      navigator.mediaDevices.getUserMedia = get;
      wasm.addFunction = add;
      wasm.removeFunction = remove;
    }
  }
  const rows = [];
  try {
    for (let index = 0; index < rounds; index++) {
      if (canProcess && native) {
        rows.push(await run('hard', 'normal'));
        rows.push(await run('hard', 'probe'));
        rows.push(await run('hard', 'configure'));
        if (guarded) rows.push(await run('hard', 'interrupt'));
      }
      if (canProcess) {
        rows.push(await run('soft', 'normal'));
        if (guarded) {
          rows.push(await run('soft', 'loader'));
          rows.push(await run('soft', 'interrupt'));
        }
      }
      rows.push(await run('canvas', 'normal'));
      rows.push(await run('canvas', 'play'));
      if (guarded) {
        rows.push(await run('canvas', 'loader'));
        rows.push(await run('canvas', 'interrupt'));
      }
    }
  } finally {
    root.MSP_GLOBAL_WASM_INSTANCE = previous;
  }
  return { canProcess, canEncode: !!native, width, height, heapBefore, heapAfter: wasm.HEAP8.byteLength, rows };
}

/**
 * 在同一个 VideoCapture 上连续重开。第一代卡在播放成功后的 Promise，第二代开始输出后才放回它。
 * 随后再正常重开，检查可写流已关闭时新一代仍能送出帧，且原本的预览父节点保留。
 */
export async function reopenCamera(url: string) {
  const { VideoCapture, loadWasm } = (await import(url)) as CaptureModule;
  await loadWasm();
  const media = navigator.mediaDevices;
  const get = media.getUserMedia;
  const original = HTMLMediaElement.prototype.play;
  const canProcess = typeof Reflect.get(window, 'MediaStreamTrackProcessor') === 'function';
  const host = document.createElement('div');
  document.body.appendChild(host);
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 180;
  const paint = canvas.getContext('2d')!;
  let n = 0;
  const timer = setInterval(() => {
    paint.fillStyle = n++ % 2 ? '#143562' : '#339999';
    paint.fillRect(0, 0, 320, 180);
  }, 40);
  const sources: MediaStreamTrack[] = [];
  let waiting = false;
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  media.getUserMedia = async () => {
    const stream = canvas.captureStream(25);
    sources.push(stream.getVideoTracks()[0]!);
    return stream;
  };
  HTMLMediaElement.prototype.play = async function () {
    await original.call(this);
    waiting = true;
    await wait;
  };
  const rows = [];
  let errors = 0;
  let markers = 0;
  let packets = 0;
  let late = 0;
  let active = true;
  const capture = new VideoCapture({
    preview: true,
    previewElement: host,
    dataFormat: 'YUV',
    ssrcVideo: 9235,
    silentConfig: { enable: true, video: { fps: 10 } },
    showToast: false,
    onError: () => errors++,
    onData(data: Uint8Array | ArrayBuffer) {
      const bytes = ArrayBuffer.isView(data) ? data : new Uint8Array(data);
      if (!active) late++;
      packets++;
      if (bytes[1]! & 128) markers++;
    },
  });
  /** 最长等待六秒，只等待观测条件，不能人为补发一帧或替上级结束管道。 */
  async function until(done: () => boolean) {
    const deadline = performance.now() + 6000;
    while (!done() && performance.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
    if (!done()) throw new Error('同一采集器重开超时');
  }
  /** 原有采集入口可反复调用，第二次起必须重建已关闭的可写端。 */
  async function open() {
    if (
      !(await capture.init({
        video: true,
        audio: false,
        silentVideo: true,
        videoConstraints: { width: 320, height: 180, frameRate: 25 },
      }))
    )
      throw new Error('同一采集器再次初始化失败');
  }
  try {
    await open();
    const pending = capture.processVideoStreamByCanvas();
    await until(() => waiting);
    const old = capture.fallbackVideoEl;
    await capture.stop();
    HTMLMediaElement.prototype.play = original;
    for (const mode of canProcess ? ['canvas', 'soft', 'soft'] : ['canvas', 'canvas']) {
      const first = markers;
      await open();
      const result = mode === 'soft' ? capture.processVideoStream() : capture.processVideoStreamByCanvas();
      await until(() => markers >= first + 2);
      const playing = capture.fallbackVideoEl;
      const loop = capture.fallbackTimerId;
      release();
      await pending;
      await until(() => markers >= first + 4);
      const stable = playing === capture.fallbackVideoEl && loop === capture.fallbackTimerId;
      active = false;
      await capture.stop();
      await result;
      await new Promise((resolve) => setTimeout(resolve, 150));
      rows.push({
        mode,
        stable,
        markers: markers - first,
        ended: sources.every((track) => track.readyState === 'ended'),
        preview: host.childElementCount,
        timer: capture.fallbackTimerId,
        attached: !!playing?.srcObject,
      });
      active = true;
    }
    // Firefox 主动停止合成轨道后不再分发其 ended。两款浏览器统一从 MediaStream 移除轨道，
    // 再补发对应 removetrack 事件，不把主动停轨后的浏览器差异当成摄像头真的掉线。
    await open();
    await capture.processVideoStreamByCanvas();
    const disconnected = sources.at(-1)!;
    const stream = capture.mediaStream!;
    stream.removeTrack(disconnected);
    disconnected.stop();
    stream.dispatchEvent(new MediaStreamTrackEvent('removetrack', { track: disconnected }));
    const start = markers;
    await until(() => capture.silentVideoTimerId !== null && markers >= start + 2);
    const silent = capture.silentVideoTimerId !== null && capture.fallbackTimerId === null;
    active = false;
    await capture.stop();
    await new Promise((resolve) => setTimeout(resolve, 220));
    return {
      silent,
      silentReleased: capture.silentVideoTimerId === null,
      rows,
      late,
      packets,
      errors,
      oldAttached: !!old?.srcObject,
      retained: host.isConnected,
      opens: sources.length,
    };
  } finally {
    release();
    clearInterval(timer);
    await capture.stop();
    for (const track of sources) track.stop();
    canvas.width = canvas.height = 0;
    host.remove();
    HTMLMediaElement.prototype.play = original;
    media.getUserMedia = get;
  }
}
