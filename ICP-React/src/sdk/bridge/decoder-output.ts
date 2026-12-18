/**
 * 解码 Worker 的独占输出发送器，供显式选择的 .090 候选使用。普通页面、共享线程和 RTP 输入无需配合。
 * 仅接管已从 WASM 堆复制出来的 112 I420 及 114 PCM 消息，禁止转移线性内存本身或输入分片。
 */
type DecoderOutput = { size: number } & ({ data: Uint8Array } | { start: Uint8Array });

/**
 * 直接交出恰好覆盖整份样本的独占副本。成功后线程不可再读写或复用它，页面仍收到相同字段和可用字节。
 * 只有转移请求在脱离前被平台明确拒绝时才尝试一次结构化克隆，避免重复发送或掩盖原业务异常。
 * 此函数由构建器内嵌进模块 Worker，调用方须保证副本没有其他持有者，不能只靠 byteLength 判断所有权。
 */
export function postDecoderOutput(
  packet: DecoderOutput,
  heap: ArrayBufferLike,
  channel: { postMessage: (value: DecoderOutput, transfer?: ArrayBuffer[]) => void },
) {
  const data = 'data' in packet ? packet.data : packet.start;
  const buffer = data.buffer;
  if (
    !(buffer instanceof ArrayBuffer) ||
    buffer === heap ||
    data.byteOffset !== 0 ||
    data.byteLength !== packet.size ||
    buffer.byteLength !== packet.size ||
    !packet.size
  ) {
    channel.postMessage(packet);
    return;
  }
  try {
    channel.postMessage(packet, [buffer]);
  } catch (error) {
    // DataCloneError 可能表示目标运行时不接受此缓冲的所有权转移。已脱离时无法安全重试。
    if (!(error instanceof DOMException) || error.name !== 'DataCloneError' || !buffer.byteLength) throw error;
    channel.postMessage(packet);
  }
}
