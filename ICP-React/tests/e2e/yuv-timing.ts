/**
 * 单路软解交错对照的连续计时。只在本机模拟器启用，原 RTP 保护、112 发送参数和 130 确认均不变。
 * 页面和 Worker 分别记录数字，按 timeOrigin 对齐时钟，按原序号配对。禁止在这里持有帧或整条日志。
 */
import type { Worker } from '@playwright/test';
import { latency } from './delivery-timing';

type Delivery = { at: number; seq: number };
export interface YuvPageTimes {
  origin: number;
  feed: { at: number; ticks: number; idr: boolean }[];
  received: Delivery[];
  completedMs: number[];
  ack: Delivery[];
}
interface DecoderTimes {
  origin: number;
  sent: Delivery[];
  guards: { at: number; lagMs: number }[];
}
type DecoderScope = typeof globalThis & { icpYuvDecoderTimes: DecoderTimes };
interface Segment {
  pair: number;
  copy: boolean;
  switchedMs: number;
  startMs: number;
  endMs: number;
}

/**
 * 等首帧到达、解码器确定后安装，启动期没有发送记录的序号不用于跨线程计时。
 * 保留原方法和转移列表，结束前一次性取数字，停止后随线程一起释放。
 */
export async function observeYuvDecoder(worker: Worker) {
  await worker.evaluate(() => {
    const scope = globalThis as DecoderScope;
    const times: DecoderTimes = { origin: performance.timeOrigin, sent: [], guards: [] };
    scope.icpYuvDecoderTimes = times;
    scope.postMessage = new Proxy(scope.postMessage, {
      apply(original, target, args) {
        if (args[0]?.type !== 112) return Reflect.apply(original, target, args);
        const at = performance.now();
        const result = Reflect.apply(original, target, args);
        times.sent.push({ at, seq: args[0].seq });
        return result;
      },
    });
    // 仅记录原保护明确进入跳帧时的数字。不要开启详细日志，也不收集连接标识或其它告警。
    console.warn = new Proxy(console.warn, {
      apply(original, target, args) {
        const text = args[0];
        if (typeof text === 'string') {
          const match = /\[W\.Decoder\]\[RealtimeGuard\]\[RTP\] 墙钟延迟≈(\d+)ms > 1500ms, 丢旧帧跳到关键帧/.exec(text);
          if (match) times.guards.push({ at: performance.now(), lagMs: Number(match[1]) });
        }
        return Reflect.apply(original, target, args);
      },
    });
  });
  return () => worker.evaluate(() => (globalThis as DecoderScope).icpYuvDecoderTimes);
}

/** 按原次序取相邻间隔，单位毫秒。切片不足两张时返回空，不能用零间隔替代缺测。 */
export function yuvGaps(times: number[]) {
  return latency(times.slice(1).map((time, index) => time - times[index]!));
}

/**
 * 连续观察覆盖所有预热和两种顺序的切换。每个长间隔列出前后区段、这期间各级的事件数和原保护告警。
 * 只有阶段相关性，不根据相邻时间强行给压缩帧匹配解码输出。跨线程的小负差按实际精度单列。
 */
export function summarizeYuvTiming(page: YuvPageTimes, decoder: DecoderTimes, segments: Segment[]) {
  const offset = decoder.origin - page.origin;
  const { feed, received, completedMs, ack } = page;
  const first = feed[0];
  const last = feed.at(-1);
  if (!first || !last || feed.length < 2 || !decoder.sent.length) throw new Error('软解交错对照缺少源或发送记录');
  // 从每帧第一个包实际读出的 RTP 时间应连续递增，按无符号 32 位回绕。只接收此试验的 25 fps。
  for (const [index, item] of feed.entries()) {
    const previous = feed[index - 1];
    if (item.ticks < 0 || (previous && (item.ticks - previous.ticks) >>> 0 !== 3600))
      throw new Error('合成源的 RTP 时间戳异常');
  }
  const arrivals = new Map(received.map(({ at, seq }) => [seq, at]));
  const returns = new Map(ack.map(({ at, seq }) => [seq, at]));
  if (arrivals.size !== received.length || returns.size !== ack.length || received.length !== ack.length)
    throw new Error('112 或 130 数量不符或序号重复');
  const untilAck = received.map(({ at, seq }) => {
    const end = returns.get(seq);
    if (end === undefined || !Number.isInteger(seq) || end < at) throw new Error('原 130 确认与到页帧不匹配');
    return end - at;
  });
  // 结束前先取 Worker 快照，随后停流再取页面。少量未到页的发送另列，不能用相邻序号顶替。
  const toPage = decoder.sent.flatMap(({ at, seq }) => {
    const end = arrivals.get(seq);
    return end === undefined ? [] : [end - (at + offset)];
  });
  const feedMs = feed.map((item) => item.at);
  const idrMs = feed.filter((item) => item.idr).map((item) => item.at);
  const sentMs = decoder.sent.map((item) => item.at + offset);
  const receivedMs = received.map((item) => item.at);
  const ackMs = ack.map((item) => item.at);
  const guards = decoder.guards.map(({ at, lagMs }) => ({ at: at + offset, lagMs }));
  const round = (value: number) => Number(value.toFixed(2));
  const relative = (at: number) => round(at - first.at);
  /** 末段快照后的收尾与下一段预热分开标记，跨段停顿不记作任意单一方式的稳定值。 */
  function phase(time: number) {
    const row = segments.find((segment) => time >= segment.switchedMs && time <= segment.endMs);
    if (!row) return null;
    return { pair: row.pair, copy: row.copy, warming: time < row.startMs };
  }
  const stalls = [];
  for (let index = 1; index < completedMs.length; index++) {
    const start = completedMs[index - 1]!;
    const end = completedMs[index]!;
    if (end - start < 500) continue;
    const inside = (at: number) => at > start && at <= end;
    stalls.push({
      startMs: relative(start),
      endMs: relative(end),
      gapMs: round(end - start),
      from: phase(start),
      to: phase(end),
      fed: feedMs.filter(inside).length,
      // 距离下一张实际提交的时间。只作为关联证据，不能据此宣称某一个 RTP 包对应某一次上屏。
      idrBeforeEndMs: idrMs.filter(inside).map((at) => round(end - at)),
      sent: sentMs.filter(inside).length,
      received: receivedMs.filter(inside).length,
      ack: ackMs.filter(inside).length,
      guardLagMs: guards.filter(({ at }) => inside(at)).map(({ lagMs }) => lagMs),
    });
  }
  return {
    feedElapsedMs: relative(last.at),
    idrCount: idrMs.length,
    // 在 165 秒的试验内不会经过一整圈 90 kHz 时钟。起点随机也允许跨一次零值。
    feedDriftMs: round(last.at - first.at - ((last.ticks - first.ticks) >>> 0) / 90),
    gapMs: {
      feed: yuvGaps(feedMs),
      sent: yuvGaps(sentMs),
      received: yuvGaps(receivedMs),
      upload: yuvGaps(completedMs),
      ack: yuvGaps(ackMs),
    },
    toPageMs: latency(toPage),
    unmatched: decoder.sent.length - toPage.length,
    toAckMs: latency(untilAck),
    guards: guards.map(({ at, lagMs }) => ({ atMs: relative(at), lagMs })),
    stalls,
  };
}
