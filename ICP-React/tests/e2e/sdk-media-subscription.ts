/**
 * 独立多窗口宿主的语音透传。复用真实 register、1006/1011、页端 WASM 和播放器。
 * 仅替代收包线程，用合成 PT 0 静音包模拟不同讲话人，既不申请麦克风也不打开媒体网络。
 */
interface VoiceHost {
  localDispatch: {
    event: {
      register(input: {
        eventType: string;
        eventName: string;
        callback: (event: {
          eventName: string;
          rsp: string;
          value: { cid: string; format: string; data: Uint8Array };
        }) => void;
      }): void;
    };
    noplugin: {
      hanndleData_1006: unknown;
      hanndleData_1011(input: object): Promise<void>;
      buildWebsocketCon(
        input: object,
        type: string,
        create: unknown,
      ): {
        rtpHandleWorker: {
          onmessage(message: { data: object }): Promise<void>;
          retired: number;
        };
        MspPlayer: {
          getWasmLoadingStatus(): boolean;
          volume(gain: number): Error | undefined;
          getVolume(): number | Error;
        };
      };
      setMediaMode(input: object): void;
      closeMspPlayerAndDom(cid: string): void;
    };
  };
}

/** 逐次核对 20 毫秒 PCMU 到 320 字节 PCM 的连续交付、重注册、换人和关闭，只把无媒体内容的统计交回测试。 */
export async function exerciseVoiceSubscription() {
  const { event, noplugin } = (window as unknown as VoiceHost).localDispatch;
  const cid = '0016';
  const counts = [0, 0];
  let invalid = 0;
  const group = {
    cid,
    rsp: 1006,
    user: 'local',
    speaker: 'remote',
    audio: '0',
    audio_ssrc: 111,
    grpid: 'local-group',
    audioVolume: 0,
    server: '127.0.0.1,8443',
  };
  const original = window.Worker;
  class LocalReceiver {
    retired = 0;
    /** 保留页端的 101 专用确认端口。其它发往网络的合成命令只留在当前页面。 */
    postMessage(message: { type: number }, ports?: MessagePort[]) {
      if (message.type !== 101) return;
      ports?.[0]?.postMessage(true);
      ports?.[0]?.close();
    }
    terminate() {
      this.retired++;
    }
  }
  /** 不读内部回调表，使用旧上级对外事件入口。静音的 μ 律字节 0xff 应逐样本解出零值。 */
  function subscribe(index: number) {
    event.register({
      eventType: 'MSPNotify',
      eventName: 'onMediaNotify',
      callback: ({ eventName, rsp, value }) => {
        counts[index] = counts[index]! + 1;
        if (
          eventName !== 'onMediaNotify' ||
          rsp !== '0' ||
          value.cid !== cid ||
          value.format !== 'PCM' ||
          !(value.data instanceof Uint8Array) ||
          value.data.byteLength !== 320 ||
          value.data.some((byte) => byte !== 0)
        )
          invalid++;
      },
    });
  }
  /** 只等浏览器真实加载与停止确认，超时让测试失败，不伪造 WASM 就绪。 */
  async function waitFor(ready: () => boolean) {
    const deadline = performance.now() + 5000;
    while (!ready()) {
      if (performance.now() >= deadline) throw new Error('本地语音播放器或线程未按期就绪');
      await new Promise((done) => setTimeout(done, 10));
    }
  }
  window.Worker = LocalReceiver as unknown as typeof Worker;
  try {
    subscribe(0);
    const link = noplugin.buildWebsocketCon(group, 'audio', noplugin.hanndleData_1006);
    const receiver = link.rtpHandleWorker;
    /** 仅以 125 消息交给本代语音播放器，包头按 8 kHz 单声道每包 160 个样本递增。 */
    function receive(seq: number) {
      const packet = new Uint8Array(172);
      const view = new DataView(packet.buffer);
      packet[0] = 128;
      view.setUint16(2, seq);
      view.setUint32(4, seq * 160);
      view.setUint32(8, 111);
      packet.fill(255, 12);
      return receiver.onmessage({ data: { type: 125, cid, data: packet.buffer } });
    }
    /** 每个新建播放器均确认零增益，提供输入前完成加载。 */
    async function ready() {
      await waitFor(() => !link.MspPlayer.getWasmLoadingStatus());
      if (link.MspPlayer.volume(0) || link.MspPlayer.getVolume() !== 0) throw new Error('播放器未静音');
    }
    await receiver.onmessage({ data: { type: 5, cid } });
    await ready();
    noplugin.setMediaMode({ value: { cid, type: '0', switch: '1' } });
    await receive(1);
    await receive(2);
    subscribe(1);
    await receive(3);
    await noplugin.hanndleData_1011({ ...group, rsp: 1011, speaker: 'other' });
    await ready();
    await receive(4);
    noplugin.setMediaMode({ value: { cid, type: '0', switch: '0' } });
    await receive(5);
    noplugin.closeMspPlayerAndDom(cid);
    await waitFor(() => receiver.retired > 0);
    return { counts, invalid, retired: receiver.retired };
  } finally {
    noplugin.closeMspPlayerAndDom(cid);
    window.Worker = original;
  }
}
