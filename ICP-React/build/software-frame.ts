/**
 * .090 解码 Worker 的 WebCodecs 软件档装配。保留原 112 对象、序号、限流条件与 130 消费路径。
 * 不在 Worker 里改动 RTP 组帧、关键帧等待、WASM 解码和普通 115 输出，输入摘要由外层复核。
 */
import { createSoftwareFrameCopy } from '../src/sdk/bridge/software-frame.ts';
import { replaceOnce } from './replace-once.ts';

/** 只接受带原临时分支的完整脚本。原同步错误会在 clone 后直接跳出，既无画面也没有释放副本。 */
export function withSoftwareFrames(source: string) {
  const begin = source.indexOf('let g_yuvExpLogged = false;');
  const handler = 'const handleFrame = (videoFrame) => {';
  const switchAt = source.indexOf(
    "if (null != webVideoCodecsDecoder && 'prefer-software' === webVideoCodecsDecoder.getDecodeType()) {",
    begin,
  );
  const limit = source.indexOf('if (g_yuvThrottleEnabled && g_yuvInFlight', switchAt);
  const allocate = source.indexOf('const ySize = w * h;', limit);
  const post = source.indexOf('g_yuvInFlight = true;', allocate);
  const reject = source.indexOf('}).catch(e => {', post);
  const end = source.indexOf('// 在途背压：', reject);
  const points = [begin, source.indexOf(handler), switchAt, limit, allocate, post, reject, end];
  if (points.some((position, i) => position < 0 || (i > 0 && position <= points[i - 1]!)))
    throw new Error('无法确认 WebCodecs 软件档转换边界');
  const dispatch = source.slice(post, reject);
  if (
    !source.slice(allocate, post).includes("clone.copyTo(data, { format: 'I420' })") ||
    !dispatch.includes('type: ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA, seq: g_yuvInFlightSeq') ||
    !source.slice(reject, end).includes('clone.close();')
  )
    throw new Error('WebCodecs 软件档的像素、序号或回收方式已变化');
  // 继续使用原发送片段的在途计数和发送失败处理。像素复制确实失败时，进入原解码失败降级路径。
  const setup = [
    createSoftwareFrameCopy.toString(),
    'const icpSoftwareFrame = createSoftwareFrameCopy((data,pts,w,h) => {',
    dispatch,
    '}, () => { g_yuvDropCount++; void triggerDegrade("decode-error"); });',
    '',
  ].join('\n');
  const guarded = [
    source.slice(0, begin),
    setup,
    source.slice(source.indexOf(handler), switchAt),
    // Firefox 可能在软件档返回 BGRX。此时保持原生 VideoFrame 并走既有 115 分支，
    // 不能将四色分量字节标为 112 的 I420，也不能像旧条件一样直接丢掉全部可绘帧。
    "if (webVideoCodecsDecoder && webVideoCodecsDecoder.getDecodeType() === 'prefer-software' && videoFrame.format === 'I420') {",
    source.slice(limit, allocate),
    'void icpSoftwareFrame.copy(videoFrame); return; }\n',
    source.slice(end),
  ].join('');
  // 主动停止及内部自愈均撤销旧副本，避免旧 Promise 在新一代恢复后写入在途窗口。
  let script = guarded;
  for (const anchor of ['case ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP: {', 'g_wasmFallbackRequested = true;']) {
    script = replaceOnce(script, anchor, anchor + '\nicpSoftwareFrame.reset();');
  }
  return script;
}
