/**
 * 多路分档的可选计数器。仅用于锁定的 .090 合成 H.264 输入，分别观察解码线程收到的 RTP 帧尾、
 * 组帧完成、浏览器接受解码、输出和转移到页面。通过 Playwright 读取，不增加业务消息或确认。
 */
import type { Page } from '@playwright/test';
import { createFrameWindow } from '../../src/runtime/media/frame-window';
import type { DeliverySnapshot } from './delivery-timing';
import { substitute } from './media-fixture';

/**
 * 每个解码 Worker 各有一份，整段函数会序列化到隔离响应中，不能依赖模块外的变量。
 * 时间戳只用作本路输入输出的匹配键。延迟用同一线程的单调时钟计算，包含浏览器排队和回调调度。
 * 最多保存 128 个数字对，超过原队列保护的 50 帧仍能观测在途请求，持续无输出也不会无限增长。
 */
export function createDecodeProbe(now = () => performance.now()) {
  const pending = new Map<number, number>();
  let started = now();
  /** 按采样区间归零。跨边界的已提交帧保留时间，直到回调、淘汰或本路线程退出。 */
  function counters() {
    return {
      markers: 0,
      inputSkippedMarkers: 0,
      drainSkippedMarkers: 0,
      assembled: 0,
      queueDrops: 0,
      waitKeyDrops: 0,
      queueResumes: 0,
      submitted: 0,
      keys: 0,
      output: 0,
      transferred: 0,
      // 只在明确选用离屏画布的固定源实验中增加。未启用为零，不当作等价的零耗时转换。
      prepared: 0,
      fallback: 0,
      prepareMs: 0,
      maxPrepareMs: 0,
      queuePeak: 0,
      pendingStart: pending.size,
      pendingPeak: pending.size,
      evicted: 0,
      unmatched: 0,
      totalMs: 0,
      maxMs: 0,
    };
  }
  let current = counters();
  return {
    /** 只读取当前统计对象。切换采样区间时丢弃旧统计，避免预热值污染稳定期。 */
    get counts() {
      return current;
    },
    /** 在原生 decode 正常返回后记录。decodeQueueSize 只表示尚未处理的请求，可能小于未输出帧数。 */
    submit(timestamp: number, key: boolean, queue: number) {
      current.submitted++;
      if (key) current.keys++;
      current.queuePeak = Math.max(current.queuePeak, queue);
      // 合成流时间戳逐帧递增。重复使用时剔除旧样本，不能把旧提交误算成新帧的耗时。
      if (pending.delete(timestamp)) current.evicted++;
      if (pending.size >= 128) {
        pending.delete(pending.keys().next().value!);
        current.evicted++;
      }
      pending.set(timestamp, now());
      current.pendingPeak = Math.max(current.pendingPeak, pending.size);
    },
    /** 输出回调刚进入时取时间戳，不持有 VideoFrame。未匹配的输出单列，不把缺失耗时算成零。 */
    output(timestamp: number) {
      current.output++;
      const sent = pending.get(timestamp);
      if (sent === undefined) {
        current.unmatched++;
        return;
      }
      pending.delete(timestamp);
      const elapsed = now() - sent;
      current.totalMs += elapsed;
      current.maxMs = Math.max(current.maxMs, elapsed);
    },
    /** 返回刚结束区间的原始计数和耗时。预热与稳定期都用此入口，避免混用页面与 Worker 的时间原点。 */
    take() {
      const end = now();
      const matched = current.output - current.unmatched;
      const sample = {
        ...current,
        pendingEnd: pending.size,
        elapsedMs: end - started,
        meanMs: matched ? current.totalMs / matched : null,
      };
      started = end;
      current = counters();
      return sample;
    },
  };
}

/** 在 .090 解码线程的原分支旁计数。只对模拟器固定负载 102 的帧尾位计数，包数与帧数不可混用。 */
export function traceWorker(source: string, windowed = false, timing = false) {
  const anchors = [
    ['const rtpPt = output[1] & 0x7F;', 'if (rtpPt === 102 && (output[1] & 128)) trace.counts.markers++;'],
    ['g_beforeDecodeTimestamp = timestamp;', 'trace.counts.assembled++;'],
    ['g_realtimeDropCount++;', 'trace.counts.queueDrops++;'],
    ['g_waitKeyDropCount++;', 'trace.counts.waitKeyDrops++;'],
    ['if (queueSize <= REALTIME_RESUME_QUEUE_FRAMES) {', 'trace.counts.queueResumes++;'],
    ['frameDecData: videoFrame, size: 0, cid: g_cid}, [videoFrame]);', 'trace.counts.transferred++;'],
  ] as const;
  for (const [anchor, count] of anchors) source = substitute(source, anchor, anchor + '\n' + count);
  // 入口和排水各自都有按墙钟跳过旧包的逻辑。只对被跳过的 102 帧尾计数，不能拿分片数抵扣帧数。
  const split = source.indexOf('function realtimeRtpDrainGuard(pkt)');
  if (split < 0) throw new Error('缺少 RTP 排水保护入口');
  const decision = 'return realtimeRtpDropDecision(pkt, lagMs);';
  const observe = (counter: string) =>
    'const skipped = realtimeRtpDropDecision(pkt, lagMs);\n' +
    'if (skipped && (pkt[1] & 127) === 102 && (pkt[1] & 128)) trace.counts.' +
    counter +
    '++;\nreturn skipped;';
  source =
    substitute(source.slice(0, split), decision, observe('inputSkippedMarkers')) +
    substitute(source.slice(split), decision, observe('drainSkippedMarkers'));
  // 模拟器按 1000 + 窗口下标分配 cid。仅返回下标，不能假设不同浏览器以同一顺序列出 Worker。
  return (
    source +
    '\nconst trace = self.icpDecodeProbe = (' +
    createDecodeProbe.toString() +
    ')();' +
    '\nself.icpTakeDecode = (final) => ({ index: g_cid - 1000, ...trace.take()' +
    (windowed ? ', delivery: { ...delivery.stats }' : '') +
    (timing ? ', timing: final ? timing.snapshot() : undefined' : '') +
    ' });\n'
  );
}

/** 只在浏览器真正接受压缩帧后计数。跳过、未配置、异常与等待首个关键帧都不会被算作提交成功。 */
export function traceCodec(source: string) {
  const submit = 'this.decoder.decode(encodedChunk);';
  const output = 'output: frame => {';
  const script = substitute(
    source,
    submit,
    submit + '\nself.icpDecodeProbe.submit(encodedChunk.timestamp, isKeyFrame, this.decoder.decodeQueueSize);',
  );
  return substitute(script, output, output + '\nself.icpDecodeProbe.output(frame.timestamp);');
}

type Sample = ReturnType<ReturnType<typeof createDecodeProbe>['take']> & {
  index: number;
  delivery?: ReturnType<typeof createFrameWindow>['stats'];
  timing?: DeliverySnapshot;
};

/**
 * 默认只修改已有 131 协商成功后的在途限制。startup 在已知双方都参与的测试页提前约束首批发送，
 * 只让第一张图先交给页面，收到首条确认后与三帧组相同。不能向未知版本的旧页面启用。
 * 记录发送必须放在 postMessage 成功之后，原业务帧、转移列表、失败分支和 YUV 130 不变。
 * delivery 的峰值和超时为整段建链累计，包括预热，避免掩盖刚启动的峰值。
 */
export function withFrameWindow(source: string, capacity: 2 | 3, timing = false, startup = false) {
  const gate = 'g_demuxThrottleEnabled && g_demuxInFlight && (now - g_demuxInFlightSince) < DEMUX_INFLIGHT_TIMEOUT_MS';
  const ack = 'g_demuxThrottleEnabled = true;';
  const sent = 'frameDecData: videoFrame, size: 0, cid: g_cid}, [videoFrame]);';
  const decision = startup
    ? 'delivery.blocked(now, !g_demuxThrottleEnabled)'
    : 'g_demuxThrottleEnabled && delivery.blocked(now)';
  let script = substitute(source, gate, decision);
  script = substitute(
    script,
    ack,
    ack + '\ndelivery.acknowledge(event.data.seq === undefined ? g_demuxInFlightSeq : event.data.seq);',
  );
  const condition = startup ? '' : 'if (g_demuxThrottleEnabled) ';
  script = substitute(script, sent, sent + '\n' + condition + 'delivery.sent(g_demuxInFlightSeq, now);');
  const observer = timing ? ', seq => timing.expire(seq)' : '';
  return (
    script +
    '\nconst delivery = (' +
    createFrameWindow.toString() +
    ')(DEMUX_INFLIGHT_TIMEOUT_MS, ' +
    capacity +
    observer +
    ');\n'
  );
}

/**
 * 只改变隔离组的原有两个队列水位。25 fps 的 12 帧约占 480 ms 媒体时间，取一半为恢复水位。
 * 仍按原逻辑超过上限才跳过依赖帧，回落且等到关键帧才恢复。水位过低会长时间等关键帧，
 * 因此必须核对最长绘制间隔、丢弃和恢复次数，不能把水位解释成端到端延迟的上限。
 */
export function withShortQueue(source: string) {
  const entry = substitute(source, 'const REALTIME_DROP_QUEUE_FRAMES = 50;', 'const REALTIME_DROP_QUEUE_FRAMES = 12;');
  return substitute(entry, 'const REALTIME_RESUME_QUEUE_FRAMES = 25;', 'const REALTIME_RESUME_QUEUE_FRAMES = 6;');
}

/** 每个稳定区间只在首尾读取计数。缺一路、同号重复或重建都拒绝合并，避免把跨线程结果错误相减。 */
export async function beginDecodeSample(page: Page, count: number) {
  const workers = page.workers().filter((worker) => worker.url().includes('video.play.worker.js'));
  if (workers.length !== count) throw new Error('解码线程数与窗口数不符');
  async function read(final: boolean) {
    const rows = await Promise.all(
      workers.map((worker) =>
        worker.evaluate(
          (last) => (globalThis as typeof globalThis & { icpTakeDecode: (end: boolean) => Sample }).icpTakeDecode(last),
          final,
        ),
      ),
    );
    rows.sort((a, b) => a.index - b.index);
    if (rows.some((row, index) => row.index !== index || !(row.elapsedMs > 0)))
      throw new Error('解码采样编号或时长异常');
    return rows;
  }
  await read(false);
  return () => read(true);
}
