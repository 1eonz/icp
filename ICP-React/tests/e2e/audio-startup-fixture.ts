/**
 * 只在隔离页面复现 .090 的音视频建链与解码重建。先核对运行锁，再按条件替换内存响应。
 * 使用真实 RTP 与解码线程间的 MessageChannel。唯一的媒体输入是本地合成包，不打开网络或设备。
 */
import type { Page } from '@playwright/test';
import { fixtureScript, substitute } from './media-fixture';

export type StartupPolicy = 'locked' | 'early' | 'ready';

/**
 * 锁定版等下一次网络包。early 重演上游 687af2e 的未就绪音频分支，不依赖外部还原目录。
 * ready 在当前通道的 11 到达时按原顺序交出积存包。这里只比较首句，尚不能用于旧交付入口。
 */
export function withStartupPolicy(source: string, policy: StartupPolicy) {
  if (policy === 'locked') return source;
  if (policy === 'early') {
    const buffer = 'if (!_mediaSDKServerWs.msgBuffer) {';
    return substitute(
      source,
      buffer,
      `
      const pending = new Uint8Array(event.data);
      if (pending.byteLength >= 12 && [0, 8, 114].includes(pending[1] & 0x7f)) {
        sendRtpDataToDecodeChannelMessage({type: ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA, data: event.data});
        return;
      }
    ` + buffer,
    );
  }
  // 沿用原音视频分派，不再实现另一份负载类型表。抽取点只允许是音视频从缓存出队到当前包之前。
  const ready = 'g_DecoderWorkerIsReady = true;';
  const start = source.indexOf('while (0 < _mediaSDKServerWs.msgBuffer.length){');
  const end = source.indexOf('const dataArray = new Uint8Array(event.data);', start);
  if (start < 0 || end < start) throw new Error('未找到 RTP 原缓存分派分支');
  const replay = source.slice(start, end);
  if (!replay.includes('sendRtpDataToDecodeWorker') || !replay.includes('sendRtpDataToDecodeChannelMessage'))
    throw new Error('无法确认缓存同时包含音频和视频分派');
  // 换端口或停止后，已排队的旧 11 不能激活新通道。纯音频沿用 125，不进入此实验的音视频队列。
  return substitute(
    source,
    ready,
    `
    if (event.currentTarget !== workerPort) return;
    ${ready}
    if (_mediaSDKServerWs && !g_WebsocketOnlyAudoData) { ${replay} }
  `,
  );
}

/**
 * 用同一端口末尾的标识确认该批包已到达解码端。不能按等待若干毫秒后没收到 PCM 就推断丢包。
 * 只有测试消息进入此监听器。真实 3、4、11、110 的字段、原媒体回调和转移列表保持不变。
 */
function observeTransport(original: string, policy: StartupPolicy) {
  const selected = withStartupPolicy(original, policy);
  const marker = 'g_DecoderWorkerIsReady = true;';
  const start = selected.indexOf(marker);
  const end = selected.indexOf('break;', start);
  if (start < 0 || end < start) throw new Error('无法定位解码就绪通知');
  const observed = selected.slice(0, end) + 'signalBatch("ready");\n' + selected.slice(end);
  return (
    `
    // 禁止创建原生连接。WS 对象只负责承载原入口写入的回调和缓存。
    self.MozWebSocket = undefined;
    self.WebSocket = class {
      send() { throw new Error("实验不发送媒体"); }
      close() { this.onmessage = null; }
    };
    function signalBatch(phase) {
      workerPort.postMessage({icpBatch: phase, queued: _mediaSDKServerWs.msgBuffer.length});
    }
    self.addEventListener("message", event => {
      if (!event.data?.icpBatch) return;
      event.stopImmediatePropagation();
      for (const data of event.data.packets) _mediaSDKServerWs.onmessage({data});
      signalBatch(event.data.icpBatch);
    }, true);
  ` + observed
  );
}

/** 在解码端转回进度标识。与原 114 共用线程到页面的发送队列，确保边界前已同步产出的 PCM 可被准确清点。 */
function observeDecoder(source: string) {
  const start = 'workerPort.start();';
  return substitute(
    source,
    start,
    start +
      `
    const sequences = [];
    workerPort.addEventListener("message", event => {
      if (event.data?.type === ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA) {
        // 只记录本地已知 12 包的标号。AMR 是有状态的有损编码，不能按单个输出样本反推序号。
        const view = new DataView(event.data.data);
        sequences.push(view.getUint16(2));
      }
      if (!event.data?.icpBatch) return;
      event.stopImmediatePropagation();
      self.postMessage({...event.data, sequences, forwarded: sequences.length, initialized: !!wasmInstance});
    }, true);
  `,
  );
}

/** 预览站点提供两条原路径，其它资源仍读取原版 WASM 和胶水代码。外网和真实 WebSocket 一律阻断。 */
export async function prepareStartup(page: Page, baseURL: string, policy: StartupPolicy) {
  const origin = new URL(baseURL).origin;
  await page.context().route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
    return route.abort();
  });
  await page.context().routeWebSocket('**/*', (socket) => socket.close());
  await fixtureScript(page, baseURL, 'js/worker/rtp.handle.worker.js', (source) => observeTransport(source, policy));
  await fixtureScript(page, baseURL, 'js/worker/video.play.worker.js', observeDecoder);
  await page.goto(baseURL);
  await page.addScriptTag({ url: new URL('sdk/multi/js/amrnb.min.js', baseURL).href });
}
