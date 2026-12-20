/**
 * 8 kHz 单声道的静音追赶，供本机保音对照及独立 SDK 自适应播放候选复用。
 * 原 350 ms 策略在长阻塞时会直接舍弃最旧语音。
 * 此处给连续音临时保留 1.5 秒，在后续数字静音中追赶。超出硬上限仍由原环形队列淘汰最旧样本。
 * 只影响播放副本，解码、录音、透传、Web Audio 排程上限与销毁职责继续由外层和基类管理。
 */
import { PcmAudioScheduler as BoundedScheduler, type PcmAudioSchedulerOptions } from './pcm-audio-scheduler';
import type { PcmSamples } from './pcm-ring-buffer';

const packetFrames = 160; // 8 kHz 单声道，每个 20 ms 解码包有 160 个采样。
const keepQuietFrames = 6 * packetFrames; // 保留至少 120 ms 语句间隔，不能把相邻起音接在一起。
const recoveryLimitMs = 1500;
const quietTargetMs = 160;

/** G.711 A 律的零输入可解码为 ±8。整包都在这个范围内才按数字静音处理，含弱音的包直接保留。 */
function digitalSilence(samples: PcmSamples) {
  if (!(samples instanceof Int16Array) || samples.length !== packetFrames) return false;
  for (const sample of samples) if (Math.abs(sample) > 8) return false;
  return true;
}

/** 每个播放器单独记录静音包。同号重开时重新创建，常规站点仍使用锁定播放器。 */
export class PcmAudioScheduler extends BoundedScheduler {
  private quietFrames = 0;
  private skippedQuietFrames = 0;
  private stopped = false;
  private readonly clock: AudioContext;

  /** 只允许确认过的输出格式。硬上限含未排程、已排程和起播等待，不扩大 Web Audio 预排程。 */
  constructor(options: PcmAudioSchedulerOptions) {
    if (options.sampleRateHz !== 8000 || options.channels !== 1) throw new Error('保音对照仅支持 8 kHz 单声道');
    super({ ...options, maxBufferMs: recoveryLimitMs, maxTotalDelayMs: recoveryLimitMs });
    this.clock = options.context;
  }

  /** 仅在连续保留六个完整数字静音包后调用。基础保音对照保持原 160 ms 水位，子类可另核对设备断档。 */
  protected shouldSkipQuiet(pendingMs: number) {
    return pendingMs >= quietTargetMs;
  }

  /** 设备暂停期间可能没有任何输入。恢复时从头保留语句间隔，累计诊断数字不清零。 */
  protected resetQuietRun() {
    this.quietFrames = 0;
  }

  /** 暂停、带时标、块长不符和任何非静音都交给基类。只在实际播放且已有积压时省去多余的静音包。 */
  override push(samples: PcmSamples, timestampUs?: number) {
    if (!this.stopped && this.clock.state === 'running' && timestampUs === undefined && digitalSilence(samples)) {
      if (this.quietFrames >= keepQuietFrames && this.shouldSkipQuiet(this.pendingMs)) {
        this.skippedQuietFrames += packetFrames;
        return;
      }
      this.quietFrames = Math.min(keepQuietFrames, this.quietFrames + packetFrames);
    } else {
      this.quietFrames = 0;
    }
    super.push(samples, timestampUs);
  }

  /** 单独记录主动跳过的静音，避免将其混入环形队列因超限而丢弃的采样。 */
  override get stats() {
    return { ...super.stats, skippedQuietFrames: this.skippedQuietFrames };
  }

  /** 停止后一律由基类拒绝迟到输入，静音短路也不能绕过已经销毁的检查。 */
  override destroy() {
    this.stopped = true;
    this.quietFrames = 0;
    super.destroy();
  }
}
