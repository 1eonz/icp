/**
 * .090 独立播放候选。先沿用数字静音追赶，持续有声时再对相近周期做局部重叠。
 * 播放副本单独计时，原始 PCM、上级回调、录音和 RTP 字节保持原样。
 */
import { PcmAudioScheduler as SpeechScheduler } from '../../runtime/media/pcm-speech-recovery';
import { paceExperiment, type PcmAudioSchedulerOptions } from '../../runtime/media/pcm-audio-scheduler.ts';
import type { PcmSamples } from '../../runtime/media/pcm-ring-buffer';
import { PeriodOverlap } from './period-overlap';

/** 沿用 1500 ms 硬上限及 130 ms 提前排程。只在 8 kHz 单声道 20 ms 收包路径消化持续积压。 */
export class PcmAudioScheduler extends SpeechScheduler {
  private readonly device: AudioContext;
  private readonly overlap = new PeriodOverlap();
  private catchingUp = false;
  private shortenedFrames = 0;
  private longPeriodFrames = 0;
  private disposed = false;
  private lastInputSeconds = 0;
  private burstUntilSeconds = 0;
  private remainingQuietPackets = 0;
  private gapQuietFrames = 0;

  /** 不创建音频设备，使用与父类相同的 AudioContext 读取排程时间。 */
  constructor(options: PcmAudioSchedulerOptions) {
    super(options);
    this.device = options.context;
    // 暂停时 currentTime 也会停走，不能只靠相邻包的时差判断。保留原 onstatechange 给上级使用。
    this.device.addEventListener?.('statechange', this.resetOverlap);
  }

  /** 设备状态发生切换时清掉上一段语音历史和剩余抵扣，保留已排队的声音和诊断累计值。 */
  private readonly resetOverlap = () => {
    // 设备切换可能发生在两个 PCM 包之间。试验中保留旧队列但改为常速排空。
    if (paceExperiment) this.pace?.reset(true);
    this.catchingUp = false;
    this.resetQuietRun();
    this.burstUntilSeconds = 0;
    this.remainingQuietPackets = 0;
    this.overlap.reset();
  };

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
    if (!this.disposed && samples.length) {
      const now = this.device.currentTime;
      // 超过三个收包周期没有新输入时，不允许把空档两侧的语音当作相邻波形。
      if (now - this.lastInputSeconds >= 0.06) this.overlap.reset();
      this.lastInputSeconds = now;
    }
    if (
      !this.disposed &&
      this.device.state === 'running' &&
      timestampUs === undefined &&
      samples instanceof Int16Array &&
      samples.length === 160
    ) {
      const pending = this.pendingMs;
      this.catchingUp = this.catchingUp ? pending > 180 : pending >= 350;
      if (this.catchingUp) {
        // 只有积压达到半秒才尝试 97～120 点长周期，避免普通抖动扩大处理范围。
        const reduced = this.overlap.shorten(samples, pending >= 500);
        const removed = samples.length - reduced.length;
        this.shortenedFrames += removed;
        if (removed > 96) this.longPeriodFrames += removed;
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
    const remaining = this.pendingFrames;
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

  /** 断档抵扣属于静音省略，长周期属于重叠缩短。仅诊断实例读取，两个子项都不重复扣除。 */
  override get stats() {
    return {
      ...super.stats,
      shortenedFrames: this.shortenedFrames,
      longPeriodFrames: this.longPeriodFrames,
      gapQuietFrames: this.gapQuietFrames,
    };
  }

  /** 清理本路追赶状态，节点、环形队列及迟到调用仍由基类统一处理。 */
  override destroy() {
    this.disposed = true;
    this.device.removeEventListener?.('statechange', this.resetOverlap);
    this.resetOverlap();
    super.destroy();
  }
}
