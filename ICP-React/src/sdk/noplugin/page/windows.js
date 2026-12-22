/** 通道关闭、窗口参数与媒体透传。先核对旧通话的实例，再对其持有的容器和资源执行操作。 */
/** 保留旧的空方法与形参。当前 RTP 已由专用 Worker 接管，无须页面重复注册。 */
ICPSDK_Dispatch_NoPlugin.prototype.receiveRTPData = function (cid) {};

/** 页面主动挂断。共享窗口先退出显示，独占连接沿用 onclose 的本地清理，不进入异常重拨。 */
ICPSDK_Dispatch_NoPlugin.prototype.closeMspPlayerAndDom = function (cid) {
  const owner = _mediaWssMap.get(cid)?.connect;
  if (!owner || icpMediaLifecycle.closeSharedMonitor(_mediaWssMap, cid, releaseMediaSdkServerWs)) return;
  if (owner.readyState !== 1 || owner.closedByRelease) return;
  cloudICP.util.log(tabPageId, { logLevel: 'info', logMsg: 'release rtp.handle.worker decode.worker, cid=' + cid });
  if (owner.monitorRequest) {
    _monitorReconnectCounts.delete(owner.monitorRequest.to);
    _monitorRebuildCounts.delete(owner.monitorRequest.to);
  }
  owner.releasedByPage = true;
  owner.closedByRelease = true;
  owner.onclose({ code: 0, cid });
};

/** 保留上级传入的窗口适配枚举，只作用于对应播放器。 */
ICPSDK_Dispatch_NoPlugin.prototype.setVideoWindowMode = function (param) {
  console.log('setVideoWindowMode window, cid=', param['param']['cid']);
  const player = _mediaWssMap.get(param['param']['cid'])['player'];
  player.setVideoWindowMode(param['param']['mode']);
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

/** 保留媒体模式变更的条件、返回码和旧回调，避免误改订阅状态。 */
ICPSDK_Dispatch_NoPlugin.prototype.setMediaMode = function (param) {
  if (!param.value) {
    console.error('setMediaMode, param is null.');
    return;
  }
  param = param.value;
  console.log('setMediaMode, cid=', param['cid']);
  const cid = param['cid'];

  // 从 _mediaWssMap 中获取对应的 worker
  const mediaItem = _mediaWssMap.get(cid);
  let videoDecodeWorker = mediaItem?.videoDecodeWorker;
  if (!videoDecodeWorker) {
    if ('1' == param.type) {
      return;
    }
    let mspPlayer = mediaItem?.player;
    if (mspPlayer) {
      var retEvent = {
        eventName: 'onMediaNotify',
        rsp: '0',
        value: {
          cid: cid,
        },
      };
      cloudICP.pcmChunksCaller = [];
      if (param.switch == '0') {
        mspPlayer.setMediaMode(null, null);
      } else {
        mspPlayer.setMediaMode(retEvent, funcMap[mediadataFuncId]);
      }
    } else {
      console.warn('setMediaMode: 请求上传语音业务的对端音频数据， 没有找到业务对应的mspPlayer, cid=', cid);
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
};
