/**
 * 多窗口 .090 视频启动和挂断保护。完整组合配套装入页端与 RTP 线程，处理建链失败、挂载失败和启动中停止。
 * 每代建链只保存本次资源，停止时按端口身份完成本地交接。对外脚本接口、成功路径和 await 次序保持原样。
 */
import { rollbackRegisteredVideo } from '../src/sdk/bridge/retire-link.ts';
import { closeStartingVideoPort, createVideoStopSignal } from '../src/sdk/bridge/worker-stop.ts';
import { replaceOnce } from './replace-once.ts';

/**
 * 只改完整候选的本地停止。复用原 101 的传递端口，两个线程仍按原顺序收到请求并各自保留停止计时器。
 * 页端每次释放均只绑定这一次传给 RTP 的端口，禁止通过连接号查找已换代的 Worker。
 */
function withVideoStopSignal(source: string) {
  const release = 'function releaseMediaSdkServerWs(_mediaWs) {';
  const begin = source.indexOf(release);
  const transport = 'stopMediaWorker(_mediaWs.rtpHandleWorker, {type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP}, 500,';
  const decoder = 'stopMediaWorker(_mediaWs.videoDecodeWorker, {type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP}, 500,';
  const until = source.indexOf(decoder, begin);
  const prefix = source.slice(begin, until);
  if (begin < 0 || until <= begin || !prefix.includes(transport + ' undefined, false);'))
    throw new Error('无法核对 .090 停止顺序');
  const post = 'worker.postMessage(command, [channel.port2]);';
  // 纯语音没有这对线程，保持原单向确认。局部函数只引用独立信号，不通过旧连接查找上级对象。
  const signal =
    'const icpStopSignal = _mediaWs.busnessType === "audioAndVideo" ? (' +
    createVideoStopSignal.toString() +
    ')(!!_mediaWs.videoDecodeWorker) : undefined;';
  const before = '_mediaWs.closedByRelease = true;';
  const marked = replaceOnce(prefix, before, before + '\n' + signal);
  // 只有 RTP 的停止没有 onSettled。解码端在下方显式传入 release，不能把自己的端口也绑定进来。
  const bound = replaceOnce(marked, post, post + '\nif (!onSettled) icpStopSignal?.attach(local);');
  return replaceOnce(replaceOnce(source, prefix, bound), decoder + ' undefined,', decoder + ' icpStopSignal?.release,');
}

/**
 * 只在 RTP 的最终停止分支中拆分「停止接收」和「关闭数据端口」。绝不改动降级重建时的旧端口关闭。
 * 队列销毁和网络关闭在本次消息内完成，不受解码器的加载时间影响。
 */
export function withTransportStopSignal(source: string) {
  const begin = source.indexOf('case ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP: {');
  const end = source.indexOf('break;', begin);
  const body = source.slice(begin, end);
  const confirm = 'workerPort = null;\nconfirmWorkerStop(event, true);';
  if (begin < 0 || end <= begin || !body.includes('_mediaSDKServerWs.close();'))
    throw new Error('无法核对 .090 RTP 停止分支');
  const detached = replaceOnce(body, 'workerPort.close();', 'workerPort.onmessage = null;');
  const completed = [
    'const icpDataPort = workerPort;',
    'workerPort = null;',
    '(' + closeStartingVideoPort.toString() + ')(icpDataPort, event.ports?.[0], g_DecoderWorkerIsReady,',
    '  completed => confirmWorkerStop(event, completed));',
  ];
  return replaceOnce(source, body, replaceOnce(detached, confirm, completed.join('\n')));
}

/**
 * 原连接返回前尚无外部持有者。构造、握手或首次建连同步抛错时，Worker 还没有投递编解码初始化。
 * 按局部引用逐项处理，即使某只线程或已转移的端口不能再关闭，也不能妨碍其它资源退出或覆盖原异常。
 */
function discardUnpublishedVideo(rtp: Worker | null, decoder: Worker | null, channel: MessageChannel | null) {
  for (const step of [
    () => rtp?.terminate(),
    () => decoder?.terminate(),
    () => channel?.port1.close(),
    () => channel?.port2.close(),
  ]) {
    try {
      step();
    } catch {
      // 当前线程和端口未交给上级，不能走按号码挂断或伪造停止确认。异常仍由原入口同步抛出。
    }
  }
}

/** 保持两种线程的构造参数及握手次序，只覆盖 buildWebsocketCon 的同步函数体，不捕获异步处理器。 */
function withWorkerConstruction(source: string) {
  const local = 'let channel = null;';
  const end = 'return _mediaSDKServerWs;';
  const begin = source.indexOf(local);
  const finish = source.indexOf(end);
  const body = source.slice(begin, finish);
  if (
    begin < 0 ||
    finish <= begin ||
    !body.includes("videoDecodeWorker = new Worker('js/worker/video.play.worker.js'") ||
    !body.includes('channel = new MessageChannel();') ||
    !body.includes('type: ACTION_MSG_TYPE.DATA_TYPE.CREATE_WEBSOCKET_TO_BDC,')
  )
    throw new Error('无法核对 .090 专用线程、握手和建链入口');
  const closed = [
    end,
    '} catch (error) {',
    '  if (type === "audioAndVideo" && cloudICP.config?.mode === "explore_more" &&',
    '      (rtpHandleWorker || videoDecodeWorker || channel)) {',
    '    (' + discardUnpublishedVideo.toString() + ')(rtpHandleWorker, videoDecodeWorker, channel);',
    '  }',
    '  throw error;',
    '}',
  ];
  return replaceOnce(replaceOnce(source, local, local + '\ntry {'), end, closed.join('\n'));
}

/**
 * 校验原登记、解码、编码、挂载次序。失败时仍由原 async 打开事件拒绝，业务层不收到合成关闭通知。
 * 仅本地回滚过的连接忽略迟到事件，正常 onerror 后的 onclose 仍决定是否应当重连。
 */
export function withVideoSetup(source: string) {
  const owner = 'const openingOwner = _mediaSDKServerWs;';
  const item = 'const mediaItem = cancelledVideo ? undefined : _mediaWssMap.get(param["cid"]);';
  const start = 'if (MspPlayer !== null) {';
  const decoder = 'if (!_mediaSDKServerWs.skipDecoderStart) videoDecodeWorker.postMessage(params);';
  const encoder = 'if (!_mediaSDKServerWs.skipDecoderStart) videoCapture.setVideoWorker(videoDecodeWorker);';
  const mount = 'if (MspPlayer !== null) MspPlayer.mount();';
  let offset = -1;
  for (const anchor of [owner, item, start, decoder, encoder, mount]) {
    const index = source.indexOf(anchor);
    if (index <= offset || index !== source.lastIndexOf(anchor)) throw new Error('无法核对 .090 登记与挂载顺序');
    offset = index;
  }
  // 不将挂载异常当成正常 onerror。尤其是同号复用后，旧 onerror 仍可能按号码清空新一代的容器。
  const sets = 'const icpRetiring = new WeakSet(), icpFailed = new WeakSet();';
  let script = replaceOnce(source, sets, sets + '\nlet icpVideoRolledBack = false;');
  for (const name of ['onclose', 'onerror']) {
    const handler = '_mediaSDKServerWs.' + name + ' = function (event) {';
    script = replaceOnce(script, handler, handler + '\nif (icpVideoRolledBack) return;');
  }
  // 保留 null 播放器的原失败判断和 1006 合法纯采集分支。只有第一次 postMessage 正常返回才算开始。
  const body = source.slice(source.indexOf(start), offset + mount.length);
  const mark = [
    'if (!_mediaSDKServerWs.skipDecoderStart) {',
    '  videoDecodeWorker.postMessage(params);',
    '  icpDecoderStarted = true;',
    '}',
  ];
  const guarded = [
    'const icpSetupPlayer = MspPlayer;',
    'const icpPreview = openingOwner.icpSetupPreview;',
    'if (icpPreview) delete openingOwner.icpSetupPreview;',
    'let icpDecoderStarted = false;',
    'try {',
    replaceOnce(body, decoder, mark.join('\n')),
    '} catch (error) {',
    '  if (cloudICP.config.mode === "explore_more") {',
    '    (' +
      rollbackRegisteredVideo.toString() +
      ')(openingOwner, param.rsp, mediaItem, icpSetupPlayer, icpDecoderStarted, () => {',
    '      icpVideoRolledBack = true;',
    '      videoCapture = null;',
    '      rtpHandleWorker = videoDecodeWorker = channel = null;',
    '      retireMediaLink(_mediaWssMap, openingOwner.cid, openingOwner, icpRetiring, releaseMediaSdkServerWs,',
    '        () => { if (MspPlayer === icpSetupPlayer) MspPlayer = null; }, mediaItem);',
    '    }, icpPreview);',
    '  }',
    '  throw error;',
    '}',
  ];
  const setup = replaceOnce(script, body, guarded.join('\n'));
  return withWorkerConstruction(withVideoStopSignal(setup));
}
