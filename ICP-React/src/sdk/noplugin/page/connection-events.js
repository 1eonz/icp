/**
 * 一个收包线程只对应一条连接。事件闭包只保存当前连接和开通过程所需的信息，
 * 不另外保留 Worker 或端口，降级换线程后旧对象可随原连接的清理退出。
 */

/** 关闭和错误分别去重。只有实际关闭才允许启动监控重建，错误事件只记录当时是否已开通。 */
const retireConnectedMedia = (state, link, cid, retiring, owned) =>
  icpMediaLifecycle.retireMediaLink(
    _mediaWssMap,
    cid,
    link,
    retiring,
    releaseMediaSdkServerWs,
    () => {
      state.openingPlayer = null;
    },
    owned,
  );

/** 安装旧连接公开的三个同步方法，保留 onerror 后真实 close 的错误码和发生顺序。 */
const bindMediaEvents = (state) => {
  state.link.onclose = function (event) {
    if (state.rolledBack) return;
    // 监控的 3003 已经对应平台上的一次呼叫。握手失败时还没有播放器或 WASM，不能只依赖 readyState。
    // 正常关闭、主动挂断、重复 close 和其他业务的首次握手仍走旧规则。
    const handshakeFailed = !state.opened && event.code !== 0 && event.code !== 1000 && canRetryMonitorHandshake(this);
    const abnormal =
      !this.releasedByPage &&
      (this.erroredWhileOpen || ((this.readyState === 1 || handshakeFailed) && !this.closedByRelease));
    const recovery = abnormal ? rememberInterruptedMonitor(this) : undefined;
    // 容器和设备可能还在等待。先把本连接标为关闭，避免异步返回后再次开通。
    this.readyState = 0;
    cloudICP.util.log(undefined, { logLevel: 'info', logMsg: 'cid=' + event.cid + ' websocket status: close.' });
    try {
      if (!retireConnectedMedia(state, this, event.cid, icpClosingLinks)) return;
      logMediaClose(event.code);
      if (this.mediaRebuildProbe) {
        this.mediaRebuildProbe.closed(this.releasedByPage === true);
      } else if (abnormal) {
        handleAbnormalMediaClose(this, event);
      }
    } finally {
      // 自定义 stop 可能抛错或重入。没有交给查询流程的记录必须一并退出，保留最初的异常。
      if (recovery && !recovery.closed) finishMediaRecovery(recovery);
      state.link = null;
    }
    cloudICP.util.log(undefined, { logLevel: 'info', logMsg: '已经关闭ws.' });
  };

  state.link.send = function (value) {
    const link = state.link;
    if (link?.rtpHandleWorker && !link.closedByRelease) {
      link.rtpHandleWorker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.SEND_RTP_DATA, data: value });
    }
  };

  state.link.onerror = function (event) {
    if (state.rolledBack) return;
    this.erroredWhileOpen = (this.readyState === 1 || this.erroredWhileOpen) && !this.closedByRelease;
    // error 会先移除媒体表。保留这一小段期间上级仍可以关闭的原号，实际 close 到达后才查通话状态。
    if (this.erroredWhileOpen && _mediaWssMap.get(event.cid)?.connect === this) rememberInterruptedMonitor(this);
    this.readyState = 0;
    cloudICP.util.log(undefined, { logLevel: 'info', logMsg: 'cid=' + event.cid + ' websocket status: error.' });
    if (_mediaWssMap.has(event.cid) && !retireConnectedMedia(state, this, event.cid, icpFailedLinks)) return;
    // 单窗口保留原日志分发方式。此处不得通过 playDom-<cid> 删除可能已交由下一通电话使用的容器。
    const time = cloudICP.util.getCurrentDate();
    const header = '[INFO][' + time + '] ';
    const message = 'connectToMediaSDKServer: WebSocket error observed.';
    if (
      cloudICP.config.mode.indexOf('explore_more') === -1 &&
      !sendMsg2Page(0, MessageType.LOG, header + 'code:' + event.code + ' ' + message)
    ) {
      console.error(header + message);
      serverLogger('info', header + message);
    }
  };
};

/** 播放器同步拒收某个音频包时继续处理后续包。每路最多每 5 秒报告一次，避免每秒约 50 条错误阻塞主线程。 */
const playReceivedAudio = (state, message) => {
  const player = state.link?.MspPlayer;
  if (!player) return;
  try {
    player.play(message.data);
  } catch (error) {
    const now = Date.now();
    if (now - state.lastAudioErrorMs > 5000) {
      state.lastAudioErrorMs = now;
      console.error('[rtpHandleWorker] push audio rtp to MspPlayer failed, cid:', message.cid, error);
    }
  }
};

/**
 * 只在旧建链入口原有的 hanndleData 位置等待一次。创建播放器和回执使用既有参数对象，不插入额外微任务。
 * 挂断后只接收本线程真实的 close，已提交的帧由另一条解码线程消息链归还。
 */
const createMediaReceiver = (state, param, hanndleData) =>
  async function receiveMediaEvent(event) {
    const message = event.data;
    const owner = state.link;
    if (!owner || (owner.closedByRelease && message.type !== ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_CLOSE))
      return;
    switch (message.type) {
      case ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ONPEN: {
        // 一只收包线程只对应一次开通。重复 open 若重置 videoPlayers 会丢掉已挂载和正在等待的对象。
        if (state.opened) return;
        state.opened = true;
        // 重试期间容器可能交给别的业务。不能用迟到的 open 在新窗口里挂载旧画面。
        const task = icpMediaRecoveries.get(owner.cid);
        if (task?.current === owner && !ownsMonitorContainer(task)) {
          owner.onclose({ cid: owner.cid, localFailure: 'monitor-container-replaced' });
          return;
        }
        if (!beginOpenedMedia(owner, param, message.cid)) return;
        const config = {};
        try {
          state.openingPlayer = await hanndleData(owner, param, config);
          completeOpenedMedia(state, owner, param, config, state.openingPlayer);
        } finally {
          finishMediaOpening(owner);
          // 成功后播放器由连接持有。失败、撤销和抛错同样要清掉开通期间的临时引用。
          state.openingPlayer = null;
        }
        break;
      }
      case ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_CLOSE:
        if (typeof owner.onclose === 'function') owner.onclose(message.data);
        break;
      case ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ERROR:
        if (typeof owner.onerror === 'function') owner.onerror(message.data);
        break;
      case ACTION_MSG_TYPE.DATA_TYPE.ONLY_AUDIO_RTP_PACKET:
        playReceivedAudio(state, message);
        break;
    }
  };
