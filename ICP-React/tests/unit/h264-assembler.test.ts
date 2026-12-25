/** 合成关键帧与分片测试，只验证 RTP 到 Annex B 的字节、边界与恢复，不将测试字节当作可播放视频。 */
import { expect, test, vi } from 'vitest';
import { createH264Assembler } from '../../src/runtime/media/h264-assembler';
import { memoryBlock } from '../e2e/ladder-memory';
import { conferenceAnnexB } from '../baseline/conference-ffmpeg';

/** 构造可指定序号、时间戳、结束位的模拟包。非零字节偏移能检查误读整个底层数组的问题。 */
function packet(seq: number, time: number, end: boolean, ...payload: number[]) {
  const bytes = new Uint8Array(16 + payload.length).subarray(4);
  bytes.set([128, end ? 230 : 102]);
  const header = new DataView(bytes.buffer, bytes.byteOffset);
  header.setUint16(2, seq);
  header.setUint32(4, time);
  header.setUint32(8, 101);
  bytes.set(payload, 12);
  return bytes;
}

/** 同步保存小样本的独立副本，下一次 push 会复用上次视图。 */
function fixture() {
  const received: { data: number[]; key: boolean; time: number }[] = [];
  const reject = vi.fn();
  const push = createH264Assembler((bytes, key, time) => received.push({ data: [...bytes], key, time }), reject);
  const idr = (seq: number, ts: number) => {
    push(packet(seq, ts, false, 103, 1));
    push(packet(seq + 1, ts, false, 104, 2));
    push(packet(seq + 2, ts, false, 124, 133, 3));
    push(packet(seq + 3, ts, true, 124, 69, 4));
  };
  return { received, reject, push, idr };
}

test('单 NAL 与 FU-A 还原正确，16 位序号和 32 位时钟均可回绕，各路独立', () => {
  const a = fixture();
  const b = fixture();
  a.idr(65534, 4294967295);
  b.push(packet(2, 0, true, 65, 5));
  a.push(packet(2, 0, true, 65, 5));
  expect(a.received).toEqual([
    { data: [0, 0, 0, 1, 103, 1, 0, 0, 0, 1, 104, 2, 0, 0, 0, 1, 101, 3, 4], key: true, time: 4294967295 },
    { data: [0, 0, 0, 1, 65, 5], key: false, time: 0 },
  ]);
  expect(b.received).toHaveLength(0);
});

test('丢包或残缺分片后等待完整参数和关键帧，不能让不完整画面流入解码器', () => {
  const { received, push, idr, reject } = fixture();
  idr(1, 0);
  push(packet(5, 3600, false, 124, 129, 3));
  push(packet(7, 3600, true, 124, 65, 4));
  push(packet(8, 7200, true, 65, 3));
  push(packet(9, 10800, true, 101, 1));
  idr(10, 14400);
  push(packet(14, 18000, true, 124, 129, 2));
  push(packet(15, 21600, true, 65, 2));
  expect(received.map((frame) => frame.time)).toEqual([0, 14400]);
  expect(reject).not.toHaveBeenCalled();
});

/** 独立标准解码对照用视频时间戳划分完整组，无视音频和错误 Marker，末组没有下一时间戳时不补送。 */
test('会议复核只拼接从完整参数开始的连续视频组，音频插在分片之间也不进入 Annex B', () => {
  const packets = [
    packet(45, 99, true, 65, 0),
    packet(46, 3000, true, 103, 1),
    packet(47, 3000, true, 104, 2),
    packet(48, 3000, false, 124, 133, 3),
    packet(99, 9600, true, 65, 99),
    packet(49, 3000, false, 124, 69, 4),
    packet(50, 6000, false, 65, 5),
    packet(51, 9000, true, 65, 6),
  ];
  packets[4]![1] = 128;
  /** 文件相对时刻已在读入时验证。这里仅为每个包补齐外层 12 字节，以检查独立副本上的组帧。 */
  function body() {
    const parts = packets.map((bytes) => {
      const header = Buffer.alloc(12);
      header.writeUInt32LE(bytes.length);
      return Buffer.concat([header, bytes]);
    });
    return new Uint8Array(Buffer.concat(parts)).buffer;
  }
  expect(conferenceAnnexB(body())).toEqual({
    groups: 2,
    keyFrames: 1,
    bytes: Buffer.from([0, 0, 0, 1, 103, 1, 0, 0, 0, 1, 104, 2, 0, 0, 0, 1, 101, 3, 4, 0, 0, 0, 1, 65, 5]),
  });
  packets[5]![13] = 5;
  expect(() => conferenceAnnexB(body())).toThrow('未成图');
});

test('切换来源或输入越界只上报一次，不拼接到下一帧', () => {
  for (const invalid of [new Uint8Array(4), packet(5, 2, true, 24), packet(5, 2, true, 65, 1)]) {
    const { idr, received, reject, push } = fixture();
    idr(1, 0);
    if (invalid[12] === 65) invalid[11] = 42;
    push(invalid);
    idr(6, 3);
    expect(reject).toHaveBeenCalledTimes(1);
    expect(received).toHaveLength(1);
  }
});

test('参数集前允许 Firefox 合成源的访问单元分隔符，收齐 IDR 后保持原顺序输出', () => {
  const { received, push, idr } = fixture();
  push(packet(1, 90000, false, 9, 240));
  idr(2, 90000);
  expect(received).toHaveLength(1);
  expect(received[0]!.key).toBe(true);
  expect(received[0]!.data.slice(0, 11)).toEqual([0, 0, 0, 1, 9, 240, 0, 0, 0, 1, 103]);
});

test('分档保护独立检查可用内存和系统提交余量，未知不放行，运行中不重复扣预算', () => {
  const host = { availableMiB: 4800, commitMiB: 13000 };
  expect(memoryBlock(host, 9)).toBe('');
  expect(memoryBlock(host, 16)).toContain('物理内存');
  expect(memoryBlock({ ...host, commitMiB: null })).toContain('不可读取');
  expect(memoryBlock({ ...host, commitMiB: 3800 }, 1)).toContain('提交余量');
  expect(memoryBlock({ ...host, commitMiB: 3800 })).toBe('');
});

test('只有移除 WASM 的纯视频测试可以省下对应预算，可用物理内存和运行底线仍然生效', () => {
  const host = { availableMiB: 7200, commitMiB: 12000 };
  expect(memoryBlock(host, 24)).toContain('提交余量');
  expect(memoryBlock(host, 24, true)).toBe('');
  expect(memoryBlock({ ...host, commitMiB: 11775 }, 24, true)).toContain('提交余量');
  expect(memoryBlock({ ...host, availableMiB: 6900 }, 24, true)).toContain('物理内存');
  expect(memoryBlock({ ...host, commitMiB: 3071 }, 0, true)).toContain('提交余量');
});

/** 16 路复编仍需为每路预留线性内存和额外开销，验证 1 MiB 边界与原件隔离。 */
test('十六路完整复编按初始页数计费，运行保护与锁定原件相同', () => {
  const host = { availableMiB: 5376, commitMiB: 10240 };
  expect(memoryBlock(host, 16)).toContain('提交余量');
  expect(memoryBlock(host, 16, false, 64)).toBe('');
  expect(memoryBlock({ ...host, commitMiB: 10239 }, 16, false, 64)).toContain('提交余量');
  expect(memoryBlock({ ...host, availableMiB: 5375 }, 16, false, 64)).toContain('物理内存');
  expect(memoryBlock({ ...host, commitMiB: 3071 }, 0, false, 64)).toContain('提交余量');
});
