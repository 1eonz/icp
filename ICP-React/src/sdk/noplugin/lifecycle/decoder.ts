/** 解码线程管理本地初始化、帧转移与私有停止确认。不得把整个 WASM 堆移交页面。 */
export { createWorkerCodec, createRtpInput, withCodecInput, videoBacklogTicks } from './worker-codec.ts';
export { videoTimestamp, StartingAudio } from './rtp-buffer.ts';
export { PreviewAccess } from './preview-access.ts';
export { decoderModuleLoader } from './decoder-module.ts';
export { guardDecoderShutdown } from '../../bridge/decoder-lifecycle.ts';
export { postDecoderOutput } from '../../bridge/decoder-output.ts';
export { confirmWorkerStop } from '../../bridge/worker-stop.ts';
