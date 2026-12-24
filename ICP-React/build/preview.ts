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
export function createPreview(base: string, candidates?: ReadonlyMap<string, Buffer>, runtimeOnly = false) {
  if (!/^\/(?:[\w-]+\/)*$/.test(base)) throw new Error('部署前缀应类似 /icp-demo/');
  return createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const path = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
      if (!path.startsWith(base) || !['GET', 'HEAD'].includes(req.method || '')) throw new Error();
      // 只有显式启动隔离预览才传入通过独立校验的候选。其余 GET、HEAD、子路径和 MIME 行为不变。
      const relative = path.slice(base.length) + (path.endsWith('/') ? 'index.html' : '');
      // 录制页及所有专用 Worker 仅允许同源读取，绝不向媒体服务器发起连接或回退到 Demo 的旧脚本。
      if (relative.startsWith('sdk/recording/')) {
        if (!candidates?.has(relative)) throw new Error();
        res.setHeader('Content-Security-Policy', "connect-src 'self'; form-action 'none'; frame-ancestors 'none'");
      }
      const candidate = candidates?.get(relative);
      if (candidate) {
        res.writeHead(200, { 'Content-Type': mime[extname(relative)]!, 'Content-Length': candidate.length });
        res.end(req.method === 'HEAD' ? undefined : candidate);
        return;
      }
      // 独立 SDK 冒烟只能看到清单中的运行文件，禁止 Demo 的资源意外补齐遗漏文件。
      if (runtimeOnly) throw new Error('未登记的 SDK 路径');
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
if (import.meta.main && process.argv.includes('--recording')) {
  // 独立回放站只装配已校验的多窗口组合和录制页，不依赖 Demo 构建或 UMP，任何其它路径均拒绝回退。
  if (process.argv.length !== 3) throw new Error('独立回放不接受其它预览开关');
  const base = process.env.ICP_BASE || '/';
  const port = Number(process.env.ICP_PORT || 4518);
  const files = await (await import('./preview-resources.ts')).previewResources('recording');
  const server = createPreview(base, files, true);
  server.listen(port, '127.0.0.1', () => {
    const address = server.address();
    if (address && typeof address === 'object')
      console.log('ICP 独立录制回放 http://127.0.0.1:' + address.port + base + 'sdk/recording/');
  });
} else if (import.meta.main) {
  // 诊断构建只承载无声的自动化输入。预览误传该参数时明确中止，不能返回未开启实验的普通站点。
  if (process.argv.includes('--weak-pace')) throw new Error('弱音速率实验仅供本地 test:bridge 静音对照');
  const integrated = process.argv.includes('--integrated');
  if (integrated && process.argv.slice(2).some((option) => option !== '--integrated'))
    throw new Error('源码组合只能整套预览，不与旧版实验开关混用');
  const bridge = process.argv.includes('--bridge');
  const previewMedia = bridge || process.argv.includes('--media');
  const aligned = process.argv.includes('--aligned');
  const transfer = process.argv.includes('--transfer');
  const capture = process.argv.includes('--capture');
  const surface = process.argv.includes('--surface');
  const speech = process.argv.includes('--speech');
  const flow = process.argv.includes('--flow');
  if ((transfer || capture || surface || speech || flow) && !bridge)
    throw new Error('--transfer、--capture、--surface、--speech、--flow 仅用于 preview:bridge');
  // 使用独立来源分开共享线程与缓存。转移、采集保护及两者并用的默认端口依次为 4176、4177、4178。
  const wasm = workerOption(process.argv.slice(2), bridge);
  // 每组分配不同的同源范围。新 RTP 组与单改内存的 64 组也必须分开，避免共享旧缓存或线程。
  const offset = { original: 0, '512': 20, '64': 40, rtp: 60 }[wasm ?? 'original'];
  // 三个可选分支各自隔离源与缓存，组合时另用一组端口，校时仍保留十位偏移。
  const playerOffset = 20 * Number(surface) + 40 * Number(speech) + 80 * Number(flow);
  const mediaPort = bridge ? 4175 + Number(transfer) + 2 * Number(capture) + offset + playerOffset : 4174;
  // 校时预览在对应默认端口上增加 10，便于同时打开两个完全隔离的页面对照。
  // 与原版、历史实验使用不同的源，避免同名 SharedWorker 被其它预览复用。
  const port = Number(
    process.env.ICP_PORT || (integrated ? 4517 : (previewMedia ? mediaPort : 4173) + (aligned ? 10 : 0)),
  );
  const base = process.env.ICP_BASE || '/';
  if (integrated) {
    (await import('./inventory.ts')).verifyDemoReceipt(output);
    (await import('./runtime.ts')).verifyOutput();
  }
  const recordingSdk = integrated
    ? await (await import('./sdk-runtime.ts')).verifiedSdkSnapshot({ integrated: true })
    : undefined;
  const candidates = recordingSdk
    ? recordingSdk.resources
    : previewMedia
      ? await (
          await import('./media-candidate.ts')
        ).mediaCandidate({ bridge, transfer, capture, wasm, surface, speech, flow })
      : undefined;
  // 只给本次组合预览加入口。普通预览、开发站和旧上级打开的正式路径保持原样。
  let overrides = candidates;
  if (recordingSdk) overrides = await (await import('./recording-preview.ts')).withRecordingPage(recordingSdk);
  else if (aligned) overrides = (await import('./monitor-clock.ts')).alignedMonitor(candidates);
  const name =
    (integrated ? 'ICP 第一阶段组合联调台' : previewMedia ? 'ICP 免插件隔离候选' : 'ICP 联调台') +
    (transfer ? '（解码输出转移）' : '') +
    (capture ? '（采集保护）' : '') +
    (surface ? '（缩放复用）' : '') +
    (speech ? '（语音追赶）' : '') +
    (flow ? '（待绘更新与软件帧限流）' : '') +
    (wasm === 'rtp' ? '（RTP 组帧缓存）' : '') +
    (wasm && wasm !== 'original' ? '（解码 Worker 初始 ' + workerInitialMiB(wasm) + ' MiB）' : '') +
    (aligned ? '（合成源校时）' : '');
  createPreview(base, overrides).listen(port, '127.0.0.1', () =>
    console.log(name + ' http://127.0.0.1:' + port + base),
  );
}
