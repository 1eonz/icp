/**
 * 只注入本机组合版回放页的 8 kHz 单声道测量器。按输入、环形队列和 Web Audio 节点三方对账，
 * 不改生产调度器、不拷贝波形、不读麦克风。整包静音标签只能估计被裁样本来自哪类包，不能判定漏字。
 */
import type { PcmAudioScheduler } from '../../src/runtime/media/pcm-audio-scheduler';

type Output = Pick<PcmAudioScheduler, 'stats'>;
type Counter = {
  feed: (samples: Int16Array, deliver: () => void) => void;
  start: (whenSeconds: number, frames: number) => void;
  finish: () => {
    peakPendingMs: number;
    gaps: number;
    maxGapMs: number;
    catchUpMs: number | null;
    quietFrames: number;
    overlapFrames: number;
    trimmedFrames: number;
    trimmedFromNonQuietFrames: number;
    remainingFrames: number;
    failedFrames: number;
  };
};

/** 仅供 Playwright 页面读取。普通 SDK、锁定原件和历史诊断组都不装配此属性。 */
export type SpeechWindow = Window & {
  __measureSpeech?: (output: Output, clock: Pick<AudioContext, 'currentTime'>) => Counter;
};

/** 整体注入，函数体不依赖模块变量。标签与队列同步出入，累计长度不超过待播预算加一份在途输入。 */
export function installSpeechMeter() {
  (window as SpeechWindow).__measureSpeech = (output, clock) => {
    const tags: Array<{ quiet: boolean; frames: number }> = [];
    let quietFrames = 0;
    let overlapFrames = 0;
    let dropped = 0;
    let trimmedFromNonQuietFrames = 0;
    let peakPendingMs = 0;
    let tailSeconds = 0;
    let gaps = 0;
    let maxGapMs = 0;
    let highSeconds: number | undefined;
    let lastInputSeconds: number | undefined;
    let catchUpMs: number | null = null;

    /** 跟随读指针移动。排程和超限淘汰都从队首取样本，跨包时拆开计数，避免把半包扩大成整包。 */
    function remove(frames: number, trimmed: boolean) {
      while (frames > 0) {
        const tag = tags[0];
        if (!tag) throw new Error('语音观察到的队列比实际消费短');
        const used = Math.min(tag.frames, frames);
        if (trimmed && !tag.quiet) trimmedFromNonQuietFrames += used;
        tag.frames -= used;
        frames -= used;
        if (!tag.frames) tags.shift();
      }
    }

    /** 限长在送入和定时调度前都可能触发。每次按累计量的差值扣除，再处理本次节点消费。 */
    function trim(total: number) {
      remove(total - dropped, true);
      dropped = total;
    }

    return {
      feed(samples, deliver) {
        const before = output.stats;
        trim(before.droppedFrames);
        const now = clock.currentTime;
        // 恢复时间只算仍有连续输入时的首轮 240 → 160 ms，不能把试验结束后的自然排空计为追赶。
        if (lastInputSeconds !== undefined && now - lastInputSeconds >= 0.06) highSeconds = undefined;
        if (highSeconds !== undefined && before.totalPendingMs <= 160 && catchUpMs === null)
          catchUpMs = (now - highSeconds) * 1000;
        lastInputSeconds = now;
        const quiet = samples.every((value) => Math.abs(value) <= 8);
        deliver();
        const after = output.stats;
        // feed 同步期间没有定时排程，写入数等于队列净增量加上被挤出量。静音和周期处理发生在入队之前。
        const written = after.queuedFrames - before.queuedFrames + (after.droppedFrames - before.droppedFrames);
        if (written < 0 || written > samples.length) throw new Error('语音单次入队量异常');
        if (written) tags.push({ quiet, frames: written });
        if (quiet) quietFrames += samples.length - written;
        else overlapFrames += samples.length - written;
        trim(after.droppedFrames);
        peakPendingMs = Math.max(peakPendingMs, before.totalPendingMs, after.totalPendingMs);
        if (highSeconds === undefined && after.totalPendingMs >= 240) highSeconds = now;
      },
      start(whenSeconds, frames) {
        trim(output.stats.droppedFrames);
        remove(frames, false);
        // 设备排程使用秒。排除首次起播和一个采样周期以内的浮点差，不将间隙等同于实际扬声器静音。
        if (tailSeconds && whenSeconds - tailSeconds > 1 / 8000) {
          gaps++;
          maxGapMs = Math.max(maxGapMs, (whenSeconds - tailSeconds) * 1000);
        }
        tailSeconds = whenSeconds + frames / 8000;
      },
      finish() {
        const stats = output.stats;
        trim(stats.droppedFrames);
        if (tags.reduce((total, tag) => total + tag.frames, 0) !== stats.queuedFrames + stats.failedScheduleFrames)
          throw new Error('语音标签与队列剩余数量不一致');
        return {
          peakPendingMs,
          gaps,
          maxGapMs,
          catchUpMs,
          quietFrames,
          overlapFrames,
          trimmedFrames: dropped,
          trimmedFromNonQuietFrames,
          remainingFrames: stats.queuedFrames,
          failedFrames: stats.failedScheduleFrames,
        };
      },
    };
  };
}
