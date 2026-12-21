/**
 * 主线程管理麦克风音频节点。采样线程只负责编码前的重采样与量化，节点创建、失败回退与断开由录音器持有。
 * 开通时沿用工作线程与主线程各自的申请次序。任何设置失败都让调用者回收已经登记的半成品。
 */
import { finishPlayerStop } from '../../../bridge/retire-link.ts';

/** 先登记节点再设置参数，浏览器拒绝某个压缩器参数时仍可断开本次创建的节点。 */
function prepareCompressor(recorder) {
  if (!recorder.config.enableCompressor) return;
  const node = recorder.audioContext.createDynamicsCompressor();
  recorder.compressorNode = node;
  const settings = recorder.config.compressorSettings;
  for (const key of ['threshold', 'knee', 'ratio', 'attack', 'release']) node[key].value = settings[key];
}

/** 增益位于压缩器之后，关闭动态压缩时维持原有的单位增益。 */
function prepareGain(recorder) {
  recorder.gainNode = recorder.audioContext.createGain();
  recorder.gainNode.gain.value = recorder.config.enableCompressor ? recorder.config.gainValue : 1;
}

/** 仅在建立新音频图时分配节点。暂停和恢复只重新连接，不重复创建音频对象。 */
export function prepareAudioInput(recorder, worklet) {
  if (worklet) prepareCompressor(recorder);
  prepareGain(recorder);
  if (!worklet) prepareCompressor(recorder);
}

/** 工作线程没有音频输出，ScriptProcessor 需要接上 destination 才能被浏览器调度。 */
export function connectAudioInput(recorder, worklet) {
  const { sourceNode, gainNode, compressorNode, captureNode, scriptProcessor, audioContext } = recorder;
  const input = recorder.config.enableCompressor ? sourceNode.connect(compressorNode) : sourceNode;
  const gain = input.connect(gainNode);
  if (worklet) gain.connect(captureNode);
  else gain.connect(scriptProcessor).connect(audioContext.destination);
}

/**
 * 仅撤销尚未开通的输入。先解除回调资格再逐个释放设备，即使 disconnect 抛错也继续关闭上下文。
 * 轨道是采集器借出的，回退到默认采样率还要继续使用，不能在此停止。清理异常不能覆盖建链错误。
 */
export function discardAudioInput(recorder) {
  const { captureNode, scriptProcessor, sourceNode, gainNode, compressorNode, audioContext } = recorder;
  recorder.captureNode = recorder.scriptProcessor = recorder.audioContext = null;
  recorder.sourceNode = recorder.gainNode = recorder.compressorNode = null;
  recorder.usingWorklet = false;
  try {
    finishPlayerStop([
      () => {
        if (captureNode) captureNode.port.onmessage = null;
      },
      () => captureNode?.port.close(),
      () => captureNode?.disconnect(),
      () => {
        if (scriptProcessor) scriptProcessor.onaudioprocess = null;
      },
      () => scriptProcessor?.disconnect(),
      () => sourceNode?.disconnect(),
      () => gainNode?.disconnect(),
      () => compressorNode?.disconnect(),
      () => {
        if (audioContext && audioContext.state !== 'closed') audioContext.close()?.catch?.(() => {});
      },
    ]);
  } catch (error) {
    console.warn('[AudioRecorder] 关闭未启用的采样输入失败', error?.name);
  }
}

/**
 * 设备切换、麦克风掉线和文件保活共用。旧设备 stop 和 close 按原顺序调用，即使前者失败也继续回收。
 * 上级可以在停止回调内换设备。只有字段仍属于本次退出的实例时才清空。
 */
export function releaseInputRecorder(owner, key, onError) {
  const recorder = owner[key];
  if (!recorder) return;
  try {
    finishPlayerStop([() => recorder.stop?.(), () => recorder.close?.()]);
  } catch (error) {
    onError(error);
  } finally {
    if (owner[key] === recorder) owner[key] = null;
  }
}
