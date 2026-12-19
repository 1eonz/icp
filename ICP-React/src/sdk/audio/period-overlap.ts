/**
 * 只处理 8 kHz 单声道、160 点的本地播放副本。在有节律的声音中寻找一个可重叠的周期。
 * 不改变设备采样率或 AudioBufferSource 的速度。没有可靠匹配时保留整包，避免误剪爆破音。
 */
const overlap = 64; // 8 ms，比较窗口完全位于同一包，不能跨代次或依赖后续包。
const minPeriod = 20; // 400 Hz
const maxPeriod = 96; // 约 83 Hz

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
    if (Math.min(powerA, powerB) < 256 ** 2 * overlap || Math.max(powerA, powerB) > 1.6 * Math.min(powerA, powerB))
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

  /** 暂停、欠载、时标变化、切换输入或销毁时清空额度，绝不携带至下一路。 */
  reset() {
    this.allowance = 0;
  }

  /** 输入须为一包 20 ms 的有声候选。非标准块不改动，调用方按缩短点数单独记账。 */
  shorten(samples: Int16Array) {
    if (samples.length !== 160) {
      this.reset();
      return samples;
    }
    this.allowance = Math.min(maxPeriod, this.allowance + 20);
    const lag = findPeriod(samples);
    if (!lag || lag > this.allowance) return samples;
    this.allowance -= lag;
    const start = Math.floor((samples.length - overlap - lag) / 2);
    this.output.set(samples.subarray(0, start));
    for (let i = 0; i < overlap; i++) {
      const right = i / (overlap - 1);
      this.output[start + i] = Math.round(samples[start + i]! * (1 - right) + samples[start + i + lag]! * right);
    }
    this.output.set(samples.subarray(start + overlap + lag), start + overlap);
    return this.output.subarray(0, samples.length - lag);
  }
}
