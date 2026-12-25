/**
 * 浏览器校验线程与 Node 离线检查共用的 ICPRTP01 读入器。支持固定头的监控视频和会议 H.264 + PCMU。
 * 录制头含通话号、号码和原始同步源，绝不能把它当成可展示的 mock 配置或写入错误消息。
 * 每次只读取一路，校验完在私有副本上替换同步源。浏览器只拿到无文件名的包体 Blob 和统计摘要。
 */
const signature = 'ICPRTP01';
const maxJsonBytes = 64 * 1024;
const maxRouteBytes = 64 * 1024 * 1024;
const maxBatchBytes = 256 * 1024 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });

/** 仅在扫描函数栈内使用。文件名只与已选择的文件对照，不用于拼接路径或 URL。 */
interface IndexEntry {
  file: string;
  cid: string;
  callee: string;
  ssrc: string[] | number[];
  // 会议录制器的 pts 是按 RTP 负载类型统计的包数，不是音视频的呈现时标。
  pts?: { 0: number; 102: number };
  packets: number;
  bytes: number;
  durationMs: number;
}

export type RecordingFile = Pick<File, 'name' | 'size' | 'arrayBuffer'>;

/** 路号沿用索引的 1 基位置。时长、相邻包最大等待及首个参数集位置都用采集端的相对毫秒。 */
export interface RecordingSummary {
  route: number;
  pt: 102 | 104;
  packets: number;
  bytes: number;
  durationMs: number;
  maxGapMs: number;
  sequenceBreaks: number;
  timestamps: number;
  markers: number;
  firstConfigMs: number | null;
  configs: number;
  /** 仅会议有下列数字。packets、bytes 和 durationMs 覆盖整路，时标、Marker、参数集与序号断点仍按视频统计。 */
  audioPackets?: number;
  audioSequenceBreaks?: number;
  /** 实收与信令不一致的轨数，取值 0～2。禁止把原同步源编号写入摘要。 */
  sourceMismatches?: number;
}

export interface RecordingRoute {
  summary: RecordingSummary;
  body: Blob;
}

/** 每路预留相邻的两枚本地同步源编号。媒体包和模拟开通参数必须用同一个视频编号。 */
export function mockVideoSsrc(route: number) {
  return 0x51000000 + route * 2;
}

/** 每路音频使用紧随视频的独立编号。两个轨道的序列号与时标彼此无关。 */
export function mockAudioSsrc(route: number) {
  return mockVideoSsrc(route) + 1;
}

/** 仅允许本模块的固定错误传到命令行和页面。系统异常、JSON 解析失败都可能带有敏感原文。 */
export class RecordingError extends Error {}

/** 验证条件失败时停止整批导入，避免用未校验的尾部启动部分监控。 */
function requireValid(ok: unknown, message: string): asserts ok {
  if (!ok) throw new RecordingError(message);
}

/** 索引与内嵌头都必须是 UTF-8 对象，错误不显示解析器给出的内容片段。 */
function readJson(bytes: Uint8Array) {
  try {
    const data = JSON.parse(decoder.decode(bytes));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;
  } catch {
    // 错误统一转换成不带原文的业务说明。
  }
  throw new RecordingError('录制索引或内嵌头不是有效的 JSON 对象');
}

/** 仅接受实测的两个负载。两个正整数之和还须与整路总包数一致，不能靠忽略其它轨道通过核验。 */
function validCounts(value: unknown, total: number): value is NonNullable<IndexEntry['pts']> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2) return false;
  const counts = value as Record<string, number>;
  const audio = counts[0];
  const video = counts[102];
  return (
    typeof audio === 'number' &&
    Number.isSafeInteger(audio) &&
    audio > 0 &&
    typeof video === 'number' &&
    Number.isSafeInteger(video) &&
    video > 0 &&
    audio + video === total
  );
}

/**
 * 监控仍用两个字符串源，不能因为支持会议就允许任意 SSRC（同步源标识）进入监控。
 * 会议记录前两项是信令登记值，录制器会追加实际看到的源。每轨只接受一个实收源，合计最多四项。
 */
function validSources(entry: IndexEntry) {
  const { ssrc, pts } = entry;
  if (!Array.isArray(ssrc)) return false;
  if (pts === undefined) {
    return (
      ssrc.length === 2 &&
      ssrc.every((value) => typeof value === 'string' && /^\d+$/.test(value) && Number(value) <= 0xffffffff) &&
      ssrc[0] !== ssrc[1]
    );
  }
  return (
    validCounts(pts, entry.packets) &&
    ssrc.length >= 2 &&
    ssrc.length <= 4 &&
    ssrc.every((value) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff) &&
    new Set<number | string>(ssrc).size === ssrc.length
  );
}

/** 本批索引按 1 至 16 路排列，严格核对编号与文件的一一对应，禁止从其它批次借同名文件补齐。 */
function readIndex(bytes: ArrayBuffer) {
  const index = readJson(new Uint8Array(bytes));
  const routes = index.routes;
  requireValid(
    index.format === signature && Array.isArray(routes) && routes.length >= 1 && routes.length <= 16,
    '需要含 1 至 16 路的 ICPRTP01 索引',
  );
  const names = new Set<string>();
  for (const item of routes as IndexEntry[]) {
    requireValid(
      item &&
        typeof item.cid === 'string' &&
        /^\d+$/.test(item.cid) &&
        item.file === 'rtp_' + item.cid + '.bin' &&
        !names.has(item.file) &&
        validSources(item) &&
        typeof item.callee === 'string' &&
        Number.isSafeInteger(item.packets) &&
        item.packets > 0 &&
        Number.isSafeInteger(item.bytes) &&
        item.bytes > 0 &&
        Number.isSafeInteger(item.durationMs) &&
        item.durationMs >= 0,
      '索引路号、文件或统计字段异常',
    );
    names.add(item.file);
  }
  return routes as IndexEntry[];
}

/** 索引、内嵌头必须描述同一路。两种录制器的字段不同，不能凭文件名猜测，也不能在校验失败时换一种解析。 */
function videoPayload(header: Record<string, unknown>, entry: IndexEntry, error: string): 102 | 104 {
  const { ssrc, pts } = entry;
  requireValid(
    header.cid === entry.cid &&
      header.callee === entry.callee &&
      header.packets === entry.packets &&
      header.bytes === entry.bytes &&
      Array.isArray(header.ssrc) &&
      header.ssrc.length === ssrc.length &&
      header.ssrc.every((value, i) => value === ssrc[i]),
    error + '内嵌头与索引不一致',
  );
  if (pts) {
    requireValid(
      validCounts(header.pts, entry.packets) &&
        header.pts[102] === pts[102] &&
        header.pts[0] === pts[0] &&
        header.video_ssrc === String(ssrc[0]) &&
        header.audio_ssrc === String(ssrc[1]),
      error + '会议负载计数或登记源不一致',
    );
    return 102;
  }
  requireValid(
    header.video === ssrc[0] && header.audio === ssrc[1] && header.pts === undefined,
    error + '监控登记源不一致',
  );
  requireValid(header.videoPt === '102' || header.videoPt === '104', error + '视频负载类型不受支持');
  return header.videoPt === '102' ? 102 : 104;
}

/** 两条轨道分别绑定首个实收源并检查 16 位序号回绕。未登记源、串轨或中途换源时拒绝整路。 */
function trackPacket(track: Track, source: number, sequence: number, error: string) {
  track.source ??= source;
  requireValid(track.source === source, error + '轨道同步源不匹配');
  if (track.lastSequence !== undefined && sequence !== ((track.lastSequence + 1) & 0xffff)) track.breaks++;
  track.lastSequence = sequence;
  track.packets++;
}

interface Track {
  source?: number;
  lastSequence?: number;
  packets: number;
  breaks: number;
}

/** 一次走完实际包边界。外层长度和相对时间为小端，RTP 序号、时标、同步源按网络字节序读取。 */
function inspectRoute(buffer: ArrayBuffer, entry: IndexEntry, route: number, keepBody: boolean): RecordingRoute {
  const view = new DataView(buffer);
  const error = '第 ' + route + ' 路';
  requireValid(
    buffer.byteLength >= 12 && decoder.decode(new Uint8Array(buffer, 0, 8)) === signature,
    error + '录制标识无效',
  );
  const size = view.getUint32(8, true);
  const start = 12 + size;
  requireValid(size <= maxJsonBytes && start <= buffer.byteLength, error + '录制头越界');
  const pt = videoPayload(readJson(new Uint8Array(buffer, 12, size)), entry, error);
  const sources = new Set(entry.ssrc.map(Number));
  const video: Track = { packets: 0, breaks: 0 };
  const audio: Track = { packets: 0, breaks: 0 };
  // 纯监控必须逐包命中信令的视频源。会议按 PT 分轨，再在白名单内核对真实下行，绝不改写线上信令。
  if (!entry.pts) video.source = Number(entry.ssrc[0]);
  const stats: RecordingSummary = {
    route,
    pt,
    packets: 0,
    bytes: 0,
    durationMs: 0,
    maxGapMs: 0,
    sequenceBreaks: 0,
    timestamps: 0,
    markers: 0,
    firstConfigMs: null,
    configs: 0,
  };
  let lastMs = 0;
  let lastVideoMs = 0;
  let lastTimestamp = -1;
  let offset = start;
  while (offset < buffer.byteLength) {
    requireValid(offset + 12 <= buffer.byteLength, error + '包记录头被截断');
    const length = view.getUint32(offset, true);
    const ms = view.getFloat64(offset + 4, true);
    offset += 12;
    // 真实解码入口会拒绝超过 1500 字节的整包。这里及早拒绝，避免回放误报成播放中途断流。
    requireValid(
      length >= (pt === 102 ? 13 : 14) && length <= 1500 && offset + length <= buffer.byteLength,
      error + '包长度异常或内容被截断',
    );
    requireValid(Number.isFinite(ms) && ms >= lastMs && (stats.packets > 0 || ms === 0), error + '相对时间无效或倒退');
    const type = view.getUint8(offset + 1);
    const payload = type & 127;
    const source = view.getUint32(offset + 8);
    // 会议混音是 8 kHz 单声道 PCMU。每包 20 ms，即 160 个字节加 12 字节固定头。
    const isAudio = !!entry.pts && payload === 0 && length === 172;
    requireValid(
      view.getUint8(offset) === 0x80 && (payload === pt || isAudio) && sources.has(source),
      error + 'RTP 头、负载或同步源不匹配',
    );
    trackPacket(isAudio ? audio : video, source, view.getUint16(offset + 2), error);
    if (!isAudio) {
      // 视频按 90 kHz 时标分段。音频时钟独立，也不能用中间的音频包掩盖长时间没有视频的空窗。
      const stamp = view.getUint32(offset + 4);
      if (stamp !== lastTimestamp) stats.timestamps++;
      if (type & 128) stats.markers++;
      const nal = view.getUint8(offset + 12);
      if (pt === 102 ? (nal & 31) === 7 : ((nal >> 1) & 63) === 32) {
        stats.firstConfigMs ??= Math.round(ms);
        stats.configs++;
      }
      if (video.packets > 1) stats.maxGapMs = Math.max(stats.maxGapMs, Math.round(ms - lastVideoMs));
      lastVideoMs = ms;
      lastTimestamp = stamp;
    }
    if (keepBody) view.setUint32(offset + 8, isAudio ? mockAudioSsrc(route) : mockVideoSsrc(route));
    stats.packets++;
    stats.bytes += length;
    lastMs = ms;
    offset += length;
  }
  stats.durationMs = Math.round(lastMs);
  stats.sequenceBreaks = video.breaks;
  if (entry.pts) {
    requireValid(
      audio.packets === entry.pts[0] &&
        video.packets === entry.pts[102] &&
        audio.source !== video.source &&
        entry.ssrc.slice(2).every((id) => id === audio.source || id === video.source),
      error + '会议音视频包数或实收源不一致',
    );
    stats.audioPackets = audio.packets;
    stats.audioSequenceBreaks = audio.breaks;
    stats.sourceMismatches = Number(video.source !== entry.ssrc[0]) + Number(audio.source !== entry.ssrc[1]);
  }
  requireValid(
    stats.packets === entry.packets && stats.bytes === entry.bytes && stats.durationMs === entry.durationMs,
    error + '包数、字节数或时长与索引不一致',
  );
  return { summary: stats, body: new Blob(keepBody ? [new Uint8Array(buffer, start)] : []) };
}

/**
 * 浏览器允许只选索引和其中若干路。命令行要求全量匹配，且不保留媒体内容。
 * 输入对象遵循 File.arrayBuffer() 每次返回独占副本的语义，返回前已剥离整个 JSON 头。
 */
export async function readRecording(files: readonly RecordingFile[], mode: 'preview' | 'verify') {
  try {
    const selected = new Map(files.map((file) => [file.name, file]));
    const index = selected.get('index.json');
    requireValid(
      index && index.size <= maxJsonBytes && selected.size === files.length && selected.size >= 2,
      '请同时选择一个 index.json 和对应的录制文件，不能重复',
    );
    selected.delete('index.json');
    const entries = readIndex(await index.arrayBuffer());
    requireValid(
      (mode === 'preview' || selected.size === entries.length) &&
        Array.from(selected.keys()).every((name) => entries.some((entry) => entry.file === name)),
      '录制文件与索引清单不匹配',
    );
    requireValid(
      Array.from(selected.values()).every((file) => file.size <= maxRouteBytes) &&
        files.reduce((total, file) => total + file.size, 0) <= maxBatchBytes,
      '单路上限 64 MiB，整批上限 256 MiB',
    );
    const result: RecordingRoute[] = [];
    for (const [i, entry] of entries.entries()) {
      const file = selected.get(entry.file);
      if (file) result.push(inspectRoute(await file.arrayBuffer(), entry, i + 1, mode === 'preview'));
    }
    return result;
  } catch (error) {
    if (error instanceof RecordingError) throw error;
    throw new RecordingError('无法读取录制文件，请检查文件内容及读取权限');
  }
}
