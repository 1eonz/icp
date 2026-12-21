/**
 * 旧音频回调为小端 16 位 PCM，传入的是 WASM 有效区间或 Worker 已移交的消息体。
 * 常规播放只同步读取，环形队列会在返回前保存样本。需要跨回调保留的调试或透传音频必须单独持有。
 */
const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/** 所有长度均为字节。遇到半个末样本沿用原有舍尾规则，未对齐或大端设备逐个读取。 */
export function readPcmSamples(bytes: Uint8Array, copy: boolean) {
  const count = Math.floor(bytes.byteLength / 2);
  if (littleEndian && bytes.byteOffset % 2 === 0) {
    const view = new Int16Array(bytes.buffer, bytes.byteOffset, count);
    return copy ? view.slice() : view;
  }
  const samples = new Int16Array(count);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < count; i++) samples[i] = view.getInt16(i * 2, true);
  return samples;
}

/** 按有效视图取字节，显式保留 byteOffset。调用方提供的相邻数据不得随本包一起播放或回传。 */
export function pcmBytes(source: ArrayBuffer | ArrayBufferView, size: number) {
  const length = Math.min(size, source.byteLength);
  return ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, length)
    : new Uint8Array(source, 0, length);
}
