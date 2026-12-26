/** 媒体分发入口。按旧 rsp 和角色选择处理器，保持 1006 只有上行采集时允许空播放器的约定。 */
/**
 * 共享线程把一次媒体操作包装到 params.value。按数字 rsp 区分组呼、点呼、视频会议和设备切换，
 * 保持原媒体连接复用条件与异步返回类型。实际连接完成仍由收包线程通知。
 */
ICP_Dispatch_Util.prototype.startMedia = async function (params) {
  const value = params?.value;
  if (!value?.rsp) {
    cloudICP.dispatch.util.log(undefined, {
      logLevel: 'error',
      logMsg: 'worker.js request startMedia, but rsp is invalid.',
    });
    return;
  }
  switch (value.rsp) {
    case 1006:
      if (!_mediaWssMap.has(value['cid'])) {
        cloudICP.dispatch.noplugin.buildWebsocketCon(
          value,
          value.websocketType,
          cloudICP.dispatch.noplugin.hanndleData_1006,
        );
      }
      break;
    case 1011:
      cloudICP.dispatch.noplugin.hanndleData_1011(value);
      break;
    case 2003:
    case 2007:
      if (!_mediaWssMap.has(value['cid'])) {
        cloudICP.dispatch.noplugin.buildWebsocketCon(
          value,
          value.websocketType,
          cloudICP.dispatch.noplugin.hanndleData_2003_2007,
        );
      }
      break;
    case 2045:
      cloudICP.dispatch.noplugin.hanndleData_2045(value);
      break;
    case 3003:
    case 3006:
      cloudICP.dispatch.noplugin.buildWebsocketCon(
        value,
        value.websocketType,
        cloudICP.dispatch.noplugin.hanndleData_3003_3006,
      );
      break;
    default:
      cloudICP.dispatch.util.log(undefined, {
        logLevel: 'error',
        logMsg: 'worker.js request startMedia, but rsp(' + value.rsp + ") isn't defined.",
      });
      break;
  }
};

/** 音视频采集仅对外报告设备错误类别或 SDK 固定提示。未知错误用业务提示，不能带出设备名、地址或异常正文。 */
function captureFailureReason(error, message, fallback) {
  switch (error?.name) {
    case 'NotAllowedError':
      return '用户拒绝访问媒体设备';
    case 'NotFoundError':
      return '未找到指定的媒体设备';
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return '无法满足指定的媒体约束';
  }
  if (message === '资源文件加载失败') return message;
  return fallback;
}

/**
 * 透传和失败通知都用原 MSPNotify 持续订阅。.090 的公开 register 先写 eventType + eventName，
 * sendMsg2ShareWorker 就不会再分配数字编号。每包重新取当前登记，避免换回调后继续向旧订阅者交付。
 * 旧数字键优先，其次为公开字符串键和旧事件表。同步调用最多一次，未登记返回 false，不影响本地播放。
 */
function deliverMediaNotice(event) {
  if (cloudICP.config.mode.includes('explore_more') && typeof funcMap !== 'undefined') {
    const id =
      typeof mediadataFuncId !== 'undefined' && typeof funcMap[mediadataFuncId] === 'function'
        ? mediadataFuncId
        : 'MSPNotifyonMediaNotify';
    if (typeof funcMap[id] === 'function') {
      funcMap[id](event);
      return true;
    }
  }
  const legacy = cloudICP.dispatch.event?.EVENT_LIST?.MSPNotify;
  if (typeof legacy?.onMediaNotify !== 'function') return false;
  legacy.onMediaNotify(event);
  return true;
}

/**
 * 沿用原 3003/3006 页面失败通知。只传本路编号、固定原因和适用的窗口，不生成信令或消费操作回执。
 * 上级可以同步关闭或重开。回调抛错时不再调用另一份登记，也不能打断本路的资源释放。
 */
function notifyLocalMediaFailure(value) {
  try {
    if (!deliverMediaNotice({ eventName: 'onMediaNotify', rsp: '-1', value }))
      console.warn('[onMediaNotify] 未登记媒体失败回调，cid=', value.cid);
  } catch {
    console.warn('[onMediaNotify] 上级媒体失败回调异常，cid=', value.cid);
  }
}
