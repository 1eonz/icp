/** 按连接占用解码偏好名额，停止时归还名额和两只专用线程。独占确认端口不改变 101 消息体。 */
// 全局硬解并发闸门：同时使用硬件解码的会话数达到上限后，新会话显式指定软解，
// 避免并发超过硬件解码配额后由浏览器批量回退（软硬反复切换）导致 CPU 抖动与首帧拉长。
// 上限默认 16（覆盖 16 路目标容量），可通过 cloudICP.config.maxHardwareDecodeSessions 下调。
const DEFAULT_MAX_HARDWARE_DECODE_SESSIONS = 16;
var g_hardwareDecodeSessionCount = 0;

/** 按连接申请硬件解码偏好，超过并发上限则申请软件。返回偏好不保证浏览器实际使用硬件。 */
function acquireDecodeAcceleration(cid) {
  var limit = DEFAULT_MAX_HARDWARE_DECODE_SESSIONS;
  if (
    cloudICP &&
    cloudICP.config &&
    typeof cloudICP.config.maxHardwareDecodeSessions === 'number' &&
    cloudICP.config.maxHardwareDecodeSessions > 0
  ) {
    limit = cloudICP.config.maxHardwareDecodeSessions;
  }
  if (g_hardwareDecodeSessionCount < limit) {
    g_hardwareDecodeSessionCount++;
    return 'prefer-hardware';
  }
  console.warn(
    '[decode.gate] hardware decode sessions reached limit(' + limit + '), cid: ' + cid + ' use prefer-software.',
  );
  return 'prefer-software';
}

/** 只归还本路持有的硬件偏好名额。立即清空原标志，避免降级之后挂断再次扣减。 */
function releaseDecodeAcceleration(_mediaWs) {
  if (_mediaWs && _mediaWs.decodeAcceleration === 'prefer-hardware') {
    g_hardwareDecodeSessionCount = Math.max(0, g_hardwareDecodeSessionCount - 1);
    _mediaWs.decodeAcceleration = null;
  }
}

// onerror / onclose 可能先后进入，用弱引用区分正在退出的连接和等待真实 close 的连接。
const icpClosingLinks = new WeakSet();
const icpFailedLinks = new WeakSet();
// 宿主包装的 stop 或 postMessage 可以在当前调用栈中再次挂断。按连接隔离，不阻止同号新连接释放。
const releasingMediaLinks = new WeakSet();

// 等待 open 和播放器登记时，正式媒体表还查不到新路。只在这一段时间按原类型的 cid 占位，
// 防止旧监控的延迟查询、释放或重建抢在同号新路之前执行。失败和正常开通都按实例移除。
const icpConnectingMedia = new Map();
// 语音开通前的换权和停麦以连接实例隔离。只保留最后一次控制，不能把旧号的请求交给新话路。
const openingVoiceControls = new WeakMap();
// 信令已接通、媒体尚未就绪时保留本代最后一次有效透传开关。只存原三个标量，不缓存包、设备或上级回调。
const openingMediaSubscriptions = new WeakMap();

/** 正常登记和提前退出共用此处。退出时唤醒仍在等权限的组呼处理器，旧任务随后按原连接检查退出。 */
function finishMediaOpening(link) {
  if (icpConnectingMedia.get(link.cid) === link) icpConnectingMedia.delete(link.cid);
  openingMediaSubscriptions.delete(link);
  openingVoiceControls.get(link)?.interrupt?.();
  openingVoiceControls.delete(link);
}

/** 连接取消和挂断的公共出口。只停止专用线程及预览，不能影响同一登录下其它窗口或共享线程。 */
function releaseMediaSdkServerWs(_mediaWs) {
  if (!_mediaWs || releasingMediaLinks.has(_mediaWs)) return;
  // 一次挂断只使用同一个停止信号。若重入调用先取走解码线程，原收包端就会等不到解码确认。
  releasingMediaLinks.add(_mediaWs);
  try {
    // 1011 的临时采集器只由撤销函数持有。宿主 stop 异常不能挡住收包线程退出，保留首次异常给调用方。
    icpMediaLifecycle.finishMediaCleanup([
      () => _mediaWs.cancelVoiceOpening?.(),
      () => releaseMediaResources(_mediaWs),
    ]);
  } finally {
    // 只限制同步重入，迟到设备和预览仍可沿原入口补做清理。
    releasingMediaLinks.delete(_mediaWs);
  }
}

/** 清除本次建链的等待状态，依次归还解码名额、线程、端口和窗口。调用方已尝试撤销尚未完成的开麦。 */
function releaseMediaResources(_mediaWs) {
  finishMediaOpening(_mediaWs);

  // 本次关闭由页面结束业务发起：连接随后真正关闭时不再按"异常断开"处理
  _mediaWs.closedByRelease = true;
  _mediaWs.mediaSubscription = null;
  const icpStopSignal =
    _mediaWs.busnessType === 'audioAndVideo'
      ? icpMediaLifecycle.createVideoStopSignal(!!_mediaWs.videoDecodeWorker)
      : undefined;
  releaseDecodeAcceleration(_mediaWs);

  /** 旧连接只保留一次真实 close 的投递机会。先移除线程引用，防止终止回调重入后重复发 101。 */
  function stopReceiver() {
    const receiver = _mediaWs.rtpHandleWorker;
    if (!receiver) return;
    _mediaWs.rtpHandleWorker = null;
    // onerror 之后浏览器还会发送真实 close。只保留这一次关闭通知，使监控重建沿用原错误码和次序。
    const pending = icpFailedLinks.has(_mediaWs) && !icpClosingLinks.has(_mediaWs) && receiver.onmessage;
    const pendingClose = pending
      ? {
          type: ACTION_MSG_TYPE.DATA_TYPE.WEBSOCKET_TO_BDC_GET_CLOSE,
          deliver: (event) => pending.call(receiver, event),
        }
      : undefined;
    icpMediaLifecycle.stopMediaWorker(
      receiver,
      { type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP },
      {
        pendingClose,
        onTransferred: icpStopSignal?.attach,
        // 收包线程只报 error 而没有实际 close 时，仍按原停止时限终止。不能凭退出超时推断平台断线。
        // 同号的新任务或已经收到真实 close 的任务由自己的查询和首画观察负责收尾。
        onSettled: pendingClose
          ? () => {
              const task = icpMediaRecoveries.get(_mediaWs.cid);
              if (task?.source === _mediaWs && !task.closed) finishMediaRecovery(task);
            }
          : undefined,
      },
    );
  }

  /** 仍按收包在前、解码在后投递。解码端确认或终止后再放行收包端的独立控制口。 */
  function stopDecoder() {
    const decoder = _mediaWs.videoDecodeWorker;
    if (!decoder) return;
    _mediaWs.videoDecodeWorker = null;
    icpMediaLifecycle.stopMediaWorker(
      decoder,
      { type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP },
      {
        onSettled: icpStopSignal?.release,
        unstarted: _mediaWs.skipDecoderStart === true,
      },
    );
  }

  // 线程同步终止失败不应遗留另一只线程、已转移端口或本代窗口。各步骤完成后再向调用方抛出首个错误。
  icpMediaLifecycle.finishMediaCleanup([
    stopReceiver,
    stopDecoder,
    () => {
      const channel = _mediaWs.channel;
      if (!channel) return;
      _mediaWs.channel = null;
      icpMediaLifecycle.discardUnpublishedVideo(null, null, channel);
    },
    () => icpMediaLifecycle.retireSharedMonitors(_mediaWssMap, _mediaWs),
    () => icpMediaLifecycle.releasePreview(_mediaWs),
    () => {
      _mediaWs.MspPlayer = null;
      // 首位读者可能同步关闭本路。该帧仍需借给分发前就在列表中的其余读者。
      if (!_mediaWs.renderingFlag) _mediaWs.videoPlayers = [];
    },
  ]);
}

/** 按旧 BDC 域名规则拼接地址，保留末尾端口分隔符。 */
function ipToDomainCustom(ip) {
  // 直接将IP的每个部分拼接成字符串
  const ipParts = ip.split('.');
  const hexString = ipParts.join('');

  return `bdc${hexString}.eapp610.huawei.com:`;
}

// 连续重建次数随本路连接交接，不按摄像头建立常驻表。上次开通超过该时长后再次断开，重新累计。
const MONITOR_RECONNECT_STABLE_MS = 60000;
// 重建媒体连接后，在该时长内没有解出画面，视为本次重建失败
const MONITOR_MEDIA_REBUILD_TIMEOUT_MS = 15000;
// 呼叫类型和通话状态：取值与 SDK 工作线程里 callStatusMgr 的 MONITOR、"通话中"状态值一致
const SDK_CALL_TYPE_MONITOR = 4;
const SDK_CALL_STATE_IN_CALL = 2;
