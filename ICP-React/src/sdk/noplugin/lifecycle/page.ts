/**
 * 页端媒体资源的唯一依赖入口。编译成同一经典脚本内的局部工具对象，不新增上级脚本、全局属性或业务回调。
 * 建链、设备和释放共用相同的实例判断，避免同一个 cid 被复用后旧回调继续向新连接发送数据。
 */
export { closeSharedMonitor, retireSharedMonitors } from './shared-monitor.ts';
export { claimPreview, releasePreview } from './preview.ts';
export { installOpeningRelease } from '../../../runtime/media/opening-release.ts';
export { bindMediaOpening } from '../../bridge/media-opening.ts';
export { observeVoiceOpening } from '../../bridge/voice-session.ts';
export { observeDevices } from '../../bridge/device-switch.ts';
export { browserProbe } from './browser-wait.ts';
export { tryCanvasFallback } from './canvas-context.ts';
export { createVideoStopSignal } from '../../bridge/worker-stop.ts';
export { capturePcmListeners, playDecodedPcm } from '../../bridge/pcm-delivery.ts';
export {
  finishPlayerStop as finishMediaCleanup,
  retireMediaLink,
  rollbackRegisteredVideo,
} from '../../bridge/retire-link.ts';
export { discardUnpublishedVideo, stopMediaWorker } from './worker-stop.ts';
export { postDecoderInit } from './page-module.ts';

interface Capture {
  setSendGate?: (isActive: () => boolean) => void;
}
interface MediaSessions {
  get: (
    cid: unknown,
  ) => { capture?: Capture; connect?: { readyState?: number; closedByRelease?: boolean } } | undefined;
}

/** 只有本代采集器可发静默保活。未提供门控的老实例仍按原行为工作，共享线程和插件保持使用公共版本。 */
export function bindCaptureSendGate(capture: Capture, cid: unknown, sessions: MediaSessions) {
  if (!capture?.setSendGate || !sessions?.get) return;
  capture.setSendGate(() => {
    const entry = sessions.get(cid);
    return entry?.capture === capture && entry.connect?.readyState === 1 && !entry.connect.closedByRelease;
  });
}
