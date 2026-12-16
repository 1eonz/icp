/** 在真实浏览器验证本地会话、画面和原运行文件。所有用例只访问本次 localhost 站点。 */
import { test, expect, type Page } from '@playwright/test';
import { installPort, type TestWindow } from './legacy-port';

const sdk = 'sdk/multi/index.html';
const ump = 'ump/standalone/index.html';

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
  await page.screenshot({ path: 'dist/reports/home.png', fullPage: true });
  await page.getByText('运行监控演示').click();
  await expect(page.getByTestId('draw-stats')).toBeVisible();
  await expect(page.getByTestId('event-feed')).toContainText('OnCallConnect');
  await expect(page.getByTestId('event-feed')).not.toContainText('OnDialOutRinging');
  await page.getByText('园区大道').click();
  await page.getByRole('button', { name: '开始监控' }).click();
  await expect(page.getByTestId('draw-stats')).toHaveCount(2);
  // 接通仅代表信令建立。等两路都完成首绘再留下验收截图，避免只截到黑色画布。
  await expect(page.getByTestId('draw-stats')).toHaveText([/fps/, /fps/]);
  await page.screenshot({ path: 'dist/reports/workbench.png', fullPage: true });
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
  await page.getByRole('button', { name: '登出' }).click();
  await expect(page.getByText('Mock 登录')).toBeVisible();
});

test('跨标签共享、主页面移交、UMP 入口隔离', async ({ page, context }) => {
  await start(page);
  const secondary = await context.newPage();
  await secondary.goto(sdk);
  await expect(secondary.getByTestId('page-role')).toContainText('次标签页');
  await expect(secondary.getByRole('button', { name: '登出' })).toBeDisabled();
  const standalone = await context.newPage();
  await standalone.goto(ump);
  await expect(standalone.getByRole('button', { name: 'Mock 登录' })).toBeEnabled();
  await expect(standalone.getByTestId('page-role')).toContainText('主标签页');
  await page.goto('./');
  await expect(secondary.getByTestId('page-role')).toContainText('主标签页');
  await secondary.getByRole('button', { name: '登出' }).click();
  await expect(secondary.getByText('未登录', { exact: true })).toBeVisible();
});

test('目录重复样例、参数编辑、未登录拒绝和单个历史记录', async ({ page }) => {
  await page.goto(sdk);
  await page.getByRole('button', { name: '接口目录' }).click();
  await expect(page.getByTestId('api-list').getByRole('button')).toHaveCount(209);
  await page.getByLabel('目录搜索').fill('exitVideoConf');
  await expect(page.getByTestId('api-list').getByRole('button')).toHaveCount(2);
  await page.getByLabel('目录搜索').fill('queryCameras');
  await page.getByTestId('api-query.queryCameras#1').click();
  await page.getByLabel('接口参数 JSON').fill('{');
  await page.getByText('回放接口').click();
  await expect(page.getByText(/JSON 语法有误/)).toBeVisible();
  await page.getByText('恢复样例').click();
  await page.getByText('回放接口').click();
  await expect(page.getByTestId('payload')).toContainText('"-3"');
  await page.getByText('Mock 登录').click();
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
    await page.goto(path + '?runtime=original');
    await page.getByRole('button', { name: /加载原/ }).click();
    await expect(page.getByText('原脚本已就绪')).toBeVisible();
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
  });
}

test('手机布局不产生页面级横向滚动', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  await page.screenshot({ path: 'dist/reports/mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

/** 离线模式按原入口支持范围分隔。单窗口资料缺失时不把 explore_one 作为可选的多窗口功能。 */
test('插件模式可以回放原本禁用的样例，入口与标签会话互不污染', async ({ page, context }) => {
  await page.goto(sdk);
  const modes = page.getByLabel('离线回放模式');
  await expect(modes.locator('option')).toHaveText(['explore_more', 'window', 'wssflow']);
  const selectMSP = async () => {
    await page.getByRole('button', { name: '接口目录' }).click();
    await page.getByLabel('目录搜索').fill('hideVideoWindow');
    await page.getByTestId('api-device.hideVideoWindow#1').click();
  };
  await selectMSP();
  await expect(page.getByRole('button', { name: '回放接口' })).toBeDisabled();
  await modes.selectOption('window');
  await page.waitForURL('**/index.html?mode=window');
  await page.getByRole('button', { name: 'Mock 登录' }).click();
  await selectMSP();
  await page.getByRole('button', { name: '回放接口' }).click();
  await expect(page.getByTestId('event-feed')).toContainText('device.hideVideoWindow');
  const other = await context.newPage();
  await other.goto(sdk + '?mode=wssflow');
  await expect(other.getByRole('button', { name: 'Mock 登录' })).toBeEnabled();
  await other.goto(ump);
  await expect(other.getByLabel('离线回放模式').locator('option')).toHaveText(['explore_more', 'wssflow']);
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
  await page.getByRole('button', { name: '回放接口' }).click();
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
  await page.getByRole('button', { name: 'Mock 登录' }).click();
  await expect(page.getByTestId('page-role')).toContainText('主标签页 · 1 页');
  await page.getByRole('link', { name: /ICP 联调台/ }).click();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Mock 登录' })).toBeEnabled();
});

/**
 * 这里使用真正的页面 SDK、播放器和 SharedWorker，只测本地 explore_more 初始化与未登录拒绝。
 * 使用回环地址、不填账号密码，不发起设备登录或创建真实媒体通道。
 */
test('旧 SDK 实际握手、原 Worker 的 -3 拒绝和第二标签继承', async ({ page, context }) => {
  async function initialize(tab: Page) {
    await tab.goto(sdk + '?runtime=original');
    await tab.getByRole('button', { name: /加载原 SDK/ }).click();
    await tab.getByLabel('服务地址').fill('127.0.0.1');
    await tab.getByRole('button', { name: '连接 SDK' }).click();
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
  await page.getByRole('button', { name: 'Mock 登录' }).click();
  const stage = page.getByTestId('monitor-stage');
  const launch = async (name: string) => {
    await page.getByLabel('回放情景').click();
    await page.getByText(name, { exact: true }).last().click();
    await page.getByRole('button', { name: '开始监控' }).click();
  };
  await launch('失败回执');
  await expect(stage).toContainText('调用失败');
  await expect(page.getByTestId('payload')).toContainText('-40006');
  await launch('接通无首帧');
  await expect(stage).toContainText('已接通');
  await expect(stage).toContainText('首绘 —');
  await expect(page.getByTestId('draw-stats')).toHaveCount(0);
  await page.getByRole('button', { name: '释放窗口 1' }).click();
  await expect(stage).toContainText('已释放');
  await launch('接通后断流');
  await expect(stage).toContainText('已接通');
  await expect(stage).toContainText('已释放');
  await expect(page.getByTestId('draw-stats')).toHaveCount(0);
  await launch('正常回放');
  await expect(stage).toContainText(/首绘 \d+ ms/);
});

// 两种原版构造入口都走到真实的页端 dispatch，只有 Worker 对端是仿真的。绝不向网络提交登录表单。
for (const [profile, path] of [
  ['sdk', sdk],
  ['ump', ump],
] as const) {
  test(profile + ' 原版页端与离线端口，登录参数、查询、提前挂断与代次', async ({ page }) => {
    await page.addInitScript(installPort);
    await page.goto(path + '?runtime=original');
    await page.getByRole('button', { name: /加载原/ }).click();
    await page.getByLabel('服务地址').fill('127.0.0.1');
    await page.getByRole('button', { name: profile === 'sdk' ? '连接 SDK' : '确认 UMP 配置' }).click();
    await page.getByLabel('登录账号').fill('local-test-user');
    await page.getByLabel('登录密码').fill('local-test-value');
    await page.getByRole('button', { name: '登录真实环境' }).click();
    await expect(page.getByText('已登录', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '查询摄像头' }).click();
    await page.getByText('模拟入口', { exact: true }).click();
    await page.getByRole('button', { name: '开始监控' }).click();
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
  });
}
