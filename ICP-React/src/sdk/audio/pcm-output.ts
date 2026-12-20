/**
 * 免插件 8 kHz 单声道播放适配。以每个原 PCMPlayer 实例为边界，只接管已解码样本的本地排队和排程。
 * 入口在 MspPlayer 构造播放器和切换扬声器时调用，纯音频和音视频经相同的 feed 进入。
 * 保留旧初始化、音量、设备、暂停、恢复和上下文所有权，不读取 cid，不处理媒体通知或更改其原始字节。
 */
import { PcmAudioScheduler } from '../../runtime/media/pcm-audio-scheduler';

/** 只列出已从打包播放器确认的内部成员，原脚本的其它配置、返回值和回调由原实例负责。 */
export interface PcmOutputHost {
  option: {
    inputCodec: string;
    channels: number;
    sampleRate: number;
    startDelay: number;
    flushTime: number;
    onended?: unknown;
  };
  audioCtx: AudioContext;
  gainNode: GainNode;
  analyserNode: AnalyserNode;
  init: (options: unknown) => void;
  flush: () => void;
  feed: (data: ArrayBuffer | ArrayBufferView) => void;
  isSupported: (data: ArrayBuffer | ArrayBufferView) => boolean;
  getFormattedValue: (data: ArrayBuffer | ArrayBufferView) => Float32Array;
  destroy: () => void;
}

/**
 * 初始化一次 PCM 输出。旧 init 会立刻绑定 flush 到自己的 20 ms 定时器，要在绑定前安装代理。
 * 初始化失败按原异常上抛。未验证的输入格式、节拍和自定义 ended 继续走旧实现，不丢回调。
 * 返回值只供隔离验证采样，不挂到 SDK 全局或业务事件。正式入口由外层决定是否装配。
 */
export function initPcmOutput(host: PcmOutputHost, options: unknown): PcmAudioScheduler | undefined {
  const legacyFlush = host.flush;
  let scheduler: PcmAudioScheduler | undefined;
  let stopped = false;
  host.flush = () => {
    if (stopped) return;
    if (!scheduler) return legacyFlush.call(host);
    // suspend 时设备时钟停止，保持环内的最新数据，避免唤醒时浏览器还要处理一串旧节点。
    if (host.audioCtx.state === 'running') scheduler.scheduleNext();
  };
  // 原 init 后才有完整设备配置。把候选装配一起纳入清理范围，防止装配过程中抛错留下已绑定的计时器。
  try {
    host.init(options);
    const config = host.option;
    if (
      config.inputCodec !== 'Int16' ||
      config.channels !== 1 ||
      config.sampleRate !== 8000 ||
      config.flushTime !== 20 ||
      config.startDelay !== 0.05 ||
      typeof config.onended === 'function'
    ) {
      host.flush = legacyFlush;
      return undefined;
    }

    // 350 ms 用于和上游 bb1bd10 的总时长约束对照。首块提前 50 ms，只允许再排两个 40 ms 块。
    // 设备变更时原播放器会 destroy 旧实例并创建新实例，两路队列、节点和播放时钟互不共享。
    scheduler = new PcmAudioScheduler({
      context: host.audioCtx,
      sampleRateHz: config.sampleRate,
      channels: config.channels,
      chunkMs: 40,
      startDelayMs: config.startDelay * 1000,
      maxScheduleAheadMs: 130,
      maxBufferMs: 350,
      maxTotalDelayMs: 350,
      fadeInMs: 2,
      output: { gain: host.gainNode, analyser: host.analyserNode },
    });
  } catch (error) {
    // 原 init 先建 interval 再校验编码和创建设备。初始化中断时还没有实例能交给上层 stop。
    stopped = true;
    try {
      host.destroy();
    } catch {
      // 设备也可能只创建了一半。保留最先失败的原因，让原调用方决定是否重试。
    }
    throw error;
  }
  const legacyDestroy = host.destroy;

  /** MspPlayer.handleAudioData 已将字节转成完整 Int16 数组。只读该块一次，避免每个包重复拼接历史。 */
  host.feed = (data) => {
    if (stopped || !scheduler) return;
    host.isSupported(data);
    if (data instanceof Int16Array && data.byteOffset === 0 && data.byteLength === data.buffer.byteLength) {
      scheduler.push(data);
    } else {
      // 原实现对其它视图按整个底层缓冲转换。此处保留旧解释与拒绝条件，不自行截断历史调用。
      scheduler.push(host.getFormattedValue(data));
    }
  };

  /** 先清理排程，再让原方法清计时器并关闭 AudioContext。晚到的 flush 不得访问已置空的上下文。 */
  host.destroy = () => {
    if (stopped) return;
    stopped = true;
    // feed、flush 和 destroy 只共享这一处引用。即使外部暂存了旧播放器，也不经旧函数继续持有环形队列。
    const output = scheduler;
    scheduler = undefined;
    try {
      output?.destroy();
    } finally {
      legacyDestroy.call(host);
    }
  };
  return scheduler;
}
