/** 在真实浏览器验证本地会话、画面和原运行文件。所有用例只访问本次 localhost 站点。 */
import { test, expect, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import type { LegacyWindow } from '../../src/runtime/sdk/loader';
import { measurePreviewWall } from './preview-wall';
import { installPort, type TestWindow } from './legacy-port';

const sdk = 'sdk/multi/index.html';
const ump = 'ump/standalone/index.html';

/** 只在本机隔离页初始化连接配置。刷新时必须沿用被测表单自己写入的内容，不能用初值覆盖它。 */
async function setLocalSdk(page: Page, mode = 'explore_more') {
  await page.addInitScript((mode) => {
    if (localStorage.getItem('icp.sdkConfig') !== null) return;
    localStorage.setItem(
      'icp.sdkConfig',
      JSON.stringify({
        mode,
        serverAddress: '127.0.0.1',
        serverHttpPort: '8002',
        serverWSPort: '8002',
        ...(mode === 'explore_more' ? {} : { decodeType: 1 }),
      }),
    );
  }, mode);
}
// 截图按浏览器隔离，保留两种引擎的布局与字体对照。
const prefix = process.env.ICP_BROWSER === 'firefox' ? 'firefox-' : '';

/** 发现意外外部请求即中断并报错；页面异常与资源错误和断言同等重要。 */
test.beforeEach(async ({ context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const exceptions: string[] = [];
  context.on('page', (page) => page.on('pageerror', (e) => exceptions.push(e.message.slice(0, 140))));
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
    exceptions.push('出现站外请求');
    return route.abort();
  });
  await context.routeWebSocket('**/*', (ws) => {
    // 仅开发模式允许当前 Vite 服务的同源热更新通道，业务 WebSocket 一律不连接。
    if (process.env.ICP_DEV === '1' && new URL(ws.url()).host === new URL(origin).host) {
      ws.connectToServer();
      return;
    }
    exceptions.push('出现真实 WebSocket');
    ws.close();
  });
  test.info().annotations.push({ type: 'network', description: 'Loopback only' });
  // 上下文关闭前核实本页运行错误，拒绝把请求异常当成可用页面。
  observed.set(context, exceptions);
});
const observed = new WeakMap<object, string[]>();
test.afterEach(({ context }) => {
  expect(observed.get(context)).toEqual([]);
});

/** 主流程等待真实 DOM 更新，不假设固定网络或解码延迟。 */
async function start(page: Page) {
  await page.goto(sdk + '?demo=1');
  await expect(page.getByTestId('camera-list').getByRole('button')).toHaveCount(5);
  await expect(page.getByText('明细 5 / 总数 157')).toBeVisible();
  await expect(page.getByTestId('draw-stats')).toHaveCount(1);
  await expect(page.getByTestId('monitor-stage')).toContainText(/首绘 \d+ ms/);
}

test('入口、登录、查询、首绘、单路重开与清空日志互不干扰', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: '接口与视频调试' })).toBeVisible();
  await page.screenshot({ path: 'dist/reports/' + prefix + 'home.png', fullPage: true });
  await page.getByText('运行监控演示').click();
  await expect(page.getByTestId('draw-stats')).toBeVisible();
  await expect(page.getByTestId('event-feed')).toContainText('OnCallConnect');
  await expect(page.getByTestId('event-feed')).not.toContainText('OnDialOutRinging');
  await page.getByText('园区大道').click();
  await page.getByRole('button', { name: '开始监控' }).click();
  await expect(page.getByTestId('draw-stats')).toHaveCount(2);
  // 接通仅代表信令建立。等两路都完成首绘再留下验收截图，避免只截到黑色画布。
  await expect(page.getByTestId('draw-stats')).toHaveText([/fps/, /fps/]);
  await page.screenshot({ path: 'dist/reports/' + prefix + 'workbench.png', fullPage: true });
  const hosts = await page.locator('#playerDiv1').elementHandle();
  await page.getByRole('button', { name: '单画面', exact: true }).click();
  await page.getByRole('button', { name: '四画面', exact: true }).click();
  expect(await hosts?.evaluate((node) => node.isConnected)).toBe(true);
  await page.getByText('清空', { exact: true }).click();
  await expect(page.getByTestId('camera-list').getByRole('button')).toHaveCount(5);
  await expect(page.getByTestId('draw-stats')).toHaveCount(2);
  await page.getByRole('button', { name: '释放窗口 2' }).click();
  await expect(page.getByTestId('window-1')).toContainText('已释放');
  await page.getByRole('button', { name: '开始监控' }).click();
  await expect(page.getByTestId('draw-stats')).toHaveCount(2);
  await page.getByRole('button', { name: '全部释放' }).click();
  await expect(page.getByText('已释放', { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId('draw-stats')).toHaveCount(0);
  await page.getByRole('button', { name: '登出', exact: true }).click();
  await expect(page.getByText('离线登录')).toBeVisible();
});

/** 保持普通监控已连接，验证轮巡分组释放、切换面板后的宿主身份和停止入口。 */
test('轮巡跨轮复用挂载点，切换接口后停止不误挂普通监控', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: '轮巡', exact: true }).click();
  const panel = page.getByRole('region', { name: '视频轮巡' });
  await expect(panel.locator('[id^=pollCell]')).toHaveCount(16);
  await panel.getByLabel('路数').fill('2');
  await panel.getByLabel('间隔（秒）').fill('5');
  await panel.getByLabel('轮巡 ISDN').fill('8801002，8801002');
  await panel.getByText('开始轮巡').click();
  await expect(panel.getByRole('status')).toContainText('ISDN 重复');
  await panel.getByLabel('轮巡 ISDN').fill('8801002，8801003');
  const host = await page.locator('#pollCell1').elementHandle();
  await panel.getByText('开始轮巡').click();
  // 画布有宽度时首帧仍可能在途。实际取校准图黄色条中心像素，确认两路都已绘制再截屏。
  const checkFrames = () =>
    expect
      .poll(() =>
        panel.locator('canvas').evaluateAll(
          (canvases) =>
            canvases.filter((element) => {
              const canvas = element as HTMLCanvasElement;
              if (!canvas.width) return false;
              const pixel = canvas.getContext('2d')!.getImageData(208, 136, 1, 1).data;
              return pixel[0]! > 180 && pixel[1]! > 150 && pixel[2]! < 145;
            }).length,
        ),
      )
      .toBe(2);
  await checkFrames();
  // 轮巡没有进入普通监控墙。不能让用户进入没有分组停止入口的放大视图。
  await expect(page.getByRole('button', { name: '放大监控墙' })).toHaveCount(0);
  await page.screenshot({ path: 'dist/reports/' + prefix + 'poll.png', fullPage: true });
  await expect(panel.getByRole('heading')).toContainText('第 2 轮', { timeout: 12000 });
  await checkFrames();
  await page.getByRole('button', { name: '监控', exact: true }).click();
  expect(await host?.evaluate((node) => node.isConnected)).toBe(true);
  await panel.getByText('停止轮巡').click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('button', { name: '放大监控墙' })).toBeVisible();
  await expect(page.getByTestId('window-0').locator('canvas[width="640"]')).toHaveCount(1);
  await expect(page.getByTestId('event-feed')).not.toContainText('video.videoPoll');
  await page.getByText('全部释放').click();
  await expect(page.locator('canvas')).toHaveCount(0);
});

/** 通过旧资料的同名目录记录进入，验证窄屏溢出和错峰期停止，避免隐式调用伪接口。 */
test('手机轮巡输入、目录入口和逐路启动中停止', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(sdk);
  await page.getByText('离线登录').click();
  await page.getByRole('button', { name: '接口目录' }).click();
  await page.getByLabel('目录搜索').fill('videoPoll');
  await page.getByTestId('api-video.videoPoll#1').click();
  await page.getByText('填入模拟号码').click();
  await page.getByText('开始轮巡').click();
  await page.getByText('停止轮巡').click();
  await expect(page.getByTestId('poll-status')).toContainText('已停止');
  await expect(page.locator('canvas')).toHaveCount(0);
  await page.screenshot({ path: 'dist/reports/' + prefix + 'poll-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('跨标签共享、主页面移交、UMP 入口隔离', async ({ page, context }) => {
  await start(page);
  const secondary = await context.newPage();
  await secondary.goto(sdk);
  await expect(secondary.getByTestId('page-role')).toContainText('次标签页');
  await expect(secondary.getByRole('button', { name: '登出', exact: true })).toBeDisabled();
  // 继承登录后编辑监控参数。主标签移交不应将参数区重新定位到默认鉴权页。
  await secondary.getByLabel('目标号码').fill('007001');
  const standalone = await context.newPage();
  await standalone.goto(ump);
  await expect(standalone.getByRole('button', { name: '离线登录' })).toBeEnabled();
  await expect(standalone.getByTestId('page-role')).toContainText('主标签页');
  await page.goto('./');
  await expect(secondary.getByTestId('page-role')).toContainText('主标签页');
  await expect(secondary.getByLabel('目标号码')).toHaveValue('007001');
  await secondary.getByRole('button', { name: '登出', exact: true }).click();
  await expect(secondary.getByText('未登录', { exact: true })).toBeVisible();
});

test('目录重复样例、参数编辑、未登录拒绝和单个历史记录', async ({ page }) => {
  await page.goto(sdk);
  await page.getByRole('button', { name: '接口目录' }).click();
  // 折叠时只挂载展开组内的按钮。展开后逐项检查全部 209 条记录，不把分组开关算成接口。
  await page.getByRole('button', { name: '展开全部' }).click();
  await expect(page.getByTestId('api-list').locator('[data-testid^="api-"]')).toHaveCount(209);
  await page.getByLabel('目录搜索').fill('exitVideoConf');
  await expect(page.getByTestId('api-list').getByRole('button')).toHaveCount(2);
  await page.getByLabel('目录搜索').fill('queryCameras');
  await page.getByTestId('api-query.queryCameras#1').click();
  await page.getByLabel('接口参数 JSON').fill('{');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByText(/JSON 语法有误/)).toBeVisible();
  await page.getByText('重置').click();
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByTestId('payload')).toContainText('"-3"');
  await page.getByText('离线登录').click();
  await expect(page.getByText('已登录', { exact: true })).toBeVisible();
  await page.getByTestId('event-feed').getByText('query.queryCameras').first().click();
  await expect(page.getByTestId('payload')).toContainText('"-3"');
});

test('相对部署、MIME 和 404', async ({ request }) => {
  for (const name of ['sdk/multi', 'ump/standalone']) {
    for (const path of [
      'js/huaweiSDK/worker.js',
      'js/worker/video.play.worker.js',
      'js/worker/wasm/sdk.wasm',
      'js/msp-plugin.js',
    ]) {
      const response = await request.head(name + '/' + path);
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type']).toContain(path.endsWith('.wasm') ? 'application/wasm' : 'javascript');
    }
  }
  expect((await request.head('assets/audio/In.wav')).ok()).toBeTruthy();
  expect((await request.get('sdk/multi/js/missing.js')).status()).toBe(404);
});

for (const [name, path] of [
  ['sdk', sdk],
  ['ump', ump],
] as const) {
  test(name + ' 原版脚本与样式就绪，不自动登录', async ({ page }) => {
    // 主动模拟没有共享线程能力的环境，保留原测试覆盖的“脚本已加载，页面尚未取得编号”窗口。
    if (name === 'sdk') {
      await setLocalSdk(page);
      await page.addInitScript(() => Object.defineProperty(window, 'SharedWorker', { value: undefined }));
    }
    await page.goto(path + '?runtime=original');
    await expect(page.getByRole('button', { name: '放大监控墙' })).toHaveCount(0);
    if (name === 'ump') await page.getByRole('button', { name: /加载原/ }).click();
    await expect(
      page.getByText(name === 'ump' ? '原脚本已就绪' : '初始化失败，请检查配置', { exact: true }),
    ).toBeVisible();
    const globals = await page.evaluate(() => {
      const legacy = window as unknown as Record<string, unknown>;
      return {
        constructorType: typeof legacy.ICPSDK,
        ump: typeof legacy.UMPSDK,
        alias: legacy.UMPSDK === legacy.ICPUISDK,
        worker: typeof legacy.myWorker,
      };
    });
    expect(globals).toEqual({
      constructorType: 'function',
      ump: name === 'sdk' ? 'undefined' : 'function',
      alias: true,
      worker: 'undefined',
    });
    // 模拟取消离开后的同页操作。旧监听已经运行，不能留下包裹入口或因离页而主动创建共享线程。
    const restored = await page.evaluate(() => {
      const host = window as LegacyWindow;
      const send = host.sendMsg2ShareWorker;
      window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
      return typeof send === 'function' && send === host.sendMsg2ShareWorker && host.myWorker === undefined;
    });
    expect(restored).toBe(true);
    // 再用真实文档导航覆盖原生事件时序，页面异常由通用 pageerror 断言捕获。
    await page.reload();
    await expect(page.getByRole('button', { name: name === 'ump' ? /加载原/ : '修改配置' })).toBeVisible();
  });
}

/** 自动连接只准备多窗口实例。旧配置损坏时能修正，保存后沿用新配置，禁止静默登录或重复握手。 */
test('多窗口配置修改、校验、取消和重新连接', async ({ page }) => {
  await page.addInitScript(installPort);
  await page.addInitScript(() => {
    if (localStorage.getItem('icp.sdkConfig') === null) localStorage.setItem('icp.sdkConfig', '{');
  });
  await page.goto(sdk + '?runtime=original');
  const text = page.getByLabel('SDK 配置 JSON');
  await expect(page.getByText(/不是合法的 JSON/)).toBeVisible();
  await expect(page.getByLabel('登录账号')).toHaveCount(0);
  await page.getByRole('button', { name: '修改配置' }).click();
  await page.getByRole('button', { name: '恢复默认配置' }).click();
  const config = JSON.parse(await text.inputValue());
  expect(config.debugMode).toBe('false');
  config.serverAddress = '127.0.0.1';
  await text.fill(JSON.stringify({ ...config, serverWSPort: 0 }));
  const save = page.getByRole('button', { name: '保存并重新连接' });
  await expect(save).toBeDisabled();
  await expect(page.getByText(/必须是 1 到 65535/)).toBeVisible();
  await text.fill(JSON.stringify({ ...config, serverHttpPort: '8123', decodeType: 0 }));
  await save.click();
  await expect(page.getByText('SDK 已就绪', { exact: true })).toBeVisible();
  await expect(text).toHaveJSProperty('readOnly', true);
  await expect(page.getByText(/使用 IP 时证书/)).toBeVisible();
  const records = await page.evaluate(() => (window as unknown as TestWindow).wireRecords);
  expect(records.filter((row) => row.op === 2)).toHaveLength(1);
  expect(records.some((row) => row.op === 101)).toBe(false);
  expect(await page.evaluate(() => (window as LegacyWindow).cloudICP?.config?.serverHttpPort)).toBe('8123');
  await page.getByRole('button', { name: '修改配置' }).click();
  await text.fill('{}');
  await page.getByRole('button', { name: '取消', exact: true }).click();
  expect(JSON.parse(await text.inputValue()).serverHttpPort).toBe('8123');
});

/** DNS 使用 SDK 的真实入参检查和回调，只在页端替换网络出口。登录仅由内存端口回答。 */
test('多窗口登录前 DNS、强制登录和模拟摄像头', async ({ page }) => {
  await page.addInitScript(installPort);
  await setLocalSdk(page);
  await page.goto(sdk + '?runtime=original');
  await expect(page.getByText('SDK 已就绪', { exact: true })).toBeVisible();
  await expect(page.locator('#monitor-wall')).toBeHidden();
  await page.evaluate(() => {
    (window as unknown as TestWindow).localLoginReplies = ['4100', '-1', '0'];
    const instance = (window as LegacyWindow).cloudICP as unknown as {
      util: { ajax: (input: { callback: (value: object) => void }) => void };
    };
    instance.util.ajax = ({ callback }) => callback({ rsp: '0', downloadId: 'local-123' });
  });
  await page.getByRole('button', { name: '配置 sdkserver 本地 DNS', exact: true }).click();
  await page
    .getByLabel('接口参数 JSON')
    .fill(JSON.stringify({ mdcip: '127.0.0.1', checkDNS: false, isDownload: false }));
  await page.getByRole('button', { name: '调用原接口' }).click();
  await expect(page.getByTestId('payload')).toContainText('http://127.0.0.1:8009/local-123_');
  await page.getByRole('button', { name: '返回登录页', exact: true }).click();
  const toggle = page.getByRole('button', { name: /模拟摄像头/ });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const video = await page.evaluate(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    const track = stream.getVideoTracks()[0]!;
    const result = [
      track.kind,
      track.readyState,
      stream.getAudioTracks().length,
      (window as LegacyWindow).cloudICP?.config?.enableFakeCamera,
    ];
    track.stop();
    return result;
  });
  expect(video).toEqual(['video', 'live', 0, true]);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await page.getByLabel('登录账号').fill('local-test-user');
  for (const hint of ['该账号已在别处登录', '检查服务地址', '已登录']) {
    if (hint === '检查服务地址') await page.getByRole('checkbox', { name: /强制登录/ }).check();
    await page.getByLabel('登录密码').fill('local-test-value');
    await page.getByRole('button', { name: '登录真实环境' }).click();
    await expect(page.getByText(hint, { exact: hint === '已登录' }).first()).toBeVisible();
  }
  await expect(page.locator('#monitor-wall')).toBeVisible();
  const flags = await page.evaluate(() =>
    (window as unknown as TestWindow).wireRecords.filter((x) => x.op === 101).map((x) => x.args?.force),
  );
  expect(flags).toEqual(['false', 'true', 'true']);
});

/**
 * 在同一个真实工作台测量设备目录已展开时的逐条通知。常规回归用小样本；指定规模后可跨版本复测。
 * 起点为内存端口发出通知，终点为对应日志插入 DOM，不含网络、视频解码或显示器扫描时间。
 */
test('设备目录接收连续事件仍能搜索并选中末项', async ({ page, browser }) => {
  const count = Number(process.env.ICP_DIRECTORY_ROWS ?? 64);
  expect(Number.isInteger(count) && count >= 2 && count <= 10000).toBe(true);
  test.setTimeout(120000);
  await page.addInitScript(installPort);
  await setLocalSdk(page);
  await page.goto(sdk + '?runtime=original');
  await page.getByLabel('登录账号').fill('local-test-user');
  await page.getByLabel('登录密码').fill('local-test-value');
  await page.getByRole('button', { name: '登录真实环境' }).click();
  await expect(page.getByText('已登录', { exact: true })).toBeVisible();
  // 仅替换设备查询返回值，复用真实会话、事件订阅与工作台。编号保留前导零。
  await page.evaluate((length) => {
    const query = (window as LegacyWindow).cloudICP!.dispatch.query!;
    const list = Array.from({ length }, (_, i) => ({ isdn: '00' + i, name: '设备-' + i }));
    query.queryCameras = ({ callback }) => (callback as (reply: object) => void)({ rsp: '0', list });
  }, count);
  await page.getByRole('button', { name: '查询摄像头' }).click();
  const rows = page.getByTestId('camera-list').locator('button');
  await expect(rows).toHaveCount(count);
  const timing = await page.evaluate(async () => {
    const host = window as unknown as TestWindow;
    const feed = document.querySelector('[data-testid="event-feed"]')!;
    const samples: number[] = [];
    const before = feed.childElementCount;
    // 一次只投递一个事件。等上一条落入 DOM 再继续，避免 React 批处理把多条算成一次更新。
    for (let i = 0; i < 24; i++) {
      await new Promise<void>((resolve) => {
        const observer = new MutationObserver(() => {
          if (feed.childElementCount !== before + i + 1) return;
          samples.push(performance.now() - start);
          observer.disconnect();
          resolve();
        });
        observer.observe(feed, { childList: true });
        const start = performance.now();
        host.deliverModule('OnDisConnection', '1');
      });
    }
    const ordered = samples.slice(4).sort((a, b) => a - b);
    return { medianMs: (ordered[9]! + ordered[10]!) / 2, p95Ms: ordered[18]!, samples: ordered.length };
  });
  console.log('设备目录通知', { browser: browser.version(), count, ...timing });
  await expect(page.getByTestId('event-feed').getByText('OnDisConnection', { exact: true })).toHaveCount(24);
  await page.getByLabel('目录搜索').fill('设备-' + (count - 1));
  await expect(rows).toHaveCount(1);
  await rows.press('Enter');
  await expect(page.getByLabel('目标号码')).toHaveValue('00' + (count - 1));
});

/** 只加载独立 UMP 的原脚本，不登录。用旧宿主的标记验证实际翻译，避免文件返回 200 但词典没有生效。 */
test('UMP 原版词典按宿主语言切换，刷新后保留选择', async ({ page }) => {
  const language = page.locator('#langSelect');
  const label = page.locator('#legacy-host [data-i18n="Video_surveillance"]');

  // React 页面没有旧版文案节点。每次进入都在隐藏宿主里提前放一项，让原 i18n-handler 自己完成首次渲染。
  async function loadDictionary() {
    await page.goto(ump + '?runtime=original');
    await page.locator('#legacy-host').evaluate((host) => {
      const item = document.createElement('span');
      item.dataset.i18n = 'Video_surveillance';
      host.appendChild(item);
    });
    await page.getByRole('button', { name: /加载原/ }).click();
    await expect(page.getByText('原脚本已就绪')).toBeVisible();
  }

  await loadDictionary();
  await expect(language).toHaveValue('1');
  await expect(label).toHaveText('视频监控');
  // 选择框仅供旧脚本使用，父节点始终隐藏。直接触发它的原生选择事件，不替换翻译函数或预写存储。
  await language.selectOption('2', { force: true });
  await expect(label).toHaveText('Video surveillance');
  await loadDictionary();
  await expect(language).toHaveValue('2');
  await expect(label).toHaveText('Video surveillance');
  await language.selectOption('1', { force: true });
  await expect(label).toHaveText('视频监控');
});

test('手机布局不产生页面级横向滚动', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await expect(page.getByRole('link', { name: '运行监控演示' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('navigation', { name: '调试入口' }).getByRole('link')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'dist/reports/' + prefix + 'mobile-home.png', fullPage: true });
  await start(page);
  await page.screenshot({ path: 'dist/reports/' + prefix + 'mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

/** 小屏只移动视口和焦点。切换画面时校验原节点身份、画布缓冲和业务记录，不能用一张新画布掩盖重连。 */
test('分区跳转和放大保持会话，单画面直切仅运行一路离线源', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  const directory = page.getByTestId('camera-list');
  await expect(directory.getByText('窗口 1')).toBeVisible();
  await directory.getByText('园区大道').click();
  await page.getByRole('button', { name: '开始监控' }).click();
  await expect(directory.getByText('窗口 2')).toBeVisible();
  await expect(page.getByTestId('draw-stats')).toHaveText([/fps/, /fps/]);
  const history = await page.getByTestId('event-feed').textContent();
  const host = await page.locator('#playerDiv1').elementHandle();
  const canvas = await page.getByTestId('window-0').locator('canvas').elementHandle();
  const jump = page.getByRole('navigation', { name: '工作台分区' });
  // 记录靠近页面底部，无法保证顶端对齐，但目标必须可见且没有被吸顶栏遮住。
  for (const [text, id] of [
    ['记录', 'debug-log'],
    ['目录', 'device-directory'],
    ['参数', 'operation'],
    ['画面', 'monitor-wall'],
  ] as const) {
    await jump.getByRole('button', { name: text }).click();
    const target = page.locator('#' + id);
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport();
    expect((await target.boundingBox())!.y).toBeGreaterThanOrEqual(43);
  }
  const before = await page.evaluate(() => window.scrollY);
  const expand = page.getByRole('button', { name: '放大监控墙' });
  await expand.click();
  await expect(jump).toBeHidden();
  await expect(page.getByRole('button', { name: '退出放大' })).toBeFocused();
  // 竖屏四画面在纵向逐路排开，用完整屏宽保留画面细节。不能横向溢出或盖住下一路按钮。
  const top = (await page.getByTestId('window-0').boundingBox())!;
  const second = (await page.getByTestId('window-1').boundingBox())!;
  expect(top.width).toBeGreaterThanOrEqual(380);
  expect(second.y).toBeGreaterThanOrEqual(top.y + top.height);
  await page.screenshot({ path: 'dist/reports/' + prefix + 'expanded-four-mobile.png' });
  await page.getByRole('button', { name: '单画面', exact: true }).click();
  await expect(page.getByTestId('window-0').locator('canvas')).toHaveAttribute('width', '0');
  await page.getByRole('button', { name: '查看窗口 1' }).click();
  await expect(page.getByTestId('window-1').locator('canvas')).toHaveAttribute('width', '0');
  await expect(page.getByTestId('window-0').locator('canvas')).toHaveAttribute('width', '640');
  await expect(page.getByTestId('draw-stats')).toHaveCount(1);
  await expect(page.getByTestId('draw-stats')).toContainText('fps');
  await page.screenshot({ path: 'dist/reports/' + prefix + 'expanded-mobile.png' });
  await page.keyboard.press('Escape');
  await expect(expand).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
  await page.getByRole('button', { name: '四画面', exact: true }).click();
  await expect(page.locator('canvas[width="640"]')).toHaveCount(2);
  // 窄屏、横屏和桌面都用同一文档复核，避免重载掩盖节点被替换或旧监听重复触发。
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [844, 390],
    [1440, 920],
  ] as const) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expand.click();
    await expect(page.getByTestId('monitor-stage')).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: '退出放大' })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 844 || width === 1440) {
      expect((await page.getByTestId('window-0').boundingBox())!.width).toBeLessThanOrEqual(width / 2);
      await page.screenshot({ path: 'dist/reports/' + prefix + 'expanded-' + width + '.png' });
    }
    await page.getByRole('button', { name: '退出放大' }).click();
  }
  expect(await host?.evaluate((node) => node === document.getElementById('playerDiv1'))).toBe(true);
  expect(await canvas?.evaluate((node) => node === document.querySelector('[data-testid="window-0"] canvas'))).toBe(
    true,
  );
  expect(await page.getByTestId('event-feed').textContent()).toBe(history);
  await page.getByRole('button', { name: '全部释放' }).click();
  await expect(directory.getByText(/^窗口 [12]$/)).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(0);
});

/** 两栏布局把日志排到首屏以外。分区导航需要在最窄两栏、横屏及临界宽度都可到达并避开目录。 */
test('两栏可从画面直达事件记录再返回，吸顶栏不遮住目录或播放窗口', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 730 });
  await page.goto(sdk);
  const navigation = page.getByRole('navigation', { name: '工作台分区' });
  const jump = (name: string) => navigation.getByRole('button', { name, exact: true });
  await expect(jump('记录')).toBeInViewport({ ratio: 1 });
  await expect(jump('画面')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '离线登录' })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'dist/reports/' + prefix + 'medium-login.png' });
  await page.getByRole('button', { name: '运行监控演示' }).click();
  const wall = page.locator('#monitor-wall');
  const history = page.getByTestId('event-feed');
  await expect(page.getByTestId('draw-stats')).toContainText('fps');
  await expect(history).toContainText('OnCallConnect');
  const requests = await history.locator('[data-phase="request"]').count();
  const active = await wall.locator('canvas').elementHandle();
  // 直接检查按钮中心的实际命中目标。元素进入可视区不代表没有被另一个吸顶面板挡住。
  const controls = [
    ['记录', 'debug-log', '#debug-log h2'],
    ['目录', 'device-directory', '#device-directory button'],
    ['参数', 'operation', '#operation button'],
    ['画面', 'monitor-wall', '#monitor-wall h2'],
  ] as const;
  for (const [width, height] of [
    [960, 730],
    [761, 570],
    [844, 390],
    [1100, 680],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const [label, id, first] of controls) {
      await jump(label).click();
      await expect(page.locator('#' + id)).toBeFocused();
      const target = page.locator(first).first();
      await expect(target).toBeInViewport({ ratio: 1 });
      const accessible = await target.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return node.contains(hit);
      });
      expect(accessible, width + ' 像素宽度下的' + label).toBe(true);
      if (width === 960 && label === '记录') {
        await page.screenshot({ path: 'dist/reports/' + prefix + 'medium-log.png' });
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  // 三栏宽度恢复右侧事件日志，工具条不再占用高度。跨断点不重复调用或替换画布。
  await page.setViewportSize({ width: 1101, height: 760 });
  await expect(navigation).toBeHidden();
  expect(await active?.evaluate((canvas) => canvas === document.querySelector('#monitor-wall canvas'))).toBe(true);
  await expect(history.locator('[data-phase="request"]')).toHaveCount(requests);
  await page.getByRole('button', { name: '全部释放' }).click();
  await expect(wall.locator('canvas')).toHaveCount(0);
});

/** 复制权限完全由本测试页模拟，不申请系统权限，也不读写用户的真实剪贴板。 */
test('复制详情仅交付已脱敏的一条日志，权限失败或切换记录时不干扰监控和输入', async ({ page }) => {
  type ClipboardPage = Window & {
    logCopy: { writes: string[]; mode: 'allow' | 'deny' | 'wait'; reject?: () => void };
  };
  await page.addInitScript(() => {
    const host = window as unknown as ClipboardPage;
    host.logCopy = { writes: [], mode: 'allow' };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText(text: string) {
          const probe = host.logCopy;
          probe.writes.push(text);
          if (probe.mode === 'deny') return Promise.reject(new Error('测试拒绝'));
          if (probe.mode === 'allow') return Promise.resolve();
          // 模拟权限结果迟于下一次事件。主动驳回旧请求后，新条目不能出现成功或失败的提示。
          return new Promise<void>((_resolve, reject) => {
            probe.reject = () => reject(new Error('迟到的测试拒绝'));
          });
        },
      },
    });
  });
  await start(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const feed = page.getByTestId('event-feed');
  const detail = page.getByTestId('payload');
  const copy = button('复制详情');
  const writes = () => page.evaluate(() => (window as unknown as ClipboardPage).logCopy.writes);
  // Windows Firefox 会在 Selection.toString() 中将 LF 转为 CRLF。直接核对实际选中的 DOM 文本，
  // 不改写预期内容或剪贴板输入，也能发现多选了其它元素、遗漏末行等问题。
  const selected = () =>
    page.evaluate(() => {
      const selection = window.getSelection();
      return selection?.rangeCount ? selection.getRangeAt(0).cloneContents().textContent : '';
    });
  await button('短信').click();
  await page.getByLabel('收件号码').fill('880007;880008');
  await page.getByLabel('短信正文').fill('仅在输入区出现的样例');
  await button('回放发送短信').click();
  await expect(feed).toContainText('msNotify');
  const requests = feed.locator('[data-phase="request"]');
  await requests.filter({ hasText: 'sms.sendDispSMS' }).click();
  await expect(detail).toContainText('已隐藏');
  await expect(detail).not.toContainText(/880007|880008|仅在输入区出现的样例/);
  const shown = await detail.textContent();
  const count = await requests.count();
  expect(await writes()).toEqual([]);
  await copy.press('Enter');
  await expect(copy).toHaveText('已复制');
  expect(await writes()).toEqual([shown]);
  // 在最窄竖屏保留固定、跟随最新和失败提示。键盘用户可以直接复制选中内容。
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    (window as unknown as ClipboardPage).logCopy.mode = 'deny';
  });
  await copy.press('Enter');
  await expect(copy).toHaveText('请手动复制');
  expect(await selected()).toBe(shown);
  await expect(button('跟随最新')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.evaluate(() => {
    window.getSelection()?.removeAllRanges();
    (window as unknown as ClipboardPage).logCopy.mode = 'wait';
  });
  await copy.click();
  await expect(copy).toHaveText('复制中');
  await feed.locator('[data-phase="callback"]').filter({ hasText: 'sms.sendDispSMS' }).first().click();
  await expect(detail).not.toHaveText(shown!);
  await page.evaluate(() => (window as unknown as ClipboardPage).logCopy.reject!());
  await expect(copy).toHaveText('复制详情');
  expect(await selected()).toBe('');
  expect(await writes()).toEqual([shown, shown, shown]);
  // 缺少 API 时也有手动路径，不能将浏览器异常变成接口请求、清空日志或停流。
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  await copy.press('Enter');
  await expect(copy).toHaveText('请手动复制');
  expect(await selected()).toBe(await detail.textContent());
  await expect(requests).toHaveCount(count);
  await button('清空').click();
  await expect(copy).toHaveCount(0);
  await expect(page.getByTestId('draw-stats')).toHaveCount(1);
  await button('全部释放').click();
  await expect(page.locator('#monitor-wall canvas')).toHaveCount(0);
});

/** 离线模式按原入口支持范围分隔。单窗口资料缺失时不把 explore_one 作为可选的多窗口功能。 */
test('插件模式可以回放原本禁用的样例，入口与标签会话互不污染', async ({ page, context }) => {
  await page.goto(sdk);
  const modes = page.getByLabel('离线回放模式');
  await expect(modes.locator('option')).toHaveText([
    '免插件多窗口 · explore_more',
    '插件弹窗 · window',
    '插件取流 · wssflow',
  ]);
  const selectMSP = async () => {
    await page.getByRole('button', { name: '接口目录' }).click();
    await page.getByLabel('目录搜索').fill('hideVideoWindow');
    await page.getByTestId('api-device.hideVideoWindow#1').click();
  };
  await selectMSP();
  await expect(page.getByRole('button', { name: '发送', exact: true })).toBeDisabled();
  await modes.selectOption('window');
  await page.waitForURL('**/index.html?mode=window');
  await page.getByRole('button', { name: '离线登录' }).click();
  await selectMSP();
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByTestId('event-feed')).toContainText('device.hideVideoWindow');
  const other = await context.newPage();
  await other.goto(sdk + '?mode=wssflow');
  await expect(other.getByRole('button', { name: '离线登录' })).toBeEnabled();
  await other.goto(ump);
  await expect(other.getByLabel('离线回放模式').locator('option')).toHaveText([
    '免插件多窗口 · explore_more',
    '插件取流 · wssflow',
  ]);
});

/** 设备快捷项与手工参数切换时，首次填充必须反映已选容器，手工编辑只在主动重填时丢弃。 */
test('切换监控编辑方式保留目标、窗口和手填的字符串类型', async ({ page }) => {
  await start(page);
  await page.getByText('园区大道').click();
  await page.getByRole('button', { name: '编辑 JSON' }).click();
  const input = page.getByLabel('接口参数 JSON');
  const next = JSON.parse(await input.inputValue());
  expect(next).toMatchObject({
    to: '8801002',
    playerContainerID: 'playerDiv2',
    monitorParam: { fmt: '1080P', mode: 'explore_more' },
  });
  next.monitorParam.mute = '1';
  await input.fill(JSON.stringify(next));
  await page.getByRole('button', { name: '快捷参数', exact: true }).click();
  await page.getByRole('button', { name: '编辑 JSON' }).click();
  expect(JSON.parse(await input.inputValue()).monitorParam.mute).toBe('1');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByTestId('window-1').getByTestId('draw-stats')).toContainText(/H.264|Canvas/);
  await expect(page.getByLabel('离线回放模式')).toBeDisabled();
});

/** 编解码 API 不可用时只显示明确的本地画布路径，不误报 H.264 或硬件加速。 */
test('WebCodecs 不可用时回退到 Canvas，结束后清除测试画布', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'VideoDecoder', { value: undefined }));
  await start(page);
  await expect(page.getByTestId('draw-stats')).toContainText('Canvas');
  await page.getByRole('button', { name: '全部释放' }).click();
  await expect(page.locator('canvas')).toHaveCount(0);
});

/** 目录请求失败时清除失败的 Promise。重试仅重新读样例，不重建共享 Worker 或丢失登录。 */
test('离线样例缺失可重试，后退重进能重新握手', async ({ page }) => {
  await page.route('**/mock/data/query.json', (route) => route.fulfill({ status: 503, body: 'unavailable' }), {
    times: 1,
  });
  await page.goto(sdk);
  await expect(page.getByText(/接口样例加载失败/)).toBeVisible();
  await page.getByRole('button', { name: '重试' }).click();
  await page.getByRole('button', { name: '离线登录' }).click();
  await expect(page.getByTestId('page-role')).toContainText('主标签页 · 1 页');
  await page.getByRole('link', { name: /ICP 联调台/ }).click();
  await page.goBack();
  await expect(page.getByRole('button', { name: '离线登录' })).toBeEnabled();
});

/**
 * 这里使用真正的页面 SDK、播放器和 SharedWorker，只测本地 explore_more 初始化与未登录拒绝。
 * 使用回环地址、不填账号密码，不发起设备登录或创建真实媒体通道。
 */
test('旧 SDK 实际握手、原 Worker 的 -3 拒绝和第二标签继承', async ({ page, context }) => {
  async function initialize(tab: Page) {
    await setLocalSdk(tab);
    await tab.goto(sdk + '?runtime=original');
    await expect(tab.getByText('SDK 已就绪', { exact: true })).toBeVisible({ timeout: 13000 });
    return tab.evaluate(() => {
      // 回执是此方法对未登录的单次拒绝。这里只包裹测试断言，不改变应用的事件语义。
      const original = window as unknown as {
        cloudICP: {
          dispatch: { query: { queryCameras: (params: { callback: (value: { rsp: string }) => void }) => void } };
        };
        funcMap: Record<string, unknown>;
        tabPageId: string;
        MSP_GLOBAL_WASM_INSTANCE: unknown;
      };
      return new Promise((resolve) => {
        original.cloudICP.dispatch.query.queryCameras({
          callback: (data) =>
            resolve({
              rsp: data.rsp,
              tabId: original.tabPageId,
              player: !!original.MSP_GLOBAL_WASM_INSTANCE,
              subscription: typeof original.funcMap.VoiceNotifyOnCallConnect,
            }),
        });
      });
    });
  }
  const first = await initialize(page);
  const second = await initialize(await context.newPage());
  for (const result of [first, second]) {
    expect(result).toMatchObject({ rsp: '-3', subscription: 'function', player: true });
  }
  expect(second).not.toEqual(first);
});

/** 多窗口拒绝相同目标和相同容器的路径不同，均不得破坏先前建立的监控。 */
test('重复容器和跨标签重复目标分开拒绝，原画面可继续使用', async ({ page, context }) => {
  await start(page);
  await page.getByRole('button', { name: '开始监控' }).click();
  await expect(page.getByTestId('payload')).toContainText('"-2"');
  const other = await context.newPage();
  await other.goto(sdk);
  await other.getByRole('button', { name: '开始监控' }).click();
  await expect(other.getByTestId('payload')).toContainText('"-5"');
  await expect(page.getByTestId('draw-stats')).toHaveCount(1);
  await page.getByRole('button', { name: '全部释放' }).click();
  await expect(page.getByTestId('window-0')).toContainText('已释放');
  await other.getByRole('button', { name: '开始监控' }).click();
  await expect(other.getByTestId('monitor-stage')).toContainText(/首绘 \d+ ms/);
});

/** 从失败、无帧、断流恢复到同一容器。没有实际出图时，接通状态也不能点亮首绘。 */
test('监控失败、接通无画面、断流、原位重开', async ({ page }) => {
  await page.goto(sdk);
  await page.getByRole('button', { name: '离线登录' }).click();
  // 手动登录停在鉴权回执，进入监控才显示回放情景与播放器。
  await expect(page.getByText('登录成功', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '监控', exact: true }).click();
  const stage = page.getByTestId('monitor-stage');
  const progress = page.getByRole('status', { name: '播放进度' });
  const launch = async (name: string) => {
    await page.getByLabel('回放情景').click();
    await page.getByText(name, { exact: true }).last().click();
    await page.getByRole('button', { name: '开始监控' }).click();
  };
  await launch('失败回执');
  await expect(stage).toContainText('调用失败');
  await expect(progress).toContainText('调用失败，请查看输出');
  await expect(page.getByRole('button', { name: '定位画面' })).toHaveCount(0);
  await expect(page.getByTestId('payload')).toContainText('-40006');
  await launch('接通无首帧');
  await expect(stage).toContainText('已接通');
  await expect(stage).toContainText('首绘 —');
  await expect(progress).toContainText('已接通，模拟无首帧');
  await expect(page.getByTestId('draw-stats')).toHaveCount(0);
  await page.getByRole('button', { name: '释放窗口 1' }).click();
  await expect(stage).toContainText('已释放');
  await launch('接通后断流');
  await expect(stage).toContainText('已接通');
  await expect(stage).toContainText('已释放');
  await expect(page.getByTestId('draw-stats')).toHaveCount(0);
  await launch('正常回放');
  await expect(stage).toContainText(/首绘 \d+ ms/);
  await expect(progress).toContainText('窗口 1 已绘制首帧');
});

/** 通过构造器和 close 计数核对各档可见解码器数量，模拟标签隐藏仅供本地校准页测试。 */
async function observePreview(page: Page) {
  await page.addInitScript(() => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    const stats = { encoders: 0, decoders: 0, starts: 0 };
    Object.assign(window, {
      previewResources: stats,
      changePreviewVisibility: (next: boolean) => {
        hidden = next;
        document.dispatchEvent(new Event('visibilitychange'));
      },
    });
    // 部分浏览器没有 WebCodecs，直接绘图仍须验证画布和重复切换。
    for (const [key, count] of [
      ['VideoEncoder', 'encoders'],
      ['VideoDecoder', 'decoders'],
    ] as const) {
      const Native = window[key];
      if (!Native) continue;
      const wrapper = new Proxy(Native, {
        construct(original, args) {
          // 在构造前注入错误观察，原生实例若自动进入 closed 也要扣除一次。
          let active = true;
          const init = args[0];
          const failed = init.error;
          const instance: VideoEncoder | VideoDecoder = Reflect.construct(original, [
            {
              ...init,
              error: (event: DOMException) => {
                if (active && instance.state === 'closed') {
                  stats[count]--;
                  active = false;
                }
                failed(event);
              },
            },
          ]);
          stats[count]++;
          stats.starts++;
          const close = instance.close.bind(instance);
          instance.close = () => {
            close();
            if (active) stats[count]--;
            active = false;
          };
          return instance;
        },
      });
      Object.defineProperty(window, key, { configurable: true, value: wrapper });
    }
  });
  type Host = Window & {
    previewResources: { encoders: number; decoders: number; starts: number };
    changePreviewVisibility: (hidden: boolean) => void;
  };
  const read = () => page.evaluate(() => (window as unknown as Host).previewResources);
  const change = (hidden: boolean) =>
    page.evaluate((value) => (window as unknown as Host).changePreviewVisibility(value), hidden);
  return { read, change };
}

/** 16 路走同一组离线监控请求。布局变化不替换宿主，隐藏时交还绘图缓冲，释放后只补空位。 */
test('十六路同屏、分组、放大、单路补位与整组早停', async ({ page }) => {
  // 日常回归也要检查实际连续绘制。长测只增加放大后的观察时间，前后仍用同一页核对资源释放。
  const seconds = Number(process.env.ICP_PREVIEW_SECONDS || 3);
  if (!Number.isInteger(seconds) || seconds < 3 || seconds > 300) throw new Error('校准墙采样范围为 3 至 300 秒');
  test.setTimeout(90000 + seconds * 1000);
  const { read, change } = await observePreview(page);
  await start(page);
  const wall = page.locator('#monitor-wall');
  const select = (name: string) => wall.getByRole('button', { name, exact: true });
  const fill = select('补满 16 路演示');
  const canvases = wall.locator('canvas[width="640"]');
  const first = await wall.locator('canvas').elementHandle();
  // 第一次从默认四画面直接补满，单独切到 4×4 的行为由下方切组和补位用例覆盖。
  await expect(select('四画面')).toHaveAttribute('aria-pressed', 'true');
  await fill.click();
  await expect(select('十六画面')).toHaveAttribute('aria-pressed', 'true');
  await expect(canvases).toHaveCount(16);
  await expect(wall.getByTestId('draw-stats')).toHaveText(Array(16).fill(/fps/));
  await expect(wall.getByRole('heading')).toContainText('16 / 16');
  const initial = await read();
  console.log('16 路校准图资源', initial);
  // 存在 H.264 标识时必须有且仅有一只本地编码器，每个实际解码的窗口各持有一只解码器。
  const decoded = await wall.getByTestId('draw-stats').filter({ hasText: 'H.264' }).count();
  if (decoded) expect(initial).toMatchObject({ encoders: 1, decoders: decoded });
  await change(true);
  await expect(wall.locator('canvas[width="0"]')).toHaveCount(16);
  expect(await read()).toMatchObject({ encoders: 0, decoders: 0 });
  await change(false);
  await expect(canvases).toHaveCount(16);
  await expect(wall.getByTestId('draw-stats')).toHaveText(Array(16).fill(/fps/));
  const last = await page.locator('#playerDiv16').elementHandle();
  await select('放大监控墙').click();
  // 放大后工具栏变成深色。组件库的文字按钮悬停色不能把退出图标和文字变成深蓝色。
  // 先把鼠标移到真实目标再检查最终前景色，避免只验证未交互时的静态样式。
  const exit = select('退出放大');
  await exit.hover();
  await expect(exit).toHaveCSS('color', 'rgb(245, 250, 255)');
  await expect(exit.getByText('退出放大', { exact: true })).toBeVisible();
  const measured = await page.evaluate(measurePreviewWall, seconds);
  writeFileSync(
    'dist/reports/' + prefix + 'preview-wall-' + seconds + '.json',
    JSON.stringify({ browser: page.context().browser()!.version(), initial, ...measured }, null, 2) + '\n',
  );
  expect(measured.streams).toHaveLength(16);
  expect(measured.streams.every((lane) => lane.visible && lane.frames > 0)).toBe(true);
  for (const [width, height] of [
    [1440, 920],
    [375, 812],
    [844, 390],
  ] as const) {
    await page.setViewportSize({ width, height });
    const geometry = await canvases.evaluateAll((items) =>
      items.map((node) => {
        const { x, y, width, height, right, bottom } = node.getBoundingClientRect();
        return {
          x,
          y,
          visible: width > 0 && height > 0 && x >= 0 && y >= 0 && right <= innerWidth && bottom <= innerHeight,
        };
      }),
    );
    expect(geometry.every((item) => item.visible)).toBe(true);
    expect(new Set(geometry.map((item) => item.x)).size).toBe(width === 375 ? 2 : 4);
    expect(new Set(geometry.map((item) => item.y)).size).toBe(width === 375 ? 8 : 4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: 'dist/reports/' + prefix + 'wall16-' + width + '.png' });
  }
  await select('切换至窗口 16').dblclick();
  await expect(canvases).toHaveCount(1);
  await expect(wall.locator('canvas[width="0"]')).toHaveCount(15);
  await expect(select('查看窗口 16')).toHaveAttribute('aria-pressed', 'true');
  await select('切换至窗口 16').dblclick();
  await expect(canvases).toHaveCount(16);
  await select('四画面').click();
  await expect(canvases).toHaveCount(4);
  await expect(page.getByTestId('window-15')).toBeVisible();
  await wall.getByLabel('监控窗口组').selectOption('0');
  await expect(page.getByTestId('window-0')).toBeVisible();
  await select('十六画面').click();
  await select('释放窗口 16').click();
  await expect(page.getByTestId('window-15')).toContainText('已释放');
  await fill.click();
  await expect(canvases).toHaveCount(16);
  expect(await last!.evaluate((node) => node === document.getElementById('playerDiv16'))).toBe(true);
  expect(await first!.evaluate((node) => node.isConnected)).toBe(true);
  await select('全部释放').click();
  await expect(wall.locator('canvas')).toHaveCount(0);
  await expect(wall.getByRole('heading')).toContainText('0 / 16');
  expect(await read()).toMatchObject({ encoders: 0, decoders: 0 });
  // 整组在未收到 cid 时就停止，迟到的接通不能重新创建画布。
  await fill.click();
  await select('全部释放').click();
  await expect(wall.getByRole('heading')).toContainText('0 / 16');
  await expect(wall.locator('canvas')).toHaveCount(0);
  expect(await read()).toMatchObject({ encoders: 0, decoders: 0 });
});

/**
 * 设备目录的窗口号必须和表单、选框及释放目标一致。跨组选中一个已接通设备或切到空位时
 * 只改变当前视图，核对没有新请求、原容器未重建。满屏时不代替用户决定要停哪一路。
 */
test('从设备目录定位已有画面，换到空位和满屏提示都不会误停其他窗口', async ({ page }) => {
  await start(page);
  const directory = page.getByTestId('camera-list');
  const slot = page.getByLabel('播放窗口');
  const target = page.getByLabel('目标号码');
  const requests = page.getByTestId('event-feed').locator('[data-phase="request"]');
  const locate = (name: string) => directory.getByRole('button', { name: new RegExp(name) }).click();
  const first = await page.locator('#playerDiv1').elementHandle();
  const initial = await requests.count();
  await locate('园区大道');
  await expect(slot).toHaveValue('1');
  await slot.selectOption('15');
  await page.getByRole('button', { name: '开始监控' }).click();
  await expect(page.getByTestId('window-15').getByTestId('draw-stats')).toContainText('fps');
  await expect(requests).toHaveCount(initial + 1);
  await locate('东门入口');
  await expect(slot).toHaveValue('0');
  await expect(page.getByRole('button', { name: '选择窗口 1', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await locate('园区大道');
  await expect(slot).toHaveValue('15');
  await expect(page.getByLabel('监控窗口组')).toHaveValue('12');
  await expect(target).toHaveValue('8801002');
  await target.fill('8801003');
  const stop = page.getByRole('button', { name: '停止监控', exact: true });
  await expect(stop).toHaveAccessibleDescription(/窗口 16.*关闭园区大道/);
  await page.getByRole('button', { name: '切到空闲窗口 2', exact: true }).click();
  await expect(slot).toHaveValue('1');
  await expect(target).toHaveValue('8801003');
  await expect(stop).toHaveCount(0);
  await expect(requests).toHaveCount(initial + 1);
  await page.getByRole('button', { name: '补满 16 路演示' }).click();
  const wall = page.getByRole('region', { name: '视频监控', exact: true });
  await expect(wall.locator('canvas')).toHaveCount(16);
  await locate('园区大道');
  await expect(page.getByRole('button', { name: '选择窗口 16', exact: true })).toBeFocused();
  await expect(page.getByTestId('window-15')).toBeInViewport({ ratio: 0.98 });
  await locate('南门出口');
  await expect(slot).toHaveValue('15');
  await expect(stop).toHaveAccessibleDescription(/关闭园区大道.*暂无空闲窗口/);
  await expect(page.getByRole('button', { name: /切到空闲窗口/ })).toHaveCount(0);
  await expect(wall.locator('canvas')).toHaveCount(16);
  expect(await first?.evaluate((node) => node.isConnected)).toBe(true);
  await page.screenshot({ path: 'dist/reports/' + prefix + 'monitor-occupied.png' });
  await locate('东门入口');
  await expect(page.locator('#monitor-occupant')).toHaveCount(0);
  await stop.click();
  await expect(page.getByTestId('window-0')).toContainText('已释放');
  await expect(page.getByTestId('window-15').locator('canvas')).toHaveCount(1);
  await wall.getByRole('button', { name: '全部释放' }).click();
  await expect(wall.locator('canvas')).toHaveCount(0);
});

/** 同时开启四路，单画面暂停隐藏的测试源并保留挂载点。主标签登出后所有本地画布都必须释放。 */
test('四路监控各自首绘，切换视图后主标签登出会释放全部画布', async ({ page }) => {
  await start(page);
  for (const name of ['园区大道', '西侧通道', '访客大厅']) {
    await page.getByText(name).click();
    await page.getByRole('button', { name: '开始监控' }).click();
    await expect(page.getByTestId('monitor-stage')).toContainText(/首绘 \d+ ms/);
  }
  await expect(page.locator('canvas')).toHaveCount(4);
  const original = await page.locator('canvas').first().elementHandle();
  await page.getByRole('button', { name: '单画面', exact: true }).click();
  await expect(page.locator('canvas')).toHaveCount(4);
  // 核实隐藏的三路实际交还了绘图缓冲，恢复四画面时仍用原画布和原页面会话。
  await expect(page.locator('canvas[width="0"]')).toHaveCount(3);
  await expect(page.getByTestId('draw-stats')).toHaveCount(1);
  await page.getByRole('button', { name: '四画面', exact: true }).click();
  await expect(page.locator('canvas[width="640"]')).toHaveCount(4);
  expect(await original?.evaluate((canvas) => canvas.isConnected)).toBe(true);
  await expect(page.getByTestId('draw-stats')).toHaveText([/fps/, /fps/, /fps/, /fps/]);
  // 取本地校准图黄色条中心的一个点。编码后允许色差，黑底、空画布或沿用旧角标均不能通过。
  // 只对离线源做此检查，测试报告不传输、保存真实媒体像素。
  await expect
    .poll(() =>
      page.locator('canvas').evaluateAll(
        (canvases) =>
          canvases.filter((element) => {
            const canvas = element as HTMLCanvasElement;
            const color = canvas.getContext('2d')!.getImageData(208, 136, 1, 1).data;
            return color[0]! > 180 && color[1]! > 150 && color[2]! < 145;
          }).length,
      ),
    )
    .toBe(4);
  await page.screenshot({ path: 'dist/reports/' + prefix + 'four.png', fullPage: true });
  await page.getByRole('button', { name: '登出', exact: true }).click();
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page.getByTestId('camera-list').getByRole('button')).toHaveCount(0);
});

/** 目录筛选、快捷切换和日志变化共用同一会话，保留不同记录的未完成输入与视频容器。 */
test('键盘搜索、跨接口草稿与快捷业务互不覆盖', async ({ page }) => {
  await start(page);
  const host = await page.locator('#playerDiv1').elementHandle();
  await page.getByRole('button', { name: '接口目录' }).click();
  await page.keyboard.press('Control+k');
  const search = page.getByLabel('目录搜索');
  await expect(search).toBeFocused();
  await search.fill('queryCameras');
  await page.getByTestId('api-query.queryCameras#1').press('Enter');
  await page.getByLabel('接口参数 JSON').fill('{"custom":"03"}');
  const nav = page.getByRole('navigation', { name: '常用业务' });
  for (const [name, method] of [
    ['语音', 'voice.dial'],
    ['群组', 'group.joinTalkingGroup'],
    ['短信', 'sms.sendDispSMS'],
  ] as const) {
    await nav.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('region', { name: '接口参数' })).toContainText(method);
  }
  await page.getByTestId('api-query.queryCameras#1').click();
  await expect(page.getByLabel('接口参数 JSON')).toHaveValue('{"custom":"03"}');
  expect(await host?.evaluate((node) => node.isConnected)).toBe(true);
  await expect(page.getByTestId('draw-stats')).toHaveCount(1);
});

/** 样例的点呼 6 秒接通，入会 2 秒接通。提前停止后等待跨过原接通时间，确认旧定时器不会复活。 */
test('免插件离线电话和会议提前挂断、原位重开、正常结束', async ({ page }) => {
  test.setTimeout(65000);
  await page.goto(sdk);
  await page.getByText('离线登录').click();
  const wall = page.getByTestId('monitor-stage');
  const feed = page.getByTestId('event-feed');
  for (const [business, startName, endMethod] of [
    ['视频电话', '发起点呼', 'video.release'],
    ['视频会议', '加入会议', 'conf.exitVideoConf'],
  ] as const) {
    await page.getByRole('navigation', { name: '常用业务' }).getByRole('button', { name: business }).click();
    const launch = page.getByRole('button', { name: startName });
    await launch.click();
    await page.getByRole('button', { name: '释放窗口 1' }).click();
    await expect(wall).toContainText('已释放');
    await expect(feed.getByText(endMethod, { exact: true })).toHaveCount(2);
    await launch.click();
    await expect(wall).toContainText(/首绘 \d+ ms/, { timeout: 13000 });
    await expect(feed.getByText('OnCallConnect', { exact: true })).toHaveCount(1);
    await expect(page.getByTestId('window-0')).toContainText(business);
    if (business === '视频会议') await expect(wall).toContainText('成员通知 1 条');
    await page.getByRole('button', { name: '释放窗口 1' }).click();
    await expect(wall).toContainText('已释放');
    await expect(wall).not.toContainText('成员通知');
    await expect(page.locator('canvas')).toHaveCount(0);
    await page.getByText('清空', { exact: true }).click();
  }
});

/** 离线断流以接通通知为起点。先检查接通和首绘，再确认同一窗口重新可用，避免误测成振铃时取消。 */
test('视频电话与会议出图后断流，立即换业务仍可复用挂载点', async ({ page }) => {
  await page.goto(sdk);
  await page.getByRole('button', { name: '离线登录' }).click();
  const stage = page.getByTestId('monitor-stage');
  const original = await page.locator('#playerDiv1').elementHandle();
  for (const [name, launch] of [
    ['视频电话', '发起点呼'],
    ['视频会议', '加入会议'],
  ] as const) {
    await page.getByRole('navigation', { name: '常用业务' }).getByRole('button', { name }).click();
    await page.getByLabel('回放情景').click();
    await page.getByText('接通后断流', { exact: true }).last().click();
    await page.getByRole('button', { name: launch }).click();
    await expect(stage).toContainText(/接通 \d+ ms/, { timeout: 12000 });
    await expect(stage).toContainText(/首绘 \d+ ms/);
    await expect(stage).toContainText('已释放');
    await expect(page.locator('canvas')).toHaveCount(0);
    expect(await original?.evaluate((node) => node.isConnected)).toBe(true);
  }
});

/** 由同一份原版前端组装两种插件的请求。端口只在内存里应答，既不启动本地插件也不连服务器。 */
for (const mode of ['window', 'wssflow']) {
  test(mode + ' 插件模式按需注册一次通知，重复调用收到多次事件', async ({ page }) => {
    await page.addInitScript(installPort);
    // 已保存的插件配置仍带免插件解码偏好，切换到插件后不能把它发给旧构造器。
    await setLocalSdk(page, mode);
    await page.goto(sdk + '?runtime=original');
    await page.getByLabel('登录账号').fill('local-test-user');
    await page.getByLabel('登录密码').fill('local-test-value');
    await page.getByRole('button', { name: '登录真实环境' }).click();
    await expect(page.getByText('已登录', { exact: true })).toBeVisible();
    await expect(page.locator('[id^="yuv-player-00"]')).toHaveCount(mode === 'wssflow' ? 16 : 0);
    await page.getByRole('button', { name: '接口目录' }).click();
    await page.getByLabel('目录搜索').fill('hideVideoWindow');
    await page.getByTestId('api-device.hideVideoWindow#1').click();
    await page.getByText(/相关事件（/).click();
    await expect(page.getByText('MSPNotify.OnHideVideoWindowResult')).toBeVisible();
    const events = page.getByTestId('event-feed').getByText('OnHideVideoWindowResult', { exact: true });
    for (const count of [1, 2]) {
      await page.getByRole('button', { name: '调用原接口' }).click();
      await expect(events).toHaveCount(count);
    }
    const records = await page.evaluate(() => (window as unknown as TestWindow).wireRecords);
    const config = records.find((record) => record.op === 2)?.args;
    expect(config?.mode).toBe(mode);
    // 工程省略该字段，.090 构造器在 Windows 补 0、Linux x86 补 2，ARM 保持缺省。
    const defaults: Record<string, number | undefined> = { windows: 0, amd64: 2, arm64: undefined };
    expect(Object.keys(defaults)).toContain(config?.systemType);
    expect(config?.decodeType).toBe(defaults[String(config?.systemType)]);
    const subscriptions = records.filter((record) => record.funcId === 'MSPNotifyOnHideVideoWindowResult');
    expect(subscriptions).toHaveLength(1);
    expect(records.indexOf(subscriptions[0]!)).toBeLessThan(records.findIndex((record) => record.op === 916));
    expect(records.filter((record) => record.op === 916)).toHaveLength(2);
  });
}

// 两种原版构造入口都走到真实的页端 dispatch，只有 Worker 对端是仿真的。绝不向网络提交登录表单。
for (const [profile, path] of [
  ['sdk', sdk],
  ['ump', ump],
] as const) {
  test(profile + ' 原版页端与离线端口，登录参数、查询、提前挂断与代次', async ({ page }) => {
    await page.addInitScript(installPort);
    if (profile === 'sdk') await setLocalSdk(page);
    await page.goto(path + '?runtime=original');
    if (profile === 'ump') {
      await page.getByRole('button', { name: /加载原/ }).click();
      await page.getByLabel('服务地址').fill('127.0.0.1');
      await page.getByRole('button', { name: '确认 UMP 配置' }).click();
    }
    await expect(page.getByRole('note')).toContainText('内置日志地址');
    await page.getByLabel('登录账号').fill('local-test-user');
    await page.getByLabel('登录密码').fill('local-test-value');
    await page.getByRole('button', { name: '登录真实环境' }).click();
    await expect(page.getByText('已登录', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '查询摄像头' }).click();
    await page.getByText('模拟入口', { exact: true }).click();
    await page.getByRole('button', { name: '开始监控' }).click();
    // UMP 的位置参数接口不带单次回调，不能用原组件内部的处理结果伪造页面回执。
    await expect(page.getByTestId('response')).toContainText(profile === 'ump' ? '请求已记录' : '已收到回执');
    // 模拟短信模块短暂断开，实际 SDK 或 UMP 事件处理器均须保留监控和登录。
    await page.evaluate(() => (window as unknown as TestWindow).deliverModule('OnDisConnection', '1'));
    await expect(page.getByTestId('event-feed')).toContainText('OnDisConnection');
    await expect(page.getByText('已登录', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '释放窗口 1' }).click();
    await expect(page.getByTestId('monitor-stage')).toContainText('等待释放');
    const read = () => page.evaluate(() => (window as unknown as TestWindow).wireRecords);
    await expect.poll(async () => (await read()).some((rec) => rec.op === 301)).toBe(true);
    const records = await read();
    expect(records.filter((row) => row.op === 305)).toHaveLength(0);
    expect(records.find((row) => row.op === 101)?.args).toEqual({
      userType: 'string',
      passwordType: 'string',
      force: profile === 'sdk' ? 'false' : 'true',
    });
    const call = records.find((row) => row.op === 301);
    expect(call).toMatchObject({
      type: 'request',
      tab: 'local-test-tab',
      args: {
        to: '8801001',
        playerContainerID: 'playerDiv1',
        monitorParam: { fmt: '1080P', mute: '0', confirm: '0', camera: '0', videooffer: '3' },
      },
    });
    expect(typeof call!.funcId).toBe('number');
    await page.evaluate(() => (window as unknown as TestWindow).deliverCall('OnDialOutProceeding', '3004'));
    await expect(page.getByTestId('monitor-stage')).toContainText('已释放');
    const releases = (await read()).filter((row) => row.op === 305);
    expect(releases).toHaveLength(1);
    expect(releases[0]!.args).toEqual({ cid: '71' });
    await expect(page.locator('#playerDiv1 .ump-sdk-monitor-out-dialog')).toHaveCount(0);
    await page.getByTestId('event-feed').getByText('auth.unifiedLogin').last().click();
    await expect(page.getByTestId('payload')).not.toContainText(/local-test-user|local-test-value/);
    // 心跳失效后两种入口均清理可见的会话信息，UMP 需要整页重入才能再执行一次登录。
    await page.evaluate(() => (window as unknown as TestWindow).deliverModule('OnDisConnection', '5'));
    await expect(page.getByText('未登录', { exact: true })).toBeVisible();
    await expect(page.getByTestId('camera-list').getByRole('button')).toHaveCount(0);
    if (profile === 'ump') await expect(page.getByRole('button', { name: '重新进入' })).toBeVisible();
    // 登录态已失效，页面编号仍属于原共享线程。保留当前文档以便等到离线端口收到完整注销消息。
    await page.evaluate(() => window.dispatchEvent(new Event('beforeunload')));
    await expect
      .poll(async () => (await read()).filter((row) => row.op === 3))
      .toEqual([{ type: 'lifecycle', op: 3, tab: 'local-test-tab', args: { value: 'local-test-tab' } }]);
  });
}

/** 调度表单只回放脱敏参数。跟踪请求、拒绝和稍后到达的通知，同时确认切换业务不重建监控容器。 */
test('语音、群组和短信快捷回放保留旧字段、独立草稿与通知', async ({ page }) => {
  await start(page);
  const host = await page.locator('#playerDiv1').elementHandle();
  const nav = page.getByRole('navigation', { name: '常用业务' });
  const choose = (name: string) => nav.getByRole('button', { name, exact: true }).click();
  const feed = page.getByTestId('event-feed');
  const payload = page.getByTestId('payload');
  await choose('语音');
  await page.getByLabel('语音号码').fill('00123');
  await page.getByRole('button', { name: '回放语音点呼' }).click();
  await feed.locator('[data-phase="request"]').filter({ hasText: 'voice.dial' }).first().click();
  await expect(payload).toContainText('"Answer-Mode": "1"');
  await expect(payload).toContainText('"to": "00123"');
  await expect(feed.locator('[data-phase="event"]').filter({ hasText: 'voiceNotify' })).toHaveCount(3);
  await page.getByText('跟随最新').click();
  await choose('群组');
  await page.getByLabel('群组号码').fill('0');
  await page.getByRole('button', { name: '回放加入组呼' }).click();
  await expect(payload).toContainText('"rsp": "-2"');
  await page.getByLabel('群组号码').fill('8800099');
  await page.getByRole('button', { name: '回放加入组呼' }).click();
  await expect(feed).toContainText('moduleNotify');
  await choose('短信');
  await page.getByLabel('收件号码').fill('880001;880002');
  await page.getByLabel('短信正文').fill('A 中');
  await expect(page.getByText('SDK 计数 7 / 10000')).toBeVisible();
  await page.getByRole('button', { name: '编辑 JSON' }).click();
  const json = page.getByLabel('接口参数 JSON');
  expect(JSON.parse(await json.inputValue())).toEqual({
    dest: '880001;880002',
    content: 'A 中',
    locationshare: '',
    msgid: '',
  });
  await json.fill('{"custom":"03"}');
  await page.getByRole('button', { name: '快捷参数', exact: true }).click();
  await choose('语音');
  await expect(page.getByLabel('语音号码')).toHaveValue('00123');
  await choose('短信');
  await expect(page.getByLabel('短信正文')).toHaveValue('A 中');
  // 同一任务内触发两次，不依赖跨浏览器点击延时；只应产生一次请求和一次后续通知。
  await page.getByRole('button', { name: '回放发送短信' }).evaluate((element: HTMLButtonElement) => {
    element.click();
    element.click();
  });
  await expect(feed.locator('[data-phase="callback"]').filter({ hasText: 'sms.sendDispSMS' })).toHaveCount(2);
  await feed.locator('[data-phase="callback"]').filter({ hasText: 'sms.sendDispSMS' }).first().click();
  await expect(payload).toContainText('"-4"');
  await expect(feed).toContainText('msNotify');
  // 上次成功的通知晚于第二次拒绝，时间线仍有通知，当前操作必须保持失败。
  await expect(page.getByRole('region', { name: '接口参数' }).getByRole('status')).toContainText('回放失败');
  await expect(feed.locator('[data-phase="request"]').filter({ hasText: 'sms.sendDispSMS' })).toHaveCount(1);
  await page.getByRole('button', { name: '编辑 JSON' }).click();
  await expect(json).toHaveValue('{"custom":"03"}');
  await page.getByRole('button', { name: '快捷参数', exact: true }).click();
  expect(await host?.evaluate((node) => node.isConnected)).toBe(true);
  await expect(page.getByTestId('draw-stats')).toHaveCount(1);
  await page.screenshot({ path: 'dist/reports/' + prefix + 'dispatch.png', fullPage: true });
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByLabel('短信正文')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page
    .getByRole('region', { name: '接口参数' })
    .screenshot({ path: 'dist/reports/' + prefix + 'dispatch-mobile.png' });
});

/** 离线状态按本次操作推进，表单切换和查询均不能代替一次显式调用。 */
test('语音释放、退出群组、取消位置和音量查询区分受理与后续通知', async ({ page }) => {
  await page.goto(sdk);
  await page.getByRole('button', { name: '离线登录' }).click();
  const editor = page.getByRole('region', { name: '接口参数' });
  const status = editor.getByRole('status');
  const choose = (name: string) =>
    page.getByRole('navigation', { name: '常用业务' }).getByRole('button', { name, exact: true }).click();
  const click = (name: string) => editor.getByRole('button', { name, exact: true }).click();
  await choose('语音');
  await click('回放语音点呼');
  await expect(status).toContainText('语音已接通');
  await click('挂断参数');
  await expect(status).toContainText('通话号 13');
  await click('回放语音挂断');
  await expect(status).toContainText('语音已释放');
  await choose('群组');
  await click('回放加入组呼');
  await expect(status).toContainText('未提供通话号');
  await click('退出参数');
  await expect(page.getByLabel('组呼通话号')).toHaveValue('0');
  await click('回放退出组呼');
  await expect(status).toContainText('已收到退出通知');
  await choose('位置');
  await click('回放位置订阅');
  await expect(status).toContainText('等待位置样例');
  await click('取消订阅参数');
  await click('回放取消位置订阅');
  await expect(status).toContainText('已收到取消订阅结果');
  await expect(page.getByTestId('event-feed').getByText('gisNotify', { exact: true })).toHaveCount(3);
  await expect(status).toContainText('已收到取消订阅结果');
  await choose('音量');
  await click('回放音量查询');
  await expect(status).toContainText('样例不返回音量值');
  await page.getByRole('button', { name: '登出', exact: true }).click();
  await expect(status).toContainText('尚未回放');
});

/**
 * 只在离线测试文档模拟可见性。构造器代理保留原生编解码器，只使用计数，
 * 不持有已结束流。隐藏时同时检查真实 close、画布宽度与恢复后的彩条，防止旧角标掩盖黑屏。
 */
test('后台四路释放编解码器和缓冲，前台恢复后不重新呼叫', async ({ page }) => {
  const { read, change } = await observePreview(page);
  await start(page);
  for (const name of ['园区大道', '西侧通道', '访客大厅']) {
    await page.getByText(name).click();
    await page.getByRole('button', { name: '开始监控' }).click();
    await expect(page.getByTestId('monitor-stage')).toContainText(/首绘 \d+ ms/);
  }
  const ready = async () => {
    await expect
      .poll(() =>
        page.locator('canvas').evaluateAll(
          (nodes: HTMLCanvasElement[]) =>
            nodes.filter((node) => {
              if (!node.width) return false;
              const [r, g, b] = node.getContext('2d')!.getImageData(200, 130, 1, 1).data;
              return r! > 150 && g! > 120 && b! < 160;
            }).length,
        ),
      )
      .toBe(4);
  };
  await ready();
  const calls = page
    .getByTestId('event-feed')
    .locator('[data-phase="request"]')
    .filter({ hasText: 'video.monitorVideo' });
  await expect(calls).toHaveCount(4);
  const initial = await read();
  for (let cycle = 0; cycle < 5; cycle++) {
    await change(true);
    await expect(page.locator('canvas[width="0"]')).toHaveCount(4);
    expect(await read()).toMatchObject({ encoders: 0, decoders: 0 });
    await change(false);
    await ready();
    const resumed = await read();
    expect(resumed).toMatchObject({ encoders: initial.encoders, decoders: initial.decoders });
    await change(false);
    expect((await read()).starts).toBe(resumed.starts);
  }
  await expect(calls).toHaveCount(4);
  await change(true);
  await page.getByRole('button', { name: '全部释放' }).click();
  await expect(page.locator('canvas')).toHaveCount(0);
  const stopped = await read();
  await change(false);
  expect(await read()).toEqual(stopped);
  expect(stopped).toMatchObject({ encoders: 0, decoders: 0 });
  console.log('四路可见性切换', initial, stopped);
});

/** 固定脱敏样例只验证回执与通知路径，不能因为查询已受理就向用户显示真实设备结果。 */
test('离线按通话号挂断、退出组呼、查音量与位置订阅不打断当前监控', async ({ page }) => {
  await start(page);
  const current = await page.locator('#playerDiv1').elementHandle();
  await page.getByRole('button', { name: '接口目录', exact: true }).click();
  const feed = page.getByTestId('event-feed');
  for (const [method, field, value, label, event] of [
    ['voice.release', '语音通话号', '12', '回放语音挂断', 'voiceNotify'],
    ['group.leaveTalkingGroup', '组呼通话号', '14', '回放退出组呼', 'groupCallNotify'],
    ['device.getVolume', '音量通话号', '-1', '回放音量查询', ''],
    ['gis.subscribeGIS', '订阅终端号码', '001;002', '回放位置订阅', 'gisNotify'],
    ['gis.unsubscribeGIS', '取消订阅终端号码', '002', '回放取消位置订阅', 'gisNotify'],
  ] as const) {
    await page.getByLabel('目录搜索').fill(method.split('.')[1]!);
    await page.getByTestId('api-' + method + '#1').click();
    await page.getByLabel(field, { exact: true }).fill(value);
    await page.getByRole('button', { name: '编辑 JSON' }).click();
    const data = JSON.parse(await page.getByLabel('接口参数 JSON').inputValue());
    expect(data).toEqual(
      method.startsWith('gis.') ? { uelist: value.split(';').map((isdn) => ({ isdn })) } : { cid: value },
    );
    await page.getByRole('button', { name: '快捷参数', exact: true }).click();
    await page.getByRole('button', { name: label }).click();
    const receipt = feed.locator('[data-phase="callback"]').filter({ hasText: method });
    await expect(receipt).toHaveCount(1);
    // 事件标题是通知名。同名的订阅与取消通知必须按本操作编号匹配，不能把上一条回放算进来。
    const operation = await receipt.locator('small').innerText();
    if (event)
      await expect(
        feed
          .locator('[data-phase="event"]')
          .filter({ has: page.getByText(operation, { exact: true }) })
          .filter({ hasText: event }),
      ).toHaveCount(method === 'gis.subscribeGIS' ? 2 : 1);
  }
  expect(await current!.evaluate((node) => node.isConnected)).toBe(true);
  await expect(page.getByTestId('draw-stats')).toHaveCount(1);
  await page.getByRole('button', { name: '全部释放' }).click();
  await expect(page.locator('canvas')).toHaveCount(0);
});

/** 从指引跳转只改视图和焦点。逐次核对请求数，避免把选中监控误当成已经调用。 */
test('操作指引按会话定位下一步，保留监控画面、日志和接口草稿', async ({ page }) => {
  await page.goto(sdk);
  const help = page.getByRole('button', { name: '操作指引', exact: true });
  const dialog = page.getByRole('dialog', { name: '多窗口操作指引' });
  const requests = page.getByTestId('event-feed').locator('[data-phase="request"]');
  const action = (name: string) => page.getByRole('button', { name, exact: true }).press('Enter');
  const show = async (step: string) => {
    await help.press('Enter');
    await expect(dialog.locator('[aria-current="step"]')).toHaveAccessibleName('定位到' + step);
  };
  await show('登录');
  await page.screenshot({ path: 'dist/reports/' + prefix + 'operation-guide.png' });
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: '定位到登录' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(help).toBeFocused();
  await expect(requests).toHaveCount(0);
  await action('离线登录');
  await expect(page.getByText('登录成功', { exact: true })).toBeVisible();
  await show('选择摄像头');
  await action('定位到选择摄像头');
  await expect(page.locator('#device-directory')).toBeFocused();
  await expect(requests).toHaveCount(1);
  await action('查询摄像头');
  await page
    .getByTestId('camera-list')
    .getByRole('button', { name: /园区大道/ })
    .press('Enter');
  await show('开始监控');
  await action('定位到开始监控');
  await expect(page.locator('#operation')).toBeFocused();
  await expect(page.getByLabel('目标号码')).toHaveValue('8801002');
  await expect(requests).toHaveCount(2);
  await action('开始监控');
  await expect(page.getByTestId('monitor-stage')).toContainText(/首绘 \d+ ms/);
  const canvas = await page.locator('canvas').elementHandle();
  await action('编辑 JSON');
  const draft = page.getByLabel('接口参数 JSON');
  await draft.fill('{"to":"00025"}');
  for (const [task, id] of [
    ['查看或释放画面', 'monitor-wall'],
    ['查回执和事件', 'debug-log'],
    ['找接口', 'device-directory'],
  ]) {
    await show('查看或释放画面');
    await action('定位到' + task);
    await expect(page.locator('#' + id)).toBeFocused();
    await expect(draft).toHaveValue('{"to":"00025"}');
    expect(await canvas.evaluate((node) => node.isConnected)).toBe(true);
    await expect(requests).toHaveCount(3);
  }
  await expect(page.getByTestId('api-list')).toBeVisible();
  await action('释放窗口 1');
  await expect(page.locator('canvas')).toHaveCount(0);
});

/** 窄屏和旧入口分开核对。独立 UMP 只提供切换链接，不能让旧插件或原版页面接入离线指引。 */
test('操作指引在小屏可用，点呼或会议切换窗口后仍能回到原通话', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const help = page.getByRole('button', { name: '操作指引', exact: true });
  for (const entry of [ump, sdk + '?mode=window', sdk + '?mode=wssflow']) {
    await page.goto(entry);
    await expect(page.getByRole('button', { name: '离线登录' })).toBeEnabled();
    await expect(help).toHaveCount(0);
    await expect(page.getByRole('list', { name: '手动监控步骤' })).toHaveCount(0);
    if (entry === ump) {
      const link = page.getByRole('link', { name: /多窗口 SDK/ });
      await expect(link).toHaveAttribute('href', '../../sdk/multi/index.html');
      await expect(link).toHaveAttribute('target', '_blank');
    }
  }
  await page.goto(sdk);
  await page.getByRole('button', { name: '离线登录', exact: true }).click();
  await expect(page.getByText('登录成功', { exact: true })).toBeVisible();
  const dialog = page.getByRole('dialog');
  const choose = async (task: string) => {
    await help.click();
    const button = dialog.getByRole('button', { name: '定位到' + task, exact: true });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await button.click();
    await expect(page.locator('#operation')).toBeFocused();
  };
  const requests = page.getByTestId('event-feed').locator('[data-phase="request"]');
  let count = 1;
  for (const [name, start, stop] of [
    ['视频电话', '发起点呼', '挂断点呼'],
    ['视频会议', '加入会议', '离开会议'],
  ] as const) {
    await choose(name);
    const slot = page.getByLabel('播放窗口');
    await slot.selectOption('15');
    await expect(requests).toHaveCount(count);
    await page.getByRole('button', { name: start, exact: true }).click();
    await slot.selectOption('1');
    await choose(name);
    await expect(slot).toHaveValue('15');
    await expect(requests).toHaveCount(++count);
    await page.getByRole('button', { name: stop, exact: true }).click();
    await expect(page.getByTestId('monitor-stage')).toContainText('已释放');
    await expect(requests).toHaveCount(++count);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

/** 从旧 Demo 的默认鉴权开始，实际点过登录、查询、播放、查看当前调用及挂断。每个阶段单独验收。 */
test('旧版菜单手动登录、摄像头查询、监控和输出定位可仅用键盘完成', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('link', { name: '进入多窗口 SDK', exact: true }).press('Enter');
  const menu = page.getByTestId('api-list');
  const result = page.getByTestId('response');
  const feed = page.getByTestId('event-feed');
  const invoke = (name: string) => page.getByRole('button', { name, exact: true }).press('Enter');
  await expect(page.getByRole('button', { name: '鉴权', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('api-auth.unifiedLogin#1')).toHaveAttribute('aria-pressed', 'true');
  await expect(menu.locator('[aria-expanded]')).toHaveCount(10);
  const path = page.getByRole('list', { name: '手动监控步骤' });
  const current = path.locator('[aria-current="step"]');
  await expect(path.getByRole('listitem')).toHaveCount(4);
  await expect(current).toContainText('登录');
  await expect(page.getByRole('button', { name: '离线登录', exact: true })).toBeEnabled();
  await expect(page.locator('#monitor-wall')).toBeHidden();
  await expect(feed.getByRole('button')).toHaveCount(0);
  await page.screenshot({ path: 'dist/reports/' + prefix + 'manual-login.png' });
  await invoke('展开全部');
  await expect(menu.locator('[data-testid^="api-"]')).toHaveCount(209);
  await invoke('收起全部');
  await expect(menu.locator('[data-testid^="api-"]')).toHaveCount(0);
  await invoke('鉴权');
  await page.getByLabel('模拟账号').fill('001234');
  await invoke('重置');
  await expect(page.getByLabel('模拟账号')).toHaveValue('8800001');
  await page.getByLabel('模拟账号').press('Enter');
  await expect(result).toContainText('"rsp": "0"');
  await expect(feed.locator('[data-phase="request"]')).toHaveCount(1);
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(current).toContainText('查询摄像头');
  // 登录和查询会卸载原按钮，使用真实的后续按键验证焦点交接，不能靠定位器自动聚焦来掩盖丢焦。
  await expect(page.getByRole('button', { name: '查询摄像头' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('camera-list').getByRole('button')).toHaveCount(5);
  await expect(result).toContainText('东门入口');
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(current).toContainText('选择设备');
  await page.screenshot({ path: 'dist/reports/' + prefix + 'manual-query.png' });
  // “查看设备”仅定位。用 Tab、Enter 导航验证真实焦点顺序，不靠测试框架直接选中第二台。
  await expect(page.getByRole('button', { name: '查看设备' })).toBeFocused();
  await page.keyboard.press('Enter');
  const cameras = page.getByTestId('camera-list');
  await expect(cameras.getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(cameras.getByRole('button', { name: /园区大道/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('目标号码')).toBeFocused();
  await expect(page.getByLabel('目标号码')).toHaveValue('8801002');
  await expect(feed.locator('[data-phase="request"]')).toHaveCount(2);
  await expect(current).toContainText('开始监控');
  const progress = page.getByRole('status', { name: '播放进度' });
  await expect(progress).toContainText('园区大道 → 窗口 1');
  await page.getByLabel('播放窗口').selectOption('1');
  await expect(progress).toContainText('园区大道 → 窗口 2');
  await invoke('开始监控');
  await expect(path).toHaveCount(0);
  await expect(page.getByTestId('window-1').getByTestId('draw-stats')).toContainText('fps');
  await expect(feed).toContainText('OnCallConnect');
  await expect(progress).toContainText('园区大道 · 窗口 2 已绘制首帧');
  await invoke('定位画面');
  await expect(page.getByRole('button', { name: '选择窗口 2', exact: true })).toBeFocused();
  await expect(feed.locator('[data-phase="request"]')).toHaveCount(3);
  await page.screenshot({ path: 'dist/reports/' + prefix + 'manual-playing.png' });
  await invoke('输出');
  await expect(result.locator('pre')).toContainText('"rsp": "0"');
  await expect(result.locator('pre')).not.toContainText('videoNotify');
  await invoke('查看记录');
  await expect(page.locator('#debug-log')).toBeFocused();
  await expect(feed.getByRole('button')).toHaveCount(4);
  await expect(feed).not.toContainText('auth.unifiedLogin');
  await expect(feed).toContainText('OnCallConnect');
  await invoke('显示全部记录');
  await expect(feed).toContainText('auth.unifiedLogin');
  // 再次只看当前操作后直接停止，新的请求应解除筛选，不依赖手动点“显示全部记录”。
  await invoke('查看记录');
  await invoke('停止监控');
  await expect(feed).toContainText('auth.unifiedLogin');
  await expect(feed).toContainText('video.release');
  await expect(page.getByTestId('window-1')).toContainText('已释放');
  await expect(progress).toContainText('窗口 2 已释放');
  await expect(page.locator('canvas')).toHaveCount(0);
  await invoke('接口目录');
  await page.getByLabel('目录搜索').fill('统一登出');
  await page.getByTestId('api-auth.unifiedLogout#1').press('Enter');
  await expect(page.getByText('已登录', { exact: true })).toBeVisible();
  await invoke('确认登出');
  await expect(page.getByText('未登录', { exact: true })).toBeVisible();
  await expect(result).toContainText('"rsp": "0"');
});

/** 搜索和打开分组都不能发送业务，直接从中文菜单进入仍保留旧调用签名和重名样例的独立结果。 */
test('中文目录分组定位、分页查询、同名样例草稿和输出互不覆盖', async ({ page }) => {
  await page.goto(sdk);
  const field = page.getByLabel('目录搜索');
  const entry = (id: string) => page.getByTestId('api-' + id);
  const json = page.getByLabel('接口参数 JSON');
  const output = page.getByTestId('response');
  const send = page.getByRole('button', { name: '发送', exact: true });
  await page.getByRole('button', { name: '离线登录', exact: true }).click();
  await expect(page.getByText('登录成功', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '群组业务', exact: true }).click();
  await entry('query.queryDynamicGroup#1').click();
  await expect(page.getByRole('region', { name: '接口参数' })).toContainText(
    'cloudICP.dispatch.query.queryDynamicGroup',
  );
  await field.fill('查询摄像头（分页）');
  await entry('query.queryCamerasV1#1').click();
  await expect(page.getByTestId('event-feed').locator('[data-phase="request"]')).toHaveCount(1);
  await expect(output).toContainText('暂无回执');
  await send.click();
  await expect(output).toContainText('离线样例');
  await page.getByRole('button', { name: '查看设备' }).click();
  await expect(page.getByTestId('camera-list').getByRole('button').first()).toBeVisible();
  await page.getByRole('button', { name: '接口目录' }).click();
  // 切回旧版查询前，本次只发送过分页方法，界面不能复用它的返回数量或回执。
  await field.fill('查询摄像头（旧版）');
  await entry('query.queryCameras#1').click();
  await expect(output).toContainText('暂无回执');
  await expect(page.getByRole('button', { name: '查看设备' })).toHaveCount(0);
  await expect(page.getByRole('list', { name: '手动监控步骤' }).locator('[aria-current]')).toContainText('查询摄像头');
  await field.fill('离开视频会议');
  await entry('conf.exitVideoConf#1').click();
  await json.fill('{"cid":"0007"}');
  await send.click();
  await expect(output).toContainText('已收到回执');
  await entry('conf.exitVideoConf#2').click();
  await expect(output).toContainText('暂无回执');
  await expect(json).not.toHaveValue('{"cid":"0007"}');
  await json.fill('{"cid":"0008"}');
  await entry('conf.exitVideoConf#1').click();
  await expect(json).toHaveValue('{"cid":"0007"}');
  await expect(output).toContainText('已收到回执');
  await page.getByRole('button', { name: '清空', exact: true }).click();
  await expect(output).toContainText('暂无回执');
  await expect(json).toHaveValue('{"cid":"0007"}');
});

/** 认证草稿只存在于当前表单。前端输入错误不进请求日志，模拟拒绝和重试成功分别保留一条回执。 */
test('离线鉴权拒绝口令、切换时丢弃输入、失败后可重置重试', async ({ page }) => {
  await page.goto(sdk);
  const json = page.getByLabel('接口参数 JSON');
  const submit = page.getByRole('button', { name: '离线登录', exact: true });
  const result = page.getByTestId('response');
  const feed = page.getByTestId('event-feed');
  await page.getByRole('button', { name: '编辑 JSON' }).click();
  await json.fill('{"user":"001099","password":"mock-only"}');
  await submit.click();
  await expect(page.locator('#operation')).toContainText('离线登录无需密码');
  await expect(page.getByRole('list', { name: '手动监控步骤' }).locator('[aria-current]')).toContainText('登录');
  await expect(feed.getByRole('button')).toHaveCount(0);
  await page.getByRole('button', { name: '监控', exact: true }).click();
  await page.getByRole('button', { name: '去登录', exact: true }).click();
  await expect(page.getByLabel('模拟账号')).toHaveValue('8800001');
  await page.getByRole('button', { name: '编辑 JSON' }).click();
  await expect(json).not.toHaveValue(/mock-only|001099/);
  await page.getByLabel('回放情景').click();
  await page.getByText('失败回执', { exact: true }).last().click();
  await submit.click();
  await expect(result).toContainText('调用失败');
  await expect(page.getByText('未登录', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await submit.click();
  await expect(result).toContainText('已收到回执');
  await expect(page.getByRole('button', { name: '查询摄像头' })).toBeEnabled();
  await expect(feed.locator('[data-phase="callback"]')).toHaveCount(2);
  await expect(feed).not.toContainText('mock-only');
  await expect(page.locator('canvas')).toHaveCount(0);
});

/** 小屏从头进入即可操作登录。目录跳转必须等当前表单切换完成，不能落到已移除的旧控件上。 */
test('窄屏首屏登录、查询后定位设备、选择后回到参数，操作不会自动开流', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(sdk);
  const login = page.getByRole('button', { name: '离线登录', exact: true });
  await expect(login).toBeEnabled();
  for (const [width, height] of [
    [320, 568],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(login).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('list', { name: '手动监控步骤' })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 320) await page.screenshot({ path: 'dist/reports/' + prefix + 'manual-320.png' });
  }
  await page.screenshot({ path: 'dist/reports/' + prefix + 'manual-mobile.png' });
  await login.click();
  await page.getByRole('button', { name: '查询摄像头' }).click();
  const directory = page.locator('#device-directory');
  const camera = directory.getByRole('button', { name: /园区大道/ });
  await expect(directory).toBeFocused();
  await expect(camera).toBeInViewport({ ratio: 1 });
  await camera.click();
  await expect(page.locator('#operation')).toBeFocused();
  await expect(page.getByLabel('目标号码')).toHaveValue('8801002');
  await expect(page.getByRole('button', { name: '开始监控' })).toBeInViewport({ ratio: 1 });
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page.getByTestId('event-feed').locator('[data-phase="request"]')).toHaveCount(2);
  // 小屏定位到已选格后，吸顶栏不得遮住目标，且不会重复拨号。释放后定位按钮必须消失。
  await page.getByRole('button', { name: '开始监控' }).click();
  await expect(page.getByRole('status', { name: '播放进度' })).toContainText('已绘制首帧');
  const locate = page.getByRole('button', { name: '定位画面' });
  await locate.click();
  const windowButton = page.getByRole('button', { name: '选择窗口 1', exact: true });
  await expect(windowButton).toBeFocused();
  await expect(windowButton).toBeInViewport({ ratio: 1 });
  expect((await windowButton.boundingBox())!.y).toBeGreaterThanOrEqual(44);
  await expect(page.getByTestId('event-feed').locator('[data-phase="request"]')).toHaveCount(3);
  await page.getByRole('button', { name: '释放窗口 1', exact: true }).click();
  await expect(locate).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(0);
});

/** 用户直接从上方快捷入口操作时，结束动作和播放器的 × 必须走同一个释放服务。 */
test('视频电话和会议有独立结束按钮，切换时保留号码且不自动呼叫', async ({ page }) => {
  await page.goto(sdk);
  await page.getByRole('button', { name: '离线登录', exact: true }).click();
  const nav = page.getByRole('navigation', { name: '常用业务' });
  const select = (name: string) => nav.getByRole('button', { name, exact: true }).click();
  await select('视频电话');
  await page.getByLabel('目标号码').fill('001111');
  await select('视频会议');
  await page.getByLabel('会议号码').fill('002222');
  const feed = page.getByTestId('event-feed');
  await expect(feed.locator('[data-phase="request"]')).toHaveCount(1);
  for (const [tab, field, value, start, stop, method] of [
    ['视频电话', '目标号码', '001111', '发起点呼', '挂断点呼', 'video.release'],
    ['视频会议', '会议号码', '002222', '加入会议', '离开会议', 'conf.exitVideoConf'],
  ] as const) {
    await select(tab);
    await expect(page.getByLabel(field)).toHaveValue(value);
    await page.getByRole('button', { name: start, exact: true }).click();
    // 自行选到其他空格后可以直接找回原来的通话，不能误发第二次点呼或入会。
    await page.getByLabel('播放窗口').selectOption('3');
    await page.getByRole('button', { name: '回到窗口 1', exact: true }).click();
    await expect(page.getByLabel('播放窗口')).toHaveValue('0');
    await expect(page.getByLabel(field)).toHaveValue(value);
    await page.getByRole('button', { name: stop, exact: true }).click();
    await expect(page.getByTestId('monitor-stage')).toContainText('已释放');
    await expect(feed.locator('[data-phase="request"]').filter({ hasText: method })).toHaveCount(1);
    await expect(feed).not.toContainText('conf.endConf');
    await expect(page.locator('canvas')).toHaveCount(0);
  }
});
