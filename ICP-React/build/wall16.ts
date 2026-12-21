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
const soakSteps = [1, 2, 4, 9, 16];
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
 * 核对整轮数据与本次运行清单。只判定预定采样和停流是否完成，不给未知显卡设定合格帧率。
 * 文件不匹配或结构缺失属于脚本错误。资源保护属于未测完，保留其停止原因供现场人员核对。
 */
export function reviewWall(
  report: Report,
  expected: Record<string, string>,
  engine: string,
  soak = false,
  integrated = false,
) {
  const requiredFiles = integrated ? 37 : 6;
  if (
    report.engine !== engine ||
    Object.keys(expected).length !== requiredFiles ||
    Object.keys(report.overrides).length !== requiredFiles ||
    Object.entries(expected).some(([name, hash]) => report.overrides[name] !== hash)
  )
    throw new Error(integrated ? '报告不属于当前浏览器或第一阶段 37 个运行文件' : '报告不属于当前浏览器或六文件组合');
  const blocked = report.rows.find((row) => row.status !== 'complete' || row.reason);
  if (blocked) return blocked.count + ' 路 ' + (blocked.reason || blocked.status);
  const planned = soak ? soakSteps : steps;
  if (report.rows.length !== planned.length || report.summary.length !== planned.length)
    return soak ? '未完成八小时十六路' : '未完成全部档位和三轮十六路';
  for (const [index, count] of planned.entries()) {
    const stage = report.summary[index]!;
    const required = count < 16 ? 10000 : soak ? 28800000 : 60000;
    if (
      stage.count !== count ||
      report.rows[index]!.count !== count ||
      !(stage.elapsedMs >= required) ||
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

/** 长稳必须指定唯一的浏览器和分辨率，避免一次误启动 32 小时。普通复测仍按旧四组计划运行。 */
export function wallPlan(args: string[]) {
  const wasm = workerOption(args, true) ?? 'rtp';
  const integrated = args.includes('--integrated');
  // 执行前可单独核验整套文件与系统余量。预检绝不继续启动浏览器，避免误把观察机投入长时间压测。
  const preflightOnly = args.includes('--preflight');
  const sdk = args.includes('--sdk');
  const noSurface = args.includes('--no-surface');
  const long = args.find((arg) => arg.startsWith('--soak='));
  const match = long?.match(/^--soak=(chromium|firefox)-(720|1080)$/);
  const allowed = new Set([
    '--sdk',
    '--integrated',
    '--preflight',
    '--wasm=' + wasm,
    ...(sdk ? ['--no-surface'] : []),
    ...(match ? [long!] : []),
  ]);
  if (
    args.some((arg) => !allowed.has(arg)) ||
    new Set(args).size !== args.length ||
    (preflightOnly && !!long) ||
    !['64', 'rtp'].includes(wasm) ||
    (integrated && (sdk || args.some((arg) => arg.startsWith('--wasm=')))) ||
    (sdk && wasm !== 'rtp')
  )
    throw new Error(
      '请选择 --wasm=64、--wasm=rtp、--sdk 或 --integrated，可单独加 --preflight 预检或 --soak=chromium-1080 等指定单组八小时长稳',
    );
  return {
    wasm,
    sdk,
    integrated,
    preflightOnly,
    noSurface,
    soak: !!match,
    engines: match ? [match[1]!] : ['chromium', 'firefox'],
    heights: match ? [Number(match[2])] : [720, 1080],
  };
}

/** 复用隔离站点和浏览器启动器，历史 SDK 核六个改件，阶段一组合核全套 37 个文件，不登录或发布。 */
async function run() {
  const { wasm, sdk, integrated, preflightOnly, noSurface, soak, engines, heights } = wallPlan(process.argv.slice(2));
  const combo = integrated
    ? await (await import('./sdk-runtime.ts')).prepareSdkRuntime({ integrated: true })
    : await mediaCandidate({
        bridge: true,
        capture: true,
        transfer: true,
        wasm,
        surface: sdk && !noSurface,
        speech: sdk,
        flow: sdk,
      });
  if (sdk) {
    const files = await (await import('./sdk-runtime.ts')).prepareSdkRuntime({ noSurface });
    for (const [name, bytes] of combo)
      if (!bytes.equals(files.get(name) ?? Buffer.alloc(0))) throw new Error('独立 SDK 与压测组合不一致 ' + name);
  }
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
          sdk,
          integrated,
          preflightOnly,
          noSurface,
          soak,
          engines,
          heights,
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

  if (preflightOnly) {
    save('仅启动前预检，未运行媒体');
    console.log('仅检查当前余量，未启动浏览器或媒体');
    return 0;
  }

  save('尚未完成');
  // 忽略上一轮手工实验的参数。每轮保持相同喂流、窗口、观察时间和私有端口确认，禁止混入单项替换。
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('ICP_')));
  let incomplete = false;
  for (const engine of engines) {
    const result = spawnSync(
      process.execPath,
      [
        'build/browser-tests.ts',
        ...(integrated
          ? ['sdk-ladder', '--integrated']
          : [
              'bridge-ladder',
              '--capture',
              '--transfer',
              '--wasm=' + wasm,
              ...(sdk && !noSurface ? ['--surface'] : []),
              ...(sdk ? ['--speech', '--flow'] : []),
            ]),
        // 长稳时关闭逐步录制，保留心跳与定期摘要，避免测试工具自身缓存八小时画面。
        ...(soak ? ['--trace=off', '--grep', '分档播放与安全停止 ' + heights[0]] : []),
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
          ICP_WALL_SOAK: soak ? '1' : '0',
          ICP_LADDER_LAST_SECONDS: soak ? '28800' : '60',
          ICP_LADDER_ROUNDS: soak ? '1' : '3',
          ICP_LADDER_COOL_SECONDS: soak ? '60' : '30',
        },
      },
    );
    if (result.error || result.status !== 0) {
      save(engine + ' 测试失败');
      throw result.error ?? new Error(engine + ' 测试异常退出，请查看该批次的逐档记录');
    }
    for (const height of heights) {
      const files = readdirSync(folder).filter(
        (name) => name.startsWith('ladder-' + engine + '-' + height + '-') && name.endsWith('.json'),
      );
      if (files.length !== 1) throw new Error('本轮分档报告缺失或重复');
      const data: Report = JSON.parse(readFileSync(within(folder, files[0]!), 'utf8'));
      const reason = reviewWall(data, expected, engine, soak, integrated);
      if (reason) incomplete = true;
      results.push({ engine, version: data.browser, height, reason, file: files[0], summary: data.summary });
      console.log(engine, height, reason || '采样完成');
      console.table(data.summary);
      save('尚未完成');
    }
  }
  save(incomplete ? '未完成全部采样' : '计划采样完成，需复核实绘与停顿');
  return incomplete ? 2 : 0;
}

if (import.meta.main) process.exitCode = await run();
