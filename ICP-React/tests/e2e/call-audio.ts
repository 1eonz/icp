/**
 * 组合 SDK 的单路点呼、入会下行音频。只使用旧模拟器的 __mockFeed 入口投递合成 G.711 A 律包。
 * 保留原 RTP 线程、解码 Worker、页端消息与 MspPlayer。上级通知可以在本次同步回调里挂断本路。
 * 不保存媒体字节或调用真实设备，测试页持有的连接在读取完统计后由 dispose 摘除。
 */
import type { MediaWindow } from './call-probe';

interface AudioPlayer {
  volume: (value: number) => void;
  getVolume: () => number;
  handleAudioData: (start: Uint8Array, size: number, pts: number, source: number) => void;
  pcmPlayer: { audioCtx: AudioContext; feed: (data: Int16Array) => void };
}
/** 仅观察本测试页从 SDK 借取的当前连接，下行计时也使用相同的原生设备与播放器。 */
export interface CallLink {
  cid: number;
  rtpHandleWorker: Worker | null;
  videoPlayers: AudioPlayer[];
}
interface AudioNotice {
  eventName: string;
  rsp: string;
  value: { format: string; cid: number; data: Uint8Array };
}
/** 本地打包链的 SDK 入口。真实账号、连接、设备和上级登录均不在本机样例中。 */
export type AudioCallHost = MediaWindow & {
  cloudICP: {
    dispatch: {
      noplugin: {
        buildWebsocketCon: (options: { audio_ssrc: number }, ...args: unknown[]) => CallLink;
        setMediaMode: (options: { value: { cid: number; type: string; switch: string } }) => void;
      };
      event: { EVENT_LIST: { MSPNotify: { onMediaNotify: (notice: AudioNotice) => void } } };
    };
  };
};

/**
 * 每次启动前记录 buildWebsocketCon 返回的本条连接，不改变建链参数。首帧后再开启透传，
 * 按两次真实解码的通知顺序来区分正常播放、通知内同步挂断及错发到下代的迟到包。
 */
export function watchCallAudio(closeInNotice: boolean) {
  const host = window as unknown as AudioCallHost;
  const { noplugin, event } = host.cloudICP.dispatch;
  const target = event.EVENT_LIST.MSPNotify;
  const onMediaNotify = target.onMediaNotify;
  const build = noplugin.buildWebsocketCon;
  let link: CallLink | undefined;
  let ssrc = 0;
  let invalid = 0;
  let notices = 0;
  let inputs = 0;
  let feeds = 0;
  const order: string[] = [];
  noplugin.buildWebsocketCon = new Proxy(build, {
    apply(original, receiver, args) {
      const value = Reflect.apply(original, receiver, args) as CallLink;
      ssrc = args[0].audio_ssrc;
      link = value;
      return value;
    },
  });
  // 一包 160 点，全为 +8 或 -8，按序交替。上级取得独立副本，故意清零仍不能改写本路播放数据。
  target.onMediaNotify = ({ eventName, rsp, value }) => {
    const expected = notices % 2 ? -8 : 8;
    notices++;
    order.push('通知');
    if (eventName !== 'onMediaNotify' || rsp !== '0' || value.cid !== link?.cid || value.format !== 'PCM') invalid++;
    const samples = new Int16Array(value.data.buffer, value.data.byteOffset, value.data.byteLength / 2);
    if (samples.length !== 160 || !samples.every((value) => value === expected)) invalid++;
    value.data.fill(0);
    if (closeInNotice) {
      host.closeCall();
      order.push('挂断返回');
    }
  };
  return {
    /** 用真实播放器音量入口静音，只旁观两个播放入口。上级透传在调用它们之前发生。 */
    enable() {
      const player = link?.videoPlayers[0];
      if (!link || !player) throw new Error('音视频通话尚未建立');
      player.volume(0);
      if (player.getVolume() !== 0) throw new Error('测试通话未能静音');
      const handle = player.handleAudioData.bind(player);
      player.handleAudioData = (...args) => {
        inputs++;
        order.push('交给播放器');
        if (inputs !== notices || args[1] !== 320 || args[2] !== link?.cid || args[3] !== 1) invalid++;
        handle(...args);
      };
      const feed = player.pcmPlayer.feed.bind(player.pcmPlayer);
      player.pcmPlayer.feed = (data) => {
        const expected = feeds % 2 ? -8 : 8;
        feeds++;
        order.push('播放入队');
        if (feeds !== inputs || data.length !== 160 || !data.every((value) => value === expected)) invalid++;
        feed(data);
      };
      noplugin.setMediaMode({ value: { cid: link.cid, type: '0', switch: '1' } });
      return link.cid;
    },
    /** 送 4 个连续的 20 ms 包。首包挂断组在后续包可能已经由 Worker 排入页面时停止，不重试。 */
    send() {
      if (!link?.rtpHandleWorker) throw new Error('未获取合成下行的 RTP 线程');
      const packets = Array.from({ length: 4 }, (_, index) => {
        const packet = new Uint8Array(172);
        const header = new DataView(packet.buffer);
        packet.set([128, 8]);
        header.setUint16(2, index + 1);
        header.setUint32(4, 12000 + index * 160);
        header.setUint32(8, ssrc);
        packet.fill(index % 2 ? 0x55 : 0xd5, 12);
        return packet.buffer;
      });
      link.rtpHandleWorker.postMessage({ __mockFeed: true, packets });
    },
    /** 只返回顺序和计数，打印或存档时不包含 PCM、会话、地址和用户信息。 */
    read: () => ({ notices, inputs, feeds, invalid, order }),
    /** 页面复用同一个号码。恢复原建链和通知入口，避免上一次跟踪逻辑继续包装下一代。 */
    dispose() {
      noplugin.buildWebsocketCon = build;
      target.onMediaNotify = onMediaNotify;
      link = undefined;
    },
  };
}
