/**
 * 点呼、会议和纯语音共用的 8 kHz 单声道本地播放调度。只读已透传的 PCM，既不更改 RTP 也不写回原字节。
 * 使用 AudioContext 的秒时钟；输入按样本计，内部水位按毫秒计。静音追赶和周期重叠只作用于播放副本。
 */
import { PcmAudioScheduler, type PcmAudioSchedulerOptions } from '../../../runtime/media/pcm-audio-scheduler.ts';
import type { PcmSamples } from '../../../runtime/media/pcm-ring-buffer.ts';
import { PeriodOverlap } from '../../audio/period-overlap.ts';

const packetSamples = 160; // 8 kHz × 20 ms。
const tailWaitSeconds = 0.06; // 三个正常收包周期仍无新样本才提交不满 40 ms 的尾块。
const quietPacketsToKeep = 6; // 至少保留 120 ms 语句间隔，避免连续音节粘连。

/** G.711 零值可解出 ±8。只有整包都满足这一范围才允许用作静音间隔，弱声和短包都应保留。 */
function silent(samples: Int16Array) {
  // 静默保活每路每秒要读满 8000 个样本。按有效视图直接索引，跳过迭代器，首个超限样本即可认定有声。
  for (let i = 0; i < samples.length; i++) if (Math.abs(samples[i]!) > 8) return false;
  return true;
}

/**
 * 水位包含已经提交的节点和队列。默认 350 ms 的硬上限内预留约 110 ms 给语音追赶。
 * 低于 160 ms 停止追赶，收包有间断、音频暂停、数据格式改变时不跨段拼音。
 */
export class CallAudio extends PcmAudioScheduler {
  private readonly device: AudioContext;
  private readonly overlap = new PeriodOverlap();
  private readonly highMs: number;
  private readonly lowMs: number;
  private catchingUp = false;
  private quiet = 0;
  private lastInputSeconds = 0;
  private ended = false;

  /** 只由媒体适配器在确认编码、通道和节拍后构造。设备由 PCMPlayer 持有，调度器只管理播放节点。 */
  constructor(options: PcmAudioSchedulerOptions) {
    super(options);
    this.device = options.context;
    this.highMs = Math.max(140, Math.min(240, options.maxBufferMs - 60));
    this.lowMs = Math.min(160, this.highMs - 40);
    this.device.addEventListener?.('statechange', this.reset);
  }

  /** 设备暂停时音频时钟也会停走，只用收包间隔无法防止把两段不同的语音拼到一起。 */
  private readonly reset = () => {
    this.overlap.reset();
    this.catchingUp = false;
    this.quiet = 0;
  };

  /** 正常包直送环形队列，只有积压时才匹配周期。发生长时间阻塞时由基类唯一的总时长限制兜底。 */
  override push(samples: PcmSamples, timestampUs?: number) {
    if (this.ended) return;
    const now = this.device.currentTime;
    if (now - this.lastInputSeconds >= tailWaitSeconds) this.reset();
    if (samples.length) this.lastInputSeconds = now;
    if (
      this.device.state !== 'running' ||
      timestampUs !== undefined ||
      !(samples instanceof Int16Array) ||
      samples.length !== packetSamples
    ) {
      this.reset();
      return super.push(samples, timestampUs);
    }
    const pending = this.pendingMs;
    if (silent(samples)) {
      this.overlap.reset();
      if (this.quiet >= quietPacketsToKeep && pending >= Math.max(160, this.lowMs)) return;
      this.quiet++;
    } else {
      this.quiet = 0;
      this.catchingUp = this.catchingUp ? pending > this.lowMs : pending >= this.highMs;
      if (this.catchingUp) {
        // 不变速。相关性不足时完整保留；仅在靠近硬上限时尝试较长周期，减少常态 CPU 开销。
        return super.push(this.overlap.shorten(samples, pending >= Math.max(280, this.highMs)));
      }
      this.overlap.reset();
    }
    super.push(samples);
  }

  /** 不为末包另外创建定时任务，复用原 20 ms 刷新。即使设备拒绝提交，也恢复下一次的标准块长。 */
  override scheduleNext() {
    const size = this.chunkFrames;
    if (
      !this.pendingFrames ||
      this.pendingFrames >= size ||
      this.device.currentTime - this.lastInputSeconds < tailWaitSeconds
    )
      return super.scheduleNext();
    this.chunkFrames = this.pendingFrames;
    try {
      return super.scheduleNext();
    } finally {
      this.chunkFrames = size;
    }
  }

  /** 换扬声器和最终停止走同一出口，旧节点、旧历史、监听和队列必须同时失效。 */
  override destroy() {
    this.ended = true;
    this.device.removeEventListener?.('statechange', this.reset);
    this.reset();
    super.destroy();
  }
}

/** 只接管已验证的实时播放组合。maxDelay 沿用上级的秒数；过小预算和带自定义结束回调的格式保留原兼容分支。 */
export function createCallAudio(
  option: {
    inputCodec: string;
    channels: number;
    sampleRate: number;
    flushTime: number;
    startDelay: number;
    maxDelay: number;
    onended?: unknown;
  },
  context: AudioContext,
  gain: GainNode,
  analyser: AnalyserNode,
) {
  const budgetMs = Number(option.maxDelay) * 1000;
  if (
    option.inputCodec !== 'Int16' ||
    option.channels !== 1 ||
    option.sampleRate !== 8000 ||
    option.flushTime !== 20 ||
    option.startDelay !== 0.05 ||
    typeof option.onended === 'function' ||
    !Number.isFinite(budgetMs) ||
    budgetMs < 90 ||
    budgetMs > 60000
  )
    return undefined;
  return new CallAudio({
    context,
    sampleRateHz: option.sampleRate,
    channels: option.channels,
    chunkMs: 40,
    startDelayMs: 50,
    maxScheduleAheadMs: Math.min(budgetMs, 130),
    maxBufferMs: budgetMs,
    maxTotalDelayMs: budgetMs,
    fadeInMs: 2,
    output: { gain, analyser },
  });
}
