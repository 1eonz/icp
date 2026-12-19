/** 模拟 Playwright 的完整用例标题，防止六文件组合误跑原件转移探针、长稳跨档和工作台误启媒体压力。 */
import { expect, test } from 'vitest';
import { suiteFilter } from '../../build/suite-filter';

test('组合只在自己的标签内筛选，保留额外路径和参数', () => {
  for (const args of [['--grep', 'WASM 独占|软件帧'], ['-g', 'WASM 独占|软件帧'], ['--grep=WASM 独占|软件帧']]) {
    const [flag, expression, ...rest] = suiteFilter('@media-(?:candidate|bridge)', [...args, 'media-flow.spec.ts']);
    expect(flag).toBe('--grep');
    expect(rest).toEqual(['media-flow.spec.ts']);
    const match = new RegExp(expression!);
    expect(match.test('file @media-bridge WASM 独占 I420 输出')).toBe(true);
    expect(match.test('file @media-compare WASM 独占 I420 副本转移')).toBe(false);
    expect(match.test('file @media-bridge 首张软件帧')).toBe(true);
    expect(match.test('file @media-bridge 其它')).toBe(false);
  }
});

test('八小时长稳只匹配所选分档，工作台额外排除条件不覆盖媒体隔离', () => {
  const ladder = new RegExp(suiteFilter('@media-ladder', ['--grep', '分档播放与安全停止 1080'])[1]!);
  expect(ladder.test('@media-ladder 分档播放与安全停止 1080')).toBe(true);
  expect(ladder.test('@media-ladder 分档播放与安全停止 720')).toBe(false);
  const omit = new RegExp(suiteFilter(undefined, ['--grep-invert', '手机'])[1]!);
  expect(omit.test('@media-sdk 独立清单')).toBe(true);
  expect(omit.test('手机布局')).toBe(true);
  expect(omit.test('工作台')).toBe(false);
  expect(() => suiteFilter('@media-sdk', ['--grep'])).toThrow('标题');
});
