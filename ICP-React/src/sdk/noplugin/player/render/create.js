/**
 * 页端画布和状态控件的初始化。容器由上级提供，播放器只持有自己创建的子节点。
 * 每个资源创建后立即登记在本路实例上，给构造失败时的统一清理保留依据。
 */
import { v4 as uuidv4 } from 'uuid';
import WebglScreen from '../utils/webgl.js';
import { playerViews, trackControl } from './ownership.js';

/** 解析节点或原 ID，记下容器原始身份以支持宿主重建。沿用旧异常文本方便上级定位。 */
function resolveHost(player, containerBox) {
  // 容器验证和设置
  if (!containerBox) {
    throw new Error('Container box is required');
  }

  if (containerBox instanceof Element) {
    player.containerBox = containerBox;
  } else if (typeof containerBox === 'string') {
    player.containerBox = document.getElementById(containerBox);
    if (!player.containerBox) {
      throw new Error(`Container element with id "${containerBox}" not found`);
    }
  } else {
    throw new Error('Container box must be an Element or valid element ID');
  }
  // 记下容器 id：容器被页面重建后按 id 重新挂载画布（见 #ensureMounted）
  player.containerBoxId = player.containerBox.id || null;
}

/** 状态文本和画布分别挂载，提示层不拦截上级的点击操作。 */
function createStatus(player) {
  // 设置容器为相对定位
  player.containerBox.style.position = 'relative';

  // 创建状态文本显示层
  player.statusTextDiv = document.createElement('div');
  Object.assign(player.statusTextDiv.style, {
    position: 'absolute',
    bottom: '60px',
    left: '20px',
    color: '#fff',
    fontSize: '16px',
    zIndex: '1',
    textShadow: '2px 2px 4px rgba(0,0,0,0.5)',
    pointerEvents: 'none',
  });
  player.containerBox.appendChild(player.statusTextDiv);
}

/** 只为原 demo_wssflow_enable 标记创建分辨率按钮，保持旧版五档顺序与全局编号。 */
function createResolutionButton(player) {
  // 创建“改变分辨率”按钮
  player.resolutionButton = document.createElement('button');
  Object.assign(player.resolutionButton.style, {
    position: 'absolute',
    bottom: '5px',
    right: '5px',
    padding: '8px 16px',
    backgroundColor: '#F0F0F0',
    color: '#000000',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
    zIndex: '1',
  });
  player.resolutionButton.textContent = '改变分辨率';
  player.containerBox.appendChild(player.resolutionButton);

  const resolutions = {
    1: { width: 2560, height: 1440 },
    2: { width: 1920, height: 1080 },
    3: { width: 1280, height: 720 },
    4: { width: 720, height: 480 },
    5: { width: 352, height: 288 },
  };
  window.WINDOW_RESOLUTION_INDEX = 1;
  const button = player.resolutionButton;
  /** 历史方法名 changeVideResolution 和页面级轮换下标是现有宿主使用的接口。 */
  function changeResolution() {
    if (!player.changeVideResolution) {
      console.error('setCanvasSize method is not defined');
      return;
    }
    const index = window.WINDOW_RESOLUTION_INDEX;
    const { width, height } = resolutions[index];
    player.changeVideResolution(width, height);
    window.WINDOW_RESOLUTION_INDEX = (index % 5) + 1;
  }
  button.addEventListener('click', changeResolution);
  trackControl(player, () => button.removeEventListener('click', changeResolution));
}

/** WebCodecs 输出在二维画布缩放，软件解码输出通过 WebGL 上传平面。重建后恢复像素比和缩放质量。 */
function createCanvas(player, playerUUIDString) {
  const canvas = document.createElement('canvas');
  canvas.id = playerUUIDString;
  player.canvasId = playerUUIDString;

  // 设置画布样式
  Object.assign(canvas.style, {
    width: '100%',
    height: '100%',
    display: 'block',
    backgroundColor: '#000',
    // 添加旋转相关样式
    transformOrigin: 'center center',
    transition: 'transform 0.3s ease', // 添加平滑过渡效果
    // 保留宿主缩放时的 CSS 提示。帧内重采样由绘图上下文单独配置。
    imageRendering: 'crisp-edges',
    transform: 'translateZ(0)',
    willChange: 'transform',
    // 保持宽高比显示
    objectFit: 'contain',
  });

  // 在挂到宿主之前持有画布，宿主包装的 appendChild 在完成插入后也可能同步抛出异常。
  player.canvas = canvas;
  player.containerBox.appendChild(canvas);
  // 画布重建后需要重新应用一次尺寸，避免被 handleResize 的去重逻辑跳过
  player._resizeKey = null;
  // 新画布无历史清屏带，强制下一帧重建
  player._clearKey = null;
  // 按容器尺寸初始化（内部分辨率由 handleResize 结合 DPR 设置）
  const initWidth = player.containerBox.clientWidth || 1280;
  const initHeight = player.containerBox.clientHeight || 720;

  // 根据解码方式初始化上下文
  if (player.useWebcodecs) {
    player.gl = null;
    player.canvasCtx = player.canvas.getContext('2d', {
      alpha: false,
      desynchronized: true,
      willReadFrequently: false, // 优化性能
    });

    if (!player.canvasCtx) throw new Error('Failed to create 2D context');
    player.canvasCtx.imageSmoothingEnabled = true;
    player.canvasCtx.imageSmoothingQuality = 'high';
    // 上下文恢复后画布内容与绘图状态（含 DPR 变换）均被重置，需同时恢复
    // 变换并重建清屏带；_resizeKey 不失效（handleResize 去重会挡住自愈），
    // 直接在此恢复变换即可（contextrestored 事件部分浏览器不支持，
    // 不支持时不触发，属尽力保护）
    playerViews.listen(player, () => {
      player._clearKey = null;
      if (player.canvasCtx) {
        const restoredDpr = player.dpr || window.devicePixelRatio || 1;
        player.canvasCtx.setTransform(restoredDpr, 0, 0, restoredDpr, 0, 0);
        player.canvasCtx.imageSmoothingEnabled = true;
        player.canvasCtx.imageSmoothingQuality = 'high';
      }
    });
  } else {
    try {
      player.gl = new WebglScreen(player.canvas);
      player.canvasCtx = null;
    } catch (error) {
      throw new Error(`Failed to initialize WebGL context: ${error.message}`, { cause: error });
    }
  }

  // 在上下文就绪后再设置画布尺寸与变换，避免遗漏 DPR 设置
  player.handleResize(initWidth, initHeight);
}

/** 纯语音跳过显示层。未支持的 VIDEO 与未知模式沿用原来的两种拒绝条件，不替换宿主要求的输出方式。 */
export function createPlayerRender(player, containerBox, modes) {
  if (!player.mediaMode.video) return;
  resolveHost(player, containerBox);
  createStatus(player);
  if (player.demo_wssflow_enable) createResolutionButton(player);
  const id = 'msp-player-' + uuidv4();
  const { renderMode } = player.playConfig;
  if (!Object.values(modes).includes(renderMode)) throw new Error('Invalid render mode: ' + renderMode);
  try {
    if (renderMode === modes.VIDEO) throw new Error('Video render mode is not supported');
    createCanvas(player, id);
  } catch (error) {
    console.error('Failed to create render:', error);
    throw new Error('Failed to create ' + renderMode + ' render: ' + error.message, { cause: error });
  }
}
