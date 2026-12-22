/**
 * 免插件建链入口。同步构造线程并移交端口，事件按 connection-events → connection-open → connection-setup 执行。
 * 返回前任意一步失败都由这里回收未发布的对象；返回后移交本连接的挂断、错误和开通取消流程。
 */

/** 视频先把两端分别交给收包和解码线程，再发送建链消息。只有音频时无解码线程、无 MessageChannel。 */
const startMediaTransport = (state, param, type, target, hanndleData) => {
  const { channel, rtpHandleWorker, videoDecodeWorker } = state.link;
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
    if (cloudICP.config?.mode === 'explore_more' && !link.closedByRelease) icpConnectingMedia.set(param.cid, link);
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
