/**
 * 为第三方调试人员录制多窗口离线操作。只使用已核对的本地构建和一次性 Chrome 上下文。
 * 标注、字幕都在录屏外框内，真实 Demo 只接受鼠标操作，不挂诊断脚本，不访问登录环境或物理设备。
 * 运行 npm run guide:demo 后按控制台路径查看 WebM。没有录制依赖或业务断言失败时不输出成功提示。
 */
import { once } from 'node:events';
import { existsSync, mkdtempSync, statSync } from 'node:fs';
import { setTimeout as hold } from 'node:timers/promises';
import type { Browser, Locator, Page } from '@playwright/test';
import { verifyDemoReceipt } from './inventory.ts';
import { createPreview } from './preview.ts';
import { output, project, verifyOutput, within } from './runtime.ts';

// 使用与工作台测试相同的 1440 × 920 可视区域。字幕另占 80 像素，不遮挡监控墙或确认按钮。
const viewport = { width: 1440, height: 1000 };
const frame = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<title>ICP 多窗口 SDK 离线演示</title>
<style>
  /* 外框在本次录制的临时页面内。指示框不接收鼠标事件，实际点击仍须通过页面可见性检查。 */
  body { margin: 0; background: #13243c; font: 23px "Microsoft YaHei",sans-serif; color: #fff }
  iframe { display: block; width: 100%; height: calc(100vh - 80px); border: 0 }
  footer { display: flex; align-items: center; gap: 28px; height: 80px; padding: 0 32px }
  b { color: #73e4cf; font-size: 22px; min-width: 144px; border-right: 1px solid #506377 }
  small { margin-left: auto; font-size: 16px; color: #afc6e3 }
  i { position: fixed; pointer-events: none; border-radius: 7px; outline: 4px solid #f8ac28;
    box-shadow: 0 0 0 6px #10234265; transition: opacity .14s }
</style>
<iframe title="多窗口工作台" src="./sdk/multi/index.html"></iframe>
<i hidden></i>
<footer><b>ICP 联调台</b><span>多窗口 SDK，从离线登录开始</span><small>本地样例 · 免插件</small></footer>
</html>`;

/** 以当前按钮在顶层视口内的实际坐标标注。停留时间只给观众阅读，所有业务进展另以页面状态确认。 */
async function annotate(page: Page, chapter: string, title: string, target?: Locator) {
  if (target) await target.scrollIntoViewIfNeeded();
  const bounds = await target?.boundingBox();
  if (target && !bounds) throw new Error('无法标注本步操作 ' + title);
  await page.evaluate(
    ({ chapter, title, bounds }) => {
      document.querySelector('b')!.textContent = chapter;
      document.querySelector('span')!.textContent = title;
      const box = document.querySelector('i')!;
      box.hidden = !bounds;
      if (bounds) {
        box.style.left = bounds.x - 3 + 'px';
        box.style.top = bounds.y - 3 + 'px';
        box.style.width = bounds.width + 6 + 'px';
        box.style.height = bounds.height + 6 + 'px';
      }
    },
    { chapter, title, bounds },
  );
}

/** 在一份真实页面内走完整个流程。失败直接中止，由调用者关闭临时上下文，不用伪造的播放状态补录。 */
async function demonstrate(page: Page, directory: string) {
  const { expect } = await import('@playwright/test');
  const demo = page.frameLocator('iframe');
  const button = (name: string) => demo.getByRole('button', { name, exact: true });
  const business = (name: string) =>
    demo.getByRole('navigation', { name: '常用业务' }).getByRole('button', { name, exact: true });
  const progress = demo.getByRole('status', { name: '播放进度' });
  const wall = demo.locator('#monitor-wall');
  const feed = demo.getByTestId('event-feed');
  const drawings = wall.getByTestId('draw-stats');
  const requests = feed.locator('[data-phase="request"]');
  let chapter = '01　登录';

  /** 每次只点一次完整可用的目标，先读说明再执行。截图在点击前保存，供看不清动态标注时放大查看。 */
  async function click(target: Locator, title: string, image?: string) {
    await expect(target).toBeEnabled();
    await target.hover();
    await annotate(page, chapter, title, target);
    await hold(1900);
    if (image) await page.screenshot({ path: within(directory, image + '.png') });
    await target.click();
    await annotate(page, chapter, title);
    await hold(450);
  }

  await expect(demo.getByLabel('模拟账号')).toHaveValue('8800001');
  await expect(requests).toHaveCount(0);
  await hold(1200);
  await click(button('离线登录'), '保留预填的模拟账号，点击「离线登录」。', '01-login');
  await expect(demo.getByText('登录成功', { exact: true })).toBeVisible();
  chapter = '02　选设备';
  await click(button('查询摄像头'), '点击「查询摄像头」，查询结果会出现在左侧设备目录。');
  const devices = demo.getByTestId('camera-list');
  await expect(devices.getByRole('button')).toHaveCount(5);
  await click(
    devices.getByRole('button', { name: /园区大道/ }),
    '选择「园区大道」，先把号码填入监控表单。',
    '02-device',
  );
  await expect(requests).toHaveCount(2);
  await expect(progress).toContainText('园区大道 → 窗口 1');
  chapter = '03　监控';
  await click(button('开始监控'), '核对号码和播放窗口，点击「开始监控」。', '03-start');
  await expect(progress).toContainText('已绘制首帧');
  await expect(feed).toContainText('OnCallConnect');
  await click(button('定位画面'), '看到「已绘制首帧」后，点击「定位画面」找到窗口。', '04-view');
  await expect(requests).toHaveCount(3);
  await click(button('查看记录'), '「查看记录」只显示本次调用的请求、回执和事件。');
  await expect(feed).not.toContainText('auth.unifiedLogin');
  await click(feed.getByText('OnCallConnect', { exact: true }), '选中 OnCallConnect，在下方查看接通事件的详情。');
  await expect(button('跟随最新')).toBeVisible();
  await expect(demo.getByTestId('payload')).toContainText('8801002');
  // 演示可复制的位置，录制过程不点击按钮，避免修改录制者的系统剪贴板或弹出浏览器权限请求。
  const copy = button('复制详情');
  await copy.hover();
  await annotate(page, chapter, '「复制详情」只复制选中这条记录的脱敏内容。', copy);
  await hold(2300);
  await page.screenshot({ path: within(directory, '04-record.png') });
  await click(button('显示全部记录'), '点击「显示全部记录」返回完整日志。');
  chapter = '04　多画面';
  await click(button('十六画面'), '「4×4」只切换布局，现在仍然只有一路监控。');
  await expect(drawings).toHaveCount(1);
  await click(button('补满 16 路演示'), '「补满 16 路演示」保留当前画面，为空闲窗口添加本地样例。', '05-fill');
  await expect(drawings).toHaveText(Array(16).fill(/fps/), { timeout: 15000 });
  await click(button('放大监控墙'), '点击放大按钮，查看全部 16 个窗口。');
  await click(button('退出放大'), '这里是合成校准图。点击退出放大，也可以按 Esc。', '06-wall');
  await click(button('停止监控'), '「停止监控」只释放选中的一路。');
  await expect(drawings).toHaveCount(15);
  await click(button('全部释放'), '切到电话或会议前，用「全部释放」关闭其余监控。');
  await expect(wall.locator('canvas')).toHaveCount(0);
  await click(button('四画面'), '切回四画面，接下来演练点呼和入会。');

  // 互斥业务依次进入。接通事件、首绘、停止和释放必须真实发生在模拟会话中。
  for (const [label, menu, start, end, verb, image] of [
    ['05　点呼', '视频电话', '发起点呼', '挂断点呼', '呼叫', '07-call'],
    ['06　会议', '视频会议', '加入会议', '离开会议', '入会', '08-meeting'],
  ] as const) {
    chapter = label;
    await click(business(menu), '在常用业务栏选择「' + menu + '」。');
    await click(button(start), '保留模拟号码，点击「' + start + '」。');
    await annotate(page, chapter, '等待' + verb + '接通。右侧是通知，中间是本次操作的播放进度。');
    await expect(progress).toContainText('已绘制首帧', { timeout: 15000 });
    await expect(drawings).toHaveCount(1);
    await click(button(end), '看到画面后，点击「' + end + '」结束本次演练。', image);
    await expect(wall.locator('canvas')).toHaveCount(0);
    await expect(progress).toContainText('已释放');
  }
  chapter = '07　结束';
  await click(button('登出'), '确认已释放全部画面，最后由主标签页登出。');
  await expect(button('离线登录')).toBeEnabled();
  await annotate(page, chapter, '演练完成。下次可点「运行监控演示」直接看一路画面。', button('运行监控演示'));
  await hold(2600);
}

/** 录制目录每次独立创建。页面关闭后才封装完整视频，网络策略仅允许当前随机端口和本机生成的资源。 */
async function record(browser: Browser, base: string) {
  const directory = mkdtempSync(within(project, 'dist/reports/guide-'));
  const context = await browser.newContext({
    locale: 'zh-CN',
    viewport,
    recordVideo: { dir: directory, size: viewport },
  });
  const page = await context.newPage();
  const video = page.video()!;
  try {
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.href === base + 'walkthrough.html') return route.fulfill({ contentType: 'text/html', body: frame });
      if (url.origin === new URL(base).origin || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
      return route.abort();
    });
    await context.routeWebSocket('**/*', (socket) => socket.close());
    await page.goto(base + 'walkthrough.html');
    await demonstrate(page, directory);
  } finally {
    await context.close();
  }
  const file = within(directory, 'ICP-Multi-Window.webm');
  await video.saveAs(file);
  if (!statSync(file).size) throw new Error('操作录像为空');
  await video.delete();
  console.log('多窗口离线演示已录制', file);
}

// 先比对 Demo 整站，再按工程浏览器缓存寻找 Playwright 配套录屏器。没有依赖时不在线安装。
verifyDemoReceipt(output);
verifyOutput();
const cache = within(project, '.cache/browsers');
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(cache)) process.env.PLAYWRIGHT_BROWSERS_PATH = cache;
const { chromium } = await import('@playwright/test');
const server = createPreview('/');
server.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('无法读取本机演示端口');
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    await record(browser, 'http://127.0.0.1:' + address.port + '/');
  } finally {
    await browser.close();
  }
} finally {
  await server[Symbol.asyncDispose]();
}
