/**
 * 本机组合预览专用的导入与布局回归。只给合成的录制头与孤立参数包，不打开 16 个解码器。
 * 真实录制的首画、回执和退出由显式选择目录且关闭截图和追踪的 test:recording 单独验证。
 */
import { expect, test } from '@playwright/test';

/** 每路只有一个时刻为零的固定头包。故意带入不能出现在页面上的模拟号码和通话号。 */
function exampleFiles() {
  const rows = Array.from({ length: 16 }, (_, i) => {
    const cid = String(921000 + i);
    const pt = i < 6 ? 102 : 104;
    const entry = {
      cid,
      callee: 'private-name',
      ssrc: ['123456780', '123456781'],
      packets: 1,
      bytes: 14,
      durationMs: 0,
      file: 'rtp_' + cid + '.bin',
    };
    const header = Buffer.from(
      JSON.stringify({ ...entry, video: '123456780', audio: '123456781', videoPt: String(pt) }),
    );
    const start = Buffer.alloc(12);
    start.write('ICPRTP01');
    start.writeUInt32LE(header.length, 8);
    const packet = Buffer.alloc(26);
    packet.writeUInt32LE(14);
    packet[12] = 0x80;
    packet[13] = 128 | pt;
    packet.writeUInt32BE(123456780, 20);
    packet[24] = pt === 102 ? 0x67 : 0x40;
    packet[25] = 1;
    return {
      entry,
      input: { name: entry.file, mimeType: 'application/octet-stream', buffer: Buffer.concat([start, header, packet]) },
    };
  });
  const index = JSON.stringify({ format: 'ICPRTP01', routes: rows.map((row) => row.entry) });
  return [
    { name: 'index.json', mimeType: 'application/json', buffer: Buffer.from(index) },
    ...rows.map((row) => row.input).reverse(),
  ];
}

// 其它站点没有录制入口，也无需把未运行的本机专用用例计为跳过。
if (process.env.ICP_TEST_RECORDING) {
  test('@recording-ui 组合回放拒绝无效选择，16 格同屏，详情复用原宿主且清空不留文件', async ({
    page,
    context,
    baseURL,
  }) => {
    const path = baseURL + 'sdk/recording/';
    let unexpected = 0;
    await context.route('**/*', (route) => {
      const request = route.request();
      if (request.method() === 'GET' && request.url().startsWith(baseURL!)) return route.continue();
      unexpected++;
      return route.abort();
    });
    await context.routeWebSocket('**/*', (socket) => {
      unexpected++;
      return socket.close();
    });
    const standalone = process.env.ICP_TEST_RECORDING === 'recording-ui';
    let panel = page;
    if (standalone) {
      await page.goto(path);
      // 独立入口不得从磁盘补齐其它资源，也不能给出不可访问的工作台跳转。
      for (const name of ['sdk/multi/index.html', 'ump/standalone/index.html']) {
        expect((await context.request.get(baseURL + name)).status()).toBe(404);
      }
    } else {
      await page.goto('sdk/multi/index.html');
      [panel] = await Promise.all([context.waitForEvent('page'), page.getByRole('link', { name: '录制回放' }).click()]);
    }
    await expect(panel).toHaveURL(path);
    await expect(panel.getByRole('heading', { name: '本地录制回放' })).toBeVisible();
    await expect(panel.locator('#root')).toHaveAttribute('data-sdk', /^integrated-[0-9a-f]{20}$/);
    // 回放不能沿用同一标签之前开启的调试保存。先检查独立响应，无需通过真实媒体触发下载来判断。
    const runtime = await context.request.get(path + 'js/huaweiSDK/ICPSDK_ALL.js');
    expect(runtime.status()).toBe(200);
    const script = await runtime.text();
    expect(script.includes('isSavedReceivedPCM: 0 == 1')).toBe(true);
    expect(/sessionStorage\.getItem\(['"]is(?:Debug|Log)['"]\)/.test(script)).toBe(false);
    const start = panel.getByRole('button', { name: '开始回放' });
    const input = panel.locator('input[type=file]');
    const files = exampleFiles();
    await input.setInputFiles([files[0]!]);
    await expect(panel.getByRole('status')).toContainText('请同时选择');
    await expect(start).toBeDisabled();
    await input.setInputFiles(files);
    await expect(panel.getByRole('status')).toHaveText('已校验 16 路，H.264 共 6 路，H.265 共 10 路，序号断点 0 处');
    await expect(start).toBeEnabled();
    await expect(panel.getByRole('link', { name: '保存本轮统计' })).toHaveCount(0);
    await expect(input).toHaveValue('');
    await panel.setViewportSize({ width: 1920, height: 889 });
    await panel.getByRole('combobox', { name: '路数' }).selectOption('16');
    const screens = panel.locator('article .screen');
    await expect(screens).toHaveCount(16);
    await expect(panel.locator('body')).not.toContainText(/private-name|12345678|92100|rtp_/);
    // 使用现场的可见高度，确保 16 格全部在视口内。详情展开时允许纵向滚动，不能更换 SDK 的宿主。
    const first = await screens.first().elementHandle();
    const details = panel.getByRole('checkbox', { name: '逐路详情' });
    await expect(panel.locator('article .metrics').first()).toBeHidden();
    expect(
      await screens.evaluateAll((tiles) =>
        tiles.every((node) => {
          const { width, height, top, left, bottom, right } = node.getBoundingClientRect();
          return width > 0 && height > 0 && top >= 0 && left >= 0 && bottom <= innerHeight && right <= innerWidth;
        }),
      ),
    ).toBe(true);
    await details.check();
    await expect(panel.locator('article .metrics').first()).toBeVisible();
    await details.uncheck();
    expect(await first.evaluate((node) => node === document.querySelector('article .screen'))).toBe(true);
    await panel.setViewportSize({ width: 390, height: 810 });
    expect(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await panel.getByRole('button', { name: '清空' }).click();
    await expect(screens).toHaveCount(0);
    await expect(start).toBeDisabled();
    // 站点只提供页面和脚本，选过的索引和媒体不能变成同源可下载资源。
    for (const name of ['index.json', files[1]!.name])
      expect((await context.request.get(path + name)).status()).toBe(404);
    const back = panel.getByRole('link', { name: '返回离线工作台' });
    if (standalone) await expect(back).toHaveCount(0);
    else {
      await back.click();
      await expect(panel).toHaveURL(baseURL + 'sdk/multi/index.html');
    }
    expect(unexpected).toBe(0);
  });
}
