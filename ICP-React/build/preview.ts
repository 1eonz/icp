/**
 * 只监听回环地址的静态站点。ICP_BASE 可设成 /icp-demo/ 复测子目录，
 * 所有不存在的资源都给出 404，避免返回一个看似请求成功的 HTML。
 */
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname } from 'node:path';
import { workerInitialMiB, workerOption } from './wasm-pair.ts';
import { mime, output, resolveStatic } from './runtime.ts';

/** 命令行和浏览器测试共用同一静态服务。测试在自身进程中持有 server，结束时可以精确关闭。 */
export function createPreview(base: string, candidates?: ReadonlyMap<string, Buffer>) {
  if (!/^\/(?:[\w-]+\/)*$/.test(base)) throw new Error('部署前缀应类似 /icp-demo/');
  return createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const path = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
      if (!path.startsWith(base) || !['GET', 'HEAD'].includes(req.method || '')) throw new Error();
      // 只有显式启动隔离预览才传入通过独立校验的候选。其余 GET、HEAD、子路径和 MIME 行为不变。
      const relative = path.slice(base.length) + (path.endsWith('/') ? 'index.html' : '');
      const candidate = candidates?.get(relative);
      if (candidate) {
        res.writeHead(200, { 'Content-Type': mime[extname(relative)]!, 'Content-Length': candidate.length });
        res.end(req.method === 'HEAD' ? undefined : candidate);
        return;
      }
      const file = resolveStatic(output, relative);
      const info = statSync(file);
      if (!info.isFile()) throw new Error();
      res.writeHead(200, {
        'Content-Type': mime[extname(file)] || 'application/octet-stream',
        'Content-Length': info.size,
      });
      if (req.method === 'HEAD') res.end();
      else
        createReadStream(file)
          .on('error', () => res.destroy())
          .pipe(res);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
}

// 作为模块被测试工具导入时不监听默认端口，避免和用户的调试页面相互干扰。
if (import.meta.main) {
  const bridge = process.argv.includes('--bridge');
  const previewMedia = bridge || process.argv.includes('--media');
  const aligned = process.argv.includes('--aligned');
  const transfer = process.argv.includes('--transfer');
  const capture = process.argv.includes('--capture');
  if ((transfer || capture) && !bridge) throw new Error('--transfer、--capture 仅用于 preview:bridge');
  // 使用独立来源分开共享线程与缓存。转移、采集保护及两者并用的默认端口依次为 4176、4177、4178。
  const wasm = workerOption(process.argv.slice(2), bridge);
  // 每组分配不同的同源范围。新 RTP 组与单改内存的 64 组也必须分开，避免共享旧缓存或线程。
  const offset = { original: 0, '512': 20, '64': 40, rtp: 60 }[wasm ?? 'original'];
  const mediaPort = bridge ? 4175 + Number(transfer) + 2 * Number(capture) + offset : 4174;
  // 校时预览在对应默认端口上增加 10，便于同时打开两个完全隔离的页面对照。
  const port = Number(process.env.ICP_PORT || (previewMedia ? mediaPort : 4173) + (aligned ? 10 : 0));
  const base = process.env.ICP_BASE || '/';
  const candidates = previewMedia
    ? await (await import('./media-candidate.ts')).mediaCandidate({ bridge, transfer, capture, wasm })
    : undefined;
  const overrides = aligned ? (await import('./monitor-clock.ts')).alignedMonitor(candidates) : candidates;
  const name =
    (previewMedia ? 'ICP 免插件隔离候选' : 'ICP 联调台') +
    (transfer ? '（解码输出转移）' : '') +
    (capture ? '（采集保护）' : '') +
    (wasm === 'rtp' ? '（RTP 组帧缓存）' : '') +
    (wasm && wasm !== 'original' ? '（解码 Worker 初始 ' + workerInitialMiB(wasm) + ' MiB）' : '') +
    (aligned ? '（合成源校时）' : '');
  createPreview(base, overrides).listen(port, '127.0.0.1', () =>
    console.log(name + ' http://127.0.0.1:' + port + base),
  );
}
