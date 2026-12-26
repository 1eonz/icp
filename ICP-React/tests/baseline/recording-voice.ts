/**
 * 跨业务纯语音对照，只在隔离回放页执行。输入是校验线程已去头并替换同步源的包体。
 * 复用真实收包线程、本机套接字、125 路由和页端 WASM，不登录、不开麦、不把媒体传回 Node。
 */
interface VoicePlayer {
  volume(gain: number): Error | undefined;
  getVolume(): number | Error;
  getWasmLoadingStatus(): boolean;
}
interface VoiceLink {
  rtpHandleWorker: Worker;
  MspPlayer?: VoicePlayer;
  closedByRelease?: boolean;
}
interface VoiceDispatch {
  event: {
    EVENT_LIST: {
      MSPNotify: {
        onMediaNotify(event: {
          eventName: string;
          rsp: string;
          value: { cid: string; format: string; data: Uint8Array };
        }): void;
      };
    };
  };
  noplugin: {
    buildWebsocketCon(input: object, type: string, handler: unknown): VoiceLink;
    hanndleData_1006: unknown;
    hanndleData_1011(input: object): Promise<void>;
    hanndleData_2003_2007: unknown;
    stopCaptureByCid_wrequst(input: object): void;
    setMediaMode(input: object): void;
    closeMspPlayerAndDom(cid: string): void;
  };
}

/**
 * 仅观察开播时交给本机收包线程的第一份 recordingBody。先恢复原方法再转交原参数，不触碰文件选择和原始头。
 * 视频回放停止后才提取固定头的 PT 0。保留包序、8 kHz 时标和相对到达毫秒，不能用视频时标生成语音。
 */
export function observeVoiceTrack() {
  let body: Blob | undefined;
  const original = Worker.prototype.postMessage;
  // 两种 postMessage 重载都保留原参数数量、转移列表和 this，避免把调用方的 MessagePort 复制或丢弃。
  Worker.prototype.postMessage = new Proxy(original, {
    apply(target, receiver, args) {
      if (args[0]?.recordingBody instanceof Blob) {
        body = args[0].recordingBody;
        Worker.prototype.postMessage = original;
      }
      return Reflect.apply(target, receiver, args);
    },
  });
  return async (expected: { packets: number; ssrc: number }) => {
    if (!body) throw new Error('未取得已校验的录制包体');
    const source = new DataView(await body.arrayBuffer());
    body = undefined;
    // 每条记录由 12 字节本地记录头、12 字节 RTP 固定头和 160 个 PCMU 样本构成。
    const bytes = new Uint8Array(184 * expected.packets);
    let position = 0;
    for (let cursor = 0; cursor < source.byteLength;) {
      const length = source.getUint32(cursor, true);
      const start = cursor + 12;
      if ((source.getUint8(start + 1) & 127) === 0) {
        if (length !== 172 || source.getUint32(start + 8) !== expected.ssrc) throw new Error('本机混音轨不匹配');
        bytes.set(new Uint8Array(source.buffer, cursor, 184), position);
        position += 184;
      }
      cursor = start + length;
    }
    if (position !== bytes.byteLength) throw new Error('本机混音包数不匹配');
    return new Blob([bytes]);
  };
}

/**
 * 一次只打开一个合成通话。组呼中途让另一位远端讲话，点呼在握手期先停麦。
 * 在页端逐样本核对 16 位有符号 PCM，结束或失败都沿用原挂断并撤销测试订阅。
 */
export async function replayVoiceTrack(input: { track: Blob; rsp: number; ssrc: number; durationMs: number }) {
  const { track, rsp, ssrc, durationMs } = input;
  const bytes = new Uint8Array(await track.arrayBuffer());
  const packets = bytes.byteLength / 184;
  const { event, noplugin } = (window as unknown as { cloudICP: { dispatch: VoiceDispatch } }).cloudICP.dispatch;
  const events = event.EVENT_LIST.MSPNotify;
  const previous = events.onMediaNotify;
  const devices = navigator.mediaDevices;
  const getMedia = devices.getUserMedia;
  const group = rsp === 1006;
  const cid = '00' + rsp;
  const channel = new MessageChannel();
  const stats = { rsp, delivered: 0, invalid: 0, switched: 0, requests: 0, sent: 0 };
  let failed = false;
  let done = false;

  /** G.711 μ 律反码的高位为符号，中间三位为指数。展开四位尾数并扣除编码偏置，独立于两套 WASM。 */
  function decodeSample(encoded: number) {
    const code = encoded ^ 255;
    const magnitude = (((code & 15) * 8 + 132) << ((code >> 4) & 7)) - 132;
    return code & 128 ? -magnitude : magnitude;
  }

  /** 读回零增益后才允许该播放器处理真实混音。加载或换人失败时立即停止，不能沿用默认音量。 */
  function mute(player: VoicePlayer) {
    if (player.volume(0) || player.getVolume() !== 0) throw new Error('本机语音未静音');
  }

  const data = {
    rsp,
    cid,
    audio: '0',
    audio_ssrc: ssrc,
    audioVolume: 0,
    user: 'local',
    speaker: 'first',
    server: '127.0.0.1,8443',
  };
  try {
    // 即使停麦出现回归也不允许访问设备，出现一次请求即判失败。
    devices.getUserMedia = async () => {
      stats.requests++;
      throw new DOMException('禁止采集', 'NotAllowedError');
    };
    const handler = group ? noplugin.hanndleData_1006 : noplugin.hanndleData_2003_2007;
    const link = noplugin.buildWebsocketCon(data, 'audio', handler);
    if (!group) noplugin.stopCaptureByCid_wrequst({ value: cid });
    noplugin.setMediaMode({ value: { cid, type: '0', switch: '1' } });
    const openingDeadline = performance.now() + 10000;
    while (!link.MspPlayer || link.MspPlayer.getWasmLoadingStatus()) {
      if (link.closedByRelease || performance.now() >= openingDeadline) throw new Error('语音未就绪');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    mute(link.MspPlayer);
    events.onMediaNotify = ({ eventName, rsp: result, value }) => {
      const block = stats.delivered++;
      if (
        eventName !== 'onMediaNotify' ||
        result !== '0' ||
        value.cid !== cid ||
        value.format !== 'PCM' ||
        !(value.data instanceof Uint8Array) ||
        value.data.byteLength !== 320 ||
        block >= packets
      ) {
        stats.invalid++;
        return;
      }
      const pcm = new DataView(value.data.buffer, value.data.byteOffset, value.data.byteLength);
      for (let i = 0; i < 160; i++) {
        if (pcm.getInt16(2 * i, true) !== decodeSample(bytes[184 * block + 24 + i]!)) stats.invalid++;
      }
      // 当前原生回调栈退出后、下一条 125 消息到达前交接。远端换人不额外创建收包线程或重发订阅。
      if (group && stats.delivered === Math.floor(packets / 2)) {
        const previousPlayer = link.MspPlayer;
        queueMicrotask(() => {
          noplugin
            .hanndleData_1011({ ...data, rsp: 1011, speaker: 'second' })
            .then(() => {
              if (!link.MspPlayer || link.MspPlayer === previousPlayer) throw new Error('换权未交接');
              mute(link.MspPlayer);
              stats.switched++;
            })
            .catch(() => {
              failed = true;
              noplugin.closeMspPlayerAndDom(cid);
            });
        });
      }
    };
    // 线程上报与 125 走不同端口。两者都到齐后再停止，避免把最后一批在途包当作丢失。
    channel.port1.onmessage = ({ data }) => {
      if (data.failed) failed = true;
      if (data.done) {
        done = true;
        stats.sent = data.packets;
      }
    };
    const deadline = performance.now() + durationMs + 5000;
    link.rtpHandleWorker.postMessage({ recordingBody: track }, [channel.port2]);
    while ((!done || stats.delivered < packets) && !failed && !link.closedByRelease && performance.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 20));
    if (failed || link.closedByRelease) stats.invalid++;
    return stats;
  } finally {
    channel.port1.close();
    channel.port2.close();
    devices.getUserMedia = getMedia;
    events.onMediaNotify = previous;
    noplugin.closeMspPlayerAndDom(cid);
  }
}
