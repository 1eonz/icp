/**
 * 从播放器构造成功到挂载期间，页面可能在任一 await、宿主回调或设备配置中同步挂断并复用 cid。
 * 按连接持有刚登记的对象，挂载时取走一次。仅 3003/3006 使用此表，不增加上级可见字段。
 */
const icpOpeningVideos = new WeakMap();

/** 先登记本代对象，再交给旧通话表。即使随后被同号覆盖，也能找回这一次需要回收的资源。 */
const registerOpeningVideo = (entry) => {
  icpOpeningVideos.set(entry.connect, entry);
  _mediaWssMap.set(entry.cid, entry);
};

/**
 * 初始化顺序沿用旧接口：申请硬件偏好、投递解码器参数、关联采集器、挂载播放器。
 * 调用者已经完成唯一一次异步建链。此处保持同步，不引入新的微任务或重复业务回执。
 * 返回 false 表示已退出或被替换。初始化异常仍原样抛给原处理器。
 */
const mountOpenedMedia = (owner, param, config, player, onRollback) => {
  const owned = icpOpeningVideos.get(owner);
  icpOpeningVideos.delete(owner);
  const entry = owned || _mediaWssMap.get(param.cid);
  const decoder = owner.videoDecodeWorker;
  let started = false;

  /** 旧采集器可能在开通记录取消时已经退出。只销毁仍未移交的播放器，不按编号关闭新连接。 */
  function isCurrent() {
    if (owner.closedByRelease || owner.readyState !== 1) {
      if (owned && owned.player === player && player) {
        owned.player = null;
        if (_mediaWssMap.get(param.cid) === owned) _mediaWssMap.delete(param.cid);
        player.stop();
      }
      return false;
    }
    if (!owned || (_mediaWssMap.get(param.cid) === owned && owned.connect === owner && owned.player === player))
      return true;
    rollback();
    return false;
  }

  /** 只对已登记的多窗口视频做本地回滚，保留组呼只有上行采集器的成功路径。 */
  function rollback() {
    if (cloudICP.config.mode !== 'explore_more') return;
    icpMediaLifecycle.rollbackRegisteredVideo(owner, param.rsp, entry, player, started, () => onRollback(entry));
  }

  try {
    if (!isCurrent()) return false;
    if (player !== null) owner.videoPlayers.push(player);
    owner.MspPlayer = player;
    if (owner.busnessType === 'audioAndVideo') {
      if (!owner.decodeAcceleration) owner.decodeAcceleration = acquireDecodeAcceleration(param.cid);
      config.forceAcceleration = owner.decodeAcceleration;
      // 初始化失败和正常挂断均按连接归还名额。切换到 WASM 时复用原始分辨率、负载类型和设备配置。
      owner.mspPlayConfig = config;
      config.systemType = cloudICP.config.systemType;
      decoder.firstDemuxdata = true;
      decoder.firstYuvdata = true;
      if (!owner.skipDecoderStart && !unavailableDecoders.has(decoder)) {
        // 初始化消息体与旧脚本完全相同。当前套件只在转移列表附加一个按需取得编译结果的私有端口。
        icpMediaLifecycle.postDecoderInit(decoder, {
          type: ACTION_MSG_TYPE.DATA_TYPE.INIT_WORKER_VIDEO_DECODER,
          mspPlayConfig: config,
          cid: param.cid,
          debug: sessionStorage.getItem('isDebug') == 1,
        });
        started = true;
        if (!isCurrent()) return false;
        if (entry?.connect === owner && entry.capture) {
          entry.capture.setVideoWorker(decoder);
          if (!isCurrent()) return false;
        }
      }
      // Map 中存的是该对象本身。无须再次 set，避免在采集回调中同号重开后写回旧条目。
      if (entry?.connect === owner) entry.videoDecodeWorker = decoder;
    }
    cloudICP.util.log(undefined, { logLevel: 'info', logMsg: 'video player mount start.' });
    if (!isCurrent()) return false;
    if (player !== null) player.mount();
    // 早到的加载失败或线程退出不能打断旧开通顺序。挂载或宿主回调已取消本路时不再补建解码器。
    if (decoder && unavailableDecoders.has(decoder)) {
      if (!isCurrent()) return false;
      recoverFailedDecoder(owner, decoder, undefined);
    }
    return isCurrent();
  } catch (error) {
    rollback();
    throw error;
  }
};

/**
 * 旧单窗口关闭日志的空格、level、调用次序和数值型错误码均保持原样。
 * 多窗口的日志在连接层另行记录，不能再向页面重复转发。
 */
const logMediaClose = (code) => {
  const time = cloudICP.util.getCurrentDate();
  if (cloudICP.config.mode.indexOf('explore_more') !== -1) return;
  const header = '[INFO][' + time + ']';
  const normal = code === 1000;
  let text = 'The connection is closed.';
  if (code === 1002) text = 'reason: The protocol is wrong and the connection is closed.';
  if (code === 1006) text = 'reason: The connection is closed and the connection cannot be established.';
  if (code === 1011) text = 'reason: The server is wrong and the request could not be completed.';
  const message = header + (normal ? '' : ' code:' + code + ' ') + text;
  if (sendMsg2Page(0, MessageType.LOG, normal ? header + ' ' + text : message)) return;
  if (normal) console.log(message);
  else console.error(message);
  serverLogger('info', message);
};
