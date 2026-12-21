/**
 * 同一播放器模块只创建一次弱引用登记表。保活、真实采集与换设备都读取同一代资格，
 * 不能因拆分为多个模块而各自创建生命周期，导致已挂断的设备回调仍能发送。
 */
import { createCaptureLifecycle } from '../../../bridge/capture-lifecycle.ts';
import { createCameraStreams } from '../../../bridge/camera-stream.ts';
import { pageCodecs } from '../../lifecycle/page-codec.ts';

export const captureGuard = createCaptureLifecycle();
const streams = createCameraStreams();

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
    return streams.bind(owner, pageCodecs.captureTable(wasm), send);
  },
  /** 转换流与画布回退单独持有一份编号，迟到的启动结果不能覆盖已经重开的流。 */
  attach(input, wasm, send) {
    return streams.attach(input, pageCodecs.captureTable(wasm), send);
  },
};
export const defaultEncodeFps = 25; // 实际采集与保活使用相同的缺省编码帧率。
export const minCaptureIntervalMs = 40; // 画布采集和静默视频均限制在每秒 25 帧以内。
