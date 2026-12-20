/**
 * 只在已校验 .090 播放器的内部 WebGL 路径借用软件帧。未启用流量保护的组合维持原件。
 * 页端 2D 降级分支由 VideoFrame 构造器接收像素，不经过这里。采集预览也不经过 handleYUVData。
 */
import { createYuvUpload } from '../src/sdk/bridge/yuv-upload.ts';
import { replaceOnce } from './replace-once.ts';

/** 核对三平面读取位置和来源分支后再装配，防止换版后把 WASM 堆视图或录制缓存当作独占软件帧。 */
export function withYuvUpload(source: string) {
  const player = 'const j=class j{constructor(B={}){';
  const branch = 'case 0:R=this.wasmInstance.HEAP8.subarray(B,B+I),a=new Uint8Array(R);break;case 1:a=';
  const end = ';break}let h=a;if(this.rotationAngle!=0)';
  const planes = ['i.subarray(0,R)', 'i.subarray(R,R+a)', 'i.subarray(R+a,i.length)'];
  const start = source.indexOf('renderImg(B,I,i,o="contain"){let D=this.gl;');
  const stop = source.indexOf('D.drawArrays(D.TRIANGLE_STRIP,0,4)', start);
  const body = source.slice(start, stop);
  if (
    start < 0 ||
    stop <= start ||
    !source.slice(0, start).includes('class vI{constructor(B)') ||
    body.split('D.texImage2D(').length !== 4 ||
    !planes.every((plane) => body.includes('D.UNSIGNED_BYTE,' + plane + ')'))
  )
    throw new Error('无法核对 .090 WebGL 的三个同步上传平面');
  const prepare = 'const icpYuvUpload=(' + createYuvUpload.toString() + ')(vI.prototype);\n';
  const script = replaceOnce(source, player, prepare + player);
  return replaceOnce(script, branch + 'new Uint8Array(B)' + end, branch + 'icpYuvUpload(this,B,I,o,D)' + end);
}
