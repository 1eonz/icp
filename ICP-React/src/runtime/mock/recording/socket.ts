/**
 * 仅在组合预览的 sdk/recording 路径编译为经典 Worker。
 * 在加载已核验的 RTP 脚本前替换本线程的套接字，保留真实首包、队列、端口和停止过程。
 * 不修改页面 Worker 构造器，不能从 URL、消息或 SDK 配置恢复真实网络连接。
 */
import { replayPackets } from './clock';

const scope = self as unknown as {
  WebSocket: typeof LocalSocket;
  MozWebSocket?: typeof LocalSocket;
  importScripts: (url: string) => void;
};
// 同一只经典 Worker 只有一个活动的本地套接字，异步读取需用实例身份判定归属。
const owner: { current?: LocalSocket } = {};

/** 只满足 transport.js 的本地回调，所有上行首包在此消费。每个线程只建立当前一路。 */
class LocalSocket {
  onopen?: () => void;
  onmessage?: (event: { data: ArrayBuffer }) => void;
  onclose?: (event: { code: number; type: string }) => void;
  port?: MessagePort;
  playback?: ReturnType<typeof replayPackets>;

  constructor() {
    owner.current = this;
    setTimeout(() => {
      if (owner.current === this) this.onopen?.();
    }, 0);
  }

  /** 无上行服务。原接收器仍按握手顺序发送首包，不打印或转发其内容。 */
  send() {}

  /** 在媒体连接关闭时同步失效。文件读取完成晚于停止时不能复活旧播放。 */
  close() {
    if (owner.current !== this) return;
    owner.current = undefined;
    this.playback?.stop();
    this.playback = undefined;
    this.port?.close();
    this.onclose?.({ code: 1000, type: 'close' });
  }

  /** 诊断与暂停控制共用一次性私有端口，不占用 SDK 本身的媒体端口或动作编号。 */
  start(body: Blob, port: MessagePort) {
    this.port = port;
    body
      .arrayBuffer()
      .then((bytes) => {
        if (owner.current !== this) return;
        this.playback = replayPackets(
          bytes,
          (data) => this.onmessage?.({ data }),
          (status) => port.postMessage(status),
        );
        port.onmessage = (event) => this.playback?.pause(event.data === 'pause');
      })
      .catch(() => {
        if (owner.current === this) port.postMessage({ failed: true });
      });
  }
}

scope.WebSocket = LocalSocket;
scope.MozWebSocket = LocalSocket;
// 本地消息在独立监听器中消费；初始化、WebSocket 及停止等原消息连同转移列表原封不动交给 SDK。
self.addEventListener('message', (event) => {
  if (!(event.data?.recordingBody instanceof Blob)) return;
  event.stopImmediatePropagation();
  const port = event.ports[0];
  if (!port) return;
  if (!owner.current || owner.current.port) {
    port.postMessage({ failed: true });
    port.close();
    return;
  }
  owner.current.start(event.data.recordingBody, port);
});
scope.importScripts('./rtp.original.js');
