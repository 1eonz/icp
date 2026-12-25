/**
 * 合成最小的双路 ICPRTP01，覆盖小端容器、网络序包头、同刻多包、16 位序号回绕和截断。
 * 此组不依赖本机录制。现场统计只用纯数字基线，不能从中还原通话标识或视频。
 */
import { afterEach, expect, test, vi } from 'vitest';
import {
  mockAudioSsrc,
  mockVideoSsrc,
  readRecording,
  type RecordingSummary,
} from '../../src/runtime/mock/recording/format.ts';
import { conferenceRecording } from '../baseline/conference-recording';
import { replayPackets } from '../../src/runtime/mock/recording/clock.ts';
import { describeReplay, replayTail, summarizeReplay } from '../../src/pages/recording/status.ts';
import { replayReport } from '../../src/pages/recording/report.ts';
import type { ReplayStats } from '../../src/runtime/mock/recording/sdk.ts';
import mixed from '../../mock/recordings/mixed16.json' with { type: 'json' };

/** 独立创建一个包。两路都设置 Marker，不能把带高位的 104 识别为音频。 */
function packet(pt: number, seq: number, ms: number) {
  const record = Buffer.alloc(26);
  record.writeUInt32LE(14);
  record.writeDoubleLE(ms, 4);
  record[12] = 0x80;
  record[13] = pt | 128;
  record.writeUInt16BE(seq, 14);
  record.writeUInt32BE(ms ? 3600 : 0, 16);
  record.writeUInt32BE(987654321, 20);
  record[24] = pt === 102 ? 0x67 : 0x40;
  return record;
}

/** 两种负载共用一份最小索引，测试可修改包体或统计值，源对象在每个用例间独立。 */
function sample() {
  const routes = [102, 104].map((pt, i) => {
    const cid = String(81 + i);
    const entry = {
      cid,
      callee: 'private-name',
      ssrc: ['987654321', '321'],
      packets: 3,
      bytes: 42,
      file: 'rtp_' + cid + '.bin',
      durationMs: 45,
    };
    const meta = Buffer.from(JSON.stringify({ ...entry, video: '987654321', audio: '321', videoPt: String(pt) }));
    const start = Buffer.alloc(12);
    start.write('ICPRTP01');
    start.writeUInt32LE(meta.length, 8);
    const body = Buffer.concat([packet(pt, 65535, 0), packet(pt, 0, 0), packet(pt, 1, 45)]);
    return { entry, header: Buffer.concat([start, meta]), body };
  });
  const first = routes[0]!;
  const files = () => [
    new File([JSON.stringify({ format: 'ICPRTP01', routes: routes.map((row) => row.entry) })], 'index.json'),
    ...routes.map((row) => new File([new Uint8Array(row.header), new Uint8Array(row.body)], row.entry.file)),
  ];
  return { first, files };
}

afterEach(() => vi.useRealTimers());

/** 每次读取返回独立副本，确保可检查原始包与匿名回放包之间是否只有同步源不同。 */
function inputFiles(sample: ReturnType<typeof conferenceRecording>) {
  return sample.files().map(({ name, buffer }) => new File([new Uint8Array(buffer)], name));
}

test('会议按实收源分轨，保留混排顺序、采集时钟、序号回绕和两个独立时标', async () => {
  const data = conferenceRecording();
  const [route] = await readRecording(inputFiles(data), 'preview');
  expect(route!.summary).toMatchObject({
    pt: 102,
    packets: 5,
    audioPackets: 3,
    bytes: 544,
    durationMs: 40,
    maxGapMs: 35,
    sequenceBreaks: 0,
    audioSequenceBreaks: 0,
    sourceMismatches: 2,
    markers: 2,
    timestamps: 2,
    configs: 1,
    firstConfigMs: 0,
  });
  const [checked] = await readRecording(inputFiles(data), 'verify');
  expect(checked!.body.size).toBe(0);
  expect(checked!.summary).toEqual(route!.summary);
  expect(JSON.stringify(checked)).not.toMatch(/private-name|92100|ssrc/i);
  const expected = data.packets.map((packet) => {
    const copy = Buffer.from(packet);
    copy.writeUInt32BE((copy[13]! & 127) === 0 ? mockAudioSsrc(1) : mockVideoSsrc(1), 20);
    return copy;
  });
  const body = await route!.body.arrayBuffer();
  expect(Buffer.from(body)).toEqual(Buffer.concat(expected));
  vi.useFakeTimers();
  const delivered: number[] = [];
  replayPackets(body, (packet) => delivered.push(new DataView(packet).getUint8(1) & 127), vi.fn());
  vi.advanceTimersByTime(20);
  expect(delivered).toEqual([0, 102, 0]);
  vi.advanceTimersByTime(20);
  expect(delivered).toEqual([0, 102, 0, 102, 0]);
  expect(vi.getTimerCount()).toBe(0);
});

test('登记与下行相同时不要求新增来源，音频序号缺口不影响视频', async () => {
  const data = conferenceRecording();
  data.header.ssrc = data.entry.ssrc = [33, 44];
  data.header.video_ssrc = '33';
  data.header.audio_ssrc = '44';
  data.packets[4]!.writeUInt16BE(2, 14);
  const [route] = await readRecording(inputFiles(data), 'verify');
  expect(route!.summary).toMatchObject({ sourceMismatches: 0, sequenceBreaks: 0, audioSequenceBreaks: 1 });
});

/** 现场有登记源与下行源的差异，仍必须严格核对每一轨，不能把这个例外扩展到任意包或混合批次。 */
test.each([
  ['未列出的来源', ({ packets }) => packets[1]!.writeUInt32BE(55, 20)],
  ['同轨换源', ({ packets }) => packets[3]!.writeUInt32BE(11, 20)],
  [
    '两个轨道共用源',
    ({ packets }) => {
      packets[1]!.writeUInt32BE(44, 20);
      packets[3]!.writeUInt32BE(44, 20);
    },
  ],
  [
    '混入 PCMA',
    ({ packets }) => {
      packets[2]![13] = 8;
    },
  ],
  ['音频长度不符', ({ packets }) => packets[0]!.writeUInt32LE(171)],
  [
    '内嵌头登记值不同',
    ({ header }) => {
      header.audio_ssrc = '44';
    },
  ],
  [
    '实收来源次序不一致',
    ({ header }) => {
      header.ssrc = [11, 22, 33, 44];
    },
  ],
  [
    '包数头不匹配',
    ({ header }) => {
      header.pts = { 0: 2, 102: 3 };
    },
  ],
  [
    '总数正确但分轨数量不同',
    ({ header, entry }) => {
      header.pts = entry.pts = { 0: 2, 102: 3 };
    },
  ],
  ['多出未知负载', ({ entry }) => Object.assign(entry.pts, { 8: 0 })],
  [
    '重复来源',
    ({ entry }) => {
      entry.ssrc = [11, 22, 44, 44];
    },
  ],
  [
    '同步源越界',
    ({ entry }) => {
      entry.ssrc[2] = 0x100000000;
    },
  ],
] as [string, (value: ReturnType<typeof conferenceRecording>) => void][])(
  '拒绝异常会议文件且隐藏原文，%s',
  async (_, change) => {
    const data = conferenceRecording();
    change(data);
    await expect(readRecording(inputFiles(data), 'preview')).rejects.toThrow(/^(?!.*(?:private|92100|rtp_)).+$/);
  },
);

test('保存的回放统计只取已登记的数字、布尔值和解码档位，不带入文件、标识和任意诊断', () => {
  const settings = {
    sdkId: 'integrated-0123456789abcdef0123',
    wasm: false,
    fullTexture: true,
    viewportWidth: 1920,
    viewportHeight: 889,
    pixelRatio: 1,
    paused: true,
    hidden: true,
    layoutChanged: true,
    note: 'private-name',
  };
  const data = {
    route: 2,
    pt: 104,
    durationMs: 57120,
    codec: 'WASM',
    firstMs: 158,
    done: true,
    wasmFrames: 7,
    webCodecsFrames: 3,
    dropped: 5,
    dropBefore5Ms: 2,
    dropAtLeast40Ms: 1,
    drawn: 10,
    renderMs: 12.3456,
    decoderPackets: 73,
    lastPacketMs: 987654321,
    file: 'rtp_999.bin',
    callee: 'private-name',
  };
  const rows = [data, { ...data, route: 3, codec: 'private-name', drawn: 0 }] as unknown as ReplayStats[];
  const text = replayReport(rows, settings, false);
  expect(JSON.parse(replayReport(rows, { ...settings, sdkId: 'private-name' }, false)).sdkId).toBeNull();
  expect(text).not.toMatch(/private-name|987654321|rtp_|callee|lastPacketMs/);
  expect(JSON.parse(text)).toMatchObject({
    completed: false,
    sdkId: 'integrated-0123456789abcdef0123',
    decoder: 'auto',
    fullTexture: true,
    hidden: true,
    paused: true,
    layoutChanged: true,
    routes: [
      {
        route: 2,
        pt: 104,
        durationMs: 57120,
        decoderPackets: 73,
        codec: 'WASM',
        wasmFrames: 7,
        webCodecsFrames: 3,
        dropped: 5,
        dropBefore5Ms: 2,
        dropAtLeast40Ms: 1,
        meanRenderMs: 1.235,
        inputEnded: true,
      },
      { route: 3, codec: null, meanRenderMs: null },
    ],
  });
});

test('整墙按路平均绘制率，丢弃以解码总数加权，未出图的一路不能被均值隐藏', () => {
  const one = { decoded: 100, dropped: 30, drawn: 70, sampled: 50, meanFps: 14 } as ReplayStats;
  const two = { decoded: 50, dropped: 0, drawn: 50, sampled: 45, meanFps: 10 } as ReplayStats;
  expect(summarizeReplay([])).toBeNull();
  expect(summarizeReplay([one, two])).toEqual({
    visible: 2,
    total: 2,
    average: '12.0',
    minimum: '10.0',
    dropRate: '20.0%',
    sampled: 95,
  });
  expect(summarizeReplay([one, { ...two, drawn: 0 }])).toMatchObject({ visible: 1, average: '—', minimum: '—' });
  expect(summarizeReplay([{ ...two, decoded: 0 }])?.dropRate).toBe('—');
});

test('双路按索引解出视频类型，剥掉元数据，只改 SSRC，保留序号回绕、Marker 和 RTP 时刻', async () => {
  const { files, first } = sample();
  const result = await readRecording(files().reverse(), 'preview');
  expect(result.map((item) => item.summary.pt)).toEqual([102, 104]);
  expect(result[0]!.summary).toMatchObject({ sequenceBreaks: 0, timestamps: 2, markers: 3, maxGapMs: 45, configs: 3 });
  const bytes = Buffer.from(await result[0]!.body.arrayBuffer());
  expect(bytes.byteLength).toBe(first.body.length);
  expect(bytes.includes('private-name')).toBe(false);
  for (const offset of [20, 46, 72]) {
    expect(bytes.readUInt32BE(offset)).toBe(mockVideoSsrc(1));
    bytes.writeUInt32BE(987654321, offset);
  }
  expect(bytes).toEqual(first.body);
  expect((await readRecording(files(), 'verify'))[1]!.body.size).toBe(0);
});

test('只回放后一路仍沿用原路号，全量核验必须齐全，额外文件、重名与跨批次不能混入', async () => {
  const [index, one, two] = sample().files() as [File, File, File];
  expect((await readRecording([index, two], 'preview'))[0]!.summary.route).toBe(2);
  await expect(readRecording([index, two], 'verify')).rejects.toThrow('清单');
  await expect(readRecording([index, one, one], 'preview')).rejects.toThrow('重复');
  await expect(readRecording([index, one, new File([], 'unknown.bin')], 'preview')).rejects.toThrow('清单');
  await expect(readRecording([new File(['private-name'], 'index.json'), one], 'preview')).rejects.toThrow(
    /^录制索引或内嵌头不是有效的 JSON 对象$/,
  );
});

test.each([
  [
    '错误标识',
    (row) => {
      row.header[0] = 0;
    },
  ],
  [
    '头越界',
    (row) => {
      row.header.writeUInt32LE(0xffffffff, 8);
    },
  ],
  [
    '截断尾包',
    (row) => {
      row.body = row.body.subarray(0, -1);
    },
  ],
  [
    '截断记录头',
    (row) => {
      row.body = row.body.subarray(0, 53);
    },
  ],
  [
    '包长过小',
    (row) => {
      row.body.writeUInt32LE(12);
    },
  ],
  [
    '超过解码入口限制',
    (row) => {
      row.body.writeUInt32LE(1501);
    },
  ],
  [
    '非有限时间',
    (row) => {
      row.body.writeDoubleLE(NaN, 4);
    },
  ],
  [
    '时间回退',
    (row) => {
      row.body.writeDoubleLE(51, 30);
    },
  ],
  [
    '视频源错误',
    (row) => {
      row.body.writeUInt32BE(321, 20);
    },
  ],
  [
    '首包非零',
    (row) => {
      row.body.writeDoubleLE(1, 4);
    },
  ],
  [
    '错误版本',
    (row) => {
      row.body[12] = 0;
    },
  ],
  [
    '错误负载',
    (row) => {
      row.body[13] = 8;
    },
  ],
  [
    '包数错误',
    (row) => {
      row.entry.packets++;
    },
  ],
  [
    '时长错误',
    (row) => {
      row.entry.durationMs++;
    },
  ],
  [
    '文件路径伪装',
    (row) => {
      row.entry.file = '../private.bin';
    },
  ],
] as [string, (row: ReturnType<typeof sample>['first']) => void][])(
  '拒绝异常且不显示身份字段，%s',
  async (_, mutate) => {
    const { first, files } = sample();
    mutate(first);
    await expect(readRecording(files(), 'preview')).rejects.toThrow(/^(?!.*(?:private|987654321|rtp_)).+$/);
  },
);

test('采集时钟批量投递同刻包，转移单包不会使整份录制失效，暂停和停止均可重复', () => {
  vi.useFakeTimers();
  const sent: number[] = [];
  const report = vi.fn();
  const bytes = new Uint8Array(sample().first.body).buffer;
  const play = replayPackets(
    bytes,
    (packet) => {
      sent.push(new DataView(packet).getUint16(2));
      structuredClone(packet, { transfer: [packet] });
    },
    report,
  );
  vi.advanceTimersByTime(10);
  expect(sent).toEqual([65535, 0]);
  play.pause(true);
  play.pause(true);
  vi.advanceTimersByTime(5000);
  expect(sent).toHaveLength(2);
  play.pause(false);
  play.pause(false);
  vi.advanceTimersByTime(34);
  expect(sent).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(sent).toEqual([65535, 0, 1]);
  expect(report).toHaveBeenLastCalledWith({ packets: 3, positionMs: 45, done: true });
  expect(vi.getTimerCount()).toBe(0);
  play.stop();
  play.stop();
  const next = replayPackets(
    bytes,
    () => {
      throw new Error('已取消不能重开');
    },
    report,
  );
  next.stop();
  vi.runAllTimers();
});

test('超过一批的过期包主动让出执行权，序号不连续如实记录，不虚构补包', async () => {
  const { first, files } = sample();
  first.body.writeUInt16BE(3, 66);
  expect((await readRecording(files(), 'verify'))[0]!.summary.sequenceBreaks).toBe(1);
  vi.useFakeTimers();
  const send = vi.fn();
  const body = Buffer.concat(Array.from({ length: 200 }, (_, i) => packet(102, i, 0)));
  const job = replayPackets(new Uint8Array(body).buffer, send, vi.fn());
  vi.advanceTimersByTime(0);
  expect(send).toHaveBeenCalledTimes(128);
  expect(vi.getTimerCount()).toBe(1);
  job.stop();
  vi.runAllTimers();
  expect(send).toHaveBeenCalledTimes(128);
});

test('16 路匿名基线区分两种视频、长参数间隔和绘制阶段，主动暂停不产生停顿误报', () => {
  expect(mixed).toHaveLength(16);
  expect(mixed.filter((row) => row.pt === 102).map((row) => row.route)).toEqual([1, 2, 5, 10, 14, 15]);
  expect(mixed.filter((row) => row.pt === 104)).toHaveLength(10);
  expect(mixed.reduce((n, row) => n + row.packets, 0)).toBe(143045);
  expect(mixed.reduce((n, row) => n + row.bytes, 0)).toBe(167075225);
  // 这四路的 Marker 数约为时标段的三倍，不能用它推算源速率或自动断言黑屏。
  const late = mixed.filter((row) => row.firstConfigMs >= 4000);
  expect(late.map((row) => row.route)).toEqual([3, 4, 6, 12]);
  expect(late.every((row) => row.markers === 4296 && row.timestamps === 1427)).toBe(true);
  expect(mixed.every((row) => row.sequenceBreaks === 0)).toBe(true);
  expect(Math.max(...mixed.map((row) => row.maxGapMs))).toBe(256);
  const source = mixed[2] as RecordingSummary;
  const stats = { packets: 500, positionMs: 4000, ready: true } as ReplayStats;
  expect(describeReplay(source, stats, false, 7000)).toBe('等待参数集');
  stats.received = 1;
  expect(describeReplay(source, stats, false, 7000)).toBe('收到帧，尚未绘制');
  stats.drawn = 1;
  stats.lastDrawMs = 3000;
  expect(describeReplay(source, stats, false, 7000)).toContain('无新绘制');
  expect(describeReplay(source, stats, true, 7000)).toBe('已暂停输入');
  expect(describeReplay(source, stats, false, 7000, true)).toBe('已停止');
});

test('停顿按输入、解码、送达和绘制依次定位，恢复留足一次采样，结束或故障有独立提示', () => {
  const source = mixed[0] as RecordingSummary;
  const stats = {
    packets: 12,
    decoded: 8,
    received: 7,
    drawn: 6,
    lastInputMs: 1000,
    lastDecodeMs: 1000,
    lastReceivedMs: 1000,
    lastDrawMs: 1000,
    resumedMs: 0,
  } as ReplayStats;
  const status = () => describeReplay(source, stats, false, 5000);
  expect(status()).toContain('无新输入');
  stats.lastInputMs = 4500;
  stats.lastPacketMs = 1000;
  expect(status()).toContain('无新解码入包');
  stats.lastPacketMs = 4500;
  expect(status()).toContain('无新解码');
  stats.lastDecodeMs = 4500;
  expect(status()).toContain('无新送达');
  stats.lastReceivedMs = 4500;
  expect(status()).toContain('无新绘制');
  stats.resumedMs = 4500;
  expect(status()).toBe('回放中');
  stats.done = true;
  expect(status()).toBe('输入结束');
  stats.failed = true;
  expect(status()).toBe('媒体链路异常');
});

test('合成六秒入包空窗仍按原时钟恢复，不伪造输入、不主动重拨', () => {
  vi.useFakeTimers();
  const source = mixed[0] as RecordingSummary;
  const stats = { resumedMs: 0, packets: 0, received: 0, ready: true } as ReplayStats;
  const bytes = Buffer.concat([packet(102, 10, 0), packet(102, 11, 6000), packet(102, 12, 7000)]);
  const send = vi.fn();
  const job = replayPackets(new Uint8Array(bytes).buffer, send, (progress) => {
    Object.assign(stats, progress, { lastInputMs: performance.now(), lastPacketMs: performance.now() });
  });
  vi.advanceTimersByTime(4000);
  expect(send).toHaveBeenCalledTimes(1);
  expect(describeReplay(source, stats, false, performance.now())).toContain('无新输入');
  vi.advanceTimersByTime(2000);
  expect(send).toHaveBeenCalledTimes(2);
  expect(describeReplay(source, stats, false, performance.now())).not.toContain('无新输入');
  vi.advanceTimersByTime(1000);
  expect(send).toHaveBeenCalledTimes(3);
  expect(stats.done).toBe(true);
  job.stop();
});

test('尾部按全墙最后一次进展收尾，缺失统计、解码积压和未回执均不计作完整结束', () => {
  const end = 2000;
  const one = {
    lastPacketMs: 1900,
    lastDecodeMs: 2000,
    lastReceivedMs: 2000,
    lastDrawMs: 2000,
    lastReportMs: 2000,
    pending: false,
  } as ReplayStats;
  expect(replayTail([one], end, 3400)).toBe('waiting');
  expect(replayTail([one], end, 12000)).toBe('timeout');
  one.lastReportMs = 3000;
  expect(replayTail([one], end, 3199)).toBe('waiting');
  expect(replayTail([one], end, 3200)).toBe('complete');
  // 最后到达的是混音，视频静止期间也不能省略这段尾部观察。
  expect(replayTail([{ ...one, lastPcmMs: 2600 }], end, 3200)).toBe('waiting');
  const another = { ...one, lastDrawMs: 3100, pending: true };
  expect(replayTail([one, another], end, 12000)).toBe('timeout');
  another.pending = false;
  expect(replayTail([one, another], end, 4299)).toBe('waiting');
  expect(replayTail([one, another], end, 4300)).toBe('complete');
  another.lastPacketMs = 4100;
  expect(replayTail([one, another], end, 4300)).toBe('waiting');
});
