/**
 * 十六路独立解码的排队证据。供 Playwright 的 Node 侧及离线汇总共用，浏览器页面只返回纯数字。
 * 这里的队列是 WebCodecs 尚未取走的输入。正在解码的帧可能已经出队，不能用已送减已出替代。
 */
export interface QueueOverflow {
  lane: number;
  atMs: number;
  queued: number;
  submitted: number;
  decoded: number;
}

// 对应 16 路、每秒 25 帧、最多投放 10 秒的固定短测。只核对证据，不改变生产解码策略。
const lanes = 16;
const queueLimit = 25;
const maxSubmitted = 250;

/**
 * 中止也要保留发生在哪一路、何时以及当时的进度，便于比较原件和组合版。
 * JSON 来自本机文件，只输出经过核验的有限整数，不将页面异常、设备标识或任意文字转抄到汇总里。
 */
export function describeQueueOverflow(sample: QueueOverflow) {
  const { lane, atMs, queued, submitted, decoded } = sample;
  if (
    ![lane, atMs, queued, submitted, decoded].every(Number.isSafeInteger) ||
    lane < 1 ||
    lane > lanes ||
    atMs < 0 ||
    queued <= queueLimit ||
    submitted > maxSubmitted ||
    decoded < 0 ||
    queued > submitted - decoded
  )
    throw new Error('解码排队中止记录的路号、时间或帧数无效');
  return `第 ${lane} 路在 ${atMs} ms 时排队 ${queued} 帧，超过一秒输入量。已送 ${submitted}，已输出 ${decoded}`;
}

/**
 * 汇总成功样本只看各路实际观察到的峰值。旧报告整组没有计数时显示缺项，
 * 部分通道缺失或已触及中止条件则拒绝整组，防止把断裂的样本算作成功。
 */
export function peakQueueDepth(values: { peak?: number }[]) {
  if (values.every((lane) => lane.peak === undefined)) return null;
  let maximum = 0;
  for (const { peak } of values) {
    if (peak === undefined || !Number.isSafeInteger(peak) || peak < 0 || peak > queueLimit)
      throw new Error('独立解码队列峰值缺失、无效或超过 25 帧');
    maximum = Math.max(maximum, peak);
  }
  return maximum;
}
