/**
 * 只验证现场报告的完成判断。以下全部是构造计数，用于防止跳过、部分执行或跨组合摘要被当成实测通过。
 */
import { expect, test } from 'vitest';
import { reviewWall, wallPlan } from '../../build/wall16';

const expected = { page: '1', player: '2', rtp: '3', decoder: '4', glue: '5', wasm: '6' };

/** 长稳只选择一个明确的浏览器和分辨率。原有短测不能冒充八小时，停流仍要逐路核对。 */
test('长稳单独验收时间、清理和选项，旧测试的四组参数保持不变', () => {
  expect(wallPlan([])).toMatchObject({
    engines: ['chromium', 'firefox'],
    heights: [720, 1080],
    soak: false,
    sdk: false,
  });
  expect(wallPlan(['--sdk', '--soak=firefox-1080'])).toMatchObject({
    engines: ['firefox'],
    heights: [1080],
    soak: true,
    sdk: true,
    noSurface: false,
  });
  // 同一六文件候选允许单独换回每路画布。普通组禁止携带本参数，避免误读原对照路径。
  expect(wallPlan(['--sdk', '--no-surface'])).toMatchObject({ sdk: true, noSurface: true });
  expect(() => wallPlan(['--no-surface'])).toThrow();
  // 组合版使用独立 SDK 中的固定 RTP 模块，不能再与旧版改件、画布或单独 WASM 混用。
  expect(wallPlan(['--integrated'])).toMatchObject({ integrated: true, wasm: 'rtp', sdk: false, noSurface: false });
  for (const extra of ['--sdk', '--no-surface', '--wasm=64', '--wasm=rtp'])
    expect(() => wallPlan(['--integrated', extra])).toThrow();
  for (const args of [['--sdk', '--wasm=64'], ['--sdk', '--sdk'], ['--soak=firefox'], ['--soak=chrome-1080']])
    expect(() => wallPlan(args)).toThrow();
  const data = report();
  data.rows.length = data.summary.length = 5;
  expect(reviewWall(data, expected, 'chromium', true)).toContain('第 5 档');
  data.summary[4]!.elapsedMs = 28800000;
  expect(reviewWall(data, expected, 'chromium', true)).toBe('');
  data.summary[4]!.remaining = 1;
  expect(reviewWall(data, expected, 'chromium', true)).toContain('第 5 档');
});

test('单独核验第一阶段的文件与余量，不允许同时声明长稳或把六个改件当作整套', () => {
  expect(wallPlan(['--integrated', '--preflight'])).toMatchObject({
    preflightOnly: true,
    integrated: true,
    soak: false,
  });
  expect(wallPlan(['--integrated']).preflightOnly).toBe(false);
  expect(() => wallPlan(['--preflight', '--soak=chromium-720'])).toThrow();
  expect(() => wallPlan(['--preflight', '--preflight'])).toThrow();
  const hashes = Object.fromEntries(Array.from({ length: 37 }, (_, i) => ['file' + i, 'hash' + i]));
  const data = { ...report(), overrides: { ...hashes } };
  expect(reviewWall(data, hashes, 'chromium', false, true)).toBe('');
  expect(() => reviewWall(report(), expected, 'chromium', false, true)).toThrow('37');
  data.overrides.file11 = '另一组';
  expect(() => reviewWall(data, hashes, 'chromium', false, true)).toThrow('37');
});

/** 预期四档预热加三次十六路。每路应有 RTP 和解码线程各一次确认，帧和线程均须归零。 */
function report() {
  const counts = [1, 2, 4, 9, 16, 16, 16];
  return {
    engine: 'chromium',
    browser: '模拟',
    overrides: { ...expected },
    rows: counts.map((count) => ({ count, status: 'complete', reason: '' })),
    summary: counts.map((count) => ({
      count,
      elapsedMs: count === 16 ? 60000 : 10000,
      inputFps: 25,
      slowestFps: 23,
      maxGapMs: 650,
      unclosed: 0,
      stopAcknowledged: count * 2,
      remaining: 0,
    })),
  };
}

test('完整采样不代表流畅，保留停顿数值并独立检查每轮停流结果', () => {
  const data = report();
  expect(reviewWall(data, expected, 'chromium')).toBe('');
  expect(data.summary.at(-1)?.maxGapMs).toBe(650);
  for (const changes of [
    { unclosed: 1 },
    { remaining: 1 },
    { stopAcknowledged: 31 },
    { elapsedMs: 59999 },
    { slowestFps: 0 },
  ]) {
    const changed = report();
    Object.assign(changed.summary[5]!, changes);
    expect(reviewWall(changed, expected, 'chromium')).toContain('第 6 档');
  }
});

test('保护性跳过、缺轮次与重复低档都不计入十六路完成', () => {
  const data = report();
  data.rows[4]!.status = 'blocked';
  data.rows[4]!.reason = '提交余量不足';
  expect(reviewWall(data, expected, 'chromium')).toContain('16 路 提交余量不足');
  const short = report();
  short.summary.pop();
  expect(reviewWall(short, expected, 'chromium')).toContain('三轮');
  const repeated = report();
  repeated.rows[6]!.count = 9;
  expect(reviewWall(repeated, expected, 'chromium')).toContain('第 7 档');
});

test('不混用其它浏览器或同名不同内容的产物', () => {
  expect(() => reviewWall(report(), expected, 'firefox')).toThrow('浏览器');
  expect(() => reviewWall(report(), { ...expected, glue: '另一组' }, 'chromium')).toThrow('六文件');
});
