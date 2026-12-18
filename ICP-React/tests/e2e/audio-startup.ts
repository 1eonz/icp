/**
 * 浏览器内复核首次下行和同一通话降级换解码器。保留原类型编号，只通过专用批次标识同步测量。
 * 每个 G.711 包分别验证解码值，AMR-NB 核对原包序和非静音输出。报告只含计数、合成序号和相对时间。
 */
import type { mediaMessages } from '../../src/sdk/protocol/media-messages';

interface StartupOptions {
  base: string;
  messages: typeof mediaMessages.DATA_TYPE;
  payload: 0 | 8 | 114;
}

interface AmrHost extends Window {
  AMREncoder: new (options: { mode: number; dtx: boolean }) => {
    init: () => void;
    process: (samples: Int16Array) => Uint8Array;
    close: () => void;
  };
}

interface Boundary {
  phase: string;
  queued: number;
  forwarded: number;
  sequences: number[];
  initialized: boolean;
  output: number;
  atMs: number;
}

/** 两次初始化共用一个 RTP Worker 和同一 cid，每一代更换解码器与端口。没有使用真实账户或网关。 */
export async function exerciseStartup({ base, messages, payload }: StartupOptions) {
  /**
   * 以现有 AMR-NB 编码器生成 8 kHz 单声道合成音。模式 7 每帧 20 ms，含帧头 32 字节。
   * 旧库输出容量按每帧 31 字节估算，额外提供一帧输入作余量。只切取实际完整的前 12 帧。
   */
  function makeAmr(count: number, frequencyHz: number) {
    const host = window as unknown as AmrHost;
    // 原合并对象的 close 会访问缺失的 decoder.close。这里只创建需要的编码器，避免额外解码状态与错误回收路径。
    const encoder = new host.AMREncoder({ mode: 7, dtx: false });
    encoder.init();
    try {
      const samples = Int16Array.from({ length: (count + 1) * 160 }, (_, i) =>
        Math.round(Math.sin((2 * Math.PI * frequencyHz * i) / 8000) * 6000),
      );
      const output = encoder.process(samples);
      if (String.fromCharCode(...output.subarray(0, 6)) !== '#!AMR\n') throw new Error('缺少 AMR 文件头');
      return Array.from({ length: count }, (_, index) => {
        const frame = output.slice(6 + index * 32, 6 + (index + 1) * 32);
        if (frame.byteLength !== 32 || frame[0] !== 0x3c) throw new Error('AMR-NB 模式或帧长不符');
        return frame;
      });
    } finally {
      encoder.close();
    }
  }
  const cid = 700001;
  const rtp = new Worker(new URL('rtp.handle.worker.js', base));
  const rounds = [];
  let failure = '';
  rtp.onerror = () => {
    failure = '本地 RTP 线程异常';
  };
  try {
    for (let generation = 0; generation < 2; generation++) {
      const initial = 10;
      const count = initial + 2;
      const amr = payload === 114 ? makeAmr(count, generation ? 660 : 440) : undefined;
      const decoder = new Worker(new URL('video.play.worker.js', base), { type: 'module' });
      const pipe = new MessageChannel();
      const boundaries: Boundary[] = [];
      const order: number[] = [];
      const start = performance.now();
      let invalid = 0;
      let output = 0;
      let peak = 0;
      // 每代占用不同的低幅值区间。PCMU 用 0xfe 开始的递减码字，PCMA 先反转 A 律的交替位。
      const offset = generation * count;
      function code(index: number) {
        return payload === 0 ? 0xfe - index : 0xd5 ^ index;
      }
      /** 计算预期线性 PCM 幅值。按本测试的正半轴展开指数，不依赖待测解码器反推期望值。 */
      function expected(index: number) {
        if (payload === 0) {
          const magnitude = index + 1;
          return (((magnitude & 15) * 8 + 132) << (magnitude >> 4)) - 132;
        }
        return (index & 15) * 16 + 8 + (index >= 16 ? 256 : 0);
      }
      const amplitudes = Array.from({ length: count }, (_, i) => expected(offset + i));
      decoder.onerror = () => {
        failure = '本地解码线程异常';
      };
      decoder.onmessage = ({ data }) => {
        if (data.icpBatch) {
          boundaries.push({
            phase: data.icpBatch,
            queued: data.queued,
            forwarded: data.forwarded,
            sequences: data.sequences,
            initialized: data.initialized,
            output,
            atMs: performance.now() - start,
          });
          return;
        }
        if (data.type !== messages.AUDIO_DATA) return;
        if (
          data.cid !== cid ||
          data.pts !== cid ||
          data.format !== 'PCM' ||
          data.size !== 320 ||
          !(data.start instanceof Uint8Array) ||
          data.start.byteLength !== 320
        ) {
          invalid++;
          return;
        }
        const samples = new DataView(data.start.buffer, data.start.byteOffset, data.size);
        output++;
        if (amr) {
          // 不回传录音或 PCM，只检查有符号幅值是否包含非静音。包顺序由解码通道入口另外核对。
          for (let i = 0; i < 320; i += 2) peak = Math.max(peak, Math.abs(samples.getInt16(i, true)));
          return;
        }
        const index = amplitudes.indexOf(samples.getInt16(0, true));
        order.push(index);
        for (let i = 0; i < 320; i += 2) if (samples.getInt16(i, true) !== amplitudes[index]) invalid++;
      };
      /** 合成 12 字节固定头、每包 160 采样即 20 ms。只向本地壳发送，不必创建浏览器播放设备。 */
      function send(phase: string, first: number, size: number) {
        const packets = Array.from({ length: size }, (_, i) => {
          const number = offset + first + i;
          const bytes = new Uint8Array(amr ? 12 + 1 + 32 : 172);
          const view = new DataView(bytes.buffer);
          bytes[0] = 0x80;
          bytes[1] = payload;
          view.setUint16(2, number + 1);
          view.setUint32(4, 0x01020304 + number * 160);
          view.setUint32(8, 0x11223344);
          if (amr) {
            // AMR 采用整字节对齐模式，0xf0 表示不请求切换编码模式，后面紧跟一帧含目录字节的码流。
            bytes[12] = 0xf0;
            bytes.set(amr[first + i]!, 13);
          } else bytes.fill(code(number), 12);
          return bytes.buffer;
        });
        rtp.postMessage({ icpBatch: phase, packets }, packets);
      }
      /** 等待端口里的批次标记。此时已处理所有在它之前的 110，不依赖浏览器恰好在某时刻完成编译。 */
      async function reached(phase: string) {
        const deadline = performance.now() + 20000;
        while (!boundaries.some((item) => item.phase === phase)) {
          if (failure) throw new Error(failure);
          if (performance.now() > deadline) throw new Error('音频批次超时 ' + phase);
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
      }
      try {
        rtp.postMessage({ type: messages.INIT_MESSAGE_CHANNEL, port: pipe.port1 }, [pipe.port1]);
        decoder.postMessage({ type: messages.INIT_MESSAGE_CHANNEL, port: pipe.port2 }, [pipe.port2]);
        if (!generation)
          rtp.postMessage({
            type: messages.CREATE_WEBSOCKET_TO_BDC,
            websocketParam: { cid, wssUrl: 'wss://mock.invalid/', type: 'audioAndVideo', audioSsrc: 0x11223344 },
          });
        // 刻意先送完 200 ms 的包，再开始加载 WASM，确保两次启动都命中未就绪窗口。
        send('early', 0, initial);
        await reached('early');
        decoder.postMessage({ type: messages.PROVIDE_MEDIA_DATA_REQUEST, cid, switch: '1', dataType: '0' });
        decoder.postMessage({
          type: messages.INIT_WORKER_VIDEO_DECODER,
          cid,
          debug: false,
          mspPlayConfig: {
            decodeMode: 1,
            videoPtType: 102,
            systemType: 0,
            canvasWidth: 640,
            canvasHeight: 360,
            useWebcodecs: false,
          },
        });
        await reached('ready');
        send('next', initial, 2);
        await reached('next');
        rounds.push({ generation, boundaries, order, invalid, peak });
      } finally {
        decoder.terminate();
        pipe.port1.close();
        pipe.port2.close();
      }
    }
    return rounds;
  } finally {
    rtp.terminate();
  }
}
