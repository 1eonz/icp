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

/**
 * 复用原 3003/3006 容器缺失时的页面失败通知。调用方只传当前媒体的编号、固定原因和适用的窗口，
 * 不向服务器上报，不生成新的消息号，不消费一次性操作回执。上级可以在回调内决定关闭或重新开通。
 * 优先使用多窗口持续订阅，其次才尝试旧事件表。宿主回调抛错也不能再走第二条路或打断资源释放。
 */
function notifyLocalMediaFailure(value) {
  const event = { eventName: 'onMediaNotify', rsp: '-1', value };
  try {
    if (cloudICP.config.mode.includes('explore_more')) {
      // .090 的 event.register 在发送前已经写入 eventType + eventName，部分宿主因此不会进入
      // 分配数字编号的分支。保留原编号优先级，字符串登记只作补充，同一失败绝不重复投递。
      const id =
        typeof mediadataFuncId !== 'undefined' && typeof funcMap[mediadataFuncId] === 'function'
          ? mediadataFuncId
          : 'MSPNotifyonMediaNotify';
      if (typeof funcMap[id] === 'function') {
        funcMap[id](event);
        return;
      }
    }
    const onMediaNotify = cloudICP.dispatch.event?.EVENT_LIST?.MSPNotify?.onMediaNotify;
    if (typeof onMediaNotify === 'function') onMediaNotify(event);
    else console.warn('[onMediaNotify] 未登记媒体失败回调，cid=', value.cid);
  } catch {
    console.warn('[onMediaNotify] 上级媒体失败回调异常，cid=', value.cid);
  }
}
