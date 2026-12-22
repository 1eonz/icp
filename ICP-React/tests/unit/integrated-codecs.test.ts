/**
 * 对照工程内的旧处理器验证音频逐样本等价；在受控时钟和合成媒体下核对新的编码、解码所有权。
 * 只加载已登记的工程源码。旧源码仅抽取音频线程类，不加载页面、网络、设备或外部运行时。
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, test, vi } from 'vitest';
import { PreviewAccess } from '@/sdk/noplugin/lifecycle/preview-access';
import { library, manifestPath, readSource, versionRoot, type Snapshot } from '../../build/integrated/sources';

/** 构建时此文件由 Vite 原文内联。单元测试直接执行相同的处理器注册代码。 */
const worklet = readFileSync('src/sdk/noplugin/player/capture/pcm-worklet.js', 'utf8');
const manifest: Snapshot = JSON.parse(readFileSync(manifestPath, 'utf8'));
const original = readSource(versionRoot(manifest.revision), library + 'player/audio-recorder.js').toString('utf8');
const baseline = original.split('const PCM_CAPTURE_PROCESSOR_SRC = `')[1]?.split('`;')[0];
if (!baseline) throw new Error('请复核录音基线处理器的来源');

/** 只模拟工作线程唯一的端口。每次 send 按真实转移规则读取并立即分离发送者持有的缓冲区。 */
function sampleAudio(source: string, sampleRate: number, enableCompressor: boolean, fixedBlock = false) {
  const output = [] as Buffer[];
  const port = {
    onmessage: undefined as unknown as (message: { data: object }) => void,
    postMessage(bytes: ArrayBuffer) {
      output.push(Buffer.from(structuredClone(bytes, { transfer: [bytes] })));
    },
  };
  let processor!: { process: (input: Float32Array[][]) => boolean };
  runInNewContext(source, {
    sampleRate,
    AudioWorkletProcessor: class {
      port = port;
    },
    registerProcessor(name: string, Processor: new (options: object) => typeof processor) {
      if (name !== 'pcm-capture-processor') throw new Error('采样处理器名称发生变化');
      processor = new Processor({ processorOptions: { targetSampleRate: 8000, enableCompressor } });
    },
  });
  // 加入非整数采样比、变长渲染块、溢出削波和跨块按键音，核对块边界、顺序和每个采样值。
  for (let i = 0; i < 330; i++) {
    const input = Float32Array.from(
      { length: !fixedBlock && i === 91 ? 512 : 128 },
      (_, j) => 1.08 * Math.sin((i * 128 + j) / 17),
    );
    if (i === 4) port.onmessage({ data: { type: 'dtmf', low: 697, high: 1209 } });
    if (!processor.process([[input]])) throw new Error('意外结束采样');
  }
  return output;
}

for (const rate of [8000, 44100, 48000]) {
  test.each([true, false])('采样率 ' + rate + ' Hz 与原录音逐样本相同，压缩开关 %s', (compressor) => {
    const expected = sampleAudio(baseline!, rate, compressor);
    const actual = sampleAudio(worklet, rate, compressor);
    expect(actual.length).toBeGreaterThan(10);
    expect(actual.length).toBe(expected.length);
    expect(actual.every((bytes, index) => bytes.equals(expected[index]!))).toBe(true);
  });
}

/**
 * 只演算采样点个数。主线程回退逐块向下取整，音频线程保留未消费的整数点数，两者不会有相同的长期误差。
 * 先用前 330 次固定输入与真实处理器对齐，再投影一小时完整块，不为每个周期保存波形。正值表示输出时长更长，
 * 负值表示更短。末尾仍在工作区的点从已消费时长扣除，避免把正常凑块的等待算成时钟误差。
 */
function captureSeconds(rate: number, workletPath: boolean) {
  const length = workletPath ? 128 : 4096;
  const blocks = Math.floor((rate * 3600) / length);
  const ratio = rate / 8000;
  const batch = Math.max(128, Math.floor(ratio * 320));
  const first: number[] = [];
  let pending = 0;
  let received = 0;
  for (let i = 0; i < blocks; i++) {
    pending += length;
    if (workletPath && ratio !== 1 && pending < batch) continue;
    const frames = Math.floor(pending / ratio);
    if (i < 330) first.push(frames);
    received += frames;
    pending = workletPath ? pending - Math.floor(frames * ratio) : 0;
  }
  const deltaSeconds = received / 8000 - (blocks * length - pending) / rate;
  return { first, deltaSeconds };
}

test.each([
  [8000, 0, 0],
  [44100, -0.186764, 0.966794],
  [48000, -3.515583, 0],
])('固定输入 %i Hz 的两条采集路径分别核对一小时理论时长差', (rate, mainSeconds, workletSeconds) => {
  const measured = sampleAudio(worklet, rate, false, true).map((bytes) => bytes.length / 2);
  const projected = captureSeconds(rate, true);
  expect(measured).toEqual(projected.first);
  expect(projected.deltaSeconds).toBeCloseTo(workletSeconds, 5);
  // 主线程实际 4096 点的逐包字节另在 integrated-pcm-samples 中与旧实现核对。
  expect(captureSeconds(rate, false).deltaSeconds).toBeCloseTo(mainSeconds, 5);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface Decoder {
  decoder: VideoDecoder | null;
  readyFlag: boolean;
  init(pt: number, system: string, output: (frame: VideoFrame) => void): Promise<boolean>;
  getDecodeQueueSize(): number;
  handleDecoderError(error: Error): Promise<void>;
  close(): Promise<void>;
  isFrameValid(frame: VideoFrame): boolean;
}

/** 从实际交付的默认导出构造测试实例。替身保留每一只原生解码器的输出回调，允许主动制造关停后迟到。 */
async function nativeDecoder() {
  const supports = vi.fn(async () => ({ supported: true }));
  const outputs: VideoDecoderInit[] = [];
  const close = vi.fn();
  class Native {
    static isConfigSupported = supports;
    state = 'unconfigured';
    constructor(init: VideoDecoderInit) {
      outputs.push(init);
    }
    configure() {
      this.state = 'configured';
    }
    close() {
      close();
      this.state = 'closed';
    }
    flush() {
      throw new Error('停流时不能等待卡住的 flush');
    }
  }
  vi.stubGlobal('VideoDecoder', Native);
  const modulePath = '../../src/sdk/noplugin/decoder/webcodecs.js';
  const { default: Adapter } = (await import(modulePath)) as { default: new (params: object) => Decoder };
  const status = vi.fn();
  const adapter = new Adapter({ onStatusChange: status, onDecodeError: vi.fn() });
  return { adapter, supports, outputs, close, status };
}

test('能力探测待返回即挂断，旧成功结果不会再创建原生解码器或发失败事件', async () => {
  const { adapter, outputs, status } = await nativeDecoder();
  const pending = adapter.init(102, 'window', vi.fn());
  await adapter.close();
  expect(await pending).toBe(false);
  expect(outputs.length).toBe(0);
  expect(status).not.toHaveBeenCalled();
});

test('原生错误恢复期间挂断，迟到的一帧仅归还，重开后旧回调不能占用新解码器', async () => {
  const { adapter, outputs, status, close } = await nativeDecoder();
  const display = vi.fn();
  await adapter.init(102, 'window', display);
  adapter.decoder!.close();
  const recovery = adapter.handleDecoderError(new Error('测试浏览器关闭'));
  await adapter.close();
  await recovery;
  expect(outputs.length).toBe(1);
  await adapter.init(104, 'window', display);
  const frame = { close: vi.fn(), codedWidth: 640, codedHeight: 360 } as unknown as VideoFrame;
  expect(adapter.isFrameValid(frame)).toBe(true);
  outputs[0]!.output(frame);
  expect(frame.close).toHaveBeenCalledOnce();
  expect(display).not.toHaveBeenCalled();
  expect(status).not.toHaveBeenCalled();
  await adapter.close();
  await adapter.close();
  expect(close).toHaveBeenCalledTimes(2);
  expect(adapter.decoder).toBeNull();
});

test.each([true, false])('浏览器关闭后的重建结果为 %s，等待期间暂停喂帧，只有成功一代恢复就绪', async (supported) => {
  const { adapter, status, supports } = await nativeDecoder();
  await adapter.init(102, 'window', vi.fn());
  adapter.readyFlag = true;
  adapter.decoder!.close();
  supports.mockResolvedValue({ supported });
  const rebuild = adapter.handleDecoderError(new Error('模拟原生解码器关闭'));
  expect(adapter.readyFlag).toBe(false);
  expect(adapter.getDecodeQueueSize()).toBe(0);
  await rebuild;
  expect(adapter.readyFlag).toBe(supported);
  expect(status).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ status: supported ? 'recovered' : 'failed' }),
  );
  await adapter.close();
  expect(adapter.readyFlag).toBe(false);
});

test('调试与视频透传各只转移当前帧，原堆可继续读写，旧字段和有符号类型不变', () => {
  const input = new Int8Array(65536);
  // 参数集与独立图像同一访问单元。只有参数集的情况另测不送预览。
  input.set([0, 0, 0, 1, 103, -3, 12, 108, 0, 0, 1, 101, 42], 330);
  const messages: { type: number; data?: Int8Array; videodata?: Int8Array; cid?: number; format?: string }[] = [];
  const decode = vi.fn();
  const scope = {
    performance,
    console,
    Uint8Array,
    Int8Array,
    ArrayBuffer,
    icpDecoderLifecycle: { PreviewAccess },
    PROMISE_KEY_FRAME_TYPE_H264: 7,
    PROMISE_KEY_FRAME_TYPE_H265: 64,
    g_firstDemuxMs: 0,
    g_lastDemuxMs: 0,
    g_beforeDecodeTimestamp: 0,
    g_videoPtType: 102,
    g_firstKeyFrameFedMs: 0,
    g_waitKeyFrame: false,
    g_realtimeDropping: false,
    REALTIME_DROP_QUEUE_FRAMES: 20,
    bDebugFlag: true,
    wasmInstance: { HEAP8: input },
    g_getMediaDataJson: { dataType: '2', cid: 9 },
    mspPlayConfig: { videoFormat: 102 },
    webVideoCodecsDecoder: { readyFlag: true, getDecodeQueueSize: () => 0, decode },
    ACTION_MSG_TYPE: { DATA_TYPE: { H264_H265_DATA: 1, CALLBACK_VIDEO_STREAM_DATA: 2 } },
    self: {
      postMessage(data: object, transfer: ArrayBuffer[]) {
        messages.push(structuredClone(data, { transfer }) as (typeof messages)[number]);
      },
    },
  };
  const code = readFileSync('src/sdk/noplugin/decoder/demux.js', 'utf8');
  runInNewContext(code + '\nhandleDemuxData(330,13,7,66000);', scope);
  expect(decode).toHaveBeenCalledOnce();
  expect(messages).toHaveLength(2);
  expect(messages[1]).toMatchObject({ cid: 9, format: 'H264' });
  input.fill(0);
  for (const frame of [messages[0]!.videodata!, messages[1]!.data!]) {
    expect(frame).toBeInstanceOf(Int8Array);
    expect(frame.buffer.byteLength).toBe(13);
    expect([...frame]).toEqual([0, 0, 0, 1, 103, -3, 12, 108, 0, 0, 1, 101, 42]);
  }
  expect(input.buffer.byteLength).toBe(65536);
});

test('硬编码上行保留三四字节边界、FU-A 分片、帧尾标志和时标，旧设备失效后不再送包', async () => {
  const modulePath = '../../src/sdk/noplugin/player/capture/video-output.js';
  const { installVideoOutputs } = await import(modulePath);
  const packets: Uint8Array[] = [];
  const capture = {
    ssrcVideo: 0xabcdef01,
    onData: (bytes: ArrayBuffer) => packets.push(new Uint8Array(bytes)),
    outputHardEncodeVideoStream: null as unknown as WritableStream,
  };
  const gate = { enabled: true };
  installVideoOutputs(capture, gate);
  const writer = capture.outputHardEncodeVideoStream.getWriter();
  const frame = new Uint8Array([0, 0, 0, 1, 103, 3, 6, 0, 0, 1, 101, ...Array(1400).fill(3), 0, 0, 1, 9, 240]);
  const chunk = { byteLength: frame.byteLength, copyTo: (to: Uint8Array) => to.set(frame) };
  await writer.write(chunk);
  await writer.write(chunk);
  gate.enabled = false;
  await writer.write(chunk);
  await writer.close();
  expect(packets.map((item) => item.length)).toEqual([15, 1400, 28, 15, 1400, 28]);
  for (const [i, packet] of packets.entries()) {
    const header = new DataView(packet.buffer);
    expect(packet[0]).toBe(128);
    expect(packet[1]).toBe(i % 3 === 2 ? 230 : 102);
    expect(header.getUint16(2)).toBe(i);
    expect(header.getUint32(4)).toBe(i < 3 ? 3000 : 6000);
    expect(header.getUint32(8)).toBe(0xabcdef01);
  }
  expect([...packets[1]!.slice(12, 14)]).toEqual([124, 133]);
  expect([...packets[2]!.slice(12, 14)]).toEqual([124, 69]);
});
