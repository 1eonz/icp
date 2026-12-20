/**
 * .090 多窗口页端对解码 Worker 的 114 进行本地播放分发。只在完整 --flow 组合中内嵌。
 * SDK 按原顺序先通知上级，回调可以同步关窗、挂断或同号重开。接收对象必须属于通知前的本批。
 * 不保存 PCM，不更改透传字节、cid、pts、原始长度或播放器第四个参数的含义。
 */
interface PcmListener {
  handleAudioData: (data: Uint8Array, size: number, pts: number, source: number) => void;
}
interface PcmLink {
  videoPlayers?: PcmListener[];
  closedByRelease?: boolean;
}
interface PcmPacket {
  start: Uint8Array;
  size: number;
  pts: number;
}

/** 在调用上级前取接收者身份。常规单窗口直接借用对象，多人共用一条连接时才复制引用列表。 */
export function capturePcmListeners(link?: PcmLink | null) {
  const players = link?.videoPlayers;
  if (!players?.length || link?.closedByRelease) return undefined;
  return players.length === 1 ? players[0] : players.slice();
}

/**
 * 上级返回后仅向仍挂在原连接的对象同步交付。旧播放器内部也可再次触发回调，每轮都要重新确认。
 * 缺少连接或已经关闭时本包不再本地播放。播放器异常仍沿原调用栈上抛，不重发或吞掉错误。
 */
export function playDecodedPcm(
  link: PcmLink | null | undefined,
  listeners: ReturnType<typeof capturePcmListeners>,
  packet: PcmPacket,
) {
  if (!link || !listeners || link.closedByRelease) return;
  if (!Array.isArray(listeners)) {
    if (link.videoPlayers?.includes(listeners)) listeners.handleAudioData(packet.start, packet.size, packet.pts, 1);
    return;
  }
  for (const player of listeners) {
    if (link.closedByRelease) return;
    if (link.videoPlayers?.includes(player)) player.handleAudioData(packet.start, packet.size, packet.pts, 1);
  }
}
