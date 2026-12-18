/**
 * 仅用于本地打包链的连续性实验。三处时间都取页面 performance.now() 的毫秒值，不拿 RTP 时钟与墙钟相减。
 * 合成源每向壳线程送完一帧、一条 115 到页、同一帧第一次 drawImage 成功时分别记账。只保留数字。
 */
import { substitute, withFeedClock } from './media-fixture';

export interface ContinuityWindow extends Window {
  icpGaps?: ReturnType<typeof createContinuity>;
}

interface Gap {
  startMs: number;
  endMs: number;
  /** 当前绘制间隔内真正完成的送帧、收到的解码帧数量，二者可能不是同一批图。 */
  feeds: number;
  arrivals: number;
  quietFeedMs: number;
  quietArrivalMs: number;
  lastFeedMs: number;
  lastArrivalMs: number;
  lastKeyFeedMs: number | null;
  feedIndex: number;
  driftMs: number;
}

/**
 * 在隔离的模拟器脚本内按轮建立固定路数的观察器。每路最多保留 limit 个完整停顿，超过仍累计并标注截断。
 * 只记录相邻两次成功绘制间的停顿。首次等待和采样结束时的尾部单列，不能臆造一个结束时刻。
 */
export function createContinuity(streams: number, cycle: number, periodMs: number, limit = 128) {
  const rows = Array.from({ length: streams }, () => ({
    firstFeedMs: null as number | null,
    lastFeedMs: 0,
    lastKeyFeedMs: null as number | null,
    lastArrivalMs: 0,
    lastDrawMs: null as number | null,
    feedCount: 0,
    arrivalCount: 0,
    drawCount: 0,
    maxFeedGapMs: 0,
    maxArrivalGapMs: 0,
    maxDrawGapMs: 0,
    feeds: 0,
    arrivals: 0,
    quietFeedMs: 0,
    quietArrivalMs: 0,
    stalls: 0,
    gaps: [] as Gap[],
  }));
  return {
    /** 原页面先分包再 postMessage。只统计已成功送出的整帧，初始化与上轮空窗不计入节拍。 */
    feed(index: number, sequence: number, key: boolean, now: number) {
      const row = rows[index]!;
      if (sequence !== row.feedCount + 1) throw new Error('送帧序号不连续');
      row.firstFeedMs ??= now;
      if (row.feedCount) row.maxFeedGapMs = Math.max(row.maxFeedGapMs, now - row.lastFeedMs);
      if (row.lastDrawMs !== null) {
        row.quietFeedMs = Math.max(row.quietFeedMs, now - Math.max(row.lastDrawMs, row.lastFeedMs));
        row.feeds++;
      }
      row.lastFeedMs = now;
      if (key) row.lastKeyFeedMs = now;
      row.feedCount = sequence;
    },
    /** 收到本路 115 后立即记账。后续被页端覆盖或关闭的帧也属于已到达，不应掩盖绘制端停顿。 */
    arrive(index: number, now: number) {
      const row = rows[index]!;
      if (row.arrivalCount) row.maxArrivalGapMs = Math.max(row.maxArrivalGapMs, now - row.lastArrivalMs);
      if (row.lastDrawMs !== null) {
        row.quietArrivalMs = Math.max(row.quietArrivalMs, now - Math.max(row.lastDrawMs, row.lastArrivalMs));
        row.arrivals++;
      }
      row.lastArrivalMs = now;
      row.arrivalCount++;
    },
    /** 把静默时长裁到相邻绘制的区间，包含末次送达至本次绘制的尾段，避免漏掉主线程停摆。 */
    draw(index: number, now: number) {
      const row = rows[index]!;
      const start = row.lastDrawMs;
      if (start !== null) {
        const duration = now - start;
        row.maxDrawGapMs = Math.max(row.maxDrawGapMs, duration);
        if (duration >= 500) row.stalls++;
        if (duration >= 500 && row.gaps.length < limit) {
          row.gaps.push({
            startMs: start,
            endMs: now,
            feeds: row.feeds,
            arrivals: row.arrivals,
            quietFeedMs: Math.max(row.quietFeedMs, now - Math.max(start, row.lastFeedMs)),
            quietArrivalMs: Math.max(row.quietArrivalMs, now - Math.max(start, row.lastArrivalMs)),
            lastFeedMs: row.lastFeedMs,
            lastArrivalMs: row.lastArrivalMs,
            lastKeyFeedMs: row.lastKeyFeedMs,
            feedIndex: (row.feedCount - 1) % cycle,
            driftMs: row.lastFeedMs - row.firstFeedMs! - (row.feedCount - 1) * periodMs,
          });
        }
      }
      row.drawCount++;
      row.lastDrawMs = now;
      row.feeds = row.arrivals = row.quietFeedMs = row.quietArrivalMs = 0;
    },
    /** 返回当轮快照。后续记录不会改变已取出的计数，无须保存任何 Worker、帧、流或画布。 */
    snapshot(now: number) {
      return {
        cycle,
        periodMs,
        rows: rows.map((row) => ({
          ...row,
          gaps: row.gaps.slice(),
          tailMs: row.lastDrawMs === null ? null : now - row.lastDrawMs,
        })),
      };
    },
  };
}

type ContinuitySample = ReturnType<ReturnType<typeof createContinuity>['snapshot']>;

/** 只统计所有路绘制空窗共同重叠至少 500 ms 的区间。彼此相邻的单路停顿不能拼成全路停顿。 */
export function commonGaps(sample: ContinuitySample) {
  const { rows } = sample;
  if (!rows.length || rows.some((row) => row.stalls !== row.gaps.length)) return null;
  let shared = rows[0]!.gaps.map(({ startMs, endMs }) => ({ startMs, endMs }));
  for (const row of rows.slice(1)) {
    const intersections: typeof shared = [];
    for (const span of shared) {
      for (const gap of row.gaps) {
        const startMs = Math.max(span.startMs, gap.startMs);
        const endMs = Math.min(span.endMs, gap.endMs);
        if (endMs - startMs >= 500) intersections.push({ startMs, endMs });
      }
    }
    shared = intersections;
  }
  return shared;
}

/** 只修改经过摘要检查的测试响应。两组使用相同观察点，只有 aligned 从首轮送帧而非开始建链计时。 */
export function withContinuity(source: string, aligned: boolean) {
  const feed = 'st.shell.postMessage({ __mockFeed: true, packets: r.packets });';
  const after = [
    'if (i === 0 && st.fedCount === 1) window.icpGaps = (' +
      createContinuity.toString() +
      ')(streams.length, source.frames.length, FRAME_MS);',
    'window.icpGaps.feed(i, st.fedCount, frame.key, performance.now());',
  ];
  return substitute(aligned ? withFeedClock(source) : source, feed, [feed, ...after].join('\n'));
}
