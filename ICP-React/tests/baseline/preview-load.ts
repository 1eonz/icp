/**
 * 只测绘制压力的合成源。一个离线 Worker 模拟 16 个独立的送图时钟和逐路确认，使用匿名时标段估算输入频率。
 * 不执行 RTP、解码或 SDK 故障恢复，不访问录制。此函数序列化到本机 Playwright 响应，不能引用外部变量。
 */
export function previewLoad() {
  // 定时任务在 Worker，主线程忙时仍可记录等待确认而未发送的帧。传输使用独占缓冲。
  const source = self as unknown as {
    postMessage: (message: object, transfer?: ArrayBuffer[]) => void;
    onmessage: (event: MessageEvent) => void;
  };
  const durationMs = 10000;
  const acknowledgements: number[] = [];
  let start = 0;
  let running = false;
  type Lane = {
    picture: Uint8Array;
    intervalMs: number;
    scheduled: number;
    sent: number;
    dropped: number;
    late: number;
    pending: boolean;
    since: number;
  };
  const lanes: Lane[] = [];

  /** 以各路独立的原始期限为基准。合成线程自己没赶上的时刻单列，不冒充页面导致的在途丢弃。 */
  function tick() {
    const now = performance.now();
    const elapsed = now - start;
    let next = durationMs;
    let pending = false;
    for (const [id, lane] of lanes.entries()) {
      const last = Math.floor(Math.min(elapsed, durationMs - 0.001) / lane.intervalMs);
      if (last >= lane.scheduled) {
        lane.late += last - lane.scheduled;
        lane.scheduled = last + 1;
        // 与当前 112 路径相同，每路只保留一个未确认序号。超过一秒的旧确认不得解锁新图。
        if (lane.pending && now - lane.since < 1000) lane.dropped++;
        else {
          lane.since = now;
          lane.pending = true;
          const data = lane.picture.slice();
          data.fill(35 + (last % 150), 0, 90);
          source.postMessage({ id, seq: ++lane.sent, data }, [data.buffer]);
        }
      }
      next = Math.min(next, lane.scheduled * lane.intervalMs);
      pending ||= lane.pending;
    }
    if (elapsed < durationMs) {
      setTimeout(tick, Math.max(0, Math.ceil(start + next - performance.now())));
      return;
    }
    if (pending && elapsed < durationMs + 5000) {
      setTimeout(tick, 5);
      return;
    }
    // 结束时只回传数字。第一张开始计时，按实际墙钟（包含尾部确认）给出每路绘制速率。
    acknowledgements.sort((a, b) => a - b);
    source.postMessage({
      result: {
        elapsedMs: elapsed,
        pending,
        sent: lanes.map((lane) => lane.sent),
        dropped: lanes.map((lane) => lane.dropped),
        late: lanes.map((lane) => lane.late),
        ack95Ms: acknowledgements[Math.ceil(acknowledgements.length * 0.95) - 1],
      },
    });
  }

  /** 测量已经完成初始化和预热后的稳定阶段。每次重测重建整页与此线程，绝不复用上一轮的确认。 */
  source.onmessage = ({ data }) => {
    if (!running) {
      running = true;
      for (const { picture, fps } of data.inputs) {
        lanes.push({
          picture,
          intervalMs: 1000 / fps,
          scheduled: 0,
          sent: 0,
          dropped: 0,
          late: 0,
          pending: false,
          since: 0,
        });
      }
      start = performance.now();
      tick();
      return;
    }
    const lane = lanes[data.id];
    if (!lane?.pending || lane.sent !== data.seq) return;
    lane.pending = false;
    acknowledgements.push(performance.now() - lane.since);
  };
}
