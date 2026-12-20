/**
 * 独立显示的资源保护边界。只用合成系统读数，不启动真实浏览器或修改 Windows 内存设置。
 */
import { expect, test } from 'vitest';
import { wallMemoryBlock, wallResolution } from '../e2e/sdk-wall-memory';

test('16 路显示的缺省分辨率仍为 1080p，显式小尺寸按相同比例缩放', () => {
  expect(wallResolution()).toEqual({ width: 1920, height: 1080 });
  expect(wallResolution('720')).toEqual({ width: 1280, height: 720 });
  expect(wallResolution('540')).toEqual({ width: 960, height: 540 });
  expect(wallResolution('360')).toEqual({ width: 640, height: 360 });
  for (const value of ['', '0', '1080p', '720.5', 'NaN']) expect(() => wallResolution(value)).toThrow('单独显示');
});

test('启动要预留输入像素预算，运行中仍需满足 Windows 物理内存和提交双重底线', () => {
  const enough = { availableMiB: 5376, commitMiB: 6656 };
  const pressed = { availableMiB: 5376, commitMiB: 4096 };
  expect(wallMemoryBlock(enough, 1080, true, true)).toBe('');
  expect(wallMemoryBlock(pressed, 1080, true, true)).toContain('6656');
  expect(wallMemoryBlock(pressed, 540, true, true)).toContain('4928');
  expect(wallMemoryBlock(pressed, 1080, false, true)).toBe('');
  expect(wallMemoryBlock({ ...pressed, commitMiB: 3071 }, 360, false, true)).toContain('3072');
  expect(wallMemoryBlock({ ...pressed, availableMiB: 1791 }, 360, false, true)).toContain('1792');
  expect(wallMemoryBlock({ ...pressed, commitMiB: null }, 360, false, true)).toContain('不可读取');
  // 非 Windows 不虚构提交余量，仍有启动和运行的物理底线。
  expect(wallMemoryBlock({ ...enough, commitMiB: null }, 1080, true, false)).toBe('');
  expect(wallMemoryBlock({ availableMiB: 1791, commitMiB: null }, 360, false, false)).toContain('1792');
});

test('小尺寸也要保留固定启动余量，不能在首次触发保护的 3544 MiB 读数下重启', () => {
  const firstAttempt = { availableMiB: 6302, commitMiB: 3544 };
  expect(wallMemoryBlock(firstAttempt, 360, true, true)).toContain('4608');
  // 逐档验证启动边界。运行时只需满足统一底线，避免入口多次扣除预算。
  for (const [height, reserve] of [
    [360, 1536],
    [540, 1856],
    [720, 2304],
    [1080, 3584],
  ] as const) {
    const availableMiB = 1792 + reserve;
    const commitMiB = 3072 + reserve;
    expect(wallMemoryBlock({ availableMiB, commitMiB }, height, true, true)).toBe('');
    expect(wallMemoryBlock({ availableMiB, commitMiB: commitMiB - 1 }, height, true, true)).toContain(
      String(commitMiB),
    );
    expect(wallMemoryBlock({ availableMiB: availableMiB - 1, commitMiB }, height, true, true)).toContain(
      String(availableMiB),
    );
    expect(wallMemoryBlock({ availableMiB: 1792, commitMiB: 3072 }, height, false, true)).toBe('');
  }
});
