/**
 * 独立的免插件实验产物。只生成变更的同名文件和一份可复核的清单，未改文件沿用已校验的原版 Demo。
 * 输出目录由基线和新内容摘要决定。重复构建只校验，不覆盖旧实验或手工文件，不提供上传或发布能力。
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { compareTree, verifyDemoReceipt } from './inventory.ts';
import { output, project, sha256, targets, verifyOutput, verifyResource, within } from './runtime.ts';
import { playerBaseline, playerPath, preparePlayerCandidate } from './player-candidate.ts';
import { withMediaBridge, withWorkerShutdown } from './bridge-source.ts';
import { checkMediaRoutes, inspectMediaMessages } from './media-protocol.ts';
import { withDecoderTransfer } from './decoder-output.ts';
import { withDeviceSwitch } from './device-switch.ts';
import { withVoiceSessions } from './voice-session.ts';
import { verifiedWorker, workerOption, workerSignatures, type WorkerBuild } from './wasm-pair.ts';
import { withVideoSurfaces } from './video-surface.ts';
import { withSoftwareFrames } from './software-frame.ts';
import {
  withCopyLimit,
  withLatestFrame,
  withLinkRetirement,
  withPcmDelivery,
  withPlayerStop,
  withYuvDraw,
} from './frame-flow.ts';
import { withDecoderCallbacks } from './decoder-callbacks.ts';
import { withCameraStreams } from './camera-stream.ts';
import { withPageDecoder } from './page-decoder.ts';
import { withYuvUpload } from './yuv-upload.ts';
import { withTransportStopSignal, withVideoSetup } from './video-setup.ts';

/** 只认可已读过的 .090 多窗口输入。即使运行锁后续升级，也需人工核对装配位置后再调整本清单。 */
export const bridgeFiles = {
  page: {
    path: 'sdk/multi/js/huaweiSDK/ICPSDK_ALL.js',
    input: '6f8cada74af27c64ee4f995107ed8927a68b85b12655729398d12024cd1e121e',
  },
  transport: {
    path: 'sdk/multi/js/worker/rtp.handle.worker.js',
    input: '03016dba42af96683bdbc54a13e5ae20c32d69910f00e76547081026889ac634',
  },
  decoder: {
    path: 'sdk/multi/js/worker/video.play.worker.js',
    input: 'e031ddeb72eb5dd49e2678e56dfcf501793c63f3be81d0688d523cbf4d44f0ee',
  },
} as const;

/** 在内存中校验输入与输出消息表、分支。原始锁、上级共享线程和未列入的入口不允许进入替换清单。 */
function assemble(path: string, input: string, transform: (source: string) => string) {
  const resource = targets.get(path);
  if (!resource || resource.sha256 !== input) throw new Error('候选来源与基线不符 ' + path);
  verifyResource(resource);
  const source = readFileSync(resource.source);
  if (sha256(source) !== input) throw new Error('读取到的候选输入发生变化 ' + path);
  const data = Buffer.from(transform(source.toString('utf8')));
  const digest = sha256(data);
  if (digest === input) throw new Error('未找到预期候选改动 ' + path);
  return { path, input, sha256: digest, bytes: data.length, data };
}

/** 三份脚本属于同一组。拒绝只更新页面而遗漏任一确认端，避免所有通话都落入超时强制终止。 */
function buildBridge(transfer: boolean, capture: boolean, flow: boolean) {
  const { page, transport, decoder } = bridgeFiles;
  const script = assemble(page.path, page.input, (source) => {
    const guarded = withMediaBridge(source, capture, flow);
    const voice = capture ? withDeviceSwitch(withVoiceSessions(guarded)) : guarded;
    if (!flow) return voice;
    const drawing = withLatestFrame(withYuvDraw(voice));
    return withVideoSetup(withLinkRetirement(withPcmDelivery(drawing)));
  });
  const rtp = assemble(transport.path, transport.input, (source) => {
    const guarded = withWorkerShutdown(source, false);
    return flow ? withTransportStopSignal(guarded) : guarded;
  });
  const video = assemble(decoder.path, decoder.input, (source) => {
    const guarded = withSoftwareFrames(withWorkerShutdown(source, true));
    const output = transfer ? withDecoderTransfer(guarded) : guarded;
    return flow ? withCopyLimit(output) : output;
  });
  checkMediaRoutes('sdk', {
    page: inspectMediaMessages('sdk', 'page', script.data.toString()),
    transport: inspectMediaMessages('sdk', 'transport', rtp.data.toString()),
    decoder: inspectMediaMessages('sdk', 'decoder', video.data.toString()),
  });
  return [script, rtp, video];
}

/** 只允许在工程已有输出根下逐层建目录，拒绝链接、同名普通文件和越界路径。 */
function ensureFolder(root: string, child: string) {
  const path = within(root, child);
  if (!existsSync(path)) mkdirSync(path);
  const info = lstatSync(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('拒绝在链接或非目录中构建候选 ' + child);
  return path;
}

/** 每个附加选项都保留普通组合对照。只在本机显式选择，不能靠浏览器 URL 或运行时数据开启。 */
interface CandidateOptions {
  create?: boolean;
  bridge?: boolean;
  transfer?: boolean;
  capture?: boolean;
  /** 缩放表面复用与音频追赶可独立关闭，历史组合摘要必须保持相同。 */
  surface?: boolean;
  speech?: boolean;
  /** 只允许在完整组合里单独改变播放倍率，默认语音候选和独立 SDK 保持原字节。 */
  weakPace?: boolean;
  /** 每路独立的软件帧复制和页面待绘上限。 */
  flow?: boolean;
  wasm?: WorkerBuild;
}

/** 直接从已锁定的 SDK 输入组装内存副本。独立 SDK 和调试站点共用这一入口，无须读取 React 页面。 */
export async function compileMedia({
  bridge = false,
  transfer = false,
  capture = false,
  surface = false,
  speech = false,
  weakPace = false,
  flow = false,
  wasm = 'original',
}: CandidateOptions = {}) {
  if (weakPace && !(surface && speech && flow))
    throw new Error('弱音速率实验需要完整组合 --capture --transfer --wasm=rtp --surface --speech --flow');
  if ((surface || speech || flow) && (!bridge || !capture || !transfer || wasm !== 'rtp'))
    throw new Error('播放器专项仅用于带采集、转移和 RTP 的完整组合');
  if ((transfer || capture || wasm !== 'original') && !bridge)
    throw new Error('只能在完整多窗口组合候选内启用附加选项');
  const transform = await preparePlayerCandidate({
    bounded: true,
    inlineFix: true,
    capture,
    adaptive: speech,
    weakPace,
  });
  const files = [
    assemble(playerPath, playerBaseline, (source) =>
      transform(source, (base) => {
        // 在内联正文还原之前一次完成脚本装配。仅完整候选管理真实相机的转换流。
        // 112 输入在原 WebGL 调用返回前由页端持有，只有使用同一套消费和确认逻辑的组合才可借用。
        let player = base;
        if (flow) {
          const decoder = withPageDecoder(withDecoderCallbacks(base));
          player = withYuvUpload(withCameraStreams(withPlayerStop(decoder)));
        }
        return surface ? withVideoSurfaces(player) : player;
      }),
    ),
  ];
  const changes = ['pcm-output', 'wasm-inline-buffer'];
  if (surface) changes.push('video-surface');
  if (speech)
    changes.push('speech-catchup', 'speech-tail', 'speech-quiet-bound', 'speech-gap-recovery', 'speech-long-period');
  if (weakPace) changes.push('experimental-weak-pace');
  if (bridge) {
    files.push(...buildBridge(transfer, capture, flow));
    if (flow)
      changes.push(
        'software-copy-limit',
        'latest-pending-frame',
        'link-retirement',
        'cancel-video-opening',
        'registered-video-rollback',
        'video-worker-construction',
        'starting-video-port-close',
        'yuv-draw-release',
        'video-draw-release',
        'pcm-delivery',
        'yuv-player-ownership',
        'yuv-reader-recovery',
        'yuv-webgl-input',
        'decoder-callbacks',
        'page-decoder-stop',
        'worker-only-decode',
        'player-view-release',
        'camera-stream-release',
      );
    changes.push('opening-release', 'frame-owner', 'worker-stop', 'software-frame');
    // 单独内容地址。启用转移后仍只改变原四个候选文件，随时可回退到不带转移的同一组合。
    if (transfer) changes.push('decoder-transfer');
    // 保活与采集同属播放器改件。在清单中区分已处理同步停止的候选，便于逐次核对反例和回退。
    if (capture)
      changes.push('capture-lifecycle', 'device-switch', 'voice-ownership', 'capture-pcm', 'capture-reentry');
  }
  if (wasm !== 'original') {
    // 先同时验证原件、同源复编 512 与 64。新胶水和二进制与四份脚本共用一份内容清单，
    // 不允许只给原版 sdk.js 配一份不同工具链的 sdk.wasm。没有编译缓存时明确失败，不能静默降级。
    const original = workerSignatures('original');
    for (const [path, data] of verifiedWorker(wasm)) {
      const input = original.get(path);
      if (!input || input !== targets.get(path)?.sha256) throw new Error('缺少匹配的 Worker 原件 ' + path);
      files.push({ path, input, data, sha256: sha256(data), bytes: data.byteLength });
    }
    changes.push('worker-wasm-' + wasm);
  }
  return { files, changes };
}

/** 只有预览站点需要额外核对 Demo 回执。原有内容地址、清单及相对请求路径保持不变。 */
export async function mediaCandidate(options: CandidateOptions = {}) {
  const { create, bridge, transfer, capture, surface, speech, flow, wasm = 'original' } = options;
  const dist = within(project, 'dist');
  if (!existsSync(dist) || lstatSync(dist).isSymbolicLink()) throw new Error('请先构建独立的本地 Demo');
  verifyDemoReceipt(output);
  verifyOutput();
  const { files, changes } = await compileMedia(options);
  const folders = new Set<string>();
  for (const { path } of files) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/'));
  }
  const receipt = Buffer.from(
    JSON.stringify(
      {
        name: 'icp-react-media-experiment',
        profile: 'sdk',
        sdkVersion: '026.100.090',
        base: 'aa38235',
        changes,
        files: files.map(({ path, input, sha256, bytes }) => ({ path, input, sha256, bytes })),
      },
      null,
      2,
    ) + '\n',
  );
  const folder = 'media-' + sha256(receipt).slice(0, 20);
  if (!create && !existsSync(within(dist, 'experiments'))) throw new Error('请先运行 npm run build:media');
  const parent = ensureFolder(dist, 'experiments');
  const root = within(parent, folder);
  if (!existsSync(root)) {
    if (!create) {
      const command = bridge ? 'build:bridge' : 'build:media';
      const extra = [
        transfer && '--transfer',
        capture && '--capture',
        surface && '--surface',
        speech && '--speech',
        options.weakPace && '--weak-pace',
        flow && '--flow',
        wasm !== 'original' && '--wasm=' + wasm,
      ]
        .filter(Boolean)
        .join(' ');
      throw new Error('缺少与当前源码一致的候选，请先运行 npm run ' + command + (extra ? ' -- ' + extra : ''));
    }
    // 新目录只允许本次构建创建。并发、失败或盘上已有文件均不得静默重写。
    mkdirSync(root);
    // 路径由固定清单分层推导，父目录总是先于子目录创建。拒绝已有输出、链接或跨工程写入。
    for (const relative of folders) ensureFolder(root, relative);
    for (const { path, data } of files) writeFileSync(within(root, path), data, { flag: 'wx' });
    writeFileSync(within(root, 'media.json'), receipt, { flag: 'wx' });
  }
  compareTree(root, [
    { name: 'media.json', sha256: sha256(receipt) },
    ...Array.from(folders, (name) => ({ name, sha256: null })),
    ...files.map(({ path, sha256 }) => ({ name: path, sha256 })),
  ]);
  console.log('免插件隔离候选校验通过 dist/experiments/' + folder);
  // 只提供显式登记的响应内容。清单与目录的其他文件不能通过预览站点访问。
  return new Map(files.map(({ path, data }) => [path, data]));
}

if (import.meta.main)
  await mediaCandidate({
    create: !process.argv.includes('--verify'),
    surface: process.argv.includes('--surface'),
    speech: process.argv.includes('--speech'),
    weakPace: process.argv.includes('--weak-pace'),
    flow: process.argv.includes('--flow'),
    bridge: process.argv.includes('--bridge'),
    transfer: process.argv.includes('--transfer'),
    capture: process.argv.includes('--capture'),
    wasm: workerOption(process.argv.slice(2), process.argv.includes('--bridge')),
  });
