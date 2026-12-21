/** 监控异常断开后的重连与重建。沿用原超时、次数和通话状态约束，主动挂断不得触发恢复。 */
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

// 媒体连接异常断开（连接打开之后被对端或网络关闭，不是页面结束业务造成的）。
// 只做清理的话页面不知道这路业务已经中断，呼叫记录也一直停留在"通话中"；
// 监控场景下之后再对同一个摄像头发起监控会被当成重复监控而失败。
// 处理：监控类呼叫先只重建媒体连接（呼叫编号不变，页面无感知，见 rebuildMonitorMedia）；
// 重建没有恢复画面时，再按标准挂断流程结束该呼叫（平台侧释放、清理呼叫记录、页面收到 OnCallRelease），
// 并按配置用原来的参数自动重新发起监控（此时呼叫编号会变）。
// 非监控类音视频连接只做挂断，保持原有行为之外不自动重新发起业务。
function handleAbnormalMediaClose(connect, event) {
  const cid = event['cid'];
  const request = connect.monitorRequest;
  // 记下断开时的播放容器元素：等待期间页面把容器换成了别的元素（例如视频墙槽位复用）时不再重新发起
  const containerEl = request ? document.getElementById(request.playerContainerID) : null;
  const logWarn = (logMsg) => {
    cloudICP.util.log(typeof tabPageId === 'undefined' ? undefined : tabPageId, {
      logLevel: 'warn',
      logMsg: 'cid=' + cid + ' ' + logMsg,
    });
    console.warn('[abnormal media close] cid:', cid, logMsg);
  };
  const releaseAndReconnect = () => {
    const video = cloudICP.dispatch && cloudICP.dispatch.video;
    if (!video || typeof video.release !== 'function') {
      logWarn('release interface is unavailable, skip release and reconnect.');
      return;
    }
    let settled = false;
    new Promise((resolve) => {
      // 工作线程里的释放请求最多重试 4 次、每次超时 10 秒，这里的等待时间要覆盖最坏情况
      const timer = setTimeout(() => {
        settled = true;
        resolve(null);
      }, 45000);
      try {
        video.release({
          cid: cid,
          callback: (data) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(data);
          },
        });
      } catch (e) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    }).then((data) => {
      if (String(data && data['rsp']) !== '0') {
        logWarn('release request failed, rsp: ' + (data ? data['rsp'] : 'none') + ', skip reconnect.');
        return;
      }
      const cfg = getMonitorReconnectConfig();
      if (!request || !cfg.enabled) return;

      let retries = _monitorReconnectCounts.get(request.to) || 0;
      if (Date.now() - connect.openedAt > MONITOR_RECONNECT_STABLE_MS) {
        retries = 0;
      }
      retries++;
      if (retries > cfg.maxRetries) {
        _monitorReconnectCounts.delete(request.to);
        logWarn('reconnect limit reached (' + cfg.maxRetries + '), stop reconnecting, camera: ' + request.to + '.');
        return;
      }
      _monitorReconnectCounts.set(request.to, retries);
      logWarn(
        'reconnect monitor ' +
          retries +
          '/' +
          cfg.maxRetries +
          ' in ' +
          cfg.delayMs +
          'ms, camera: ' +
          request.to +
          '.',
      );
      setTimeout(() => {
        // 页面在等待期间已经移除或替换了播放容器：不再重新发起
        if (document.getElementById(request.playerContainerID) !== containerEl) {
          logWarn('player container is gone, skip reconnect, camera: ' + request.to + '.');
          return;
        }
        try {
          video.monitorVideo(
            Object.assign({}, request, {
              callback: (result) => {
                if (String(result && result['rsp']) !== '0') {
                  logWarn(
                    'reconnect monitor failed, rsp: ' +
                      (result ? result['rsp'] : 'none') +
                      ', desc: ' +
                      (result && result['desc']),
                  );
                }
              },
            }),
          );
        } catch (e) {
          logWarn('reconnect monitor error: ' + (e && e.message));
        }
      }, cfg.delayMs);
    });
  };

  logWarn('media websocket closed unexpectedly, code: ' + event['code'] + ', reason: ' + (event['reason'] || ''));
  // 只有音视频连接走挂断流程；纯音频连接（语音、组呼等）不属于视频挂断接口的处理范围，保持原有行为
  if (connect.busnessType !== 'audioAndVideo') return;

  // 稍等片刻再确认：如果这路呼叫已经被释放（页面或对端刚结束了业务，释放通知先于关闭事件到达），不再处理
  setTimeout(() => {
    getCallRecord(cid).then((record) => {
      if (!record || record.callState != SDK_CALL_STATE_IN_CALL) {
        logWarn('call is not in progress any more, skip release and reconnect.');
        return;
      }
      const cfg = getMonitorReconnectConfig();
      const rebuilt = request && cfg.enabled ? rebuildMonitorMedia(connect, cfg, logWarn) : null;
      if (rebuilt) {
        // 'ok'（已恢复）和 'cancel'（呼叫或这路监控已结束）到此为止；'fail' 时改走挂断流程
        rebuilt.then((result) => {
          if (result === 'fail') releaseAndReconnect();
        });
        return;
      }
      releaseAndReconnect();
    });
  }, 1000);
}

// 只重建媒体连接：呼叫和呼叫编号保持不变，页面不会收到挂断和新呼叫事件。
// 重新建连使用和首次建连时相同的参数，走页面收到 STARTMEDIA 时的同一段建连代码，媒体服务器按视频、音频流标识认出原来的呼叫并继续发数据。
// 返回一个 Promise，结果为 'ok'（已恢复出图）、'fail'（多次重建都没有恢复画面，需要改走挂断流程）或 'cancel'（呼叫已结束或页面已结束这路监控）。
// 不适用时返回 null：同一条媒体连接上挂了多个播放器（重复监控）时，只重建这一个播放器不能恢复其余窗口。
function rebuildMonitorMedia(connect, cfg, logWarn) {
  const cid = connect.cid;
  const param = connect.startParam;
  const hanndleData = connect.hanndleData;
  if (!param || typeof hanndleData !== 'function' || (connect.videoPlayers && connect.videoPlayers.length > 1))
    return null;

  // 重建成功后不久又断开的情况连续出现：不再只重建媒体连接，交给挂断后重新发起监控处理
  let rounds = _monitorRebuildCounts.get(connect.monitorRequest.to) || 0;
  if (connect.openedAt && Date.now() - connect.openedAt > MONITOR_RECONNECT_STABLE_MS) {
    rounds = 0;
  }
  if (rounds >= cfg.maxRetries) {
    logWarn(
      'media connection dropped shortly after the last rebuild ' +
        rounds +
        ' times (limit ' +
        cfg.maxRetries +
        '), skip media rebuild.',
    );
    return null;
  }
  _monitorRebuildCounts.set(connect.monitorRequest.to, rounds + 1);

  const maxAttempts = Math.max(1, cfg.maxRetries);
  return new Promise((resolve) => {
    let attempt = 0;
    let done = false;
    // 当前这次重建出来的连接；它关闭或解出画面的结果通过 mediaRebuildProbe 回调到这里
    let current = null;
    let timer = null;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (current) current.mediaRebuildProbe = null;
      resolve(result);
    };
    // 结束当前这次尝试：之后的关闭事件不再回调到这里。按页面结束业务的方式关闭这条连接，
    // 让原有的关闭处理停掉播放器、回收 worker 并清理登记，避免残留的播放器和登记影响之后的重新发起监控
    const dropCurrent = () => {
      clearTimeout(timer);
      if (current) {
        current.mediaRebuildProbe = null;
        current.closedByRelease = true;
        current.onclose({ code: 0, cid: cid });
        current = null;
      }
    };
    const tryOnce = () => {
      if (done) return;
      attempt++;
      let rebuilt = null;
      try {
        rebuilt = cloudICP.dispatch.noplugin.buildWebsocketCon(param, connect.busnessType, hanndleData);
      } catch (e) {
        logWarn('media rebuild error: ' + (e && e.message));
      }
      if (done) {
        // 等待建连期间页面结束了这路监控：直接回收刚建出来的连接
        if (rebuilt) releaseMediaSdkServerWs(rebuilt);
        return;
      }
      if (!rebuilt) {
        next();
        return;
      }
      current = rebuilt;
      const probe = {
        closed: (byRelease) => {
          if (current && current.mediaRebuildProbe === probe) {
            current = null;
            if (byRelease) {
              logWarn('media rebuild was released, stop rebuild.');
              finish('cancel');
            } else {
              logWarn('media rebuild attempt ' + attempt + ' failed: websocket closed.');
              next();
            }
          }
        },
        firstFrame: () => {
          if (done || !current || current.mediaRebuildProbe !== probe) return;
          // 建连期间这路呼叫可能已经被页面结束：恢复出图后再确认一次呼叫仍在通话中
          current.mediaRebuildProbe = null;
          getCallRecord(cid).then((record) => {
            if (done) return;
            if (!record || record.callState != SDK_CALL_STATE_IN_CALL) {
              dropCurrent();
              finish('cancel');
              return;
            }
            clearTimeout(timer);
            current = null;
            logWarn('media rebuilt and video recovered on attempt ' + attempt + ', call id unchanged.');
            finish('ok');
          });
        },
      };
      current.mediaRebuildProbe = probe;
      // 连接打不开，或打开后迟迟没有解出画面：按本次失败处理
      timer = setTimeout(() => {
        if (done || !current || current.mediaRebuildProbe !== probe) return;
        logWarn(
          'media rebuild attempt ' + attempt + ' failed: no video in ' + MONITOR_MEDIA_REBUILD_TIMEOUT_MS + 'ms.',
        );
        dropCurrent();
        next();
      }, MONITOR_MEDIA_REBUILD_TIMEOUT_MS);
    };
    const next = () => {
      if (done) return;
      if (attempt >= maxAttempts) {
        finish('fail');
        return;
      }
      setTimeout(tryOnce, cfg.delayMs);
    };
    tryOnce();
  });
}

// 读取 SDK 里的呼叫记录。多窗口模式下记录保存在工作线程里，单窗口模式下直接在本页面的 cloudICP.util 中
function getCallRecord(cid) {
  return new Promise((resolve) => {
    const manager = cloudICP.util && cloudICP.util.callStatusMgr;
    if (manager && manager.allCalls) {
      resolve(manager.allCalls[cid]);
      return;
    }
    const noplugin = cloudICP.dispatch && cloudICP.dispatch.noplugin;
    if (!noplugin || typeof noplugin.callCloudICP !== 'function' || typeof cid === 'undefined') {
      resolve(null);
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      resolve(null);
    }, 5000);
    try {
      noplugin.callCloudICP('util.callStatusMgr.allCalls', [], (data) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(data && data.data ? data.data[cid] : null);
      });
    } catch (e) {
      settled = true;
      clearTimeout(timer);
      resolve(null);
    }
  });
}
