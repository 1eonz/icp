/**
 * 监控断开后的临时所有权。媒体表只保留正在用的播放器，无法表示已经收到了 error、
 * 尚在等 close、正在查状态或尚未开始下一次握手的那一路。此表以原类型 cid 索引这些短期任务，
 * 任务完成即删除，不给旧上级制造新的呼叫编号，也不在空闲时持有摄像头、DOM 或播放器。
 */
const icpMediaRecoveries = new Map();

/** 退出文档时只回收本次恢复中尚未交接的连接。批量退出用快照，避免某个 stop 重入影响其余路。 */
function stopMediaRecoveries() {
  const steps = [...icpMediaRecoveries.values()].map((task) => () => {
    if (icpMediaRecoveries.get(task.source.cid) !== task) return;
    const current = task.current;
    cancelMediaRecovery(task.source.cid);
    if (current && !current.closedByRelease) closeRecoveryLink(current);
  });
  icpMediaLifecycle.finishMediaCleanup(steps);
}

/** 只收回这一代的临时任务，原信令释放和正常播放器回收由原入口负责。 */
function finishMediaRecovery(task) {
  if (!task || icpMediaRecoveries.get(task.source.cid) !== task) return;
  task.finished = true;
  icpMediaRecoveries.delete(task.source.cid);
  if (!icpMediaRecoveries.size) window.removeEventListener('pagehide', stopMediaRecoveries);
  clearTimeout(task.timer);
  task.cancelQuery?.();
  task.cancelRebuild?.();
}

/** 主动关闭、同号重新开通均使旧结果永久失效。先标记再解开计时器，防止在途 close 重新发起恢复。 */
function cancelMediaRecovery(cid) {
  const task = icpMediaRecoveries.get(cid);
  if (!task) return;
  task.source.releasedByPage = true;
  // 重建端也可能先 error、后 close。摘掉探测器后，迟到的 close 仍不得按一次新断线处理。
  if (task.current) task.current.releasedByPage = true;
  finishMediaRecovery(task);
}

/**
 * 在释放播放器之前记录容器和共享读者。retireSharedMonitors 会摘下从窗并清空列表，
 * 之后再数读者会把一条共享连接误认为独占。真正的重试仍然只能由关闭入口启动。
 */
function rememberInterruptedMonitor(link) {
  if (!link.monitorRequest || link.mediaRebuildProbe || link.releasedByPage || cloudICP.config?.mode !== 'explore_more')
    return;
  const { cid } = link;
  const previous = icpMediaRecoveries.get(cid);
  if (previous) return previous.source === link ? previous : undefined;
  const entry = _mediaWssMap.get(cid);
  const owner = entry?.connect;
  const opening = icpConnectingMedia.get(cid);
  if ((owner && owner !== link) || (opening && opening !== link)) return;
  const containerId = link.monitorRequest.playerContainerID;
  // 上级可能先拆窗、后收到媒体错误，此时再按 id 查询会得到空值或新一代窗口。
  // 先取播放器实际挂载的节点。stop 会清空该引用，因此必须在第一次 error 或 close 拆表之前取出。
  const player = owner === link ? entry.player : null;
  const container = player?.containerBox ?? document.getElementById(containerId);
  const task = {
    source: link,
    shared: link.curFlag === 'waitclose' || link.videoPlayers?.length > 1,
    containerId,
    container,
    // 外部播放器可以不暴露 containerBox。已登记却找不到节点，不能按首次握手尚未渲染来认领下一扇窗口。
    lostContainer: !!player && !container,
  };
  if (!icpMediaRecoveries.size) window.addEventListener('pagehide', stopMediaRecoveries);
  icpMediaRecoveries.set(cid, task);
  return task;
}

/** 上级可以替换原节点，也可以把原节点原样借给别的 cid。两种情况都不能让旧路重新挂载。 */
function ownsMonitorContainer(task) {
  if (!task) return true;
  if (task.lostContainer) return false;
  const { containerId, container, source } = task;
  const current = document.getElementById(containerId);
  if (container && current !== container) return false;
  const inUse = (link) =>
    link && link.cid !== source.cid && link.startParam?.windowInfos?.playerContainerID === containerId;
  for (const entry of _mediaWssMap.values()) if (inUse(entry.connect)) return false;
  for (const link of icpConnectingMedia.values()) if (inUse(link)) return false;
  // 第一次握手可能早于 DOM 渲染。只认首次无人占用的节点，之后即便 id 相同也不能换用其它节点。
  if (!container && current) task.container = current;
  return true;
}

/**
 * 一次重建可能分别等待网络、容器和解码探测。在每个异步边界之后，重新核对本路是否仍能使用原窗口。
 * 原连接的关闭入口会释放本代专用线程、完成首画观察，再决定是否结束原通话，不能直接关闭新占用者。
 */
function checkRecoveryContainer(link) {
  const task = icpMediaRecoveries.get(link.cid);
  if (task?.current !== link || ownsMonitorContainer(task)) return true;
  link.onclose({ cid: link.cid, localFailure: 'monitor-container-replaced' });
  return false;
}

/** 只结束已知连接对象。用 cid 调上级挂断可能释放刚被替换的新业务。 */
function closeRecoveryLink(link) {
  link.releasedByPage = true;
  link.closedByRelease = true;
  link.onclose({ code: 0, cid: link.cid });
}

/**
 * 重建也走公开的三参建链入口。内部仅在本次同步调用中放行一次原参数，不能用 cid 判断
 * 后续通知是否属于重建，否则同号换源会被误判，旧定时器可能在新路已经开通后再次建链。
 */
function consumeRecoveryAttempt(param) {
  const task = icpMediaRecoveries.get(param.cid);
  if (task?.launching !== param) return;
  task.launching = null;
  return task;
}

/** 首次握手失败时，只有已确认的多窗口监控可以按原呼叫恢复。正常结束及主动取消不能进入重试。 */
function canRetryMonitorHandshake(link) {
  return (
    !!link.monitorRequest &&
    cloudICP.config?.mode === 'explore_more' &&
    (link.startParam.rsp === 3003 || link.startParam.rsp === 3006) &&
    cloudICP.config.monitorAutoReconnect !== false &&
    cloudICP.config.monitorReconnectMaxRetries !== 0
  );
}
