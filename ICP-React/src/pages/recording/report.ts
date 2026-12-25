/**
 * 本机测量的可分享摘要。这里只接受低频数字快照，完全不接触 File、媒体包、日志或页面地址。
 * 比较两轮时先检查解码选择、实际画布、前后台、暂停和是否完整收尾，避免把测试条件变化误认为优化。
 */
import type { ReplayStats } from '../../runtime/mock/recording/sdk';

/** 取回放开始时的设置。操作中途改变布局、切后台或暂停都要标注，不能用下一次回放的选项覆盖。 */
export interface ReplayConditions {
  sdkId: string;
  wasm: boolean;
  fullTexture: boolean;
  viewportWidth: number;
  viewportHeight: number;
  pixelRatio: number;
  hidden: boolean;
  paused: boolean;
  layoutChanged: boolean;
}

// 逐路白名单中只有匿名路序、计数、尺寸和相对耗时。新增的 SDK 诊断字段默认不导出。
const counters = [
  'route',
  'pt',
  'durationMs',
  'packets',
  'decoderPackets',
  // 音频包数来自去标识后的录制摘要，PCM 块数来自页面接收。不同音频设备只记录播放器读回的增益。
  'audioPackets',
  'sourceMismatches',
  'pcmuSubmitted',
  'pcmBlocks',
  'pcmSamples',
  'audioGain',
  'positionMs',
  'decoded',
  'received',
  'wasmFrames',
  'webCodecsFrames',
  'drawn',
  'dropped',
  'dropBefore5Ms',
  'dropAtLeast40Ms',
  'sampled',
  'width',
  'height',
  'canvasWidth',
  'canvasHeight',
  'firstMs',
  'meanFps',
  'maxGapMs',
  'ackCount',
  'ackAtLeast40Ms',
  'ackAtLeast50Ms',
  'ackMs',
  'ackMaxMs',
  'restarts',
] as const;

/**
 * 只在本轮停止后序列化一次，返回最多十六路的本地 JSON 文本。均耗按成功绘制张数计算，未绘制不报零毫秒。
 * completed 表示已观察到整批正常收尾，不保证全部窗口都出图，故保留每路独立的失败与重建状态。
 */
export function replayReport(rows: readonly ReplayStats[], run: ReplayConditions, completed: boolean) {
  return JSON.stringify(
    {
      completed,
      // 只允许清单推导的组合编号，避免误把目录、环境说明或页面上其它属性写入本地报告。
      sdkId: /^integrated-[0-9a-f]{20}$/.test(run.sdkId) ? run.sdkId : null,
      decoder: run.wasm ? 'WASM' : 'auto',
      fullTexture: run.fullTexture,
      viewportWidth: run.viewportWidth,
      viewportHeight: run.viewportHeight,
      pixelRatio: run.pixelRatio,
      hidden: run.hidden,
      paused: run.paused,
      layoutChanged: run.layoutChanged,
      routes: rows.map((row) => {
        const values = counters.map((key) => {
          const value = row[key];
          return [key, typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(2)) : null];
        });
        const codec = row.codec === 'WASM' || row.codec === 'WebCodecs' ? row.codec : null;
        return {
          ...Object.fromEntries(values),
          codec,
          failed: !!row.failed,
          inputEnded: !!row.done,
          meanRenderMs: row.drawn ? Number((row.renderMs / row.drawn).toFixed(3)) : null,
        };
      }),
    },
    null,
    2,
  );
}
