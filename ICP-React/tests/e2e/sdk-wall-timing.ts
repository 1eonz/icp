/**
 * 16 路同步绘制的计时分析。只在 Playwright 的 Node 进程汇总数字，不把采样逻辑装进 SDK。
 * 浏览器用同一个 performance.now 单调时钟测量整批起点、同步绘制耗时和交给定时器的计划等待。
 * 每行对应本批开始到下一批开始，最后一批只有工作时间，不能把试验收尾误算为一次画面停顿。
 */
export interface WallBatch {
  /** 从测试开始到本批开始的毫秒数，首批可能稍大于 0。 */
  startMs: number;
  /** 复制帧句柄、调用全部播放器、统计关闭所占的同步毫秒数。 */
  workMs: number;
  /** 上述工作返回后希望等待的毫秒数，错过节拍时为零。 */
  requestedMs: number;
}

/** 按最近秩计算第 95 百分位。只排序临时数组，不破坏批次顺序。空窗口不填造零耗时。 */
function p95(values: number[]) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  return values[Math.ceil(values.length * 0.95) - 1]!;
}

/**
 * 保留历史报告的最大间隔与去首批口径，再把每次等待拆成计划部分、提前或迟到。
 * intervalMs = workMs + waitMs，waitMs = requestedMs + lateMs - earlyMs。
 * 定时器返回后的调度、合成、垃圾回收和系统负载都可能进入迟到值，不能单凭数字归因于 GPU。
 */
export function wallTiming(batches: WallBatch[], periodMs: number) {
  if (batches.length < 3) throw new Error('不足三批，无法计算去首批间隔');
  const timeline = batches.slice(0, -1).map(({ startMs, workMs, requestedMs }, index) => {
    const intervalMs = batches[index + 1]!.startMs - startMs;
    const waitMs = intervalMs - workMs;
    const skew = waitMs - requestedMs;
    return {
      batch: index + 1,
      startMs,
      intervalMs,
      workMs,
      waitMs,
      requestedMs,
      lateMs: Math.max(0, skew),
      earlyMs: Math.max(0, -skew),
    };
  });
  const worst = timeline.reduce((peak, row) => (row.intervalMs > peak.intervalMs ? row : peak));
  const after = timeline.slice(1);
  // 首个一秒窗口能包含延后到第几批发生的首次提交。第二段只统计起点已越过一秒的完整间隔。
  const steadyStartMs = 1000;
  const steady = timeline.filter((row) => row.startMs >= steadyStartMs);
  return {
    gap: worst.intervalMs,
    firstBatchMs: batches[0]!.workMs,
    worst: { batch: worst.batch, workMs: worst.workMs, waitMs: worst.waitMs, lateMs: worst.lateMs },
    p95BatchMs: p95(batches.map((row) => row.workMs)),
    afterFirst: {
      samples: after.length,
      p95GapMs: p95(after.map((row) => row.intervalMs)),
      maxGapMs: Math.max(...after.map((row) => row.intervalMs)),
      p95LateMs: p95(after.map((row) => row.lateMs)),
      stalls: after.filter((row) => row.intervalMs >= 500).length,
    },
    steady: {
      startMs: steadyStartMs,
      periodMs,
      samples: steady.length,
      p95GapMs: p95(steady.map((row) => row.intervalMs)),
      p95WorkMs: p95(steady.map((row) => row.workMs)),
      p95LateMs: p95(steady.map((row) => row.lateMs)),
      maxGapMs: steady.length ? Math.max(...steady.map((row) => row.intervalMs)) : null,
      // 两种超期可能同批发生，不能相加当作卡顿次数。长间隔单独按至少两个目标周期计数。
      workOverPeriod: steady.filter((row) => row.workMs >= periodMs).length,
      lateOverPeriod: steady.filter((row) => row.lateMs >= periodMs).length,
      longGaps: steady.filter((row) => row.intervalMs >= 2 * periodMs).length,
    },
    timeline,
  };
}
