/**
 * 多窗口 .090 免插件采集的实例级保护。装配到独立播放器模块内，使用外层对象身份隔离重开。
 * 不发起设备请求、不改变送包方法、不修改全局原型。原采集器仍负责停止轨道、定时器和音频上下文。
 */
type Owner = { mediaStream: MediaStream | null };
/** 只在原保活定时器确认指针有效后同步使用。这里不持有帧数据，也不改变共享模块的公开方法。 */
type SilentVideo = {
  wasmInstance: { _YUVToRTP: (address: number, bytes: number, ssrc: number) => void };
  _silentVideoSession: number;
  _silentVideoYuvPtr: number;
  ssrcVideo: number;
};
type GuardedTarget = EventTarget & { __mediaGuardBound?: boolean };
type Source = {
  sendWavSource: AudioBufferSourceNode | null;
  sendWavScriptNode: ScriptProcessorNode | null;
  captureNode?: AudioWorkletNode | null;
  scriptProcessor: ScriptProcessorNode | null;
};

/** 按播放器模块创建一套弱引用表。返回的函数由原绑定、换源、开录和关闭入口调用，不能依赖文件内其它实现。 */
export function createCaptureLifecycle() {
  const streams = new WeakMap<Owner, { stream: MediaStream; unbind: Set<() => void> }>();
  const recordings = new WeakMap<Source, () => boolean>();
  const devices = new WeakMap<Owner, () => boolean>();
  const pending = new WeakMap<Owner, () => void>();
  const audioInputs = new WeakMap<Owner, () => boolean>();
  // 设备掉线、主动暂停和文件失败回退都可启动保活。与麦克风分开持有，不按会被复用的指针判断。
  const silentInputs = new WeakMap<Owner, () => boolean>();
  const encoding = new WeakMap<object, { owner: SilentVideo; session: number }>();
  const stopped = () => false;

  /** 每次开始零音或文件保活都使前一次启动的回调失效。检查函数只在启动时创建一次。 */
  function beginSilent(owner: Owner) {
    const current = (): boolean => silentInputs.get(owner) === current;
    silentInputs.set(owner, current);
    return current;
  }

  /** 在进入同步编码前取得本代判定函数。尚未开始或已经停止时不允许借用新一代的缓冲。 */
  function currentSilent(owner: Owner) {
    return silentInputs.get(owner) ?? stopped;
  }

  /** 先撤销发送权，原 stopSilentAudio 再按旧顺序停止录音器、计时器并归还内存。 */
  function endSilent(owner: Owner) {
    silentInputs.delete(owner);
  }

  /**
   * 一次同步 I420 编码会调用多次公共 RTP 回调。单独停视频时该回调还要发送语音，不能注销。
   * 每层调用仅保留当前模块、发送者及会话号。回调里立刻重开会嵌套一次编码，退出后要恢复外层的
   * 旧归属，直到旧的 _YUVToRTP 真正返回。异常原样交回旧的保活错误处理。
   */
  function encodeSilentVideo(owner: SilentVideo, bytes: number, session: number) {
    const module = owner.wasmInstance;
    const previous = encoding.get(module);
    encoding.set(module, { owner, session });
    try {
      module._YUVToRTP(owner._silentVideoYuvPtr, bytes, owner.ssrcVideo);
    } finally {
      if (previous) encoding.set(module, previous);
      else encoding.delete(module);
    }
  }

  /** 只在 WASM 上行视频回调中调用。普通摄像头没有保活调用栈，保持原先的发送与计数行为。 */
  function acceptSilentVideo(owner: SilentVideo) {
    const frame = encoding.get(owner.wasmInstance);
    return !frame || (frame.owner === owner && frame.session === owner._silentVideoSession);
  }

  /** 同一采集器连续选择两次设备时，以最后一次请求为准。挂断立即使尚未完成的枚举和权限请求失效。 */
  function select(owner: Owner) {
    pending.get(owner)?.();
    const current = (): boolean => devices.get(owner) === current;
    devices.set(owner, current);
    return current;
  }

  /** 仅在原权限回退方法内部使用。没有经过 init 的直接调用沿用原样，不能凭空给旧方法增加调用前提。 */
  function selection(owner: Owner) {
    return devices.get(owner) ?? (() => true);
  }

  /** 同时回收音视频，跳过浏览器已停止或仍被目标流持有的轨道。 */
  function discard(unused: MediaStream, retained: MediaStream | null) {
    const active = new Set(retained?.getTracks());
    for (const track of unused.getTracks()) {
      if (!active.has(track) && track.readyState !== 'ended') track.stop();
    }
  }

  /** 迟到的 getUserMedia 可能同时携带麦克风和相机，两个都要释放。不得 stop 当前流仍持有的轨道。 */
  function accept(owner: Owner, current: () => boolean, incoming: MediaStream) {
    if (current()) return true;
    discard(incoming, owner.mediaStream);
    return false;
  }

  /**
   * init 同时等待设备和 WASM。设备先返回时尚未写入 mediaStream，原 stop 看不到它。
   * 旁听同一对 Promise，不额外串联等待。拒绝、停流或后一次选择立即回收暂存的轨道。
   * 返回函数只在原 Promise.all 完成时调用一次，成功才把所有权交给原媒体流字段。
   */
  function prepare(owner: Owner, current: () => boolean, wasm: Promise<unknown>, media: Promise<MediaStream>) {
    let staged: MediaStream | undefined;
    let cancelled = false;
    function cancel() {
      if (pending.get(owner) === cancel) pending.delete(owner);
      cancelled = true;
      if (staged) discard(staged, owner.mediaStream);
      staged = undefined;
    }
    pending.set(owner, cancel);
    // 若加载器先失败，Promise.all 不会再等待设备。这里必须独立处理随后才到达的流。
    media.then((stream) => {
      if (cancelled || !current()) discard(stream, owner.mediaStream);
      else staged = stream;
    }, cancel);
    wasm.catch(cancel);
    return (ready: boolean) => {
      if (!ready || cancelled || !current() || !staged) {
        cancel();
        return false;
      }
      pending.delete(owner);
      if (owner.mediaStream && owner.mediaStream !== staged) discard(owner.mediaStream, staged);
      staged = undefined;
      return true;
    };
  }

  /** 录音等待非 live 轨道的 300 ms 内可能挂断、换流或重复启动。仅允许同代的最后一次启动继续。 */
  function input(owner: Owner) {
    const stream = owner.mediaStream;
    const current = (): boolean => audioInputs.get(owner) === current && owner.mediaStream === stream;
    audioInputs.set(owner, current);
    return current;
  }

  /** 先撤销本代身份，再逐个解除流和轨道的监听。任何已进入事件队列的旧回调也会再次核对身份。 */
  function unbindStream(owner: Owner) {
    audioInputs.delete(owner);
    const entry = streams.get(owner);
    if (!entry) return;
    streams.delete(owner);
    for (const unbind of entry.unbind) unbind();
    entry.unbind.clear();
  }

  /** 换流保留仍在进行的设备请求，挂断则同时撤销设备请求和录音启动。重复停止不再持有历史实例。 */
  function release(owner: Owner) {
    endSilent(owner);
    devices.delete(owner);
    pending.get(owner)?.();
    unbindStream(owner);
  }

  /** 只在真正更换流时撤销旧监听。同一路重复绑定由原 __mediaGuardBound 规则过滤。 */
  function bind(owner: Owner, stream: MediaStream) {
    if (streams.get(owner)?.stream === stream) return;
    unbindStream(owner);
    streams.set(owner, { stream, unbind: new Set() });
  }

  /** 保留原有移除轨道与设备掉线处理。只管理当前采集器自己新装的监听，不撤销其它消费者的事件。 */
  function listen(owner: Owner, target: GuardedTarget, kind: 'removetrack' | 'ended', handle: EventListener) {
    const entry = streams.get(owner);
    if (!entry) throw new Error('采集器尚未绑定媒体流');
    const listener: EventListener = (event) => {
      if (streams.get(owner) === entry && owner.mediaStream === entry.stream) handle.call(target, event);
    };
    target.addEventListener(kind, listener);
    entry.unbind.add(() => {
      target.removeEventListener(kind, listener);
      // 原脚本先置标记再注册。若本代不清除，复用这条轨道时新的监听将被旧标记拦住。
      if (target.__mediaGuardBound === true) delete target.__mediaGuardBound;
    });
  }

  /** 同一录音实例每次打开都得到独立的判定函数。旧异步结果不能凭 audioContext 非空认领新一代。 */
  function open(recorder: Source) {
    const current = (): boolean => recordings.get(recorder) === current;
    recordings.set(recorder, current);
    return current;
  }

  /** 仅取出当前判定函数，供独立的音频恢复回调捕获。尚未开始或已关闭时直接拒绝。 */
  function observe(recorder: Source) {
    return recordings.get(recorder) ?? (() => false);
  }

  /** 关闭前先切断迟到的工作线程、文件和播放结束回调。原 close 继续负责节点停止、端口和上下文。 */
  function close(recorder: Source) {
    recordings.delete(recorder);
    if (recorder.captureNode) recorder.captureNode.port.onmessage = null;
    if (recorder.scriptProcessor) recorder.scriptProcessor.onaudioprocess = null;
    if (recorder.sendWavSource) recorder.sendWavSource.onended = null;
    const source = recorder.sendWavScriptNode;
    if (source) {
      // 当前锁定的打包版缺少相邻源码里的这个清理分支。只回收文件源使用的处理器。
      recorder.sendWavScriptNode = null;
      source.onaudioprocess = null;
      try {
        source.disconnect();
      } catch {
        // 图已断开时仍须执行原 close 的计时器与 AudioContext 回收。
      }
    }
  }
  return {
    bind,
    listen,
    release,
    open,
    observe,
    close,
    select,
    selection,
    accept,
    prepare,
    input,
    unbindStream,
    beginSilent,
    currentSilent,
    endSilent,
    encodeSilentVideo,
    acceptSilentVideo,
  };
}
