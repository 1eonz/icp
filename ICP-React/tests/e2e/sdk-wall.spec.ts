/**
 * 随独立 SDK 回归运行的显示组。选择与服务端相同的运行材料，并将资源保护原因交给 Playwright 标记。
 */
import { test } from '@playwright/test';
import { playerBaseline, playerPath } from '../../build/player-candidate';
import { wallResolution } from './sdk-wall-memory';
import { measureDisplay } from './sdk-wall';

const resolution = wallResolution(process.env.ICP_SDK_WALL_HEIGHT);
test(
  '@media-sdk 16 个播放器各自绘制 ' + resolution.height + 'p 合成输入并停止',
  async ({ page, browser, browserName, baseURL }) => {
    // 包含 Windows 冷启动首次查询及同步读取 16 个画布的时间。供帧仍以单调时钟限定在 10 秒。
    test.setTimeout(100000);
    const hash = JSON.parse(process.env.ICP_TEST_FILES!)[playerPath];
    const original = hash === playerBaseline;
    // 单项退回只改变中间画布的持有方式，记录为第三组，不能覆盖完整候选和原件的显示开销。
    const noSurface = process.env.ICP_SDK_NO_SURFACE === '1';
    const group = original ? 'original' : noSurface ? 'per-player' : 'candidate';
    const pageGroup = process.env.ICP_TEST_PAGE_COMPACT === '1' ? 'page64' : 'page';
    const experiment = process.env.ICP_TEST_PAGE_CODEC === '1' ? pageGroup : 'camera';
    const label = process.env.ICP_TEST_CAMERA === '1' ? experiment : group;
    const reason = await measureDisplay({
      page,
      browser,
      browserName,
      baseURL: baseURL!,
      playerPath,
      hash,
      label,
      resolution,
      directory: 'dist/reports',
    });
    test.skip(!!reason, reason);
  },
);
