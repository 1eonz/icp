/**
 * 视频点呼的合成音频计时。RTP 线程按 20 ms 节拍独立喂给旧模拟器，页面卡住时仍然送包。
 * 同页 H.264 视频继续沿原模拟器运行。用音频标记逐包关联下行、播放副本和 Web Audio 排程，
 * 不调用麦克风、声卡录音或外部网络，不写入业务字段，报告只留相对时长和编号。
 */
import type { AudioCallHost, CallLink } from './call-audio';

/** 每秒交替 25 个带标记的弱音包、25 个 A 律数字静音包，或全程弱音。默认 6 秒，长恢复组 24 秒。 */
export interface TimingSource {
  ssrc: number;
  quiet: boolean;
  packets: 300 | 1200;
  /** 按包序从同一组种子产生正负弱噪声，独立检查固定电平以外的恢复情况。 */
  noisy: boolean;
  /** 第 51 包投递前额外等待的毫秒数。只暂停喂包，浏览器主线程、视频源与音频时钟均继续。 */
  holdMs: number;
}

/**
 * 仅在本地模拟器的壳 Worker 内调用，使用与模拟视频相同的 __mockFeed 路径，无需改动站点响应。
 * G.711 A 律的 0xd4 / 0x54 会解出 ±24，能区别于数字静音且远低于周期匹配门限。
 * 第 80 点起低位优先放入最多 11 位包序号，避开起播的 16 个淡入点。前 300 包字节与旧样本一致。
 */
export async function feedCallAudio({ ssrc, quiet, holdMs, packets, noisy }: TimingSource) {
  const arrival: number[] = [];
  const epoch = performance.now();
  for (let index = 0; index < packets; index++) {
    const bytes = new Uint8Array(172);
    const header = new DataView(bytes.buffer);
    bytes.set([128, 8]);
    header.setUint16(2, index + 1);
    header.setUint32(4, 10000 + index * 160);
    header.setUint32(8, ssrc);
    if (quiet && index % 50 >= 25) bytes.fill(0xd5, 12);
    else {
      bytes.fill(0xd4, 12);
      if (noisy) {
        // 保留 79～90 点作为可校验的标记区域。其余采样每包独立变化，不复用整段周期信号。
        let seed = 73 + index;
        for (let i = 0; i < 160; i++) {
          seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
          if ((i < 79 || i > 90) && seed >= 0x80000000) bytes[12 + i] = 0x54;
        }
      }
      for (let bit = 0; bit < 11; bit++) if (index & (1 << bit)) bytes[12 + 80 + bit] = 0x54;
    }
    // 延迟一包后仍按原时钟补齐积压。与主线程卡住组分开，不能把投递前的等待归给解码器。
    const due = epoch + index * 20 + (index === 50 ? holdMs : 0);
    const remaining = due - performance.now();
    if (remaining > 0) await new Promise((done) => setTimeout(done, remaining));
    arrival.push(performance.timeOrigin + performance.now());
    self.dispatchEvent(new MessageEvent('message', { data: { __mockFeed: true, packets: [bytes.buffer] } }));
  }
  return arrival;
}

/** 排程以编号和音频时间记录，不能由排程数组下标猜测包序，静音追赶后两者不再一一对应。 */
interface ScheduledMark {
  index: number;
  submitMs: number;
  playoutMs: number;
}

/**
 * 页面仅观察 MspPlayer 在 114 后的 feed 和单次播放节点的 start。以设备时间差映射到页面时钟。
 * 受控阻塞只发生一次，放在第 51 包抵达 feed 入口与实际入队之间，位于视频首绘与音频一秒预热之后。
 */
export function observeCallTiming({
  quiet,
  stallMs,
  noisy,
  acrossFaults = false,
}: {
  quiet: boolean;
  stallMs: number;
  noisy: boolean;
  /** 仅用于连续送音期间的解码故障。保留包内实际序号，不按到达顺序给缺口后的音频重新编号。 */
  acrossFaults?: boolean;
}) {
  if (acrossFaults && (quiet || noisy || stallMs)) throw new Error('连续故障组只接收常速弱音，不叠加其它中断');
  const host = window as unknown as AudioCallHost;
  const runtime = host.cloudICP.dispatch.noplugin;
  const build = runtime.buildWebsocketCon;
  let link: CallLink | undefined;
  let ssrc = 0;
  let invalid = 0;
  let silence = 0;
  let peakAheadMs = 0;
  let blockedMs = 0;
  // 只保存标量，避免计时探针本身保留已结束的节点、音频设备或整段声音。
  let peakRate = 1;
  let lastRate = 1;
  let fasterBlocks = 0;
  let lastFastInput = 0;
  let savedMs = 0;
  let lastEnd = 0;
  let holes = 0;
  let overlapMs = 0;
  let restore: (() => void) | undefined;
  const inputMs: number[] = [];
  const marks: ScheduledMark[] = [];
  // 只在跨故障时填充。输入编号判断解码端少交了哪些包，音频时钟判断播放节点之间实际留了多少空隙。
  const inputIds: number[] = [];
  const clockStartsMs: number[] = [];
  runtime.buildWebsocketCon = new Proxy(build, {
    apply(method, owner, args) {
      ssrc = args[0].audio_ssrc;
      link = Reflect.apply(method, owner, args) as CallLink;
      return link;
    },
  });

  /** 整包较弱但有清晰标记。若收到了截断片段、串包、跨标记缩短或硬丢弃，不把结果硬凑成有效延迟。 */
  function marker(samples: Int16Array | Float32Array, offset: number) {
    const scale = samples instanceof Int16Array ? 1 : 32768;
    const level = samples[offset + 79]! * scale;
    let index = level === 8 ? -1 : 0;
    if (index !== -1) {
      for (let bit = 0; bit < 11; bit++) if (samples[offset + 80 + bit]! < 0) index |= 1 << bit;
    }
    // 除序号外也校验每个采样。仅允许浮点输出在块首使用已有的 2 ms 线性淡入，防止整包被改成同号弱音。
    const faded = scale === 32768 && offset === 0 && samples[0] === 0;
    let seed = 73 + index;
    for (let i = 0; i < 160; i++) {
      // 页面独立重算发送端信号，验证原输入和播放副本每一点。不把标记以外的实际 PCM 传回 Node。
      if (noisy) seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const negative = i < 79 || i > 90 ? noisy && seed >= 0x80000000 : i >= 80 && index & (1 << (i - 80));
      const expected = index === -1 ? 8 : negative ? -24 : 24;
      const value = faded && i < 16 ? (expected * i) / 16 : expected;
      if (samples[offset + i]! * scale !== value) invalid++;
    }
    return index;
  }

  return {
    /** 视频已出首帧，借用本次实际播放器，首包送入前完成静音并确保设备时钟运行。 */
    async enable() {
      const player = link?.videoPlayers[0];
      if (!player || !ssrc) throw new Error('未建立视频点呼或没有音频 SSRC');
      player.volume(0);
      if (player.getVolume() !== 0) throw new Error('合成输出未能静音');
      const pcm = player.pcmPlayer;
      const device = pcm.audioCtx;
      await device.resume();
      const feed = pcm.feed;
      const create = device.createBufferSource;
      pcm.feed = (data) => {
        const index = inputMs.length;
        inputMs.push(performance.timeOrigin + performance.now());
        const expected = quiet && index % 50 >= 25 ? -1 : index;
        const id = data.length === 160 ? marker(data, 0) : -1;
        if (acrossFaults) {
          if (id < 0 || id <= (inputIds.at(-1) ?? -1)) invalid++;
          inputIds.push(id);
        } else if (data.length !== 160 || id !== expected) invalid++;
        // 仅占用当前测试文档主线程，RTP 和解码两个专用线程不等待。保留完整顺序，不丢弃输入包。
        if (index === 50 && stallMs) {
          const start = performance.now();
          while (performance.now() - start < stallMs) {
            /* 模拟主线程执行耗时业务回调 */
          }
          blockedMs = performance.now() - start;
        }
        feed.call(pcm, data);
      };
      device.createBufferSource = () => {
        const node = create.call(device);
        const start = node.start.bind(node);
        node.start = (when = 0) => {
          const buffer = node.buffer!;
          const parts = buffer.getChannelData(0);
          if (buffer.sampleRate !== 8000 || parts.length % 160) invalid++;
          const submitMs = performance.timeOrigin + performance.now();
          const aheadMs = (when - device.currentTime) * 1000;
          // 实验组每只节点使用固定倍率。缩短量按原块时长减实际排程时长累计，不按删包数推算。
          const rate = node.playbackRate.value;
          const duration = buffer.duration / rate;
          if (!Number.isFinite(rate) || rate < 1 || rate > 1.067 || node.detune.value !== 0) invalid++;
          if (rate > 1) {
            fasterBlocks++;
            lastFastInput = inputMs.length;
          }
          peakRate = Math.max(peakRate, rate);
          lastRate = rate;
          savedMs += (buffer.duration - duration) * 1000;
          peakAheadMs = Math.max(peakAheadMs, aheadMs + duration * 1000);
          // 首次开始不算断档。独立计数设备时钟上的排程空隙和重叠，不用净节省量掩盖中间的缺口。
          if (lastEnd && when - lastEnd > 0.000125) holes++;
          overlapMs += Math.max(0, lastEnd - when) * 1000;
          lastEnd = when + duration;
          // start 可能使声道视图脱离。先读完标记，块内的第二包要按同一节点倍率换算到设备时钟。
          for (let offset = 0; offset + 160 <= parts.length; offset += 160) {
            const index = marker(parts, offset);
            if (index === -1) silence++;
            else {
              const offsetMs = offset / (8 * rate);
              marks.push({ index, submitMs, playoutMs: submitMs + aheadMs + offsetMs });
              if (acrossFaults) clockStartsMs.push(when * 1000 + offsetMs);
            }
          }
          start(when);
        };
        return node;
      };
      restore = () => {
        pcm.feed = feed;
        device.createBufferSource = create;
      };
      return ssrc;
    },
    /** 只轮询最近一个已入队编号。故障试验按本次真实送包进度触发，不按测试进程的定时器猜测。 */
    lastInput: () => inputIds.at(-1) ?? -1,
    /** 实际编号、页面收到的时间和设备排程分别记录。只在测试进程内对齐时钟，落盘时只保留相对时差。 */
    continuity: () => ({
      inputIds,
      inputMs,
      clockStartsMs,
      outputIds: marks.map((mark) => mark.index),
      invalid,
      silence,
      peakAheadMs,
      peakRate,
      holes,
    }),
    /** 读取前等设备队列自然排空，区分静音省略、标记缺失和正常排程。 */
    read: () => ({
      inputMs,
      marks,
      invalid,
      silence,
      peakAheadMs,
      blockedMs,
      pacing: { peakRate, lastRate, fasterBlocks, lastFastInput, savedMs, holes, overlapMs },
    }),
    /** 恢复原入口。观察对象不跨业务复用。 */
    dispose() {
      restore?.();
      runtime.buildWebsocketCon = build;
      link = undefined;
    },
  };
}

/** 原来的六秒计时样本没有倍率字段，保留原样供离线对照。新实测必须另在浏览器端核对该字段。 */
type Capture = ReturnType<ReturnType<typeof observeCallTiming>['read']>;

/**
 * 将不同线程的高精度时间用 timeOrigin 对齐，只输出相对值。Web Audio 的输出时刻是计划值，
 * 不包含网络、上行采集与编码、设备硬件延迟。统计须同时给出标记总数，避免误把没听到的包当作零延迟。
 */
export function callTimingReport(
  arrival: number[],
  capture: Omit<Capture, 'pacing'> & Partial<Pick<Capture, 'pacing'>>,
) {
  const { inputMs, marks, invalid, silence, peakAheadMs, blockedMs } = capture;
  if (!arrival.length || arrival.length !== inputMs.length || !marks.length)
    throw new Error(
      '音频计时未收齐，投递 / 入队 / 排程标记为 ' + [arrival.length, inputMs.length, marks.length].join('/'),
    );
  const first = arrival[0]!;
  const timeline = marks.map(({ index, submitMs, playoutMs }) => {
    const start = arrival[index];
    if (start === undefined) throw new Error('未知音频标记 ' + index);
    const received = inputMs[index]!;
    // 首包为零点，每包 160 点 / 8000 Hz。投递节拍误差可能为负，不截断或拿它抵消页端排队。
    const tickMs = first + index * 20;
    return {
      index,
      sinceStartMs: start - first,
      sourceLateMs: start - tickMs,
      toPageMs: received - start,
      toSubmitMs: submitMs - received,
      aheadMs: playoutMs - submitMs,
      totalMs: playoutMs - start,
      fromTickMs: playoutMs - tickMs,
    };
  });
  /** 用最近秩汇总相同一批包。分位数不能跨列相加，单独记录最慢和最后一包。 */
  function range(values: number[]) {
    const ordered = values.slice().sort((a, b) => a - b);
    return {
      min: ordered[0]!,
      p50: ordered[Math.ceil(ordered.length * 0.5) - 1]!,
      p95: ordered[Math.ceil(ordered.length * 0.95) - 1]!,
      max: ordered.at(-1)!,
    };
  }
  return {
    packets: arrival.length,
    elapsedMs: arrival.at(-1)! - first,
    blockedMs,
    invalid,
    silence,
    peakAheadMs,
    pacing: capture.pacing,
    scheduled: marks.length,
    sourceLateMs: range(timeline.map((item) => item.sourceLateMs)),
    toPageMs: range(timeline.map((item) => item.toPageMs)),
    toSubmitMs: range(timeline.map((item) => item.toSubmitMs)),
    aheadMs: range(timeline.map((item) => item.aheadMs)),
    totalMs: range(timeline.map((item) => item.totalMs)),
    fromTickMs: range(timeline.map((item) => item.fromTickMs)),
    last: timeline.at(-1)!,
    timeline,
  };
}
