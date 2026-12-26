/**
 * 等原型全部登记后再安装建链与提前释放保护。只接管既有多窗口免插件模式，不替换其它模式的入口。
 * 1006 只有采集器或已收到无人占权时也可建链成功，必须同时核对连接、话权和当前通话表记录。
 */
icpMediaLifecycle.bindMediaOpening(
  ICPSDK_Dispatch_NoPlugin.prototype,
  installMediaSession,
  releaseMediaSdkServerWs,
  () => typeof cloudICP !== 'undefined' && cloudICP?.config?.mode === 'explore_more',
  (cid, link, capture) => {
    const item = _mediaWssMap.get(cid);
    if (item?.connect !== link || link.readyState !== 1 || link.closedByRelease) return false;
    if (capture) return item.capture === capture;
    // 只承认原 1006 在登记前已被 1012 撤销的空闲组呼，不放宽其它空播放器失败判定。
    return openingVoiceControls.get(link)?.role === null && item.capture === null && item.player === null;
  },
);

/**
 * 同一连接的开通过程由上方等待表管理。完成挂载后等待表会清空，此后仍须检查正式媒体表。
 * 仅复用无单独应答、相同来源与窗口的重复通知。需要 ack 的通知仍按旧流程等 WebSocket 打开后回执。
 * 按原字段逐项严格比较，不能把 "001" 和数字 1 折叠，也不能把会议换源当成重复开通。
 */
const sameVideoSource = (previous, next) => {
  if (!previous || next.ackReplyParam || previous.call?.callType !== next.call?.callType) return false;
  const fields = [
    'rsp',
    'server_video',
    'video_ssrc',
    'audio_ssrc',
    'videopttype',
    'audio',
    'fmt',
    'confId',
    'isVideoDial',
    'caller',
    'callee',
    'direction',
  ];
  if (fields.some((key) => previous[key] !== next[key])) return false;
  const options = ['playerContainerID', 'opt', 'videoResizeMode', 'fmt', 'mute', 'confirm', 'camera'];
  return options.every((key) => previous.windowInfos?.[key] === next.windowInfos?.[key]);
};

/**
 * 只在 bindMediaOpening 提供的实例级对象上组合等待期保护和已开通检查。
 * .090 原型保留 connection.js 的唯一声明，音频和其它模式的入口、三参及同步返回值不变。
 */
function installMediaSession(local, ...args) {
  const closeNow = local.closeMspPlayerAndDom;
  let preparing = null;
  // 挂载完成到零延时任务退出之间，旧路同时在正式表和等待表中。换源会同步撤销旧等待，并尝试按
  // cid 关闭正式连接。仅把这一次关闭推迟到新路构造结束，避免申请端口失败时连旧画面也一起丢失。
  // 此函数由等待表内部持有，用户直接请求挂断仍走下方的公开入口。
  local.closeMspPlayerAndDom = function (cid) {
    if (preparing && _mediaWssMap.get(cid) === preparing) return;
    return closeNow.call(this, cid);
  };
  const dispose = icpMediaLifecycle.installOpeningRelease(local, ...args);
  const open = local.buildWebsocketCon;
  const close = local.closeMspPlayerAndDom;
  const stopping = new WeakSet();
  // 已登记和等待表退出之间还有一次零延时任务。期间收到的挂断不能被紧接着的同号开通误判为重复。
  local.closeMspPlayerAndDom = function (cid) {
    // 断线后尚无播放器的窗口也要响应原编号。撤销查询和所有后续尝试，保留正常业务挂断的唯一入口。
    cancelMediaRecovery(cid);
    const pending = icpConnectingMedia.get(cid);
    if (pending && pending.openedAt == null && !pending.closedByRelease) {
      // 组呼、点呼和会议也可能先挂断、后握手。只关闭本代，迟到的 open 不能重发回执或申请设备。
      // 已经打开的连接仍由原等待表区分授权、播放器登记和挂载，不能抢先销毁正在构造的对象。
      closeRecoveryLink(pending);
      return;
    }
    const entry = _mediaWssMap.get(cid);
    // 关闭从窗只撤下一个读者。不能给仍在显示的主窗留下待挂断标记。
    if (entry?.connect && entry.monitorRepeatsCid == null) stopping.add(entry.connect);
    return close.call(this, cid);
  };
  local.buildWebsocketCon = function (param, type, hanndleData) {
    if (type !== 'audioAndVideo') return open.call(this, param, type, hanndleData);
    const previous = _mediaWssMap.get(param.cid);
    const owner = previous?.connect;
    if (!owner || owner.closedByRelease || owner.readyState !== 1) return open.call(this, param, type, hanndleData);

    // 重复监控的首窗退出后仍保留索引。不可拆掉其它读者正在共用的接收线程或覆盖它的查找入口。
    const shared =
      previous.monitorRepeatsCid != null || owner.curFlag === 'waitclose' || owner.videoPlayers?.length > 1;
    if (shared || owner.busnessType !== 'audioAndVideo') return owner;
    if (
      owner.videoDecodeWorker &&
      owner.rtpHandleWorker &&
      !stopping.has(owner) &&
      !owner.skipDecoderStart &&
      owner.hanndleData === hanndleData &&
      sameVideoSource(owner.startParam, param)
    )
      return owner;

    // 先取得新连接，构造或端口移交失败时仍保留旧画面。此时新连接已在等待表，旧 stop 里同步重开
    // 会自动取消这一次等待。不要再按 cid 调公开挂断，否则会误关随后开出的第三代或触发远端信令。
    const outer = preparing;
    preparing = previous;
    let next;
    try {
      next = open.call(this, param, type, hanndleData);
    } finally {
      // 同步回调可能再换另一路，恢复外层正在准备的实例。主动挂断优先，即使本次重开失败也应
      // 退出旧连接。用等待表安装前的本地入口，避免把新连接标成待挂断。
      preparing = outer;
      if (stopping.has(owner) && previous === _mediaWssMap.get(param.cid) && !owner.closedByRelease) {
        closeNow.call(this, param.cid);
      }
    }
    if (next && previous === _mediaWssMap.get(param.cid) && !owner.closedByRelease) {
      owner.releasedByPage = true;
      owner.closedByRelease = true;
      owner.onclose({ code: 0, cid: param.cid });
    }
    return next;
  };
  return dispose;
}
