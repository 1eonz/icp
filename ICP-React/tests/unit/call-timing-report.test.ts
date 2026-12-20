/**
 * 本地报告只读取已知格式的下行标记。用六秒和二十四秒合成输入覆盖静音缺口、变速校验与同条件配对，
 * 不读取 dist 下的实测结果，因此新检出的工程也能完成单元测试。
 */
import { expect, test } from 'vitest';
import { compareTiming, packTiming } from '../../build/call-timing-report';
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
