/** RTP 专用线程只暴露一次停止的等待与确认。线程内不持有页面播放器或共享业务对象。 */
export { closeStartingVideoPort, confirmWorkerStop } from '../../bridge/worker-stop.ts';
export { StartingAudio, VideoPackets } from './rtp-buffer.ts';
