/** 停止振铃与发送双音多频信号。保留原业务应答与错误码，声音设备能力由相邻模块处理。 */
ICPSDK_Dispatch_NoPlugin.prototype.stopAllRingingAndCloseConnections_wrequst = function () {
  // 停止所有振铃
  if (Array.isArray(ringingList)) {
    // 关闭会同步从列表移除，遍历快照以免跳过相邻铃声。
    ringingList.slice().forEach((item) => {
      if (item?.cid != null) {
        cloudICP.dispatch.noplugin.closeRingtone(item.cid);
        cloudICP.dispatch.util.log(undefined, {
          logLevel: 'info',
          logMsg: '[stopAllRingingAndCloseConnections] 停止振铃:' + item.cid,
        });
      }
    });
  } else {
    cloudICP.dispatch.util.log(undefined, {
      logLevel: 'warn',
      logMsg: '[stopAllRingingAndCloseConnections] ringingList 不是数组',
    });
  }

  // 断线与重试之间没有播放器，正在握手的监控也还没有进入正式表。一键关闭必须同时覆盖这两段。
  const cidSet = new Set(icpMediaRecoveries.keys());
  for (const [cid, link] of icpConnectingMedia) {
    if (link.monitorRequest) cidSet.add(cid);
  }
  if (_mediaWssMap && typeof _mediaWssMap.forEach === 'function') {
    _mediaWssMap.forEach((value, key) => {
      cidSet.add(key);
    });
  } else {
    cloudICP.dispatch.util.log(undefined, {
      logLevel: 'warn',
      logMsg: '[stopAllRingingAndCloseConnections] _mediaWssMap 不存在或不支持 forEach',
    });
  }
  for (let cid of cidSet) {
    cloudICP.dispatch.noplugin.closeMspPlayerAndDom(cid);
    cloudICP.dispatch.util.log(undefined, {
      logLevel: 'info',
      logMsg: '[stopAllRingingAndCloseConnections] 释放业务cid(' + cid + ')资源, 关闭连接websocket!',
    });
  }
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
