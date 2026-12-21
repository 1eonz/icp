/** 生成连接首包、摘取可克隆的连接事件并分派视频包。保留旧 RTP 字段、负载类型和发送顺序。 */
/** 只用于原线程本地日志，不参与媒体播放与超时计时。 */
const getCurrentDate = function () {
  var date = new Date();
  var year = date.getFullYear();
  var month = date.getMonth() + 1;
  month = month < 10 ? '0' + month : month;
  var day = date.getDate();
  day = day < 10 ? '0' + day : day;
  var hour = date.getHours();
  hour = hour < 10 ? '0' + hour : hour;
  var minute = date.getMinutes();
  minute = minute < 10 ? '0' + minute : minute;
  var second = date.getSeconds();
  second = second < 10 ? '0' + second : second;
  var msecond = date.getMilliseconds();
  msecond = msecond < 10 ? '0' + msecond : msecond;
  var current = year + '-' + month + '-' + day + ' ' + hour + ':' + minute + ':' + second + '.' + msecond;
  return current;
};

// 把原生事件拷贝成可克隆的纯对象（原生 Event 不可结构化克隆；展开运算符拿不到原型上的字段，需沿原型链逐个取值）
function eventToPlainData(event) {
  const data = {};
  for (let proto = event; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const key of Object.getOwnPropertyNames(proto)) {
      // target/currentTarget/srcElement 是 WebSocket 对象，方法是函数，都不可克隆；error 可能是任意对象。均跳过
      if (
        key === 'constructor' ||
        key === 'target' ||
        key === 'currentTarget' ||
        key === 'srcElement' ||
        key === 'error' ||
        key in data
      )
        continue;
      if (typeof event[key] === 'function') continue;
      data[key] = event[key];
    }
  }
  return data;
}

/** 生成媒体通道打开后的首包，保留原序列号、时间戳与同步源在网络序中的位置。 */
const createRtp = function (sequenceNumber, timestamp, ssrc) {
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
