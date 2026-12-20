/** 多页入口只构建新增代码；旧运行文件保持原路径、原字节、原脚本类型。 */
import { createReadStream } from 'node:fs';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { mime, targets, verifySources } from './build/runtime.ts';

const project = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(project, 'demo');

/** 仅把清单里的相对资源映射到同源站点。开发阶段也禁止拿首页 HTML 充当缺失的 Worker。 */
function lockedAssets(): Plugin {
  return {
    name: 'icp-locked-assets',
    configureServer(server) {
      verifySources(false);
      server.middlewares.use((req, res, next) => {
        let path: string;
        try {
          path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname).slice(1);
        } catch {
          res.writeHead(400).end();
          return;
        }
        const file = targets.get(path);
        if (!file) {
          next();
          return;
        }
        res.writeHead(200, {
          'Content-Type': mime[extname(file.path)] ?? 'application/octet-stream',
          'Content-Length': file.bytes,
          'Cache-Control': 'no-store',
        });
        if (req.method === 'HEAD') res.end();
        else
          createReadStream(file.source)
            .on('error', () => res.destroy())
            .pipe(res);
      });
    },
  };
}

export default defineConfig({
  root,
  base: './',
  publicDir: false,
  appType: 'mpa',
  cacheDir: resolve(project, '.cache/vite'),
  plugins: [react(), lockedAssets()],
  resolve: { alias: { '@': resolve(project, 'src') } },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // Windows 编辑器先清空文件再写回时，紧邻的两次变更可能只触发一次通知。此时热更新会缓存空模块，
    // 后续刷新仍找不到具名导出。等正在写入的文件大小稳定后再失效缓存，不影响构建和原 SDK 资源。
    watch: { awaitWriteFinish: { stabilityThreshold: 175, pollInterval: 25 } },
    fs: { allow: [root, resolve(project, 'src'), resolve(project, 'node_modules'), resolve(project, '.cache/vite')] },
  },
  build: {
    assetsDir: 'ui',
    emptyOutDir: false,
    outDir: resolve(project, 'dist/vite-preview'),
    rolldownOptions: {
      input: [
        resolve(root, 'index.html'),
        resolve(root, 'sdk/multi/index.html'),
        resolve(root, 'ump/standalone/index.html'),
      ],
    },
  },
  worker: { format: 'es' },
});
