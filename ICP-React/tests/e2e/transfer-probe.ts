/**
 * 只运行于 Playwright 打开的单路原版模拟器，比较 WASM 解码线程向主线程交付一帧的代价。
 * 实验组只转移已脱离 WASM 线性内存、独占完整缓冲区的 1080p I420 副本。
 * 不转移 HEAP8 视图，不拦截压缩码流、音频、WebCodecs 或确认消息。结束后线程与测试页一起销毁。
 */
import { expect, type Page, type Worker } from '@playwright/test';

interface TransferStats {
  sent: number;
  bytes: number;
  detached: number;
  skipped: number;
  syncMs: number;
}

type ProbeScope = typeof globalThis & { icpTransferStats: TransferStats };

/**
 * 待首帧到达后找到唯一解码线程。在基线和实验组安装相同的计时逻辑。
 * postMessage 返回耗时不含接收端排队、WebGL 绘制或 WASM 解码，不能当成端到端时延。
 */
export async function observeTransfer(page: Page, transfer: boolean | 'built') {
  const workers = page.workers().filter((worker) => worker.url().includes('video.play.worker.js'));
  expect(workers).toHaveLength(1);
  const worker = workers[0]!;
  await worker.evaluate((transfer) => {
    const scope = globalThis as ProbeScope;
    const stats: TransferStats = { sent: 0, bytes: 0, detached: 0, skipped: 0, syncMs: 0 };
    scope.icpTransferStats = stats;
    scope.postMessage = new Proxy(scope.postMessage, {
      apply(original, target, args) {
        const packet = args[0];
        if (packet?.type !== 112) return Reflect.apply(original, target, args);
        const data = packet.data;
        // 这一版 handleYUVData 先用 new Uint8Array(u8s) 复制像素。只允许这个固定格式的副本。
        // built 只观察候选原本提供的转移列表。其它组遇到未知列表时拒绝结果，不能由测试替候选完成转移。
        const validArguments =
          transfer === 'built'
            ? args.length === 2 && Array.isArray(args[1]) && args[1].length === 1 && args[1][0] === data?.buffer
            : args.length === 1;
        if (
          !validArguments ||
          packet.width !== 1920 ||
          packet.height !== 1080 ||
          packet.size !== (1920 * 1080 * 3) / 2 ||
          !(data instanceof Uint8Array) ||
          !(data.buffer instanceof ArrayBuffer) ||
          data.byteOffset !== 0 ||
          data.byteLength !== packet.size ||
          data.buffer.byteLength !== packet.size
        ) {
          stats.skipped++;
          return Reflect.apply(original, target, args);
        }
        const buffer = data.buffer;
        const params = transfer === true ? [packet, [buffer]] : args;
        const startMs = performance.now();
        const result = Reflect.apply(original, target, params);
        stats.syncMs += performance.now() - startMs;
        stats.sent++;
        stats.bytes += packet.size;
        // 转移成功后，发送端底层缓冲区应立即失效。此处只取长度，不再读取像素。
        if (buffer.byteLength === 0) stats.detached++;
        return result;
      },
    });
  }, transfer);
  return worker;
}

/** 取同一线程两次快照的差值，排除预热期。保留原始计数供复核，避免单帧计时精度不足。 */
export async function readTransfer(worker: Worker) {
  return worker.evaluate(() => (globalThis as ProbeScope).icpTransferStats);
}

/** 比较发送后的所有权。主线程侧另外核对消息尺寸、消费确认和渲染调用。 */
export function transferDelta(from: TransferStats, to: TransferStats, transfer: boolean) {
  const sent = to.sent - from.sent;
  const detached = to.detached - from.detached;
  const bytes = to.bytes - from.bytes;
  const syncMs = to.syncMs - from.syncMs;
  expect(sent).toBeGreaterThan(0);
  expect(to.skipped).toBe(0);
  expect(detached).toBe(transfer ? sent : 0);
  expect(bytes).toBe(sent * ((1920 * 1080 * 3) / 2));
  return { sent, detached, bytes, syncMs, meanPostMs: Number((syncMs / sent).toFixed(4)) };
}
