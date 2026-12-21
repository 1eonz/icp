/**
 * 将旧录音器的真实 ScriptProcessor 回调作为对照，检查拆分后的主线程采样、按键音和量化。
 * 只替换浏览器的输入节点与音频时钟，两个版本都经过 open、start、处理回调、导出和关闭。
 * 旧代码仅在测试内加载，组合构建不能引用对照实现。
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, test, vi } from 'vitest';
import { library, manifestPath, readSource, versionRoot, type Snapshot } from '../../build/integrated/sources';
import { sha256, within } from '../../build/runtime';

interface Recorder {
  audioContext: { currentTime: number };
  scriptProcessor: { onaudioprocess: (event: object) => void };
  isDTMFActive: boolean;
  open(ready: () => void, failed: (reason: string) => void): Promise<void>;
  start(): void;
  lowfreq: number;
  highfreq: number;
  dtmfStartTime: number;
  send_dtmf(key: unknown): number;
  getRecordData(): Int16Array;
  close(): void;
}

interface AudioModule {
  AudioRecorder: new (config: object, compact?: boolean) => Recorder;
}

/** 从清单取出实际的对照文件，升级时复用同一入口。加载前逐字节核对，避免拿错源码还给出通过结论。 */
async function baseline() {
  const lock = JSON.parse(readFileSync(manifestPath, 'utf8')) as Snapshot;
  const item = lock.files.find((file) => file.path === library + 'player/audio-recorder.js');
  if (!item || item.role !== 'reference') throw new Error('缺少旧录音器源码对照');
  const root = versionRoot(lock.revision);
  const bytes = readSource(root, item.path);
  expect(sha256(bytes)).toBe(item.sha256);
  return (await import(pathToFileURL(within(root, item.path)).href)) as AudioModule;
}

/** 只让设备接受自己的默认频率。这样 44.1 kHz 会发生非整数插值，48 kHz 会保留原每批向下取整的行为。 */
function mockDevice(rate: number) {
  const link = { connect: (next: object) => next, disconnect() {} };
  class Device {
    constructor(settings: { sampleRate?: number }) {
      if (settings.sampleRate && settings.sampleRate !== rate) throw new Error('模拟设备要求使用默认采样率');
    }
    currentTime = 0;
    sampleRate = rate;
    destination = {};
    createMediaStreamSource = () => link;
    createGain = () => ({ ...link, gain: {} });
    createScriptProcessor = () => ({ ...link, onaudioprocess: null });
    createDynamicsCompressor = () => ({ ...link, threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} });
    close = () => Promise.resolve();
  }
  vi.stubGlobal('window', { AudioContext: Device });
}

/** 正负满幅、削波阈值、正负最弱量化单位和线性斜坡均为本地确定性数据。 */
function inputBlock() {
  const values = Float32Array.from({ length: 4096 }, (_, index) => ((index % 197) - 98) / 98);
  values.set([-1.25, -1, -0.81, -0.8, -1 / 32768, 0, 1 / 32767, 0.8, 0.81, 1, 1.25]);
  return values;
}

/** 采样后立即复制回调结果。返回声音字节、时长、音量和包序号，逐次比对，不能只对总长度。 */
async function record({ AudioRecorder }: AudioModule, compress: boolean, compact: boolean) {
  const packets: { samples: number; bytes: Buffer; level: number; duration: number; rate: number; index: number }[] =
    [];
  const recorder = new AudioRecorder(
    {
      audioSourceType: 'mic',
      sourceStream: {},
      enableCompressor: compress,
      onProcess([pcm]: [Int16Array], level: number, duration: number, rate: number, index: number) {
        packets.push({
          samples: pcm.length,
          bytes: Buffer.from(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)),
          level,
          duration,
          rate,
          index,
        });
      },
    },
    compact,
  );
  const original = inputBlock();
  function receive(seconds: number) {
    // 旧版会在同频混音时写入输入通道。每次单独提供副本，组合版还应保持借入通道不变。
    const input = original.slice();
    recorder.audioContext.currentTime = seconds;
    recorder.scriptProcessor.onaudioprocess({
      inputBuffer: { getChannelData: () => input, length: input.length },
      outputBuffer: { getChannelData: () => new Float32Array(input.length), length: input.length },
    });
    if (compact) expect(Buffer.from(input.buffer).equals(Buffer.from(original.buffer))).toBe(true);
  }
  try {
    const failure = vi.fn();
    await recorder.open(() => recorder.start(), failure);
    expect(failure).not.toHaveBeenCalled();
    receive(0);
    expect(recorder.send_dtmf('!')).toBe(0);
    expect(recorder.send_dtmf('?')).toBe(-1);
    expect(recorder.send_dtmf('5')).toBe(0);
    receive(0.125);
    expect(recorder.isDTMFActive).toBe(true);
    receive(0.5);
    expect(recorder.isDTMFActive).toBe(false);
    expect(recorder.send_dtmf('#')).toBe(0);
    receive(0.75);
    const saved = recorder.getRecordData();
    expect(packets).toHaveLength(4);
    expect(Buffer.from(saved.buffer).equals(Buffer.concat(packets.map((packet) => packet.bytes)))).toBe(true);
    return packets;
  } finally {
    recorder.close();
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/**
 * 对照旧录音器的实际按键处理。每次同时记下错误码、公开状态和工作线程消息，
 * 包括未开设备时仍应更新的频率以及忽略字符不能重置的上次起音时间。
 */
function keyTones({ AudioRecorder }: AudioModule, connected: boolean) {
  const output = vi.fn();
  const clock = { currentTime: 0 };
  const recorder = new AudioRecorder({});
  if (connected) {
    Object.assign(recorder, {
      audioContext: clock,
      usingWorklet: true,
      captureNode: { port: { postMessage: output } },
    });
  }
  const keys = [...'123A456B789C*0#D', ' ', '!', 'a', '', '12', '1 ', 1, 0, null, undefined, { toString: () => '3' }];
  return keys.map((key) => {
    clock.currentTime += 0.125;
    output.mockClear();
    const result = recorder.send_dtmf(key);
    return {
      result,
      frequencies: [recorder.lowfreq, recorder.highfreq],
      active: recorder.isDTMFActive,
      started: recorder.dtmfStartTime,
      messages: [...output.mock.calls],
    };
  });
}

test.each([false, true])('全部按键、忽略符和无效值与旧录音器逐次一致，设备已打开 %s', async (connected) => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const current = '../../src/sdk/noplugin/player/player/audio-recorder.js';
  const previous = keyTones(await baseline(), connected);
  const next = (await import(current)) as AudioModule;
  log.mockClear();
  expect(keyTones(next, connected)).toEqual(previous);
  expect(log).not.toHaveBeenCalled();
});

for (const rate of [8000, 44100, 48000]) {
  test.each([false, true])(
    '主线程 ' + rate + ' Hz 转 8 kHz 的采样和按键音与旧版一致，压缩开关 %s',
    async (compress) => {
      mockDevice(rate);
      vi.spyOn(console, 'log').mockImplementation(() => {});
      const current = '../../src/sdk/noplugin/player/player/audio-recorder.js';
      const previous = await record(await baseline(), compress, false);
      const samples = Math.floor(4096 / (rate / 8000));
      const packets = await record((await import(current)) as AudioModule, compress, true);
      for (const [index, packet] of packets.entries()) {
        const { bytes, ...metadata } = packet;
        const { bytes: before, ...legacy } = previous[index]!;
        expect(metadata).toMatchObject({ samples, rate: 8000, index });
        expect(metadata).toEqual(legacy);
        expect(bytes.equals(before)).toBe(true);
      }
    },
  );
}
