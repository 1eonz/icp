/**
 * 稳定观察工具只接受可归属到当前 37 件的本地报告。构造小型样本验证拒绝路径，
 * 避免依赖本机上一轮 Playwright 文件、浏览器驱动或业务数据。
 */
import { expect, test } from 'vitest';
import {
  compareNative,
  mostRecentNative,
  summarizeCalls,
  summarizeLadder,
  summarizeNative,
  type CallReport,
  type LadderReport,
  type NativeReport,
} from '../../build/integrated/observations';

const files = Object.fromEntries(Array.from({ length: 37 }, (_, index) => ['resource-' + index, 'digest-' + index]));
const at = '2026-12-21T19:20:00.000Z';
const browser = '159.0.0.1';

/** 目标 25 fps 只用于比较。16 路均正确归还的低吞吐样本仍应显示原始读数，不能改填目标值。 */
function nativeReport(submitted = 140): NativeReport {
  return {
    at,
    version: browser,
    engine: 'chromium',
    formats: ['NV12'],
    drawP95Ms: 0.5,
    files,
    height: 720,
    width: 1280,
    targetFps: 25,
    bitrate: 1920000,
    levels: Array.from({ length: 16 }, (_, index) => 28 + index * 12),
    bars: Array(16).fill(242),
    completed: true,
    native: 16,
    closed: 16,
    submitted,
    released: submitted * 16,
    elapsedMs: 10000,
    perLaneFps: submitted / 10,
    lanes: Array.from({ length: 16 }, (_, index) => ({
      decoded: submitted,
      firstMs: 80,
      worstMs: 90 + index,
      worstAtMs: 300 + index,
      steadyWorstMs: 65 + index,
      steadyP95Ms: 55 + index,
      steadyIntervals: submitted - 22,
      outputP95Ms: 25,
    })),
    errors: [],
    memory: { reason: '' },
  };
}

/** 用正常画面样本模拟误改文件名或手动混入诊断字段。输出正确也不代表绘制过这张画面。 */
test('只解码不显示不能进入逐路验收，旧版报告仍可以复查', () => {
  const report = nativeReport();
  const full = { ...report, outputOnly: false, drawCount: report.released, drawTotalMs: 640 };
  const summarize = (changes: Partial<NativeReport>) => summarizeNative({ ...full, ...changes }, files, 720);
  expect(summarize({})).toMatchObject({ fps: '14.00' });
  expect(() => summarize({ outputOnly: true })).toThrow('仅解码输出');
  expect(() => summarize({ drawCount: report.released - 1 })).toThrow('绘制次数');
  expect(() => summarize({ drawTotalMs: 10001 })).toThrow('同步时长');
  expect(() => summarize({ drawTotalMs: Number.NaN })).toThrow('同步时长');
  expect(() => summarize({ drawCount: undefined, drawTotalMs: undefined })).toThrow('绘制次数');
  expect(summarizeNative(report, files, 720)).toMatchObject({ fps: '14.00' });
});

/** 第 16 路最长回调间隔为 [315, 420] ms。第 1 路的画布操作也会占用同一主线程。 */
test('只记录首秒最长绘制与最慢输出间隔的交集，允许跨路和跨秒，历史缺项留空', () => {
  const report = nativeReport();
  const draw = { lane: 1, atMs: 290, elapsedMs: 120, readMs: 90 };
  const sample = {
    ...report,
    outputOnly: false,
    drawCount: report.released,
    drawTotalMs: 1200,
    startupDraw: draw,
    startupReadbacks: { count: 2, totalMs: 125, maxMs: 90 },
    steadyReadbacks: { count: 10, totalMs: 100, maxMs: 25 },
  };
  const inspect = (changes: Partial<NativeReport>) => summarizeNative({ ...sample, ...changes }, files, 720).drawing;
  expect(summarizeNative(report, files, 720).drawing).toEqual({ drawTotalMs: null });
  expect(inspect({})).toMatchObject({
    drawTotalMs: '1200.0',
    startupReads: 2,
    startupReadMs: '125.0',
    drawLane: 1,
    drawStartMs: '290.0',
    longestDrawMs: '120.0',
    insideReadMs: '90.0',
    gapOverlapMs: '95.0',
  });
  expect(inspect({ startupDraw: { ...draw, atMs: 310 } })).toMatchObject({ gapOverlapMs: '105.0' });
  expect(inspect({ startupDraw: { ...draw, atMs: 999 } })).toMatchObject({ gapOverlapMs: '0.0' });
  const empty = { count: 0, totalMs: 0, maxMs: 0 };
  expect(inspect({ startupDraw: null, startupReadbacks: empty })).not.toHaveProperty('longestDrawMs');
  // 不能用来自不同样本的合计、缺失的窗口或超过调用时长的读回来解释启动停顿。
  for (const change of [
    { startupDraw: null },
    { startupReadbacks: undefined },
    { steadyReadbacks: undefined },
    { startupReadbacks: { ...sample.startupReadbacks, count: 1 } },
    { startupReadbacks: { ...sample.startupReadbacks, count: report.released } },
    { drawTotalMs: 200 },
    ...[{ lane: 0 }, { lane: 17 }, { atMs: 30 }, { atMs: 1000 }, { elapsedMs: NaN }, { readMs: 125 }].map((bad) => ({
      startupDraw: { ...draw, ...bad },
    })),
  ])
    expect(() => inspect(change)).toThrow('首秒');
});

test('独立解码保留最慢一路的间隔，清单漂移、帧泄漏或通道缺失都不能计为已测', () => {
  const report = nativeReport();
  expect(summarizeNative(report, files, 720)).toMatchObject({
    fps: '14.00',
    maxGapMs: '105.0',
    gapStartMs: '315.0',
    steadyMaxMs: '80.0',
    steadyP95Ms: '70.0',
  });
  const damaged = structuredClone(report);
  damaged.lanes[4]!.steadyWorstMs = 1000;
  expect(() => summarizeNative(damaged, files, 720)).toThrow();
  damaged.lanes[4]!.steadyWorstMs = 70;
  damaged.lanes[4]!.worstAtMs = 10000;
  expect(() => summarizeNative(damaged, files, 720)).toThrow();
  expect(() => summarizeNative(report, files, 540)).toThrow();
  expect(() => summarizeNative(report, { ...files, 'resource-0': 'other' }, 720)).toThrow('37');
  expect(() => summarizeNative({ ...report, files: { ...files, extra: 'other' } }, files, 720)).toThrow('37');
  expect(() => summarizeNative({ ...report, closed: 15 }, files, 720)).toThrow();
  expect(() => summarizeNative({ ...report, released: 2239 }, files, 720)).toThrow();
  expect(() => summarizeNative({ ...report, levels: Array(16).fill(96) }, files, 720)).toThrow();
  expect(() => summarizeNative({ ...report, bars: Array(16).fill(20) }, files, 720)).toThrow();
  expect(() => summarizeNative({ ...report, perLaneFps: 25 }, files, 720)).toThrow();
  report.lanes[13]!.decoded--;
  expect(() => summarizeNative(report, files, 720)).toThrow();
});

/** 旧样本与真正的零队列分开。成功样本不得混入被保护中止的通道，也不能按其它路的峰值补齐。 */
test('十六路解码峰值区分缺测、零、临界值和超限', () => {
  const sample = nativeReport();
  const inspect = () => summarizeNative(sample, files, 720);
  expect(inspect().peakQueue).toBeNull();
  sample.lanes[15]!.peak = 0;
  expect(inspect).toThrow('峰值');
  for (const lane of sample.lanes) lane.peak = 0;
  expect(inspect().peakQueue).toBe(0);
  sample.lanes[9]!.peak = 25;
  expect(inspect().peakQueue).toBe(25);
  for (const invalid of [26, -1, 1.5, NaN, Infinity]) {
    sample.lanes[9]!.peak = invalid;
    expect(inspect).toThrow('峰值');
  }
});

/** 复现本机第 16 路积压。已送减已出还包括解码中的帧，不能用差值 27 代替观察到的队列深度 26。 */
test('解码保护中止保留通道、单调钟和进度，拒绝计数矛盾或完成状态冲突', () => {
  const report = nativeReport();
  const overflow = { lane: 16, atMs: 4324, queued: 26, submitted: 109, decoded: 82 };
  const inspect = (change: Partial<typeof overflow>, completed = false) =>
    summarizeNative({ ...report, queueOverflow: { ...overflow, ...change }, completed }, files, 720);
  expect(() => inspect({})).toThrow('第 16 路在 4324 ms 时排队 26 帧，超过一秒输入量。已送 109，已输出 82');
  expect(() => inspect({}, true)).toThrow('冲突');
  for (const invalid of [
    { lane: 0 },
    { lane: 17 },
    { queued: 25 },
    { atMs: -1 },
    { atMs: NaN },
    { decoded: -1 },
    { decoded: 84 },
    { submitted: 251 },
    { submitted: 109.5 },
  ])
    expect(() => inspect(invalid)).toThrow('无效');
});

/** 时间是在同一浏览器页面上取得，提交到输出不能超过整段采样；队列很小仍可能有长等待。 */
test('按最慢一路保留提交到输出的 P95，不用输入队列峰值估算延迟', () => {
  const sample = nativeReport();
  for (const lane of sample.lanes) lane.peak = 1;
  sample.lanes[4]!.outputP95Ms = 300;
  expect(summarizeNative(sample, files, 720)).toMatchObject({ outputP95Ms: '300.0', peakQueue: 1 });
  sample.lanes[4]!.outputP95Ms = sample.elapsedMs + 2;
  expect(() => summarizeNative(sample, files, 720)).toThrow('采样');
});

/** 旧样本没有计时，与开发者明确观察到没有读回分开。相同线程的同步等待不能超过观察区间。 */
test('原生解码读回耗时区分缺项和零次，拒绝不可能的次数和用时', () => {
  const report = nativeReport();
  const inspect = (count: number, totalMs: number, maxMs: number) =>
    summarizeNative({ ...report, steadyReadbacks: { count, totalMs, maxMs } }, files, 720);
  expect(summarizeNative(report, files, 720).reads).toBeNull();
  expect(inspect(0, 0, 0)).toMatchObject({ reads: 0, readTotalMs: '0.0', readMaxMs: '0.0' });
  expect(inspect(20, 210, 15)).toMatchObject({ reads: 20, readTotalMs: '210.0', readMaxMs: '15.0' });
  for (const [count, total, peak] of [
    [0, 1, 1],
    [0.5, 1, 1],
    [report.released + 1, 0, 0],
    [1, 2, 3],
    [3, 10, 3],
    [100, 9001, 100],
    [3, NaN, 0],
  ] as const) {
    expect(() => inspect(count, total, peak)).toThrow('读回');
  }
});

/** 不按结果好坏选样本。输入条件或文件清单不相符时中止比较，吞吐更低时保留负差值。 */
test('16 路对照先核对两份清单、浏览器和实际像素格式，禁止原件误用组合报告', () => {
  const baseline = { ...files, 'resource-0': 'old' };
  const previous = { ...nativeReport(200), files: baseline };
  const compare = (changes: Partial<NativeReport>) =>
    compareNative(
      'chromium',
      720,
      { report: previous, files: baseline },
      { report: { ...nativeReport(), ...changes }, files },
    );
  expect(compare({})).toMatchObject({ originalFps: '20.00', integratedFps: '14.00', deltaFps: '-6.00' });
  expect(() => compare({ engine: 'firefox' })).toThrow('引擎');
  expect(() => compare({ version: '159.1' })).toThrow('浏览器版本');
  expect(() => compare({ formats: ['BGRX'] })).toThrow('像素格式');
  expect(() => compare({ files: baseline })).toThrow('37');
  expect(() => compare({ drawP95Ms: -1 })).toThrow('采样');
  expect(() => compare({ formats: [] })).toThrow('采样');
});

test('同名独立解码新一次触发保护不能沿用旧成功记录，恢复后才采用较新的完整记录', () => {
  const complete = nativeReport();
  const blocked = { ...complete, completed: false, at: '2026-12-21T19:21:00.000Z' };
  expect(() => mostRecentNative(undefined, undefined)).toThrow();
  expect(mostRecentNative(complete, blocked)).toBe(blocked);
  expect(() => summarizeNative(blocked, files, 720)).toThrow('中止');
  complete.at = blocked.at;
  expect(mostRecentNative(complete, blocked)).toBe(blocked);
  complete.at = '2026-12-21T19:22:00.000Z';
  expect(mostRecentNative(complete, blocked)).toBe(complete);
  expect(() => mostRecentNative(complete, { ...blocked, at: '' })).toThrow('时间');
});

/** 逐路测试只到四路时报告明确写四路。更高档保护、旧实现代发确认或中间档位遗漏都需暴露。 */
test('逐路档位、输入、实际 131 与停止计数按批次核对，不跨版本取较好数据', () => {
  const levels = [1, 2, 4];
  const input: LadderReport = {
    at,
    browser,
    engine: 'chromium',
    maximum: 4,
    overrides: files,
    sdkAcknowledges: true,
    aligned: true,
    repeats: 1,
    run: '7',
    source: 'H.264 1080p25 4 Mbps 合成下行，无音频',
    rows: levels.map((count) => ({
      count,
      status: 'complete',
      reason: '',
      returned: Array.from({ length: count }, () => ({ received: 210, drawn: 209, closed: 210, skipped: 1 })),
    })),
    summary: levels.map((count) => ({
      count,
      elapsedMs: 10100,
      slowestFps: 24,
      stalls: 0,
      skipped: count,
      maxGapMs: 84,
      remaining: 0,
      stopAcknowledged: count * 2,
      unclosed: 0,
    })),
  };
  const review = (changes: Partial<LadderReport>) =>
    summarizeLadder({ ...input, ...changes }, files, 'chromium', 1080, '7');
  expect(review({})).toMatchObject({ maximum: 4, slowestFps: '24.00', acknowledgements: 8, skipped: 4, stalls: 0 });
  // 合成输入也会被主线程拖慢。缺项保留为空，低于目标的真实输入不能默认为 25。
  expect(review({})).toMatchObject({ inputFps: null, allVisibleMs: null });
  const summary = input.summary.map((stage) => ({ ...stage, inputFps: 24.2, allVisibleMs: stage.count * 125 }));
  expect(review({ summary })).toMatchObject({ inputFps: '24.20', allVisibleMs: 500 });
  expect(() => review({ summary: summary.map((stage) => ({ ...stage, inputFps: 0 })) })).toThrow('采样');
  expect(() => review({ summary: summary.map((stage) => ({ ...stage, allVisibleMs: NaN })) })).toThrow('采样');
  expect(() => review({ run: '8' })).toThrow('批次');
  expect(() => review({ sdkAcknowledges: false })).toThrow('回执');
  expect(() => review({ maximum: 9 })).toThrow('9 路未完成');
  expect(() => review({ rows: input.rows.slice(1) })).toThrow('1 路未完成');
  expect(() =>
    review({ maximum: 9, rows: [...input.rows, { count: 9, status: 'blocked', reason: 'memory' }] }),
  ).toThrow('9 路未完成');
  // 只允许格式受控且与启动快照相符的内存保护进入命令行，不能打印其它异常中的参数或日志。
  const blocked = (reason: string, commitMiB: number | null = 6482) =>
    review({
      maximum: 9,
      rows: [...input.rows, { count: 9, status: 'blocked', reason, before: { availableMiB: 6230, commitMiB } }],
    });
  expect(() => blocked('提交余量低于 7552 MiB')).toThrow('启动前提交余量 6482 MiB，低于 7552 MiB，差 1070 MiB');
  expect(() => blocked('可用物理内存低于 6500 MiB')).toThrow('启动前可用物理内存 6230 MiB，低于 6500 MiB，差 270 MiB');
  expect(() => blocked('提交余量低于 7552 MiB', null)).toThrow('检查原报告');
  expect(() => blocked('提交余量低于 7552 MiB', 7552)).toThrow('检查原报告');
  expect(() => blocked('提交余量低于 7552 MiB 额外信息')).toThrow(
    /^9 路未完成，已采到 1、2、4 路，检查原报告的保护原因$/,
  );
  // 让两路总数相等但各自相差一帧，不能由汇总的零残留认定为完整释放。
  const altered = structuredClone(input.rows);
  const lanes = altered[1]!.returned!;
  lanes[0]!.closed--;
  lanes[1]!.closed++;
  expect(() => review({ rows: altered })).toThrow('2 路');
  expect(() => review({ aligned: false })).toThrow('批次');
  input.summary[1]!.stopAcknowledged--;
  expect(() => review({})).toThrow('2 路');
});

/** 每行是截至该次挂断时的累计读数，包含预热时已经退出的两只专用线程和一个音频上下文。 */
function callsFixture(rounds: 8 | 24): CallReport {
  const rows: CallReport['rows'] = [];
  for (let round = 1; round <= rounds; round++) {
    const early = round % 2 === 0;
    for (const [index, kind] of ['monitor', 'video', 'conference'].entries()) {
      const calls = rows.length + 1;
      const mounted = Math.floor(round / 2) * 3 + (early ? 0 : index + 1);
      const captures = Math.floor(round / 2) * 2 + (early ? 0 : index);
      const workers = 2 + calls * 2;
      const unstarted = calls - mounted;
      const frames = mounted * 30 + 90;
      const urls = calls + 1;
      rows.push({
        kind,
        early,
        round,
        remaining: 0,
        closed: {
          calls,
          closeCalls: calls,
          earlyRequests: unstarted,
          mounted,
          playersStopped: mounted,
          capturesStarted: captures,
          capturesStopped: captures,
          audioCreated: mounted + 1,
          audioClosed: mounted + 1,
          workersCreated: workers,
          workersClosed: workers,
          stopsSent: workers,
          invalidStops: 0,
          unstartedStopped: unstarted,
          stopPorts: workers - unstarted,
          stopAcknowledged: workers - unstarted,
          requestedDevices: 0,
          intervals: 0,
        },
        end: { frames: { frameReceived: frames, frameClosed: frames, objectUrls: urls, revokedUrls: urls } },
      });
    }
  }
  const last = rows.at(-1)!;
  const { frameReceived, objectUrls } = last.end.frames;
  const coolSeconds = rounds === 8 ? 30 : 60;
  return {
    at,
    browser,
    browserName: 'chromium',
    overrides: files,
    rounds,
    coolSeconds,
    rows,
    cooldown: [3, 10, 20, 30, 60]
      .filter((seconds) => seconds <= coolSeconds)
      .map((seconds) => ({
        stats: { ...last.closed },
        elapsedMs: seconds * 1000,
        workers: 0,
        received: frameReceived,
        drawn: frameReceived - 1,
        closed: frameReceived,
        urls: objectUrls,
        revoked: objectUrls,
      })),
  };
}

/** 四个冷却检查点分别核对。中间复发的线程不能由最后一个时刻已归零掩盖。 */
test('通话与会议交替 8 轮，逐轮与静置期核对播放器、专用线程、音频和对象地址', () => {
  const input = callsFixture(8);
  const review = () => summarizeCalls(input, files, 'chromium');
  expect(review()).toMatchObject({ calls: 24, closedAudio: 13, closedThreads: 50, closedFrames: 450, revoked: 25 });
  input.cooldown[1]!.stats.audioClosed = 12;
  expect(review).toThrow('10 秒');
  input.cooldown[1]!.stats.audioClosed = 13;
  input.cooldown[2]!.workers = 1;
  expect(review).toThrow('20 秒');
  input.rows[9]!.remaining = 1;
  expect(review).toThrow('第 4 轮');
});

/** 延长测试逐次检验 72 次释放。即使旧资源在下一轮被动释放，也要定位到第一次不平衡的轮次。 */
test('24 轮开停禁止缺少最后一次静置，也不能掩盖中间一轮的遗留帧或停止未确认', () => {
  const input = callsFixture(24);
  const review = () => summarizeCalls(input, files, 'chromium', 24);
  expect(review()).toMatchObject({ calls: 72, closedThreads: 146, closedAudio: 37, revoked: 73 });
  expect(() => summarizeCalls(input, files, 'chromium')).toThrow('8 轮');
  const row = input.rows[39]!;
  row.end.frames.frameClosed--;
  expect(review).toThrow('第 14 轮');
  row.end.frames.frameClosed++;
  const previous = row.closed.stopAcknowledged!;
  row.closed.stopAcknowledged = previous - 1;
  expect(review).toThrow('第 14 轮');
  row.closed.stopAcknowledged = previous;
  input.cooldown[4]!.revoked--;
  expect(review).toThrow('60 秒');
  input.cooldown.pop();
  expect(review).toThrow('24 轮');
});
