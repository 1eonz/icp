/**
 * 解码消息到页面的唯一分发点。业务数据保持原字段、大小写与同步调用时机。
 * 112/115 即使已过期也要交给帧归还出口，其它消息只允许驱动发送者当前持有的连接。
 */
const routeDecoderMessage = (link, event, pageId) => {
  const data = event.data;
  // 帧消息先走归还出口，不受下方业务消息的过期检查影响。
  switch (data.type) {
    case ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA:
    case ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA:
      deliverDecodedFrame(link, event, pageId);
      return;
  }
  if (!link || link.closedByRelease || link.videoDecodeWorker !== event.target) return;
  switch (data.type) {
    case ACTION_MSG_TYPE.DATA_TYPE.DECODER_RECOVERY_EXHAUSTED:
    case 'workerShutdownComplete': {
      // 仅兼容旧故障退出标志。主动停止由独立端口确认，退出后的消息还会被上面的发送者身份拦截。
      // 1 号配置尚未发出时，线程内的 cid 仍为初始数字 0。只在此时接受当前线程的未赋号通知。
      const unassigned = !link.mspPlayConfig && data.cid === 0;
      if (unassigned || data.cid === undefined || data.cid === link.cid) {
        recoverFailedDecoder(link, event.target, pageId);
      }
      break;
    }
    case ACTION_MSG_TYPE.DATA_TYPE.DECODE_TIER_CHANGED:
      applyDecodeTier(link, event.target, data.tier);
      break;
    case ACTION_MSG_TYPE.DATA_TYPE.AUDIO_DATA: {
      // 透传回调可能改写数据或同步挂断。先保留本批听众，交给外部的是一份独立副本。
      const listeners = icpMediaLifecycle.capturePcmListeners(link);
      // 114 未开启透传时省略 cid。原请求可以带数字 0，不能把它当成未订阅，也不把编号转换成字符串。
      if (data.cid != null) notifyDecodedMedia(data.cid, 'PCM', new Uint8Array(data.start));
      if (!link.closedByRelease) icpMediaLifecycle.playDecodedPcm(link, listeners, data);
      break;
    }
    case ACTION_MSG_TYPE.DATA_TYPE.SEND_RTP_DATA: {
      const entry = _mediaWssMap.get(link.cid);
      if (entry?.connect === link) entry.capture?.handleRtpData(data.start, data.size, 1);
      break;
    }
    case ACTION_MSG_TYPE.DATA_TYPE.RSP_MSG:
      cloudICP.util.log(pageId, { logLevel: 'info', logMsg: 'Recv Worker interface response message:' + data });
      break;
    case ACTION_MSG_TYPE.DATA_TYPE.WORKER_RECV_RTP_IS_READY:
      cloudICP.util.log(pageId, { logLevel: 'info', logMsg: 'worker is ready recv rtp data.' });
      link.workerIsReady = true;
      break;
    case ACTION_MSG_TYPE.DATA_TYPE.H264_H265_DATA:
      for (const player of link.videoPlayers || []) player.saveDemuxData(data.videodata, data.frametype);
      break;
    case ACTION_MSG_TYPE.DATA_TYPE.REQUEST_WASM_FALLBACK:
      rebuildDecoderToWasm(link, event.target, data.reason, pageId);
      break;
    case ACTION_MSG_TYPE.DATA_TYPE.DEGRADE_LOG:
      cloudICP.util.log(pageId, {
        logLevel: 'warn',
        logMsg: '[video.worker][degrade] cid=' + data.cid + ' ' + data.msg,
      });
      break;
    case ACTION_MSG_TYPE.DATA_TYPE.VIDEO_INFO_RESULT:
      notifyVideoInfo(data, pageId);
      break;
    case ACTION_MSG_TYPE.DATA_TYPE.CALLBACK_AUDIO_STREAM_DATA:
    case ACTION_MSG_TYPE.DATA_TYPE.CALLBACK_VIDEO_STREAM_DATA:
      notifyDecodedMedia(data.cid, data.format, data.data);
      break;
  }
};

/** 保留原应用层编号、格式和同步时机。订阅者已移除时不再访问不存在的旧事件表。 */
const notifyDecodedMedia = (cid, format, data) => {
  deliverMediaNotice({ eventName: 'onMediaNotify', rsp: '0', value: { cid, format, data } });
};
