/**
 * 合成下行文件供读入器与浏览器复用。只生成合成时标、静音和用于检查分轨的占位 NAL，
 * 不含设备、登录信息或可显示的现场图像。实际解码另用用户在本机显式选择的录制。
 */

/** 包记录长度与相对毫秒用小端，RTP 头用网络字节序。音频的 Marker 也可能为 1，不能当成视频。 */
function packet(pt: 0 | 102, seq: number, ms: number, stamp: number, source: number) {
  const size = pt === 0 ? 172 : 14;
  const data = Buffer.alloc(12 + size);
  data.writeUInt32LE(size);
  data.writeDoubleLE(ms, 4);
  data[12] = 0x80;
  data[13] = pt | 128;
  data.writeUInt16BE(seq, 14);
  data.writeUInt32BE(stamp, 16);
  data.writeUInt32BE(source, 20);
  if (pt === 0) data.fill(0xff, 24);
  else data[24] = seq === 65535 ? 0x67 : 0x41;
  return data;
}

/** 每次用合成编号生成可单独损坏的索引、文件头和包。实际源按声音先到排列，不能按数组后两项猜测轨道。 */
export function conferenceRecording(cid = '92100') {
  const entry = {
    cid,
    file: 'rtp_' + cid + '.bin',
    callee: 'private-name',
    ssrc: [11, 22, 44, 33],
    pts: { 0: 3, 102: 2 },
    packets: 5,
    bytes: 544,
    durationMs: 40,
  };
  const header = { ...structuredClone(entry), video_ssrc: '11', audio_ssrc: '22' };
  const packets = [
    packet(0, 65535, 0, 900, 44),
    packet(102, 65535, 0, 0xfffffff0, 33),
    packet(0, 0, 20, 1060, 44),
    packet(102, 0, 35, 2984, 33),
    packet(0, 1, 40, 1220, 44),
  ];
  /** 两个入口都从文件字节开始核对，避免只检查内存对象，漏掉长度、编码和偏移问题。 */
  function files() {
    const index = Buffer.from(JSON.stringify({ format: 'ICPRTP01', routes: [entry] }));
    const json = Buffer.from(JSON.stringify(header));
    const start = Buffer.alloc(12);
    start.write('ICPRTP01');
    start.writeUInt32LE(json.length, 8);
    return [
      { name: 'index.json', mimeType: 'application/json', buffer: index },
      { name: entry.file, mimeType: 'application/octet-stream', buffer: Buffer.concat([start, json, ...packets]) },
    ];
  }
  return { entry, header, packets, files };
}
