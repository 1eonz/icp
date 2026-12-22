/**
 * 二维画布绘制。每个播放器有独立输出画布，同尺寸临时表面按次借用，调用返回后不保留原生 VideoFrame。
 * 档位、播放控制与 GL 由播放器维护，本模块只处理像素坐标、方向、黑边和重采样。
 */
import { createCanvasLoad } from '../../lifecycle/canvas-load.ts';
import { createVideoSurfaces } from '../../../bridge/video-surface.ts';
const surfaces = createVideoSurfaces();
const canvasLoad = createCanvasLoad();

/** 清除本路的中间画布，尺寸为零时浏览器可释放底层位图。 */
export function releaseSurface(player) {
  surfaces.release(player);
  player.__releaseCanvasSurface = null;
}

/**
 * 只有已经是非透明、正常色域的完整 RGB 帧，才可略过原尺寸画布。此时第一步只会复制相同大小的像素。
 * NV12、I420 等先把色度还原再缩放，直接绘制可能改变色条和文字边缘。带透明通道的帧保留原混合时机。
 * 裁剪、非方形像素、源方向变化、宽色域和 resize 留存的位图也继续走原路径，不依据浏览器名称判断。
 */
function canScaleRgbFrame(frame) {
  if (frame.format !== 'BGRX' && frame.format !== 'RGBX') return false;
  if (frame.rotation || frame.flip || frame.__drawSource) return false;
  const { visibleRect, colorSpace } = frame;
  if (!visibleRect || visibleRect.x || visibleRect.y) return false;
  if (visibleRect.width !== frame.displayWidth || visibleRect.height !== frame.displayHeight) return false;
  if (colorSpace?.primaries && colorSpace.primaries !== 'bt709') return false;
  const transfer = colorSpace?.transfer;
  return !transfer || transfer === 'bt709' || transfer === 'iec61966-2-1';
}

/**
 * 拖动期间必须给本路留下最后一帧的原尺寸位图，200 ms 后重设尺寸的逻辑不能再使用已经归还的 VideoFrame。
 * 对不透明且无需额外像素重采样的平面帧，这张位图正好完成了中间画布的颜色转换。当前缩放和尾部重绘都可
 * 借用它。只认本路内部保存的对象，带透明度、旋转元数据或非方形像素的输入仍按原有顺序合成。
 */
function keepResizeBitmap(player, frame, width, height) {
  if (player._pendingResizeWidth == null) {
    if (frame === player._keptFrame && frame.reusable) return frame.__drawSource;
    return;
  }
  const canvas = player._keptCanvas || (player._keptCanvas = document.createElement('canvas'));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  // 先使上一帧失效，避免本次画布不可用或 drawImage 抛错后又把旧内容当成最新帧重绘。
  player._keptFrame = null;
  const context = canvas.getContext('2d');
  if (!context || context.isContextLost?.()) return;
  const { format, visibleRect } = frame;
  const opaque = format === 'I420' || format === 'NV12' || format === 'I422' || format === 'I444';
  const reusable =
    opaque && !frame.rotation && !frame.flip && visibleRect?.width === width && visibleRect.height === height;
  // 可复用时沿用原尺寸中间表面的高质量设置，后续带透明通道的输入仍按普通留存画布的默认设置处理。
  if (reusable) {
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
  }
  try {
    context.drawImage(frame, 0, 0, width, height);
  } finally {
    if (reusable) context.imageSmoothingQuality = 'low';
  }
  if (context.isContextLost?.()) return;
  player._keptFrame = { __drawSource: canvas, displayWidth: width, displayHeight: height, reusable };
  if (reusable) return canvas;
}

/** 先由调用方核对挂载状态。绘制失败仍须恢复上下文变换矩阵，由外层统一归还原生帧。 */
export function drawVideoFrame(player, videoFrame) {
  const dpr = player.dpr || window.devicePixelRatio || 1;
  const canvasWidth = player.renderCanvasWidth || player.canvas.clientWidth || player.canvas.width / dpr;
  const canvasHeight = player.renderCanvasHeight || player.canvas.clientHeight || player.canvas.height / dpr;
  const videoWidth = Math.round(videoFrame.displayWidth);
  const videoHeight = Math.round(videoFrame.displayHeight);
  // 绘制来源：VideoFrame，或重绘时使用的保留位图副本
  const drawSource = videoFrame.__drawSource || videoFrame;
  const normalizedRotation = ((player.rotationAngle % 360) + 360) % 360;
  const shouldSwapAxes = normalizedRotation === 90 || normalizedRotation === 270;

  // 计算渲染尺寸（考虑旋转）
  const renderDimensions = player.calculateRenderDimensions(
    videoWidth,
    videoHeight,
    canvasWidth,
    canvasHeight,
    player.playConfig.videoFitMode,
    shouldSwapAxes,
  );

  // 画布重置会清空高质量采样设置，每次显示前恢复。
  player.canvasCtx.imageSmoothingEnabled = true;
  player.canvasCtx.imageSmoothingQuality = 'high';

  // 保存当前变换状态
  const drawingContext = player.canvasCtx;
  drawingContext.save();
  try {
    // 计算旋转中心点（渲染区域的中心）
    const centerX = renderDimensions.x + renderDimensions.width / 2;
    const centerY = renderDimensions.y + renderDimensions.height / 2;
    const drawWidth = Math.round(shouldSwapAxes ? renderDimensions.height : renderDimensions.width);
    const drawHeight = Math.round(shouldSwapAxes ? renderDimensions.width : renderDimensions.height);
    const drawX = centerX - drawWidth / 2;
    const drawY = centerY - drawHeight / 2;
    const shrinking = videoWidth > drawWidth * 2 || videoHeight > drawHeight * 2;
    const convertFirst = shrinking && !canScaleRgbFrame(videoFrame);
    // 本路留存位图同样要受已有的像素预算约束。先确认上批，再写入本次原尺寸画面。
    if (convertFirst) canvasLoad.beforeDraw(player, drawingContext);
    const kept = keepResizeBitmap(player, videoFrame, videoWidth, videoHeight);

    // 每帧清除非显示区（当前帧显示范围以外的残影）。
    // 显示区域会随后续 drawImage 完整覆盖，无需整屏清除。
    // 触发场景：转屏导致对端视频宽高变化/旋转角度变化/画布尺寸变化时，
    // 绘制区域缩小或移位，旧帧残留像素若不清理会一直显示在非显示区。
    // 保留矩形用 renderDimensions（旋转 90/270 时 drawImage 经旋转变换后
    // 的可见区域即 renderDimensions 矩形，与旋转前的绘制矩形宽高互换，二者不等）。
    // 几何（视频宽高/旋转角/画布尺寸/适配模式）未变化时非显示区在上一帧已是黑底，
    // 跳过重复填充（软件渲染下 fillRect 为实际 CPU 填充，稳态无需反复执行）。
    // 失效保护：handleResize 重设画布、画布重建、contextrestored 恢复时会将
    // _clearKey 置空，强制下一帧重建清屏带（自愈外部重置导致的底色丢失）。
    const clearKey = `${videoWidth}x${videoHeight}|${normalizedRotation}|${canvasWidth}x${canvasHeight}|${player.playConfig.videoFitMode}`;
    if (player._clearKey !== clearKey) {
      player._clearKey = clearKey;
      player.canvasCtx.fillStyle = '#000000';
      // 边界取整向保留区内收（ceil/floor），清屏带外扩覆盖，避免亚像素残缝
      const keepLeft = Math.ceil(renderDimensions.x);
      const keepTop = Math.ceil(renderDimensions.y);
      const keepRight = Math.floor(renderDimensions.x + renderDimensions.width);
      const keepBottom = Math.floor(renderDimensions.y + renderDimensions.height);
      const clearRects = [
        [0, 0, canvasWidth, keepTop], // 上
        [0, keepBottom, canvasWidth, canvasHeight - keepBottom], // 下
        [0, keepTop, keepLeft, Math.max(0, keepBottom - keepTop)], // 左
        [keepRight, keepTop, canvasWidth - keepRight, Math.max(0, keepBottom - keepTop)], // 右
      ];
      for (const [cx, cy, cw, ch] of clearRects) {
        if (cw > 0 && ch > 0) {
          player.canvasCtx.fillRect(cx, cy, cw, ch);
        }
      }
    }

    // 应用旋转变换
    if (player.rotationAngle !== 0) {
      player.canvasCtx.translate(centerX, centerY);
      player.canvasCtx.rotate((player.rotationAngle * Math.PI) / 180);
      player.canvasCtx.translate(-centerX, -centerY);
    }
    player.canvas.style.imageRendering = 'crisp-edges';
    player.canvas.style.transform = 'translateZ(0)';
    player.canvas.style.willChange = 'transform';

    // 保持旧版大于两倍缩小时的质量设置。RGB 已经完成颜色转换，符合条件时只在最终尺寸上缩放一次。
    if (convertFirst && !kept) {
      // 页端可在两帧之间换回 GL。只登记本模块的归还函数，不能由另一份打包入口单独创建表面池。
      player.__releaseCanvasSurface = releaseSurface;
      surfaces.draw(player, drawingContext, drawSource, videoWidth, videoHeight, drawX, drawY, drawWidth, drawHeight);
    } else {
      // 切换格式时归还上次借用的原尺寸表面，不能让新画面继续占用旧分辨率的像素。
      if (player.__releaseCanvasSurface) releaseSurface(player);
      // 未超过两倍的路径保持直接缩放，不能仅因为正在调整尺寸就改变颜色转换顺序。
      drawingContext.drawImage(convertFirst ? kept : drawSource, drawX, drawY, drawWidth, drawHeight);
    }
    if (shrinking) canvasLoad.afterDraw(player, drawingContext, videoWidth, videoHeight);
  } finally {
    drawingContext.restore();
  }
}
/** 像素尺寸按 90° 和 270° 交换坐标轴。以原枚举对象比较，未声明的可选模式也保持原语义。 */
export function renderDimensions(modes, videoWidth, videoHeight, canvasWidth, canvasHeight, fitMode, swapAxes) {
  // 如果是90度或270度旋转，需要交换视频的宽高来计算
  const calcVideoWidth = swapAxes ? videoHeight : videoWidth;
  const calcVideoHeight = swapAxes ? videoWidth : videoHeight;

  const videoAspectRatio = calcVideoWidth / calcVideoHeight;
  const canvasAspectRatio = canvasWidth / canvasHeight;

  let renderWidth, renderHeight, x, y;

  switch (fitMode) {
    case modes.CONTAIN:
      // 保持横纵比，完整显示（可能有黑边）
      if (videoAspectRatio > canvasAspectRatio) {
        renderWidth = canvasWidth;
        renderHeight = canvasWidth / videoAspectRatio;
        x = 0;
        y = (canvasHeight - renderHeight) / 2;
      } else {
        renderHeight = canvasHeight;
        renderWidth = canvasHeight * videoAspectRatio;
        x = (canvasWidth - renderWidth) / 2;
        y = 0;
      }
      break;

    case modes.COVER:
      // 保持横纵比，填满容器（可能裁剪）
      if (videoAspectRatio > canvasAspectRatio) {
        renderHeight = canvasHeight;
        renderWidth = canvasHeight * videoAspectRatio;
        x = (canvasWidth - renderWidth) / 2;
        y = 0;
      } else {
        renderWidth = canvasWidth;
        renderHeight = canvasWidth / videoAspectRatio;
        x = 0;
        y = (canvasHeight - renderHeight) / 2;
      }
      break;

    case modes.FILL:
      // 拉伸填满整个容器
      renderWidth = canvasWidth;
      renderHeight = canvasHeight;
      x = 0;
      y = 0;
      break;

    default:
      return renderDimensions(modes, videoWidth, videoHeight, canvasWidth, canvasHeight, modes.CONTAIN, swapAxes);
  }

  return { width: renderWidth, height: renderHeight, x, y };
}
/** 保留直接接入的逐级缩小方法。常规播放使用上面的复用路径。目标为已有的二维上下文。 */
export function drawDownsampled(target, source, x, y, targetWidth, targetHeight) {
  // 创建临时canvas
  const tempCanvas = document.createElement('canvas');
  const tempCtx = tempCanvas.getContext('2d', {
    alpha: false,
    desynchronized: true,
  });

  // 设置高质量参数
  tempCtx.imageSmoothingEnabled = true;
  tempCtx.imageSmoothingQuality = 'high';

  // 获取源尺寸
  let currentWidth, currentHeight;
  if (source instanceof VideoFrame) {
    currentWidth = source.displayWidth;
    currentHeight = source.displayHeight;
  } else {
    currentWidth = source.width;
    currentHeight = source.height;
  }

  // 设置初始尺寸
  tempCanvas.width = currentWidth;
  tempCanvas.height = currentHeight;
  tempCtx.drawImage(source, 0, 0);

  // 多级降采样：每次缩小约50%，直到接近目标尺寸
  while (currentWidth > targetWidth * 2 || currentHeight > targetHeight * 2) {
    const nextWidth = Math.max(Math.floor(currentWidth * 0.5), targetWidth);
    const nextHeight = Math.max(Math.floor(currentHeight * 0.5), targetHeight);

    // 创建新临时canvas用于中间步骤
    const nextCanvas = document.createElement('canvas');
    const nextCtx = nextCanvas.getContext('2d', {
      alpha: false,
      desynchronized: true,
    });
    nextCanvas.width = nextWidth;
    nextCanvas.height = nextHeight;

    // 设置高质量参数
    nextCtx.imageSmoothingEnabled = true;
    nextCtx.imageSmoothingQuality = 'high';

    // 缩小图像
    nextCtx.drawImage(tempCanvas, 0, 0, currentWidth, currentHeight, 0, 0, nextWidth, nextHeight);

    // 更新为新的临时canvas
    tempCanvas.width = nextWidth;
    tempCanvas.height = nextHeight;
    tempCtx.drawImage(nextCanvas, 0, 0);

    // 更新当前尺寸
    currentWidth = nextWidth;
    currentHeight = nextHeight;
  }

  // 执行最终缩小
  target.drawImage(tempCanvas, 0, 0, currentWidth, currentHeight, x, y, targetWidth, targetHeight);
}
