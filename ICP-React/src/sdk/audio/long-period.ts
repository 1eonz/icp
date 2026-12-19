/**
 * 积压时的长周期判定，只读上一包末尾 24 点和本包 160 点。原 64 点窗口在本包内最多比较 96 点偏移，
 * 再向前借 3 ms 可以核对 97～120 点的偏移。上一包只参与判断，不回写队列或已经交给声卡的内容。
 */
const windowFrames = 64;
const historyFrames = 24;
const firstLag = 97;
export const maxLongPeriod = 120;

/**
 * 两个 64 点窗口的右边缘分别是本包末尾减去一个周期和本包末尾。
 * 去除直流偏置后核对相关性、有效值与音量比例，另查实际混合部分的误差及中间未比较段的大峰值。
 * 只有两端都相近且中间没有突出的瞬态才允许用一个周期重叠，无法判定时保持原样。
 */
function similarity(previous: Int16Array, samples: Int16Array, lag: number) {
  const start = samples.length - windowFrames;
  let a = 0;
  let b = 0;
  let aa = 0;
  let bb = 0;
  let ab = 0;
  let error = 0;
  let energy = 0;
  let peak = 0;
  for (let i = start; i < samples.length; i++) {
    const index = i - lag;
    const left = index < 0 ? previous[historyFrames + index]! : samples[index]!;
    const right = samples[i]!;
    a += left;
    b += right;
    aa += left * left;
    bb += right * right;
    ab += left * right;
    if (index >= 0) {
      error += (left - right) ** 2;
      energy += left * left + right * right;
      peak = Math.max(peak, Math.abs(left), Math.abs(right));
    }
  }
  const powerA = aa - (a * a) / windowFrames;
  const powerB = bb - (b * b) / windowFrames;
  const low = Math.min(powerA, powerB);
  // 对齐原 256 RMS 和 1.6 倍功率比。混合区实际平方差还须不超过两侧总能量的十分之一。
  if (low < 256 ** 2 * windowFrames || Math.max(powerA, powerB) > 1.6 * low || error > energy * 0.1) return 0;
  const score = (ab - (a * b) / windowFrames) / Math.sqrt(powerA * powerB);
  if (score <= 0.94) return 0;
  // 未参与重叠的中段如有比两端峰值高出一半的采样，可能包含短促起音，本包不作缩短。
  for (let i = samples.length - lag; i < lag; i++) if (Math.abs(samples[i]!) > peak * 1.5) return 0;
  return score;
}

/** 每路一份短历史。只允许上一包未缩短、连续、有足够能量并且已经攒足额度的包参与判断。 */
export class LongPeriod {
  private readonly previous = new Int16Array(historyFrames);
  private ready = false;

  /** 暂停、遇到弱音、已缩短、退出严重积压区间或停止时断开历史。 */
  reset() {
    if (this.ready) this.previous.fill(0);
    this.ready = false;
  }

  /** 返回应缩短的采样数或零。先找出可信峰值再核对额度，避免把额度边缘误认为周期。 */
  match(samples: Int16Array, allowance: number) {
    let best = 0;
    let peak = 0;
    if (this.ready && allowance >= firstLag) {
      for (let lag = firstLag; lag <= maxLongPeriod; lag++) {
        const score = similarity(this.previous, samples, lag);
        if (score > peak) {
          peak = score;
          best = lag;
        }
      }
    }
    if (best && best <= allowance) {
      this.reset();
      return best;
    }
    this.previous.set(samples.subarray(samples.length - historyFrames));
    this.ready = true;
    return 0;
  }
}
