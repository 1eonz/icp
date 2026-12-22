/**
 * 第一阶段本机观察摘要。只读取指定批次的三个测试类别，不启动浏览器或访问外部服务。
 * 分档可用 --run 1 至 99 指定批次。独立解码和 8 轮通话各读自己的最近记录，表内列出各自时间。
 * --compare-original 额外核对原件及其六份 16 路解码报告。缺少同条件证据时不计算性能差值。
 * --extended 同时读取每款浏览器的 24 轮开停，默认仍可只复测 8 轮。
 */
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { project, sha256, within } from '../runtime.ts';
import { prepareSdkRuntime } from '../sdk-runtime.ts';
import {
  compareNative,
  mostRecentNative,
  summarizeCalls,
  summarizeLadder,
  summarizeNative,
  type CallReport,
  type LadderReport,
  type NativeReport,
} from './observations.ts';

const { values } = parseArgs({
  options: { run: { type: 'string' }, 'compare-original': { type: 'boolean' }, extended: { type: 'boolean' } },
});
const run = values.run ?? '';
if (run && !/^[1-9]\d?$/.test(run)) throw new Error('分档批次必须为 1 至 99');
/** 每版分别从源码和锁计算摘要。只读核验，不为缺失的原件或组合创建目录。 */
async function runtimeHashes(group: 'integrated' | 'original') {
  const files = await prepareSdkRuntime({ integrated: group === 'integrated', original: group === 'original' });
  return Object.fromEntries(Array.from(files, ([name, bytes]) => [name, sha256(bytes)]));
}

const expected = await runtimeHashes('integrated');
const original = values['compare-original'] ? await runtimeHashes('original') : undefined;
const folder = within(project, 'dist/reports');
const variant = 'integrated-transfer-capture-worker-rtp-surface-speech-flow';
const decoding: object[] = [];
const drawing: object[] = [];
const comparison: object[] = [];
const ladder: object[] = [];
const calls: object[] = [];

/** 只读测试写出的常规文件，不递归查找旧实验、现场长稳、其它目录或使用路径通配。 */
function read<T>(name: string): T | undefined {
  const path = within(folder, name + '.json');
  if (!existsSync(path)) return;
  if (!lstatSync(path).isFile() || realpathSync(path) !== path) throw new Error('报告路径不是本机普通文件');
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** 文件名同时隔离版本、浏览器和输入高度。保护中止的记录比上次成功更新时，应优先报告中止。 */
function latestDecode(group: 'integrated' | 'original', engine: string, height: number) {
  const name = group + '-decode16-' + engine + (height === 360 ? '' : '-' + height);
  const report = mostRecentNative(read<NativeReport>(name), read<NativeReport>(name + '-incomplete'));
  if (report.engine !== engine) throw new Error('独立解码报告与浏览器不匹配');
  return report;
}

/** 单项不合格仍继续检查其它项。表格只列明确的状态与统计，不把报告内容或原始参数打印到终端。 */
function collect(rows: object[], engine: string, subject: string, inspect: () => object) {
  try {
    rows.push({ engine, subject, ...inspect() });
  } catch (error) {
    process.exitCode = 2;
    const reason = error instanceof Error && error.constructor === Error ? error.message : '检查 JSON 和数据结构';
    console.warn(engine, subject, '未完成', reason);
  }
}

for (const engine of ['chromium', 'firefox']) {
  for (const height of [360, 540, 720]) {
    collect(decoding, engine, '独立解码 16 × ' + height + 'p', () => {
      // 默认表保留原来的列。扩展表只列已经通过清单、画面和归还检查的常规样本。
      const { drawing: detail, ...summary } = summarizeNative(
        latestDecode('integrated', engine, height),
        expected,
        height,
      );
      if (values.extended)
        drawing.push({ engine, height, gapStartMs: summary.gapStartMs, maxGapMs: summary.maxGapMs, ...detail });
      return summary;
    });
    if (original) {
      collect(comparison, engine, '同条件对照 ' + height + 'p', () =>
        compareNative(
          engine,
          height,
          { files: original, report: latestDecode('original', engine, height) },
          { files: expected, report: latestDecode('integrated', engine, height) },
        ),
      );
    }
  }
  for (const height of [720, 1080]) {
    collect(ladder, engine, '逐路收包 ' + height + 'p', () => {
      const name = 'ladder-' + engine + '-' + height + '-' + variant + '-x1-aligned' + (run ? '-run' + run : '');
      const report = read<LadderReport>(name);
      if (!report) throw new Error('缺少本批单次分档报告');
      return summarizeLadder(report, expected, engine, height, run);
    });
  }
  for (const rounds of values.extended ? ([8, 24] as const) : ([8] as const)) {
    const seconds = rounds === 8 ? 30 : 60;
    collect(calls, engine, rounds + ' 轮通话与静置', () => {
      const suffix = '-rounds' + rounds + '-cool' + seconds;
      const report = read<CallReport>('calls-' + engine + '-' + variant + suffix);
      if (!report?.cooldown) throw new Error('没有完整的通话静置报告');
      return summarizeCalls(report, expected, engine, rounds);
    });
  }
}
for (const rows of [decoding, drawing, comparison, ladder, calls]) if (rows.length) console.table(rows);
console.log('帧率单位为每路帧/秒，maxGapMs 为最大间隔毫秒。逐路只列实际末档，采样完成不代表达到 25 帧/秒。');
console.log('逐路表 inputFps 为合成源实际投递速度，slowestFps 为最慢一格绘制速度，allVisibleMs 为本档全部首绘用时。');
console.log('gapStartMs 为最大间隔的起点。steadyMaxMs 和 steadyP95Ms 为首秒后各路最大值、各路 P95 中的最大值。');
console.log('peakQueue 为各路解码输入队列峰值中的最大值，单位为帧，不是实际等待时间。');
console.log('outputP95Ms 为投帧到输出回调间隔的逐路 P95 中的最大值，单位毫秒，未计收包和屏幕合成。');
console.log('reads、readTotalMs 和 readMaxMs 分别为首秒后同步读回次数、累计和单次最长用时。null 表示未测量。');
if (drawing.length) {
  console.log('drawTotalMs 为同步绘制合计。startupReads 和 startupReadMs 为首秒内开始的读回次数和累计耗时。');
  console.log('longestDrawMs 是首秒开始的最长绘制，已含 insideReadMs。gapOverlapMs 仅表示与最长输出间隔重合的时间。');
}
if (original) console.log('deltaFps 为组合版减去原件。每组为独立短测，微小差值可能来自测试波动。');
console.log('只核对本地记录。16 路完整逐路验收、八小时长稳和现场结论须另行确认。');
