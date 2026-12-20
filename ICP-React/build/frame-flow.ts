/**
 * .090 的输出限流只在显式选择的六文件组合中生效。保留 .090 的 112、114、115 数据形状和停止入口，
 * 不改变压缩帧入队、RTP 重排、131 开关或 130 序号。锚点变更时由 replaceOnce 拒绝装配。
 */
import { limitSoftwareCopies, refreshPendingFrame } from '../src/sdk/bridge/frame-flow.ts';
import { replaceOnce } from './replace-once.ts';
import { finishPlayerStop, retireMediaLink } from '../src/sdk/bridge/retire-link.ts';
import { queueYuvDraw, visitYuvPlayers } from '../src/sdk/bridge/yuv-draw.ts';
import { queueVideoDraw } from '../src/sdk/bridge/video-draw.ts';
import { closePendingFrame } from '../src/runtime/media/frame-owner.ts';
import { withPlayerViews } from './player-view.ts';
import { capturePcmListeners, playDecodedPcm } from '../src/sdk/bridge/pcm-delivery.ts';

/**
 * 只保护 .090 解码线程 114 后的本地播放。透传事件、独立字节副本和两种上级分发路径逐字沿用。
 * 通知过程中 onclose 可清掉外层连接。对象不再相同时本包就地结束，不能按相同 cid 寻找新连接。
 */
export function withPcmDelivery(source: string) {
  const connect = 'ICPSDK_Dispatch_NoPlugin.prototype.buildWebsocketCon = function (param, type, hanndleData) {';
  const start = 'case ACTION_MSG_TYPE.DATA_TYPE.AUDIO_DATA:';
  const begin = source.indexOf(start);
  const end = source.indexOf('case ACTION_MSG_TYPE.DATA_TYPE.SEND_RTP_DATA:', begin);
  const branch = source.slice(begin, end);
  const notify = branch.indexOf('if (resultVal.cid)');
  const loop = branch.indexOf('for(let i = 0; i < _mediaSDKServerWs.videoPlayers.length; i++ ) {');
  const body = branch.slice(notify, loop);
  if (
    begin < 0 ||
    end <= begin ||
    notify < 0 ||
    loop <= notify ||
    !body.includes('funcMap[mediadataFuncId](retEvent);') ||
    !body.includes('["onMediaNotify"](retEvent);') ||
    !branch.slice(loop).includes('handleAudioData(resultVal.start, resultVal.size, resultVal.pts, 1);')
  )
    throw new Error('无法核对 114 的通知与播放顺序');
  const helpers = [capturePcmListeners, playDecodedPcm].join('\n');
  const script = replaceOnce(source, connect, connect + '\n' + helpers + '\n');
  const guarded = [
    start + ' {',
    'const pcmOwner = _mediaSDKServerWs;',
    'const pcmListeners = capturePcmListeners(pcmOwner);',
    body,
    'if (pcmOwner === _mediaSDKServerWs) playDecodedPcm(pcmOwner, pcmListeners, resultVal);',
    'break;',
    '}',
  ];
  return replaceOnce(script, branch, guarded.join('\n') + '\n');
}

/**
 * 112 和 115 共用 bitmap，但只有软件像素需要回 130。提取旧 112 里的定时器，保留原渲染和统计体。
 * 参数使用此次绘制的连接，避免同步回调中挂断后，外层变量被原 onclose 置空而中断最终确认。
 */
export function withYuvDraw(source: string) {
  const branch = source.indexOf('case ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA:');
  const begin = source.indexOf('setTimeout(() => {', branch);
  const render = source.indexOf('if (_mediaSDKServerWs && _mediaSDKServerWs.bitmap) {', begin);
  const cleanup = source.indexOf('} finally {', render);
  const end = source.indexOf('}, 0);', cleanup);
  const next = source.indexOf('case ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA:', branch);
  const points = [branch, begin, render, cleanup, end, next];
  if (
    points.some((value, i) => value < 0 || (i > 0 && value <= points[i - 1]!)) ||
    !source.slice(cleanup, end).includes('ackYuvDataConsumed(event.target, resultVal.seq);')
  )
    throw new Error('无法核对 112 定时绘制与 130 消费确认');
  const handler = 'function ackYuvDataConsumed(worker, seq) {';
  const release = 'if (_mediaWs) closePendingFrame(_mediaWs);';
  let script = replaceOnce(source, handler, [queueYuvDraw, visitYuvPlayers, handler].join('\n'));
  script = replaceOnce(script, release, 'if (_mediaWs) _mediaWs.cancelPendingYuv?.();\n' + release);
  const body = withYuvReaders(source.slice(render, cleanup));
  const invoke =
    'queueYuvDraw(_mediaSDKServerWs, (_mediaSDKServerWs) => {\n' +
    body +
    '\n}, () => ackYuvDataConsumed(event.target, resultVal.seq));';
  return replaceOnce(script, source.slice(begin, end + '}, 0);'.length), invoke);
}

/**
 * 在 112 的同步绘制范围内固定本轮播放器。原尺寸登记和 WebGL、2D 两条绘制路径仍用同一对象。
 * 只替换已核对的循环边界，不把 130 移到每位消费者内部，也不更改相邻的 115 处理器。
 */
function withYuvReaders(body: string) {
  const loop = 'for(let i = 0; i < _mediaSDKServerWs.videoPlayers.length; i++ ) {';
  const start = body.indexOf(loop);
  const finish = body.indexOf('_mediaSDKServerWs.renderTimeTotal +=', start);
  const end = body.lastIndexOf('}', finish);
  const item = '_mediaSDKServerWs.videoPlayers[i]';
  const draw = body.slice(start + loop.length, end);
  // 旧循环按下标访问同一对象共三次，分别读取尺寸记录、写回尺寸、取得绘制对象。
  if (
    start < 0 ||
    end <= start ||
    finish < end ||
    draw.split(item).length - 1 !== 3 ||
    !draw.includes('player.handleFrame(frame, true);') ||
    !draw.includes('player.handleYUVData(')
  )
    throw new Error('无法核对 112 的播放器登记与绘制范围');
  const use = replaceOnce(draw, 'let player = ' + item + ';', '').replaceAll(item, 'player');
  return replaceOnce(
    body,
    body.slice(start, end + 1),
    'visitYuvPlayers(_mediaSDKServerWs.videoPlayers, player => {' + use + '});',
  );
}

/** 只替换标准播放路径的停止尾段。保留原无模块分支、调试导出开关、回调次数和返回值。 */
export function withPlayerStop(source: string) {
  const steps = [
    'this==null||this.onStop()',
    '(i=this.pcmPlayer)==null||i.destroy()',
    '(o=this.webVideoCodecsDecoder)==null||o.close()',
    '!this.useWebcodecs&&this.wasmInstance&&this.wasmInstance._StopRTPParse(this.rtpCID)',
    'FA(this,$,Ig).call(this)',
    'this.playerDebug.isSavedReceivedPCM&&this.saveYUVData()',
    'FA(this,$,aI).call(this)',
  ];
  const run = '(' + finishPlayerStop.toString() + ')([' + steps.map((step) => '()=>(' + step + ')').join(',') + '])';
  // 原回调允许同步开下一路。仅拦下同一播放器从回调中递归停止，避免再次通知和回收。
  return withPlayerViews(replaceOnce(source, steps.join(','), 'icpViews.stop(this,()=>' + run + ')'));
}

/** onclose 的原清理段只能出现一次。WeakSet 随本次建链闭包销毁，不按号码永久记录已退会的用户。 */
export function withLinkRetirement(source: string) {
  const handler = '_mediaSDKServerWs.onclose = function (event) {';
  const start = source.indexOf('if (_mediaWssMap.has(event["cid"])) {', source.indexOf(handler));
  const end = source.indexOf('var curTime = cloudICP.util.getCurrentDate();', start);
  const body = source.slice(start, end);
  if (
    start < 0 ||
    end < start ||
    !body.includes('mediaItem["player"].stop();') ||
    !body.includes('releaseMediaSdkServerWs(this);')
  )
    throw new Error('无法核对 .090 断链清理顺序');
  // error 之后的 close 还要进入原重连判断。两处防重入分开，未登记的 error 仍等 close 收尾。
  const wrapped = replaceOnce(
    source,
    handler,
    retireMediaLink.toString() + '\nconst icpRetiring = new WeakSet(), icpFailed = new WeakSet();\n' + handler,
  );
  const call =
    'retireMediaLink(_mediaWssMap, event["cid"], this, icpRetiring, releaseMediaSdkServerWs, () => { MspPlayer = null; })';
  const closed = replaceOnce(wrapped, body, 'if (!' + call + ') return;\n');
  const error = closed.indexOf('_mediaSDKServerWs.onerror = function (event) {');
  const from = closed.indexOf('if (_mediaWssMap.has(event["cid"])) {', error);
  const until = closed.indexOf('// 清除画面', from);
  const action = closed.slice(from, until);
  if (error < 0 || from < error || until < from || !action.includes('_mediaWssMap.delete(event["cid"]);'))
    throw new Error('无法核对 .090 异常清理分支');
  return replaceOnce(
    closed,
    action,
    'if (_mediaWssMap.has(event["cid"]) && !' + call.replace('icpRetiring', 'icpFailed') + ') return;\n',
  );
}

/**
 * 115 保留原尺寸登记、同步消费者与耗时统计，连接参数在回调中遮蔽可被 onclose 置空的外层变量。
 * 只替换已经装配 renderFrame 的分支。两个作用域各自复用同一个清理函数源码，不新增 window 方法。
 */
export function withLatestFrame(source: string) {
  const start = 'ICPSDK_Dispatch_NoPlugin.prototype.buildWebsocketCon = function (param, type, hanndleData) {';
  const close = 'resultVal.frameDecData.close();';
  const release = 'if (_mediaWs) closePendingFrame(_mediaWs);';
  const branch = source.indexOf('case ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA:');
  const next = source.indexOf('case ACTION_MSG_TYPE.DATA_TYPE.AUDIO_DATA:', branch);
  const timer = 'setTimeout(() => {';
  const finish = '}, 0);';
  const begin = source.indexOf(timer, branch);
  const end = source.indexOf(finish, begin);
  const body = source.slice(begin + timer.length, end);
  if (
    branch < 0 ||
    begin < branch ||
    end < begin ||
    next < end ||
    !body.includes('renderFrame(frame, drawing.videoPlayers)')
  )
    throw new Error('无法核对 115 定时绘制与归还入口');
  const helpers = [refreshPendingFrame, queueVideoDraw, closePendingFrame].join('\n');
  let script = replaceOnce(source, start, start + '\n' + helpers + '\n');
  script = replaceOnce(script, release, 'if (_mediaWs) _mediaWs.cancelPendingVideo?.();\n' + release);
  // 同路较新帧沿用原定时任务与丢帧统计，不给 115 增发任何确认消息。
  script = replaceOnce(script, close, 'if (refreshPendingFrame(_mediaSDKServerWs, resultVal)) return;\n' + close);
  const invoke = 'queueVideoDraw(_mediaSDKServerWs, (_mediaSDKServerWs) => {' + body + '}, closePendingFrame);';
  return replaceOnce(script, source.slice(begin, end + finish.length), invoke);
}

/**
 * 在已有软件格式修正与独占转移之后装配。copyTo 目的数组是独立新建的可转移缓冲，
 * 复用原 WASM 输出的发送保护，成功后不回读。即使软件档还没有 WASM 实例，也不能把其堆交给主线程。
 */
export function withCopyLimit(source: string) {
  const start = 'const icpSoftwareFrame = createSoftwareFrameCopy(';
  const finish = '}, () => { g_yuvDropCount++; void triggerDegrade("decode-error"); });';
  const packet =
    '{ type: ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA, seq: g_yuvInFlightSeq, data: data, size: data.byteLength, pts: pts, width: w, height: h }';
  if (!source.includes('function postDecoderOutput(')) throw new Error('软件档复制保护需先装配独占转移');
  let worker = replaceOnce(
    source,
    start,
    limitSoftwareCopies.toString() + '\nconst icpCopier = createSoftwareFrameCopy(',
  );
  worker = replaceOnce(
    worker,
    finish,
    finish +
      '\nconst icpSoftwareFrame = limitSoftwareCopies(icpCopier, YUV_INFLIGHT_TIMEOUT_MS, () => { g_yuvDropCount++; }, () => { void triggerDegrade("decode-error"); });',
  );
  return replaceOnce(
    worker,
    'self.postMessage(' + packet + ');',
    'postDecoderOutput(' + packet + ', wasmInstance?.HEAP8?.buffer, self);',
  );
}
