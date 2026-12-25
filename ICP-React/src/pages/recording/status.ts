/** 本地观察窗口只作提示，不能据此发起真实重拨、重启解码器或判断网络故障。 */
import type { RecordingSummary } from '../../runtime/mock/recording/format';
import type { ReplayStats } from '../../runtime/mock/recording/sdk';

/**
 * 监控墙均值按路等权，少于两张成功绘制的路还没有可用时间间隔，不给整墙报出虚高的均值。
 * 丢弃率使用同一批 Worker 数字中的累计丢弃 / 累计解码，不能从不同采样时刻的送达量相减。
 */
export function summarizeReplay(rows: readonly ReplayStats[]) {
  if (!rows.length) return null;
  const decoded = rows.reduce((sum, row) => sum + row.decoded, 0);
  const dropped = rows.reduce((sum, row) => sum + row.dropped, 0);
  const ready = rows.every((row) => row.drawn > 1);
  const rates = rows.map((row) => row.meanFps);
  return {
    visible: rows.filter((row) => row.drawn > 0).length,
    total: rows.length,
    average: ready ? (rates.reduce((a, b) => a + b, 0) / rows.length).toFixed(1) : '—',
    minimum: ready ? Math.min(...rates).toFixed(1) : '—',
    dropRate: decoded ? ((dropped * 100) / decoded).toFixed(1) + '%' : '—',
    sampled: rows.reduce((sum, row) => sum + row.sampled, 0),
  };
}

/**
 * 先区分主动控制和输入结束，再看解码、送达与绘制。长 GOP 的画面在参数集到达前可能没有任何输出，
 * 不能用统一的几秒门限宣称黑屏。绘制成功也不能保证浏览器合成器已提交到物理屏幕。
 */
export function describeReplay(
  route: RecordingSummary,
  stats: ReplayStats | undefined,
  paused: boolean,
  now: number,
  stopped = false,
) {
  if (!stats) return '待回放';
  if (stats.failed) return '媒体链路异常';
  if (stats.done) return stats.drawn ? '输入结束' : '结束时未出图';
  if (stopped) return '已停止';
  if (paused) return '已暂停输入';
  if (!stats.packets) return '等待首包';
  // 从最后一次有进展的观测点起算，主动恢复后的三个自然秒留给下一次低频采样。
  // 浏览器后台可能同时推迟多处计时，只报告最上游的空窗，不能据此断言故障原因。
  const since = now - 3000;
  const inspect = !(stats.resumedMs > since);
  if (inspect && stats.lastInputMs <= since) return '超过 3 秒无新输入';
  if (!stats.ready && !stats.received) return '解码器准备中';
  if (inspect && stats.lastPacketMs <= since) return '超过 3 秒无新解码入包';
  if (!stats.received && !stats.decoded) {
    if (route.firstConfigMs === null || stats.positionMs < route.firstConfigMs) return '等待参数集';
    return '等待首张解码输出';
  }
  if (inspect && stats.decoded && stats.lastDecodeMs <= since) return '超过 3 秒无新解码';
  if (inspect && stats.received && stats.lastReceivedMs <= since) return '超过 3 秒无新送达';
  if (!stats.received) return '等待页面接收';
  if (!stats.drawn) return '收到帧，尚未绘制';
  if (inspect && stats.lastDrawMs <= since) return '超过 3 秒无新绘制';
  return '回放中';
}

/**
 * 最后一包送到收包线程后，排队的分片、解码输出与页面确认仍可能在途。至少观察到一次新的线程采样，
 * 且所有路的可见进度静止 1.2 秒才收尾。十秒仍有积压时明确提示本轮不完整，不能再自动重开。
 * 这里只估计离线回放的收尾时机，不向原生解码器填包或强制 flush，也不修改 SDK 的停流超时。
 */
export function replayTail(rows: readonly ReplayStats[], inputEndedMs: number, nowMs: number) {
  const quietBefore = nowMs - 1200;
  const quiet =
    inputEndedMs <= quietBefore &&
    rows.every(
      (row) =>
        row.lastReportMs > inputEndedMs &&
        !row.pending &&
        // 会议最后一个包也可能是声音，保留其 PCM 到达后的观察时间，不让视频先结束触发提前关窗。
        Math.max(row.lastPacketMs, row.lastDecodeMs, row.lastReceivedMs, row.lastDrawMs, row.lastPcmMs ?? 0) <=
          quietBefore,
    );
  if (quiet) return 'complete';
  return nowMs - inputEndedMs >= 10000 ? 'timeout' : 'waiting';
}
