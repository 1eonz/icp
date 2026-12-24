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
import { output, project, sha256, verifyOutput } from './runtime.ts';
import { verifyDemoReceipt } from './inventory.ts';
import { verifiedWorker, workerOption } from './wasm-pair.ts';
import { suiteFilter } from './suite-filter.ts';
import { nativeCameraMode } from './native-camera.ts';

const [kind = '', ...options] = process.argv.slice(2);
// 独立 SDK 不依赖调试台。原件组和候选组各自从已校验的独立目录生成响应表。
const codec = nativeCameraMode(
  options.includes('--camera'),
  options.includes('--page-codec'),
  options.includes('--page-codec-64'),
);
// 分段测量页端预热时读取同一份独立 SDK，不能叠加普通单播放器候选或将其计入 Demo 内存。
const integrated = options.includes('--integrated');
const pageMemory = kind === 'memory' && (integrated || codec === 'page' || codec === 'page64');
if (pageMemory && options.includes('--player')) throw new Error('单播放器候选与页端复编的内存测量必须分开');
const standalone = kind === 'sdk' || kind === 'sdk-decode16' || pageMemory;
// 真实打包入口的合成通话套件。直接读取已校验的独立 SDK，不创建新的长期站点或改写预览目录。
// sdk-ui 只切换独立多窗口 SDK，工作台和 UMP 仍走已核验的原始调试页面。
const sdkBridge = kind === 'sdk-bridge' || kind === 'sdk-ui' || kind === 'sdk-ladder';
const useSdk = standalone || sdkBridge;
if (codec && !useSdk) throw new Error('页端复编仅用于 test:sdk、test:sdk-bridge，完整编解码另支持 test:memory');
const original = useSdk && options.includes('--original');
// 来源按入口明确选择，不能由环境变量或预览 URL 偷换已核验的运行字节。
// 原件和组合版共用相同的 16 路合成输入、资源门槛与断言。历史候选不能写入两边的报告。
if (kind === 'sdk-decode16' && original === integrated) throw new Error('独立解码必须单独选择原件或组合 SDK');
if (['sdk-ui', 'sdk-ladder'].includes(kind) && !integrated) throw new Error('此套件必须显式选取组合 SDK');
if (integrated && !useSdk) throw new Error('源码组合仅接受独立 SDK 套件');
// 单独验证使用逐路画布的 SDK。不得与组合站点开关混用，防止同一份报告标错绘制路径。
const noSurface = useSdk && options.includes('--no-surface');
if (sdkBridge && (original || noSurface))
  throw new Error('test:sdk-bridge 只比较完整独立候选，原件与逐路画布请用 test:sdk');
// 显式选择另一份组合清单。专用参数由入口消费，其余参数仍交给 Playwright。
const transfer = sdkBridge || options.includes('--transfer');
const capture = sdkBridge || options.includes('--capture');
const surface = sdkBridge || options.includes('--surface');
const speech = sdkBridge || options.includes('--speech');
// 变速会改变音调。只让完整的组合媒体对照加载，其他套件不得误用或把结果标成普通候选。
const weakPace = options.includes('--weak-pace');
if (weakPace && kind !== 'bridge') throw new Error('--weak-pace 只用于 test:bridge 的弱音速率实验');
const flow = sdkBridge || options.includes('--flow');
// 内存分段测试可复用单播放器候选，避免把工作台、采集和多线程装配混入模块预热成本。
const memoryPlayer = kind === 'memory' && options.includes('--player');
// 组合站点只认整份候选清单。单项离线测试和稳态采样则仅替换对应的胶水与二进制。
// bridge-cycles / bridge-stability 只把原本的长稳与开停套件换成候选组合，默认 cycles/stability 仍测原件。
const bridge =
  sdkBridge ||
  kind === 'bridge' ||
  kind === 'bridge-ui' ||
  kind === 'bridge-ladder' ||
  kind === 'bridge-cycles' ||
  kind === 'bridge-stability';
// 独立 SDK 已固定使用 RTP 组，额外传入 --wasm 时直接报错，防止误标测试条件。
const selectedWorker = workerOption(options, (!sdkBridge && bridge) || kind === 'wasm' || kind === 'stability');
const wasm = sdkBridge ? 'rtp' : selectedWorker;
if (kind === 'wasm' && !wasm) throw new Error('请给出 --wasm=original、--wasm=512、--wasm=64 或 --wasm=rtp');
const args = options.filter(
  (option) =>
    !option.startsWith('--wasm=') &&
    !(useSdk && option === '--original') &&
    !(useSdk && option === '--integrated') &&
    !(useSdk && option === '--camera') &&
    !(useSdk && option === '--page-codec') &&
    !(useSdk && option === '--page-codec-64') &&
    !(useSdk && option === '--no-surface') &&
    option !== '--surface' &&
    option !== '--speech' &&
    option !== '--weak-pace' &&
    option !== '--flow' &&
    option !== '--transfer' &&
    option !== '--capture' &&
    !(memoryPlayer && option === '--player'),
);
const development = kind === 'dev';
if ((transfer || capture || surface || speech || flow) && !bridge)
  throw new Error('--transfer、--capture、--surface、--speech、--flow 仅用于 test:bridge 系列套件');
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
  if (kind === 'recording-ui') {
    // 等同 preview:recording，只响应回放路径。独立录制测试无需提供 UMP 或工作台的任何文件。
    const files = await (await import('./preview-resources.ts')).previewResources('recording');
    const server = createPreview(base, files, true);
    server.listen(Number(process.env.ICP_PORT || 0), host);
    await once(server, 'listening');
    return { server, close: () => server[Symbol.asyncDispose]() };
  }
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
  if (sdkBridge) {
    // 宿主只提供已核对的模拟器 HTML、合成源与辅助脚本。37 份 SDK 资源仍优先取独立组的原始字节。
    verifyDemoReceipt(output);
    verifyOutput();
  }
  // 保持原件与各候选的选项验证。工作台回放额外使用同一份清单的版本，不能再读另一批文件。
  const sdk = useSdk
    ? await (await import('./sdk-runtime.ts')).verifiedSdkSnapshot({ original, noSurface, codec, integrated })
    : undefined;
  const candidates = sdk
    ? sdk.resources
    : candidate
      ? await (
          await import('./media-candidate.ts')
        ).mediaCandidate({ bridge, transfer, capture, wasm, surface, speech, flow, weakPace })
      : undefined;
  // 使用组合时不能再用两文件覆盖表取代整份清单，否则工作台会悄悄回到未加保护的原播放器。
  // 回放页只接入与 preview:integrated 相同的本机 UI 组合，独立 SDK 和其它媒体套件仍只读原映射。
  const responses =
    kind === 'sdk-ui' && sdk ? await (await import('./recording-preview.ts')).withRecordingPage(sdk) : candidates;
  const server = createPreview(base, responses ?? (wasm ? verifiedWorker(wasm) : undefined), standalone);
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
    'recording-ui': '@recording-ui',
    media: '@media ',
    // 原播放器与替换 PCM 输出的本地隔离对照，分别测突发、暂停、恢复和多路释放。
    audio: '@media-audio',
    candidate: '@media-candidate',
    sdk: '@media-sdk',
    'sdk-decode16': '@media-decode16',
    // 组合候选覆盖原播放器回归和独立建链测试。bridge-ui 走下方非媒体套件，复核工作台及插件模式。
    bridge: '@media-(?:candidate|bridge)',
    'sdk-bridge': '@media-(?:candidate|bridge)',
    // 使用隔离文档观察 101 分支，不能与运行时是否已经退出混为一个指标。
    stop: '@media-stop',
    retire: '@media-retire',
    flow: '@media-flow',
    cycles: '@media-cycles',
    stability: '@media-stability',
    'bridge-cycles': '@media-cycles',
    'bridge-stability': '@media-stability',
    memory: '@media-memory',
    wasm: '@media-wasm',
    compare: '@media-compare',
    calls: '@media-calls',
    // 只打开本机已生成的报告，不启动媒体会话，也不混入普通 Demo 的回归。
    'timing-report': '@media-timing-report',
    ladder: '@media-ladder',
    'bridge-ladder': '@media-ladder',
    'sdk-ladder': '@media-ladder',
  };
  const pattern = suiteFilter(suite[kind ?? ''], args);
  const child = spawn(
    process.execPath,
    [resolve(project, 'node_modules/@playwright/test/cli.js'), 'test', ...pattern],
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
        ICP_TEST_INTEGRATED: integrated ? '1' : '0',
        ICP_TEST_RECORDING: kind === 'sdk-ui' || kind === 'recording-ui' ? kind : '',
        ICP_TEST_BRIDGE: bridge ? '1' : '0',
        ICP_TEST_WASM: wasm ?? '',
        ICP_TEST_TRANSFER: transfer ? '1' : '0',
        ICP_TEST_CAPTURE: capture ? '1' : '0',
        ICP_TEST_SURFACE: surface ? '1' : '0',
        // 第一阶段内联上行与下行的释放入口。用浏览器观察真实销毁顺序，不靠文件名推断。
        ICP_TEST_CAMERA: integrated || codec ? '1' : '0',
        ICP_TEST_PAGE_CODEC: integrated || codec === 'page' || codec === 'page64' ? '1' : '0',
        // 页端与解码 Worker 分别按实际编译声明判断，不能根据 --wasm 推断页端初值。
        ICP_TEST_PAGE_COMPACT: integrated || codec === 'page64' ? '1' : '0',
        ICP_SDK_NO_SURFACE: noSurface ? '1' : '0',
        ICP_TEST_SPEECH: speech ? '1' : '0',
        ICP_TEST_WEAK_PACE: weakPace ? '1' : '0',
        ICP_TEST_FLOW: flow ? '1' : '0',
        // 每个统计文件独立标明构建条件。普通、转移、采集与两者并用的结果不能互相覆盖。
        ICP_TEST_VARIANT:
          (integrated ? 'integrated' : sdkBridge ? 'sdk-' + (codec ?? 'default') : 'bridge') +
          (transfer ? '-transfer' : '') +
          (capture ? '-capture' : '') +
          (wasm && wasm !== 'original' ? '-worker-' + wasm : '') +
          (surface ? '-surface' : '') +
          (speech ? '-speech' : '') +
          (flow ? '-flow' : '') +
          (weakPace ? '-weak-pace' : ''),
      },
    },
  );
  const [code] = await once(child, 'exit');
  process.exitCode = code ?? 1;
} finally {
  await site.close();
}
