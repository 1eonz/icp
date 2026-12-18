/** 精确匹配已审核的唯一语句。拒绝静默跳过或批量替换其它版本的同名实现。 */
export function replaceOnce(source: string, anchor: string, replacement: string) {
  const first = source.indexOf(anchor);
  if (!anchor || first < 0 || source.indexOf(anchor, first + 1) >= 0) throw new Error('候选装配位置不唯一 ' + anchor);
  return source.slice(0, first) + replacement + source.slice(first + anchor.length);
}
