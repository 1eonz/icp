/**
 * 128 只更换解码 Worker 和两端的数据端口。保留页面播放器、收包线程及原 WebSocket。
 * 先准备新解码端，再把收包方切到新端口。同步失败时原会话仍能收发音频，不另发挂断或重连业务消息。
 */
const rebuildDecoderToWasm = (link, sender, reason, pageId) => {
  const cid = link.cid;
  const entry = _mediaWssMap.get(cid);
  if (
    link.closedByRelease ||
    !sender ||
    link.videoDecodeWorker !== sender ||
    (entry && entry.connect !== link) ||
    link.mspPlayConfig?.decodeMode === 0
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
    decoder.firstDemuxdata = true;
    decoder.firstYuvdata = true;
    decoder.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL, port: channel.port2 }, [channel.port2]);
    if (capture) {
      bound = true;
      capture.setVideoWorker(decoder);
    }
    decoder.postMessage({
      type: ACTION_MSG_TYPE.DATA_TYPE.INIT_WORKER_VIDEO_DECODER,
      mspPlayConfig: config,
      cid,
      debug,
    });
    initialized = true;
    // 自定义采集器可在绑定时同步挂断或重开。此时不再把已废弃的通道交给 RTP 线程。
    if (link.closedByRelease || sender !== link.videoDecodeWorker || entry !== _mediaWssMap.get(cid))
      throw new Error('媒体连接已换代');
    link.rtpHandleWorker.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.INIT_MESSAGE_CHANNEL, port: channel.port1 }, [
      channel.port1,
    ]);
  } catch (error) {
    if (bound && !link.closedByRelease && _mediaWssMap.get(cid) === entry && capture === entry.capture) {
      try {
        capture.setVideoWorker(sender);
      } catch {
        // 旧采集器也可能已关闭。只清理临时线程，不重新获取设备。
      }
    }
    if (decoder)
      icpMediaLifecycle.stopMediaWorker(
        decoder,
        { type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP },
        500,
        undefined,
        !bound && !initialized,
      );
    icpMediaLifecycle.discardUnpublishedVideo(null, null, channel);
    console.warn('[W.Decoder] 软解切换未完成，保留原收包通道', error?.message);
    return;
  }

  // 同步交接完成后，旧线程即使还有在途帧也只能收到归还确认。停止失败由独立超时负责终止。
  link.videoDecodeWorker = decoder;
  link.channel = channel;
  link.mspPlayConfig = config;
  if (entry) entry.videoDecodeWorker = decoder;
  releaseDecodeAcceleration(link);
  icpMediaLifecycle.stopMediaWorker(sender, { type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP });
  icpMediaLifecycle.discardUnpublishedVideo(null, null, previousChannel);
  applyDecodeTier(link, decoder, 2);
};
