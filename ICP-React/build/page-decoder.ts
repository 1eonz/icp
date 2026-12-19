/** 仅装配多窗口 .090 页端 lA。所有替换依赖已核验的原件摘要及唯一锚点，保留原编解码偏好与降级条件。 */
import { createPageDecoders } from '../src/sdk/bridge/page-decoder.ts';
import { replaceOnce } from './replace-once.ts';

/** 能力查询无法撤销，在恢复点拦下已关闭实例。仅抑制退出后的结果，存活实例保留原错误与调用时序。 */
export function withPageDecoder(source: string) {
  const header = 'class lA{constructor(B={}){';
  let result = replaceOnce(source, header, 'const icpPageDecoder=(' + createPageDecoders.toString() + ')();' + header);
  // .090 的 audioAndVideo 通道明确由 Worker 解码。该分支原本也不加载页端 WASM，
  // handleDemuxData 在没有 WASM 时直接返回，只接收已解码的 112、114 或 115。
  // 保留 useWebcodecs 和 decodeMode 供原画布及建链读取，只有本地原生解码器无需再配置一份。
  result = replaceOnce(
    result,
    'this.useWebcodecs&&FA(this,$,_I).call(this)',
    'this.useWebcodecs&&!this.audioDecodedInWorker&&FA(this,$,_I).call(this)',
  );
  const stopped = 'if(icpPageDecoder.stopped(this))return;';
  const support = ',!D)throw new Error("webcodecs not support dataType(';
  // 原 if 条件前半段是带 await 的逗号表达式。把查询和结果判断拆开，中间检查是否已经退出。
  result = replaceOnce(
    result,
    support,
    ',icpPageDecoder.stopped(this))return;if(!D)throw new Error("webcodecs not support dataType(',
  );
  const failure = 'catch(w){const F=this.getErrorMessage(w);';
  result = replaceOnce(result, failure, 'catch(w){' + stopped + 'const F=this.getErrorMessage(w);');
  result = replaceOnce(
    result,
    'output:w=>{try{this.isFrameValid(w)',
    'output:w=>{try{' + stopped + 'this.isFrameValid(w)',
  );
  const error = 'async handleDecoderError(B){var D;';
  result = replaceOnce(result, error, error + stopped);
  // 原生报错后可能先 reset 再重新查询能力。两次等待期间都允许上级同步停止，不能再报恢复成功。
  result = replaceOnce(
    result,
    'await this.reset();const w=await this.init(',
    'await this.reset();' + stopped + 'const w=await this.init(',
  );
  const recovery = 'this.strSystemType,this.frameCallback);this.onStatusChange({status:w?';
  result = replaceOnce(
    result,
    recovery,
    'this.strSystemType,this.frameCallback);' + stopped + 'this.onStatusChange({status:w?',
  );
  const close =
    'async close(){this.decoder&&this.decoder.state!=="closed"&&(await this.decoder.flush(),' +
    'this.decoder.close(),this.decoder=null,this.isConfigured=!1,this.keyFrameReceived=!1)}';
  return replaceOnce(result, close, 'async close(){await icpPageDecoder.close(this)}');
}
