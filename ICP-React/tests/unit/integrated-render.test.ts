/**
 * WebGL 生命周期测试。通过句柄集合逐一核对浏览器分配与主动删除，避免仅凭画布移出 DOM 推断显存回收。
 * 图像内容、旋转和真实上下文丢失由浏览器用例另测，本文件只负责初始化失败及无扩展的边界。
 */
import { expect, test, vi } from 'vitest';

interface Screen {
  gl: unknown;
  canvas: unknown;
  __frameProgram?: object;
  _createTexture(): object;
  destroy(): void;
}

const source = '../../src/sdk/noplugin/player/utils/webgl.js';
const { default: Renderer } = (await import(source)) as { default: new (canvas: object) => Screen };

/** 模拟一个浏览器分配池。重复释放、跨池误用都必须让断言失败。 */
function handles() {
  const owned = new Set<object>();
  const create = vi.fn(() => {
    const handle = {};
    owned.add(handle);
    return handle;
  });
  const remove = vi.fn((handle: object) => expect(owned.delete(handle)).toBe(true));
  return { owned, create, remove };
}

/** 不提供 WEBGL_lose_context，确保程序、缓冲区和纹理的释放不依赖浏览器扩展。 */
function graphics() {
  const shaders = handles();
  const textures = handles();
  const buffers = handles();
  const programs = handles();
  const gl = {
    isContextLost: vi.fn(() => false),
    createShader: shaders.create,
    deleteShader: shaders.remove,
    createTexture: textures.create,
    deleteTexture: textures.remove,
    createBuffer: buffers.create,
    deleteBuffer: buffers.remove,
    createProgram: programs.create,
    deleteProgram: programs.remove,
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    clear: vi.fn(),
    pixelStorei: vi.fn(),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    useProgram: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    getAttribLocation: vi.fn(),
    vertexAttribPointer: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    activeTexture: vi.fn(),
    texParameteri: vi.fn(),
    bindTexture: vi.fn(),
    getUniformLocation: vi.fn(),
    uniform1i: vi.fn(),
    getExtension: vi.fn(() => null),
  };
  const checkReleased = () => {
    for (const pool of [shaders, textures, buffers, programs]) expect(pool.owned.size).toBe(0);
  };
  return { gl, canvas: { getContext: () => gl }, checkReleased, shaders, textures, buffers, programs };
}

test('YUV 和降级单纹理共享上下文，重复退出也仅归还各自的纹理、程序和缓冲各一次', () => {
  const { gl, canvas, checkReleased, textures, programs, buffers, shaders } = graphics();
  const renderer = new Renderer(canvas);
  expect(shaders.owned.size).toBe(0);
  renderer.__frameProgram = gl.createProgram();
  renderer._createTexture();
  expect(textures.owned.size).toBe(4);
  expect(buffers.owned.size).toBe(2);
  expect(programs.owned.size).toBe(2);
  renderer.destroy();
  renderer.destroy();
  expect(gl.getExtension).toHaveBeenCalledExactlyOnceWith('WEBGL_lose_context');
  expect(renderer.gl).toBeNull();
  expect(renderer.canvas).toBeNull();
  checkReleased();
});

test('程序链接失败、第二张纹理创建失败，半成品不能遗留给未获得实例的调用方', () => {
  const first = graphics();
  first.gl.getProgramParameter = () => false;
  expect(() => new Renderer(first.canvas)).toThrow('链接失败');
  first.checkReleased();
  const second = graphics();
  const create = second.gl.createTexture;
  let count = 0;
  Object.assign(second.gl, { createTexture: () => (++count === 2 ? null : create()) });
  expect(() => new Renderer(second.canvas)).toThrow('纹理创建失败');
  second.checkReleased();
});

test('无可用上下文或上下文已丢失时停止，不调用失效的图形命令，释放旧画布', () => {
  const unavailable = new Renderer({ getContext: () => null });
  unavailable.destroy();
  expect(unavailable.canvas).toBeNull();
  const { canvas, gl } = graphics();
  const renderer = new Renderer(canvas);
  gl.isContextLost.mockReturnValue(true);
  renderer.destroy();
  expect(gl.clear).not.toHaveBeenCalled();
  expect(gl.getExtension).not.toHaveBeenCalled();
  expect(renderer.gl).toBeNull();
  expect(renderer.canvas).toBeNull();
});
