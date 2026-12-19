/**
 * 无 React、无 Demo 的本地上级页面。验证经典脚本、ESM、资源及原页端握手。
 * SharedWorker 使用本地端口对端，不包含登录凭据、不申请设备、不启动远端连接。
 */
import { expect, test } from '@playwright/test';
import { sha256 } from '../../build/runtime';
import { installPort, type TestWindow } from './legacy-port';

/** 原目录结构和 MIME 保持可用。每一份 GET 结果都与服务启动前重算的摘要比对，拒绝预览回填。 */
test('@media-sdk 独立清单可加载，调试工具与其它组合均不可访问', async ({ request }) => {
  const expected: Record<string, string> = JSON.parse(process.env.ICP_TEST_FILES!);
  expect(Object.keys(expected)).toHaveLength(37);
  for (const [name, hash] of Object.entries(expected)) {
    const response = await request.get(name + '?version=probe');
    expect(response.status(), name).toBe(200);
    expect(sha256(await response.body()), name).toBe(hash);
    if (name.endsWith('.js')) expect(response.headers()['content-type']).toContain('javascript');
    if (name.endsWith('.wasm')) expect(response.headers()['content-type']).toBe('application/wasm');
    await response.dispose();
  }
  for (const name of [
    'index.html',
    'sdk.json',
    'sdk/multi/index.html',
    'sdk/multi/mock-monitor.html',
    'mock/voice.json',
    'ump/standalone/js/msp-plugin.js',
  ])
    expect((await request.get(name)).status()).toBe(404);
});

/** 保留原上级引入顺序、相对脚本和构造器。只有测试宿主 HTML 来自路由，JS 与 WASM 均来自独立产物。 */
test('@media-sdk 第三方空白宿主按原相对路径握手并加载免插件播放器', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.context().route('**/*', (route) => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    errors.push('站外请求');
    return route.abort();
  });
  await page.context().routeWebSocket('**/*', (ws) => {
    errors.push('非预期连接');
    ws.close();
  });
  await page.addInitScript(installPort);
  await page.route('**/sdk/multi/host.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><body><div id="playerDiv1"></div></body></html>',
    }),
  );
  await page.goto('sdk/multi/host.html');
  for (const script of [
    'OpenSource/jquery.min.js',
    'amrnb.min.js',
    'yuv-render/msp-yuv-player.umd.js',
    'yuv-render/demo.js',
    'strings_zh.properties.js',
    'strings_en.properties.js',
    'huaweiSDK/ICPSDK_ALL.js',
  ])
    await page.addScriptTag({ url: new URL('js/' + script, page.url()).href });
  const result = await page.evaluate(async () => {
    const host = window as unknown as TestWindow & {
      ICPSDK: new (options: object) => { dispatch: { video: { monitorVideo: unknown; release: unknown } } };
      ready?: string;
    };
    const media = await import(new URL('js/msp-plugin.js', document.baseURI).href);
    Object.assign(host, {
      Config: { i18n: { common: { label: { user: '用户', usernotlogined: '尚未登录' } } } },
      MspPlayer: media.MspPlayer,
      VideoCapture: media.VideoCapture,
      MSP_GLOBAL_WASM_INSTANCE: await media.loadWasm(),
    });
    const sdk = new host.ICPSDK({
      mode: 'explore_more',
      serverAddress: '127.0.0.1',
      serverDomain: '',
      serverHttpPort: '8443',
      serverWSPort: '8443',
      mediaType: '2',
      ssl_enable: true,
      ringFlag: '0',
      debugMode: 'false',
      isDemo: false,
      isOpenEventHandle: false,
      demo_wssflow_enable: true,
      videoConfLocalWindow: true,
      sdkStatusNotify: (data: { status: string }) => {
        host.ready = String(data.status);
      },
    });
    return [
      typeof sdk.dispatch.video.monitorVideo,
      typeof sdk.dispatch.video.release,
      typeof media.MspPlayer,
      typeof media.VideoCapture,
      Boolean(await media.loadWasm()),
      'React' in window,
    ];
  });
  expect(result).toEqual(['function', 'function', 'function', 'function', true, false]);
  await expect.poll(() => page.evaluate(() => (window as unknown as { ready?: string }).ready)).toBe('0');
  const ops = await page.evaluate(() => (window as unknown as TestWindow).wireRecords.map((row) => row.op));
  expect(ops.slice(0, 2)).toEqual([1, 2]);
  expect(ops).not.toContain(101);
  expect(errors).toEqual([]);
});
