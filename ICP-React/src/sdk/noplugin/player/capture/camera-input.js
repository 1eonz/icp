/**
 * 摄像头上行的能力选择与视频管道。VideoCapture 仍控制异步等待和本代关闭，本模块只选择原有编码档位。
 * 设备支持 H.264 时以原分辨率开始探测，未命中时使用旧版保底配置，严禁根据窗口数量改写上行码率。
 */
import { defaultEncodeFps } from './session.js';

/** 仅在浏览器有 MediaStreamTrackProcessor 时调用。缺少原生编码器时回到 I420 和 WASM。 */
export function selectCameraFormat(capture, formats) {
  const native = 'VideoEncoder' in window;
  if (capture.dataFormat === formats.H264 && !native) {
    console.warn('[processVideoStream] VideoEncoder not supported, fallback to wasm soft encode (YUV).');
    capture.dataFormat = formats.YUV;
  }
  // 有些上级会明确写入 null，构造参数默认值不能覆盖它。保留当前浏览器上旧路径的选择顺序。
  if (capture.dataFormat !== formats.H264 && capture.dataFormat !== formats.YUV) {
    capture.dataFormat = native ? formats.H264 : formats.YUV;
    console.warn('[processVideoStream] invalid dataFormat, fallback to', capture.dataFormat);
  }
}

/**
 * 按实际设备设置构建原 H.264 参数。码率单位为 bit/s，关键帧间隔单位为帧。
 * bitrate、keyInterval 保持原字符串，decHwAcceleration 用于编码输出的解码建议，不据此认定启用了硬件。
 */
export function cameraEncoderConfig(settings, ssrc) {
  return {
    codec: 'avc1.640028',
    width: settings.width,
    height: settings.height,
    alpha: 'discard',
    avc: { format: 'annexb' },
    bitrate: '2000000',
    bitrateMode: 'variable',
    decHwAcceleration: 'prefer-hardware',
    framerate: defaultEncodeFps,
    keyInterval: '50',
    latencyMode: 'realtime',
    pt: 102,
    ssrc,
  };
}

/** 仅在浏览器明确答复不支持原参数时修改当前配置。拒绝或挂断不能悄悄转入低分辨率。 */
export function useCameraFallback(config) {
  console.warn('不支持的分辨率，自动降低分辨率, 原始分辨率:', config.width, 'x', config.height);
  config.width = Math.min(config.width, 640);
  config.height = Math.min(config.height, 480);
  console.warn('自动降低分辨率结束, 分辨率:', config.width, 'x', config.height);
  config.bitrate = '250000';
  config.decHwAcceleration = 'prefer-software';
  config.codec = 'avc1.42001E';
  config.framerate = 15;
}

/** 调用一次只创建对应路径的转换器。保留可覆盖的原公开方法和管道结束时的 Promise。 */
export function pipeCamera(capture, input, config) {
  const transform = config ? capture.HardEncodeVideoStream(config) : capture.SoftEncodeVideoStream({});
  const target = config ? capture.outputHardEncodeVideoStream : capture.outputSoftEncodeVideoStream;
  return capture.inputVideoStream.pipeThrough(transform, { signal: input.abort.signal }).pipeTo(target);
}
