/**
 * 解码线程加载失败、128 主动降档和 133 自愈耗尽共用一次本地交接。
 * 保留页面播放器、收包线程及原 WebSocket，绝不以解码失败伪造服务器断线或挂断事件。
 */
// 模块下载失败和收到初始配置前线程自行退出，可能都早于 WebSocket 打开。按线程对象去重，
// 不把临时状态挂在通话号上，避免同号重开时本应正常启动的新线程被错误跳过。
const unavailableDecoders = new WeakSet();

/**
 * 模块在执行前被浏览器拒绝时发不出 133。若媒体尚未开通，只记录原线程；
 * 挂载成功后再从当前连接读取完整配置，避免绕过开通回执或为已经取消的连接启动新线程。
 * 线程内部已接手的运行错误会阻止冒泡。正常停止会替换 onerror，不与本入口争抢。
 */
const watchDecoderLoad = (link, worker) => {
  worker.onerror = (event) => {
    if (link.closedByRelease || link.videoDecodeWorker !== worker || unavailableDecoders.has(worker)) return;
    unavailableDecoders.add(worker);
    event.preventDefault?.();
    cloudICP.util.log(undefined, { logLevel: 'error', logMsg: '[W.Decoder] worker unavailable, cid=' + link.cid });
    if (link.mspPlayConfig) recoverFailedDecoder(link, worker, undefined);
  };
};

/** 先准备新解码端，再把收包方切到新端口。同步失败时保留原收包端，未交接的临时资源在此归还。 */
const rebuildDecoderToWasm = (link, sender, reason, pageId, exhausted = false) => {
  const cid = link.cid;
  const entry = _mediaWssMap.get(cid);
  if (
    link.closedByRelease ||
    !sender ||
    link.videoDecodeWorker !== sender ||
    (entry && entry.connect !== link) ||
    (!exhausted && link.mspPlayConfig?.decodeMode === 0)
  )
    return;

  const config = { ...link.mspPlayConfig, decodeMode: 0, useWebcodecs: false, systemType: cloudICP.config.systemType };
  const capture = entry?.capture;
  const previousChannel = link.channel;
  let decoder;
  let channel;
  let bound = false;
  let initialized = false;
  cloudICP.util.log(pageId, {
    logLevel: 'warn',
    logMsg: 'cid=' + cid + ' decode degrade: rebuild video worker to wasm, reason: ' + reason,
  });
  try {
    const debug = sessionStorage.getItem('isDebug') == 1;
    decoder = new Worker('js/worker/video.play.worker.js', { type: 'module' });
    channel = new MessageChannel();
    decoder.onmessage = sender.onmessage;
    watchDecoderLoad(link, decoder);
    decoder.firstDemuxdata = true;
    decoder.firstYuvdata = true;
    decoder.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL, port: channel.port2 }, [channel.port2]);
    if (capture) {
      bound = true;
      capture.setVideoWorker(decoder);
    }
    // 先让新线程领取同页编译结果，再退出旧线程的使用权。不会复用旧实例或摄像头回调表。
    icpMediaLifecycle.postDecoderInit(decoder, {
      type: ACTION_MSG_TYPE.DATA_TYPE.INIT_WORKER_VIDEO_DECODER,
      mspPlayConfig: config,
      cid,
      debug,
    });
    initialized = true;
    if (link.mediaSubscription) decoder.postMessage(link.mediaSubscription);
    // 自定义采集器可在绑定时同步挂断或重开。此时不再把已废弃的通道交给 RTP 线程。
    if (link.closedByRelease || sender !== link.videoDecodeWorker || entry !== _mediaWssMap.get(cid))
      throw new Error('媒体连接已换代');
    // 只有故障退出后在本连接原位重建才接续近期语音。正常换档保持旧 3 号消息和清空语义。
    const transfer = { type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL, port: channel.port1 };
    if (exhausted) transfer.resumeAudio = true;
    link.rtpHandleWorker.postMessage(transfer, [channel.port1]);
  } catch (error) {
    if (bound && !link.closedByRelease && _mediaWssMap.get(cid) === entry && capture === entry.capture) {
      try {
        // 自愈失败时原线程已退出，临时线程也即将关闭。正常降档失败则继续使用旧线程。
        if (!exhausted) capture.setVideoWorker(sender);
        else if (capture.videoWorker === decoder) capture.setVideoWorker(null);
      } catch {
        // 旧采集器也可能已关闭。只清理临时线程，不重新获取设备。
      }
    }
    // 临时线程停止失败也要归还未交接的两端口，随后仍向调用方抛出停止异常。
    try {
      if (decoder)
        icpMediaLifecycle.stopMediaWorker(
          decoder,
          { type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP },
          {
            unstarted: !bound && !initialized,
          },
        );
    } finally {
      icpMediaLifecycle.discardUnpublishedVideo(null, null, channel);
    }
    console.warn('[W.Decoder] 软解切换未完成，保留原收包通道', error?.message);
    return;
  }

  // 同步交接完成后，旧线程即使还有在途帧也只能收到归还确认。停止失败由独立超时负责终止。
  link.videoDecodeWorker = decoder;
  link.channel = channel;
  link.mspPlayConfig = config;
  replaceDecoderIndexes(link, sender, decoder);
  releaseDecodeAcceleration(link);
  try {
    icpMediaLifecycle.stopMediaWorker(sender, { type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP }, { unstarted: exhausted });
  } finally {
    // 旧线程退出报错也不能留下已经替换的数据通道。
    icpMediaLifecycle.discardUnpublishedVideo(null, null, previousChannel);
  }
  applyDecodeTier(link, decoder, 2);
};

/** 共享监控也可能通过从窗查询码流。仅替换仍引用原线程的索引，保留同号重开后的对象。 */
const replaceDecoderIndexes = (link, previous, next) => {
  for (const item of _mediaWssMap.values()) {
    if (item.connect === link && item.videoDecodeWorker === previous) item.videoDecodeWorker = next;
  }
};

/**
 * 当前线程已用尽三次内部恢复。每条连接另允许一次原位换线程，沿用原收包线程、上行、播放器和共享窗口。
 * 连续失败或同步创建失败时撤销已失效的解码引用；后续仍可由原业务正常关闭或重新开通。
 */
const recoverFailedDecoder = (link, sender, pageId) => {
  if (link.closedByRelease || link.videoDecodeWorker !== sender || link.skipDecoderStart) return;
  // 脚本已接管 onerror 时，浏览器不再把错误冒泡到页端。即使本路尚未登记，也要记住退出通知。
  // 挂载流程负责跳过死线程，再依据当时的播放器配置决定是否换代；此前挂断不会触发额外建链。
  if (!link.mspPlayConfig) {
    unavailableDecoders.add(sender);
    return;
  }
  const entry = _mediaWssMap.get(link.cid);
  if (link.readyState !== 1 || entry?.connect !== link || !link.rtpHandleWorker) return;
  if (!link.decoderRestarted) {
    link.decoderRestarted = true;
    const reason = unavailableDecoders.has(sender) ? 'worker-unavailable' : 'recovery-exhausted';
    rebuildDecoderToWasm(link, sender, reason, pageId, true);
  }
  if (link.closedByRelease || link.videoDecodeWorker !== sender || entry !== _mediaWssMap.get(link.cid)) return;
  link.videoDecodeWorker = null;
  replaceDecoderIndexes(link, sender, null);
  releaseDecodeAcceleration(link);
  // 先摘下本代端口，避免 terminate 同步重入后误关后来者。任何一步失败都要继续解绑并检查通知资格。
  const channel = link.channel;
  link.channel = null;
  icpMediaLifecycle.finishMediaCleanup([
    () => icpMediaLifecycle.stopMediaWorker(sender, { type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP }, { unstarted: true }),
    () => icpMediaLifecycle.discardUnpublishedVideo(null, null, channel),
    () => {
      // 仅解除仍指向退出线程的采集端引用，上行设备、回调与收包线程继续由当前通话持有。
      if (entry.capture?.videoWorker !== sender) return;
      try {
        entry.capture.setVideoWorker(null);
      } catch (error) {
        console.warn('[W.Decoder] 清理解码线程绑定失败', error?.name);
      }
    },
    () =>
      cloudICP.util.log(pageId, {
        logLevel: 'error',
        logMsg: '[W.Decoder] decoder recovery exhausted, cid=' + link.cid,
      }),
    () => notifyDecoderFailureIfCurrent(link, entry),
  ]);
};

/** 只为恢复耗尽且仍在通话中的原连接发送既有失败通知，不触发挂断或重连。 */
const notifyDecoderFailureIfCurrent = (link, entry) => {
  // 解绑采集器和宿主日志均可能同步重开。仅当前仍无解码器的连接能通知一次，旧线程的迟到事件
  // 会被发送者身份检查挡住。监控断线重建期间仍由原首画探测决定成败，不能把每次尝试当成最终故障。
  if (
    link.closedByRelease ||
    link.releasedByPage ||
    link.readyState !== 1 ||
    // 首画后可能仍在查询呼叫状态。此时重试计时器已经撤销，解码失败必须交给上级。
    (link.mediaRebuildProbe && !link.mediaRebuildProbe.checking) ||
    link.videoDecodeWorker ||
    _mediaWssMap.get(link.cid) !== entry ||
    entry.connect !== link
  )
    return;
  const playerContainerID = link.startParam?.windowInfos?.playerContainerID;
  const value = { cid: link.cid, desc: '解码线程恢复失败' };
  if (playerContainerID !== undefined) value.playerContainerID = playerContainerID;
  notifyLocalMediaFailure(value);
};
