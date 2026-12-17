/**
 * 仅在离线 Playwright 页面制作带观测点的样本。匹配摘要和唯一片段才能替换响应，
 * 不落盘、不改运行锁，避免把版本差异带入实验。原版对照不经过这些替换。
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { createH264Assembler } from '../../src/runtime/media/h264-assembler';
import { closePendingFrame, renderFrame } from '../../src/runtime/media/frame-owner';

/** 页面只接收指定站点内原 .090 的同名脚本，禁止跟随重定向到别的地址。 */
export async function fixtureScript(page: Page, baseURL: string, name: string, adapt: (source: string) => string) {
  const path = new URL('sdk/multi/' + name, baseURL);
  const digest = JSON.parse(readFileSync('build/runtime-lock.json', 'utf8')).sdk[name][1];
  await page.route(
    (url) => url.origin === path.origin && url.pathname === path.pathname,
    async (route) => {
      const response = await route.fetch({ maxRedirects: 0 });
      const bytes = await response.body();
      if (!response.ok() || createHash('sha256').update(bytes).digest('hex') !== digest)
        throw new Error('实验样本摘要不匹配 ' + name);
      await route.fulfill({ response, body: adapt(bytes.toString('utf8')) });
    },
  );
}

/** 插桩只允许命中一次，出现多个同名语句时需人工重新核对范围。 */
export function substitute(source: string, anchor: string, replacement: string) {
  const parts = source.split(anchor);
  if (parts.length !== 2) throw new Error('无法唯一确认实验位置 ' + anchor);
  return parts.join(replacement);
}

/**
 * 只调整合成源的墙钟调度。原 tStart 在逐路建链前记录，落后超过 400 ms 时只修正当轮的 next。
 * 下一轮又从旧起点计算，可能一直在工作结束后多等 40 ms。实验用第一轮喂流作为独立时基，
 * 后续超过同一阈值时同步移动时基。保留统计起点、包序号、90 kHz 时间戳以及每一张压缩帧。
 */
export function withFeedClock(source: string) {
  const tick = 'function feedTick() {';
  const feed = substitute(source, tick, 'var feedOriginMs = 0;\n' + tick);
  const original = 'var next = tStart + (streams[0] ? streams[0].fedCount : 1) * FRAME_MS;';
  const anchored = substitute(
    feed,
    original,
    `var sent = streams[0].fedCount;
    if (sent === 1) feedOriginMs = now;
    var next = feedOriginMs + sent * FRAME_MS;`,
  );
  const rebase = 'next = performance.now() + FRAME_MS;';
  return substitute(anchored, rebase, rebase + '\n      feedOriginMs = next - sent * FRAME_MS;');
}

/**
 * 原处理器局部的采集实例在登记前外部不可见。只在 3003/3006 中声明所有权并检查异步返回后的代次。
 * 取消时返回原处理器已有的 null，外层按原失败路径收尾，不伪造 onMediaNotify 或服务器回执。
 */
export function withOpeningChecks(source: string) {
  const start = source.indexOf('ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_3003_3006 =');
  const end = source.indexOf('ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_1006 =', start);
  if (start < 0 || end <= start) throw new Error('缺少 .090 处理器');
  let body = source.slice(start, end);
  const check = 'if (_mediaSDKServerWs.checkOpening?.() === false) return null;\n';
  const before = 'await VideoCapture.init(';
  body = substitute(
    body,
    before,
    'if (_mediaSDKServerWs.checkOpening?.(VideoCapture) === false) return null;\n' + before,
  );
  // init 期间可能发生断链。把晚到的采集器交还给旧连接检查，不能让它开始发送或写入新路。
  const startCapture = 'VideoCapture.start();';
  body = substitute(
    body,
    startCapture,
    'if (_mediaSDKServerWs.checkOpening?.(VideoCapture) === false) return null;\n' + startCapture,
  );
  const play = 'MspPlayer = new window.MspPlayer(mspPlayConfig);';
  body = substitute(body, play, check + play);
  return source.slice(0, start) + body + source.slice(end);
}

/**
 * 在 .090 解码 Worker 的输入与输出边界接入合成流实验。保留原 RTP 排队和抽帧、WebCodecs 健康检查、
 * 帧转移及播放器。仅纯下行 H.264 选择实验，格式越界让线程请求原降级并由压测判为不适用。
 */
export function withLightDemux(source: string) {
  const init = 'if (null == wasmInstance) {';
  let script = substitute(
    source,
    init,
    `
    if (g_iDecodeType === 0 && g_videoPtType === 102 && webVideoCodecsDecoder?.readyFlag) {
      assembleH264 = createH264Assembler(
        (data, key, timestamp) => {
          if (!g_firstDemuxMs) self.postMessage({ icpLadder: 'firstNal', nalType: data[4] & 31 });
          // 组帧器验证首个 IDR 同时含有 SPS 与 PPS。Firefox 可在 SPS 前附带访问单元分隔符等数据，
          // 原 Worker 只看第一个 NAL 的类型会一直等待。保留原字节顺序，使用完整帧的验证结果。
          if (key) g_isKeyFrameExtracted = true;
          handleDemuxData(0, data.byteLength, key ? 5 : 1, timestamp, data);
        },
        () => requestWasmFallback('unsupported synthetic H264')
      );
      self.postMessage({ icpLadder: 'assembler' });
    } else {
      ${init}`,
  );
  script = substitute(script, 'g_rtpDecoderIsInit = true;', '}\n g_rtpDecoderIsInit = true;');
  // 只修改 drain 的就绪判断，不让没有 WASM 实例的代码走入音频处理器。
  script = substitute(
    script,
    'function drainRtpCacheBuffer() {\r\n    if (null == wasmInstance) return;',
    'function drainRtpCacheBuffer() { if (!assembleH264 && !wasmInstance) return;',
  );
  script = substitute(
    script,
    'while (null != wasmInstance && g_rtpCacheBuffer.length',
    'while ((assembleH264 || wasmInstance) && g_rtpCacheBuffer.length',
  );
  script = substitute(
    script,
    'const inst = wasmInstance;',
    'if (assembleH264) { assembleH264(rtpData); continue; } const inst = wasmInstance;',
  );
  script = substitute(
    script,
    'pushAudioRtpToWasm(output);',
    "if (assembleH264) requestWasmFallback('audio'); else pushAudioRtpToWasm(output);",
  );
  script = substitute(
    script,
    'const handleDemuxData = (start, size, frametype, timestamp) => {',
    'const handleDemuxData = (start, size, frametype, timestamp, assembled) => {',
  );
  const anchor = 'const u8s = wasmInstance.HEAP8.subarray(start, start + size);';
  const split = script.indexOf('const handleDemuxData =');
  const tail = substitute(
    script.slice(split),
    anchor,
    'const u8s = assembled ?? wasmInstance.HEAP8.subarray(start, start + size);',
  );
  return createH264Assembler.toString() + '\nlet assembleH264 = null;\n' + script.slice(0, split) + tail;
}

/**
 * 高路数的纯视频实验只在本地固定合成输入上运行。移除该解码 Worker 的 WASM 工厂依赖，
 * 即使浏览器要求降级重建线程，也不会在没有预留线性内存的情况下实例化原模块。
 * 任意加载尝试均上报并停止实验。原版与 light 仍然保留加载和降级路径。
 */
export function withVideoOnly(source: string) {
  const light = withLightDemux(source);
  return substitute(
    light,
    "import wasm from './wasm/sdk.js';",
    `const wasm = () => {
      self.postMessage({ icpLadder: 'requiresWasm' });
      throw new Error('本地纯视频对照不支持 WASM 路径');
    };`,
  );
}

/**
 * 限定在多窗口 115 页端消费分支。保留原定时调度和各容器尺寸登记，最后一位同步消费者返回后归还帧。
 * 断开入口要在连接引用被置空前抢先归还还没开始绘制的帧，不能依赖 terminate 替页面执行 close。
 */
export function withFrameOwner(source: string) {
  const cleanup = 'function releaseMediaSdkServerWs(_mediaWs) {';
  let script = substitute(
    source,
    cleanup,
    closePendingFrame.toString() +
      '\n' +
      renderFrame.toString() +
      '\n' +
      cleanup +
      '\n if (_mediaWs) closePendingFrame(_mediaWs);',
  );
  const old = '_mediaSDKServerWs.videoPlayers[i].handleFrame(_mediaSDKServerWs.bitmap.frameDecData, true);';
  const offset = script.indexOf(old);
  const reset = '_mediaSDKServerWs.renderingFlag = false;';
  const end = script.indexOf(reset, offset);
  if (offset < 0 || end < 0) throw new Error('未找到 115 的消费入口');
  const block = script.slice(offset, end + reset.length);
  script = substitute(
    script,
    block,
    `
    }
    const drawing = _mediaSDKServerWs;
    const frame = drawing.bitmap.frameDecData;
    drawing.bitmap = null;
    try { renderFrame(frame, drawing.videoPlayers); }
    finally { drawing.renderingFlag = false; }
  `,
  );
  return script;
}

/**
 * 对照 115 多排一次零毫秒任务的成本。原消息回调已经在页面线程执行，这里同步交付同一张帧，
 * 仍由相同的播放器和句柄保护绘制。可能延长单次消息处理，须同时核验实际输入、卡顿和停止。
 * 只替换 115 分支的一个定时器，保留 YUV、音频、事件、消费确认和原监控重建流程。
 */
export function withImmediateDraw(source: string) {
  const protectedSource = withFrameOwner(source);
  const start = protectedSource.indexOf('case ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA:');
  const end = protectedSource.indexOf('case ACTION_MSG_TYPE.DATA_TYPE.AUDIO_DATA:', start);
  if (start < 0 || end < 0) throw new Error('没有找到可独立验证的绘制分支');
  const original = protectedSource.slice(start, end);
  const direct = substitute(original, 'setTimeout(() => {', '(() => {');
  return substitute(protectedSource, original, substitute(direct, '}, 0);', '})();'));
}
