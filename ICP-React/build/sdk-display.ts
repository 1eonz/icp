/**
 * 低开销的单次显示对照。先在独立 Node 线程内重建并校验 37 个运行文件，退出后再启动一款浏览器。
 * 只转交有摘要的实际播放器，以本机虚拟路径提供，不依赖正在运行的 Demo，不加载 React、摄像头或网络。
 * 与 test:sdk 共享 16 路显示负载、保护门槛及所有断言，专属目录留存每次结果。不能替代完整媒体链。
 */
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { project, sha256, within } from './runtime.ts';
import { wallResolution } from '../tests/e2e/sdk-wall-memory.ts';

interface Group {
  integrated: boolean;
  original: boolean;
  perPlayer: boolean;
}
interface Verified {
  playerPath: string;
  bytes: Uint8Array;
  hash: string;
}

/** 在隔离线程完成原清单、文件树和业务签名比对。只允许发送独占缓冲，避免携带 Node 内存池的其它内容。 */
async function prepare({ original, perPlayer, integrated }: Group) {
  const { prepareSdkRuntime } = await import('./sdk-runtime.ts');
  const { playerPath, playerBaseline } = await import('./player-candidate.ts');
  const files = await prepareSdkRuntime({ original, noSurface: perPlayer, integrated });
  const file = files.get(playerPath);
  if (!file || files.size !== 37 || (sha256(file) === playerBaseline) !== original)
    throw new Error('显示实验的播放器与所选 SDK 不一致');
  const bytes = new Uint8Array(file);
  parentPort!.postMessage({ playerPath, bytes, hash: sha256(file) }, [bytes.buffer]);
}

/** 不能收到文件就启动浏览器，须等同一线程正常退出。读取或编译失败由 once 按原原因拒绝。 */
async function load(group: Group) {
  const worker = new Worker(new URL(import.meta.url), { workerData: group });
  let snapshot: Verified | undefined;
  worker.once('message', (value: Verified) => {
    snapshot = value;
  });
  const [code] = await once(worker, 'exit');
  if (code !== 0 || !snapshot || sha256(Buffer.from(snapshot.bytes.buffer)) !== snapshot.hash)
    throw new Error('校验线程没有交付可核对的原始字节');
  return snapshot;
}

/** 只接受与独立 SDK 一致的绘制对照，不能把常速默认候选误标为原生复编或其它实验。 */
async function run() {
  const { values } = parseArgs({
    options: {
      // 组合源码单独核验 37 项后再退出 Node 校验线程。不得把常驻构建进程的用量算给显示。
      integrated: { type: 'boolean', default: false },
      original: { type: 'boolean', default: false },
      'no-surface': { type: 'boolean', default: false },
    },
  });
  const integrated = values.integrated;
  const original = values.original;
  const perPlayer = values['no-surface'];
  if (original && perPlayer) throw new Error('原件组不可叠加逐路画布候选');
  const engine = process.env.ICP_BROWSER ?? 'chrome';
  if (!['chrome', 'firefox'].includes(engine)) throw new Error('单次显示对照仅接受 chrome 或 firefox');
  const resolution = wallResolution(process.env.ICP_SDK_WALL_HEIGHT);
  const snapshot = await load({ original, perPlayer, integrated });
  const cache = within(project, '.cache/browsers');
  if (engine === 'firefox' && !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(cache))
    process.env.PLAYWRIGHT_BROWSERS_PATH = cache;
  const { chromium, firefox } = await import('@playwright/test');
  const { measureDisplay } = await import('../tests/e2e/sdk-wall.ts');
  const parent = within(project, 'dist/reports');
  mkdirSync(parent, { recursive: true });
  const directory = mkdtempSync(within(parent, 'display-'));
  const label = integrated ? 'integrated' : original ? 'original' : perPlayer ? 'per-player' : 'candidate';
  console.log('独立显示', engine, label, resolution, directory);
  const browser = engine === 'firefox' ? await firefox.launch() : await chromium.launch({ channel: 'chrome' });
  // 这里不启动 HTTP 服务。两条虚拟请求由页面精确匹配，未匹配的同源资源同样不允许访问其它服务。
  const baseURL = 'http://127.0.0.1:46132/icp-demo/';
  const timeout = setTimeout(() => void browser.close().catch(() => {}), 100000);
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 920 } });
    await page.route('**/*', (route) => route.abort());
    await page.route(new URL(snapshot.playerPath, baseURL).href, (route) =>
      route.fulfill({ contentType: 'text/javascript', body: Buffer.from(snapshot.bytes.buffer) }),
    );
    const reason = await measureDisplay({
      page,
      browser,
      browserName: browser.browserType().name(),
      baseURL,
      playerPath: snapshot.playerPath,
      hash: snapshot.hash,
      label,
      resolution,
      directory,
    });
    // 命令行没有“跳过”栏位。使用与完整分档相同的退出码 2，脚本调用者不能将资源不足算作成功。
    if (reason) process.exitCode = 2;
    else console.log('16 个播放器的独立显示与归还断言已通过');
  } finally {
    clearTimeout(timeout);
    await browser.close();
  }
}

if (isMainThread) await run();
else await prepare(workerData as Group);
