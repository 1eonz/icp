/**
 * 只观察 Playwright 本次启动的 Chromium。CDP 给出浏览器自身的进程编号与累计 CPU 秒，
 * Windows 再按这些编号查询工作集和私有提交量。不会按进程名扫描用户打开的其他浏览器。
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { CDPSession } from '@playwright/test';

const runFile = promisify(execFile);
interface ProcessMemory {
  Id: number;
  WorkingSet64: number;
  PrivateMemorySize64: number;
}

// 编号通过环境变量以纯数字列表传入，脚本内容固定。工作集含共享页，各进程相加会重复计算共享部分。
const windowsQuery = [
  "$ids = [int[]]($env:ICP_TEST_PIDS -split ',')",
  '$rows = Get-Process -Id $ids -ErrorAction SilentlyContinue | Select-Object Id, WorkingSet64, PrivateMemorySize64',
  'ConvertTo-Json -InputObject @($rows) -Compress',
].join('\n');

/** 非 Windows 或采样权限不足时仅记录 CPU 与进程数，不能把不可得的内存值写成零。 */
async function readMemory(ids: number[]) {
  if (process.platform !== 'win32' || !ids.length) return [];
  try {
    const { stdout } = await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', windowsQuery], {
      windowsHide: true,
      timeout: 8000,
      env: { ...process.env, ICP_TEST_PIDS: ids.join(',') },
    });
    return JSON.parse(stdout) as ProcessMemory[];
  } catch {
    return [];
  }
}

/**
 * 与页面 JS 堆分开统计。进程在两次查询之间可能退出，因此只在所有进程均有读数时合计。
 * 私有提交量包含分配后尚未驻留的私有页，工作集也不等于显存或 WASM 线性内存上限。
 */
export async function sampleProcesses(browser: CDPSession) {
  const { processInfo } = await browser.send('SystemInfo.getProcessInfo');
  const ids = processInfo.map((row) => row.id).filter((id) => Number.isSafeInteger(id) && id > 0);
  const rows = await readMemory(ids);
  const memory = new Map(rows.map((row) => [row.Id, row]));
  const complete = processInfo.length > 0 && processInfo.every((row) => memory.has(row.id));
  const sum = (key: 'WorkingSet64' | 'PrivateMemorySize64') =>
    complete ? processInfo.reduce((total, row) => total + memory.get(row.id)![key], 0) : null;

  return {
    count: processInfo.length,
    sampled: memory.size,
    workingSetBytes: sum('WorkingSet64'),
    privateBytes: sum('PrivateMemorySize64'),
    // 不写入 PID，每次只存各类进程的类型与读数。进程重启或退出时累计 CPU 秒不可直接做差。
    parts: processInfo.map(({ id, type, cpuTime }) => ({
      type,
      cpuSeconds: cpuTime,
      workingSetBytes: memory.get(id)?.WorkingSet64 ?? null,
      privateBytes: memory.get(id)?.PrivateMemorySize64 ?? null,
    })),
  };
}
