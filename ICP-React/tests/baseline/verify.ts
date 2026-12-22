/**
 * 独立验证这次补齐的多窗口分散源码和 install 播放器。正常开发、构建及锁定站点都不依赖旧树。
 * 在 ICP-React 下运行 node tests/baseline/verify.ts [--firefox]，不执行旧打包脚本或联调真实服务器。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkMedia } from './media.ts';
import { checkCallbacks, checkDecode } from './messages.ts';
import { prepareSdkRuntime } from '../../build/sdk-runtime.ts';
import { integratedPageCodec } from '../../build/camera-pair.ts';

const root = new URL('../../../eSDK_JS/', import.meta.url);
const plugin = 'JS_SDK/NoPlugin/';
const lib = 'WEB_PLAYER/jssdk_media_wasm-player/lib/';
const install = plugin + 'install/';
const origin = 'http://127.0.0.1:46139';

/** 只提供本次指定的几个脚本。浏览器的全部请求在内存中应答，避免读取正在运行的 Demo。 */
function source(name: string) {
  return readFileSync(new URL(name, root), 'utf8');
}

// 显式选择第一阶段时核验仓库内页端运行件，不允许把同名 RTP Worker 二进制用于页端对照。
const integrated = process.argv.includes('--integrated') ? await prepareSdkRuntime({ integrated: true }) : undefined;
const prefix = 'sdk/multi/js/';
const player = integrated ? integrated.get(prefix + 'msp-plugin.js')!.toString() : source(install + 'msp-plugin.js');
if (integrated) {
  // 组合按原始字节编译，不能让浏览器以整条 Base64 为脚本 URL 再次拉取。
  const inline = player.match(/["'](AGFzbQ[A-Za-z0-9+/=]+)["']/)?.[1];
  assert.ok(inline && Buffer.from(inline, 'base64').equals(integratedPageCodec().binary));
  assert.ok(!player.includes('data:application/wasm;base64,AGFzbQ'));
} else {
  const inline = player.match(/data:application\/wasm;base64,([A-Za-z0-9+/=]+)/)?.[1];
  assert.ok(inline && Buffer.from(inline, 'base64').equals(readFileSync(new URL(lib + 'wasm/sdk.wasm', root))));
  assert.ok(source(lib + 'wasm/sdk.js').includes('return/^data:/.test(filename)'));
}
assert.ok(player.includes('__MSP_GLRenderer') && player.includes('maxDelay'));

const files = new Map([
  ['/player.js', player],
  // 仅读取 build_ump.bat 的页面拼接顺序。使用真实的回调表和枚举，同时检查脚本全局命名是否冲突。
  [
    '/page.js',
    integrated
      ? integrated.get(prefix + 'huaweiSDK/ICPSDK_ALL.js')!.toString()
      : [
          'JS_SDK/JSSDK_interface/ICPSDK_ALL.js',
          'JS_SDK/JSSDK_interface/ICPSDK_Noplugin_Util.js',
          plugin + 'ICPSDK_Dispatch_NoPlugin.js',
          'JS_SDK/ICPSDK_Common.js',
        ]
          .map(source)
          .join(''),
  ],
  [
    '/video.play.worker.js',
    integrated
      ? integrated.get(prefix + 'worker/video.play.worker.js')!.toString()
      : source(install + 'worker/video.play.worker.js'),
  ],
  // 只替换解码依赖，使软解、硬解偏好和初始化失败可重现。Worker 消息分发仍执行原文件。
  [
    '/wasm/sdk.js',
    `
    // 与页端观察同一消息通道，显式记录线程向 WASM 传入的解码方式。标志仅存在于本测试替身。
    export default async () => ({
      addFunction() { return 1; },
      _InitDecoder(native) { postMessage({ testInit: true, native }); },
      _SetWasmLogFlag() { postMessage({ testEnd: true }); }
    });
    `,
  ],
  [
    '/webcodecs.js',
    `
    // 由本地测试 URL 指定加速偏好。失败时不得把未完成初始化的默认值误报为软解。
    export default class Decoder {
      constructor(config) { this.config = config; }
      async init() {
        if (location.search === '?failed') throw Error('synthetic failure');
        this.software = location.search === '?software';
        // 让真实的 1 秒看门狗触发两次降级；恢复场景只由状态回调上报一次软解偏好。
        this.circuitBroken = location.search === '?degrade';
        if (location.search === '?recovered') setTimeout(() => {
          this.software = true;
          this.config.onStatusChange({status:'recovered',message:'local'});
          postMessage({testRecovered:true});
        }, 0);
      }
      async degradeToSoftware() { this.software = true; return true; }
      getDecodeType() { return this.software ? 'prefer-software' : 'prefer-hardware'; }
      close() {}
    }
  `,
  ],
]);
const useFirefox = process.argv.includes('--firefox');
// 和主工程共用本地浏览器缓存，导入 Playwright 时就会读取此路径。
const cache = fileURLToPath(new URL('../../.cache/browsers', import.meta.url));
if (useFirefox && !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(cache))
  process.env.PLAYWRIGHT_BROWSERS_PATH = cache;
const { chromium, firefox } = await import('@playwright/test');
const browser = useFirefox ? await firefox.launch() : await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 720 }, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message.slice(0, 200)));
  page.on('console', (message) => {
    // 使用合成哨兵检查新分支是否输出登录参数，不记录任何实际上下文。
    if (message.text().includes('private-synthetic')) errors.push('登录字段出现在控制台');
  });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
    const body = files.get(url.pathname);
    if (!body) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', body });
  });
  await page.goto(origin);
  await page.addScriptTag({ url: '/page.js' });
  assert.deepEqual(errors, []);
  await checkDecode(page, !!integrated);
  await checkCallbacks(page);
  await checkMedia(page, !!integrated);
  assert.deepEqual(errors, []);
  console.log(
    useFirefox ? 'Firefox' : 'Chrome',
    browser.version(),
    integrated ? '阶段一源码组合验证通过' : '旧源码与 install 播放器验证通过',
  );
} finally {
  await browser.close();
}
