/**
 * 免插件实时 PCM 播放的隔离候选调度器。
 * 输入为按声道交错的 Float32 或 Int16 PCM，先进入定长环形队列，再按固定采样帧数交给 Web Audio。
 * 本模块不创建或关闭 AudioContext，也不猜测旧回调第三个整数的含义，避免把未验证字段用于媒体时间轴。
 */
import { PcmRingBuffer, type PcmBufferStats, type PcmSamples } from './pcm-ring-buffer';
import { WeakBlockPace } from './weak-block-pace';

// 只由本机音频适配器构建时替换为布尔字面量。普通构建消去整个试验分支，没有可供上级设置的开关。
declare const __ICP_WEAK_PACE__: boolean;
export const paceExperiment = typeof __ICP_WEAK_PACE__ !== 'undefined' && __ICP_WEAK_PACE__;

/** 调度器配置。队列容量、采样格式及 AudioContext 预排程范围均由调用方明确指定。 */
export interface PcmAudioSchedulerOptions {
  /** 由会话所有者创建并管理的音频上下文，调度器销毁时不会关闭它。 */
  context: AudioContext;
  /** PCM 采样率，单位 samples/second，须与输入数据和 AudioBuffer 的采样解释一致。 */
  sampleRateHz: number;
  /** PCM 交错声道数。 */
  channels: number;
  /** 尚未交给 Web Audio 的 PCM 最长保留时间，单位毫秒。 */
  maxBufferMs: number;
  /** 每个 AudioBuffer 的目标时长，单位毫秒。 */
  chunkMs: number;
  /** 首块及播放缺口后的最小起播提前量，单位毫秒。 */
  startDelayMs: number;
  /** 允许排入 AudioContext 时间轴的最远时刻，单位毫秒。 */
  maxScheduleAheadMs: number;
  /** 入队和调度前共同限制未排程 PCM、起播空档和已排程部分的总时长。省略时只使用原来两项上限。 */
  maxTotalDelayMs?: number;
  /** 可选复用原播放器的增益、频谱和输出设备链路。调度器只断开自己创建的节点。 */
  output?: { gain: GainNode; analyser: AnalyserNode };
  /** 播放时钟中断或舍弃样本后，下一块开头做线性淡入的毫秒数。省略时保持样本原值。 */
  fadeInMs?: number;
  /** 自建 Web Audio 增益节点的初始线性倍率，默认为 1。复用时沿用播放器音量。 */
  volume?: number;
}

/** 一次调度的明确结果，便于调用方区分等样本、受排程上限保护和成功送入声卡队列。 */
export type PcmScheduleResult =
  | { status: 'buffering'; queuedMs: number }
  | { status: 'backpressure'; queuedMs: number; projectedAheadMs: number }
  | { status: 'scheduled'; frames: number; startTimeSeconds: number; queuedMs: number };

/** 在每次调用时读取的候选运行状态，不包含设备实际发声延迟。 */
export interface PcmAudioSchedulerStats extends PcmBufferStats {
  /** 尚未收到 ended 事件的 BufferSource 数量。 */
  activeSources: number;
  /** 调度失败后已从队列取出、未能播放的采样帧累计数。 */
  failedScheduleFrames: number;
  /** 当前 AudioContext 时间之后已排程的时长，单位毫秒。 */
  scheduledAheadMs: number;
  /** 未排程 PCM 加上当前时刻到已排程尾部的时间，不含硬件和网络。 */
  totalPendingMs: number;
}

/**
 * 将定长 PCM 队列和 Web Audio 时间轴连接起来，限制积压与未播放音频节点的数量。
 * 调用方按自己的会话生命周期反复调用 scheduleNext，并在关闭时调用 destroy；方法不会创建定时器。
 */
export class PcmAudioScheduler {
  private readonly context: AudioContext;
  private readonly sampleRateHz: number;
  private readonly channels: number;
  // 子类只在收包中断后的一次同步排程内缩短块长，常规边界、容量与排程预算不变。
  protected chunkFrames: number;
  private readonly startDelaySeconds: number;
  private readonly maxScheduleAheadSeconds: number;
  private readonly maxTotalSeconds: number;
  private readonly fadeFrames: number;
  private needsFadeIn = false;
  private readonly queue: PcmRingBuffer;
  // 每路按正常块长申请一次浮点工作区，短尾音共用前半段。设备拥有的 AudioBuffer 必须逐块独立。
  private readonly blockSamples: number;
  private scratch?: Float32Array;
  private readonly gainNode: GainNode;
  private readonly analyserNode?: AnalyserNode;
  private readonly activeSources = new Set<AudioBufferSourceNode>();
  // 声明不生成实例字段。只有独立实验的 8 kHz 单声道播放器才拥有低电平判断器。
  declare protected readonly pace?: WeakBlockPace;
  // 子类只读最后一块实际排程的结束时刻，用设备时钟识别已经耗尽的播放间隔。仍由本类独占写入。
  protected nextStartTimeSeconds = 0;
  private failedScheduleFrames = 0;
  private destroyed = false;

  /** 校验取整后的块长和各时间预算，失败时不连接任何音频节点。 */
  constructor({
    context,
    sampleRateHz,
    channels,
    maxBufferMs,
    chunkMs,
    startDelayMs,
    maxScheduleAheadMs,
    maxTotalDelayMs = maxBufferMs + maxScheduleAheadMs,
    fadeInMs = 0,
    output,
    volume = 1,
  }: PcmAudioSchedulerOptions) {
    if (!Number.isFinite(chunkMs) || chunkMs <= 0) throw new Error('PCM 播放块时长必须为正数');
    if (!Number.isFinite(startDelayMs) || startDelayMs < 0) throw new Error('PCM 起播提前量不能为负数');
    if (!Number.isFinite(maxScheduleAheadMs) || maxScheduleAheadMs <= 0) throw new Error('PCM 最大排程时长必须为正数');
    if (!Number.isFinite(volume) || volume < 0) throw new Error('PCM 增益倍率必须为非负有限数');

    if (!Number.isFinite(fadeInMs) || fadeInMs < 0) throw new Error('PCM 淡入时长必须为非负有限数');
    const queue = new PcmRingBuffer({ sampleRateHz, channels, maxBufferMs });
    const chunkFrames = Math.max(1, Math.round((sampleRateHz * chunkMs) / 1000));
    const roundedChunkMs = (chunkFrames / sampleRateHz) * 1000;
    if (chunkFrames > queue.capacityFrames) throw new Error('PCM 缓冲容量不足一个播放块');
    if (maxScheduleAheadMs < startDelayMs + roundedChunkMs)
      throw new Error('PCM 最大排程时长至少要容纳起播提前量和一个播放块');
    if (!Number.isFinite(maxTotalDelayMs) || maxTotalDelayMs < maxScheduleAheadMs)
      throw new Error('PCM 总时长上限必须是大于等于最大排程时长的有限数');

    this.context = context;
    this.sampleRateHz = sampleRateHz;
    this.channels = channels;
    this.chunkFrames = chunkFrames;
    this.blockSamples = chunkFrames * channels;
    this.startDelaySeconds = startDelayMs / 1000;
    this.maxScheduleAheadSeconds = maxScheduleAheadMs / 1000;
    this.maxTotalSeconds = maxTotalDelayMs / 1000;
    this.fadeFrames = Math.min(chunkFrames, Math.round((sampleRateHz * fadeInMs) / 1000));
    this.queue = queue;
    if (paceExperiment && sampleRateHz === 8000 && channels === 1 && chunkFrames === 320)
      this.pace = new WeakBlockPace();
    this.gainNode = output?.gain ?? context.createGain();
    this.analyserNode = output?.analyser;
    if (!output) {
      this.gainNode.gain.value = volume;
      this.gainNode.connect(context.destination);
    }
  }

  /**
   * 收下一个解码块。只有调用方提供经验证的媒体微秒时间戳时才传 timestampUs，旧 WASM 回调字段需先核实来源和值。
   * 已销毁后拒绝新数据，避免迟到的 Worker 消息重新占用已释放的播放队列。
   */
  push(samples: PcmSamples, timestampUs?: number) {
    this.ensureActive();
    const previousDrops = this.queue.discardedFrames;
    if (paceExperiment && this.pace && samples.length) {
      // 已被周期重叠缩短的包、显式时标和暂停期间收到的包所在的队列只按原速度播放。
      const eligible =
        this.context.state === 'running' &&
        timestampUs === undefined &&
        samples instanceof Int16Array &&
        samples.length === 160;
      this.pace.noteInput(eligible, this.pendingFrames);
    }
    this.queue.push(samples, timestampUs);
    this.limitPending(this.context.currentTime);
    if (this.queue.discardedFrames > previousDrops) this.needsFadeIn = true;
  }

  /** 只返回待提交采样帧数，供尾包检测使用，不分配日志快照。 */
  protected get pendingFrames() {
    return this.queue.availableFrames;
  }

  /** 和 stats.totalPendingMs 使用同一设备时钟与毫秒单位。静音检测和周期追赶只需这个值。 */
  protected get pendingMs() {
    return this.queue.durationMs + Math.max(0, (this.nextStartTimeSeconds - this.context.currentTime) * 1000);
  }

  /**
   * 已交给浏览器的样本通常无法单独裁短，先给排程尾部留位置。发生断档时还要预留起播提前量。
   * 只在预算不足时移动读指针，不重复丢弃整块。余量取整允许微小浮点误差，防止刚好一块却少一帧。
   */
  private limitPending(nowSeconds: number) {
    const scheduledSeconds = this.nextStartTimeSeconds - nowSeconds;
    const leadSeconds = scheduledSeconds > 0 ? scheduledSeconds : this.startDelaySeconds;
    const availableFrames = (this.maxTotalSeconds - leadSeconds) * this.sampleRateHz;
    if (this.queue.retainNewest(Math.max(0, Math.floor(availableFrames + 1e-6)))) this.needsFadeIn = true;
    return leadSeconds;
  }

  /**
   * 至多排入一个完整 PCM 块。数据不足时等待，AudioContext 前方队列到达上限时保留样本在有界环形队列中。
   * 返回值只描述 Web Audio 的排程，不代表扬声器已实际发声或端到端延迟已经降低。
   */
  scheduleNext(): PcmScheduleResult {
    this.ensureActive();
    const nowSeconds = this.context.currentTime;
    const leadSeconds = this.limitPending(nowSeconds);
    const queuedMs = this.queue.durationMs;
    if (this.pendingFrames < this.chunkFrames) return { status: 'buffering', queuedMs };

    const contiguous = this.nextStartTimeSeconds > nowSeconds;
    const startTimeSeconds = contiguous ? this.nextStartTimeSeconds : nowSeconds + leadSeconds;
    const chunkDurationSeconds = this.chunkFrames / this.sampleRateHz;
    // 先按相对时长相加，避免长会话中用两个很大的绝对秒数相减误拒绝恰好够长的窗口。
    const projectedAheadSeconds = leadSeconds + chunkDurationSeconds;
    if (projectedAheadSeconds - this.maxScheduleAheadSeconds > 1e-9) {
      return { status: 'backpressure', queuedMs, projectedAheadMs: projectedAheadSeconds * 1000 };
    }

    // 读完才把工作区借出。同步重入时后一次排程必须另取工作区，不能覆盖本次尚未复制的声音。
    const samples = this.scratch ?? new Float32Array(this.blockSamples);
    const frames = this.queue.takeInto(samples, this.chunkFrames);
    this.scratch = undefined;

    let source: AudioBufferSourceNode | undefined;
    try {
      const audioBuffer = this.context.createBuffer(this.channels, frames, this.sampleRateHz);
      const fadeFrames = this.needsFadeIn || !contiguous ? this.fadeFrames : 0;
      for (let channel = 0; channel < this.channels; channel++) {
        const channelData = audioBuffer.getChannelData(channel);
        for (let frame = 0; frame < frames; frame++) {
          // 淡入只作用于本路的播放副本，避免改动媒体透传或调试保存的 PCM。
          const sample = samples[frame * this.channels + channel]!;
          channelData[frame] = frame < fadeFrames ? sample * (frame / fadeFrames) : sample;
        }
      }

      const createdSource = this.context.createBufferSource();
      source = createdSource;
      createdSource.buffer = audioBuffer;
      // 排程预算仍按未缩短的块长检查。仅局部试验允许这一次性节点以恒定倍率播放，绝不改设备时钟。
      if (paceExperiment && this.pace && createdSource.playbackRate) {
        const aheadMs = contiguous ? leadSeconds * 1000 : 0;
        const rate = this.pace.rate(samples, frames, queuedMs + aheadMs, contiguous && !this.needsFadeIn);
        if (rate > 1) createdSource.playbackRate.value = rate;
      }
      createdSource.connect(this.gainNode);
      if (this.analyserNode) createdSource.connect(this.analyserNode);
      createdSource.onended = () => {
        // 自然结束也要断开回调闭包。已由销毁路径清理的迟到事件不可再次断开同一节点。
        if (!this.activeSources.delete(createdSource)) return;
        createdSource.onended = null;
        try {
          createdSource.disconnect();
        } catch {
          // ended 回调发生在浏览器释放节点的边界上，断开失败不得影响后续播放块。
        }
      };
      this.activeSources.add(createdSource);
      createdSource.start(startTimeSeconds);
      this.needsFadeIn = false;
      // AudioParam 会把倍率舍入到单精度。按节点实际接受的倍率推进，否则块间会留下人为间隙。
      if (paceExperiment && this.pace && createdSource.playbackRate)
        this.nextStartTimeSeconds = startTimeSeconds + audioBuffer.duration / createdSource.playbackRate.value;
      else this.nextStartTimeSeconds = startTimeSeconds + audioBuffer.duration;

      return {
        status: 'scheduled',
        frames,
        startTimeSeconds,
        queuedMs: this.queue.durationMs,
      };
    } catch (error) {
      // 发生 Web Audio 创建或排程异常时当前块已出队，明确计入失败量，防止调用方误以为仍会播放。
      this.failedScheduleFrames += frames;
      if (paceExperiment) this.pace?.reset();
      this.needsFadeIn = true;
      if (source) {
        this.activeSources.delete(source);
        source.onended = null;
        try {
          source.stop();
        } catch {
          // 节点创建或 start 失败时可能尚未进入可停止状态，仍继续断开节点。
        }
        try {
          source.disconnect();
        } catch {
          // 节点可能尚未连接成功，失败后由浏览器回收它。
        }
      }
      throw error;
    } finally {
      // 异常也只归还本路工作区。若外层已经挂断，不能在收尾阶段重新把数组挂回调度器。
      if (!this.destroyed) this.scratch = samples;
    }
  }

  /** 设置线性增益。范围沿用 Web Audio 的非负倍率，不改变解码 PCM 或 SDK 音量接口。 */
  setVolume(volume: number) {
    this.ensureActive();
    if (!Number.isFinite(volume) || volume < 0) throw new Error('PCM 增益倍率必须为非负有限数');
    this.gainNode.gain.value = volume;
  }

  /** 清空待播 PCM 并停止、断开全部活动节点，但保留由上层共享的 AudioContext。可重复调用。 */
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (paceExperiment) this.pace?.reset(false);
    this.scratch = undefined;
    this.queue.clear();
    this.nextStartTimeSeconds = 0;
    for (const source of this.activeSources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // 关闭期间节点可能刚结束或浏览器已停止上下文，仍继续断开本节点和后续节点。
      }
      try {
        source.disconnect();
      } catch {
        // 单个节点断开异常不得中止其余 BufferSource 的停止与释放。
      }
    }
    this.activeSources.clear();
    if (!this.analyserNode) this.gainNode.disconnect();
  }

  /** 返回队列、已排程节点和失败量的快照，单位保持为毫秒或采样帧。 */
  get stats(): PcmAudioSchedulerStats {
    const scheduledAheadMs = Math.max(0, (this.nextStartTimeSeconds - this.context.currentTime) * 1000);
    const stats = this.queue.stats;
    return {
      ...stats,
      activeSources: this.activeSources.size,
      failedScheduleFrames: this.failedScheduleFrames,
      scheduledAheadMs,
      totalPendingMs: stats.queuedMs + scheduledAheadMs,
    };
  }

  /** 防止清理后的迟到回调继续创建节点或持有 PCM。 */
  private ensureActive() {
    if (this.destroyed) throw new Error('PCM 播放调度器已销毁');
  }
}
