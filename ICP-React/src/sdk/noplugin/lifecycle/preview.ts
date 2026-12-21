/**
 * 点呼和会议共用的本地预览所有权。上级可以预置同名节点、移动节点或在 onStop 内重开，
 * 因此登记以 DOM 对象和父容器为准。WeakMap 不会让已脱离的连接或节点常驻。
 */
interface Preview {
  parent: Element;
  node: Element;
}
const byLink = new WeakMap<object, Preview>();
const byNode = new WeakMap<Element, object>();

/**
 * createDom 刚返回时调用。仅新节点或仍在原容器的 SDK 预览可转交。
 * 新连接抢先接管后，旧挂断和旧初始化回滚都不能再删除同一个预览。
 */
export function claimPreview(link: object, parent: Element | null, node: Element | null, created: boolean) {
  if (!parent || !node || node.parentNode !== parent) return;
  const previous = byNode.get(node);
  if (!created && (!previous || byLink.get(previous)?.parent !== parent)) return;
  if (previous) byLink.delete(previous);
  byLink.set(link, { parent, node });
  byNode.set(node, link);
}

/** 等待取消、挂载异常和正常结束统一走连接释放。先撤销登记，防止 remove 事件重入本方法。 */
export function releasePreview(link: object) {
  const preview = byLink.get(link);
  if (!preview) return;
  byLink.delete(link);
  const { parent, node } = preview;
  if (byNode.get(node) !== link) return;
  byNode.delete(node);
  if (node.parentNode === parent) node.remove();
}
