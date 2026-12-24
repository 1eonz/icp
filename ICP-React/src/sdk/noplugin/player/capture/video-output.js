/**
 * 摄像头上行写端。WASM 已给出完整 RTP，WebCodecs 给出带起始码的 Annex B 访问单元。
 * 每次打开视频都独占写端、序列号和时间戳。相机切换后 gate 立即失效，旧写端不再发送。
 */
const maxPacketBytes = 1400;
const rtpHeaderBytes = 12;
const fragmentHeaderBytes = 2;
const fragmentBytes = maxPacketBytes - rtpHeaderBytes - fragmentHeaderBytes;
const clockStep = 3000; // 旧硬编码路径固定递增 3000 个 90 kHz 时钟单位，不根据本地采集频率改线上的时标。

// 只在逐帧管道失败、同步进入原画布方法时交接一次写端。通过采集器隔离并发话路，
// 不给旧宿主扩展方法参数，也不让以后主动开启的画布继承已经结束的通话。
const canvasHandoffs = new WeakMap();

/** 原生写端已失效时不能再向 WritableStream 写入。新画布只借用本路封包状态和交付函数。 */
export function recoverVideoByCanvas(capture, input) {
  const send = input.output?.sendCanvasPacket;
  if (!send) return capture.processVideoStreamByCanvas();
  canvasHandoffs.set(capture, send);
  try {
    return capture.processVideoStreamByCanvas();
  } finally {
    canvasHandoffs.delete(capture);
  }
}

/** 必须在等待 WASM 之前领取。实际发包时由新画布的 input.active 决定发送资格。 */
export function takeCanvasOutput(capture) {
  const send = canvasHandoffs.get(capture);
  canvasHandoffs.delete(capture);
  return send;
}

/** 只从原生编码块拷贝一次，扫描三字节或四字节边界。各单元临时借用同一帧，封装 RTP 时再写入独占字节。 */
function splitAnnexB(chunk) {
  const frame = new Uint8Array(chunk.byteLength);
  chunk.copyTo(frame);
  const units = [];
  let start = 0;
  for (let i = 0; i < frame.length - 4; i++) {
    if (frame[i] || frame[i + 1]) continue;
    let prefix = 0;
    if (frame[i + 2] === 1) prefix = 3;
    else if (frame[i + 2] === 0 && frame[i + 3] === 1) prefix = 4;
    if (!prefix) continue;
    if (i > start) units.push(frame.subarray(start, i));
    start = i + prefix;
    i = start - 1;
  }
  if (start < frame.length) units.push(frame.subarray(start));
  return units;
}

/** 原发送端跳过未分片的访问单元分隔符和前缀单元，后续 marker 仍落在最后一个可发送单元上。 */
function omitted(unit) {
  const type = unit[0] & 0x1f;
  return type === 0x09 || type === 0x0e;
}

/** 按原网络字节序直接写入一次分配的完整 RTP，序号、时间戳按固定宽度自然回绕。 */
function allocatePacket(session, size, last) {
  const packet = new Uint8Array(rtpHeaderBytes + size);
  const header = new DataView(packet.buffer);
  packet[0] = 0x80;
  packet[1] = 102 | (last ? 0x80 : 0);
  header.setUint16(2, session.sequence++, false);
  header.setUint32(4, session.timestamp, false);
  header.setUint32(8, session.ssrc, false);
  return packet;
}

/** 超出一包时使用 FU-A 分片，只在最后一个单元的末片标记帧尾。每个包独立发送，外部可转移或留存。 */
function writeUnit(session, unit, lastUnit) {
  if (unit.length <= maxPacketBytes - rtpHeaderBytes) {
    if (omitted(unit)) return;
    const packet = allocatePacket(session, unit.length, lastUnit);
    packet.set(unit, rtpHeaderBytes);
    session.onData(packet.buffer);
    return;
  }
  for (let start = 1; start < unit.length && session.gate.enabled; start += fragmentBytes) {
    const end = Math.min(start + fragmentBytes, unit.length);
    const last = end === unit.length;
    const packet = allocatePacket(session, end - start + fragmentHeaderBytes, last && lastUnit);
    packet[12] = (unit[0] & 0xe0) | 28;
    packet[13] = (unit[0] & 0x1f) | (start === 1 ? 0x80 : 0) | (last ? 0x40 : 0);
    packet.set(unit.subarray(start, end), rtpHeaderBytes + fragmentHeaderBytes);
    session.onData(packet.buffer);
  }
}

/**
 * 原生编码中途降级时，WASM 已经封好 RTP，不能再次按 Annex B 拆包。若本代已发过原生包，
 * 只续写原 16 位序号和 90 kHz 时钟，同帧多片共用时间戳。SSRC、载荷和帧尾标记原样保留。
 * 第一帧之前已经降级的通话沿用 WASM 自己的初始时标和序号。
 */
function writeFallbackPacket(session, packet) {
  if (packet.byteLength < rtpHeaderBytes) return;
  if (session.sequence && (packet[1] & 0x7f) === 102) {
    const header = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    header.setUint16(2, session.sequence++, false);
    header.setUint32(4, session.timestamp, false);
    if (packet[1] & 0x80) session.timestamp += clockStep;
  }
  // 原生出口一直交付独占 ArrayBuffer，堆回调已经为本包分配了刚好够用的字节。
  session.onData(packet.buffer);
}

/** 由 camera.sinks 在构造和每次换设备时调用，始终保留旧播放器两个写端字段。 */
export function installVideoOutputs(capture, gate) {
  const session = { gate, sequence: 0, timestamp: clockStep, ssrc: capture.ssrcVideo, onData: capture.onData };
  // 原生路径交付 ArrayBuffer，且已发出的原生帧决定后续序号和时标。画布回退继续沿用同一规则。
  gate.sendCanvasPacket = (packet) => writeFallbackPacket(session, packet);
  capture.outputSoftEncodeVideoStream = new WritableStream({
    onData: capture.onData,
    /** 先核对写端仍属于当前摄像头，编码配置对象没有媒体字节，不参与发送。 */
    write(chunk) {
      if (gate.enabled && chunk.byteLength > 0) this.onData(chunk);
    },
    /** 管道已停止，只记录错误类别，不记录媒体内容。 */
    abort(error) {
      console.warn('[VideoCapture] 软件编码发送中止', error?.name);
    },
  });
  capture.outputHardEncodeVideoStream = new WritableStream({
    /** 先核对写端仍属于当前摄像头，编码配置对象没有媒体字节，不参与发送。 */
    write(chunk) {
      if (!gate.enabled || !chunk.byteLength) return;
      if (chunk instanceof Uint8Array) return writeFallbackPacket(session, chunk);
      const units = splitAnnexB(chunk);
      let last = units.length - 1;
      while (last >= 0 && omitted(units[last])) last--;
      for (let i = 0; i < units.length && gate.enabled; i++) writeUnit(session, units[i], i === last);
      session.timestamp += clockStep;
    },
    /** 管道已停止，只记录错误类别，不记录媒体内容。 */
    abort(error) {
      console.warn('[VideoCapture] 硬件编码发送中止', error?.name);
    },
  });
}
