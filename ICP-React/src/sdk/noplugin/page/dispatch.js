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
