/**
 * 浏览器校验线程与 Node 离线检查共用的 ICPRTP01 读入器。只接受本批 12 字节固定头的视频 RTP。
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
  ssrc: string[];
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
}

export interface RecordingRoute {
  summary: RecordingSummary;
  body: Blob;
}

/** 每路预留相邻的两枚本地同步源编号。媒体包和模拟开通参数必须用同一个视频编号。 */
export function mockVideoSsrc(route: number) {
  return 0x51000000 + route * 2;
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
        Array.isArray(item.ssrc) &&
        item.ssrc.length === 2 &&
        item.ssrc.every((value) => typeof value === 'string' && /^\d+$/.test(value) && Number(value) <= 0xffffffff) &&
        item.ssrc[0] !== item.ssrc[1] &&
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
  const header = readJson(new Uint8Array(buffer, 12, size));
  requireValid(
    header.cid === entry.cid &&
      header.callee === entry.callee &&
      header.packets === entry.packets &&
      header.bytes === entry.bytes &&
      header.video === entry.ssrc[0] &&
      header.audio === entry.ssrc[1] &&
      Array.isArray(header.ssrc) &&
      header.ssrc.length === 2 &&
      header.ssrc.every((value, i) => value === entry.ssrc[i]),
    error + '内嵌头与索引不一致',
  );
  requireValid(header.videoPt === '102' || header.videoPt === '104', error + '视频负载类型不受支持');
  const pt = header.videoPt === '102' ? 102 : 104;
  const original = Number(header.video);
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
  let lastSequence = -1;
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
    requireValid(
      view.getUint8(offset) === 0x80 && (type & 127) === pt && view.getUint32(offset + 8) === original,
      error + 'RTP 头、视频负载或同步源不匹配',
    );
    const seq = view.getUint16(offset + 2);
    const stamp = view.getUint32(offset + 4);
    if (lastSequence >= 0 && seq !== ((lastSequence + 1) & 0xffff)) stats.sequenceBreaks++;
    // 同一时间戳可能出现多个 Marker。这里只计时标段及参数集起点，不把它们当成成功解码的画面数。
    if (stamp !== lastTimestamp) stats.timestamps++;
    if (type & 128) stats.markers++;
    const nal = view.getUint8(offset + 12);
    if (pt === 102 ? (nal & 31) === 7 : ((nal >> 1) & 63) === 32) {
      stats.firstConfigMs ??= Math.round(ms);
      stats.configs++;
    }
    if (keepBody) view.setUint32(offset + 8, mockVideoSsrc(route));
    stats.maxGapMs = Math.max(stats.maxGapMs, Math.round(ms - lastMs));
    stats.packets++;
    stats.bytes += length;
    lastSequence = seq;
    lastTimestamp = stamp;
    lastMs = ms;
    offset += length;
  }
  stats.durationMs = Math.round(lastMs);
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
