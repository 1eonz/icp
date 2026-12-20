/**
 * 只保护 16 个播放器的独立显示测量。与含 RTP 和解码 Worker 的分档测试分开，不能据此降低完整链预算。
 * Windows 由 Node 侧轮询系统计数器，页面或图形进程暂时无响应时也能主动关闭本次测试页。
 */
import { freemem } from 'node:os';
import { memoryBlock, watchMemory } from './ladder-memory.ts';

/** 缺省仍是 1080p。小尺寸组可分辨是否进入原本大于两倍的中间缩放路径，不覆盖高分辨率报告。 */
export function wallResolution(value = '1080') {
  if (!['360', '540', '720', '1080'].includes(value)) throw new Error('单独显示只接受 360、540、720、1080');
  const height = Number(value);
  return { width: (height * 16) / 9, height };
}

type Reading = { availableMiB: number; commitMiB: number | null };

/**
 * 本机 1080p 独立显示曾消耗约 3 GiB 提交余量。360p 首轮的系统余量也从 3544 降到 2435 MiB，
 * 不能把浏览器、播放器和系统其它并发占用全按输入像素折算。先留 1280 MiB 固定余量，
 * 另按面积预留至多 2304 MiB，1080p 合计仍为 3584 MiB。两项都是本机保护估算，不能当作播放器用量。
 * 开始后沿用分档测试的整机运行底线，不把启动预留再扣一遍。
 * 其它系统无 Windows 提交计数器，只检查真实物理余量，报告以 null 明示缺项。
 */
export function wallMemoryBlock(memory: Reading, height: number, starting: boolean, windows: boolean) {
  const reserve = starting ? 1280 + Math.ceil(2304 * (height / 1080) ** 2) : 0;
  if (windows) {
    const reason = memoryBlock(memory);
    if (reason) return reason;
    if (memory.commitMiB! < 3072 + reserve) return '启动前提交余量低于 ' + (3072 + reserve) + ' MiB';
  }
  if (memory.availableMiB < 1792 + reserve) return '可用物理内存低于 ' + (1792 + reserve) + ' MiB';
  return '';
}

/** 不保存浏览器对象。首次越线立即登记原因并通知调用方，最终必须由调用方在 finally 停止计数器。 */
export function monitorWall(height: number, stop: () => void) {
  const system = process.platform === 'win32' ? watchMemory() : null;
  const samples: (Reading & { elapsedMs: number })[] = [];
  let startedAt = 0;
  let timer: NodeJS.Timeout | undefined;
  let reason = '';
  /** 系统读数和停止原因一起保存。停止后避免重复调用 close 或覆盖首次触发值。 */
  function sample(starting = false) {
    if (reason) return;
    const memory = system?.read() ?? { availableMiB: Math.floor(freemem() / 1024 ** 2), commitMiB: null };
    // Node 侧从首次检查开始计时。页面另有自己的时钟原点，不能用二者的绝对值逐帧相减。
    samples.push({ ...memory, elapsedMs: Math.round(performance.now() - startedAt) });
    reason = wallMemoryBlock(memory, height, starting, !!system);
    if (!starting && reason) stop();
  }
  return {
    async begin() {
      await system?.ready();
      startedAt = performance.now();
      sample(true);
      if (!reason) timer = setInterval(sample, 250);
      return reason;
    },
    summary() {
      return { reason, samples };
    },
    dispose() {
      clearInterval(timer);
      system?.dispose();
    },
  };
}
