/**
 * 每路 RTP 线程独占的启动与视频队列。字节来自已按顺序送达的 WebSocket ArrayBuffer，
 * 交给解码端后由浏览器转移所有权。这里只分包、调度和限制容量，不解析压缩帧、不改协议。
 */

type AudioPacket = { bytes: ArrayBuffer; receivedMs: number };
const maxAudioPackets = 10; // 常用 20 ms 一包，额外用真实到达时间约束低包率输入。
const maxAudioAgeMs = 200;

/** 冷启动和同路恢复共用短语音预算。只在同一连接明确交接时保留，普通换端口必须清空旧包。 */
export class StartingAudio {
  private packets: AudioPacket[] = [];

  /** 只保存已确认类型的完整 RTP；沿用旧解码器的 1500 字节上限。 */
  hold(bytes: ArrayBuffer, receivedMs: number) {
    if (bytes.byteLength < 12 || bytes.byteLength > 1500) return;
    if (this.packets.length === maxAudioPackets) this.packets.shift();
    this.packets.push({ bytes, receivedMs });
  }

  /** 取走仍在 200 ms 内的包。跨线程交接用同源绝对单调时刻，不能以换端时间延长旧包有效期。 */
  takeFresh(nowMs: number) {
    const packets = this.packets;
    this.packets = [];
    return packets.filter(({ receivedMs }) => nowMs - receivedMs <= maxAudioAgeMs);
  }

  /** 第一次收到解码就绪 11 就补投，不依赖下一份网络数据。先清空再转移，避免发送异常后重复消费。 */
  flush(nowMs: number, send: (bytes: ArrayBuffer, receivedMs: number) => void) {
    for (const packet of this.takeFresh(nowMs)) send(packet.bytes, packet.receivedMs);
  }

  /**
   * 只接受退役解码端一次性交回的早期语音，先放旧包，再放暂停后本端新到的包。两批总数仍不能超过十包。
   * 限长并复核类型，防止错误的控制消息带入视频、异常尺寸或远期时刻。最终发送前再次按实际年龄筛选。
   */
  prependReturned(earlier: AudioPacket[], nowMs: number) {
    if (!Array.isArray(earlier) || earlier.length > maxAudioPackets) return;
    const newer = this.packets;
    this.packets = [];
    for (const packet of earlier) {
      if (!packet || !(packet.bytes instanceof ArrayBuffer) || !Number.isFinite(packet.receivedMs)) continue;
      const { bytes, receivedMs } = packet;
      // 已转移的缓冲区长度为零，直接构造视图会抛错并中断后面新包的归并。
      if (bytes.byteLength < 12 || bytes.byteLength > 1500) continue;
      if (receivedMs > nowMs || nowMs - receivedMs > maxAudioAgeMs) continue;
      const type = new Uint8Array(bytes)[1]! & 0x7f;
      if (type !== 0 && type !== 8 && type !== 114) continue;
      this.hold(bytes, receivedMs);
    }
    for (const packet of newer) this.hold(packet.bytes, packet.receivedMs);
  }

  /** 端口重建、停止和错误退出共用。 */
  clear() {
    this.packets.length = 0;
  }
}

interface Frame {
  timestamp: number;
  // 分片的头部只在入队时读取。仅持有之后要移交的独占缓冲区，避免队列额外保留每个分片的视图。
  packets: ArrayBuffer[];
  size: number;
  complete: boolean;
  receivedMs: number;
}

interface VideoOutput {
  // 只在每帧首片附带接收时刻。第二个参数仍为 RTP 时间戳，第三个参数仅供同源专用线程测量等待。
  send: (bytes: ArrayBuffer, timestamp: number, receivedAtMs?: number) => void;
  waitKeyFrame: () => void;
}

/** 逐字节读取无符号 90 kHz 时钟，包括高位为 1 和自然回绕，不为每个分片创建 DataView。 */
export function videoTimestamp(packet: Uint8Array) {
  return ((packet[4]! << 24) | (packet[5]! << 16) | (packet[6]! << 8) | packet[7]!) >>> 0;
}

const maxPackets = 2000;
const maxBytes = 4 * 1024 * 1024;
const frameWaitMs = 33; // 个别发送端不置 marker，末帧按原单拍时长放行，避免永远等下一包。
const backlogPackets = 400;
const catchupPackets = 60;
// 包数不能直接代表时延。至少两批（每批四帧）或队首已等五个常用 40 ms 周期，才把 400 包视作积压。
const framesPerTask = 4;
const minBacklogFrames = framesPerTask * 2;
const backlogAgeMs = 200;

/**
 * 相同时间戳的分片组成一帧。按 marker、时间戳切换或末包等待上限放行，取消原先等齐 120 包的起播门槛。
 * 每次只在有工作时启动一只单次定时器，长时间静止的监控窗口不再持续唤醒。首帧及大关键帧按整帧保留。
 */
export class VideoPackets {
  private readonly output: VideoOutput;
  private frames: Frame[] = [];
  private bytes = 0;
  private count = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private dueMs = 0;
  private ready = false;
  private stopped = false;
  private skippedTimestamp?: number;
  private waitingForKey = false;

  /** 发送与等关键帧分别注入，消息号仍由原线程字典统一管理。 */
  constructor(output: VideoOutput) {
    this.output = output;
  }

  /** 就绪前只入队，无定时任务。不能等待下一包才启动，单张关键帧也应出图。 */
  resume() {
    if (this.stopped) return;
    this.ready = true;
    this.schedule();
  }

  /** 仅处理 Worker 独占的完整缓冲区。复用收包入口的本地单调时刻，单位毫秒，独立调用时按需取时。 */
  write(packet: Uint8Array<ArrayBuffer>, receivedMs?: number) {
    if (this.stopped || packet.length < 12 || packet.byteOffset || packet.byteLength !== packet.buffer.byteLength)
      return;
    const timestamp = videoTimestamp(packet);
    if (this.skippedTimestamp === timestamp) return;
    this.skippedTimestamp = undefined;
    let current = this.frames[this.frames.length - 1];
    if (!current || current.timestamp !== timestamp || current.complete) {
      if (current) current.complete = true;
      current = { timestamp, packets: [], size: 0, complete: false, receivedMs: receivedMs ?? performance.now() };
      this.frames.push(current);
    }
    current.packets.push(packet.buffer);
    current.size += packet.byteLength;
    current.complete = !!(packet[1]! & 0x80);
    this.bytes += packet.byteLength;
    this.count++;
    // 不能从一张过大的帧中间恢复。到时间戳切换前抛弃剩余分片，后续用原 127 要求等待关键帧。
    if (current.size > maxBytes || current.packets.length > maxPackets) {
      this.skippedTimestamp = timestamp;
      this.dropAll();
      this.waitingForKey = true;
      return;
    }
    const overdue =
      this.ready &&
      this.count > backlogPackets &&
      (this.frames.length >= minBacklogFrames ||
        (receivedMs ?? performance.now()) - this.frames[0]!.receivedMs >= backlogAgeMs);
    // 单个关键帧可以超过 400 包。刚出队就绪一刻跟随的一张 P 帧不能导致完整关键帧被提前丢弃。
    if (this.count > maxPackets || this.bytes > maxBytes || overdue) {
      while (this.frames.length > 1 && (this.count > catchupPackets || this.bytes > maxBytes)) {
        this.take();
        this.waitingForKey = true;
      }
    }
    this.schedule();
  }

  /** 按帧摘下队首，在 postMessage 转移底层数组之前完成计数。 */
  private take() {
    const frame = this.frames.shift()!;
    this.bytes -= frame.size;
    this.count -= frame.packets.length;
    return frame;
  }

  /** 后续分片凑齐时可提前唤醒原本等待的尾帧；不得叠加同一路的计时器。 */
  private schedule() {
    const first = this.frames[0];
    if (!this.ready || this.stopped || !first) return;
    const due = first.complete ? 0 : first.receivedMs + frameWaitMs;
    if (this.timer !== undefined && this.dueMs <= due) return;
    clearTimeout(this.timer);
    this.dueMs = due;
    this.timer = setTimeout(this.drain, Math.max(0, due - performance.now()));
  }

  /** 每次最多转移四帧，然后归还事件循环，给同一路的音频、挂断和重建指令执行机会。 */
  private readonly drain = () => {
    this.timer = undefined;
    if (this.stopped) return;
    try {
      for (let sent = 0; sent < framesPerTask && this.frames.length; sent++) {
        const first = this.frames[0]!;
        if (!first.complete && performance.now() - first.receivedMs < frameWaitMs) break;
        if (this.waitingForKey) {
          this.output.waitKeyFrame();
          this.waitingForKey = false;
        }
        const frame = this.take();
        // 不同 Worker 的 performance.now() 原点不同。加回各自 timeOrigin，才能量到排队和跨线程调度。
        // 后续分片复用首片的决策，不能增加逐包消息或把时间写入 RTP 头。
        const receivedAtMs = performance.timeOrigin + frame.receivedMs;
        // 宿主可能在投递首片的同步调用栈内换端口。已摘下的旧帧也须立即停止，不能把尾片交给新解码器。
        for (let i = 0; !this.stopped && i < frame.packets.length; i++) {
          this.output.send(frame.packets[i]!, frame.timestamp, i === 0 ? receivedAtMs : undefined);
        }
      }
    } catch {
      // 请求等待关键帧的 127 在摘取队首之前发送。若端口此时拒绝投递，原队首和标记都没有改变，
      // 零延时重排会在无新包时无限唤醒。保留有界队列，等下一次 write / resume 唤醒，换端口或停止则清空。
      if (this.waitingForKey) return;
      // 110 发送中断时已摘取整帧，不能重放已转移的分片。还有后续帧时仍按原时序先交出 127。
      this.waitingForKey = true;
    }
    this.schedule();
  };

  /** 上限触发和最终退出共用。队列不持有解码器堆视图，放弃引用即可回收。 */
  private dropAll() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.frames.length = 0;
    this.bytes = 0;
    this.count = 0;
  }

  /** 终止后忽略晚到的 11、网络包及已排队的定时回调。 */
  destroy() {
    this.stopped = true;
    this.dropAll();
  }
}
