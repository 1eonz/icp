/**
 * 免插件解码链路的低延迟 PCM 环形缓冲候选实现。
 * 输入是已解码为 [-1, 1] 的 Float32 或原 Worker 输出的 Int16 PCM，按采样帧和交错声道排列；
 * 输出给音频渲染器的块带同一条解包后的微秒时钟。该模块还未接入锁定 SDK 或线上播放器。
 */
export type PcmSamples = Float32Array | Int16Array;

export interface PcmBufferStats {
  /** 当前保留的样本时长，单位毫秒。 */
  queuedMs: number;
  /** 当前可播放的声道交错采样帧数量。 */
  queuedFrames: number;
  /** 为限制积压、去除重叠或丢弃迟到音频而舍弃的采样帧累计数。 */
  droppedFrames: number;
  /** 输入音频时钟与连续播放时轴出现显著跳变后重新对齐的次数。 */
  resyncs: number;
}

export interface PcmChunk {
  /** 按声道交错的归一化浮点 PCM，调用方获得独立块后可转移给 AudioWorklet。 */
  samples: Float32Array;
  /** 此块的声道采样帧数，不含声道倍数。 */
  frames: number;
  /** 此块首采样的解包微秒时钟，缺少有效输入时为 undefined。 */
  timestampUs?: number;
}

export interface PcmRingOptions {
  /** 采样率，单位 samples/second。 */
  sampleRateHz: number;
  /** 交错声道数。单声道为 1，双声道为 2。 */
  channels: number;
  /** 最大保留时长，单位毫秒。突发超出时丢弃队列最旧的完整采样帧。 */
  maxBufferMs: number;
  /** 仅供候选时钟重锚判断使用。大于该差值时清除过期队列，从较新的时间戳恢复。 */
  discontinuityMs?: number;
}

/**
 * 将解码后的 PCM 保留在有界环中，不因主线程停顿累计整段历史。
 * 呼入只写当前块，溢出时推进读指针；取出时只复制即将交给声卡的块。
 */
export class PcmRingBuffer {
  private readonly sampleRateHz: number;
  private readonly channels: number;
  /** 以完整采样帧为单位的实际容量，调度器据此拒绝永远凑不齐一个播放块的配置。 */
  readonly capacityFrames: number;
  private readonly discontinuityUs: number;
  private readonly ring: Float32Array;
  private readFrame = 0;
  private writeFrame = 0;
  private queuedFrames = 0;
  private droppedFrames = 0;
  private resyncs = 0;
  private headTimestampUs?: number;

  constructor({ sampleRateHz, channels, maxBufferMs, discontinuityMs = 250 }: PcmRingOptions) {
    if (!Number.isFinite(sampleRateHz) || sampleRateHz <= 0) throw new Error('PCM 采样率必须为正数');
    if (!Number.isInteger(channels) || channels < 1 || channels > 8) throw new Error('PCM 声道数须为 1 至 8');
    if (!Number.isFinite(maxBufferMs) || maxBufferMs <= 0) throw new Error('PCM 最大缓冲时长必须为正数');
    if (!Number.isFinite(discontinuityMs) || discontinuityMs <= 0) throw new Error('PCM 时钟跳变阈值必须为正数');
    this.sampleRateHz = sampleRateHz;
    this.channels = channels;
    this.capacityFrames = Math.max(1, Math.floor((sampleRateHz * maxBufferMs) / 1000));
    this.discontinuityUs = discontinuityMs * 1000;
    this.ring = new Float32Array(this.capacityFrames * channels);
  }

  /** 插入一段 PCM。时间戳为解包并换算到微秒后的首采样媒体时刻，可省略。 */
  push(samples: PcmSamples, timestampUs?: number) {
    if (samples.length % this.channels !== 0) throw new Error('PCM 样本数必须能被声道数整除');
    if (timestampUs !== undefined && !Number.isFinite(timestampUs)) throw new Error('PCM 时间戳必须为有限微秒值');

    let sourceOffset = 0;
    let inputFrames = samples.length / this.channels;
    if (inputFrames > this.capacityFrames) {
      const skipped = inputFrames - this.capacityFrames;
      sourceOffset = skipped * this.channels;
      inputFrames = this.capacityFrames;
      this.droppedFrames += skipped;
      if (timestampUs !== undefined) timestampUs += (skipped / this.sampleRateHz) * 1_000_000;
    }
    if (!inputFrames) return;

    // 先按每个采样帧对应的媒体时钟判断连续性。前向大跳变说明旧队列已过时，
    // 清空后从新时刻恢复；反向时间戳属于迟到或重叠数据，只接收尚未排队的尾部，
    // 避免网络抖动后把播放时轴倒退并重新播出旧语音。
    if (this.queuedFrames && timestampUs !== undefined && this.headTimestampUs !== undefined) {
      const expectedUs = this.headTimestampUs + (this.queuedFrames / this.sampleRateHz) * 1_000_000;
      const differenceUs = timestampUs - expectedUs;
      if (differenceUs > this.discontinuityUs) {
        this.readFrame = this.writeFrame;
        this.droppedFrames += this.queuedFrames;
        this.queuedFrames = 0;
        this.headTimestampUs = undefined;
        this.resyncs++;
      } else if (differenceUs < 0) {
        // 向上取整会连同部分重叠的采样帧一起舍弃，保证追加到环尾的数据不会倒退时钟。
        const overlapFrames = Math.ceil((-differenceUs * this.sampleRateHz) / 1_000_000);
        if (overlapFrames >= inputFrames) {
          this.droppedFrames += inputFrames;
          return;
        }
        sourceOffset += overlapFrames * this.channels;
        inputFrames -= overlapFrames;
        this.droppedFrames += overlapFrames;
        timestampUs += (overlapFrames / this.sampleRateHz) * 1_000_000;
      }
    }

    this.retainNewest(this.capacityFrames - inputFrames);
    if (!this.queuedFrames) this.headTimestampUs = timestampUs;

    for (let frame = 0; frame < inputFrames; frame++) {
      const ringFrame = (this.writeFrame + frame) % this.capacityFrames;
      const destination = ringFrame * this.channels;
      const origin = sourceOffset + frame * this.channels;
      for (let channel = 0; channel < this.channels; channel++) {
        const sample = samples[origin + channel]!;
        this.ring[destination + channel] = samples instanceof Int16Array ? Math.max(-1, sample / 32768) : sample;
      }
    }
    this.writeFrame = (this.writeFrame + inputFrames) % this.capacityFrames;
    this.queuedFrames += inputFrames;
  }

  /**
   * 在解码后、设备排程前只保留最新的指定数量采样帧，返回实际舍弃的帧数。
   * 调度器会扣除已经交给 Web Audio 的部分。移动环头即可，不为将丢弃的历史另分配数组。
   */
  retainNewest(maxFrames: number) {
    if (!Number.isInteger(maxFrames) || maxFrames < 0) throw new Error('PCM 保留帧数必须为非负整数');
    const removed = Math.max(0, this.queuedFrames - maxFrames);
    if (!removed) return 0;
    this.readFrame = (this.readFrame + removed) % this.capacityFrames;
    this.queuedFrames -= removed;
    this.droppedFrames += removed;
    if (!this.queuedFrames) this.headTimestampUs = undefined;
    else if (this.headTimestampUs !== undefined) this.headTimestampUs += (removed / this.sampleRateHz) * 1_000_000;
    return removed;
  }

  /** 播放热路径只读取所需数量，避免每次入队、排程都创建完整统计对象。单位为每声道采样帧。 */
  get availableFrames() {
    return this.queuedFrames;
  }

  /** 用于检测两次入队之间是否发生超限或重叠丢弃，不包含已正常取出的声音。 */
  get discardedFrames() {
    return this.droppedFrames;
  }

  /** 当前排队时长，单位毫秒，不含已经交给 Web Audio 的部分。 */
  get durationMs() {
    return (this.queuedFrames * 1000) / this.sampleRateHz;
  }

  /** 复制最多指定采样帧，并推进媒体时钟。调用方独占返回的数组，空缓冲返回 undefined。 */
  take(maxFrames: number): PcmChunk | undefined {
    if (!Number.isInteger(maxFrames) || maxFrames < 1) throw new Error('PCM 取出帧数必须为正整数');
    const frames = Math.min(maxFrames, this.queuedFrames);
    if (!frames) return undefined;
    const samples = new Float32Array(frames * this.channels);
    const timestampUs = this.headTimestampUs;
    this.takeInto(samples, frames);
    return { samples, frames, timestampUs };
  }

  /**
   * 将至多 maxFrames 个完整交错帧复制到调用方的工作区开头，返回实际取出的帧数。不会保存工作区引用。
   * 空队列返回 0，容量不足先拒绝，不挪动读指针。超出本次有效区间的旧数据不会清零，消费方只读返回长度。
   */
  takeInto(target: Float32Array, maxFrames: number) {
    if (!Number.isInteger(maxFrames) || maxFrames < 1) throw new Error('PCM 取出帧数必须为正整数');
    const frames = Math.min(maxFrames, this.queuedFrames);
    if (!frames) return 0;
    const count = frames * this.channels;
    if (target.length < count) throw new Error('PCM 输出工作区容量不足');
    // 交错声道在环中连续排列，一次读取至多跨过一次环尾。避免逐个采样取模或每块创建子视图。
    const offset = this.readFrame * this.channels;
    const first = Math.min(count, this.ring.length - offset);
    for (let i = 0; i < first; i++) target[i] = this.ring[offset + i]!;
    for (let i = first; i < count; i++) target[i] = this.ring[i - first]!;
    if (this.headTimestampUs !== undefined) this.headTimestampUs += (frames / this.sampleRateHz) * 1_000_000;
    this.readFrame = (this.readFrame + frames) % this.capacityFrames;
    this.queuedFrames -= frames;
    if (!this.queuedFrames) this.headTimestampUs = undefined;
    return frames;
  }

  /** 清除本流的排队样本但保留诊断累计数，便于反复开停后的单路核对。 */
  clear() {
    this.readFrame = 0;
    this.writeFrame = 0;
    this.queuedFrames = 0;
    this.headTimestampUs = undefined;
  }

  /** 把采样帧深度换算成毫秒，分开报告积压时长和硬件/浏览器自身的输出时延。 */
  get stats(): PcmBufferStats {
    return {
      queuedMs: this.durationMs,
      queuedFrames: this.queuedFrames,
      droppedFrames: this.droppedFrames,
      resyncs: this.resyncs,
    };
  }
}
