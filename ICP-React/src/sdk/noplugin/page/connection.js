/**
 * 免插件建链入口。同步构造线程并移交端口，事件按 connection-events → connection-open → connection-setup 执行。
 * 返回前任意一步失败都由这里回收未发布的对象；返回后移交本连接的挂断、错误和开通取消流程。
 */

/** 视频先把两端分别交给收包和解码线程，再发送建链消息。只有音频时无解码线程、无 MessageChannel。 */
const startMediaTransport = (state, param, type, target, hanndleData) => {
  const { channel, rtpHandleWorker, videoDecodeWorker } = state.link;
  if (cloudICP.config?.mode === 'explore_more') {
    // 这里处理收包 Worker 本身的致命异常。脚本未加载时没有套接字，开通后未捕获异常又会让
    // transport.js 自行退出，两种情况都可能收不到 close。普通 WebSocket error 仍由 8 和 7 先后处理。
    // 必须核对线程对象。上级主动停止或同号换代后，迟到异常不得替新连接发起重建或释放。
    rtpHandleWorker.onerror = (error) => {
      const owner = state.link;
      if (!owner || owner.closedByRelease || owner.rtpHandleWorker !== rtpHandleWorker) return;
      error.preventDefault?.();
      if (canRetryMonitorHandshake(owner)) {
        const localFailure = state.opened ? 'rtp-worker-exit' : 'rtp-worker-load';
        owner.onclose({ cid: owner.cid, localFailure });
        return;
      }
      // 其它业务或已关闭重建的监控只能在本机收尾。沿用本地主动关闭标记，不把线程异常当成
      // 服务器断线去查通话、释放或重拨。清理回调可能同步换代，不能把错误通知给同号的新路。
      const cid = owner.cid;
      try {
        closeRecoveryLink(owner);
      } finally {
        if (!hasNewMediaConnection(cid)) {
          notifyLocalMediaFailure({ cid, desc: state.opened ? '媒体收包线程异常退出' : '媒体收包线程加载失败' });
        }
      }
    };
  }
  if (channel) {
    // 加载失败可能早于 WebSocket 打开，此时尚无解码配置，不能依赖线程内部的通知。
    watchDecoderLoad(state.link, videoDecodeWorker);
    rtpHandleWorker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL, port: channel.port1 }, [
      channel.port1,
    ]);
    videoDecodeWorker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL, port: channel.port2 }, [
      channel.port2,
    ]);
    // 取当前连接上的解码器核验事件归属。降级后旧线程的迟到帧仍从原端口归还。
    videoDecodeWorker.onmessage = (event) => routeDecoderMessage(state.link, event, undefined);
  }
  rtpHandleWorker.postMessage({
    type: ACTION_MSG_TYPE.DATA_TYPE.CREATE_WEBSOCKET_TO_BDC,
    websocketParam: { ...target, type, cid: param.cid },
  });
  cloudICP.util.log(undefined, { logLevel: 'info', logMsg: 'rtp.handle.worker 开始建立连接' });
  rtpHandleWorker.onmessage = createMediaReceiver(state, param, hanndleData);
};

/**
 * 旧 SDK 三参原型方法，返回当前连接；未知类型仍记录失败并返回 undefined。
 * @param {object} param 原始媒体信令，保留 cid 类型、监控选项与开通回执对象
 * @param {string} type audio 或 audioAndVideo
 * @param {Function} hanndleData 收到开通事件后创建本路采集器和播放器，沿用旧接口拼写
 */
ICPSDK_Dispatch_NoPlugin.prototype.buildWebsocketCon = function (param, type, hanndleData) {
  const recovery = consumeRecoveryAttempt(param);
  const target = mediaSocketTarget(param, type);
  const link = { channel: null, rtpHandleWorker: null, videoDecodeWorker: null };
  try {
    // 每构造成功一个对象立即登记。后一个构造或 postMessage 抛错时仍能找到先前的对象。
    if (type == 'audioAndVideo' || type == 'audio') {
      link.rtpHandleWorker = new Worker('js/worker/rtp.handle.worker.js');
    }
    if (type == 'audioAndVideo') {
      link.videoDecodeWorker = new Worker('js/worker/video.play.worker.js', { type: 'module' });
      link.channel = new MessageChannel();
    }
    prepareMediaLink(link, param, type, hanndleData, target);
    if (!link.rtpHandleWorker) {
      cloudICP.util.log(undefined, {
        logLevel: 'error',
        logMsg: 'cid=' + param.cid + ' create rtpHandleWorker failure.',
      });
      return;
    }
    const state = { link, openingPlayer: null, rolledBack: false, lastAudioErrorMs: 0 };
    bindMediaEvents(state);
    startMediaTransport(state, param, type, target, hanndleData);
    if (cloudICP.config?.mode === 'explore_more' && !link.closedByRelease) {
      // 只有新路确实取得线程且投递成功才替换旧路。构造异常仍保留原来有机会恢复的连接。
      if (!recovery) cancelMediaRecovery(param.cid);
      icpConnectingMedia.set(param.cid, link);
    }
    return link;
  } catch (error) {
    const { channel, rtpHandleWorker, videoDecodeWorker } = link;
    if (
      (type === 'audioAndVideo' || type === 'audio') &&
      cloudICP.config?.mode === 'explore_more' &&
      (rtpHandleWorker || videoDecodeWorker || channel)
    ) {
      icpMediaLifecycle.discardUnpublishedVideo(rtpHandleWorker, videoDecodeWorker, channel);
    }
    throw error;
  }
};
