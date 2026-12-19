/** 仅在 .090 多窗口组合中装配页端视图生命周期。既有挂载与渲染路径、按钮事件和公开方法不变。 */
import { createPlayerViews } from '../src/sdk/bridge/player-view.ts';
import { replaceOnce } from './replace-once.ts';

/** 只在现有节点创建、提示与销毁点插入所有权管理，保留原样式、容器选择以及各资源清理顺序。 */
export function withPlayerViews(source: string) {
  const player = 'const j=class j{constructor(B={}){';
  let result = replaceOnce(source, player, 'const icpViews=(' + createPlayerViews.toString() + ')();' + player);
  const setup = 'FA(this,$,gg).call(this,J),';
  result = replaceOnce(
    result,
    setup,
    setup + 'this.containerBox&&icpViews.track(this,this.statusTextDiv,this.resolutionButton,this.canvas),',
  );
  const controls = 'B.appendChild(I),B.appendChild(i),this.containerBox.appendChild(B)';
  result = replaceOnce(result, controls, controls + ',icpViews.track(this,B)');
  result = replaceOnce(result, 'this.canvas.addEventListener("contextrestored",()=>{', 'icpViews.listen(this,()=>{');
  result = replaceOnce(
    result,
    'setTimeout(()=>{this.statusTextDiv&&(this.statusTextDiv.textContent="")},I)',
    'icpViews.clearLater(this,I)',
  );
  const cleanup = 'FA(this,$,Bg).call(this),this.wasmInstance=null';
  result = replaceOnce(result, cleanup, 'icpViews.release(this),' + cleanup);
  return replaceOnce(
    result,
    'for(;this.containerBox.firstChild;)this.containerBox.removeChild(this.containerBox.firstChild);',
    'icpViews.clear(this);',
  );
}
