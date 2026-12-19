/**
 * 仅替换已通过摘要核验的 .090 模块中间缩放和清理点。
 * 原 canvas 尺寸、旋转、比例、黑边与上层播放器入口不变，新增状态只在本 ESM 可见。
 */
import { createVideoSurfaces } from '../src/sdk/bridge/video-surface.ts';
import { replaceOnce } from './replace-once.ts';

/** 对每个已核对的锚点要求恰好一次。构建失败时不生成混有新旧生命周期的模块。 */
export function withVideoSurfaces(source: string) {
  const player = 'const j=class j{constructor(B={}){';
  let result = replaceOnce(source, player, 'const icpSurfaces=(' + createVideoSurfaces.toString() + ')();\n' + player);
  const original =
    'if(P>2||V>2){const _=this._downsampleCanvas||(this._downsampleCanvas=document.createElement("canvas")),p=this._downsampleCtx||(this._downsampleCtx=_.getContext("2d"));(_.width!==w||_.height!==F)&&(_.width=w,_.height=F),p.imageSmoothingEnabled=!0,p.imageSmoothingQuality="high",p.drawImage(B,0,0,w,F),this.canvasCtx.drawImage(_,u,x,J,t)}else this.canvasCtx.drawImage(B,u,x,J,t);this.canvasCtx.restore(),I&&B.close()';
  // 直绘时释放上次缩放使用的表面。异常也要恢复画布变换，防止后续帧在已旋转的基础上再次旋转。
  result = replaceOnce(
    result,
    original,
    'try{if(P>2||V>2)icpSurfaces.draw(this,this.canvasCtx,B,w,F,u,x,J,t);else{icpSurfaces.release(this);this.canvasCtx.drawImage(B,u,x,J,t)}}finally{this.canvasCtx.restore(),I&&B.close()}',
  );
  const dispose = 'Bg=function(){if(this.statusTextDiv&&';
  result = replaceOnce(result, dispose, 'Bg=function(){icpSurfaces.release(this);if(this.statusTextDiv&&');
  // 用户的 onStop 可能抛异常，在它之前先归还暂存表面，原内部销毁仍可重复进入。
  const stop = 'stop(){var B,I,i,o;if(console.log("MspPlayer stop()';
  return replaceOnce(result, stop, 'stop(){icpSurfaces.release(this);var B,I,i,o;if(console.log("MspPlayer stop()');
}
