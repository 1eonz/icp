/** 使用本机 Chrome 无头模式访问构建结果。以子路径作为默认值，同时验证绝对、相对资源的位置。 */
import { defineConfig } from '@playwright/test';
const port = process.env.ICP_PORT || '46132';
const dev = process.env.ICP_DEV === '1';
const firefox = process.env.ICP_BROWSER === 'firefox';
// 开发服务器使用 Vite 根路径。预览站点刻意使用子目录，防止绝对资源地址误通过测试。
const base = process.env.ICP_BASE || (dev ? '/' : '/icp-demo/');
if (!/^\d{1,5}$/.test(port) || Number(port) > 65535 || !/^\/(?:[\w-]+\/)*$/.test(base))
  throw new Error('测试地址参数不合法');
const baseURL = 'http://127.0.0.1:' + port + base;
export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './dist/reports/playwright',
  timeout: 45000,
  expect: { timeout: 9000 },
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL,
    browserName: firefox ? 'firefox' : 'chromium',
    channel: firefox ? undefined : process.env.ICP_BROWSER || 'chrome',
    headless: true,
    viewport: { width: 1440, height: 920 },
    locale: 'zh-CN',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
