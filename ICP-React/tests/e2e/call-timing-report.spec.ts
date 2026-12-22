/**
 * 对已在本机生成的点呼下行报告做断网交互检查。只在 test:timing-report 中运行。
 * 直接用浏览器打开文件，核对每一对数据和两个表的映射，避免只测生成工具而漏掉模板里的计算错误。
 */
import { test, expect, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { project, within } from '../../build/runtime';
import type { compareTiming } from '../../build/call-timing-report';

/** 页面中只包含相对时差和标记，读取白名单内的字段，禁止把浏览器进程里的音频数据取回测试端。 */
type Pair = Omit<ReturnType<typeof compareTiming>, 'signal'> & {
  signal: ReturnType<typeof compareTiming>['signal'] | 'wasm-steady' | 'wasm-restored';
};

/** 横表和窄屏纵表都要逐格核对，同一个标记的两个数值不能在转置时互换。 */
async function checkMarker(page: Page, pair: Pair, offset: number) {
  const expected = pair.runs.map((run) => run.points[offset]!.slice(1).map((value) => value.toFixed(1)));
  const actual = await page.evaluate(() => {
    const cells = (selector: string) =>
      Array.from(document.querySelectorAll<HTMLTableRowElement>(selector), (row) =>
        Array.from(row.cells)
          .slice(1)
          .map((cell) => cell.textContent),
      );
    return { wide: cells('#details tr'), compact: cells('#compactDetails tr') };
  });
  expect(actual.wide).toEqual(expected);
  expect(actual.compact).toEqual(expected[0]!.map((value, index) => [value, expected[1]![index]]));
  await expect(page.locator('#position')).toContainText('编号 ' + pair.runs[0]!.points[offset]![0] + ' ·');
}

/** 只遍历文件中已有的配对，既支持单次复测，也允许两款浏览器多轮交错测量。 */
async function checkPairs(page: Page, recovery: boolean, decoder: boolean) {
  const data = JSON.parse((await page.locator('#data').textContent())!) as Pair[];
  expect(data.length).toBeGreaterThan(0);
  const marker = page.locator('#marker');
  const chart = page.locator('#chart');
  for (const [id, pair] of data.entries()) {
    await page.locator('#scenario').selectOption(pair.signal);
    await page.locator('#trial').selectOption(String(id));
    if (decoder) {
      // 两种对比的首列含义不同，不能把正常的组合版写成原件。两者均未注入主线程阻塞。
      const restored = pair.signal === 'wasm-restored';
      await expect(page.locator('.legend .old')).toHaveText(restored ? '组合版正常' : '锁定原件');
      await expect(page.locator('.legend .new')).toHaveText(restored ? '组合版恢复后' : '组合版');
      await expect(page.locator('.compact .old')).toHaveText(restored ? '正常' : '原件');
      await expect(page.locator('.compact .new')).toHaveText(restored ? '恢复后' : '组合版');
      await expect(chart.locator('rect')).toHaveCount(0);
      await expect(page.locator('#warning')).toContainText('不含中断时长');
      await expect(page.locator('#coverage')).toContainText('均按序排入 300 个标记');
      // 从实际投递一列复算，防止误取包含投递前等待的最后一列或误用末包来展示峰值。
      for (const run of pair.runs) {
        const times = run.points.map((row) => row[5]!).sort((a, b) => a - b);
        await expect(page.locator('#summary')).toContainText([times[149], times[284], times[299]].join(' / '));
      }
    }
    const { points } = pair.runs[0]!;
    await checkMarker(page, pair, points.length - 1);
    await marker.press('Home');
    await checkMarker(page, pair, 0);
    // 图的横轴从 x=45 至右边距 21，取三分之一处，对应 2 秒或 8 秒。静音组该时刻也恰有标记。
    const width = await chart.evaluate((node) => node.clientWidth);
    await chart.click({ position: { x: 45 + (width - 66) / 3, y: 80 } });
    const target = points.findIndex(([index]) => index === pair.packets / 3);
    await checkMarker(page, pair, target);
    const segments = await chart
      .locator('path[fill="none"]')
      .evaluateAll((lines) => lines.map((line) => line.getAttribute('d')!.split('M').length - 1));
    const continuous = points.length === pair.packets;
    expect(segments).toEqual(continuous ? [1, 1] : [6, 6]);
    const jump = page.locator('#jump');
    const recoveredAt = pair.runs[1]!.recovery?.recoveredAt;
    if (recovery && recoveredAt !== undefined) {
      await jump.click();
      await expect(marker).toBeFocused();
      await checkMarker(page, pair, recoveredAt);
      await marker.press('ArrowLeft');
      await checkMarker(page, pair, recoveredAt - 1);
    } else await expect(jump).toBeHidden();
    await marker.press('End');
    await checkMarker(page, pair, points.length - 1);
  }
  return data.length;
}

/** 每个已生成页面独立打开，断网也应能在桌面和手机宽度使用，重新布局后保留同一标记。 */
test('@media-timing-report 离线核对点呼时差图、恢复定位和键盘', async ({ page, context }, info) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await context.route(/^https?:/, (route) => {
    errors.push('报告意外请求网络');
    return route.abort();
  });
  const reports = within(project, 'dist/reports');
  let pairs = 0;
  for (const name of ['call-timing.html', 'call-recovery.html', 'call-decoder.html']) {
    const file = within(reports, name);
    if (!existsSync(file)) continue;
    const recovery = name === 'call-recovery.html';
    const decoder = name === 'call-decoder.html';
    await page.setViewportSize({ width: 1440, height: 920 });
    await page.goto(pathToFileURL(file).href);
    let title = '视频点呼下行时差';
    if (recovery) title = '视频点呼弱音恢复';
    if (decoder) title = '视频点呼解码恢复对照';
    await expect(page.locator('h1')).toHaveText(title);
    await expect(page.locator('#chart')).toContainText(recovery ? '24 s' : '6 s');
    await expect(page.locator('.legend')).toContainText(recovery ? '弱音提速实验' : '锁定原件');
    const count = await checkPairs(page, recovery, decoder);
    pairs += count;
    info.annotations.push({ type: name, description: count + ' 对' });
    const position = await page.locator('#position').innerText();
    for (const width of [768, 390, 320]) {
      await page.setViewportSize({ width, height: 780 });
      await expect(page.locator(width > 700 ? '.wide' : '.compact')).toBeVisible();
      await expect(page.locator('#position')).toHaveText(position);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const table = document.querySelector('.scroll')!;
            return Math.max(
              document.documentElement.scrollWidth - window.innerWidth,
              table.scrollWidth - table.clientWidth,
            );
          }),
        )
        .toBe(0);
    }
  }
  expect(pairs, '请先运行 npm run report:call-timing，可选 --weak-pace 或 --decoder').toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
