/**
 * 播放窗口和采集预览临时修改宿主行内声明。节点身份决定归属，同名 id 的新容器有独立快照。
 * 只记录实际借用的属性，既不覆盖整段 cssText，也不把宿主尺寸调整或其它控件纳入清理。
 */
const declarations = new WeakMap();
const owned = new WeakMap();

/** 浏览器会将 #000 等值规范化。比较实际写入结果和优先级才能识别宿主后续接管。 */
function read(style, name) {
  return { value: style.getPropertyValue(name), priority: style.getPropertyPriority(name) };
}

function unchanged(entry) {
  const current = read(entry.style, entry.name);
  return current.value === entry.written.value && current.priority === entry.written.priority;
}

/** 同一播放器反复挂载只记一次。同一属性由多路共用时保留首次写入前的原值和优先级。 */
export function useHostStyle(owner, element, name, value) {
  const style = element.style;
  let properties = declarations.get(element);
  if (!properties) {
    properties = new Map();
    declarations.set(element, properties);
  }
  let entries = owned.get(owner);
  if (!entries) {
    entries = new Set();
    owned.set(owner, entries);
  }
  let entry = properties.get(name);
  if (!entry) {
    entry = { properties, style, name, previous: read(style, name), count: 0 };
    properties.set(name, entry);
  } else if (!unchanged(entry)) {
    // 业务主动改过样式，又要求 SDK 重挂时，新的归还目标应当是业务最后设置的值。
    entry.previous = read(style, name);
  }
  style.setProperty(name, value);
  entry.written = read(style, name);
  if (!entries.has(entry)) {
    entries.add(entry);
    entry.count++;
  }
}

/** 最后一名持有者退出才归还。宿主期间自行设置的值优先，不回滚到过期快照。 */
export function releaseHostStyles(owner) {
  const entries = owned.get(owner);
  if (!entries) return;
  owned.delete(owner);
  for (const entry of entries) {
    if (--entry.count > 0) continue;
    entry.properties.delete(entry.name);
    if (!unchanged(entry)) continue;
    const { style, name, previous } = entry;
    if (previous.value) style.setProperty(name, previous.value, previous.priority);
    else style.removeProperty(name);
  }
}
