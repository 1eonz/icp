/**
 * .090 播放器内联原始 WASM 的 Base64 文本超过 1600 万字符。仅在 Node 构建阶段暂存这段连续文本，
 * 防止每一处播放器适配都让 JS 引擎重复展开整份大字符串。还原后仍按完整文件计算摘要和构建清单。
 */
import { replaceOnce } from './replace-once.ts';

const prefix = 'new URL("data:application/wasm;base64,';
const suffix = '",import.meta.url).href';
const token = '<ICP_ORIGINAL_WASM_BYTES>';

/**
 * 输入须由上层完成原始播放器摘要检查。适配器只能接触 JS 外壳，原字节不解码、不重排。
 * 入口不唯一、结束边界漂移、适配时遗漏或复制了占位符都必须失败，不能产出带有临时标记的模块。
 */
export function editPlayerShell(source: string, adapt: (script: string) => string) {
  const index = source.indexOf(prefix);
  const start = index + prefix.length;
  const end = source.indexOf('"', start);
  if (
    index < 0 ||
    end <= start ||
    !source.startsWith(suffix, end) ||
    source.includes(prefix, start) ||
    source.includes(token)
  )
    throw new Error('播放器内联 WASM 边界不匹配');
  const shell = source.slice(0, start) + token + source.slice(end);
  const updated = adapt(shell);
  if (!updated.includes(prefix + token + suffix)) throw new Error('装配后原内联 WASM 位置发生变化');
  return replaceOnce(updated, token, source.slice(start, end));
}
