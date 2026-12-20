/**
 * 本机分档专项。以解码线程实例、模拟窗口下标和原始 115 序号配对，分开核算发送、页面消费和确认返回。
 * 两端只留数字，绝不附加业务字段或持有 VideoFrame。跨线程时钟以 performance.timeOrigin 对齐，
 * 允许浏览器计时精度带来的微小倒序。确认往返时间直接在解码线程计算。
 */
import { substitute } from './media-fixture';

export interface PageTiming {
  seq: number;
  received: number;
  closed?: number;
}
interface WorkerTiming {
  seq: number;
  sent: number;
  ack?: number;
  expired?: number;
}
export interface DeliverySnapshot {
  end: number;
  burst: number;
  sent: WorkerTiming[];
  overflow: number;
}

/** 随解码线程创建，退出时释放。首条确认前的突发单列，保留最早的序号，达到上限则报告无法完整核对。 */
export function createDeliveryTiming(limit: number, now = () => performance.timeOrigin + performance.now()) {
  const sent = new Map<number, WorkerTiming>();
  let negotiated = false;
  let burst = 0;
  let overflow = 0;
  return {
    /** 只有原 postMessage 成功才记入。传入调用前的单调时刻，覆盖序列化和排队耗时。 */
    transfer(seq: number, time: number) {
      if (!negotiated) burst++;
      if (sent.size >= limit || sent.has(seq)) {
        overflow++;
        return;
      }
      sent.set(seq, { seq, sent: time });
    },
    /** 只记第一次确认，乱序或重复到达时不覆盖已匹配的时刻。 */
    acknowledge(seq: number) {
      negotiated = true;
      const record = sent.get(seq);
      if (record) record.ack ??= now();
    },
    /** 超时让位只表示限流名额已可复用，继续保留原序号以便确认迟到时复核。 */
    expire(seq: number) {
      const record = sent.get(seq);
      if (record) record.expired = now();
    },
    /** 与 Worker 计数在同一个任务中读取，截止后才到页面的帧在报告中仍视为未观察到。 */
    snapshot(): DeliverySnapshot {
      return { end: now(), burst, sent: [...sent.values()], overflow };
    },
  };
}

/** 原地排序后取最近秩 P50、P95 和最大值，单位毫秒。交付和绘制间隔均用此口径，缺测返回 null。 */
export function latency(values: number[]) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const at = (p: number) => Number(values[Math.ceil(values.length * p) - 1]!.toFixed(2));
  return {
    count: values.length,
    median: at(0.5),
    p95: at(0.95),
    max: at(1),
    negative: values.filter((v) => v < 0).length,
  };
}

/**
 * 按成功交出的帧序号查找本路页面记录。页面在 Worker 快照之后读取，不能混入晚于截止时刻的接收与关闭。
 * 用发送方自身时钟判断超时。跨线程阶段保留负差计数，不用取绝对值等方式掩盖时钟误差。
 */
export function summarizeDelivery(worker: DeliverySnapshot, page: PageTiming[]) {
  const bySeq = new Map(page.map((item) => [item.seq, item]));
  if (bySeq.size !== page.length || worker.overflow) throw new Error('序号重复或时间记录已满，无法核对本路交付');
  let unseen = 0;
  let open = 0;
  const toPage: number[] = [];
  const consume: number[] = [];
  const toWorker: number[] = [];
  const roundTrip: number[] = [];
  const expired = [];
  for (const item of worker.sent) {
    const match = bySeq.get(item.seq);
    const arrived = match && match.received <= worker.end ? match : undefined;
    const closed = arrived?.closed !== undefined && arrived.closed <= worker.end ? arrived.closed : undefined;
    if (item.ack !== undefined) roundTrip.push(item.ack - item.sent);
    if (item.expired !== undefined) {
      // 只记录本地合成包序号和相对耗时，不落盘绝对时钟、真实会话号或媒体数据。
      const offset = (time?: number) => (time === undefined ? null : Math.round(time - item.sent));
      expired.push({
        seq: item.seq,
        expireMs: offset(item.expired),
        receiveMs: offset(arrived?.received),
        closeMs: offset(closed),
        ackMs: offset(item.ack),
      });
    }
    if (!arrived) {
      unseen++;
      continue;
    }
    toPage.push(arrived.received - item.sent);
    if (closed === undefined) {
      open++;
      continue;
    }
    consume.push(closed - arrived.received);
    if (item.ack !== undefined) toWorker.push(item.ack - closed);
  }
  return {
    sent: worker.sent.length,
    beforeFirstAck: worker.burst,
    unseen,
    open,
    expired,
    toPageMs: latency(toPage),
    consumeMs: latency(consume),
    toWorkerMs: latency(toWorker),
    roundTripMs: latency(roundTrip),
  };
}

/** 在已校验摘要的 Worker 响应中插入时间观察点。原 115 转移列表和 131 内容逐字保留。 */
export function withDeliveryTiming(source: string, limit: number) {
  const start = 'self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA, seq: g_demuxInFlightSeq,';
  const end = 'frameDecData: videoFrame, size: 0, cid: g_cid}, [videoFrame]);';
  const ack = 'g_demuxThrottleEnabled = true;';
  let script = substitute(source, start, 'const sentAt = performance.timeOrigin + performance.now();\n' + start);
  script = substitute(script, end, end + '\ntiming.transfer(g_demuxInFlightSeq, sentAt);');
  script = substitute(script, ack, ack + '\ntiming.acknowledge(event.data.seq);');
  return script + '\nconst timing = (' + createDeliveryTiming.toString() + ')(' + limit + ');\n';
}
