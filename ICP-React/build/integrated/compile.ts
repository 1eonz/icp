/**
 * 第一阶段多窗口组合。构建材料完全来自工程内核验过的源码、媒体二进制及运行锁。
 * 页端和 RTP 是经典脚本，解码器仍按模块相对引入原有两个地址。播放器从模块图编译，不解析旧压缩正文。
 */
import { readdirSync } from 'node:fs';
import { checkFragmentNames, modules, type ScriptRole } from './fragments.ts';
import { Script } from 'node:vm';
import { build, type Plugin } from 'vite';
import { checkMediaRoutes, checkVersion, inspectMediaMessages } from '../media-protocol.ts';
import { project, sha256, targets, verifyResource, within } from '../runtime.ts';
import { sessionCodecs } from '../session-codec.ts';
import { legacySources, readSource } from './sources.ts';

const root = within(project, 'src/sdk/noplugin');
const base = 'sdk/multi/js/';

type PagePair = ReturnType<typeof sessionCodecs>['page'];

/**
 * 两个虚拟模块只读取已验过的字节，避免 Vite 对胶水里的相对 sdk.wasm 再走一次文件查找。
 * 这里仅给播放器一段 Base64。实例化时直接解成字节，不让浏览器把约 16 MB 的脚本内容登记为脚本 URL。
 * 旧胶水和生成文件均不做字符串替换。工具链若额外内联或外置资源，下方清单和内容核对会阻止构建。
 */
function pageCodecModules(pair: PagePair): Plugin {
  const factory = 'icp:page-codec';
  const binary = 'icp:page-binary';
  return {
    name: 'icp-page-codec',
    enforce: 'pre',
    resolveId(source) {
      if (source === factory || source === binary) return '\0' + source;
    },
    load(id) {
      if (id === '\0' + factory) return pair.glue.toString('utf8');
      if (id === '\0' + binary) return 'export default "' + pair.binary.toString('base64') + '";';
    },
  };
}

/** Vite 只编译受控入口。工具闭包零外部引用；播放器的 Toastify 样式由旧宿主管理，不额外交付 CSS。 */
async function compileModule(entry: string, codec?: PagePair) {
  const player = codec !== undefined;
  const result = await build({
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: 'error',
    define: { __ICP_WEAK_PACE__: 'false' },
    plugins: codec ? [pageCodecModules(codec)] : [],
    build: {
      target: 'es2022',
      write: false,
      minify: false,
      reportCompressedSize: false,
      lib: { entry: within(root, entry), formats: player ? ['es'] : ['iife'], name: 'internalMediaExports' },
      rolldownOptions: { output: { exports: 'named' } },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!output || !('output' in output)) throw new Error('构建结果为空 ' + entry);
  const chunks = output.output.filter((item) => item.type === 'chunk');
  const script = chunks[0];
  if (
    chunks.length !== 1 ||
    !script ||
    script.imports.length ||
    script.dynamicImports.length ||
    output.output.some((item) => item.type === 'asset' && !(player && item.fileName.endsWith('.css')))
  )
    throw new Error('不得引入额外的脚本或资源 ' + entry);
  if (player && [...script.exports].sort().join(',') !== 'MspPlayer,VideoCapture,loadWasm')
    throw new Error('播放器导出发生变化');
  return script.code;
}

/** 用词法常量隔离辅助模块，保留经典脚本顶级函数和 var 在 window 上的旧行为。 */
async function compileScript(role: ScriptRole) {
  const info = {
    page: ['page', 'icpMediaLifecycle'],
    rtp: ['transport', 'icpTransportLifecycle'],
    decoder: ['decoder', 'icpDecoderLifecycle'],
  } as const;
  const [entry, symbol] = info[role];
  checkFragmentNames(role, readdirSync(within(root, role)));
  const tools = await compileModule('lifecycle/' + entry + '.ts');
  const prefix = 'const ' + symbol + ' = (() => {\n' + tools + '\nreturn internalMediaExports;\n})();';
  return [prefix, ...modules[role].map((name) => readSource(root, role + '/' + name + '.js').toString('utf8'))].join(
    '\n;\n',
  );
}

/** 解出内联字节检查一次。错误的胶水或意外外置 WASM 会让首次通话失声，构建阶段直接拒绝。 */
function checkInlineWasm(source: string, expected: string) {
  if (source.includes('data:application/wasm;base64,AGFzbQ')) throw new Error('页端不得以长地址加载 WASM');
  // AGFzbQ 是 WebAssembly 文件头的 Base64 前缀。只接受一份完整字面量，内部校验以全量摘要为准。
  const blobs = [...source.matchAll(/["'](AGFzbQ[\w+/=]+)["']/g)];
  if (blobs.length !== 1 || sha256(Buffer.from(blobs[0]![1]!, 'base64')) !== expected)
    throw new Error('播放器内联 WASM 数量或摘要不符');
}

/** 保留消息声明与收发能力的两端检查。与锁定版分开验证，131 的新增发送端和 132、133 不得误接到 UMP 或历史候选。 */
export async function compileIntegrated() {
  const legacy = legacySources();
  const page = [legacy.page, legacy.forwarders, await compileScript('page'), legacy.common].join('\n;\n');
  const transport = await compileScript('rtp');
  const decoder = await compileScript('decoder');
  // 内联原件与页端复编件的版本配对受控。新基线改变二进制或加载器时先复核音视频回环，避免漏接上游修复。
  if (
    legacy.pageGlueHash !== '7bee385fe33e5b262ad773ca5e598bcfb1f8c4798a34126c52dffa93d9bc3a96' ||
    legacy.pageBinaryHash !== 'fbbbb9ed0e3b33058cec7ecb376dcab6b50fe3dbdf6f9ee20bb2020497630ae7'
  )
    throw new Error('旧页端编解码模块已变化，须重新比对原生接口和回环输出');
  // 两个角色来自同一批复编核验。页端私有会话不能进入独占解码线程，计量件也不能进入组合包。
  const { page: codec, worker } = sessionCodecs();
  const player = await compileModule('player/main.js', codec);
  checkInlineWasm(player, sha256(codec.binary));
  for (const [label, text] of Object.entries({ page, worker: legacy.worker, transport })) {
    new Script(text, { filename: label + '.js' });
    if (label !== 'transport') checkVersion(text, label, '026.100.090');
  }
  checkMediaRoutes('integrated', {
    page: inspectMediaMessages('integrated', 'page', page),
    transport: inspectMediaMessages('integrated', 'transport', transport),
    decoder: inspectMediaMessages('integrated', 'decoder', decoder),
  });
  inspectMediaMessages('integrated', 'player', player);
  const constants = targets.get(base + 'worker/constants.js')!;
  verifyResource(constants);
  inspectMediaMessages('integrated', 'constants', readSource(project, constants.source).toString('utf8'));

  const data = new Map<string, Buffer>([
    [base + 'huaweiSDK/ICPSDK_ALL.js', Buffer.from(page)],
    [base + 'huaweiSDK/worker.js', Buffer.from(legacy.worker)],
    [base + 'msp-plugin.js', Buffer.from(player)],
    [base + 'worker/rtp.handle.worker.js', Buffer.from(transport)],
    [base + 'worker/video.play.worker.js', Buffer.from(decoder)],
    [base + 'worker/webcodecs.js', readSource(root, 'decoder/webcodecs.js')],
    [base + 'worker/wasm/sdk.js', worker.glue],
    [base + 'worker/wasm/sdk.wasm', worker.binary],
  ]);
  const files = [...data].map(([path, value]) => ({
    path,
    data: value,
    bytes: value.length,
    sha256: sha256(value),
    input: targets.get(path)!.sha256,
  }));
  return {
    files,
    revision: legacy.revision,
    changes: [
      'source-integration',
      'shared-login-context',
      // 共享线程读取 1012 的三处编号来源，页端仍用原 36 停麦，26/27 沿用原静音回调。
      'group-ptt-idle-cid',
      'frame-ack-130-131',
      // 已协商 130 的 H.264 / PCMU 软解在突发时短暂保留压缩包，不增加在途原图或协议字段。
      'h264-pcmu-burst-ack',
      'decode-tier-132',
      // 组合版页端接收故障通知，配套的两个专用线程另以 133 交接未解码语音。上级不收发此消息。
      'decoder-recovery-133',
      'monitor-recovery-original-cid',
      // 两项均由宿主显式选择。未选择的上级保留异常断开后的释放方式和固定像素窗口。
      'monitor-recovery-notify-option',
      'bounded-demo-resolution',
      // 页端仅在会议窗口缺省时保持比例。监控异常关闭后只允许重用实挂节点，避免关窗后再次建链。
      'conference-default-contain',
      'monitor-recovery-mounted-container',
      // 透传沿用原 122 和 114/124。多窗口识别公开持续订阅，组呼换权不丢订阅，压缩回调按下行格式标记。
      'media-event-subscription',
      'compressed-video-format',
      // 控制和设备授权可能早于通话登记。只在本代处理开通取消、换权、失败通知及收包线程本地退出。
      'opening-call-controls',
      'local-input-and-receiver-failure',
      // 仅在有视频的异常连接首次报错或关闭时记录接收与转交间隔，不增加内部事件或改变重拨判断。
      'interrupted-video-input-log',
      // 127 投递抛错时保留原队首，等下一次输入再尝试，避免没有数据时零延时空转。
      'video-port-retry-on-input',
      'decoder-module-per-page',
      'decoder-recovery-audio',
      'decoder-replacement-audio',
      'worker-rtp-input-reuse',
      'video-queue-clock',
      'preview-random-access',
      // 小窗只改变并发 I420 的亮度上传。起播过滤位于原生收包统计之后，两者可分别用离线对照复核。
      'multi-window-preview-luma',
      'worker-start-after-statistics',
      'page-decoder-input-owner',
      'page-decoder-session',
      'page-rtp-bounded',
      'lazy-codec-context',
      'worker-rtp-64',
      'page-codec-64-retire',
      'pcm-transfer',
      'session-ownership',
      'private-stop-channel',
    ],
  };
}
