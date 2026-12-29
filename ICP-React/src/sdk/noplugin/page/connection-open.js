/**
 * 收包线程确认打开后依次执行旧回执、媒体创建、挂载和就绪登记。唯一异步等待仍在收包事件中。
 * 同一 cid 可以被立即复用，所有取消、失败和挂载后的复查都依据本次打开时保存的连接实例。
 */

/** 回执复用调用者提供的对象，保持回调、cid、ackflag 的写入顺序与同步发起的时间。 */
const beginOpenedMedia = (owner, param, cid) => {
  cloudICP.util.log(undefined, { logLevel: 'info', logMsg: 'cid=' + cid + ' websocket status: open.' });
  if (param.ackReplyParam) {
    param.ackReplyParam.callback = function (data) {
      cloudICP.util.log(undefined, { logLevel: 'info', logMsg: 'send ack reply sdkserver rsp: ' + data?.rsp });
    };
    param.ackReplyParam.cid = param.cid;
    param.ackReplyParam.ackflag = true;
    cloudICP.util.restfulRequest(param.ackReplyParam);
  }
  // 宿主可能在发起回执时同步挂断。此时不能重新把已关闭的连接标成打开或再次申请设备。
  if (owner.closedByRelease) return false;
  owner.videoPlayers = [];
  owner.curFlag = 'opening';
  owner.readyState = 1;
  owner.openedAt = Date.now();
  return true;
};

/**
 * 播放器为空时，组呼 1006 的讲话人允许只有采集器。若开通期间已收到 1012，则两端均空，只等下次 1011。
 * 其余空结果视为失败。等待期间断链可能先清过一次，被迟到创建流程补登记的采集器仍需退出。
 */
const keepCaptureOnly = (state, owner, cid) => {
  const cancelled = owner.busnessType === 'audioAndVideo' && owner.skipDecoderStart && owner.closedByRelease;
  const entry = cancelled ? undefined : _mediaWssMap.get(cid);
  if (entry?.connect === owner && state.link === owner && owner.readyState === 1) {
    if (entry.capture || openingVoiceControls.get(owner)?.role === null) return true;
  }
  const expired = entry?.connect === owner && owner.readyState !== 1;
  // 采集器或宿主日志抛错时仍要执行后续归还步骤。清完后同步抛回第一处异常，保留原回调的错误语义。
  icpMediaLifecycle.finishMediaCleanup([
    () => {
      // 旧连接可能在采集完成前已断开。立即清表，迟到的拒绝只记本地诊断，不触碰同号新路。
      if (!expired || !entry.capture) return;
      const stopped = entry.capture.stop();
      if (stopped == null) return;
      // 宿主可能重写 console.warn。单独接住日志异常，避免停止失败又产生未处理的拒绝。
      void Promise.resolve(stopped)
        .catch(() => console.warn('[ICP][capture] 过期采集异步停止失败'))
        .catch(() => undefined);
    },
    () => {
      if (!expired) return;
      entry.capture = null;
      // 采集器的停止回调可以同步发起同号通话。只移除停前持有的那一项。
      if (_mediaWssMap.get(cid) === entry && entry.connect === owner) _mediaWssMap.delete(cid);
    },
    () =>
      cloudICP.util.log(undefined, {
        logLevel: 'error',
        logMsg: 'cid=' + cid + ' create capture/player failed, release media websocket resources.',
      }),
    () => {
      if (!cancelled) releaseMediaSdkServerWs(state.link);
    },
  ]);
  return false;
};

/** 完成登记后，只有本连接仍在用时才复位首帧统计。同步日志和挂载回调同样可能引发挂断。 */
const completeOpenedMedia = (state, owner, param, config, player) => {
  if (player === null && !keepCaptureOnly(state, owner, param.cid)) return;
  const mounted = mountOpenedMedia(owner, param, config, player, (owned) => {
    // 3003/3006 登记后的异常回滚只停止本次的对象。后续错误事件不可再次触发监控重建。
    state.rolledBack = true;
    retireConnectedMedia(state, owner, owner.cid, icpClosingLinks, owned);
  });
  if (!mounted) return;
  // 原 1/2 号初始化和挂载全部成功后，才允许向本代线程投递提前到达的透传指令。
  if (openingMediaSubscriptions.has(owner)) applyOpeningSubscription(owner);
  cloudICP.util.log(undefined, { logLevel: 'info', logMsg: 'video player mount over.' });
  const time = cloudICP.util.getCurrentDate();
  if (
    cloudICP.config.mode.indexOf('explore_more') === -1 &&
    !sendMsg2Page(0, MessageType.LOG, '[INFO][' + time + '] connectToMediaSDKServer: WebSocket connection open.')
  ) {
    cloudICP.util.log(undefined, { logLevel: 'info', logMsg: 'connectToMediaSDKServer: WebSocket connection open.' });
  }
  if (owner.closedByRelease || owner !== state.link) return;
  owner.workerIsReady = false;
  owner.getFirstMarker = false;
  owner.recvRtpMarkerCount = 0;
  cloudICP.util.log(undefined, { logLevel: 'info', logMsg: '_mediaSDKServerWs.onopen handle over.' });
};
