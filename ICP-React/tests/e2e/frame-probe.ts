/**
 * 只注入本地媒体测试页，不能由 React、SDK 或正式交付加载。
 * 统计从解码 Worker 交给页面的帧，不保存像素、不强引用帧、不中途调用 close。
 * 计数截止页面取得消息：Worker 与浏览器内部尚未送到页面的队列不在统计范围。
 */
export interface FrameCounters {
  frameReceived: number;
  frameClosed: number;
  frameDrawn: number;
  frameAck: number;
  framePeak: number;
  yuvReceived: number;
  yuvAck: number;
  decoderWorkers: number;
  closeAfterStop: number;
  queuedPeak: number;
  evicted: number;
  samplePeak: number;
  objectUrls: number;
  revokedUrls: number;
}
export type ProbeWindow = Window & { icpMediaProbe: FrameCounters };

/**
 * 在测试页加载前安装。默认只观察。实验开关仅用于单流单消费者，按原消息的 seq 回传 131；
 * 对照两组可施加相同的页面消费延迟，不修改 RTP、压缩帧、解码器配置或服务端消息。
 */
export function installFrameProbe(options: {
  ackAfterClose: boolean;
  delayMs: number;
  capacity?: number;
  revokeOnStop?: boolean;
}) {
  const counters: FrameCounters = {
    frameReceived: 0,
    frameClosed: 0,
    frameDrawn: 0,
    frameAck: 0,
    framePeak: 0,
    yuvReceived: 0,
    yuvAck: 0,
    decoderWorkers: 0,
    closeAfterStop: 0,
    queuedPeak: 0,
    evicted: 0,
    samplePeak: 0,
    objectUrls: 0,
    revokedUrls: 0,
  };
  (window as unknown as ProbeWindow).icpMediaProbe = counters;
  const owners = new WeakMap<VideoFrame, { worker: Worker; seq: number }>();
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
  const ctx = CanvasRenderingContext2D.prototype;
  ctx.drawImage = new Proxy(ctx.drawImage, {
    apply(original, target, args) {
      const result = Reflect.apply(original, target, args);
      const frame = args[0];
      if (owners.has(frame) && !painted.has(frame)) {
        painted.add(frame);
        counters.frameDrawn++;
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
        owners.delete(frame);
        counters.frameClosed++;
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
      if (!String(url).includes('video.play.worker.js')) return;
      counters.decoderWorkers++;
      // 每一路各自持有正在等待的帧。普通测量不添加任何额外等待。
      const delayed = new Map<number, VideoFrame>();
      this.postMessage = new Proxy(this.postMessage, {
        apply(original, target, args) {
          const result = Reflect.apply(original, target, args);
          if (args[0]?.type === 130) counters.yuvAck++;
          if (args[0]?.type === 131) counters.frameAck++;
          return result;
        },
      });
      this.addEventListener('message', (event) => {
        const packet = event.data;
        if (packet?.type === 112) counters.yuvReceived++;
        if (packet?.type !== 115 || !packet.frameDecData) return;
        const frame: VideoFrame = packet.frameDecData;
        owners.set(frame, { worker: this, seq: packet.seq });
        counters.frameReceived++;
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
