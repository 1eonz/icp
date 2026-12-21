/** 多标签页共享会话调用、窗口切换与浏览器能力探测。沿用上级传入的路径和异步回调语义。 */
ICPSDK_Dispatch_NoPlugin.prototype.callCloudICP = function (path, args = [], callback) {
  const funcId = `func_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  funcMap[funcId] = callback;

  const message = {
    type: 'getCloudICP',
    tabPageId: tabPageId,
    value: {
      funcId,
      path,
      args,
    },
  };

  window.myWorker.port.postMessage([json2String(message)]);
};

/** 将待更新的字段路径与原值交给共享线程，由旧主从页路由决定接收者。 */
ICPSDK_Dispatch_NoPlugin.prototype.setCloudICP = function (path, newValue, callback) {
  const funcId = `func_${Date.now()}_${Math.floor(Math.random() * 1000)}`; // 生成唯一的 funcId
  funcMap[funcId] = callback; // 存储回调函数

  const message = {
    type: 'setCloudICP', // 设置消息类型
    tabPageId: tabPageId,
    value: {
      funcId,
      path,
      newValue, // 需要设置的新值
    },
  };

  window.myWorker.port.postMessage([json2String(message)]); // 发送消息
};

/** 切换本地预览和远端画面的大小位置。只切换原样式类，不重开媒体连接。 */
ICPSDK_Dispatch_NoPlugin.prototype.switchWindow = function () {
  const handleWindowInfos = function (windowInfos) {
    if (!Array.isArray(windowInfos)) return;

    windowInfos = windowInfos.filter((v) => v && v.playerContainerID);
    if (!windowInfos.length) return;

    // 交换样式用“类 + 样式表 !important”实现：canvas 缩为右下角 1/3 小窗，本地预览铺满容器。
    // 不改内联样式，播放器 handleResize 写入的非 important 尺寸压不过它；还原只需移除类，切换期间写入的旋转、尺寸全部保留
    const STYLE_ID = 'icp-sdk-switch-window-style';
    const CLASS_MAIN = 'icp-sdk-switch-main';
    const CLASS_CAPTURE = 'icp-sdk-switch-capture';
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent =
        '.' +
        CLASS_MAIN +
        '{position:absolute!important;left:auto!important;top:auto!important;right:0!important;' +
        'bottom:0!important;width:33.33%!important;height:33.33%!important;z-index:9999!important;' +
        'object-fit:contain!important;background:#000!important}' +
        '.' +
        CLASS_CAPTURE +
        '{position:absolute!important;left:0!important;top:0!important;width:100%!important;' +
        'height:100%!important;z-index:1!important;overflow:hidden!important;background:#000!important}';
      (document.head || document.documentElement).appendChild(style);
    }

    windowInfos.forEach((info) => {
      const parent = document.getElementById(info.playerContainerID);
      if (!parent) return;

      // 只交换两个元素的布局样式，不移动 canvas/video（搬移 DOM 会导致 querySelector 误抓废弃画布、定位体系错乱）。
      // 主画面 canvas 是播放容器的直接子元素，用 :scope > 精确定位，避免误抓小窗内部元素。
      const mainEl = parent.querySelector(':scope > canvas');
      const captureDiv = parent.querySelector(':scope > [id^="captureContainer_"]');
      if (!mainEl || !captureDiv) return;

      // 切换状态记在预览元素自身：通话结束后容器会被清空重建，挂在 parent 上的旧状态会把新 DOM 误判为“已切换”
      if (captureDiv.classList.contains(CLASS_CAPTURE)) {
        mainEl.classList.remove(CLASS_MAIN);
        captureDiv.classList.remove(CLASS_CAPTURE);
      } else {
        mainEl.classList.add(CLASS_MAIN);
        captureDiv.classList.add(CLASS_CAPTURE);
      }
    });
  };

  const containers = document.querySelectorAll('.video-box');
  const windowInfos = Array.from(containers).map((p) => ({
    playerContainerID: p.id,
  }));
  console.log('windowInfos:', windowInfos);
  let logContent = 'windowInfos:' + windowInfos;
  serverLogger('info', logContent);
  handleWindowInfos(windowInfos);
};

/**
 * 全量探测浏览器 webcodecs 硬解能力并通知上层（OnWebcodecsSupport / OnWebcodecsNotSupport 事件）。
 * 只探测+发事件不改配置；建流时单路决策见 checkVideoDecodeSupport。
 *
 * @returns {Promise<void | string[]>}
 *   - 都支持 → 返回 undefined
 *   - 有不支持 → 返回不支持的 codec 列表，如 ["h265"]
 */
ICPSDK_Dispatch_NoPlugin.prototype.probeWebcodecsSupport = async function () {
  // 1. 检查环境是否支持 WebCodecs
  if (!('VideoDecoder' in window)) {
    return ['VideoDecoder API not supported'];
  }
  if (!('EncodedVideoChunk' in window)) {
    return ['EncodedVideoChunk API not supported'];
  }

  // 2. codec 配置
  const codecMap = {
    h264: WEBCODECS_CODEC_H264,
    h265: WEBCODECS_CODEC_H265,
  };

  const unsupportedCodecs = [];

  // 3. 遍历检测每个 codec
  for (const [name, codecStr] of Object.entries(codecMap)) {
    try {
      const support = await VideoDecoder.isConfigSupported({ codec: codecStr });
      if (!support || !support.supported) {
        unsupportedCodecs.push(name);
      }
    } catch (e) {
      unsupportedCodecs.push(name);
    }
  }

  // 4. 返回通知事件
  var funcId;
  var event = {};
  if (unsupportedCodecs.length > 0) {
    event['eventName'] = 'OnWebcodecsNotSupport';
    event['desc'] = 'Using webcodecs technology for encoding and decoding is unavailable!';
    funcId = webcodecsNotSupportFuncId;
  } else {
    event['eventName'] = 'OnWebcodecsSupport';
    event['desc'] = 'Using webcodecs technology for encoding and decoding is available.';
    funcId = webcodecsSupportFuncId;
  }

  if (cloudICP.config.mode.includes('explore_more') && typeof funcMap[funcId] === 'function') {
    funcMap[funcId](event);
  }

  if (unsupportedCodecs.length > 0) {
    console.warn(`Unsupported codecs: ${unsupportedCodecs.join(', ')}`);
  }
};
