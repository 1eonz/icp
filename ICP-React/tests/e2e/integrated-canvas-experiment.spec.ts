/**
 * 显式选择的本机多窗口绘制对照。只在 Playwright 的空白文档测试浏览器对读取和同步偏好的响应，
 * 不修改打包件，不关闭像素预算、同步确认或系统内存保护。结果独立于组合版的默认显示验收。
 */
import { test } from '@playwright/test';
import { playerPath } from '../../build/player-candidate';
import { measureDisplay } from './sdk-wall';
import { wallResolution } from './sdk-wall-memory';

const mode = process.env.ICP_CANVAS_EXPERIMENT;
if (mode && process.env.ICP_TEST_INTEGRATED === '1') {
  if (!['default', 'stage', 'target', 'both', 'auto', 'buffered'].includes(mode)) throw new Error('无效的画布实验类型');
  test('@media-sdk 仅调整浏览器画布读取偏好 ' + mode, async ({ page, browser, browserName, baseURL }) => {
    test.setTimeout(100000);
    // 目标先挂 DOM 再取上下文，原尺寸中间表面始终离线。仅拦截首次 2D 上下文请求，后续读取仍用同一个对象。
    await page.addInitScript((choice) => {
      const seen = new WeakSet<HTMLCanvasElement>();
      const request = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = new Proxy(request, {
        apply(original, canvas: HTMLCanvasElement, args) {
          if (args[0] === '2d' && !seen.has(canvas)) {
            seen.add(canvas);
            const role = canvas.isConnected ? 'target' : 'stage';
            if (choice === 'both' || choice === role) args[1] = { ...args[1], willReadFrequently: true };
            // auto 让浏览器自行根据读取频率选择后端。buffered 只去掉低延迟请求，不调整采样或像素上限。
            if (role === 'target' && choice === 'auto') {
              args[1] = { ...args[1] };
              delete args[1].willReadFrequently;
            }
            if (role === 'target' && choice === 'buffered') args[1] = { ...args[1], desynchronized: false };
          }
          return Reflect.apply(original, canvas, args);
        },
      });
    }, mode);
    const reason = await measureDisplay({
      page,
      browser,
      browserName,
      baseURL: baseURL!,
      playerPath,
      hash: JSON.parse(process.env.ICP_TEST_FILES!)[playerPath],
      label: 'integrated',
      directory: 'dist/reports/canvas-experiment/' + mode,
      resolution: wallResolution(process.env.ICP_SDK_WALL_HEIGHT),
    });
    test.skip(!!reason, reason);
  });
}
