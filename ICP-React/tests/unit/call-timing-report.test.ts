/**
 * 本地报告只读取已知格式的下行标记。用六秒和二十四秒合成输入覆盖静音缺口、变速校验与同条件配对，
 * 不读取 dist 下的实测结果，因此新检出的工程也能完成单元测试。
 */
import { expect, test } from 'vitest';
import { compareDecoderTiming, compareTiming, packTiming, type DecoderRecording } from '../../build/call-timing-report';
import lock from '../../build/runtime-lock.json';
import { callTimingReport } from '../e2e/call-timing';

/** 首包起每秒 25 个弱音标记，接着 25 包数字静音。投递后等 5 ms 到页、15 ms 提交和 60 ms 起播。 */
function fixture() {
  const arrival = Array.from({ length: 300 }, (_, i) => 10000 + 20 * i);
  const marks = arrival.flatMap((ms, index) =>
    index % 50 < 25 ? [{ index, submitMs: ms + 20, playoutMs: ms + 80 }] : [],
  );
  return callTimingReport(arrival, {
    marks,
    inputMs: arrival.map((time) => time + 5),
    invalid: 0,
    silence: 94,
    peakAheadMs: 100,
    blockedMs: 1200,
  });
}

test('离线图保留静音缺口和毫秒分段，不复制原始时钟及额外业务字段', () => {
  const report = fixture();
  const result = packTiming({ ...report, ...{ note: '禁止复制' } }, true);
  expect(result.points).toHaveLength(150);
  expect(result.points[24]).toEqual([24, 0, 5, 15, 60, 80, 80]);
  expect(result.points[25]).toEqual([50, 0, 5, 15, 60, 80, 80]);
  expect(JSON.stringify(result)).not.toContain('禁止复制');
  expect(result.points.at(-1)?.[0]).toBe(274);
});

test('未排入弱音、重复编号、非有限时差或分段之和不一致均拒绝出图', () => {
  const report = fixture();
  expect(() => packTiming(report, false)).toThrow('标记');
  expect(() => packTiming({ ...report, scheduled: 149 }, true)).toThrow('标记');
  for (const change of [{ index: 0 }, { aheadMs: NaN }, { totalMs: 20 }, { fromTickMs: 200 }]) {
    const broken = fixture();
    Object.assign(broken.timeline[1]!, change);
    expect(() => packTiming(broken, true)).toThrow('预期编号 1');
  }
});

test('只对照同环境、同锁定文件和同一阻塞条件的原件与完整候选', () => {
  const original = {
    browser: '162.0',
    cpu: '本机',
    platform: ['设备', '系统'],
    variant: 'original',
    files: lock.sdk,
    overrides: {},
    quiet: true,
    stallMs: 1200,
    holdMs: 0,
    report: fixture(),
  };
  const paths = [
    'msp-plugin.js',
    'huaweiSDK/ICPSDK_ALL.js',
    'worker/rtp.handle.worker.js',
    'worker/video.play.worker.js',
    'worker/wasm/sdk.js',
    'worker/wasm/sdk.wasm',
  ];
  const candidate = {
    ...original,
    variant: 'bridge-transfer-capture-worker-rtp-surface-speech-flow',
    overrides: Object.fromEntries(paths.map((path) => ['sdk/multi/js/' + path, 'a'.repeat(64)])),
  };
  expect(compareTiming(original, candidate, 'quiet').runs).toHaveLength(2);
  expect(() => compareTiming(original, candidate, 'delivery')).toThrow('送包条件');
  expect(() => compareTiming(original, { ...candidate, files: {} }, 'quiet')).toThrow('锁定文件');
  expect(() => compareTiming(original, { ...candidate, browser: '159.0' }, 'quiet')).toThrow('浏览器版本');
  expect(() => compareTiming(original, { ...candidate, overrides: {} }, 'quiet')).toThrow('候选组合');
  expect(() =>
    compareTiming(
      original,
      { ...candidate, overrides: { ...candidate.overrides, 'sdk/multi/js/msp-plugin.js': '短摘要' } },
      'quiet',
    ),
  ).toThrow('候选组合');
});

/** 两包共用节点，固定 20 ms 间隔。实验组只让第 51、52 包以 16/15 倍播放，用来手算缩短量。 */
function recoveryFixture(paced: boolean) {
  const arrival = Array.from({ length: 1200 }, (_, index) => 10000 + index * 20);
  const marks = arrival.map((_, index) => {
    const first = index - (index % 2);
    // 第 53 包短暂降至 200 ms 内，之后再一次达到 200，必须从第 57 包开始计算持续恢复。
    const high = first === 50 || first === 54 || (!paced && first >= 56);
    const submitMs = arrival[first]! + (high ? 140 : 20);
    const offsetMs = paced && index === 51 ? 18.75 : (index % 2) * 20;
    return { index, submitMs, playoutMs: submitMs + 60 + offsetMs };
  });
  const report = callTimingReport(arrival, {
    inputMs: arrival.map((time) => time + 5),
    marks,
    invalid: 0,
    silence: 0,
    peakAheadMs: 100,
    blockedMs: 1200,
    pacing: {
      holes: 1,
      overlapMs: 0,
      lastRate: 1,
      peakRate: paced ? Math.fround(16 / 15) : 1,
      lastFastInput: paced ? 58 : 0,
      savedMs: paced ? 2.5 : 0,
      fasterBlocks: paced ? 1 : 0,
    },
  });
  const variant = 'bridge-transfer-capture-worker-rtp-surface-speech-flow';
  const paths = [
    'msp-plugin.js',
    'huaweiSDK/ICPSDK_ALL.js',
    'worker/rtp.handle.worker.js',
    'worker/video.play.worker.js',
    'worker/wasm/sdk.js',
    'worker/wasm/sdk.wasm',
  ];
  return {
    browser: '162.0',
    cpu: '本机',
    platform: ['设备', '系统'],
    variant: paced ? variant + '-weak-pace' : variant,
    files: lock.sdk,
    overrides: Object.fromEntries(
      paths.map((path, i) => ['sdk/multi/js/' + path, (paced && !i ? 'b' : 'a').repeat(64)]),
    ),
    quiet: false,
    noisy: true,
    stallMs: 1200,
    holdMs: 0,
    report,
  };
}

test('长组从最后一次达到门限之后计算恢复，用块内第二包校验提速和退出', () => {
  const { runs, packets } = compareTiming(recoveryFixture(false), recoveryFixture(true), 'noise');
  expect(packets).toBe(1200);
  expect(runs[0]!.recovery).toMatchObject({ recoveredAt: undefined, faster: 0, savedMs: 0 });
  expect(runs[1]!.recovery).toMatchObject({ recoveredAt: 56, faster: 1, savedMs: 2.5 });
  expect(runs[1]!.points.at(-1)![0]).toBe(1199);
});

test('拒绝混用不同的 Worker、同一播放器、错误的噪声组和六秒样本', () => {
  const first = recoveryFixture(false);
  const second = recoveryFixture(true);
  expect(() => compareTiming(first, { ...second, overrides: first.overrides }, 'noise')).toThrow('候选组合');
  expect(() => compareTiming(first, second, 'recover')).toThrow('送包条件');
  expect(() => compareTiming(first, { ...second, report: fixture() }, 'noise')).toThrow('标记');
  second.overrides['sdk/multi/js/worker/video.play.worker.js'] = 'c'.repeat(64);
  expect(() => compareTiming(first, second, 'noise')).toThrow('候选组合');
});

test('长组不能用摘要掩盖标记缺失、倍率偏差、排程重叠或直到最后一秒还在提速', () => {
  const base = recoveryFixture(false);
  for (const changes of [
    { fasterBlocks: 0 },
    { savedMs: 3 },
    { peakRate: 1.5 },
    { overlapMs: 1 },
    { lastRate: 1.06 },
    { lastFastInput: 1151 },
  ]) {
    const item = recoveryFixture(true);
    Object.assign(item.report.pacing!, changes);
    expect(() => compareTiming(base, item, 'noise')).toThrow('倍率');
  }
  const changed = recoveryFixture(true);
  const row = changed.report.timeline[51]!;
  row.aheadMs += 1;
  row.totalMs += 1;
  row.fromTickMs += 1;
  expect(() => compareTiming(base, changed, 'noise')).toThrow('块内');
  changed.report.timeline.pop();
  expect(() => compareTiming(base, changed, 'noise')).toThrow('标记');
});

/** 三份独立合成计时，分别用 80、90、100 ms 总时差辨认显示顺序。真实 SDK 文件由打包测试另行核对。 */
function decoderFixtures() {
  const files: Record<string, string> = { 'sdk/multi/js/worker/video.play.worker.js': 'a'.repeat(64) };
  for (let index = 1; index < 37; index++) files['test-' + index] = 'b'.repeat(64);
  const arrivals = Array.from({ length: 300 }, (_, i) => 20000 + i * 20);
  /** 两个正常组含预热共四只线程。故障组只加一个解码端，仍是一条点呼。 */
  function sample(index: number): DecoderRecording {
    const restored = index === 2;
    const workers = restored ? 5 : 4;
    const report = callTimingReport(arrivals, {
      inputMs: arrivals.map((ms) => ms + 5),
      marks: arrivals.map((ms, i) => ({ index: i, submitMs: ms + 20, playoutMs: ms + 80 + index * 10 })),
      invalid: 0,
      silence: 0,
      peakAheadMs: 120,
      blockedMs: 0,
      pacing: { holes: 0, overlapMs: 0, lastRate: 1, peakRate: 1, lastFastInput: 0, savedMs: 0, fasterBlocks: 0 },
    });
    return {
      at: '2026-12-23T00:00:00.000Z',
      source: '单路模拟点呼，1080p25 H.264，8 kHz PCMA 弱音标记，每包 20 ms，单声道',
      browser: '162.0',
      cpu: '测试机',
      platform: ['系统', '版本'],
      variant: index ? 'integrated-transfer-capture-worker-rtp-surface-speech-flow' : 'original',
      files: lock.sdk,
      overrides: index ? { ...files } : {},
      quiet: false,
      noisy: false,
      stallMs: 0,
      holdMs: 0,
      decoder: { engine: 'firefox', scenario: restored ? 'wasm-restored' : 'wasm-steady', planes: 450 },
      frames: { yuvReceived: 175, yuvAck: 175, invalidI420: 0 },
      stats: {
        workersCreated: workers,
        workersClosed: workers,
        audioCreated: 2,
        audioClosed: 2,
        capturesStarted: 1,
        capturesStopped: 1,
        requestedDevices: 0,
        intervals: 0,
      },
      report,
    };
  }
  const original = sample(0);
  const steady = sample(1);
  const restored = sample(2);
  const compare = () => compareDecoderTiming('firefox', files, original, steady, restored);
  return { original, steady, restored, compare };
}

test('点呼图分开对照原件与组合、组合正常与换代后，只展示相对时差和线程摘要', () => {
  const { compare } = decoderFixtures();
  const pairs = compare();
  expect(pairs.map((pair) => pair.signal)).toEqual(['wasm-steady', 'wasm-restored']);
  expect(pairs.map((pair) => pair.runs.map((run) => run.points[0]![5]))).toEqual([
    [80, 90],
    [90, 100],
  ]);
  expect(pairs[1]!.decoderHash).toBe('a'.repeat(12));
  expect(pairs[1]!.runs[1]).toMatchObject({ delays: [100, 100, 100], holes: 0, uploads: 150 });
  expect(JSON.stringify(pairs)).not.toMatch(/测试机|test-1|2026-12-23/);
});

test('恢复后延迟以实际投递为起点逐包计算，末包正常也要显示中途排程空隙和最大等待', () => {
  const { restored, compare } = decoderFixtures();
  // 连续改变 16 包的提交等待，超过 300 包的 5%。摘要仍为原始读数，报告必须从时间线复算。
  for (const row of restored.report.timeline.slice(70, 86)) {
    const extraMs = row.index === 85 ? 150 : 50;
    row.toSubmitMs += extraMs;
    row.totalMs += extraMs;
    row.fromTickMs += extraMs;
  }
  restored.report.pacing!.holes = 1;
  expect(compare()[1]!.runs[1]).toMatchObject({ delays: [100, 150, 250], holes: 1 });
});

test('解码对照拒绝同名旧版本、错标组、重开整条连接、未出图、资源未归还或弱音缺包', () => {
  const { restored, steady, compare } = decoderFixtures();
  restored.source = '无视频';
  expect(compare).toThrow('计时条件');
  restored.source = steady.source;
  restored.report.pacing!.savedMs = 1;
  expect(compare).toThrow('常速');
  restored.report.pacing!.savedMs = 0;
  steady.overrides['test-1'] = 'c'.repeat(64);
  expect(compare).toThrow('运行清单');
  steady.overrides['test-1'] = restored.overrides['test-1']!;
  restored.decoder.scenario = 'wasm-steady';
  expect(compare).toThrow('计时条件');
  restored.decoder.scenario = 'wasm-restored';
  for (const key of ['workersCreated', 'audioClosed', 'capturesStopped', 'intervals'] as const) {
    restored.stats[key]++;
    expect(compare).toThrow('回收');
    restored.stats[key]--;
  }
  restored.decoder.planes = 0;
  expect(compare).toThrow('绘制');
  restored.decoder.planes = 450;
  restored.frames.yuvAck--;
  expect(compare).toThrow('回收');
  restored.frames.yuvAck++;
  restored.report.timeline.pop();
  expect(compare).toThrow('标记');
});
