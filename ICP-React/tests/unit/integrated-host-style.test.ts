/** 模拟样式声明，验证同址多实例、分辨率切换、重挂和宿主主动接管的释放次序。 */
import { expect, test, vi } from 'vitest';

// 此处只使用播放器的布局方法，不加载浏览器专用的编码器与 WASM 二进制。
vi.mock('icp:page-codec', () => ({ default: vi.fn() }));
vi.mock('icp:page-binary', () => ({ default: new Uint8Array() }));
const playerPath = '../../src/sdk/noplugin/player/player/video-player.js';
const { MspPlayer } = await import(playerPath);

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

/** 联调台采用百分比上限，布局换列时交给浏览器重新计算。释放要归还原声明，包含原优先级。 */
test('标记的监控格切换分辨率时持续受窗口约束，挂断后归还宽高', async () => {
  const { releaseHostStyles } = await styles();
  const box = { ...host(), dataset: { icpResolution: 'bounded' } };
  box.style.setProperty('width', '100%', 'important');
  const player = Object.assign(Object.create(MspPlayer.prototype), { containerBox: box });
  for (const [width, height] of [
    [2560, 1440],
    [352, 288],
    [2560, 1440],
  ]) {
    player.changeVideResolution(width, height);
    expect(box.style.getPropertyValue('width')).toBe(`min(100%, ${width}px)`);
    expect(box.style.getPropertyValue('height')).toBe(`min(100%, ${height}px)`);
  }
  releaseHostStyles(player);
  expect(box.style.getPropertyValue('width')).toBe('100%');
  expect(box.style.getPropertyPriority('width')).toBe('important');
  expect(box.style.getPropertyValue('height')).toBe('');
});

/** 未约定尺寸上限的旧上级可能依赖固定像素，即使外层窗口较小也不能改写其行为。 */
test('旧上级未参与工作台约定时仍以像素调整容器', () => {
  const box = { style: { width: '100%', height: '100%' }, parentElement: { clientWidth: 250, clientHeight: 140 } };
  const player = Object.assign(Object.create(MspPlayer.prototype), { containerBox: box });
  player.changeVideResolution(2560, 1440);
  expect(box.style).toEqual({ width: '2560px', height: '1440px' });
});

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
