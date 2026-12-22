/**
 * 将 test:calls 与完整 test:bridge 的本机视频点呼计时汇成离线对照页。
 * 只读指定文件名、固定信号和已核对的标记序列。报告不加载外部资源，不收录日志、音频或绝对时刻。
 * 默认比较六秒原件与完整候选。加 --weak-pace 时只比较二十四秒的普通组合与弱音试验，不覆盖原图。
 * --decoder 单独核对第一阶段 37 个运行文件和同轮原件、组合版正常与组合版换线程后三组点呼。
 * 不会构建站点、启动浏览器或触碰旧交付路径。
 */
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { project, sha256, within } from './runtime.ts';
import lock from './runtime-lock.json' with { type: 'json' };
import type { callTimingReport } from '../tests/e2e/call-timing.ts';

const bridge = 'bridge-transfer-capture-worker-rtp-surface-speech-flow';
const engines = ['chromium', 'firefox'] as const;
const signals = ['quiet', 'stall', 'delivery', 'steady'] as const;
const recoverySignals = ['recover', 'noise'] as const;
const paceBridge = bridge + '-weak-pace';
const integrated = 'integrated-transfer-capture-worker-rtp-surface-speech-flow';
// 完整组合的六个相对路径必须与记录一致，不能拿数量相同的另一批改件拼成一组。
const changes = [
  'msp-plugin.js',
  'huaweiSDK/ICPSDK_ALL.js',
  'worker/rtp.handle.worker.js',
  'worker/video.play.worker.js',
  'worker/wasm/sdk.js',
  'worker/wasm/sdk.wasm',
].map((path) => 'sdk/multi/js/' + path);
type Signal = (typeof signals)[number] | (typeof recoverySignals)[number];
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
  noisy?: boolean;
  stallMs: number;
  holdMs: number;
  report: Timing;
}

/** WASM 点呼只取交接完成后的数据。平面计数来自送音频的同一段，线程数则包括预热。 */
export interface DecoderRecording extends Recording {
  at: string;
  source: string;
  decoder: { engine: string; scenario: string; planes: number };
  frames: { yuvReceived: number; yuvAck: number; invalidI420: number };
  stats: {
    workersCreated: number;
    workersClosed: number;
    audioCreated: number;
    audioClosed: number;
    capturesStarted: number;
    capturesStopped: number;
    requestedDevices: number;
    intervals: number;
  };
}

/** 验证上游保留的精度，展示时才取一位小数。不能由缺少音频标记的曲线推断低延迟。 */
export function packTiming(report: Timing, quiet: boolean, packets: 300 | 1200 = 300) {
  const expected = quiet ? packets / 2 : packets;
  if (
    report.packets !== packets ||
    report.invalid !== 0 ||
    report.scheduled !== expected ||
    report.timeline.length !== expected ||
    !Number.isFinite(report.peakAheadMs) ||
    !Number.isInteger(report.silence) ||
    report.silence < 0 ||
    report.silence > packets - expected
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

/** 完整组合的六个改件均须有摘要。两组的播放器可以不同，页端和两个线程的来源必须相同。 */
function isBridge(record: Recording) {
  return (
    Object.keys(record.overrides).length === changes.length &&
    changes.every((path) => /^[a-f0-9]{64}$/.test(record.overrides[path] || ''))
  );
}

/**
 * 长组每两包共用同一节点。由第二包相对第一包的提前量复算块长，核对加速块数和累计缩短量。
 * 这里不依赖已取整的显示值。页面绝对时钟相减会留下亚毫秒误差，单包容许 0.001 ms。
 */
function recoveryStats(report: Timing, paced: boolean) {
  const pace = report.pacing;
  if (
    !pace ||
    !Number.isInteger(pace.holes) ||
    pace.holes < 0 ||
    !(pace.overlapMs >= 0 && pace.overlapMs < 0.125) ||
    pace.lastRate !== 1 ||
    !Number.isInteger(pace.lastFastInput) ||
    !(report.peakAheadMs > 0 && report.peakAheadMs <= 130.001)
  )
    throw new Error('缺少有效的播放倍率、排程上限或退出记录');
  let faster = 0;
  let savedMs = 0;
  let lastFastPacket = 0;
  let peakRate = 1;
  for (let i = 0; i < report.timeline.length; i += 2) {
    const gapMs = report.timeline[i + 1]!.aheadMs - report.timeline[i]!.aheadMs;
    // 每级把 20 ms 缩短 1/64。只接受实际播放器可选的五档，防止混入尾包或删包后的错配。
    const step = Math.round(((20 - gapMs) * 64) / 20);
    if (step < 0 || step > 4 || Math.abs(gapMs - (20 * (64 - step)) / 64) > 0.001)
      throw new Error('播放块内两个标记的时差与允许倍率不符');
    if (step) {
      faster++;
      savedMs += (40 * step) / 64;
      lastFastPacket = i + 2;
      peakRate = Math.max(peakRate, 64 / (64 - step));
    }
  }
  if (
    faster !== pace.fasterBlocks ||
    !(Math.abs(savedMs - pace.savedMs) <= 0.01) ||
    !(Math.abs(peakRate - pace.peakRate) <= 0.000001) ||
    (paced
      ? peakRate !== 16 / 15 || pace.lastFastInput < lastFastPacket || pace.lastFastInput > report.packets - 50
      : faster !== 0 || pace.lastFastInput !== 0)
  )
    throw new Error('标记复算的倍率或结束时刻与当前实验组不符');
  // 从尾部反查最后一次达到 200 ms 的位置，避免把中途短暂低于门限误计为恢复。
  const lastHigh = report.timeline.findLastIndex((row) => row.fromTickMs >= 200);
  const recoveredAt = lastHigh < 0 ? undefined : report.timeline[lastHigh + 1]?.index;
  return { recoveredAt, faster, savedMs, peakRate, holes: pace.holes };
}

/** 只合并同一浏览器、相同 CPU 与系统、同一锁定输入的两组。装配选项和阻塞位置均应与文件名一致。 */
export function compareTiming(original: Recording, candidate: Recording, signal: Signal) {
  const quiet = signal === 'quiet' || signal === 'delivery';
  const recovery = signal === 'recover' || signal === 'noise';
  const stalled = recovery || signal === 'stall' || signal === 'quiet';
  const packets = recovery ? 1200 : 300;
  const validBase = recovery
    ? original.variant === bridge &&
      isBridge(original) &&
      changes.every((path) => (original.overrides[path] !== candidate.overrides[path]) === (path === changes[0]))
    : original.variant === 'original' && Object.keys(original.overrides).length === 0;
  if (
    !validBase ||
    candidate.variant !== (recovery ? paceBridge : bridge) ||
    !isBridge(candidate) ||
    typeof original.browser !== 'string' ||
    !/^\d+(\.\d+)+$/.test(original.browser) ||
    original.browser !== candidate.browser ||
    !original.cpu ||
    original.cpu !== candidate.cpu ||
    !Array.isArray(original.platform) ||
    !original.platform.length ||
    !isDeepStrictEqual(original.platform, candidate.platform)
  )
    throw new Error('浏览器版本、运行环境或候选组合不匹配');
  for (const item of [original, candidate]) {
    if (
      !isDeepStrictEqual(item.files, lock.sdk) ||
      item.quiet !== quiet ||
      (recovery ? item.noisy !== (signal === 'noise') : item.noisy) ||
      item.stallMs !== (stalled ? 1200 : 0) ||
      !Number.isFinite(item.report.blockedMs) ||
      item.report.blockedMs < item.stallMs ||
      item.holdMs !== (signal === 'delivery' ? 1200 : 0)
    )
      throw new Error('锁定文件或送包条件不一致');
  }
  return {
    version: original.browser,
    signal,
    packets,
    runs: [original, candidate].map(({ report }, index) => ({
      ...packTiming(report, quiet, packets),
      recovery: recovery ? recoveryStats(report, index === 1) : undefined,
    })),
  };
}

/**
 * 为第一阶段生成两对同条件曲线。原件只参与正常通话对照，恢复前后只比较同版的两次独立呼叫。
 * 先校验实际版本、引擎、媒体与资源归还，再逐包核对 300 个编号和分段之和，避免少播反而显示低延迟。
 */
export function compareDecoderTiming(
  engine: string,
  expected: Record<string, string>,
  original: DecoderRecording,
  steady: DecoderRecording,
  restored: DecoderRecording,
) {
  const script = expected['sdk/multi/js/worker/video.play.worker.js'];
  const digests = Object.values(expected);
  if (!script || digests.length !== 37 || !digests.every((value) => /^[a-f0-9]{64}$/.test(value)))
    throw new Error('缺少当前组合版解码线程及完整清单');
  const entries = [original, steady, restored];
  for (const [index, entry] of entries.entries()) {
    const { decoder, stats, frames, report } = entry;
    const isIntegrated = index > 0;
    const replaced = index === 2;
    if (
      !Number.isFinite(Date.parse(entry.at)) ||
      entry.source !== '单路模拟点呼，1080p25 H.264，8 kHz PCMA 弱音标记，每包 20 ms，单声道' ||
      decoder?.engine !== engine ||
      decoder.scenario !== (replaced ? 'wasm-restored' : 'wasm-steady') ||
      !/^\d+(?:\.\d+)+$/.test(entry.browser) ||
      entry.browser !== original.browser ||
      !entry.cpu ||
      entry.cpu !== original.cpu ||
      !Array.isArray(entry.platform) ||
      !entry.platform.length ||
      !isDeepStrictEqual(entry.platform, original.platform) ||
      entry.variant !== (isIntegrated ? integrated : 'original') ||
      !isDeepStrictEqual(entry.files, lock.sdk) ||
      !isDeepStrictEqual(entry.overrides, isIntegrated ? expected : {})
    )
      throw new Error('解码计时条件、浏览器或运行清单不匹配');
    // 三组均使用常速连续弱音，无人为延迟。排程上限只适用于组合版，不能拿它筛掉原件的长等待。
    const steadyInput = entry.quiet === false && entry.noisy === false && entry.stallMs === 0 && entry.holdMs === 0;
    const validPeak = report.peakAheadMs > 0 && (!isIntegrated || report.peakAheadMs <= 130.001);
    const pace = report.pacing;
    if (
      !steadyInput ||
      !validPeak ||
      report.blockedMs !== 0 ||
      !pace ||
      pace.peakRate !== 1 ||
      pace.lastRate !== 1 ||
      pace.fasterBlocks !== 0 ||
      pace.savedMs !== 0 ||
      !Number.isSafeInteger(pace.holes) ||
      pace.holes < 0
    )
      throw new Error('点呼送包或常速排程条件不一致');
    if (
      !Number.isInteger(decoder.planes) ||
      decoder.planes < 30 ||
      decoder.planes % 3 !== 0 ||
      frames.invalidI420 !== 0 ||
      !Number.isSafeInteger(frames.yuvReceived) ||
      frames.yuvReceived < decoder.planes / 3 ||
      (isIntegrated && frames.yuvAck !== frames.yuvReceived)
    )
      throw new Error('点呼视频绘制或帧回收不完整');
    // 正常通话和预热各两只线程。故障组只新增一只解码线程，不能通过重新开通整条连接凑齐样本。
    if (
      stats.workersCreated !== (replaced ? 5 : 4) ||
      stats.workersCreated !== stats.workersClosed ||
      !(stats.audioCreated > 0) ||
      stats.audioCreated !== stats.audioClosed ||
      stats.capturesStarted !== 1 ||
      stats.capturesStopped !== 1 ||
      stats.requestedDevices !== 0 ||
      stats.intervals !== 0
    )
      throw new Error('点呼资源回收不完整');
  }
  // 逐包复算投递到起播的中位数、P95 和最大值。输入时机有误差，图上线条按名义节拍起算，
  // 因而不能从曲线高度反推这些读数，也不能用末包的短等待推断中途没有排程空隙。
  const runs = entries.map(({ report, decoder }) => {
    const packed = packTiming(report, false);
    const values = report.timeline.map((row) => row.totalMs).sort((a, b) => a - b);
    const delays = [0.5, 0.95, 1].map((q) => Math.round(values[Math.ceil(values.length * q) - 1]! * 10) / 10);
    return { ...packed, delays, holes: report.pacing!.holes, uploads: decoder.planes / 3 };
  });
  const scenarios = ['wasm-steady', 'wasm-restored'] as const;
  return scenarios.map((signal, index) => ({
    engine,
    version: original.browser,
    signal,
    packets: 300,
    decoderHash: script.slice(0, 12),
    runs: runs.slice(index, index + 2),
  }));
}

/**
 * 在一组候选名称中查找已采样的轮次。只允许固定前缀与十进制后缀，同轮缺少任意一份即停止。
 * 统一检查普通文件，避免从工程外的链接读取同名内容。数字排序保证第十轮在第二轮之后。
 */
function timingGroups(reports: string, files: string[], prefix: string, groups: readonly string[]) {
  const pattern = new RegExp('^' + prefix + '(?:' + groups.join('|') + ')(-run[0-9]+)?\\.json$');
  const suffixes = new Set<string>();
  for (const file of files) {
    const match = pattern.exec(file);
    if (match) suffixes.add(match[1] || '');
  }
  const results = [...suffixes].map((suffix) => {
    const round = suffix ? Number(suffix.slice(4)) : 1;
    if (!Number.isSafeInteger(round) || (suffix && (round < 2 || suffix !== '-run' + round)))
      throw new Error('无法识别点呼计时轮次 ' + suffix);
    /** 仅取本浏览器、本轮次对应样本。反序列化后的字段由具体场景对照函数逐项核验。 */
    function read<T extends Recording>(group: string): T {
      const name = prefix + group + suffix + '.json';
      const path = within(reports, name);
      if (!files.includes(name) || !lstatSync(path).isFile()) throw new Error('缺少同轮点呼计时文件 ' + name);
      return JSON.parse(readFileSync(path, 'utf8'));
    }
    return { read, round };
  });
  return results.sort((a, b) => a.round - b.round);
}

/** 旧候选与弱音试验继续按原文件名成对检查，不读取第一阶段的三份独立样本。 */
function historicalPairs(reports: string, files: string[], recovery: boolean) {
  const pairs = [];
  // 两组均按整套摘要锁定，避免新一次试验与旧一次的同名报告拼接。原件组没有覆盖项。
  const baseline = recovery ? bridge : 'original';
  const experiment = recovery ? paceBridge : bridge;
  let overrides: Recording['overrides'][] | undefined;
  for (const engine of engines) {
    for (const signal of recovery ? recoverySignals : signals) {
      const prefix = 'call-timing-' + engine + '-' + signal + '-';
      for (const { read, round } of timingGroups(reports, files, prefix, [baseline, experiment])) {
        const original = read(baseline);
        const candidate = read(experiment);
        const digests = [original.overrides, candidate.overrides];
        overrides ??= digests;
        if (!isDeepStrictEqual(overrides, digests)) throw new Error('混入不同的候选摘要，请分别生成对照页');
        pairs.push({ engine, round, ...compareTiming(original, candidate, signal) });
      }
    }
  }
  return pairs;
}

/** 第一阶段分别锁定原件和组合版。拒绝缺件、混用历史试验、跨引擎配对及未完成的同轮样本。 */
async function decoderPairs(reports: string, files: string[]) {
  const { prepareSdkRuntime } = await import('./sdk-runtime.ts');
  const current = await prepareSdkRuntime({ integrated: true });
  const expected = Object.fromEntries(Array.from(current, ([path, bytes]) => [path, sha256(bytes)]));
  const pairs = [];
  for (const engine of engines) {
    const prefix = 'call-timing-' + engine + '-wasm-';
    const groups = ['steady-original', 'steady-' + integrated, 'restored-' + integrated] as const;
    for (const { read, round } of timingGroups(reports, files, prefix, groups)) {
      const compared = compareDecoderTiming(
        engine,
        expected,
        read<DecoderRecording>(groups[0]),
        read<DecoderRecording>(groups[1]),
        read<DecoderRecording>(groups[2]),
      );
      pairs.push(...compared.map((pair) => ({ ...pair, round })));
    }
  }
  return pairs.sort((a, b) => a.round - b.round);
}

/** 三种报告共享脱敏输出模板，分别生成到独立文件。未读齐时保留原图，不将半份结果写回。 */
async function buildReport(mode: string | undefined) {
  const dist = within(project, 'dist');
  const reports = within(dist, 'reports');
  for (const dir of [dist, reports]) {
    const stat = lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('请先在本机生成点呼回放报告');
  }
  const files = readdirSync(reports);
  const recovery = mode === '--weak-pace';
  const decoder = mode === '--decoder';
  const pairs = decoder ? await decoderPairs(reports, files) : historicalPairs(reports, files, recovery);
  if (!pairs.length) throw new Error('请按 docs/build-contract.md 的视频点呼下行计时命令先运行一组对照');
  const template = readFileSync(within(import.meta.dirname, 'call-timing.html'), 'utf8');
  if (template.split('<!--TIMING_DATA-->').length !== 2) throw new Error('下行计时模板缺少唯一的数据位置');
  let name = 'call-timing.html';
  if (recovery) name = 'call-recovery.html';
  if (decoder) name = 'call-decoder.html';
  const output = within(reports, name);
  if (existsSync(output) && !lstatSync(output).isFile()) throw new Error('报告目标不是普通文件');
  const data = JSON.stringify(pairs).replaceAll('<', '\\u003c');
  writeFileSync(
    output,
    template.replace('<!--TIMING_DATA-->', () => data),
  );
  console.log('已生成 dist/reports/' + name + '，共 ' + pairs.length + ' 对下行记录');
}

if (import.meta.main) {
  const flags = process.argv.slice(2);
  if (flags.length > 1 || flags.some((flag) => !['--weak-pace', '--decoder'].includes(flag)))
    throw new Error('下行报告可单选 --weak-pace 或 --decoder');
  await buildReport(flags[0]);
}
