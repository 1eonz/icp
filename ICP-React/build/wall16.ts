/**
 * 32 GB 目标机的本地十六路测试入口。仅使用已校验的组合和合成流。
 * 串行跑两款浏览器、两个尺寸，单独记录资源不够的情况，避免 Playwright 跳过时误报已经完成。
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { totalmem } from 'node:os';
import { basename } from 'node:path';
import { memoryBlock, watchMemory } from '../tests/e2e/ladder-memory.ts';
import { mediaCandidate } from './media-candidate.ts';
import { project, sha256, within } from './runtime.ts';
import { workerOption } from './wasm-pair.ts';

const steps = [1, 2, 4, 9, 16, 16, 16];
type Stage = {
  count: number;
  elapsedMs: number;
  inputFps: number;
  slowestFps: number;
  maxGapMs: number;
  unclosed: number;
  stopAcknowledged: number;
  remaining: number;
};
interface Report {
  engine: string;
  browser: string;
  overrides: Record<string, string>;
  summary: Stage[];
  rows: { count: number; status: string; reason: string }[];
}

/**
 * 核对整轮数据与本次六文件摘要。只判定预定采样和停流是否完成，不给未知显卡设定合格帧率。
 * 文件不匹配或结构缺失属于脚本错误。资源保护属于未测完，保留其停止原因供现场人员核对。
 */
export function reviewWall(report: Report, expected: Record<string, string>, engine: string) {
  if (
    report.engine !== engine ||
    Object.keys(expected).length !== 6 ||
    Object.keys(report.overrides).length !== 6 ||
    Object.entries(expected).some(([name, hash]) => report.overrides[name] !== hash)
  )
    throw new Error('报告不属于当前浏览器或六文件组合');
  const blocked = report.rows.find((row) => row.status !== 'complete' || row.reason);
  if (blocked) return blocked.count + ' 路 ' + (blocked.reason || blocked.status);
  if (report.rows.length !== steps.length || report.summary.length !== steps.length)
    return '未完成全部档位和三轮十六路';
  for (const [index, count] of steps.entries()) {
    const stage = report.summary[index]!;
    if (
      stage.count !== count ||
      report.rows[index]!.count !== count ||
      !(stage.elapsedMs >= (count === 16 ? 60000 : 10000)) ||
      !(stage.inputFps > 0 && stage.slowestFps > 0 && stage.maxGapMs >= 0) ||
      stage.unclosed !== 0 ||
      stage.stopAcknowledged !== 2 * count ||
      stage.remaining !== 0
    )
      return '第 ' + (index + 1) + ' 档采样或停止确认不完整';
  }
  return '';
}

/** 启动前先读同一套 Windows 提交计数器。启动后仍逐档检测，不能用这次快照替代运行时保护。 */
async function preflight() {
  const monitor = watchMemory();
  try {
    await monitor.ready();
    const memory = monitor.read();
    if (memory.commitMiB === null || memory.commitMiB < 0) throw new Error('无法读取 Windows 提交余量');
    return { ...memory, reason: memoryBlock(memory, 16, false, 64) };
  } finally {
    monitor.dispose();
  }
}

/** 只接受 64 MiB 的基准或 RTP 组。复用独立预览的清单核验和浏览器启动器，不登录、不调用发布脚本。 */
async function run() {
  const args = process.argv.slice(2);
  const wasm = workerOption(args, true) ?? 'rtp';
  if (args.length > 1 || (args.length && args[0] !== '--wasm=' + wasm) || !['64', 'rtp'].includes(wasm))
    throw new Error('仅支持 --wasm=64 或 --wasm=rtp');
  const combo = await mediaCandidate({ bridge: true, capture: true, transfer: true, wasm });
  const expected = Object.fromEntries(Array.from(combo, ([name, body]) => [name, sha256(body)]));
  const reports = within(project, 'dist/reports');
  mkdirSync(reports, { recursive: true });
  const folder = mkdtempSync(within(reports, 'wall16-'));
  const batch = basename(folder);
  const memory = await preflight();
  const results: object[] = [];
  const physicalMiB = Math.round(totalmem() / 1024 ** 2);
  /** 每结束一个分辨率就保存本次结果。未执行和失败都不能留下“已完成”的摘要。 */
  function save(status: string) {
    writeFileSync(
      within(folder, 'summary.json'),
      JSON.stringify(
        {
          status,
          wasm,
          physicalMiB,
          memory,
          expected,
          results,
        },
        null,
        2,
      ) + '\n',
    );
  }
  console.log('报告目录', folder, '物理内存 MiB', physicalMiB, memory);
  if (memory.reason) {
    save('启动前余量不足');
    return 2;
  }

  save('尚未完成');
  // 忽略上一轮手工实验的参数。每轮保持相同喂流、窗口、观察时间和私有端口确认，禁止混入单项替换。
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('ICP_')));
  let incomplete = false;
  for (const engine of ['chromium', 'firefox']) {
    const result = spawnSync(
      process.execPath,
      [
        'build/browser-tests.ts',
        'bridge-ladder',
        '--capture',
        '--transfer',
        '--wasm=' + wasm,
        '--output=dist/reports/' + batch + '/playwright-' + engine,
      ],
      {
        cwd: project,
        windowsHide: true,
        stdio: 'inherit',
        env: {
          ...clean,
          ICP_BROWSER: engine === 'chromium' ? 'chrome' : 'firefox',
          ICP_WALL_BATCH: batch,
          ICP_LADDER_MAX: '16',
          ICP_LADDER_SECONDS: '10',
          ICP_LADDER_LAST_SECONDS: '60',
          ICP_LADDER_ROUNDS: '3',
          ICP_LADDER_COOL_SECONDS: '30',
        },
      },
    );
    if (result.error || result.status !== 0) {
      save(engine + ' 测试失败');
      throw result.error ?? new Error(engine + ' 测试异常退出，请查看该批次的逐档记录');
    }
    for (const height of [720, 1080]) {
      const files = readdirSync(folder).filter(
        (name) => name.startsWith('ladder-' + engine + '-' + height + '-') && name.endsWith('.json'),
      );
      if (files.length !== 1) throw new Error('本轮分档报告缺失或重复');
      const data: Report = JSON.parse(readFileSync(within(folder, files[0]!), 'utf8'));
      const reason = reviewWall(data, expected, engine);
      if (reason) incomplete = true;
      results.push({ engine, version: data.browser, height, reason, file: files[0], summary: data.summary });
      console.log(engine, height, reason || '采样完成');
      console.table(data.summary);
      save('尚未完成');
    }
  }
  save(incomplete ? '未完成全部采样' : '四组采样完成，需复核实绘与停顿');
  return incomplete ? 2 : 0;
}

if (import.meta.main) process.exitCode = await run();
