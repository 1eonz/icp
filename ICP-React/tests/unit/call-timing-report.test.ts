/**
 * 本地报告只读取已知格式的下行标记。用六秒合成输入覆盖静音缺口、同条件配对和版本拒绝，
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
