/**
 * 为本机独立回放和组合预览装配录制页。页面、诊断与本地套接字都只存在于内存响应，
 * 不覆盖原站的 Worker，不写入 Demo、37 件 SDK 或压缩包，服务也不读取任何录制目录。
 */
import { Script } from 'node:vm';
import { readFileSync } from 'node:fs';
import { build } from 'vite';
import { replaceOnce } from './replace-once.ts';
import { output, project, resolveStatic, within } from './runtime.ts';

const prefix = 'sdk/recording/';
const worker = 'js/worker/';
type RecordingSdk = { resources: ReadonlyMap<string, Buffer>; id: string };

/**
 * 独立回放没有调用会清零调试开关的 ICPSDK 构造函数。若同一标签曾开启媒体调试，旧播放器会在停止时
 * 尝试导出原始图像。只在回放响应副本把这两个开关的读取固定为关闭，不改宿主存储或正式 SDK。
 * 源码中的读取位置变化必须重新审阅，避免漏掉重建和降级后的入口。
 */
function disableReplayCapture(script: string) {
  const debug = "sessionStorage.getItem('isDebug')";
  const log = "sessionStorage.getItem('isLog')";
  // 1006 与 1011 复用采集和播放构造入口，合并了四处重复读取。仍逐一核准其余开关数量再全部禁用。
  if (script.split(debug).length - 1 !== 18 || script.split(log).length - 1 !== 2)
    throw new Error('回放页调试开关位置发生变化');
  const local = script.replaceAll(debug, '0').replaceAll(log, 'null');
  new Script(local);
  return Buffer.from(local);
}

/**
 * 仅供已完成站点与组合核验的本机预览和页面回归。保留传入的 37 件映射，使报告仍可逐件核对正式入口。
 * 入口标记只写入内存 HTML。根节点约定改变时应报错，不能留下一个找不到入口的半成品预览。
 */
export async function withRecordingPage(sdk: RecordingSdk) {
  const result = new Map(sdk.resources);
  for (const [name, data] of await recordingPreview(sdk)) result.set(name, data);
  // 只有完整工作台通过核验才提供双向导航。独立回放没有 Demo 资源，不展示返回链接。
  const recording = prefix + 'index.html';
  const html = result.get(recording)!.toString('utf8');
  result.set(recording, Buffer.from(replaceOnce(html, 'data-workbench="0"', 'data-workbench="1"')));
  const home = 'sdk/multi/index.html';
  const page = readFileSync(resolveStatic(output, home), 'utf8');
  const enabled = replaceOnce(page, 'data-profile="sdk"', 'data-profile="sdk" data-recording="1"');
  // 第四个工具栏动作只在本预览中出现。随入口提供小屏四列样式，保留普通工作台的原有三列与交付清单。
  result.set(prefix + 'workbench.css', readFileSync(within(project, 'src/pages/recording/workbench.css')));
  const link = '<link rel="stylesheet" href="../recording/workbench.css">';
  result.set(home, Buffer.from(replaceOnce(enabled, '</head>', link + '</head>')));
  return result;
}

/**
 * 只改独立回放路径的内存副本。整批开始前选择纹理对照，逐帧只写是否实际使用了预采样，
 * 不能把位图、WebGL 对象或原始像素带出播放器。构建锚点缺失时拒绝展示不可信的命中率。
 */
function observePlayer(script: string) {
  const select = 'this.#preview = previewLuma(';
  const upload = 'const luma = this.#preview;';
  const selectable = replaceOnce(script, select, 'this.#preview = window.__icpReplayFullTexture ? null : previewLuma(');
  return Buffer.from(replaceOnce(selectable, upload, upload + '\n    this.__icpReplaySampled = !!luma;'));
}

/**
 * 组合脚本的两种在途丢弃每 10 秒清零，缺少最后半个统计窗会低估压力。
 * 只给回放副本加累计值和低频读数，不借用帧、替代 ACK 或改变原生 Worker 的消息编号。
 * 任何计数位置发生变化都拒绝套用，防止把未计量的候选显示为零丢弃。
 */
export function observeReplayDecoder(script: string) {
  // 收包端的投递数不等于解码端的实际入口数。只在本代的 110 端口计数，重试和内部重排不会重复累计。
  const receive = 'receiveDecoderPacket(data.data, data.receivedAtMs);';
  let observed = replaceOnce(script, receive, 'recordingInputs++; ' + receive);
  // 包体已经按 PT 分流并通过启动保护。只计送到软解入口的 PCMU，和文件总量、114 送达分别核对。
  const audio = 'pushAudioRtpToWasm(packet);';
  observed = replaceOnce(observed, audio, 'if (type === 0) recordingPcmu++; ' + audio);
  // 两种回调都已在决定丢弃前取过 now。复用同一时钟，按未确认的上一张已等待多久分组。
  // 同一张未确认期间可能丢掉多张，不能将丢弃张数与慢确认次数一一对应。
  for (const path of ['g_yuv', 'g_demux']) {
    const counter = path + 'DropCount++;';
    observed = replaceOnce(observed, counter, counter + ' recordDrop(now - ' + path + 'InFlightSince);');
  }
  // 只量到匹配序号的确认。旧序号、重复确认和丢弃的帧不能用来推断主线程等待。
  for (const name of ['g_yuvInFlight', 'g_demuxInFlight']) {
    const match = 'if (undefined === event.data.seq || event.data.seq === ' + name + 'Seq) {';
    observed = replaceOnce(
      observed,
      match,
      'if (' + name + ' && event.data.seq === ' + name + 'Seq) recordAck(' + name + 'Since);\n' + match,
    );
  }
  return Buffer.from(
    observed +
      '\n' +
      [
        '// 只在离线回放的专用解码线程内运行。停止时随该线程销毁。',
        'let recordingDrops = 0, recordingInputs = 0, recordingPcmu = 0;',
        '// 小于 5 ms 用于观察短时连续输出，至少 40 ms 表示已跨过 25 fps 的名义周期。中间档由总数相减。',
        'let dropBefore5Ms = 0, dropAtLeast40Ms = 0;',
        'function recordDrop(elapsed) {',
        '  recordingDrops++;',
        '  if (elapsed < 5) dropBefore5Ms++;',
        '  else if (elapsed >= 40) dropAtLeast40Ms++;',
        '}',
        'let ackCount = 0, ackTotalMs = 0, ackMaxMs = 0;',
        '// 25 fps 和 20 fps 的相邻帧理论间隔分别为 40 和 50 ms。仅计量，不改变确认协议或丢帧规则。',
        'let ackAtLeast40Ms = 0, ackAtLeast50Ms = 0;',
        'function recordAck(since) {',
        '  const elapsed = performance.now() - since;',
        '  ackCount++; ackTotalMs += elapsed; ackMaxMs = Math.max(elapsed, ackMaxMs);',
        '  if (elapsed >= 40) ackAtLeast40Ms++;',
        '  if (elapsed >= 50) ackAtLeast50Ms++;',
        '}',
        'setInterval(() => self.postMessage({ recordingStats: {',
        '  dropBefore5Ms, dropAtLeast40Ms, pcmuSubmitted: recordingPcmu,',
        '  ackCount, ackTotalMs, ackMaxMs, ackAtLeast40Ms, ackAtLeast50Ms, decoderPackets: recordingInputs,',
        '  pending: g_yuvInFlight || g_demuxInFlight || g_rtpCacheBuffer.length > 0,',
        '  delivered: g_yuvSeq + g_demuxSeq, dropped: recordingDrops, ready: g_rtpDecoderIsInit',
        '} }), 500);',
      ].join('\n'),
  );
}

/** 用独立入口打包回放页面和经典收包壳。公共资源只来自同一份已经通过源码与磁盘双向核对的组合。 */
export async function recordingPreview(sdk: RecordingSdk) {
  if (!/^integrated-[0-9a-f]{20}$/.test(sdk.id)) throw new Error('回放需要已核验的多窗口组合版本');
  const files = new Map<string, Buffer>();
  for (const [name, bytes] of sdk.resources) {
    if (!name.startsWith('sdk/multi/js/')) continue;
    const path = name.slice('sdk/multi/'.length);
    if (path === worker + 'rtp.handle.worker.js') files.set(prefix + worker + 'rtp.original.js', bytes);
    else if (path === 'js/huaweiSDK/ICPSDK_ALL.js')
      files.set(prefix + path, disableReplayCapture(bytes.toString('utf8')));
    else if (path === worker + 'video.play.worker.js')
      files.set(prefix + path, observeReplayDecoder(bytes.toString('utf8')));
    else if (path === 'js/msp-plugin.js') files.set(prefix + path, observePlayer(bytes.toString('utf8')));
    else files.set(prefix + path, bytes);
  }
  for (const path of ['rtp.original.js', 'video.play.worker.js', 'wasm/sdk.wasm', 'wasm/sdk.js']) {
    if (!files.has(prefix + worker + path)) throw new Error('回放所需组合不完整');
  }
  if (!files.has(prefix + 'js/msp-plugin.js')) throw new Error('回放所需播放器缺失');
  if (!files.has(prefix + 'js/huaweiSDK/ICPSDK_ALL.js')) throw new Error('回放所需多窗口入口缺失');
  const root = within(project, 'src/pages/recording');
  const result = await build({
    configFile: false,
    envFile: false,
    root,
    base: './',
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      target: 'es2022',
      reportCompressedSize: false,
      rolldownOptions: {
        input: {
          index: within(root, 'index.html'),
          receiver: within(project, 'src/runtime/mock/recording/socket.ts'),
        },
      },
    },
  });
  if (Array.isArray(result) || !('output' in result)) throw new Error('录制页构建结果异常');
  for (const item of result.output) {
    if (item.type === 'chunk' && item.name === 'receiver' && item.isEntry) {
      // SDK 按经典 Worker 构造，壳不能依赖模块加载器。原脚本在该壳封闭网络后按相对地址同步加载。
      new Script(item.code);
      files.set(prefix + worker + 'rtp.handle.worker.js', Buffer.from(item.code));
    } else {
      const bytes = item.type === 'chunk' ? item.code : item.source;
      files.set(prefix + item.fileName, Buffer.from(bytes));
    }
  }
  if (!files.has(prefix + 'index.html') || !files.has(prefix + worker + 'rtp.handle.worker.js'))
    throw new Error('回放入口或本地收包线程缺失');
  // 版本来自 SDK 清单，不能从 URL、原始录像或本机文件夹名推断。回放诊断仍只在响应副本中。
  const entry = prefix + 'index.html';
  const page = files.get(entry)!.toString('utf8');
  files.set(entry, Buffer.from(replaceOnce(page, 'data-sdk="pending"', 'data-sdk="' + sdk.id + '"')));
  return files;
}
