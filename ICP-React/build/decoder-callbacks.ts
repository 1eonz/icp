/**
 * 只在核对过的 .090 页端替换回调登记与释放。原活跃播放器集合、恢复顺序、
 * RTP 解析器、加载失败返回和内联 WASM 保持原样，任一锚点不唯一即停止构建。
 */
import { createDecoderCallbacks } from '../src/sdk/bridge/decoder-callbacks.ts';
import { replaceOnce } from './replace-once.ts';

/** 将转发器限制在播放器模块作用域，保留 zA 原 try/catch 与成功后登记流程。 */
export function withDecoderCallbacks(source: string) {
  const registry = 'const pA=new Set;let wI=null;';
  const init =
    'this._callbackPtrs||(this._callbackPtrs={video:B.addFunction(this.handleYUVData,"viiiiii"),' +
    'audio:B.addFunction(this.handleAudioData,"viii"),demux:B.addFunction(this.handleDemuxData,"viiii")}),' +
    'B._InitDecoder(this.decodeMode,this._callbackPtrs.video,this._callbackPtrs.audio,this._callbackPtrs.demux)';
  let result = replaceOnce(
    source,
    registry,
    registry + 'const icpDecoder=(' + createDecoderCallbacks.toString() + ')();',
  );
  result = replaceOnce(result, init, 'icpDecoder.activate(B,this)');
  // 包括尚未收到加载结果就挂断的分支。先解除堆回调与透传引用，避免后续画布释放异常阻止解绑。
  const dispose = 'aI=function(){';
  result = replaceOnce(
    result,
    dispose + 'FA(this,$,Bg).call(this)',
    dispose +
      'icpDecoder.release(this.wasmInstance,this),this._pendingRtp=null,' +
      'this.audioDataUploadCallbackFunc=null,this.audioDataUploadParam=null,FA(this,$,Bg).call(this)',
  );
  // 透传允许上级同步挂断。返回时原 PCM 输出和 onPlay 已被销毁，仍由原 finally 释放这次 RTP 分配。
  const notify = 'this.audioDataUploadCallbackFunc(this.audioDataUploadParam));';
  result = replaceOnce(result, notify, notify + 'if(this.stopStatus)return;');
  return replaceOnce(result, 'o._free(w)}}this.onPlay()}', 'o._free(w)}}if(!this.stopStatus)this.onPlay()}');
}
