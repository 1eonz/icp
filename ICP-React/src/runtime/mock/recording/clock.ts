/**
 * 一条录制对应一个收包线程、一个单调时钟和最多一个待执行任务。只使用采集相对毫秒，
 * 视频的 90 kHz 时标与会议 PCMU 的 8 kHz 时标原样送入同一连接。音视频混排只能按文件到达顺序，
 * 不能直接比较两种 RTP 时标，也不能用各路首包归零后的时刻推算跨路相位。
 */
export interface ReplayProgress {
  packets: number;
  positionMs: number;
  done: boolean;
}

/**
 * 输入已由 format.ts 校验并改写同步源。发送前切出独占 ArrayBuffer，允许真实收包线程把它转移给解码器。
 * 同时到期的分片一次发送，后台长时间积压时每批最多 128 包，让停止和端口交接有机会执行。
 * 暂停只冻结本地输入，恢复时补偿暂停时长，不突发补送暂停期间的整段素材。
 */
export function replayPackets(
  body: ArrayBuffer,
  feed: (bytes: ArrayBuffer) => void,
  report: (progress: ReplayProgress) => void,
) {
  const view = new DataView(body);
  let start = performance.now();
  let pausedAt: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let cursor = 0;
  let packets = 0;
  let last = -Infinity;
  let positionMs = 0;

  /** 只要还没到下一包就按剩余时间设置闹钟，绝不按上一轮执行结束时刻累加延时。 */
  function tick() {
    timer = undefined;
    if (stopped || pausedAt !== undefined) return;
    const now = performance.now();
    let waitMs = 0;
    for (let n = 0; n < 128 && cursor < body.byteLength; n++) {
      const targetMs = view.getFloat64(cursor + 4, true);
      waitMs = targetMs - (now - start);
      if (waitMs > 0) break;
      const offset = cursor + 12;
      cursor = offset + view.getUint32(cursor, true);
      feed(body.slice(offset, cursor));
      packets++;
      positionMs = Math.round(targetMs);
      if (stopped || pausedAt !== undefined) return;
    }
    const done = cursor === body.byteLength;
    if (done || now - last >= 500) {
      last = now;
      report({ packets, positionMs, done });
    }
    if (!done && !stopped && pausedAt === undefined) timer = setTimeout(tick, Math.max(0, Math.ceil(waitMs)));
  }

  timer = setTimeout(tick, 0);
  return {
    /** 暂停和继续都可重复调用，结束后的输入不能因迟到的恢复消息重复送出。 */
    pause(value: boolean) {
      if (stopped || cursor === body.byteLength || value === (pausedAt !== undefined)) return;
      if (value) {
        pausedAt = performance.now();
        clearTimeout(timer);
      } else if (pausedAt !== undefined) {
        start += performance.now() - pausedAt;
        pausedAt = undefined;
        timer = setTimeout(tick, 0);
      }
    },
    /** 收包线程按正常 101 出口撤销时钟并放弃对录制体的持有。 */
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
