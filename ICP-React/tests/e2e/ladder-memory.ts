/**
 * 在 Playwright 的 Node 进程侧监测本机，不依赖页面定时器或 Chromium CDP。
 * Windows 提交余量和可用物理内存分别保护，读数缺失时拒绝启动下一档。
 */
import { spawn } from 'node:child_process';
import { freemem } from 'node:os';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';

const mib = 1024 ** 2;
// 常驻一个计数器读进程，避免每秒启动 PowerShell 影响播放。父进程退出时停止，正常收尾由 dispose 负责。
const counter = [
  "$ErrorActionPreference = 'Stop'",
  "$limit = [System.Diagnostics.PerformanceCounter]::new('Memory','Commit Limit')",
  "$used = [System.Diagnostics.PerformanceCounter]::new('Memory','Committed Bytes')",
  '$parent = [System.Diagnostics.Process]::GetProcessById([int]$env:ICP_PARENT_PID)',
  'while (!$parent.HasExited) { [Console]::WriteLine($limit.RawValue - $used.RawValue); Start-Sleep -Milliseconds 750 }',
].join('\n');

/** 只有收到最近的有效读数才允许升档。浏览器无响应时 Node 仍能主动结束隔离页面。 */
export function watchMemory() {
  if (process.platform !== 'win32') throw new Error('此分档测试需要 Windows 提交余量计数器');
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', counter], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, ICP_PARENT_PID: String(process.pid) },
  });
  let commit = -1;
  let last = -Infinity;
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    if (!/^\d+$/.test(line)) return;
    commit = Math.floor(Number(line) / mib);
    last = performance.now();
  });
  child.on('error', () => {
    commit = -1;
  });
  return {
    async ready() {
      // 系统计数器在冷启动时可能要十余秒。只放宽首读等待，播放时仍须有最新的系统读数。
      for (let i = 0; i < 300 && commit < 0 && child.exitCode === null; i++) await wait(100);
    },
    read() {
      return {
        availableMiB: Math.floor(freemem() / mib),
        commitMiB: performance.now() - last < 3500 ? commit : null,
      };
    },
    dispose() {
      lines.close();
      child.kill();
    },
  };
}

/**
 * 这是本机保护预算，不等同于 SDK 的 130 单位准入或实测每路内存。
 * 启动前为测试源和每路预留额外余量，播放期间只检查整机底线，避免重复扣除已在使用的资源。
 */
export function memoryBlock(
  memory: { availableMiB: number; commitMiB: number | null },
  starting = 0,
  videoOnly = false,
  initialMiB: 64 | 512 = 512,
) {
  if (memory.commitMiB === null || memory.commitMiB < 0) return '提交余量不可读取';
  const physical = 1792 + (starting ? 512 + 192 * starting : 0);
  // 仅已校验的复编组合可按实际初始页数计费。保留每路 320 MiB 的额外预算及整机运行底线，
  // 因为堆可继续增长，浏览器解码队列、画布和线程也会占用线性内存之外的空间。
  const perStreamMiB = 320 + (videoOnly ? 0 : initialMiB);
  const committed = 3072 + (starting ? 1024 + perStreamMiB * starting : 0);
  if (memory.availableMiB < physical) return '可用物理内存低于 ' + physical + ' MiB';
  if (memory.commitMiB < committed) return '提交余量低于 ' + committed + ' MiB';
  return '';
}
