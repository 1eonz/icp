/**
 * 按调用方显式提供的时钟频率，将有回绕位数的媒体时间戳展开为单调微秒值。
 * 输入可以是 Wasm i32 的有符号表示，也可以是对应的无符号整数。此模块不猜测时钟频率，
 * 每个媒体会话单独创建实例，并由上层在流代次变化时重置。当前仍是隔离候选，不接旧 Worker。
 */
export interface MediaTimestampOptions {
  /** 原始媒体时钟频率，单位 ticks/second，必须由已验证的解码源或协议明确提供。 */
  clockRateHz: number;
  /** 时间戳回绕位数，WebAssembly i32 默认值为 32。 */
  wrapBits?: number;
}

/**
 * 在同一会话内展开媒体时间戳并换算为微秒。重复或迟到样本只返回其对应时刻，不回退已记录的最新代次。
 */
export class MediaTimestampUnwrapper {
  private readonly clockRateHz: number;
  private readonly modulus: number;
  private readonly halfRange: number;
  private latestUnwrappedTicks?: number;

  constructor({ clockRateHz, wrapBits = 32 }: MediaTimestampOptions) {
    if (!Number.isFinite(clockRateHz) || clockRateHz <= 0) throw new Error('媒体时钟频率必须为正数');
    if (!Number.isInteger(wrapBits) || wrapBits < 2 || wrapBits > 32)
      throw new Error('媒体时间戳回绕位数必须为 2 至 32');

    this.clockRateHz = clockRateHz;
    this.modulus = 2 ** wrapBits;
    this.halfRange = this.modulus / 2;
  }

  /**
   * 展开一枚有符号或无符号时间戳并返回微秒值。输入范围外或小数会抛错，
   * 无效值哨兵必须由调用方先过滤，不能让哨兵污染该会话的时钟状态。
   */
  unwrap(rawTimestamp: number) {
    if (!Number.isInteger(rawTimestamp)) throw new Error('媒体时间戳必须为整数');
    if (rawTimestamp < -this.halfRange || rawTimestamp >= this.modulus) throw new Error('媒体时间戳超出配置位数');

    const wrappedTicks = rawTimestamp < 0 ? rawTimestamp + this.modulus : rawTimestamp;
    if (this.latestUnwrappedTicks === undefined) {
      this.latestUnwrappedTicks = wrappedTicks;
      return this.toMicroseconds(wrappedTicks);
    }

    // 在相邻回绕代次中选择与最近有效时刻距离最短的候选。正常媒体流的相邻有效帧
    // 不会相隔半个计数范围，因此该判断可区分计数器回绕和少量乱序的迟到数据。
    let unwrappedTicks = wrappedTicks + Math.floor(this.latestUnwrappedTicks / this.modulus) * this.modulus;
    const difference = unwrappedTicks - this.latestUnwrappedTicks;
    if (difference > this.halfRange) unwrappedTicks -= this.modulus;
    else if (difference < -this.halfRange) unwrappedTicks += this.modulus;

    // 重复值不改变时钟锚点，迟到值也只作为旧时刻返回，避免后续正常帧错误地续接旧代次。
    if (unwrappedTicks > this.latestUnwrappedTicks) this.latestUnwrappedTicks = unwrappedTicks;
    return this.toMicroseconds(unwrappedTicks);
  }

  /** 新流、解码器重建或明确的媒体时钟重置必须清除上代锚点。 */
  reset() {
    this.latestUnwrappedTicks = undefined;
  }

  /** 将时钟 tick 换算成微秒，保留亚采样精度供缓冲层裁切重叠数据。 */
  private toMicroseconds(ticks: number) {
    return (ticks * 1_000_000) / this.clockRateHz;
  }
}
