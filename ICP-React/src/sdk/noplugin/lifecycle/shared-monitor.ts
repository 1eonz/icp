/**
 * 多个监控窗口可共用一个收包连接。优先按媒体表中的播放器对象识别本路，
 * 旧上级仅登记 rtpCID 时才兼容数字和字符串的宽松比较。媒体表本身始终按 Map 原键处理。
 */
type Id = number | string;
interface WindowPlayer {
  rtpCID: Id;
  stop(): void;
}
interface Owner {
  videoPlayers: WindowPlayer[];
  curFlag?: string;
  MspPlayer?: WindowPlayer | null;
  readyState?: number;
  closedByRelease?: boolean;
}
interface Entry {
  connect?: Owner | null;
  player?: WindowPlayer | null;
  monitorRepeatsCid?: Id;
}

/**
 * 返回 true 表示已处理共享窗口关闭。首发退出后保留连接索引供其它窗口继续消费，
 * 最后一位退出才撤下同一连接的全部索引。先摘下旧读者再 stop，以防回调重开同号或递归挂断。
 */
export function closeSharedMonitor(sessions: Map<Id, Entry>, cid: Id, release: (owner: Owner) => void) {
  const entry = sessions.get(cid);
  const owner = entry?.connect;
  if (!owner || !entry || !Array.isArray(owner.videoPlayers)) return false;
  const players = owner.videoPlayers;
  const repeated = entry.monitorRepeatsCid != null;
  if (!repeated && owner.curFlag === 'waitclose') return true;
  if (!repeated && (players.length < 2 || owner.readyState !== 1)) return false;
  const player = entry.player ?? players.find((item) => item.rtpCID == cid);
  if (!repeated) owner.curFlag = 'waitclose';
  else if (sessions.get(cid) === entry) sessions.delete(cid);
  if (player) {
    const index = players.indexOf(player);
    if (index >= 0) players.splice(index, 1);
    if (entry.player === player) entry.player = null;
    if (owner.MspPlayer === player) owner.MspPlayer = null;
  }
  try {
    player?.stop();
  } finally {
    if (!players.length && !owner.closedByRelease) {
      for (const [key, item] of sessions) {
        if (item.connect !== owner) continue;
        item.connect = null;
        sessions.delete(key);
      }
      release(owner);
    }
  }
  return true;
}

/**
 * 底层连接异常退出时，主窗口由原 retireMediaLink 停止。只处理实际登记的共享窗口，
 * 不停止调用方额外提供的同步帧读者。某个上级回调失败也不能遗漏其余订阅者。
 */
export function retireSharedMonitors(sessions: Map<Id, Entry>, owner: Owner) {
  let error: { value: unknown } | undefined;
  for (const [key, item] of [...sessions]) {
    if (item.connect !== owner || item.monitorRepeatsCid == null || sessions.get(key) !== item) continue;
    try {
      closeSharedMonitor(sessions, key, () => {
        /* 原建链入口在所有窗口返回后统一退出。 */
      });
    } catch (cause) {
      error ??= { value: cause };
    }
  }
  if (error) throw error.value;
}
