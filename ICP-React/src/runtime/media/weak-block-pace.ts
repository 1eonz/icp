/**
 * 本机弱音追赶实验。每个播放器单独持有计数，只对已取出的 40 ms 播放副本选择速度。
 * 原始 PCM 和媒体通知不经过重采样。Web Audio 会随播放速度抬高音调，因此只供隔离试验。
 */
const blockFrames = 320; // 8 kHz 单声道的 40 ms，沿用播放器的正常提交节拍。
const digitalPeak = 8 / 32768; // A 律数字静音由已有的静音策略处理，不应重复追赶。
const weakPeak = 128 / 32768; // 约 -48 dBFS，只要出现一个超过门限的采样，整块保留常速。
const enterMs = 500;
const leaveMs = 180;
const maxStep = 4;
const maxLag = 120; // 8 kHz 下约 66.7 Hz，再慢的周期在 40 ms 内不足三次，不能据此判断有无基频。

/**
 * 低电平不等于没有音高。比较 40 ms 内相隔 1～120 点的两段，任意正相关系数达到 0.8 即保留常速。
 * 每段独立扣除直流分量，样本单位是归一化浮点。平方比较免开方，负相关不计入。
 * 这里只否决提速，不提取或保存声纹，也不声称能识别全部语音。只对高积压、弱电平整块计算。
 */
function hasPeriod(samples: Float32Array, sum: number, power: number) {
  let leftSum = sum;
  let rightSum = sum;
  let leftPower = power;
  let rightPower = power;
  for (let lag = 1; lag <= maxLag; lag++) {
    const size = blockFrames - lag;
    const tail = samples[size]!;
    const head = samples[lag - 1]!;
    leftSum -= tail;
    rightSum -= head;
    leftPower -= tail * tail;
    rightPower -= head * head;
    const a = leftPower - (leftSum * leftSum) / size;
    const b = rightPower - (rightSum * rightSum) / size;
    if (a <= 0 || b <= 0) continue;
    let dot = 0;
    for (let i = 0; i < size; i++) dot += samples[i]! * samples[i + lag]!;
    const covariance = dot - (leftSum * rightSum) / size;
    if (covariance > 0 && covariance * covariance >= 0.8 ** 2 * a * b) return true;
  }
  return false;
}

/** 任一半块是数字静音时保留常速，避免把起音前后的间隔一并加速。连续块数由每路实例另行判断。 */
function weakBlock(samples: Float32Array, frames: number) {
  if (frames !== blockFrames || samples.length < frames) return false;
  let first = false;
  let second = false;
  let sum = 0;
  let power = 0;
  for (let i = 0; i < frames; i++) {
    const sample = samples[i]!;
    const value = Math.abs(sample);
    if (!Number.isFinite(value) || value > weakPeak) return false;
    sum += sample;
    power += sample * sample;
    if (value <= digitalPeak) continue;
    if (i < blockFrames / 2) first = true;
    else second = true;
  }
  return first && second && !hasPeriod(samples, sum, power);
}

/** 不持有设备、节点、PCM 或定时器。暂停、断档、播放失败与挂断时均丢弃追赶历史。 */
export class WeakBlockPace {
  private run = 0;
  private step = 0;
  // 不能为混入时标、非标准输入或暂停期入队的样本重新解释时间。等旧队列排空后才重新判断。
  private mixed = false;

  /** 非标准输入由原播放队列处理。没有历史时可从下一个正常包开始重新观察。 */
  noteInput(eligible: boolean, queuedFrames: number) {
    if (!eligible) this.reset(true);
    else if (!queuedFrames) this.mixed = false;
  }

  /** 停止提速。设备暂停时保留已入队的声音，等这一批常速排空。 */
  reset(mixed = this.mixed) {
    this.step = 0;
    this.run = 0;
    this.mixed = mixed;
  }

  /**
   * pendingMs 包含本次取出的整块、排队样本和已排程提前量，不包含设备本身的输出延迟。
   * 起播与断档重建的前两块保持常速。从第三块起每块增加 1/64 的缩短量，最多缩短 4/64（40 → 37.5 ms）。
   * 低于退出水位、尾包、静音或更强信号立即回到常速。无论何种情形都不删除输入或修改源音量。
   */
  rate(samples: Float32Array, frames: number, pendingMs: number, contiguous: boolean) {
    if (!contiguous) this.reset();
    const recovering = this.step > 0;
    if (
      this.mixed ||
      !Number.isFinite(pendingMs) ||
      (recovering ? pendingMs <= leaveMs : pendingMs < enterMs) ||
      !weakBlock(samples, frames)
    ) {
      this.reset();
      return 1;
    }
    this.run = Math.min(this.run + 1, 3);
    if (this.run < 3) return 1;
    this.step = Math.min(this.step + 1, maxStep);
    return 64 / (64 - this.step);
  }
}
