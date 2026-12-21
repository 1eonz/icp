/** 创建采集预览、限时等待播放器容器并按原负载生成 RTP 首包。上级已有节点不得由本层移除。 */
ICPSDK_Dispatch_NoPlugin.prototype.createDom = function (parentDomId) {
  let width;
  let height;
  const parentDom = document.getElementById(parentDomId);
  const parentStyle = window.getComputedStyle(parentDom);
  let parentWidth = parentStyle.width;
  let parentHeight = parentStyle.height;
  parentWidth = parentWidth.slice(0, parentWidth.length - 2);
  parentHeight = parentHeight.slice(0, parentHeight.length - 2);
  if (parentHeight > 1080) {
    width = parentWidth / 4;
    height = parentHeight / 4;
  } else {
    width = parentWidth / 3;
    height = parentHeight / 3;
  }
  const containerId = `captureContainer_${parentDomId}`;
  let existing = document.getElementById(containerId);
  if (existing) return containerId;
  const dom = document.createElement('div');
  dom.id = containerId;
  dom.style.width = width + 'px';
  dom.style.height = height + 'px';
  dom.style.position = 'absolute';
  dom.style.bottom = 0;
  dom.style.right = 0;
  dom.style.zIndex = 9999;
  // 本地摄像头窗口初始化为黑色窗口，采集到首帧前默认保持黑色
  dom.style.background = '#000';
  parentDom.appendChild(dom);
  return dom.id;
};

/**
 * waitForDom: 等待指定 id 的容器渲染出来（应用晚于媒体面建连才渲染容器的场景）。
 * @returns {Element|null} 容器 Element；超时仍拿不到返回 null
 */
ICPSDK_Dispatch_NoPlugin.prototype.waitForDom = async function (parentDomId, timeoutMs = 3000, intervalMs = 100) {
  let parentDom = document.getElementById(parentDomId);
  if (parentDom) {
    return parentDom;
  }
  const startTime = Date.now();
  while (!(parentDom = document.getElementById(parentDomId)) && Date.now() - startTime < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  if (parentDom) {
    console.warn(
      '[waitForDom] playerContainerID dom found after waiting: ' +
        parentDomId +
        ', cost: ' +
        (Date.now() - startTime) +
        'ms',
    );
  }
  return parentDom;
};

/** 构造旧协议的 RTP 首包。按网络字节序写序列号、时标和同步源标识，保留原字段宽度。 */
ICPSDK_Dispatch_NoPlugin.prototype.createRtp = function (sequenceNumber, timestamp, ssrc) {
  console.log('ssrc' + ssrc);
  let logContent = 'ssrc' + ssrc;
  serverLogger('info', logContent);
  const version = 2; // RTP版本号
  const padding = 0; // 填充
  const extension = 0; // 扩展
  const cc = 0; // 负载类型
  const marker = 0; // 标记位
  const payloadType = 96; // 负载类型（知识携带的媒体数据类型）

  // RTP头部长度为12字节
  const rtpHeaderLength = 12;

  // 创建一个ArrayBuffer以存储RTP包
  const buffer = new ArrayBuffer(rtpHeaderLength);
  const rtpPacket = new Uint8Array(buffer);

  // 设置RTP头部字段
  rtpPacket[0] = (version << 6) | (padding << 5) | (extension << 4) | cc; // 第一个字节
  rtpPacket[1] = (marker << 7) | payloadType; // 第二个字节
  rtpPacket[2] = (sequenceNumber >> 8) & 0xff; // 第三和第四个字节
  rtpPacket[3] = sequenceNumber & 0xff;
  rtpPacket[4] = (timestamp >> 24) & 0xff; // 第五到第八个字节
  rtpPacket[5] = (timestamp >> 16) & 0xff;
  rtpPacket[6] = (timestamp >> 8) & 0xff;
  rtpPacket[7] = timestamp & 0xff;

  rtpPacket[8] = (ssrc >> 24) & 0xff; // 第九到第十二个字节
  rtpPacket[9] = (ssrc >> 16) & 0xff;
  rtpPacket[10] = (ssrc >> 8) & 0xff;
  rtpPacket[11] = ssrc & 0xff;

  return rtpPacket;
};
