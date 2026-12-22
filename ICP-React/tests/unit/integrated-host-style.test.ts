/** 模拟样式声明，验证同址多实例、不同属性、重挂和宿主主动接管的释放次序。 */
import { expect, test } from 'vitest';

/** 用带优先级的行内声明模拟 DOM，浏览器回归另行验证实际 CSS 颜色序列化。 */
function host() {
  const declarations = new Map<string, [string, string]>();
  return {
    style: {
      setProperty: (name: string, value: string, priority = '') => declarations.set(name, [value, priority]),
      getPropertyValue: (name: string) => declarations.get(name)?.[0] ?? '',
      getPropertyPriority: (name: string) => declarations.get(name)?.[1] ?? '',
      removeProperty: (name: string) => declarations.delete(name),
    },
  };
}

async function styles() {
  const path = '../../src/sdk/noplugin/player/render/host-style.js';
  return (await import(path)) as {
    useHostStyle: (owner: object, node: object, property: string, value: string) => void;
    releaseHostStyles: (owner: object) => void;
  };
}

test('上级复用容器时最后一名播放器才归还定位，预览独立归还隐藏和黑底', async () => {
  const { useHostStyle, releaseHostStyles } = await styles();
  const node = host();
  node.style.setProperty('position', 'absolute', 'important');
  const old = {},
    active = {},
    preview = {};
  useHostStyle(old, node, 'position', 'relative');
  useHostStyle(old, node, 'position', 'relative');
  useHostStyle(active, node, 'position', 'relative');
  useHostStyle(preview, node, 'display', 'none');
  useHostStyle(preview, node, 'background-color', '#000');
  releaseHostStyles(old);
  expect(node.style.getPropertyValue('position')).toBe('relative');
  releaseHostStyles(preview);
  expect(node.style.getPropertyValue('display')).toBe('');
  expect(node.style.getPropertyValue('background-color')).toBe('');
  releaseHostStyles(active);
  expect(node.style.getPropertyValue('position')).toBe('absolute');
  expect(node.style.getPropertyPriority('position')).toBe('important');
});

test('宿主接管某一属性时不回写过期快照，重挂后只恢复各节点最后一次接管前的值', async () => {
  const { useHostStyle, releaseHostStyles } = await styles();
  const owner = {},
    old = host(),
    next = host();
  useHostStyle(owner, old, 'display', 'none');
  old.style.setProperty('display', 'grid');
  releaseHostStyles(owner);
  expect(old.style.getPropertyValue('display')).toBe('grid');
  useHostStyle(owner, next, 'background-color', 'black');
  next.style.setProperty('background-color', 'blue', 'important');
  useHostStyle(owner, next, 'background-color', 'black');
  releaseHostStyles(owner);
  releaseHostStyles(owner);
  expect(next.style.getPropertyValue('background-color')).toBe('blue');
  expect(next.style.getPropertyPriority('background-color')).toBe('important');
});
