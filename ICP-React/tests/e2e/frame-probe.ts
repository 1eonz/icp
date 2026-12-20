/**
 * 只注入本地媒体测试页，不能由 React、SDK 或正式交付加载。
 * 统计从解码 Worker 交给页面的帧，不保存像素、不强引用帧、不中途调用 close。
 * 计数截止页面取得消息：Worker 与浏览器内部尚未送到页面的队列不在统计范围。
 */
import type { PageTiming } from './delivery-timing';
import type { ContinuityWindow } from './continuity-probe';
import type { YuvPageTimes } from './yuv-timing';

export interface FrameCounters {
  /** 按模拟器串行建链顺序保存数字，解码线程重建时另算一路，压测会标记路数异常。 */
  streams: StreamCounters[];
  assemblers: number;
  wasmRequests: number;
  firstNal: number[];
  frameReceived: number;
  frameClosed: number;
  frameDrawn: number;
  frameAck: number;
  framePeak: number;
  yuvReceived: number;
  yuvAck: number;
  invalidI420: number;
  /** 仅固定的单路 WASM 回归按颜色平面计数。其它用例不包裹上传方法，不把 0 当作未绘制。 */
  yuvUpload?: { planes: number; fromWorker: number };
  decoderWorkers: number;
  closeAfterStop: number;
  queuedPeak: number;
  evicted: number;
  samplePeak: number;
  objectUrls: number;
  revokedUrls: number;
}
export interface StreamCounters {
  received: number;
  closed: number;
  drawn: number;
  firstDrawMs: number | null;
  lastDrawMs: number | null;
  longestGapMs: number;
  stalls: number;
  width: number;
  height: number;
}
export type ProbeWindow = Window & {
  icpMediaProbe: FrameCounters;
  icpPageTimings?: PageTiming[][];
  /** 只在显式选择同一连接对照时建立。两种上传入口做相同记录，地址变化触发播放器原有的保守复制。 */
  icpCompareYuv?: (copy: boolean) => number;
  /** 独立于高频快照。整段对照停止后读取一次，不能在切换条件时抹去跨段停顿。 */
  icpYuvTimes?: YuvPageTimes;
};

/**
 * 在测试页加载前安装。默认只观察。实验开关仅用于每路单消费者，按原消息的 seq 向本路线程回传 131；
 * 对照两组可施加相同的页面消费延迟，不修改 RTP、压缩帧、解码器配置或服务端消息。
 */
export function installFrameProbe(options: {
  ackAfterClose: boolean;
  delayMs: number;
  capacity?: number;
  revokeOnStop?: boolean;
  checkI420?: boolean;
  /** 在真实 112 交付和 WebGL 纹理提交之间核对缓冲身份，不保存任何像素。 */
  checkYuvUpload?: boolean;
  /** 开启同连接两种输入路径的交错采样。普通回归不允许替换已安装的观察器。 */
  compareYuvUpload?: boolean;
  perStream?: boolean;
  /** 组合分档只在画进模拟器的最终 DOM 画布后计数，中间离屏缩放不算一次出图。 */
  wallTarget?: boolean;
  stopAtFrame?: number;
  /** 仅单路 WASM 回归使用。把真实的首张 112 交给页端，随后在同一个任务里请求 SDK 挂断。 */
  stopAtYuv?: boolean;
  /** 将同一只解码线程最先两张真实 115 放进同一任务，检查已有待绘任务如何处理第二张。 */
  pairFirst?: boolean;
  timingLimit?: number;
}) {
  const counters: FrameCounters = {
    streams: [],
    assemblers: 0,
    wasmRequests: 0,
    firstNal: [],
    frameReceived: 0,
    frameClosed: 0,
    frameDrawn: 0,
    frameAck: 0,
    framePeak: 0,
    yuvReceived: 0,
    yuvAck: 0,
    invalidI420: 0,
    decoderWorkers: 0,
    closeAfterStop: 0,
    queuedPeak: 0,
    evicted: 0,
    samplePeak: 0,
    objectUrls: 0,
    revokedUrls: 0,
  };
  (window as unknown as ProbeWindow).icpMediaProbe = counters;
  // 仅试验页面在加载原 ESM 前观察 texImage2D。弱引用避免测量脚本把已确认的 1080p 字节保留至停流。
  const yuvBuffers = options.checkYuvUpload ? new WeakSet<ArrayBuffer>() : null;
  // 仅限带超时的单路交错试验。时间以页面单调时钟的毫秒为单位，绝不把帧或数据包放入记录。
  const trace: YuvPageTimes | undefined = options.compareYuvUpload
    ? { origin: performance.timeOrigin, feed: [], received: [], completedMs: [], ack: [] }
    : undefined;
  if (yuvBuffers) {
    const stats = { planes: 0, fromWorker: 0 };
    counters.yuvUpload = stats;
    const gl = WebGLRenderingContext.prototype;
    const original = gl.texImage2D;
    const observer: ProxyHandler<typeof original> = {
      apply(method, target, args) {
        const result = Reflect.apply(method, target, args);
        const data = args[8];
        // 只查原渲染器用 LUMINANCE 提交的 Y、U、V 平面，其它纹理创建和空分配不算图像。
        if (args[2] === target.LUMINANCE && data instanceof Uint8Array) {
          stats.planes++;
          if (data.buffer instanceof ArrayBuffer && yuvBuffers.has(data.buffer)) stats.fromWorker++;
          // 第三个平面同步返回代表提交结束，不能当作显示器完成合成。
          if (trace && stats.planes % 3 === 0) trace.completedMs.push(performance.now());
        }
        return result;
      },
    };
    const initial = new Proxy(original, observer);
    gl.texImage2D = initial;
    if (trace) {
      // 两个代理均直接调用同一原生方法，无额外嵌套。模块加载后切到另一实例就会走自定义上传的副本保护。
      // 仅显式试验页安装，正常打包测试不换方法。页面关闭即销毁，SDK 不读取任何测量开关。
      const alternate = new Proxy(original, observer);
      const host = window as unknown as ProbeWindow;
      host.icpYuvTimes = trace;
      host.icpCompareYuv = (copy) => {
        gl.texImage2D = copy ? alternate : initial;
        return performance.now();
      };
    }
  }
  // 逐帧时间不进入每秒心跳快照。按线程创建顺序存放，到本档稳定期结束才取一次。
  const timings: PageTiming[][] = [];
  if (options.timingLimit) (window as unknown as ProbeWindow).icpPageTimings = timings;
  const owners = new WeakMap<
    VideoFrame,
    {
      worker: Worker;
      seq: number;
      stream: StreamCounters;
      timing?: PageTiming;
      index?: number;
      probe?: ContinuityWindow['icpGaps'];
    }
  >();
  const closed = new WeakSet<Worker>();
  const blobWorkers = new WeakMap<Worker, string>();
  const painted = new WeakSet<VideoFrame>();
  // 只计数不保存 URL 或 Blob，避免测量工具本身保留整条媒体内容。在这里观察模拟页生成的壳线程。
  URL.createObjectURL = new Proxy(URL.createObjectURL, {
    apply(original, target, args) {
      const result = Reflect.apply(original, target, args);
      counters.objectUrls++;
      return result;
    },
  });
  URL.revokeObjectURL = new Proxy(URL.revokeObjectURL, {
    apply(original, target, args) {
      const result = Reflect.apply(original, target, args);
      counters.revokedUrls++;
      return result;
    },
  });

  // 仅在浏览器真正接受 drawImage 后计数。同一帧绘制多次也只记一张。WASM 走独立的 YUV 路径。
  const staging = new WeakMap<HTMLCanvasElement, VideoFrame>();
  const ctx = CanvasRenderingContext2D.prototype;
  ctx.drawImage = new Proxy(ctx.drawImage, {
    apply(original, target, args) {
      const result = Reflect.apply(original, target, args);

      const input = args[0];
      const frame = options.wallTarget ? (staging.get(input) ?? input) : input;
      const owner = owners.get(frame);
      // .090 在缩小超过两倍时先画一张中间图。记录来源到下一次同步绘制，用完删除，避免把缩放算两次。
      if (options.wallTarget && owner) {
        staging.delete(input);
        const canvas = target.canvas as HTMLCanvasElement;
        if (!canvas.closest('[id^="pkg-box-"]')) {
          staging.set(canvas, frame);
          return result;
        }
      }
      if (owner && !painted.has(frame)) {
        painted.add(frame);
        counters.frameDrawn++;
        if (!options.perStream) return result;
        // drawImage 成功才记首绘。500 ms 是本地观察阈值，含页面调度停顿，并不等于网络丢包。
        const { stream } = owner;
        const now = performance.now();
        // 只在连续性实验记录本路的页面时钟，115 的 cid 由离线模拟器按 1000 + 窗口下标分配。
        owner.probe?.draw(owner.index!, now);
        stream.firstDrawMs ??= now;
        const gap = now - (stream.lastDrawMs ?? now);
        if (gap >= 500) stream.stalls++;
        stream.longestGapMs = Math.max(stream.longestGapMs, gap);
        stream.lastDrawMs = now;
        stream.drawn++;
      }
      return result;
    },
  });
  // 页面自己关闭的帧才视为已回收。只有受控实验允许补发确认，且只回给实际发送该帧的 Worker。
  const video = VideoFrame.prototype;
  video.close = new Proxy(video.close, {
    apply(original, frame, args) {
      const owner = owners.get(frame);
      const result = Reflect.apply(original, frame, args);
      if (owner) {
        if (owner.timing) owner.timing.closed = performance.timeOrigin + performance.now();
        owners.delete(frame);
        counters.frameClosed++;
        if (options.perStream) owner.stream.closed++;
        if (closed.has(owner.worker)) counters.closeAfterStop++;
        else if (options.ackAfterClose && Number.isInteger(owner.seq)) {
          owner.worker.postMessage({ type: 131, seq: owner.seq });
        }
      }
      return result;
    },
  });

  // 原模拟器自己构造 RTP 壳线程。只观察 video.play.worker.js，保留原 Worker 类型和 postMessage 的转移列表。
  const BaseWorker = window.Worker;
  window.Worker = class extends BaseWorker {
    constructor(url: string | URL, init?: WorkerOptions) {
      super(url, init);
      // 只针对原模拟器按次创建、单个 Worker 独占的壳脚本。共享 URL 和真实播放器不适用。
      if (options.revokeOnStop && String(url).startsWith('blob:')) blobWorkers.set(this, String(url));
      if (trace && String(url).startsWith('blob:')) {
        // 模拟器一次发送一张压缩图的整组 RTP 包。只读固定头的 90 kHz 时间戳及 H.264 类型，保留原参数。
        this.postMessage = new Proxy(this.postMessage, {
          apply(original, target, args) {
            const result = Reflect.apply(original, target, args);
            if (args[0]?.__mockFeed) {
              const at = performance.now();
              const packets: ArrayBuffer[] = args[0].packets;
              const first = packets[0];
              const ticks =
                first instanceof ArrayBuffer && first.byteLength >= 12 ? new DataView(first).getUint32(4) : -1;
              // 单路离线源固定为 12 字节 RTP 头。仅识别完整 IDR 或 IDR 的 FU-A 首片，不将 SPS/PPS 误当图像。
              const idr = packets.some((packet) => {
                if (packet.byteLength < 14) return false;
                const header = new DataView(packet, 12, 2);
                const type = header.getUint8(0) & 0x1f;
                const fragment = header.getUint8(1);
                // 低五位为 NAL 类型，28 表示分片，分片头的最高位表示起始，5 对应 IDR。
                return type === 5 || (type === 28 && !!(fragment & 0x80) && (fragment & 0x1f) === 5);
              });
              trace.feed.push({ at, ticks, idr });
            }
            return result;
          },
        });
      }
      if (!String(url).includes('video.play.worker.js')) return;
      counters.decoderWorkers++;
      const stream: StreamCounters = {
        received: 0,
        closed: 0,
        drawn: 0,
        firstDrawMs: null,
        lastDrawMs: null,
        longestGapMs: 0,
        stalls: 0,
        width: 0,
        height: 0,
      };
      if (options.perStream) counters.streams.push(stream);
      const times: PageTiming[] = [];
      if (options.timingLimit) timings.push(times);
      // 每一路各自持有正在等待的帧。普通测量不添加任何额外等待。
      const delayed = new Map<number, VideoFrame>();
      let first: MessageEvent | undefined;
      this.postMessage = new Proxy(this.postMessage, {
        apply(original, target, args) {
          const result = Reflect.apply(original, target, args);
          if (args[0]?.type === 130) {
            counters.yuvAck++;
            trace?.ack.push({ at: performance.now(), seq: args[0].seq });
          }
          if (args[0]?.type === 131) counters.frameAck++;
          return result;
        },
      });
      this.addEventListener('message', (event) => {
        const packet = event.data;
        if (packet?.icpLadder === 'assembler') counters.assemblers++;
        // 当前分档若未预留 WASM 空间，降级请求和任何实例化尝试都必须触发停止。
        if (packet?.icpLadder === 'requiresWasm' || packet?.type === 128) counters.wasmRequests++;
        if (packet?.icpLadder === 'firstNal') counters.firstNal.push(packet.nalType);
        if (packet?.type === 112) {
          counters.yuvReceived++;
          trace?.received.push({ at: performance.now(), seq: packet.seq });
          if (yuvBuffers && packet.data?.buffer instanceof ArrayBuffer) yuvBuffers.add(packet.data.buffer);
          if (options.stopAtYuv && counters.yuvReceived === 1 && this.onmessage) {
            event.stopImmediatePropagation();
            this.onmessage.call(this, event);
            // 走本地关闭入口，不借助模拟器对两只线程的二次 terminate。返回时记录旧线程的 130 次数。
            const host = window as unknown as {
              cloudICP: { dispatch: { noplugin: { closeMspPlayerAndDom: (cid: number) => void } } };
            };
            host.cloudICP.dispatch.noplugin.closeMspPlayerAndDom(1000);
            Object.assign(window, { yuvAtStop: { bytes: packet.size, acknowledged: counters.yuvAck } });
            return;
          }
          // 仅在固定 1080p WASM 实验检查接收端可见长度，排除把发送端已失效的缓冲区误当成完整画面。
          if (
            options.checkI420 &&
            (packet.width !== 1920 ||
              packet.height !== 1080 ||
              packet.size !== (1920 * 1080 * 3) / 2 ||
              !(packet.data instanceof Uint8Array) ||
              packet.data.byteLength !== packet.size)
          )
            counters.invalidI420++;
        }
        if (packet?.type !== 115 || !packet.frameDecData) return;
        const frame: VideoFrame = packet.frameDecData;
        let timing: PageTiming | undefined;
        if (options.timingLimit && times.length < options.timingLimit) {
          timing = { seq: packet.seq, received: performance.timeOrigin + performance.now() };
          times.push(timing);
        }
        const probe = (window as unknown as ContinuityWindow).icpGaps;
        const index = probe ? packet.cid - 1000 : undefined;
        probe?.arrive(index!, performance.now());
        // 帧归属绑定到本轮的观察器。即使下轮已经复用同号，迟到的旧帧也无法增加新一轮计数。
        owners.set(frame, { worker: this, seq: packet.seq, stream, timing, index, probe });
        if (options.perStream) {
          stream.received++;
          stream.width = frame.displayWidth;
          stream.height = frame.displayHeight;
        }
        counters.frameReceived++;
        if (options.pairFirst && this.onmessage && counters.frameReceived <= 2) {
          event.stopImmediatePropagation();
          if (!first) {
            first = event;
            return;
          }
          // 两次原 onmessage 之间不让定时任务执行。只记录句柄在本次调用结束时是否已关闭。
          const earlier = first.data.frameDecData as VideoFrame;
          this.onmessage.call(this, first);
          first = undefined;
          this.onmessage.call(this, event);
          Object.assign(window, { pairedFrames: [earlier.displayWidth, frame.displayWidth] });
          return;
        }
        // 先让原 onmessage 把帧存入 bitmap，再在下一次定时绘制前同步按停止。
        // 显式转发同一个事件并阻止再次派发，避免各浏览器对微任务检查点处理不同。
        if (counters.frameReceived === options.stopAtFrame && this.onmessage) {
          event.stopImmediatePropagation();
          this.onmessage.call(this, event);
          document.querySelector<HTMLButtonElement>('#btnStop')!.click();
          return;
        }
        const openCount = counters.frameReceived - counters.frameClosed;
        counters.framePeak = Math.max(counters.framePeak, openCount);
        counters.samplePeak = Math.max(counters.samplePeak, openCount);
        if (!options.delayMs) return;
        // 仅用于受控慢消费实验。延迟的是已解码帧进入原 onmessage 的时刻，不阻塞主线程和喂流。
        // 使用原事件对象，保留 target 与 seq。停流后不再执行旧渲染回调，实验所持帧由此处释放。
        event.stopImmediatePropagation();
        const consume = this.onmessage;
        if (options.capacity && delayed.size >= options.capacity) {
          // 实验组只保留固定数量的待消费帧。保留最接近到期的帧，避免持续拥塞时一直推迟首绘。
          // 其余位置优先保留新帧。这里的数据已解码，跳过不会破坏后续帧的参考关系。
          const [first, second] = delayed.keys();
          const victim = second ?? first;
          if (victim !== undefined) {
            window.clearTimeout(victim);
            delayed.get(victim)?.close();
            delayed.delete(victim);
            counters.evicted++;
          }
        }
        const timer = window.setTimeout(() => {
          delayed.delete(timer);
          if (closed.has(this) || !consume) frame.close();
          else consume.call(this, event);
        }, options.delayMs);
        delayed.set(timer, frame);
        counters.queuedPeak = Math.max(counters.queuedPeak, delayed.size);
      });
    }
    /** 记录终止边界，用于判断迟到帧归属。调用原方法后不再向这个线程发送任何新消息。 */
    override terminate() {
      closed.add(this);
      super.terminate();
      const owned = blobWorkers.get(this);
      if (owned) {
        URL.revokeObjectURL(owned);
        blobWorkers.delete(this);
      }
    }
  };
}
