/** 单元测试只执行纯逻辑和契约检查，真实浏览器与旧 Demo 另由 Playwright 启动。 */
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// 仅隔离测试进程的本机配置。Vitest 在 Windows 启动时会写自己的状态文件，
// 工作区缓存与依赖目录分开，避免污染用户的全局工具配置或修改只读 node_modules。
if (process.platform === 'win32')
  process.env.LOCALAPPDATA = fileURLToPath(new URL('./.cache/test-local', import.meta.url));

export default defineConfig({
  // 与 Vite 共用本工程的临时区，依赖目录保持只读也可运行。
  cacheDir: '.cache/vitest',
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
