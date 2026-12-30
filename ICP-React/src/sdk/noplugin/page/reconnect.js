/** 监控异常断开后的重建。旧上级沿用原释放流程，选择 notify 的上级自行决定何时释放原号。 */
// .030 同步指南的等待时间按本次中断计算，单位毫秒。第一项从断开算起，其余从上次尝试失败算起。
const monitorNotifyDelaysMs = [2000, 4000, 8000];

/** 仅对已打开、异常断开并仍独占原窗口的多窗口监控启用新策略，首次握手和主动退出保持原行为。 */
function useMonitorFailureNotice(connect, event, task) {
  return (
    cloudICP.config?.monitorReconnectPolicy === 'notify' &&
    connect.openedAt != null &&
    event.code !== 0 &&
    event.code !== 1000 &&
    !!task &&
    !task.shared &&
    canRetryMonitorHandshake(connect) &&
    ownsMonitorContainer(task)
  );
}

/** 原上级配置仍决定是否关闭重连，未选择新版通知策略时也决定原次数和固定间隔。 */
function getMonitorReconnectConfig() {
  const config = cloudICP.config || {};
  const isPositiveNumber = (value) => typeof value === 'number' && value > 0;
  const isCount = (value) => typeof value === 'number' && value >= 0 && Number.isFinite(value);
  return {
    // 默认开启；页面可设置 cloudICP.config.monitorAutoReconnect = false 关闭
    enabled: config.monitorAutoReconnect !== false,
    maxRetries: isCount(config.monitorReconnectMaxRetries) ? config.monitorReconnectMaxRetries : 3,
    delayMs: isPositiveNumber(config.monitorReconnectDelayMs) ? config.monitorReconnectDelayMs : 2000,
  };
}

/** 挂载前后的同号新连接都由新业务接管。旧回调不能抢占、向平台释放或继续等待。 */
function hasNewMediaConnection(cid) {
  return _mediaWssMap.has(cid) || icpConnectingMedia.has(cid);
}

/**
 * 仅结束当前呼叫，保留原平台释放、回执和 OnCallRelease 分发。
 * 释放成功也不能再调用 monitorVideo。那是新的平台业务，会分配上级没有持有的新 cid。
 * 原服务最多等待 4 次、每次 10 秒。保留 45 秒的本地诊断上限，不额外发送释放或自行伪造成功。
 */
function releaseInterruptedCall(cid, logWarn, task) {
  const video = cloudICP.dispatch?.video;
  if (typeof video?.release !== 'function') {
    logWarn('release interface is unavailable.');
    finishMediaRecovery(task);
    return;
  }
  let settled = false;
  const complete = (data) => {
    if (settled || task?.finished) return;
    settled = true;
    clearTimeout(timer);
    finishMediaRecovery(task);
    if (String(data?.rsp) !== '0') logWarn('release request failed, rsp: ' + (data?.rsp ?? 'none'));
  };
  const timer = setTimeout(complete, 45000);
  if (task) task.timer = timer;
  try {
    video.release({ cid, callback: complete });
  } catch {
    complete();
  }
}

/** 只在旧共享线程确认通话还在时恢复。未知、主动取消、同号已开新路均不发送平台请求。 */
function isInterruptedCallActive(connect, record, task) {
  return (
    !task?.finished &&
    !connect.releasedByPage &&
    !hasNewMediaConnection(connect.cid) &&
    record?.callState == SDK_CALL_STATE_IN_CALL
  );
}

/**
 * 连接异常关闭。纯语音不走视频接口。已开通的点呼或会议维持原来的延时查询和正常释放。
 * 监控只在旧呼叫之内尝试恢复。等待状态、重试和首画验证共享一个可取消任务。
 */
function handleAbnormalMediaClose(connect, event) {
  const cid = connect.cid;
  const logWarn = (logMsg) => {
    cloudICP.util.log(typeof tabPageId === 'undefined' ? undefined : tabPageId, {
      logLevel: 'warn',
      logMsg: 'cid=' + cid + ' ' + logMsg,
    });
    console.warn('[abnormal media close] cid:', cid, logMsg);
  };
  logWarn('media connection interrupted: ' + (event.localFailure || event.code || 'unknown'));
  if (connect.busnessType !== 'audioAndVideo' || connect.releasedByPage) return;
  const task = rememberInterruptedMonitor(connect);
  if (connect.monitorRequest && cloudICP.config?.mode === 'explore_more' && !task) return;
  const notify = useMonitorFailureNotice(connect, event, task);
  const firstDelayMs = notify ? monitorNotifyDelaysMs[0] : 1000;
  const timer = setTimeout(async () => {
    const record = await getCallRecord(cid, task);
    if (!isInterruptedCallActive(connect, record, task)) {
      finishMediaRecovery(task);
      return;
    }
    const cfg = getMonitorReconnectConfig();
    if (connect.monitorRequest && cfg.enabled && !task?.shared && ownsMonitorContainer(task)) {
      // 新策略的预算只属于这次异常断开。已有一次首画成功的连接再次断开时，重新从第一档等待。
      if (notify && cfg.maxRetries > 0) {
        cfg.notify = true;
        cfg.maxRetries = monitorNotifyDelaysMs.length;
      }
      const rebuilding = rebuildMonitorMedia(connect, cfg, logWarn, task);
      if (rebuilding) {
        const result = await rebuilding;
        if (result !== 'fail' || task?.finished) {
          finishMediaRecovery(task);
          return;
        }
        // 三轮无首帧可能已经过去近一分钟。只补查本地呼叫表，避免对已结束的旧呼叫再发释放。
        const latest = await getCallRecord(cid, task);
        if (!isInterruptedCallActive(connect, latest, task)) {
          finishMediaRecovery(task);
          return;
        }
        if (notify && ownsMonitorContainer(task)) {
          // 先摘下本次任务，再允许上级同步挂断或同号重开。不能再发送 305，否则上级会重复释放。
          finishMediaRecovery(task);
          notifyLocalMediaFailure({ cid, playerContainerID: task.containerId, desc: '监控媒体连接恢复失败' });
          return;
        }
      }
    }
    if (!task?.finished && !connect.releasedByPage && !hasNewMediaConnection(cid))
      releaseInterruptedCall(cid, logWarn, task);
    else finishMediaRecovery(task);
  }, firstDelayMs);
  if (task) {
    task.closed = true;
    task.timer = timer;
  }
}

/** 重建只占用本路预算。上一通同号、其它路同一被叫和数字/字符串编号都不共享计数。 */
function rebuildMonitorMedia(connect, cfg, logWarn, task) {
  const { startParam, hanndleData, videoPlayers } = connect;
  if (!startParam || typeof hanndleData !== 'function' || videoPlayers?.length > 1) return null;
  const stable = connect.openedAt != null && Date.now() - connect.openedAt > MONITOR_RECONNECT_STABLE_MS;
  const rounds = cfg.notify || stable ? 0 : (connect.monitorRebuildRounds ?? 0);
  if (rounds >= cfg.maxRetries) {
    logWarn('media rebuild limit reached: ' + cfg.maxRetries);
    return null;
  }
  return runMonitorAttempts(connect, cfg, rounds + 1, logWarn, task);
}

/** 间隔中没有活跃连接，必须显式保留取消入口。否则上级已经关闭的窗口会在下一次尝试时复活。 */
function waitMonitorRetry(task, delayMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(finish, delayMs);
    function finish() {
      clearTimeout(timer);
      if (task) task.cancelRebuild = null;
      resolve();
    }
    if (task) task.cancelRebuild = finish;
  });
}

/**
 * 每次仍走原 STARTMEDIA 的三参建链入口，原参数和 SSRC 不变。明确失败才进入下一次尝试，
 * 主动挂断、退出、同号新开均立即取消。返回 ok / cancel / fail 只供页端决定是否释放旧业务。
 */
async function runMonitorAttempts(connect, cfg, rounds, logWarn, task) {
  for (let attempt = 1; attempt <= Math.ceil(cfg.maxRetries); attempt++) {
    if (attempt > 1) {
      await waitMonitorRetry(task, cfg.notify ? monitorNotifyDelaysMs[attempt - 1] : cfg.delayMs);
      // 退避期间可能已在其它标签结束。延迟查询同样可被原号挂断取消，不向已结束的呼叫再建媒体。
      if (cfg.notify) {
        if (task.finished || connect.releasedByPage || hasNewMediaConnection(connect.cid)) return 'cancel';
        const record = await getCallRecord(connect.cid, task);
        if (!isInterruptedCallActive(connect, record, task)) return 'cancel';
      }
    }
    if (task?.finished || connect.releasedByPage || hasNewMediaConnection(connect.cid)) return 'cancel';
    if (!ownsMonitorContainer(task)) return 'fail';
    let rebuilt;
    if (task) task.launching = connect.startParam;
    try {
      rebuilt = cloudICP.dispatch.noplugin.buildWebsocketCon(
        connect.startParam,
        connect.busnessType,
        connect.hanndleData,
      );
    } catch (error) {
      logWarn('media rebuild could not start: ' + (error?.name ?? 'unknown'));
    } finally {
      if (task) task.launching = null;
    }
    if (task?.finished || connect.releasedByPage) {
      if (rebuilt && !rebuilt.closedByRelease) closeRecoveryLink(rebuilt);
      return 'cancel';
    }
    if (!rebuilt || rebuilt.closedByRelease) continue;
    rebuilt.monitorRebuildRounds = rounds;
    const result = await watchMonitorAttempt(rebuilt, connect.cid, task, logWarn);
    if (result !== 'fail') return result;
    logWarn('media rebuild attempt ' + attempt + ' failed.');
  }
  return 'fail';
}

/**
 * WebSocket 打开并不等于首画成功。每次尝试从创建连接到首画沿用 15 秒上限。
 * 只接受当前连接的真实绘制和关闭，不能让旧线程的迟到帧把下一次尝试判成成功。
 */
function watchMonitorAttempt(link, cid, task, logWarn) {
  return new Promise((resolve) => {
    const probe = {
      closed: (byRelease) => finish(byRelease ? 'cancel' : 'fail'),
      firstFrame: () => {
        if (link.mediaRebuildProbe !== probe || probe.checking) return;
        probe.checking = true;
        clearTimeout(timer);
        verifyRebuiltMonitor(link, cid, probe, finish, logWarn);
      },
    };
    const timer = setTimeout(() => finish('fail', true), MONITOR_MEDIA_REBUILD_TIMEOUT_MS);
    link.mediaRebuildProbe = probe;
    if (task) {
      task.current = link;
      task.cancelRebuild = () => finish('cancel');
    }

    /**
     * 先解除探测和查询，再按对象回收临时连接。若先 onclose，会把失败递归识别为新的异常关闭。
     * 上级主动停止时已有原挂断流程接管本路，此处只撤销观察。
     */
    function finish(result, drop = false) {
      if (link.mediaRebuildProbe !== probe) return;
      link.mediaRebuildProbe = null;
      clearTimeout(timer);
      probe.cancelQuery?.();
      if (task) {
        task.current = null;
        task.cancelRebuild = null;
      }
      try {
        if (drop && !link.closedByRelease) closeRecoveryLink(link);
      } finally {
        resolve(result);
      }
    }
  });
}

/** 出图后补查本地呼叫状态。最多两次，每次 5 秒。未知不能当作平台已挂断，保留已恢复的画面。 */
async function verifyRebuiltMonitor(link, cid, probe, finish, logWarn) {
  for (let check = 0; check < 2; check++) {
    const record = await getCallRecord(cid, probe);
    if (link.mediaRebuildProbe !== probe) return;
    if (link.closedByRelease || _mediaWssMap.get(cid)?.connect !== link) {
      finish('cancel');
      return;
    }
    if (record === undefined && check === 0) continue;
    if (record === null || (record?.callState != null && record.callState != SDK_CALL_STATE_IN_CALL)) {
      finish('cancel', true);
      return;
    }
    if (record === undefined) logWarn('call status unavailable after retry, keep recovered media.');
    else logWarn('media rebuilt and video recovered, call id unchanged.');
    finish('ok');
    return;
  }
}

/**
 * 读取一次呼叫记录。undefined 仅表示查询失败或超时，null 表示已收到有效的全表且其中无该通话。
 * 共享线程不变，迟到回包仍使用旧字符串编号，不能复用到新一轮查询。主动关闭也可提前回收定时器。
 */
function getCallRecord(cid, probe) {
  return new Promise((resolve) => {
    const manager = cloudICP.util?.callStatusMgr;
    if (manager?.allCalls) {
      resolve(manager.allCalls[cid] ?? null);
      return;
    }
    const noplugin = cloudICP.dispatch?.noplugin;
    if (typeof noplugin?.callCloudICP !== 'function' || cid === undefined) {
      resolve(undefined);
      return;
    }
    let settled = false;
    const finish = (record) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cloudResponseRelease.get(receive)?.();
      if (probe) probe.cancelQuery = null;
      resolve(record);
    };
    const receive = (reply) => {
      const calls = reply?.data;
      finish(calls && typeof calls === 'object' ? (calls[cid] ?? null) : undefined);
    };
    const cancel = () => finish(undefined);
    const timer = setTimeout(cancel, 5000);
    if (probe) probe.cancelQuery = cancel;
    try {
      noplugin.callCloudICP('util.callStatusMgr.allCalls', [], receive);
    } catch {
      cancel();
    }
  });
}
