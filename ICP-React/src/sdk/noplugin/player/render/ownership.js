/**
 * 渲染器、状态提示、控制按钮与画布归属于具体播放器。构造失败和正常停止共享这一出口。
 * 上级可能立刻复用容器，必须通过实际对象撤销旧资源，不能按容器 ID 清空整块 DOM。
 */
import { finishPlayerStop } from '../../../bridge/retire-link.ts';
import { createPlayerViews } from '../../../bridge/player-view.ts';
import { releaseSurface } from './canvas.js';

// 只有初始化完成的播放器才登记容器。挂载失败不会让仍在显示的窗口失去自己的归属。
export const mountedPlayers = new WeakMap();
export const playerViews = createPlayerViews();
const controls = new WeakMap();

/** 宿主可能单独保留按钮引用。解除监听和移除节点分开登记，避免旧按钮点击后操作已关闭的播放器。 */
export function trackControl(player, release) {
  let tasks = controls.get(player);
  if (!tasks) {
    tasks = [];
    controls.set(player, tasks);
  }
  tasks.push(release);
}

/**
 * 先撤监听再销毁图形对象，逐项执行，即使一项抛错也要归还后续资源。
 * clearResize 由播放器提供，负责取消防抖任务、释放临时画布和重绘副本；返回时不再保留播放器引用。
 */
export function releasePlayerRender(player, clearResize) {
  const { resolutionButton, canvas, video, containerBox, statusTextDiv, resizeObserver, gl, nv12Render } = player;
  const controlTasks = controls.get(player) || [];
  controls.delete(player);
  finishPlayerStop([
    ...controlTasks,
    () => resolutionButton?.remove(),
    () => playerViews.release(player),
    () => statusTextDiv?.remove(),
    () => resizeObserver?.disconnect(),
    clearResize,
    () => {
      if (player.__glRecoverTimer != null) clearTimeout(player.__glRecoverTimer);
      player.__glRecoverTimer = null;
    },
    () => player.__removeGLListener?.(),
    () => {
      if (nv12Render) nv12Render.dispose();
      else gl?.destroy();
    },
    () => canvas?.remove(),
    () => {
      if (!canvas) return;
      // 从 DOM 移除不会立即归还位图。即使缩放或观察器销毁失败，也要单独把本路画布尺寸清零。
      canvas.width = 0;
      canvas.height = 0;
    },
    () => releaseSurface(player),
    () => {
      if (!video) return;
      video.src = '';
      video.load();
    },
    () => {
      if (mountedPlayers.get(containerBox) === player) mountedPlayers.delete(containerBox);
      player.statusTextDiv = player.resolutionButton = player._controls = null;
      player.__renderMode = player.__removeGLListener = player.__glLossCanvas = null;
      player.nv12Render = player.video = player.canvas = player.gl = null;
      player.containerBox = player.containerBoxId = player.resizeObserver = null;
    },
  ]);
}
