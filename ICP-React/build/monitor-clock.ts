/**
 * 仅服务于显式 --aligned 的本机模拟页。通过内存响应校正合成码流节拍，原模拟器和 SDK 的文件均不回写。
 * 对照测试复用同一处时基处理，防止演示与实测分别实现两种时钟。
 */
import { readFileSync } from 'node:fs';
import { replaceOnce as substitute } from './replace-once.ts';
import { sha256, targets, verifyResource } from './runtime.ts';

/**
 * 只调整合成源的墙钟调度。原 tStart 在逐路建链前记录，落后超过 400 ms 时只修正当轮的 next。
 * 下一轮又从旧起点计算，可能一直在工作结束后多等 40 ms。实验用第一轮喂流作为独立时基，
 * 后续超过同一阈值时同步移动时基。保留统计起点、包序号、90 kHz 时间戳以及每一张压缩帧。
 */
export function withFeedClock(source: string) {
  const tick = 'function feedTick() {';
  const feed = substitute(source, tick, 'var feedOriginMs = 0;\n' + tick);
  const original = 'var next = tStart + (streams[0] ? streams[0].fedCount : 1) * FRAME_MS;';
  const anchored = substitute(
    feed,
    original,
    `var sent = streams[0].fedCount;
    if (sent === 1) feedOriginMs = now;
    var next = feedOriginMs + sent * FRAME_MS;`,
  );
  const rebase = 'next = performance.now() + FRAME_MS;';
  return substitute(anchored, rebase, rebase + '\n      feedOriginMs = next - sent * FRAME_MS;');
}

/**
 * 使用不同来源端口运行原版对照与校时预览。校验当前 .090 模拟器的单独摘要，防止运行锁更新后误套旧定位。
 * 只替换模拟页本身的送包器，保持已有候选映射、真实网络收包、解码保护以及页面回调原样。
 */
export function alignedMonitor(original?: ReadonlyMap<string, Buffer>) {
  const path = 'sdk/multi/js/mock-monitor.js';
  const digest = '419d9b2028d5d2c4ae3e76f23ba2438a1a23e485b687b2b5c605f10c51d52f8b';
  const resource = targets.get(path);
  if (original?.has(path) || resource?.sha256 !== digest) throw new Error('模拟器版本或替换目标不匹配');
  verifyResource(resource);
  const bytes = readFileSync(resource.source);
  if (sha256(bytes) !== digest) throw new Error('模拟器输入内容发生变化');
  const result = new Map(original);
  const title = "document.title = '【合成源校时】' + document.title;";
  result.set(path, Buffer.from(withFeedClock(bytes.toString('utf8')) + '\n' + title + '\n'));
  return result;
}
