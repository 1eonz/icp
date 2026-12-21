/**
 * 硬编码时延和队列只用于本地诊断。保留最近两个 1024 样本区间的上界，分段淘汰，
 * 避免每帧移动大数组，也避免开几小时会议后在挂断的一瞬间排序所有历史帧。
 */
const segment = 1024;

/** 输入事件含时间戳、方向和本机时钟，队列样本为原始待编码帧数。均不持有媒体帧。 */
export function recordSample(group, value) {
  if (group.all.length >= 2 * segment) group.all.splice(0, segment);
  group.all.push(value);
}

/** 汇总同一有限窗口内的数值。重复请求报告不得重复累加，空窗口保留未就绪语义。 */
function summarize(group, values) {
  if (!values.length) return;
  group.min = Math.min(...values);
  group.max = Math.max(...values);
  group.sum = values.reduce((total, value) => total + value, 0);
  return { count: values.length, min: group.min, avg: group.sum / values.length, max: group.max };
}

/** 输入输出按原生时间戳配对，窗口边界落单的样本不参与毫秒时延统计。 */
export function encodingReport(events, delays) {
  const sorted = events.all.slice().sort((a, b) => a.timestamp - b.timestamp || a.output - b.output);
  delays.all.length = 0;
  for (let i = 1; i < sorted.length; i++) {
    const before = sorted[i - 1],
      after = sorted[i];
    if (before.output === 0 && after.output === 1 && before.timestamp === after.timestamp)
      delays.all.push([after.timestamp, after.time - before.time]);
  }
  return summarize(
    delays,
    delays.all.map((entry) => entry[1]),
  );
}

/** 队列的四分位和中位数采用数值排序与相邻样本插值。只排序副本，不能打乱下一次淘汰的先后顺序。 */
export function queueReport(queue) {
  const sorted = queue.all.slice().sort((a, b) => a - b);
  const summary = summarize(queue, sorted);
  if (!summary) return;
  function quantile(fraction) {
    const position = (sorted.length - 1) * fraction;
    const start = Math.floor(position);
    return sorted[start] + (sorted[Math.ceil(position)] - sorted[start]) * (position - start);
  }
  return { ...summary, fquart: quantile(0.25), median: quantile(0.5), tquart: quantile(0.75) };
}
