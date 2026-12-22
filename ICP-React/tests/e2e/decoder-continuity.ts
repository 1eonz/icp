/**
 * 在一条持续送音的合成呼叫内定位四次解码故障。RTP 线程按 20 ms 一包送入，
 * 页面按弱音标记识别真正到达播放器的内容，AudioContext 的秒时钟独立判断排程空隙。
 * 这里不推算实际声卡延迟。绝对时钟、会话对象和媒体内容都不写入结果。
 */
import type { observeCallTiming } from './call-timing';

type AudioTrace = ReturnType<ReturnType<typeof observeCallTiming>['continuity']>;
const packetMs = 20;
const oneSampleMs = 1000 / 8000;

/** 只保留相邻时刻的差值，毫秒保留一位。页面和线程的高精度时钟可能有亚毫秒量化误差。 */
function ms(value: number) {
  return Math.round(value * 10) / 10;
}

/** 单个窗口必须覆盖实际到达的画面和音频。只有一项时无法测量间距，不能填零。 */
function largestGap(times: number[]) {
  if (times.length < 2) throw new Error('缺少连续的媒体时刻');
  let longest = 0;
  for (let i = 1; i < times.length; i++) {
    const gap = times[i]! - times[i - 1]!;
    if (!Number.isFinite(gap) || gap < 0) throw new Error('媒体时钟或顺序不正确');
    longest = Math.max(longest, gap);
  }
  return ms(longest);
}

/**
 * 取实际输入中未交付到下一级的编号区间。含起止编号，不将缺失包补作静音，也不允许重复或倒序。
 * 分两次比对可区分解码交接期的缺包和到达播放器后没有排程的音频。
 */
function missingPackets(sent: number[], received: number[]) {
  const missing: { first: number; last: number }[] = [];
  let position = 0;
  for (const id of sent) {
    if (received[position] === id) {
      position++;
      continue;
    }
    const range = missing.at(-1);
    if (range && range.last + 1 === id) range.last = id;
    else missing.push({ first: id, last: id });
  }
  if (position !== received.length) throw new Error('出现未投递、重复或倒序的标记');
  return missing;
}

/**
 * armed 是解码线程安排下一次故障的时刻。arrival、uploads 和 armed 都已按 timeOrigin 对齐，
 * 单位毫秒。按相邻两次故障分段，保留每段之前的最后一个时刻，避免漏掉跨边界的长停顿。
 * 一旦传入非正常节拍、丢了首尾或没有在下一次故障前恢复，必须单独排查，不能生成正常报告。
 */
export function decoderContinuity(arrival: number[], armed: number[], uploads: number[], audio: AudioTrace) {
  const { inputIds, inputMs, outputIds, clockStartsMs } = audio;
  const start = arrival[0]!;
  const end = arrival.at(-1)!;
  if (
    arrival.length !== 1200 ||
    armed.length !== 4 ||
    !armed.every((at, i) => at > (armed[i - 1] ?? start) && at < end) ||
    audio.invalid !== 0 ||
    audio.silence !== 0 ||
    audio.peakRate !== 1 ||
    !(audio.peakAheadMs > 0 && audio.peakAheadMs <= 130.001) ||
    inputMs.length !== inputIds.length ||
    clockStartsMs.length !== outputIds.length ||
    outputIds[0] !== 0 ||
    outputIds.at(-1) !== arrival.length - 1
  )
    throw new Error('故障组送包条件、首尾标记或时钟不完整');
  const missingAtPlayer = missingPackets(
    arrival.map((_, index) => index),
    inputIds,
  );
  const missingAtOutput = missingPackets(inputIds, outputIds);
  // 时间戳是每包的起点。只有超过一个采样周期的余量才记为空隙，不能把正常的 20 ms 当作卡顿。
  const holes = [];
  for (let i = 1; i < clockStartsMs.length; i++) {
    const gap = clockStartsMs[i]! - clockStartsMs[i - 1]! - packetMs;
    if (!Number.isFinite(gap) || gap < -oneSampleMs) throw new Error('音频节点排程重叠或时钟异常');
    if (gap > oneSampleMs) holes.push({ after: outputIds[i - 1]!, durationMs: ms(gap) });
  }
  if (audio.holes !== holes.length) throw new Error('音频时钟与播放节点的空隙计数不同');
  const pictures = uploads.filter((at) => at >= start && at <= end);
  const longestVideoMs = largestGap(pictures);
  const longestInputMs = largestGap(inputMs);
  const faults = armed.map((at, index) => {
    const until = armed[index + 1] ?? end;
    /** 取故障前一次和下一次故障前的全部时刻。首个时间可能对应故障前已经在途的帧。 */
    function span(times: number[]) {
      const first = times.findIndex((value) => value >= at);
      if (first <= 0) throw new Error('故障前后没有对应媒体');
      const group = times.slice(first - 1).filter((value) => value < until);
      if (group.length < 11) throw new Error('故障后未重新取得十个媒体样本');
      return { gapMs: largestGap(group), tenthMs: ms(group[10]! - at) };
    }
    return { armedMs: ms(at - start), input: span(inputMs), video: span(pictures) };
  });
  return {
    sent: arrival.length,
    received: inputIds.length,
    scheduled: outputIds.length,
    uploaded: pictures.length,
    longestSourceMs: largestGap(arrival),
    longestInputMs,
    longestVideoMs,
    longestHoleMs: Math.max(0, ...holes.map((item) => item.durationMs)),
    holes,
    missingAtPlayer,
    missingAtOutput,
    faults,
  };
}
