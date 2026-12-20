/**
 * .090 免插件播放器候选的唯一装配点。输入必须为已审核的多窗口打包文件，
 * 输出仍是同名 ESM，保留原导出、加载次序和内联 WASM 字节，不写原件或替换常规站点。
 * 适配只在实验构建及浏览器对照中启用。换版本时先核查实际入口和原方法，禁止放宽匹配继续套用。
 */
import { build } from 'vite';
import { withCaptureLifecycle } from './capture-lifecycle.ts';
import { withCapturePcm } from './capture-pcm.ts';
import { replaceOnce } from './replace-once.ts';
import { editPlayerShell } from './player-shell.ts';
import { project, sha256, within } from './runtime.ts';

export const playerPath = 'sdk/multi/js/msp-plugin.js';
export const playerBaseline = 'b792168345c32cd5c2360ee88d480205eb8d8df8a4b938f3391afc6158d6920b';

/** 一次独立比较一个改动。诊断弱引用只供 Playwright 使用，构建候选固定不注入。 */
export interface PlayerOptions {
  bounded: boolean;
  inlineFix: boolean;
  diagnostics?: boolean;
  /** 只在合成 PCMA 回环观察有效音损失。须同时开启诊断，禁止作为默认组合发布。 */
  speechRecovery?: boolean;
  /** 独立的音频追赶候选，仅在明确选择的采集组合中使用。 */
  adaptive?: boolean;
  /** 仅供本地弱音对照。音调随速率变化，默认和独立 SDK 均不得隐式启用。 */
  weakPace?: boolean;
  /** 仅供显式开启的组合候选使用，单项播放对照保持原采集路径。 */
  capture?: boolean;
}

export { replaceOnce } from './replace-once.ts';

/** Vite 只打包新的 TypeScript 播放实现。独立闭包放在原模块内，播放器无需额外请求或 React 依赖。 */
async function buildAudioAdapter(speechRecovery: boolean, adaptive: boolean, weakPace: boolean) {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    // 固定编译值，避免宿主变量、URL 或服务器配置影响播放速度。
    define: { __ICP_WEAK_PACE__: JSON.stringify(weakPace) },
    // 仅在选定产物的 PCMPlayer 适配入口切换调度类。子类仍引用同一环形队列和排程器。
    resolve:
      speechRecovery || adaptive
        ? {
            alias: [
              {
                find: /^\.\.\/\.\.\/runtime\/media\/pcm-audio-scheduler$/,
                replacement: within(
                  project,
                  adaptive ? 'src/sdk/audio/adaptive-output.ts' : 'src/runtime/media/pcm-speech-recovery.ts',
                ),
              },
            ],
          }
        : undefined,
    build: {
      target: 'es2022',
      lib: { entry: within(project, 'src/sdk/audio/pcm-output.ts'), formats: ['iife'], name: 'icpAudioCandidate' },
      write: false,
      minify: false,
    },
  });
  const bundle = Array.isArray(result) ? result[0] : result;
  if (!bundle || !('output' in bundle) || bundle.output.length !== 1 || bundle.output[0]?.type !== 'chunk')
    throw new Error('音频适配须生成一段独立的闭包');
  return bundle.output[0].code;
}

/** 根据隔离实验选项生成转换函数。原摘要在替换前核对，避免升级 vendor 后误改其它 minify 变量。 */
export async function preparePlayerCandidate({
  bounded,
  inlineFix,
  diagnostics = false,
  speechRecovery = false,
  adaptive = false,
  weakPace = false,
  capture = false,
}: PlayerOptions) {
  if (speechRecovery && (!bounded || !diagnostics)) throw new Error('保音对照仅供本机诊断');
  if (adaptive && (!bounded || !capture || speechRecovery)) throw new Error('语音追赶仅支持独立的采集组合');
  if (weakPace && !adaptive) throw new Error('弱音速率实验仅用于已启用语音追赶的隔离候选');
  const adapter = bounded ? await buildAudioAdapter(speechRecovery, adaptive, weakPace) : '';
  /** 核对整份原文件后再抽出内联正文。所有 JS 修改都在还原正文之前进行，原有调用者可只传源文件。 */
  return (source: string, extend?: (script: string) => string) => {
    if (sha256(Buffer.from(source)) !== playerBaseline) throw new Error('播放器候选仅支持已核对的多窗口 .090 快照');
    return editPlayerShell(source, (script) => {
      let result = script;
      if (inlineFix) {
        // 内联 WASM 的 MIME 是 application/wasm。交给原 ArrayBuffer 分支可避免把整段 data URL 登记为栈地址。
        // 不改外部 URL、WASM 正文、导出、实例共享策略和原先的实例化异常处理。
        result = replaceOnce(
          result,
          'function UI(A){return A.startsWith(Rg)}',
          'function UI(A){return A.startsWith("data:")}',
        );
      }
      if (bounded) {
        const init = 'icpAudioCandidate.initPcmOutput(this,B)';
        const call = diagnostics ? 'window.__pcmProbes.set(this,' + init + ')' : init;
        result = replaceOnce(
          result,
          'class jA{constructor(B){this.init(B)}init(B){',
          adapter + '\nclass jA{constructor(B){' + call + '}init(B){',
        );
      }
      if (capture) result = withCapturePcm(withCaptureLifecycle(result));
      return extend ? extend(result) : result;
    });
  };
}
