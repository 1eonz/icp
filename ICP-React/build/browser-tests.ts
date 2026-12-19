/**
 * 启动一次性本地站点并运行 Playwright。使用 Node 的服务器句柄管理生命周期，
 * 让 Windows 下的成功、断言失败和启动失败路径都能释放端口，不依赖系统结束进程树的权限。
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { createPreview } from './preview.ts';
import { project, sha256 } from './runtime.ts';
import { verifiedWorker, workerOption } from './wasm-pair.ts';

const [kind, ...options] = process.argv.slice(2);
// 显式选择另一份组合清单。专用参数由入口消费，其余参数仍交给 Playwright。
const transfer = options.includes('--transfer');
const capture = options.includes('--capture');
// 内存分段测试可复用单播放器候选，避免把工作台、采集和多线程装配混入模块预热成本。
const memoryPlayer = kind === 'memory' && options.includes('--player');
// 组合站点只认整份候选清单。单项离线测试和稳态采样则仅替换对应的胶水与二进制。
const bridge = kind === 'bridge' || kind === 'bridge-ui' || kind === 'bridge-ladder';
const wasm = workerOption(options, bridge || kind === 'wasm' || kind === 'stability');
if (kind === 'wasm' && !wasm) throw new Error('请给出 --wasm=original、--wasm=512、--wasm=64 或 --wasm=rtp');
const args = options.filter(
  (option) =>
    !option.startsWith('--wasm=') &&
    option !== '--transfer' &&
    option !== '--capture' &&
    !(memoryPlayer && option === '--player'),
);
const development = kind === 'dev';
if ((transfer || capture) && !bridge)
  throw new Error('--transfer、--capture 仅用于 test:bridge、test:bridge-ui 或 test:bridge-ladder');
const candidate = kind === 'candidate' || bridge || memoryPlayer;
const base = development ? '/' : process.env.ICP_BASE || '/icp-demo/';
const host = '127.0.0.1';
// Firefox 使用 Playwright 配套的 Gecko 构建，避免误把 Chromium 的 channel 参数传给 Firefox。
// 优先用户明确选择的浏览器缓存，其次才用项目的离线缓存。Chrome 默认沿用系统安装的正式浏览器。
const firefox = kind === 'firefox' || process.env.ICP_BROWSER === 'firefox';
const localBrowsers = resolve(project, '.cache/browsers');
if (firefox && !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(localBrowsers))
  process.env.PLAYWRIGHT_BROWSERS_PATH = localBrowsers;

/** 端口缺省由系统分配。开发模式用原 Vite 配置，并把热更新限制在本地。 */
async function openServer() {
  if (development) {
    const vite = await createServer({
      configLoader: 'native',
      configFile: resolve(project, 'vite.config.ts'),
      server: { host, port: Number(process.env.ICP_PORT || 46133), strictPort: true },
    });
    await vite.listen();
    return { server: vite.httpServer, close: () => vite.close() };
  }
  // 候选测试只使用重算摘要后通过的独立产物，其它套件仍直接读取锁定 Demo。
  const candidates = candidate
    ? await (await import('./media-candidate.ts')).mediaCandidate({ bridge, transfer, capture, wasm })
    : undefined;
  // 使用组合时不能再用两文件覆盖表取代整份清单，否则工作台会悄悄回到未加保护的原播放器。
  const server = createPreview(base, candidates ?? (wasm ? verifiedWorker(wasm) : undefined));
  server.listen(Number(process.env.ICP_PORT || 0), host);
  await once(server, 'listening');
  // 将已通过整份清单校验的变更文件摘要交给报告，避免将原件摘要误标为实测版本。
  const files = candidates ? Object.fromEntries(Array.from(candidates, ([path, data]) => [path, sha256(data)])) : {};
  return { server, files, close: () => server[Symbol.asyncDispose]() };
}

const site = await openServer();
try {
  const address = site.server?.address();
  if (!address || typeof address === 'string') throw new Error('无法读取测试站点端口');
  // 慢消费实验与重复开停需要单独控制时长，常规冒烟不替代它们。
  const suite: Record<string, string> = {
    media: '@media ',
    // 原播放器与替换 PCM 输出的本地隔离对照，分别测突发、暂停、恢复和多路释放。
    audio: '@media-audio',
    candidate: '@media-candidate',
    // 组合候选覆盖原播放器回归和独立建链测试。bridge-ui 走下方非媒体套件，复核工作台及插件模式。
    bridge: '@media-(candidate|bridge)',
    // 使用隔离文档观察 101 分支，不能与运行时是否已经退出混为一个指标。
    stop: '@media-stop',
    retire: '@media-retire',
    flow: '@media-flow',
    cycles: '@media-cycles',
    stability: '@media-stability',
    memory: '@media-memory',
    wasm: '@media-wasm',
    compare: '@media-compare',
    calls: '@media-calls',
    ladder: '@media-ladder',
    'bridge-ladder': '@media-ladder',
  };
  const pattern = suite[kind ?? ''] ? ['--grep', suite[kind!]!] : ['--grep-invert', '@media'];
  const child = spawn(
    process.execPath,
    [resolve(project, 'node_modules/@playwright/test/cli.js'), 'test', ...pattern, ...args],
    {
      cwd: project,
      stdio: 'inherit',
      env: {
        ...process.env,
        ...(firefox ? { ICP_BROWSER: 'firefox' } : {}),
        ICP_PORT: String(address.port),
        ICP_BASE: base,
        ICP_DEV: development ? '1' : '0',
        ICP_TEST_CANDIDATE: candidate ? '1' : '0',
        ICP_TEST_FILES: JSON.stringify('files' in site ? site.files : {}),
        ICP_TEST_BRIDGE: bridge ? '1' : '0',
        ICP_TEST_WASM: wasm ?? '',
        ICP_TEST_TRANSFER: transfer ? '1' : '0',
        ICP_TEST_CAPTURE: capture ? '1' : '0',
        // 每个统计文件独立标明构建条件。普通、转移、采集与两者并用的结果不能互相覆盖。
        ICP_TEST_VARIANT:
          'bridge' +
          (transfer ? '-transfer' : '') +
          (capture ? '-capture' : '') +
          (wasm && wasm !== 'original' ? '-worker-' + wasm : ''),
      },
    },
  );
  const [code] = await once(child, 'exit');
  process.exitCode = code ?? 1;
} finally {
  await site.close();
}
