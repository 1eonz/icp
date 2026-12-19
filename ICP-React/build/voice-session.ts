/**
 * 为 .090 的语音处理器装配本地取消检查。仅由采集候选调用，保持登录、发包、解码编号、
 * 1006 确定的音频格式与 SSRC、2003/2007 先下行后开麦及 2045 复用采集器的原有分支。
 */
import { observeVoiceOpening } from '../src/sdk/bridge/voice-session.ts';
import { replaceOnce } from './replace-once.ts';

const prototype = 'ICPSDK_Dispatch_NoPlugin.prototype.';

/** 每处必须属于指定原型方法。没有匹配或重复出现时拒绝构建，不能把保护接到其它业务。 */
function editMethod(source: string, key: string, next: string, edit: (method: string) => string) {
  const start = source.indexOf(prototype + key + ' =');
  const end = source.indexOf(prototype + next + ' =', start);
  if (start < 0 || end <= start) throw new Error('缺少语音处理器 ' + key);
  const method = source.slice(start, end);
  return replaceOnce(source, method, edit(method));
}

/** 输出前核对具体的采集实例，避免旧 onData 按同号把上一通语音送入下一通。原发送和数据对象不动。 */
function protectData(method: string) {
  const data = 'onData: videoData => {';
  return replaceOnce(method, data, data + '\nif (_mediaWssMap.get(value.cid)?.capture !== VideoCapture) return;');
}

/** 在原初始化的同步作用域安装检查，失败时仍把原异常交给原处理器。没有新增 await 或信令。 */
function protectStart(method: string, entry: string, switching: boolean, after: string) {
  const init = 'await VideoCapture.init({';
  const begin = 'const finishOpening = observeVoiceOpening(' + entry + ',VideoCapture,' + switching + ');';
  const check = [
    '} catch (error) { finishOpening(undefined); throw error; }',
    'if (!finishOpening(_mediaWssMap.get(value.cid))) return;',
  ].join('\n');
  let output = replaceOnce(method, init, begin + '\ntry {\n' + init);
  output = replaceOnce(output, after, check + '\n' + after);
  return output;
}

/** 适配组呼、点呼和视频采集发送者。原型函数作用域只增加本地检查，不能创建新的全局对象。 */
export function withVoiceSessions(source: string) {
  if (source.includes('cancelVoiceOpening')) throw new Error('重复装配语音采集保护');
  const video = 'hanndleData_3003_3006';
  const group = 'hanndleData_1006';
  const role = 'hanndleData_1011';
  const call = 'hanndleData_2003_2007';
  const resume = 'hanndleData_2045';
  const end = 'stopAllRingingAndCloseConnections_wrequst';
  let result = editMethod(source, video, group, protectData);
  result = editMethod(result, group, role, (method) => {
    const init = 'await VideoCapture.init({';
    const save = 'const wssObj = {';
    const check = 'if (_mediaSDKServerWs.checkOpening?.(VideoCapture) === false) return null;\n';
    const guarded = replaceOnce(protectData(method), init, check + init);
    // 下行分支也声明同名 wssObj。只处理第一个（本端讲话且已等待初始化的分支）。
    const split = guarded.indexOf('} else {', guarded.indexOf(init));
    if (split < 0) throw new Error('找不到组呼上下行边界');
    // 第一处已交出采集器，挂断时本组合还会在播放器内部丢弃迟到流。返回后只问是否继续，不能二次 stop。
    const ready = 'if (_mediaSDKServerWs.checkOpening?.() === false) return null;\n';
    return replaceOnce(guarded.slice(0, split), save, ready + save) + guarded.slice(split);
  });
  result = editMethod(result, role, call, (method) => {
    const select = 'if (value.user === value["speaker"]) {';
    const owner = [
      'const voiceEntry = _mediaWssMap.get(value.cid);',
      'if (voiceEntry?.connect?.readyState !== 1 || voiceEntry.connect.closedByRelease) return;',
      'voiceEntry.connect.cancelVoiceOpening?.();',
    ].join('\n');
    const guarded = replaceOnce(protectData(method), select, owner + '\n' + select);
    // 远端连续换讲话人也会产生新播放器。旧版本只覆盖引用，无法再从挂断入口找到上一个实例。
    const assign = 'obj["player"] = MspPlayer;';
    const changed = replaceOnce(guarded, assign, 'obj["player"]?.stop();\n' + assign);
    return protectStart(changed, 'voiceEntry', true, 'if (_mediaWssMap.has(value["cid"])) {');
  });
  result = editMethod(result, call, resume, (method) =>
    protectStart(protectData(method), 'wssObj', false, 'VideoCapture.start();'),
  );
  result = editMethod(result, resume, end, (method) => {
    const select = 'let VideoCapture = _mediaWssMap.get(value["cid"])["capture"];';
    const read = [
      'const voiceEntry = _mediaWssMap.get(value.cid);',
      'if (!voiceEntry.capture || voiceEntry.connect?.readyState !== 1 || voiceEntry.connect.closedByRelease) return;',
    ].join('\n');
    return protectStart(
      replaceOnce(method, select, read + '\n' + select),
      'voiceEntry',
      false,
      'VideoCapture.start();',
    );
  });

  // 两处收尾时优先撤销尚未登记的抢权采集，再走原线程、通道或已登记采集器的停止顺序。
  const cleanup = 'function releaseMediaSdkServerWs(_mediaWs) {';
  result = replaceOnce(result, cleanup, cleanup + '\n_mediaWs?.cancelVoiceOpening?.();');
  result = editMethod(result, 'stopCaptureByCid_wrequst', 'queryCameraAbility_wrequst', (method) => {
    const get = 'const mediaObj = _mediaWssMap.get(cid);';
    return replaceOnce(method, get, get + '\nmediaObj?.connect?.cancelVoiceOpening?.();');
  });
  const gate = 'return !!(o && o.connect && o.connect.readyState === 1);';
  result = replaceOnce(
    result,
    gate,
    'return !!(o && o.capture === capture && o.connect && o.connect.readyState === 1);',
  );

  // 这几段之间只有原型方法赋值。闭包中共享检查函数，不增加经典脚本的 window 成员。
  const open = prototype + group + ' =';
  const close = prototype + end + ' =';
  result = replaceOnce(result, open, ';(() => {\n' + observeVoiceOpening.toString() + '\n' + open);
  return replaceOnce(result, close, '})();\n' + close);
}
