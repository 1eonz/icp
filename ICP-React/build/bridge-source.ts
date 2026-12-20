/**
 * 免插件 .090 多窗口的建链、帧归还和线程停止装配。独立构建与受控浏览器实验复用同一组转换。
 * 只接受经过调用方 SHA-256 验证的原文件。入口、确认点和历史拼写必须唯一，不能拼到其它版本。
 * 导入函数须自包含，Node 原生去类型后使用函数原文嵌入原局部作用域，旧页面不额外引入脚本。
 */
import { closePendingFrame, renderFrame } from '../src/runtime/media/frame-owner.ts';
import { installOpeningRelease } from '../src/runtime/media/opening-release.ts';
import { bindMediaOpening } from '../src/sdk/bridge/media-opening.ts';
import { guardDecoderShutdown } from '../src/sdk/bridge/decoder-lifecycle.ts';
import { confirmWorkerStop, stopMediaWorker } from '../src/sdk/bridge/worker-stop.ts';
import { replaceOnce as substitute } from './replace-once.ts';

/**
 * 只处理已核对的 3003/3006 函数体。先由 SDK 创建预览，再由当前连接登记所有权。
 * 不能等到 init 前才登记，构造函数本身也可能抛错或同步要求挂断。上级已有的同名节点仍归上级。
 */
function withVideoWaiting(body: string) {
  // 旧处理器即使被提前挂断，也要完成原来最多 3 秒的 DOM 等待并在超时时通知上级。
  // 此处只标记等待，后面的原 readyState 判断会阻止已取消的连接创建新对象。
  const dom = 'if (!(await cloudICP.dispatch.noplugin.waitForDom(playerContainerID))) {';
  // 预览先归等待记录管理。播放器登记时只将本次实际新建的节点交给外层，供同步挂载失败时撤回。
  const declaration = 'let captureContainerID = null;';
  const scoped = substitute(body, declaration, declaration + '\nlet icpNewPreview;');
  const marked = substitute(scoped, dom, '_mediaSDKServerWs.checkOpening?.(undefined, "wait");\n' + dom);
  const create = 'captureContainerID = cloudICP.dispatch.noplugin.createDom(playerContainerID);';
  const preview = substitute(
    marked,
    create,
    [
      'const ownsNewPreview = _mediaSDKServerWs.checkOpening && !document.getElementById("captureContainer_" + playerContainerID);',
      create,
      'if (ownsNewPreview) {',
      '  const parent = document.getElementById(playerContainerID);',
      '  const node = document.getElementById(captureContainerID);',
      '  if (parent && node?.parentNode === parent) {',
      '    icpNewPreview = { parent, node };',
      '    if (!_mediaSDKServerWs.checkOpening(undefined, "wait", icpNewPreview)) return null;',
      '  }',
      '}',
    ].join('\n'),
  );
  // 初始化前可能执行上级提供的采集方法。先交出采集器，绑定完成后仍要核对本代是否有效。
  const gate = 'bindCaptureSendGate(VideoCapture, value["cid"]);';
  const capture = 'if (_mediaSDKServerWs.checkOpening?.(VideoCapture, "wait") === false) return null;\n';
  const guarded = substitute(preview, gate, capture + gate);
  const probe = 'await cloudICP.dispatch.noplugin.checkVideoDecodeSupport(mspPlayConfig);';
  const registered = '_mediaWssMap.set(value["cid"], wssObj);';
  const handoff = substitute(
    guarded,
    registered,
    registered + '\nif (icpNewPreview) _mediaSDKServerWs.icpSetupPreview = icpNewPreview;',
  );
  return substitute(
    handoff,
    probe,
    'if (_mediaSDKServerWs.checkOpening?.(undefined, "wait") === false) return null;\n' + probe,
  );
}

/**
 * 取消后旧处理器的 null 可能晚于下一次同号开通，onclose 也可能已经将外层变量置空。
 * 用 await 前的连接身份判断是否已经清理。保留原失败日志，跳过跨代查表和第二次释放。
 * 1006 纯语音只有采集时合法返回 null，必须继续执行原有的登记判定。
 */
function withCancelledVideoResult(source: string) {
  const open = 'MspPlayer = await hanndleData(_mediaSDKServerWs, param, mspPlayConfig);';
  const owner = substitute(
    source,
    open,
    [
      'const openingOwner = _mediaSDKServerWs;',
      open,
      'const cancelledVideo = MspPlayer === null && openingOwner.busnessType === "audioAndVideo" &&',
      '    openingOwner.skipDecoderStart && openingOwner.closedByRelease;',
    ].join('\n'),
  );
  const lookup = 'const mediaItem = _mediaWssMap.get(param["cid"]);';
  const guarded = substitute(
    owner,
    lookup,
    'const mediaItem = cancelledVideo ? undefined : _mediaWssMap.get(param["cid"]);',
  );
  const cleanup = 'releaseMediaSdkServerWs(_mediaSDKServerWs);';
  return substitute(guarded, cleanup, 'if (!cancelledVideo) ' + cleanup);
}

/**
 * 原处理器局部的采集实例在登记前外部不可见。只在 3003/3006 中声明所有权并检查异步返回后的代次。
 * cancelVideo 只在有采集保护的完整组合启用。取消仍返回原来的 null，不伪造媒体通知或服务器回执。
 */
export function withOpeningChecks(source: string, cancelVideo = false) {
  const start = source.indexOf('ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_3003_3006 =');
  const end = source.indexOf('ICPSDK_Dispatch_NoPlugin.prototype.hanndleData_1006 =', start);
  if (start < 0 || end <= start) throw new Error('缺少 .090 处理器');
  let body = source.slice(start, end);
  if (cancelVideo) body = withVideoWaiting(body);
  // 完整组合在构造后已经登记本路，迟到轨道由播放器采集保护处理。init 返回后不可再次 stop。
  // 没有采集保护的对照仍须在两个位置传回原采集器，才能收回 stop 后迟到的设备。
  const check = 'if (_mediaSDKServerWs.checkOpening?.() === false) return null;\n';
  const capture = 'if (_mediaSDKServerWs.checkOpening?.(VideoCapture) === false) return null;\n';
  for (const step of ['await VideoCapture.init(', 'VideoCapture.start();']) {
    body = substitute(body, step, (cancelVideo ? check : capture) + step);
  }
  // 开始构造播放器后，原逻辑将同步把实例写入媒体表。此时的重入挂断要等到挂载后交给原关闭入口。
  const commit = 'if (_mediaSDKServerWs.checkOpening?.(undefined, "commit") === false) return null;\n';
  const play = 'MspPlayer = new window.MspPlayer(mspPlayConfig);';
  body = substitute(body, play, (cancelVideo ? commit : check) + play);
  const updated = source.slice(0, start) + body + source.slice(end);
  return cancelVideo ? withCancelledVideoResult(updated) : updated;
}

/**
 * 限定在多窗口 115 页端消费分支。保留原定时调度和各容器尺寸登记，最后一位同步消费者返回后归还帧。
 * 断开入口要在连接引用被置空前抢先归还还没开始绘制的帧，不能依赖 terminate 替页面执行 close。
 */
export function withFrameOwner(source: string) {
  const cleanup = 'function releaseMediaSdkServerWs(_mediaWs) {';
  const connect = 'ICPSDK_Dispatch_NoPlugin.prototype.buildWebsocketCon = function (param, type, hanndleData) {';
  // 辅助函数仅在原释放、建连函数内可见，避免经典脚本向上级 window 写入新的同名方法。
  let script = substitute(
    source,
    cleanup,
    cleanup + '\n' + closePendingFrame.toString() + '\n if (_mediaWs) closePendingFrame(_mediaWs);',
  );
  script = substitute(script, connect, connect + '\n' + renderFrame.toString() + '\n');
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
 * 用专用端口确认替换原「发 101、立即 terminate」两句。只改局部回收路径，不接触旧业务请求和共享线程。
 * 返回值、两条引用置空、MessageChannel 关闭仍由原函数同步处理。诊断回调仅用于本地测试响应。
 */
export function withPageShutdown(source: string, diagnose = false) {
  const cleanup = 'function releaseMediaSdkServerWs(_mediaWs) {';
  let script = substitute(source, cleanup, cleanup + '\n' + stopMediaWorker.toString() + '\n');
  for (const command of ['videoDecodeWorker.postMessage(params);', 'videoCapture.setVideoWorker(videoDecodeWorker);']) {
    script = substitute(script, command, 'if (!_mediaSDKServerWs.skipDecoderStart) ' + command);
  }
  for (const key of ['rtpHandleWorker', 'videoDecodeWorker']) {
    const worker = '_mediaWs.' + key;
    const send = worker + '.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP });';
    const terminate = worker + '.terminate();';
    const start = script.indexOf(send);
    const end = script.indexOf(terminate, start);
    if (start < 0 || end < start || script.slice(start + send.length, end).trim())
      throw new Error('无法核对原主动停止顺序 ' + key);
    const observer = diagnose ? 'reason => window.stopResults.push(reason)' : 'undefined';
    const unstarted = key === 'videoDecodeWorker' ? '_mediaWs.skipDecoderStart === true' : 'false';
    const call =
      'stopMediaWorker(' +
      worker +
      ', {type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP}, 500, ' +
      observer +
      ', ' +
      unstarted +
      ');';
    script = substitute(script, script.slice(start, end + terminate.length), call);
  }
  return script;
}

/** 仅在已核对的多窗口免插件模式启用建链状态管理。适配器和状态表只在闭包内，旧命名空间不增加成员。 */
export function withMediaBridge(source: string, voice = false, cancelVideo = false) {
  if (cancelVideo && !voice) throw new Error('提前释放视频等待需要采集保护接管迟到的设备');
  const script = withPageShutdown(withFrameOwner(withOpeningChecks(source, cancelVideo)));
  const enabled = '() => typeof cloudICP !== "undefined" && cloudICP?.config?.mode === "explore_more"';
  // 语音组呼只有本端讲话时可以没有播放器。按原 map 键和连接、采集实例的身份判断，不以非空代替。
  const registration = voice
    ? ', (cid,link,capture)=>{const item=_mediaWssMap.get(cid);return !!capture && item?.capture===capture && item.connect===link && link.readyState===1 && !link.closedByRelease;}'
    : '';
  return (
    script +
    '\n;(' +
    bindMediaOpening.toString() +
    ')(ICPSDK_Dispatch_NoPlugin.prototype, (' +
    installOpeningRelease.toString() +
    '), releaseMediaSdkServerWs, ' +
    enabled +
    registration +
    ');\n'
  );
}

/**
 * 给原 CMD_STOP 分支增加一次本地回报。RTP 线程关闭原 WebSocket 和队列，解码线程等待已有初始化，
 * 拆下收包端口并等候 WebCodecs 的异步关闭。自愈直接调用没有 ports，保留旧清理及重建顺序。
 */
export function withWorkerShutdown(source: string, decoder: boolean) {
  const begin = 'case ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP: {';
  const pos = source.indexOf(begin);
  if (pos < 0) throw new Error('没有找到专用线程的停止分支');
  const end = decoder ? 'g_yuvStatTime = 0;' : 'workerPort = null;';
  const tail = source.slice(pos);
  if (tail.indexOf(end) < 0 || tail.indexOf(end) > tail.indexOf('break;')) throw new Error('无法确认停止分支末尾');
  const confirmed = substitute(tail, end, end + '\nconfirmWorkerStop(event, true);');
  let script = source.slice(0, pos) + confirmed;
  script = substitute(script, begin, begin + '\n' + confirmWorkerStop.toString() + '\n');
  if (!decoder) {
    // 建连尚未完成时可能没有 WebSocket。清空接收缓冲并停止分派，避免关闭事件和迟到包重入本次停止。
    const socket = '_mediaSDKServerWs.close();';
    const start = script.indexOf(begin);
    const stopEnd = script.indexOf('break;', start);
    const original = script.slice(start, stopEnd);
    const replacement = [
      'if (_mediaSDKServerWs) {',
      '  if (event.ports?.length) {',
      '    _mediaSDKServerWs.onmessage = null;',
      '    _mediaSDKServerWs.msgBuffer.length = 0;',
      '  }',
      '  _mediaSDKServerWs.close();',
      '}',
    ].join('\n');
    return substitute(script, original, substitute(original, socket, replacement));
  }
  const error = "console.error('[' + getCurrentDate() + '][W.Decoder] stop cleanup error:', error);";
  script = substitute(script, error, 'confirmWorkerStop(event,false);' + error);
  script = substitute(
    script,
    begin,
    begin + 'if(event.ports?.length && workerPort){workerPort.onmessage=null;workerPort.close();workerPort=null;}',
  );
  script = substitute(
    script,
    '                        tmpVideoDecoder.close();',
    'if (event.ports?.length) await tmpVideoDecoder.close(); else tmpVideoDecoder.close();',
  );
  return (
    script +
    '\nself.onmessage = (' +
    guardDecoderShutdown.toString() +
    ')(self.onmessage, ACTION_MSG_TYPE.DATA_TYPE);\n'
  );
}
