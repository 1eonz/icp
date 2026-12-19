/**
 * .090 独立播放候选。先沿用数字静音追赶，持续有声时再对相近周期做局部重叠。
 * 播放副本单独计时，原始 PCM、上级回调、录音和 RTP 字节保持原样。
 */
import { PcmAudioScheduler as SpeechScheduler } from '../../runtime/media/pcm-speech-recovery';
import type { PcmAudioSchedulerOptions } from '../../runtime/media/pcm-audio-scheduler.ts';
import type { PcmSamples } from '../../runtime/media/pcm-ring-buffer';
import { PeriodOverlap } from './period-overlap';

/** 沿用 1500 ms 硬上限及 130 ms 提前排程。只在 8 kHz 单声道 20 ms 收包路径消化持续积压。 */
export class PcmAudioScheduler extends SpeechScheduler {
  private readonly device: AudioContext;
  private readonly overlap = new PeriodOverlap();
  private catchingUp = false;
  private shortenedFrames = 0;
  private disposed = false;
  private lastInputSeconds = 0;
  private burstUntilSeconds = 0;
  private remainingQuietPackets = 0;
  private gapQuietFrames = 0;

  /** 不创建音频设备，使用与父类相同的 AudioContext 读取排程时间。 */
  constructor(options: PcmAudioSchedulerOptions) {
    super(options);
    this.device = options.context;
  }

  /**
   * 连续数字静音已保留至少 120 ms 时，检查设备是否又空播至少 120 ms。只对队列已空后的同一批补包生效。
   * 先收足 40 ms 作为正常起播块，之后必须在一个 20 ms 周期内连续收到更多静音才算突发。
   * 最多抵扣六包，与实际断档时长有交集。极弱音、显式时标、设备暂停等由父类在进入此方法前排除。
   */
  protected override shouldSkipQuiet(pendingMs: number) {
    const now = this.device.currentTime;
    const end = this.nextStartTimeSeconds;
    if (pendingMs === 0 && end > 0 && now - end >= 0.12) {
      this.burstUntilSeconds = now + 0.02;
      this.remainingQuietPackets = 6;
    }
    if (now < this.burstUntilSeconds && this.remainingQuietPackets && pendingMs === 40 && end < now) {
      this.remainingQuietPackets--;
      this.gapQuietFrames += 160;
      return true;
    }
    return super.shouldSkipQuiet(pendingMs);
  }

  /** 350 ms 启动，回落到 180 ms 结束。使用两个水位防止刚过临界点时反复启动。 */
  override push(samples: PcmSamples, timestampUs?: number) {
    if (!this.disposed && samples.length) this.lastInputSeconds = this.device.currentTime;
    if (
      !this.disposed &&
      this.device.state === 'running' &&
      timestampUs === undefined &&
      samples instanceof Int16Array &&
      samples.length === 160
    ) {
      const pending = super.stats.totalPendingMs;
      this.catchingUp = this.catchingUp ? pending > 180 : pending >= 350;
      if (this.catchingUp) {
        const reduced = this.overlap.shorten(samples);
        this.shortenedFrames += samples.length - reduced.length;
        super.push(reduced);
        return;
      }
    }
    this.catchingUp = false;
    this.overlap.reset();
    super.push(samples, timestampUs);
  }

  /**
   * 正常沿用 40 ms 排程。连续三个 20 ms 收包周期没有 PCM，剩余不足一块时按实际长度播放一次。
   * 之前只等整块会把最后一个弱音或短音节留到下次讲话才播。用音频设备时间，暂停期间不累计等待。
   * 不补零、不增加定时器，仍受原预排程水位限制。挂断时直接销毁，不能为播完尾音延迟上级释放。
   */
  override scheduleNext() {
    if (this.disposed || this.device.state !== 'running' || this.device.currentTime - this.lastInputSeconds < 0.06)
      return super.scheduleNext();
    const remaining = super.stats.queuedFrames;
    const normal = this.chunkFrames;
    if (!remaining || remaining >= normal) return super.scheduleNext();
    // 基类同步取样和提交，不跨异步回调保存临时块长。即使设备拒绝新节点也要恢复下一次的正常节拍。
    this.chunkFrames = remaining;
    try {
      return super.scheduleNext();
    } finally {
      this.chunkFrames = normal;
    }
  }

  /** 断档抵扣是静音省略的子集。与周期重叠、超限丢弃分开核对，避免重复扣除。仅诊断实例读取。 */
  override get stats() {
    return { ...super.stats, shortenedFrames: this.shortenedFrames, gapQuietFrames: this.gapQuietFrames };
  }

  /** 清理本路追赶状态，节点、环形队列及迟到调用仍由基类统一处理。 */
  override destroy() {
    this.disposed = true;
    this.remainingQuietPackets = 0;
    this.overlap.reset();
    super.destroy();
  }
}
