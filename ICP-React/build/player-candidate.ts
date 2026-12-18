/**
 * .090 免插件播放器候选的唯一装配点。输入必须为已审核的多窗口打包文件，
 * 输出仍是同名 ESM，保留原导出、加载次序和内联 WASM 字节，不写原件或替换常规站点。
 * 适配只在实验构建及浏览器对照中启用。换版本时先核查实际入口和原方法，禁止放宽匹配继续套用。
 */
import { build } from 'vite';
import { project, sha256, within } from './runtime.ts';

export const playerPath = 'sdk/multi/js/msp-plugin.js';
export const playerBaseline = 'b792168345c32cd5c2360ee88d480205eb8d8df8a4b938f3391afc6158d6920b';

/** 一次独立比较一个改动。诊断弱引用只供 Playwright 使用，构建候选固定不注入。 */
export interface PlayerOptions {
  bounded: boolean;
  inlineFix: boolean;
  diagnostics?: boolean;
}

/** 精确匹配已审核的唯一语句。拒绝静默跳过或批量替换其它版本的同名实现。 */
export function replaceOnce(source: string, anchor: string, replacement: string) {
  const first = source.indexOf(anchor);
  if (!anchor || first < 0 || source.indexOf(anchor, first + 1) >= 0) throw new Error('候选装配位置不唯一 ' + anchor);
  return source.slice(0, first) + replacement + source.slice(first + anchor.length);
}

/** Vite 只打包新的 TypeScript 播放实现。独立闭包放在原模块内，播放器无需额外请求或 React 依赖。 */
async function buildAudioAdapter() {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    publicDir: false,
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
export async function preparePlayerCandidate({ bounded, inlineFix, diagnostics = false }: PlayerOptions) {
  const adapter = bounded ? await buildAudioAdapter() : '';
  return (source: string) => {
    if (sha256(Buffer.from(source)) !== playerBaseline) throw new Error('播放器候选仅支持已核对的多窗口 .090 快照');
    let result = source;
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
    return result;
  };
}
