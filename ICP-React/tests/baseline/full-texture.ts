/** 单变量对照只在本机 Playwright 服务的内存中生效，使用同一版播放器和初始化参数，不回写正式组合。 */
import { replaceOnce } from '../../build/replace-once.ts';

export const playerPath = 'sdk/multi/js/msp-plugin.js';

/** 仅把是否预采样的结果固定为空。定位不唯一时直接失败，不能在不确定的版本上报告收益。 */
export function fullTexture(sdk: ReadonlyMap<string, Buffer>) {
  const current = sdk.get(playerPath);
  if (!current) throw new Error('缺少组合播放器');
  const line = 'function previewLuma(previous, data, sourceWidth, sourceHeight, width, height) {';
  const baseline = replaceOnce(current.toString('utf8'), line, line + '\n  return null;');
  return Buffer.from(baseline);
}
