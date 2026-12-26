/** 停止振铃与发送双音多频信号。保留原业务应答与错误码，声音设备能力由相邻模块处理。 */
ICPSDK_Dispatch_NoPlugin.prototype.stopAllRingingAndCloseConnections_wrequst = function () {
  // 先对铃声、重建、握手、授权和已登记话路一起取快照。任何 stop 都可能同步重开同号通话，
  // 不能在执行到下一路时才按 cid 查找并无条件关闭新一代。
  const steps = [];
  if (Array.isArray(ringingList)) {
    for (const item of ringingList) {
      if (item?.cid == null) continue;
      steps.push(() => {
        if (!ringingList.includes(item)) return;
        cloudICP.dispatch.noplugin.closeRingtone(item.cid);
        cloudICP.dispatch.util.log(undefined, {
          logLevel: 'info',
          logMsg: '[stopAllRingingAndCloseConnections] 停止振铃:' + item.cid,
        });
      });
    }
  } else {
    cloudICP.dispatch.util.log(undefined, {
      logLevel: 'warn',
      logMsg: '[stopAllRingingAndCloseConnections] ringingList 不是数组',
    });
  }

  // 未登记时通过建链实例或重建任务识别归属，已登记的共享窗口还要区分每一个通话表项。
  const ownerOf = (cid) => icpConnectingMedia.get(cid) ?? _mediaWssMap?.get(cid) ?? icpMediaRecoveries.get(cid);
  const cids = new Set([...icpMediaRecoveries.keys(), ...icpConnectingMedia.keys()]);
  if (_mediaWssMap && typeof _mediaWssMap.forEach === 'function') {
    _mediaWssMap.forEach((_, cid) => cids.add(cid));
  } else {
    cloudICP.dispatch.util.log(undefined, {
      logLevel: 'warn',
      logMsg: '[stopAllRingingAndCloseConnections] _mediaWssMap 不存在或不支持 forEach',
    });
  }
  for (const cid of cids) {
    const owner = ownerOf(cid);
    steps.push(() => {
      if (!owner || ownerOf(cid) !== owner) return;
      cloudICP.dispatch.noplugin.closeMspPlayerAndDom(cid);
      cloudICP.dispatch.util.log(undefined, {
        logLevel: 'info',
        logMsg: '[stopAllRingingAndCloseConnections] 释放业务cid(' + cid + ')资源, 关闭连接websocket!',
      });
    });
  }
  // 某一路宿主回调失败仍须停止其它音视频。所有步骤结束后保留第一处同步异常交给原调用方。
  icpMediaLifecycle.finishMediaCleanup(steps);
  cloudICP.dispatch.util.log(undefined, { logLevel: 'info', logMsg: '[stopAllRingingAndCloseConnections] 完成' });
};

/** 按原话路查找录音器发送双音多频按键，保持原响应和错误路由。 */
ICPSDK_Dispatch_NoPlugin.prototype.sendDTMF_wrequst = function (param) {
  const result = {
    rsp: '0',
    desc: 'sendDTMF_wrequst success',
  };

  if (_mediaWssMap.has(param['cid']) && _mediaWssMap.get(param['cid'])['capture']) {
    const audiovideoCapture = _mediaWssMap.get(param['cid'])['capture'];
    const ret = audiovideoCapture.send_dtmf(param['function']);

    if (ret === -1) {
      result['rsp'] = '-4';
      result['desc'] = 'sendDTMF_wrequst: function value is invalid';
    } else if (ret === -2) {
      result['rsp'] = '-4';
      result['desc'] = 'sendDTMF_wrequst: send failure, recorder not ready.';
    }
  } else {
    result['rsp'] = '-4';
    result['desc'] = 'sendDTMF_wrequst: capture not found';
  }
  param.rsp = '0';
  param.value = {};
  param.value.cid = param.cid;
  param.value.function = param.function;
  var funcId = param.funcId;
  delete param.cid;
  delete param.function;
  delete param.reqId;
  delete param.funcId;
  if (typeof funcMap[funcId] != 'undefined') {
    // 根据funcId调用缓存中的回调函数
    funcMap[funcId](param);
  } else {
    cloudICP.dispatch.util.log(undefined, { logLevel: 'error', logMsg: 'sendDTMF_wrequst not find function.' });
  }
};
