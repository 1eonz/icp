/**
 * 只处理 8 kHz 单声道、160 点的本地播放副本。在有节律的声音中寻找一个可重叠的周期。
 * 不改变设备采样率或 AudioBufferSource 的速度。没有可靠匹配时保留整包，避免误剪爆破音。
 */
import { LongPeriod, maxLongPeriod } from './long-period';

const overlap = 64; // 8 ms，优先在同包比较，长周期只借上一包末尾作判断，不等待后续包。
const minPeriod = 20; // 400 Hz
const maxPeriod = 96; // 约 83 Hz
const minRms = 256; // 交流有效值门限，单位为有符号 16 位 PCM 采样值。

/**
 * 任一子窗口的方差不超过整包极差平方的四分之一。低于两倍门限时，所有候选必定都被原能量检查排除。
 * 只跳过不可能命中的 77 组相关计算，不改变包内容或追赶额度。等号处的方波仍可能命中，必须保留。
 */
function belowEnergyFloor(samples: Int16Array) {
  let low = samples[0]!;
  let high = low;
  for (let i = 1; i < samples.length; i++) {
    const value = samples[i]!;
    if (value < low) low = value;
    if (value > high) high = value;
    if (high - low >= 2 * minRms) return false;
  }
  return true;
}

/**
 * 计算居中窗口的归一化互相关。先去除直流分量，排除数字静音、弱音和电平明显不同的片段。
 * 先找可接受的局部峰值，优先较短周期，避免把多个波峰当成一个周期。返回 0 表示不处理。
 */
function findPeriod(samples: Int16Array) {
  let best = 0;
  let peak = 0.94;
  for (let lag = minPeriod; lag <= maxPeriod; lag++) {
    const start = Math.floor((samples.length - overlap - lag) / 2);
    let a = 0;
    let b = 0;
    let aa = 0;
    let bb = 0;
    let ab = 0;
    for (let i = start; i < start + overlap; i++) {
      const left = samples[i]!;
      const right = samples[i + lag]!;
      a += left;
      b += right;
      aa += left * left;
      bb += right * right;
      ab += left * right;
    }
    const powerA = aa - (a * a) / overlap;
    const powerB = bb - (b * b) / overlap;
    // 约 -42 dBFS 的交流有效值门限。噪声和非周期过渡段优先原样通过。
    if (Math.min(powerA, powerB) < minRms ** 2 * overlap || Math.max(powerA, powerB) > 1.6 * Math.min(powerA, powerB))
      continue;
    const score = (ab - (a * b) / overlap) / Math.sqrt(powerA * powerB);
    if (score > peak) {
      if (best && lag > best + 2) break;
      best = lag;
      peak = score;
    }
  }
  return best;
}

/**
 * 只在有积压时调用。每输入 160 点最多新增 20 点追赶额度，跨包积累但上限为一个低频周期。
 * 原有样本为只读，返回值只供调度器同步复制到环形队列。未命中时返回原视图，避免常态分配。
 */
export class PeriodOverlap {
  private allowance = 0;
  private readonly output = new Int16Array(160);
  private readonly long = new LongPeriod();

  /** 暂停、欠载、时标变化、切换输入或销毁时清空额度，绝不携带至下一路。 */
  reset() {
    this.allowance = 0;
    this.long.reset();
  }

  /** 仅严重积压时允许长周期。两个搜索共享同一额度，每包最多命中一次，且只改动本次播放副本。 */
  shorten(samples: Int16Array, allowLong = false) {
    if (samples.length !== 160) {
      this.reset();
      return samples;
    }
    this.allowance = Math.min(allowLong ? maxLongPeriod : maxPeriod, this.allowance + 20);
    if (belowEnergyFloor(samples)) {
      this.long.reset();
      return samples;
    }
    let lag = findPeriod(samples);
    if (allowLong && !lag) lag = this.long.match(samples, this.allowance);
    else this.long.reset();
    if (!lag || lag > this.allowance) return samples;
    this.allowance -= lag;
    // 长周期匹配的负下标部分只用来确认波形。实际从本包第一个采样开始混合，保留原首尾值。
    const blend = Math.min(overlap, samples.length - lag);
    const start = Math.floor((samples.length - blend - lag) / 2);
    this.output.set(samples.subarray(0, start));
    for (let i = 0; i < blend; i++) {
      const right = i / (blend - 1);
      this.output[start + i] = Math.round(samples[start + i]! * (1 - right) + samples[start + i + lag]! * right);
    }
    this.output.set(samples.subarray(start + blend + lag), start + blend);
    return this.output.subarray(0, samples.length - lag);
  }
}
