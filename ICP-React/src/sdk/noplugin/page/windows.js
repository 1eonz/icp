/** 通道关闭、窗口参数与媒体透传。先核对旧通话的实例，再对其持有的容器和资源执行操作。 */
/** 保留旧的空方法与形参。当前 RTP 已由专用 Worker 接管，无须页面重复注册。 */
ICPSDK_Dispatch_NoPlugin.prototype.receiveRTPData = function (cid) {};

/** 页面主动挂断。共享窗口先退出显示，独占连接沿用 onclose 的本地清理，不进入异常恢复。 */
ICPSDK_Dispatch_NoPlugin.prototype.closeMspPlayerAndDom = function (cid) {
  cancelMediaRecovery(cid);
  const owner = _mediaWssMap.get(cid)?.connect;
  if (!owner || icpMediaLifecycle.closeSharedMonitor(_mediaWssMap, cid, releaseMediaSdkServerWs)) return;
  if (owner.readyState !== 1 || owner.closedByRelease) return;
  cloudICP.util.log(tabPageId, { logLevel: 'info', logMsg: 'release rtp.handle.worker decode.worker, cid=' + cid });
  owner.releasedByPage = true;
  owner.closedByRelease = true;
  owner.onclose({ code: 0, cid });
};

/** 保留上级传入的窗口适配枚举，只作用于对应播放器。 */
ICPSDK_Dispatch_NoPlugin.prototype.setVideoWindowMode = function (param) {
  console.log('setVideoWindowMode window, cid=', param['param']['cid']);
  // 释放或换权可能先于排队的窗口设置。和 rotate 一样只操作当前播放器，不补发任何业务回执。
  const player = _mediaWssMap.get(param.param.cid)?.player;
  player?.setVideoWindowMode?.(param.param.mode);
};

/** 按原通话编号和方向改变播放器方向，帧绘制和实际像素旋转仍由播放器执行。 */
ICPSDK_Dispatch_NoPlugin.prototype.rotate = function (param) {
  console.log('rotate window, cid=', param['param']['cid']);
  // 通话结束后仍可能收到 rotate 请求，判空避免空引用异常
  const mediaItem = _mediaWssMap.get(param['param']['cid']);
  const player = mediaItem && mediaItem['player'];
  if (!player) {
    console.warn('rotate: media or player not found, cid=', param['param']['cid']);
    return;
  }
  player.setRotationAngle(parseInt(param['param']['direction'], 10));
};

/** 只向当前话路的解码线程查询。结果由 video-info.js 分别交付单窗口和多窗口。 */
ICPSDK_Dispatch_NoPlugin.prototype.queryVideoInfo = function (param) {
  console.log('queryVideoInfo, cid=', param['param']['cid']);
  const cid = param['param']['cid'];

  const decoder = _mediaWssMap.get(cid)?.videoDecodeWorker;
  if (decoder) {
    try {
      decoder.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.QUERY_VIDEO_INFO, cid });
      return;
    } catch (error) {
      // 线程可能刚刚关闭。失败事件和正常回包二选一，不能补发共享线程已经给出的请求回执。
      console.warn('[queryVideoInfo] 查询投递失败', error?.name);
    }
  }
  serverLogger('info', 'queryVideoInfo: 解码线程不可用, cid=' + cid);
  notifyVideoInfo({ cid }, typeof tabPageId === 'undefined' ? undefined : tabPageId);
};

// 纯语音透传属于本次通话，不属于某一个讲话人。用弱表保留订阅代次，不保留上一播放器或回调。
const voiceSubscriptions = new WeakMap();

/** 组呼远端换人时沿用明确打开的订阅。旧播放器尚在停止或上级已关停、重订时，排队的旧 PCM 不得交付。 */
function attachVoiceSubscription(entry) {
  const subscription = voiceSubscriptions.get(entry);
  const player = entry.player;
  if (!subscription || !player) return;
  const { cid } = subscription;
  const notice = { eventName: 'onMediaNotify', rsp: '0', value: { cid } };
  player.setMediaMode(notice, (event) => {
    if (entry.player !== player || voiceSubscriptions.get(entry) !== subscription) return;
    if (_mediaWssMap.get(cid) !== entry || entry.connect?.closedByRelease) return;
    deliverMediaNotice(event);
  });
}

/** 仅在本代挂载成功后尝试一次。订阅投递失败不能逆转此前已完成的播放器和媒体建链。 */
function applyOpeningSubscription(owner) {
  const request = openingMediaSubscriptions.get(owner);
  openingMediaSubscriptions.delete(owner);
  if (!request || owner.closedByRelease || owner.skipDecoderStart || _mediaWssMap.get(owner.cid)?.connect !== owner)
    return;
  try {
    applyMediaMode(request);
  } catch {
    console.warn('setMediaMode: 本次开通的媒体订阅未投递');
  }
}

/** 保留媒体模式变更的条件、返回码和旧回调。视频发送原 122，纯语音只在本地播放器启停订阅。 */
ICPSDK_Dispatch_NoPlugin.prototype.setMediaMode = function (param) {
  if (!param.value) {
    console.error('setMediaMode, param is null.');
    return;
  }
  const { cid, type, switch: enabled } = param.value;
  const opening = icpConnectingMedia.get(cid);
  if (opening && !opening.closedByRelease) {
    const entry = _mediaWssMap.get(cid);
    if (opening.busnessType === 'audio' && type == '1') return;
    // 业务接通后，播放器可能仍在等握手、采集授权或解码探测。只在已有建链实例上暂存，
    // 不能给还未出现的 cid 建表，否则同号新通话会意外向上级提供媒体数据。
    if (!entry || (entry.connect === opening && entry.type === 'audioAndVideo' && !entry.videoDecodeWorker)) {
      if (enabled == '1') openingMediaSubscriptions.set(opening, { cid, type, switch: enabled });
      else openingMediaSubscriptions.delete(opening);
      return;
    }
    // 挂载回调内又收到更新时，以最后到达的指令为准，不在挂载完成后复活较早的开关。
    openingMediaSubscriptions.delete(opening);
  }
  applyMediaMode(param.value);
};

/** 已开通的通道按原字段和时机执行。视频解码已耗尽时，不可误把视频播放器当作纯语音解码器。 */
function applyMediaMode(param) {
  const cid = param.cid;

  // 从 _mediaWssMap 中获取对应的 worker
  const mediaItem = _mediaWssMap.get(cid);
  const videoDecodeWorker = mediaItem?.videoDecodeWorker;
  if (!videoDecodeWorker) {
    if ('1' == param.type || mediaItem?.type === 'audioAndVideo') {
      return;
    }
    if (!mediaItem?.player && mediaItem?.type !== 'audio') {
      console.warn('setMediaMode: 请求上传语音业务的对端音频数据， 没有找到业务对应的mspPlayer, cid=', cid);
      return;
    }
    // 本端讲话或无人占权时可能没有播放器。仍要记录开关，避免下一次远端讲话沿用已关闭的订阅。
    if (mediaItem.player) cloudICP.pcmChunksCaller = [];
    if (param.switch == '0') {
      voiceSubscriptions.delete(mediaItem);
      mediaItem.player?.setMediaMode(null, null);
    } else {
      voiceSubscriptions.set(mediaItem, { cid });
      attachVoiceSubscription(mediaItem);
    }
  } else {
    // 向 worker 请求上传业务音视频数据，必须是视频相关业务（视频监控、视频点呼、视频会议等），如果业务中含所有音频，可以获取音频数据
    console.log('setMediaMode 请求上传业务音视频数据，必须是视频相关业务（视频监控、视频点呼、视频会议等）, cid=', cid);
    const request = {
      type: ACTION_MSG_TYPE.DATA_TYPE.PROVIDE_MEDIA_DATA_REQUEST,
      cid: cid,
      dataType: param.type,
      switch: param.switch,
    };
    videoDecodeWorker.postMessage(request);
    // 同一个解码线程只有一份透传配置。仅记住成功投递的最新指令，关闭后换线程不得复活旧订阅。
    if (mediaItem.connect) mediaItem.connect.mediaSubscription = param.switch == '1' ? request : null;
  }
}
