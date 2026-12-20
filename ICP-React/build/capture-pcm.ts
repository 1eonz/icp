/**
 * 只对 .090 录音器三种 onProcess 时长参数和 VideoCapture 麦克风的分包计算做局部替换。
 * 不接触解码器、文件播放策略、录音导出、WASM 编码参数或上层回调顺序。
 */
import { createCaptureDuration, sendCapturePcm } from '../src/sdk/audio/capture-pcm.ts';
import { replaceOnce } from './replace-once.ts';

/** 固定原算法的输入输出边界。新的打包变量、不同分包长度或重复装配都应触发人工复核。 */
export function withCapturePcm(source: string) {
  if (source.includes('icpCaptureDuration')) throw new Error('重复装配上行 PCM 计算');
  // 分包函数要沿用 processAudioStream 创建的本代判定，不允许单独注入一个没有来源的 icpInput。
  if (!source.includes('const icpInput=icpCaptureGuard.input(this);')) throw new Error('上行 PCM 缺少采集生命周期');
  const recorder = 'class zI{constructor(B={})';
  const adapter =
    'const icpCaptureDuration=(' + createCaptureDuration.toString() + ')();\n' + sendCapturePcm.toString() + '\n';
  let output = replaceOnce(source, recorder, adapter + recorder);
  for (const variable of ['F', 'R', 'D']) {
    const callback =
      'this.onProcess([' +
      variable +
      '],this._calculatePowerLevel(' +
      variable +
      '),this._calculateDuration(),this.config.sampleRate,this.pcmBuffer.length-1)';
    output = replaceOnce(
      output,
      callback,
      callback.replace('this._calculateDuration()', 'icpCaptureDuration(this.pcmBuffer,this.config.sampleRate)'),
    );
  }
  const packet = [
    'const t=160,u=this._pcmRemainder||new Int16Array(0),x=new Int16Array(u.length+J.length);',
    'x.set(u,0),x.set(J,u.length);let Z=0;for(;Z+t<=x.length;){',
    'const P=x.slice(Z,Z+t),V=new Uint8Array(P.buffer),_=this.wasmInstance._malloc(t*2);',
    'try{this.wasmInstance.HEAP8.set(V,_),this.wasmInstance._EncodePcm(_,t*2,this.ssrcAudio,this.audioOutputFormat)}',
    'finally{this.wasmInstance._free(_)}Z+=t}this._pcmRemainder=x.slice(Z)',
  ].join('');
  output = replaceOnce(output, packet, 'sendCapturePcm(this,J,icpInput)');
  // 同一采集器可在 2045 重新开麦。只在明确 stop 时撤掉未编码的旧尾部，不刷新补零包，
  // 不截断本代录音或影响持续采集中的分包、换设备和静默切换。
  const stop = 'this.showTips(e.MESSAGES[this.lang].STOP_RECORDING';
  return replaceOnce(output, stop, 'this._pcmRemainder=undefined;' + stop);
}
