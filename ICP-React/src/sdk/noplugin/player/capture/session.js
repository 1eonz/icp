/**
 * 同一播放器模块只创建一次弱引用登记表。保活、真实采集与换设备都读取同一代资格，
 * 不能因拆分为多个模块而各自创建生命周期，导致已挂断的设备回调仍能发送。
 */
import { createCaptureLifecycle } from '../../../bridge/capture-lifecycle.ts';
import { createCameraStreams } from '../../../bridge/camera-stream.ts';
import { pageCodecs } from '../../lifecycle/page-codec.ts';

export const captureGuard = createCaptureLifecycle();
const streams = createCameraStreams();

// 零采样每 20 ms 编码一次，连续失败时保留首条和每 5 秒一次的诊断，避免反复打印占用主线程。
const silentErrorIntervalMs = 5000;
const lastSilentErrorMs = new WeakMap();

/**
 * 只在保活编码抛错后调用。音频用本轮发送资格函数、视频用本轮定时回调区分来源和代次，
 * 重开可立即报错，旧回调退出后弱引用不阻止回收。只输出固定类别，避免异常正文带出音源信息。
 */
export function logSilentEncodeFailure(loop, category) {
  const nowMs = performance.now();
  const previousMs = lastSilentErrorMs.get(loop);
  if (previousMs !== undefined && nowMs - previousMs < silentErrorIntervalMs) return;
  lastSilentErrorMs.set(loop, nowMs);
  try {
    console.error(category);
  } catch {
    // 首帧失败时定时器可能还没建立。宿主日志抛错也要继续保活，并沿用本轮限频时间。
  }
}

// 一份页端 WASM 只有一个编码回调，语音和视频共用。只在同步 _YUVToRTP 的栈内借用视频写端，
// 不能让后到的音频包进入 TransformStream，否则停视频时会连同音频的回调编号一起注销。
const encodingFrames = new WeakMap();
const videoPayloadType = 102;

/**
 * 两条上行注册路径都使用同一个页端函数表。编码、像素和堆地址仍交给真实 WASM 实例，
 * 只把登记、撤销回调委托给本次实例的函数表，保证挂断释放编码器的时机早于编号复用。
 */
export const camera = {
  ...streams,
  /** 同一采集器重新选设备时主动取消还在读取的旧管道，不能等新轨道停止后再关闭旧编码器。 */
  replaceInput(owner) {
    streams.finish(owner, undefined, true);
  },
  /** 采集器的基础回调也供静默保活使用，换设备时按采集器对象换代。 */
  bind(owner, wasm, send) {
    return streams.bind(owner, pageCodecs.captureTable(wasm), (address, length) => {
      const frame = encodingFrames.get(wasm);
      if (frame && length >= 12 && (wasm.HEAP8[address + 1] & 127) === videoPayloadType) {
        if (frame.owner === owner && frame.input.active) frame.input.sendVideo(address, length);
        return;
      }
      // 语音沿用 handleRtpData 对序号、时间戳和调试下载的处理，静默视频也沿用原处理器。
      send(address, length);
    });
  },
  /** 常规采集复用 init 的稳定回调。独立调用转换器、没有基础回调时仍由视频输入自己持有临时编号。 */
  attachVideo(owner, input, wasm, send) {
    if (!input.active) throw new Error('视频输入已停止');
    input.sendVideo = send;
    if (owner._rtpCbPtr && owner._rtpCbOwner === wasm) return owner._rtpCbPtr;
    return streams.attach(input, pageCodecs.captureTable(wasm), send);
  },
  /** 只在同步调用期间持有写端。上级在首片内停止或重开时，后续分片不得借用新一代的回调。 */
  encodeVideo(owner, input, wasm, yuv) {
    const previous = encodingFrames.get(wasm);
    encodingFrames.set(wasm, { owner, input });
    try {
      streams.encode(wasm, yuv, owner.ssrcVideo);
    } finally {
      if (previous) encodingFrames.set(wasm, previous);
      else encodingFrames.delete(wasm);
    }
  },
};
export const defaultEncodeFps = 25; // 实际采集与保活使用相同的缺省编码帧率。
export const minCaptureIntervalMs = 40; // 画布采集和静默视频均限制在每秒 25 帧以内。
