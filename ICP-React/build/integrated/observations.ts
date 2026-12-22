/**
 * 只读核对第一阶段的三类离线观察记录。原始 JSON 保留在 dist/reports，摘要只输出数值和采样版本。
 * 每组的覆盖范围独立。16 个原生解码器不包含收包和独立 WASM，逐路上限要以实际完成的档位为准。
 */

import { describeQueueOverflow, peakQueueDepth, type QueueOverflow } from './decode-queue.ts';

export type FileDigests = Record<string, string>;
interface Evidence {
  at: string;
  browser?: string;
  version?: string;
  overrides?: FileDigests;
  files?: FileDigests;
}
export interface NativeReport extends Evidence {
  // 单组和两版对照都必须带有显式的引擎标识，不能只凭文件名配对。
  engine: string;
  formats: string[];
  drawP95Ms: number;
  // 历史组没有独立输出模式。新增诊断即使被手动改名，也不可据此声称 16 个窗口已显示。
  outputOnly?: boolean;
  drawCount?: number;
  drawTotalMs?: number;
  // 以首批提交为原点。最长的同步绘制可能跨过第 1 秒，读回耗时已经包含在这次调用内。
  startupDraw?: { lane: number; atMs: number; elapsedMs: number; readMs: number } | null;
  startupReadbacks?: { count: number; totalMs: number; maxMs: number };
  // 同一组内只有可见画布原点的单像素检查计入。历史记录未测量时保留缺项。
  steadyReadbacks?: { count: number; totalMs: number; maxMs: number };
  completed: boolean;
  // 只有因输入队列超限而退出的独立解码才带此项。不能用未完成的样本计算帧率。
  queueOverflow?: QueueOverflow;
  native: number;
  closed: number;
  height: number;
  width: number;
  targetFps: number;
  bitrate: number;
  levels: number[];
  bars: number[];
  submitted: number;
  released: number;
  elapsedMs: number;
  perLaneFps: number;
  lanes: {
    decoded: number;
    peak?: number;
    firstMs: number;
    worstMs: number;
    worstAtMs: number;
    steadyWorstMs: number;
    steadyP95Ms: number;
    steadyIntervals: number;
    outputP95Ms: number;
  }[];
  errors: unknown[];
  memory: { reason: string };
}

export interface LadderReport extends Evidence {
  engine: string;
  maximum: number;
  sdkAcknowledges: boolean;
  run: string;
  source: string;
  aligned: boolean;
  repeats: number;
  rows: {
    count: number;
    status: string;
    reason: string;
    // 只有尚未启动的分档才使用这份整机快照。运行中不同时间的最低读数不能拼成一次启动判断。
    before?: { availableMiB: number; commitMiB: number | null };
    returned?: { received: number; drawn: number; closed: number; skipped: number }[];
  }[];
  summary: {
    count: number;
    elapsedMs: number;
    // 合成源与画布共用页面线程。实际投递速度有时也低于标称值，需与最慢一格一起看。
    inputFps?: number;
    allVisibleMs?: number;
    slowestFps: number;
    stalls: number;
    skipped: number;
    maxGapMs: number;
    remaining: number;
    stopAcknowledged: number;
    unclosed: number;
  }[];
}

export interface CallReport extends Evidence {
  browserName: string;
  rounds: number;
  coolSeconds: number;
  rows: {
    round: number;
    kind: string;
    remaining: number;
    early: boolean;
    closed: Record<string, number>;
    end: { frames: { frameReceived: number; frameClosed: number; objectUrls: number; revokedUrls: number } };
  }[];
  cooldown: {
    elapsedMs: number;
    stats: Record<string, number>;
    workers: number;
    received: number;
    drawn: number;
    closed: number;
    urls: number;
    revoked: number;
  }[];
}

/** 只接收当前 37 件样本。历史候选也会产生同名指标，文件名、播放器单件或测试时间都不能证明整套一致。 */
function checkIdentity(report: Evidence, expected: FileDigests, files?: FileDigests) {
  if (
    !files ||
    Object.keys(expected).length !== 37 ||
    Object.keys(files).length !== 37 ||
    Object.entries(expected).some(([name, hash]) => files[name] !== hash)
  )
    throw new Error('运行清单与当前 37 件不一致，需重测');
  if (!Number.isFinite(Date.parse(report.at))) throw new Error('没有有效的采样时间');
  const version = report.version || report.browser;
  if (!version || !/^\d+(?:\.\d+)+$/.test(version)) throw new Error('缺少浏览器版本');
  return { at: report.at, version };
}

/** 拒绝无意义的零时长、非法计数和缺失字段，避免缺数据时打印为零帧或零残留。 */
function positive(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** 核对测试中的十六个不同底色及末帧亮块。只有计数而没有实际画面时不能算作显示成功。 */
function hasDistinctPictures(report: NativeReport) {
  const { levels, bars } = report;
  return (
    levels.length === 16 &&
    levels.every(
      (value, i) => Number.isInteger(value) && value >= 0 && value <= 255 && (i === 0 || value > levels[i - 1]!),
    ) &&
    bars.length === 16 &&
    bars.every((value) => Number.isInteger(value) && value > 222 && value <= 255)
  );
}

/** 首个输出单列，不和两个连续回调间的耗时混用。稳态统计只含第一秒之后开始的区间。 */
function measuredLane(lane: NativeReport['lanes'][number], report: NativeReport) {
  return (
    lane.decoded === report.submitted &&
    positive(lane.worstMs) &&
    Number.isFinite(lane.outputP95Ms) &&
    lane.outputP95Ms >= 0 &&
    lane.outputP95Ms <= report.elapsedMs + 0.001 &&
    Number.isFinite(lane.firstMs) &&
    lane.firstMs >= 0 &&
    lane.worstAtMs >= lane.firstMs &&
    lane.worstAtMs + lane.worstMs <= report.elapsedMs + 0.001 &&
    Number.isInteger(lane.steadyIntervals) &&
    lane.steadyIntervals > 0 &&
    lane.steadyIntervals < lane.decoded &&
    positive(lane.steadyP95Ms) &&
    lane.steadyP95Ms <= lane.steadyWorstMs &&
    lane.steadyWorstMs <= lane.worstMs
  );
}

/** 初版记录没有读回统计，显示缺项。不能把没有观测的旧报告当作测到了零次等待。 */
function summarizeReadbacks(report: NativeReport) {
  const sample = report.steadyReadbacks;
  if (sample === undefined) return { reads: null, readTotalMs: null, readMaxMs: null };
  const { count, totalMs, maxMs } = sample;
  if (
    !Number.isInteger(count) ||
    count < 0 ||
    count > report.released ||
    !Number.isFinite(totalMs) ||
    !Number.isFinite(maxMs) ||
    maxMs < 0 ||
    totalMs < maxMs ||
    totalMs > report.elapsedMs - 1000 + 0.001 ||
    totalMs > count * maxMs + 0.001
  )
    throw new Error('首秒后读回次数或用时不符');
  return { reads: count, readTotalMs: totalMs.toFixed(1), readMaxMs: maxMs.toFixed(1) };
}

/**
 * 首秒的单次慢绘制可能挡住其它 15 个窗口的主线程回调。用本页单调钟求最长两段时间的交集，
 * 不预设它们来自同一路，也不能用这段交集推断设备或 GPU 的耗时。历史样本缺测时不伪造为零。
 */
function summarizeDrawing(report: NativeReport, slowest: NativeReport['lanes'][number]) {
  const { drawTotalMs, startupDraw: draw, startupReadbacks: reads, steadyReadbacks: steady } = report;
  const totals = { drawTotalMs: drawTotalMs?.toFixed(1) ?? null };
  if (draw === undefined && reads === undefined) return totals;
  // 新报告同时有首秒、后续两段读回计数，允许在首秒内开始的最后一次读回跨界。
  if (
    !reads ||
    !steady ||
    draw === undefined ||
    drawTotalMs === undefined ||
    !Number.isInteger(reads.count) ||
    reads.count < 0 ||
    reads.count + steady.count > report.released ||
    !Number.isFinite(reads.totalMs) ||
    !Number.isFinite(reads.maxMs) ||
    reads.maxMs < 0 ||
    reads.totalMs < reads.maxMs ||
    reads.totalMs > reads.count * reads.maxMs + 0.001 ||
    reads.totalMs + steady.totalMs > drawTotalMs + 0.001 ||
    (draw === null && reads.count > 0)
  )
    throw new Error('首秒读回次数或用时不符');
  const samples = { ...totals, startupReads: reads.count, startupReadMs: reads.totalMs.toFixed(1) };
  if (draw === null) return samples;
  if (
    !Number.isInteger(draw.lane) ||
    draw.lane < 1 ||
    draw.lane > report.lanes.length ||
    !Number.isFinite(draw.atMs) ||
    draw.atMs < report.lanes[draw.lane - 1]!.firstMs ||
    draw.atMs >= 1000 ||
    !Number.isFinite(draw.elapsedMs) ||
    draw.elapsedMs < 0 ||
    draw.elapsedMs > drawTotalMs + 0.001 ||
    draw.atMs + draw.elapsedMs > report.elapsedMs + 0.001 ||
    !Number.isFinite(draw.readMs) ||
    draw.readMs < 0 ||
    draw.readMs > draw.elapsedMs + 0.001 ||
    draw.readMs > reads.totalMs + steady.totalMs + 0.001
  )
    throw new Error('首秒最长绘制和读回记录不符');
  const from = Math.max(slowest.worstAtMs, draw.atMs);
  const until = Math.min(slowest.worstAtMs + slowest.worstMs, draw.atMs + draw.elapsedMs);
  return {
    ...samples,
    drawLane: draw.lane,
    drawStartMs: draw.atMs.toFixed(1),
    longestDrawMs: draw.elapsedMs.toFixed(1),
    insideReadMs: draw.readMs.toFixed(1),
    gapOverlapMs: Math.max(0, until - from).toFixed(1),
  };
}

/** 16 份独立合成输入。每路必须收到同样数量的帧，且原生帧、解码器均已归还。 */
export function summarizeNative(report: NativeReport, expected: FileDigests, height: number) {
  const identity = checkIdentity(report, expected, report.files);
  if (report.outputOnly !== undefined && report.outputOnly !== false) throw new Error('仅解码输出不能代替逐路显示');
  if (report.queueOverflow !== undefined) {
    if (report.completed !== false) throw new Error('解码排队中止与完成状态冲突');
    throw new Error('独立解码中止，' + describeQueueOverflow(report.queueOverflow));
  }
  if (report.completed !== true || report.memory.reason !== '') throw new Error('独立解码被中止或触发内存保护');
  // 新组每个归还句柄必须对应一次画面调用。同步 draw 不能占用比整个测量更长的页面时间。
  const measuredDraws = report.drawCount !== undefined || report.drawTotalMs !== undefined;
  if (measuredDraws || report.outputOnly === false) {
    const { drawCount, drawTotalMs } = report;
    if (
      drawCount !== report.released ||
      typeof drawTotalMs !== 'number' ||
      !Number.isFinite(drawTotalMs) ||
      drawTotalMs < 0 ||
      drawTotalMs > report.elapsedMs + 0.001
    )
      throw new Error('绘制次数或同步时长不符');
  }
  if (
    report.height !== height ||
    report.width !== (height * 16) / 9 ||
    report.targetFps !== 25 ||
    report.bitrate !== 480000 * (height / 360) ** 2 ||
    !hasDistinctPictures(report) ||
    !report.formats.length ||
    !report.formats.every((name) => typeof name === 'string' && /^[A-Za-z0-9_-]{1,24}$/.test(name)) ||
    !Number.isFinite(report.drawP95Ms) ||
    report.drawP95Ms < 0 ||
    report.native !== 16 ||
    report.closed !== 16 ||
    !Number.isInteger(report.submitted) ||
    report.submitted <= 25 ||
    report.submitted > 250 ||
    report.released !== report.submitted * 16 ||
    !positive(report.elapsedMs) ||
    Math.round(report.elapsedMs / 1000) < 10 ||
    !positive(report.perLaneFps) ||
    report.perLaneFps !== (report.submitted * 1000) / report.elapsedMs ||
    report.errors.length ||
    report.lanes.length !== 16 ||
    report.lanes.some((lane) => !measuredLane(lane, report))
  )
    throw new Error('独立解码采样、逐路帧数或释放不完整');
  const slowest = report.lanes.reduce((worst, lane) => (lane.worstMs > worst.worstMs ? lane : worst));
  return {
    ...identity,
    fps: report.perLaneFps.toFixed(2),
    drawP95Ms: report.drawP95Ms.toFixed(2),
    peakQueue: peakQueueDepth(report.lanes),
    ...summarizeReadbacks(report),
    drawing: summarizeDrawing(report, slowest),
    maxGapMs: slowest.worstMs.toFixed(1),
    gapStartMs: slowest.worstAtMs.toFixed(1),
    // 逐路取投帧到输出回调的 P95，再列最慢一路。它包含浏览器内部等待和同一线程其它输出的占用。
    outputP95Ms: Math.max(...report.lanes.map((lane) => lane.outputP95Ms)).toFixed(1),
    steadyMaxMs: Math.max(...report.lanes.map((lane) => lane.steadyWorstMs)).toFixed(1),
    steadyP95Ms: Math.max(...report.lanes.map((lane) => lane.steadyP95Ms)).toFixed(1),
    released: report.released,
  };
}

/**
 * 同一台机器上分别运行原件与组合版，不同时占用浏览器资源。清单、负载和释放各自核对后，
 * 还要匹配实际引擎、浏览器版本与输出像素格式。硬件偏好相同不保证实际的输出格式相同。
 */
export function compareNative(
  engine: string,
  height: number,
  original: { report: NativeReport; files: FileDigests },
  integrated: { report: NativeReport; files: FileDigests },
) {
  const before = summarizeNative(original.report, original.files, height);
  const after = summarizeNative(integrated.report, integrated.files, height);
  const formats = (report: NativeReport) => [...report.formats].sort().join(',');
  if (
    original.report.engine !== engine ||
    integrated.report.engine !== engine ||
    before.version !== after.version ||
    formats(original.report) !== formats(integrated.report)
  )
    throw new Error('原件与组合版的引擎、浏览器版本或输出像素格式不同，请在相同环境重测');
  // 起止时间包含最后的 flush，不承诺每路一定达到目标帧率。保留实测差值及两版最大间隔。
  return {
    version: after.version,
    format: formats(integrated.report),
    originalAt: before.at,
    integratedAt: after.at,
    originalFps: before.fps,
    integratedFps: after.fps,
    deltaFps: (integrated.report.perLaneFps - original.report.perLaneFps).toFixed(2),
    originalPeakQueue: before.peakQueue,
    integratedPeakQueue: after.peakQueue,
    originalGapMs: before.maxGapMs,
    integratedGapMs: after.maxGapMs,
    originalOutputP95Ms: before.outputP95Ms,
    integratedOutputP95Ms: after.outputP95Ms,
    originalSteadyMs: before.steadyMaxMs,
    integratedSteadyMs: after.steadyMaxMs,
  };
}

/** 各路收帧和关闭必须配平。跳过的帧仍需关闭，数量单列，不能以其中一路多关抵消另一路少关。 */
function returnedPerLane(row: LadderReport['rows'][number], skipped: number) {
  const lanes = row.returned;
  return (
    lanes?.length === row.count &&
    lanes.every(
      (lane) =>
        Number.isInteger(lane.closed) &&
        lane.received === lane.closed &&
        Number.isInteger(lane.drawn) &&
        lane.drawn > 0 &&
        lane.drawn <= lane.closed &&
        lane.skipped === lane.closed - lane.drawn,
    ) &&
    lanes.reduce((sum, lane) => sum + lane.skipped, 0) === skipped
  );
}

/**
 * 只在启动保护明确记录了阈值和同一次内存读数时展示差额。报告还可能含浏览器异常原文，
 * 禁止直接打印 reason。旧报告缺少读数时保留原提示，不能用运行期的其它采样冒充启动值。
 */
function describeLadderBlock(row: LadderReport['rows'][number] | undefined, count: number) {
  const fallback = '检查原报告的保护原因';
  if (row?.count !== count || row.status !== 'blocked' || !row.before || typeof row.reason !== 'string')
    return fallback;
  const matched = /^(可用物理内存|提交余量)低于 ([1-9]\d{0,8}) MiB$/.exec(row.reason);
  if (!matched) return fallback;
  const measured = matched[1] === '提交余量' ? row.before.commitMiB : row.before.availableMiB;
  const limit = Number(matched[2]);
  if (measured === null || !Number.isSafeInteger(measured) || measured < 0 || measured >= limit) return fallback;
  return `启动前${matched[1]} ${measured} MiB，低于 ${limit} MiB，差 ${limit - measured} MiB`;
}

/** 只读单次逐档测试。更高档被保护时保留实际已完成的档位，不能把早先低档通过计作本轮全部完成。 */
export function summarizeLadder(
  report: LadderReport,
  expected: FileDigests,
  engine: string,
  height: number,
  run: string,
) {
  const identity = checkIdentity(report, expected, report.overrides);
  if (
    report.engine !== engine ||
    report.sdkAcknowledges !== true ||
    report.aligned !== true ||
    report.repeats !== 1 ||
    report.run !== run ||
    report.source !== 'H.264 ' + height + 'p25 4 Mbps 合成下行，无音频'
  )
    throw new Error('浏览器、输入、回执方式或批次不匹配');
  // 第一阶段构建产物链的分档入口最多接受 16 路，更高档属于其他专项，不合并比较。
  const levels = [1, 2, 4, 9, 16];
  if (!levels.includes(report.maximum)) throw new Error('未登记的逐路档位');
  const required = levels.slice(0, levels.indexOf(report.maximum) + 1);
  const completed: string[] = [];
  for (const [index, count] of required.entries()) {
    const row = report.rows[index];
    const stage = report.summary[index];
    if (!row || row.count !== count || row.status !== 'complete' || row.reason)
      throw new Error(
        count + ' 路未完成，已采到 ' + (completed.join('、') || '0') + ' 路，' + describeLadderBlock(row, count),
      );
    if (
      !stage ||
      stage.count !== count ||
      !positive(stage.elapsedMs) ||
      stage.elapsedMs < 10000 ||
      (stage.inputFps !== undefined && !positive(stage.inputFps)) ||
      (stage.allVisibleMs !== undefined && !positive(stage.allVisibleMs)) ||
      !positive(stage.slowestFps) ||
      !positive(stage.maxGapMs) ||
      !Number.isInteger(stage.stalls) ||
      stage.stalls < 0 ||
      !returnedPerLane(row, stage.skipped) ||
      stage.remaining !== 0 ||
      stage.unclosed !== 0 ||
      stage.stopAcknowledged !== 2 * count
    )
      throw new Error(count + ' 路的采样或停止确认不完整');
    completed.push(String(count));
  }
  if (report.summary.length !== required.length || report.rows.length !== required.length)
    throw new Error('包含额外采样，须单独核对该组');
  const last = report.summary.at(-1)!;
  return {
    ...identity,
    maximum: last.count,
    // 历史组缺少读数时不能用目标 25 FPS 或 0 ms 补位。首档首绘还包含合成码流的准备时间。
    inputFps: last.inputFps?.toFixed(2) ?? null,
    allVisibleMs: last.allVisibleMs ?? null,
    slowestFps: last.slowestFps.toFixed(2),
    maxGapMs: last.maxGapMs,
    stalls: last.stalls,
    skipped: last.skipped,
    acknowledgements: last.stopAcknowledged,
  };
}

type StopSample = CallReport['cooldown'][number];

/** 只有已启动的线程才需要确认端口。尚未初始化的线程可直接停止，但仍占一次创建与关闭计数。 */
function threadsRetired(stats: StopSample['stats']) {
  const { workersCreated, workersClosed, stopsSent, invalidStops, stopPorts, stopAcknowledged, unstartedStopped } =
    stats;
  return (
    positive(workersCreated) &&
    workersCreated === workersClosed &&
    stopsSent === workersCreated &&
    invalidStops === 0 &&
    positive(stopPorts) &&
    stopPorts === stopAcknowledged &&
    workersCreated - stopPorts === unstartedStopped &&
    unstartedStopped === stats.earlyRequests
  );
}

/** 每轮按监控、点呼、会议的次序运行。奇数轮出图后停，偶数轮建链中停，正常轮只有后两项需采集。 */
function retiredSessions(stats: Record<string, number>, calls: number, early: number, captures: number) {
  const sessionsEnded = stats.calls === calls && stats.closeCalls === calls && stats.earlyRequests === early;
  const playersEnded = stats.mounted === calls - early && stats.playersStopped === stats.mounted;
  const microphonesEnded = stats.capturesStarted === captures && stats.capturesStopped === captures;
  const audioEnded = positive(stats.audioCreated) && stats.audioCreated === stats.audioClosed;
  // 测试先用一对预热线程，每次业务各建两只。不能少启动一通又以“已建数量等于关闭数量”通过。
  const workersEnded = stats.workersCreated === 2 * (calls + 1) && threadsRetired(stats);
  return (
    sessionsEnded &&
    playersEnded &&
    microphonesEnded &&
    audioEnded &&
    workersEnded &&
    stats.requestedDevices === 0 &&
    stats.intervals === 0
  );
}

/** 每次关闭后立即检查本轮的帧与对象地址，避免下一次停止才归还旧资源。 */
function retiredRow(row: CallReport['rows'][number], calls: number, early: number, captures: number) {
  const { frameReceived, frameClosed, objectUrls, revokedUrls } = row.end.frames;
  return (
    retiredSessions(row.closed, calls, early, captures) &&
    positive(frameReceived) &&
    frameReceived === frameClosed &&
    positive(objectUrls) &&
    objectUrls === revokedUrls
  );
}

/** 静置期没有新输入。应与最后一轮已经完成的资源释放结果一致。 */
function mediaRetired(point: StopSample, last: CallReport['rows'][number]) {
  const framesClosed = positive(point.drawn) && point.drawn <= point.received && point.received === point.closed;
  const urlsRevoked = positive(point.urls) && point.urls === point.revoked;
  return (
    framesClosed &&
    urlsRevoked &&
    point.received === last.end.frames.frameReceived &&
    point.urls === last.end.frames.objectUrls &&
    Object.entries(last.closed).every(([name, value]) => point.stats[name] === value)
  );
}

/** 连续两个时点都为零残留时，还要通过累计计数判断中途是否又开过一条话路。 */
function stableAfterStop(point: StopSample, first: StopSample) {
  return (
    point.workers === 0 &&
    point.stats.intervals === 0 &&
    point.received === first.received &&
    point.drawn === first.drawn &&
    point.urls === first.urls &&
    Object.entries(first.stats).every(([name, count]) => point.stats[name] === count)
  );
}

/**
 * 标准观察是 8 轮和 30 秒，扩展观察是 24 轮和 60 秒。轮次由调用方明确选择，
 * 不能根据报告自称的长度跳过最后一轮或最后一分钟。两种均逐行核对正常结束与提前挂断。
 */
export function summarizeCalls(report: CallReport, expected: FileDigests, engine: string, rounds: 8 | 24 = 8) {
  const identity = checkIdentity(report, expected, report.overrides);
  const kinds = ['monitor', 'video', 'conference'];
  const coolSeconds = rounds === 8 ? 30 : 60;
  const checkpoints = rounds === 8 ? [3, 10, 20, 30] : [3, 10, 20, 30, 60];
  if (
    report.browserName !== engine ||
    report.rounds !== rounds ||
    report.coolSeconds !== coolSeconds ||
    report.rows.length !== rounds * kinds.length ||
    report.cooldown.length !== checkpoints.length
  )
    throw new Error('缺少完整的 ' + rounds + ' 轮开停与 ' + coolSeconds + ' 秒静置记录');
  let early = 0;
  let captures = 0;
  for (const [index, row] of report.rows.entries()) {
    const round = Math.floor(index / kinds.length) + 1;
    if (round % 2 === 0) early++;
    else if (index % kinds.length !== 0) captures++;
    if (
      row.round !== round ||
      row.kind !== kinds[index % kinds.length] ||
      row.early !== (round % 2 === 0) ||
      row.remaining !== 0 ||
      !retiredRow(row, index + 1, early, captures)
    )
      throw new Error('第 ' + round + ' 轮的业务顺序或关闭数量不符');
  }
  const last = report.rows.at(-1)!;
  const first = report.cooldown[0]!;
  for (const [index, seconds] of checkpoints.entries()) {
    const point = report.cooldown[index]!;
    // 定时器按毫秒调度，有小数取整误差。按报告记录的整秒检查点核对，不允许跳过中间一轮。
    const reached = positive(point.elapsedMs) && Math.round(point.elapsedMs / 1000) >= seconds;
    if (!reached || !mediaRetired(point, last) || !stableAfterStop(point, first))
      throw new Error('静置 ' + seconds + ' 秒的采样缺失、资源未归还或停后仍增长');
  }
  return {
    ...identity,
    calls: report.rows.length,
    closedFrames: first.closed,
    closedThreads: first.stats.workersClosed,
    closedAudio: first.stats.audioClosed,
    revoked: first.revoked,
  };
}

/** 当同一分辨率有成功文件和中途保护文件时取较新的一次。同一时刻优先显示未完成，避免旧结果掩盖新失败。 */
export function mostRecentNative(success: NativeReport | undefined, incomplete: NativeReport | undefined) {
  if (!success && !incomplete) throw new Error('未找到独立解码记录');
  if (!success) return incomplete!;
  if (!incomplete) return success;
  if (![success.at, incomplete.at].every((at) => Number.isFinite(Date.parse(at)))) throw new Error('无法比较采样时间');
  return Date.parse(success.at) > Date.parse(incomplete.at) ? success : incomplete;
}
