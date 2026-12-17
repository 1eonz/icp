/**
 * 隔离实验用的 H.264 组帧器。一个解码 Worker 只接收一条本地合成流的固定头 RTP。
 * 只支持本模拟器的单 NAL（编码单元）和 FU-A（分片单元），不为真实协商、音频或 H.265 启用。
 * 收齐一张图后将 Annex B 字节和原始 90 kHz 时间戳交给同步消费者，下一包可能覆盖视图。
 */
export function createH264Assembler(
  consume: (data: Uint8Array, key: boolean, timestamp: number) => void,
  unsupported: () => void,
) {
  // 每路固定上限 2 MiB，只供 4 Mbps 测试图。遇到超大帧拒绝继续，避免持续扩容或输出截断图像。
  const buffer = new Uint8Array(2 * 1024 * 1024);
  const prefix = new Uint8Array([0, 0, 0, 1]);
  let length = 0;
  let sequence = -1;
  let timestamp = -1;
  let ssrc = -1;
  let fragment = 0;
  let damaged = false;
  let waitingKey = true;
  let stopped = false;
  let key = false;
  let sps = false;
  let pps = false;
  let picture = false;

  /** 格式超出合成样本的边界时停止本路实验。由调用方报告或请求原链路降级，不能静默吞音频。 */
  function reject() {
    stopped = true;
    unsupported();
  }

  /** 丢包、跨帧未结束和乱序均放弃残帧，直至再次收到带 SPS、PPS 参数集的完整 IDR 关键帧。 */
  function discard() {
    length = 0;
    fragment = 0;
    key = sps = pps = picture = false;
    waitingKey = true;
    damaged = true;
  }

  /** 序号按 16 位回绕，时间戳只比较是否相等，不拿 90 kHz 刻度与毫秒时钟做差。 */
  return function push(packet: Uint8Array) {
    if (stopped) return;
    if (packet.length < 13 || packet[0] !== 128 || (packet[1]! & 127) !== 102 || packet[12]! & 128) return reject();
    const header = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    const source = header.getUint32(8);
    if (ssrc !== -1 && source !== ssrc) return reject();
    ssrc = source;
    const seq = header.getUint16(2);
    const ts = header.getUint32(4);
    const marker = Boolean(packet[1]! & 128);
    if (sequence !== -1 && seq !== sequence) discard();
    sequence = (seq + 1) & 65535;
    if (ts !== timestamp) {
      if (length) discard();
      timestamp = ts;
      damaged = false;
    }
    if (damaged) return;
    let nal = packet[12]!;
    let type = nal & 31;
    let offset = 13;
    let start = true;
    if (type === 28) {
      if (packet.length < 15 || packet[13]! & 32) return reject();
      const control = packet[13]!;
      start = Boolean(control & 128);
      const end = Boolean(control & 64);
      type = control & 31;
      nal = (nal & 224) | type;
      offset = 14;
      // 分片起点重建原 NAL 头。中间分片只追加数据，不能额外插入 Annex B 起始码。
      if (start ? end || fragment !== 0 : fragment !== nal) return discard();
      fragment = end ? 0 : nal;
    } else if (fragment) return discard();
    if (type < 1 || type > 23) return reject();
    if (length + (start ? 5 : 0) + packet.length - offset > buffer.length) return reject();
    if (start) {
      buffer.set(prefix, length);
      length += prefix.length;
      buffer[length++] = nal;
      if (type === 5) key = true;
      if (type === 7) sps = true;
      if (type === 8) pps = true;
      if (type === 1 || type === 5) picture = true;
    }
    buffer.set(packet.subarray(offset), length);
    length += packet.length - offset;
    if (!marker) return;
    if (fragment || !picture || (waitingKey && !(key && sps && pps))) return discard();
    waitingKey = false;
    try {
      consume(buffer.subarray(0, length), key, timestamp);
    } finally {
      // 业务回调抛错也不能把下一帧拼进本帧。模拟器每个时间戳只含一张图。
      length = 0;
      key = sps = pps = picture = false;
      damaged = true;
    }
  };
}
