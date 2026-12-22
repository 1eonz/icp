/**
 * 主线程摄像头软件编码。原软件路径和浏览器原生编码失败共用一套 I420 转换、堆内存和 RTP 出口。
 * 所有对象归当前 camera 输入代所有，结束由 camera.finish 取消回调、离屏画布与写端。
 */
import { camera, defaultEncodeFps } from './session.js';
import { MSP_GLOBAL } from '../player/constants.js';
import { loadWasm } from '../player/video-player.js';

/**
 * 原生失败时在 640×480 以内按相同倍数缩放两条边，不放大小图，防止宽屏人像变窄。
 * I420 的色度平面宽高减半，故向下取偶数。主动选择软件编码时仍沿用请求尺寸。
 */
function encoderSize(capture, fallback) {
  if (!fallback) return { width: capture.frameWidth, height: capture.frameHeight };
  const width = fallback.width || capture.frameWidth;
  const height = fallback.height || capture.frameHeight;
  const scale = Math.min(1, 640 / width, 480 / height);
  const even = (size) => Math.max(2, Math.floor((size * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/** 原生编码已经退出才允许登记软件出口。WASM 的堆视图仅在本次回调有效，先复制再交给异步写端。 */
export async function startSoftwareEncoder(capture, input, controller, fallback) {
  const wasm = capture.wasmInstance || window[MSP_GLOBAL.wasmInstance] || (await loadWasm());
  if (!input.active) return;
  if (!wasm) throw new Error('摄像头软件编码器不可用');
  const { width, height } = encoderSize(capture, fallback);
  const pointer = camera.attachVideo(capture, input, wasm, (address, length) => {
    if (!input.active) return;
    const bytes = new Uint8Array(wasm.HEAP8.subarray(address, address + length));
    controller.enqueue(bytes);
  });
  const fps = capture.encodeFrameRate || defaultEncodeFps;
  const status = wasm._InitEncoder(pointer, width, height, fps);
  if (typeof status === 'number' && status !== 0) throw new Error('摄像头软件编码初始化失败');
  capture._encoderFrameWidth = width;
  capture._encoderFrameHeight = height;
  return { wasm, width, height };
}

/**
 * 借用当前视频帧做一次同步转换。摄像头实际输出与请求档位不同也要完整缩放，不能把不同宽度的平面送进 WASM。
 * close 统一由外层转换流负责，避免硬编码同步失败后回退时访问已关闭的帧。
 */
export function encodeSoftwareFrame(capture, input, encoder, frame) {
  if (!input.active || !encoder) return;
  const { wasm, width, height } = encoder;
  const canvas = camera.surface(input, width, height);
  const context = canvas.getContext('2d');
  context.drawImage(frame, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height);
  const yuv = capture.rgbToYUV(pixels.data, width, height);
  if (!yuv || !input.active) return;
  if (capture.ifShowConverterYUVBox) capture.showConverterYUV(yuv);
  if (!input.active) return;
  camera.encodeVideo(capture, input, wasm, yuv);
  if (input.active && capture.debugH264AndPcm.downloadPCMAndH265) capture.addFrame(yuv);
}
