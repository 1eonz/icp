/**
 * 将 test:calls 与完整 test:bridge 的本机视频点呼计时汇成离线对照页。
 * 只读指定文件名、固定信号和已核对的标记序列。报告不加载外部资源，不收录日志、音频或绝对时刻。
 * 入口为 npm run report:call-timing。不会构建站点、启动浏览器或触碰旧交付路径。
 */
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { project, within } from './runtime.ts';
import lock from './runtime-lock.json' with { type: 'json' };
import type { callTimingReport } from '../tests/e2e/call-timing.ts';

const bridge = 'bridge-transfer-capture-worker-rtp-surface-speech-flow';
const engines = ['chromium', 'firefox'] as const;
const signals = ['quiet', 'stall', 'delivery', 'steady'] as const;
// 完整组合的六个相对路径必须与记录一致，不能拿数量相同的另一批改件拼成一组。
const changes = [
  'msp-plugin.js',
  'huaweiSDK/ICPSDK_ALL.js',
  'worker/rtp.handle.worker.js',
  'worker/video.play.worker.js',
  'worker/wasm/sdk.js',
  'worker/wasm/sdk.wasm',
].map((path) => 'sdk/multi/js/' + path);
type Signal = (typeof signals)[number];
type Timing = ReturnType<typeof callTimingReport>;

/** 原始文件还含有帧、会话与环境详情。只读用于确认可以比较的字段，绝不把整个文件拼入 HTML。 */
interface Recording {
  browser: string;
  cpu: string;
  platform: string[];
  variant: string;
  files: unknown;
  overrides: Record<string, string>;
  quiet: boolean;
  stallMs: number;
  holdMs: number;
  report: Timing;
}

/** 验证上游保留的精度，展示时才取一位小数。不能由缺少音频标记的曲线推断低延迟。 */
export function packTiming(report: Timing, quiet: boolean) {
  const expected = quiet ? 150 : 300;
  if (
    report.packets !== 300 ||
    report.invalid !== 0 ||
    report.scheduled !== expected ||
    report.timeline.length !== expected ||
    !Number.isFinite(report.peakAheadMs) ||
    !Number.isInteger(report.silence) ||
    report.silence < 0 ||
    report.silence > 300 - expected
  )
    throw new Error('音频标记未收齐或不属于指定信号');
  const points = report.timeline.map((row, offset) => {
    const { index, sourceLateMs, toPageMs, toSubmitMs, aheadMs, totalMs, fromTickMs } = row;
    // 静音组每秒的后半秒没有编号，图上要断开，绝不能线性补齐或按零时差处理。
    const wanted = quiet ? Math.floor(offset / 25) * 50 + (offset % 25) : offset;
    const values = [sourceLateMs, toPageMs, toSubmitMs, aheadMs, totalMs, fromTickMs];
    if (
      index !== wanted ||
      !values.every(Number.isFinite) ||
      Math.abs(toPageMs + toSubmitMs + aheadMs - totalMs) > 0.001 ||
      Math.abs(totalMs + sourceLateMs - fromTickMs) > 0.001
    )
      throw new Error('逐包时差或标记顺序不匹配，预期编号 ' + wanted);
    // 页面只接收白名单内的数字数组，时间零点与 trace 中的设备信息不随报告复制。
    return [index, ...values.map((value) => Math.round(value * 10) / 10)];
  });
  return { points, peak: Math.round(report.peakAheadMs * 10) / 10, silence: report.silence };
}

/** 只合并同一浏览器、相同 CPU 与系统、同一锁定输入的两组。装配选项和阻塞位置均应与文件名一致。 */
export function compareTiming(original: Recording, candidate: Recording, signal: Signal) {
  const quiet = signal === 'quiet' || signal === 'delivery';
  const stalled = signal === 'stall' || signal === 'quiet';
  if (
    original.variant !== 'original' ||
    candidate.variant !== bridge ||
    Object.keys(original.overrides).length !== 0 ||
    Object.keys(candidate.overrides).length !== changes.length ||
    !changes.every((path) => /^[a-f0-9]{64}$/.test(candidate.overrides[path] || '')) ||
    typeof original.browser !== 'string' ||
    !/^\d+(\.\d+)+$/.test(original.browser) ||
    original.browser !== candidate.browser ||
    original.cpu !== candidate.cpu ||
    !isDeepStrictEqual(original.platform, candidate.platform)
  )
    throw new Error('浏览器版本、运行环境或候选组合不匹配');
  for (const item of [original, candidate]) {
    if (
      !isDeepStrictEqual(item.files, lock.sdk) ||
      item.quiet !== quiet ||
      item.stallMs !== (stalled ? 1200 : 0) ||
      item.report.blockedMs < item.stallMs ||
      item.holdMs !== (signal === 'delivery' ? 1200 : 0)
    )
      throw new Error('锁定文件或送包条件不一致');
  }
  return {
    version: original.browser,
    signal,
    runs: [packTiming(original.report, quiet), packTiming(candidate.report, quiet)],
  };
}

/**
 * 同目录可逐对增加浏览器或轮次。仅检测到一半时拒绝覆盖旧图，避免拿其他轮次补缺。
 * 输入报告与输出均限于当前工程 dist/reports，不查找用户目录或网络位置。
 */
function buildReport() {
  const dist = within(project, 'dist');
  const reports = within(dist, 'reports');
  for (const dir of [dist, reports]) {
    const stat = lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('请先在本机生成点呼回放报告');
  }
  const files = readdirSync(reports);
  const pairs = [];
  let overrides: Recording['overrides'] | undefined;
  for (const engine of engines) {
    for (const signal of signals) {
      const prefix = 'call-timing-' + engine + '-' + signal + '-';
      const pattern = new RegExp('^' + prefix + '(?:original|' + bridge + ')(-run[0-9]+)?\\.json$');
      const suffixes = new Set(files.filter((name) => pattern.test(name)).map((name) => pattern.exec(name)![1] || ''));
      // 文件名中的连字符排在扩展名前，按读目录顺序展示会先出现第二轮。用数字排序兼顾十轮以上复测。
      const numberOf = (suffix: string) => (suffix ? Number(suffix.slice(4)) : 1);
      for (const suffix of [...suffixes].sort((a, b) => numberOf(a) - numberOf(b))) {
        /** 成对核对本地测量。同名链接不能作为输入，否则报告可能读取工程外的文件。 */
        function read(variant: string): Recording {
          const name = prefix + variant + suffix + '.json';
          const path = within(reports, name);
          if (!files.includes(name) || !lstatSync(path).isFile()) throw new Error('缺少同轮点呼计时文件 ' + name);
          return JSON.parse(readFileSync(path, 'utf8'));
        }
        const original = read('original');
        const candidate = read(bridge);
        overrides ??= candidate.overrides;
        if (!isDeepStrictEqual(overrides, candidate.overrides)) throw new Error('混入不同的候选摘要，请分别生成对照页');
        const round = numberOf(suffix);
        if (!Number.isSafeInteger(round) || (suffix && round < 2)) throw new Error('无法识别点呼计时轮次 ' + suffix);
        pairs.push({ engine, round, ...compareTiming(original, candidate, signal) });
      }
    }
  }
  if (!pairs.length) throw new Error('请按 docs/build-contract.md 的视频点呼下行计时命令先运行一组对照');
  const template = readFileSync(within(import.meta.dirname, 'call-timing.html'), 'utf8');
  if (template.split('<!--TIMING_DATA-->').length !== 2) throw new Error('下行计时模板缺少唯一的数据位置');
  const output = within(reports, 'call-timing.html');
  if (existsSync(output) && !lstatSync(output).isFile()) throw new Error('报告目标不是普通文件');
  const data = JSON.stringify(pairs).replaceAll('<', '\\u003c');
  writeFileSync(
    output,
    template.replace('<!--TIMING_DATA-->', () => data),
  );
  console.log('已生成 dist/reports/call-timing.html，共 ' + pairs.length + ' 对下行记录');
}

if (import.meta.main) buildReport();
