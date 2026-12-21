/**
 * 验证标准麦克风的长时间保存与外部接管。原声卡由可控音频节点代替，
 * 采样器的真实回调、样本数组、回调次序和同步导出保持不变。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { MicrophoneRecording } from '@/sdk/noplugin/lifecycle/recording';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('跨多个全零块和半个末块，正负一个量化单位也保留，展开后每包可独立转移', () => {
  const history = new MicrophoneRecording();
  expect(history.exportSamples()).toBeNull();
  const source = new Int16Array(160);
  const expected = new Int16Array(435 * 160);
  for (let index = 0; index < 435; index++) {
    source.fill(0);
    if (index === 99 || index === 399 || index === 434) {
      source[0] = -1;
      source[159] = 1;
    }
    expected.set(source, index * 160);
    expect(history.append(source)).toBe(index);
  }
  expect(history.append(source.subarray(0, 42))).toBe(-1);
  expect(history.samples).toBe(expected.length);
  source.fill(500);
  const copy = history.exportSamples()!;
  expect(Buffer.from(copy.buffer).equals(Buffer.from(expected.buffer))).toBe(true);
  copy.fill(-1);
  const packets = history.expand();
  expect(packets).toHaveLength(435);
  const block = packets[99]!;
  structuredClone(block, { transfer: [block.buffer] });
  expect(packets[98]!.byteLength).toBe(320);
  expect(packets[100]!.byteLength).toBe(320);
  expect(Buffer.from(history.exportSamples()!.buffer).equals(Buffer.from(expected.buffer))).toBe(true);
});

type OnProcess = (packets: Int16Array[], level: number, duration: number, rate: number, index: number) => void;
interface CaptureRecorder {
  start(): void;
  stop(): void;
  close(): void;
  open(ready: () => void, failed?: (reason: string) => void): Promise<void>;
  onProcess: OnProcess;
  getRecordData(): Int16Array | null;
  pcmBuffer: Int16Array[];
  captureNode: { port: { onmessage: (event: { data: ArrayBuffer }) => void } };
}

/** 让标准处理路径拿到真实的 20 ms 采样包，不访问麦克风或创建外部地址。 */
async function microphone() {
  const node = { gain: { value: 0 }, connect: (target: object) => target, disconnect: vi.fn() };
  class Device {
    sampleRate = 8000;
    audioWorklet = { addModule: async () => {} };
    createMediaStreamSource = () => node;
    createGain = () => node;
    close = vi.fn();
  }
  class Input {
    port = { onmessage: null, close: vi.fn() };
    disconnect = vi.fn();
  }
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('AudioWorkletNode', Input);
  vi.stubGlobal('window', { AudioContext: Device });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const modulePath = '../../src/sdk/noplugin/player/player/audio-recorder.js';
  const { AudioRecorder } = (await import(modulePath)) as {
    AudioRecorder: new (options: object, compact: boolean) => CaptureRecorder;
  };
  const call = vi.fn<OnProcess>();
  const recorder = new AudioRecorder(
    {
      onProcess: call,
      enableCompressor: false,
      audioSourceType: 'mic',
      sourceStream: {},
    },
    true,
  );
  await recorder.open(() => recorder.start());
  const receive = (value: number, size = 160) =>
    recorder.captureNode.port.onmessage({ data: new Int16Array(size).fill(value).buffer });
  return { recorder, call, receive };
}

test('工作线程追加与回调同步，重录、外部读取旧数组、原地清空和挂断后读取保持旧语义', async () => {
  const { recorder, call, receive } = await microphone();
  for (let i = 0; i < 233; i++) receive(i);
  const [packet, , duration, rate, index] = call.mock.calls.at(-1)!;
  expect([packet[0]![0], duration, rate, index]).toEqual([232, 4660, 8000, 232]);
  expect(recorder.getRecordData()!.length).toBe(233 * 160);
  expect(Object.getOwnPropertyDescriptor(recorder, 'pcmBuffer')?.get).toBeTypeOf('function');
  const old = recorder.pcmBuffer;
  expect(old).toHaveLength(233);
  old[0]![0] = 9;
  expect(recorder.getRecordData()![0]).toBe(9);
  old.length = 0;
  receive(8);
  expect(call.mock.calls.at(-1)![4]).toBe(0);
  expect(old[0]).toBe(call.mock.calls.at(-1)![0][0]);
  recorder.stop();
  recorder.start();
  expect(recorder.getRecordData()).toBeNull();
  receive(6);
  receive(7, 42);
  expect(old[0]![0]).toBe(8);
  recorder.close();
  expect(recorder.getRecordData()).toEqual(Int16Array.from([...Array(160).fill(6), ...Array(42).fill(7)]));
});

test('外部替换回调后可修改原数组，并可用新数组主动覆盖历史', async () => {
  const { recorder, receive } = await microphone();
  receive(1);
  const custom = vi.fn<OnProcess>((packets) => {
    packets[0]![0] = -2;
  });
  recorder.onProcess = custom;
  receive(2);
  expect(custom.mock.calls[0]![4]).toBe(1);
  expect(recorder.getRecordData()![160]).toBe(-2);
  expect(recorder.pcmBuffer[1]).toBe(custom.mock.calls[0]![0][0]);
  recorder.pcmBuffer = [new Int16Array([9])];
  recorder.close();
  expect(recorder.getRecordData()).toEqual(new Int16Array([9]));
});

test('采集节点创建后增益初始化失败，回退时关闭旧端口，迟到采样不能混进新录音', async () => {
  const port = { onmessage: null as null | ((event: { data: ArrayBuffer }) => void), close: vi.fn() };
  let late: typeof port.onmessage = null;
  const close = vi.fn();
  const link = { gain: { value: 0 }, connect: (target: object) => target, disconnect: vi.fn() };
  let created = 0;
  class Device {
    first = created++ === 0;
    sampleRate = 8000;
    audioWorklet = { addModule: async () => {} };
    createMediaStreamSource = () => link;
    createGain() {
      if (!this.first) return link;
      late = port.onmessage;
      throw new Error('模拟增益初始化失败');
    }
    createScriptProcessor = () => ({ disconnect: vi.fn(), connect: vi.fn() });
    close = close;
  }
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('window', { AudioContext: Device });
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = port;
      disconnect = vi.fn();
    },
  );
  const modulePath = '../../src/sdk/noplugin/player/player/audio-recorder.js';
  const { AudioRecorder } = (await import(modulePath)) as {
    AudioRecorder: new (options: object, compact: boolean) => CaptureRecorder;
  };
  const call = vi.fn<OnProcess>();
  const recorder = new AudioRecorder(
    { onProcess: call, enableCompressor: false, audioSourceType: 'mic', sourceStream: {} },
    true,
  );
  const start = vi.fn(() => recorder.start());
  await recorder.open(start);
  expect(start).toHaveBeenCalledOnce();
  expect(created).toBe(2);
  expect(close).toHaveBeenCalledOnce();
  expect(port.close).toHaveBeenCalledOnce();
  expect(port.onmessage).toBeNull();
  expect(late).toBeTypeOf('function');
  (late as typeof port.onmessage)!({ data: new Int16Array(160).fill(1).buffer });
  expect(call).not.toHaveBeenCalled();
  expect(recorder.getRecordData()).toBeNull();
  recorder.close();
  expect(close).toHaveBeenCalledTimes(2);
  expect(port.close).toHaveBeenCalledOnce();
});

/** 上层播放器把可缺省的字段逐个传入。只补未定义的节拍，不能吞掉调用方明确指定的值或结束回调。 */
test.each([
  { options: {}, delay: 20, realtime: true },
  { options: { flushTime: undefined }, delay: 20, realtime: true },
  { options: { flushTime: 20 }, delay: 20, realtime: true },
  { options: { flushTime: 0 }, delay: 0, realtime: false },
  { options: { flushTime: 30 }, delay: 30, realtime: false },
  { options: { flushTime: undefined, onended: () => {} }, delay: 20, realtime: false },
])('扬声器按实际刷新节拍选用播放调度器 $options', async ({ options, delay, realtime }) => {
  class Output {
    currentTime = 0;
    createGain = () => ({ gain: {}, connect: vi.fn(), disconnect: vi.fn() });
    createAnalyser = () => ({ disconnect: vi.fn() });
    close = vi.fn();
  }
  vi.stubGlobal('window', { AudioContext: Output });
  const modulePath = '../../src/sdk/noplugin/player/decoder/PCMPlayer.js';
  const { default: Player } = (await import(modulePath)) as {
    default: new (options: object) => { output?: object; destroy(): void };
  };
  // 直接核对传给宿主的毫秒数，真实浏览器会按自身规则合并或延迟过短的计时器。
  const schedule = vi.fn(() => 73);
  const cancel = vi.fn();
  vi.stubGlobal('setInterval', schedule);
  vi.stubGlobal('clearInterval', cancel);
  const player = new Player(options);
  try {
    expect(schedule).toHaveBeenCalledExactlyOnceWith(expect.any(Function), delay);
    expect(Boolean(player.output)).toBe(realtime);
  } finally {
    player.destroy();
  }
  expect(cancel).toHaveBeenCalledExactlyOnceWith(73);
});

interface Source {
  onended: null | ((event: object) => void);
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

test('自定义播放结束回调保留原节点和事件，提前挂断或设备拒绝排程均断开且不重复通知', async () => {
  vi.useFakeTimers();
  try {
    const sources: Source[] = [];
    const close = vi.fn();
    class Output {
      currentTime = 0;
      createGain = () => ({ gain: {}, connect: vi.fn(), disconnect: vi.fn() });
      createAnalyser = () => ({ disconnect: vi.fn() });
      createBuffer = () => ({ duration: 0.04, getChannelData: () => new Float32Array(320) });
      createBufferSource() {
        const source = { onended: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn() };
        sources.push(source);
        if (sources.length === 3)
          source.start.mockImplementation(() => {
            throw new Error('设备拒绝排程');
          });
        return source;
      }
      close = close;
    }
    vi.stubGlobal('window', { AudioContext: Output });
    const modulePath = '../../src/sdk/noplugin/player/decoder/PCMPlayer.js';
    const { default: Player } = (await import(modulePath)) as {
      default: new (options: object) => { feed(samples: Int16Array): void; flush(): void; destroy(): void };
    };
    const onended = vi.fn();
    const player = new Player({ onended });
    player.feed(new Int16Array(960));
    player.flush();
    const first = sources[0]!;
    const notify = first.onended!;
    const event = { kind: 'complete' };
    notify(event);
    notify(event);
    expect(onended).toHaveBeenCalledExactlyOnceWith(first, event);
    expect(first.disconnect).toHaveBeenCalledOnce();
    expect(first.stop).not.toHaveBeenCalled();
    player.flush();
    const late = sources[1]!.onended!;
    expect(() => player.flush()).toThrow('设备拒绝排程');
    player.destroy();
    player.destroy();
    late(event);
    expect(sources[1]!.stop).toHaveBeenCalledOnce();
    expect(sources[2]!.stop).not.toHaveBeenCalled();
    for (const source of sources) {
      expect(source.onended).toBeNull();
      expect(source.disconnect).toHaveBeenCalledOnce();
    }
    expect(close).toHaveBeenCalledOnce();
    expect(onended).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

// 160 是编码入口的固定帧长。浏览器音频线程通常交付 128、320 或约 325 个样本，主线程回退还会交付 682 等长度。
test.each([[128], [160], [320], [325, 326, 325], [682], [743], [4096], [128, 320, 4096, 682, 325]])(
  '录音按实际采集块跨两秒保存，外部接手时仍可逐包读写，初始长度 %d',
  async (...sizes: number[]) => {
    const { recorder, call, receive } = await microphone();
    const expected: number[] = [];
    let samples = 0;
    // 前两秒为严格的零，跨块后交替正负一个量化单位。保留原始包长以便在转移后核对相邻包。
    for (let index = 0; samples < 52000; index++) {
      const size = sizes[index % sizes.length]!;
      const value = samples < 16000 ? 0 : index % 2 ? 1 : -1;
      receive(value, size);
      expected.push(size);
      samples += size;
      const [packets, , duration, rate, id] = call.mock.calls[index]!;
      // 原接口先除采样率再乘千。4092 个样本在二进制浮点中会落在 511.5 ms 略下方，不能重排取整顺序。
      const expectedDuration = Math.round((samples / 8000) * 1000);
      expect([packets[0]!.length, duration, rate, id]).toEqual([size, expectedDuration, 8000, index]);
    }
    expect(Object.getOwnPropertyDescriptor(recorder, 'pcmBuffer')?.get).toBeTypeOf('function');
    const exported = recorder.getRecordData()!;
    expect(exported.length).toBe(samples);
    const expanded = recorder.pcmBuffer;
    expect(expanded.map((chunk) => chunk.length)).toEqual(expected);
    let offset = 0;
    for (const [index, packet] of expanded.entries()) {
      const raw = call.mock.calls[index]![0][0]!;
      expect(Buffer.from(packet.buffer).equals(Buffer.from(raw.buffer))).toBe(true);
      expect(Buffer.from(exported.buffer, offset * 2, packet.byteLength).equals(Buffer.from(raw.buffer))).toBe(true);
      offset += packet.length;
    }
    structuredClone(expanded[1], { transfer: [expanded[1]!.buffer] });
    expect(expanded[0]!.length).toBe(expected[0]);
    expect(expanded[2]!.length).toBe(expected[2]);
    recorder.close();
  },
);

/** 目标采样率与设备默认采样率都无法接入时，必须在错误回调前归还最后一个半成品上下文。 */
test.each(['source', 'processor', 'connect'])(
  '采样输入最终失败会释放未完成节点并保持原错误顺序 %s',
  async (failure) => {
    const order: string[] = [];
    const error = new Error('模拟设备不可用');
    const source = { disconnect: vi.fn(), connect: (to: object) => to };
    const gain = { gain: { value: 1 }, ...source };
    const processor = {
      onaudioprocess: null,
      disconnect: vi.fn(),
      connect: () => {
        throw error;
      },
    };
    class Device {
      sampleRate = 48000;
      createMediaStreamSource() {
        if (failure === 'source') throw error;
        return source;
      }
      createGain = () => gain;
      createScriptProcessor() {
        if (failure === 'processor') throw error;
        return processor;
      }
      close() {
        order.push('close');
      }
    }
    vi.stubGlobal('window', { AudioContext: Device });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const modulePath = '../../src/sdk/noplugin/player/player/audio-recorder.js';
    const { AudioRecorder } = (await import(modulePath)) as {
      AudioRecorder: new (options: object) => CaptureRecorder;
    };
    const recorder = new AudioRecorder({
      audioSourceType: 'mic',
      sourceStream: {},
      enableCompressor: false,
      onError: (received: Error) => {
        expect(received).toBe(error);
        order.push('onError');
      },
    });
    const ready = vi.fn();
    await recorder.open(ready, (reason) => order.push(reason));
    expect(ready).not.toHaveBeenCalled();
    expect(order).toEqual([...(failure === 'source' ? ['close'] : []), 'close', error.message, 'onError']);
    expect(processor.onaudioprocess).toBeNull();
    expect(processor.disconnect).toHaveBeenCalledTimes(failure === 'connect' ? 1 : 0);
    recorder.close();
    expect(order.at(-1)).toBe('onError');
  },
);

/** 旧处理器关闭失败不能阻塞后续 close，更不能把停止回调里打开的新对象清空。 */
test.each(['recorder', 'silentAudioRecorder'])('切换时仍释放原 %s 且保留同步重开的对象', async (key) => {
  const modulePath = '../../src/sdk/noplugin/player/capture/audio-input.js';
  const { releaseInputRecorder } = (await import(modulePath)) as {
    releaseInputRecorder: (owner: object, key: string, failed: (error: Error) => void) => void;
  };
  const next = { close: vi.fn(), stop: vi.fn() };
  const failure = new Error('旧录音器停止失败');
  const order: string[] = [];
  const owner: Record<string, object> = {};
  owner[key] = {
    stop() {
      order.push('stop');
      owner[key] = next;
      throw failure;
    },
    close() {
      order.push('close');
      throw new Error('关闭的次生错误');
    },
  };
  releaseInputRecorder(owner, key, (error) => {
    expect(error).toBe(failure);
    order.push('error');
  });
  expect(owner[key]).toBe(next);
  expect(order).toEqual(['stop', 'close', 'error']);
  expect(next.stop).not.toHaveBeenCalled();
  expect(next.close).not.toHaveBeenCalled();
});

/** 即使上次音频线程注册一直没有返回，重开也必须立即关掉旧上下文和旧模块地址，迟到的成功不能抢用新输入。 */
test('同一录音器等待 addModule 时重开，旧加载晚到无法重复通知或关闭新工作线程', async () => {
  const done: (() => void)[] = [];
  const close = vi.fn();
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  const available = vi.fn();
  const node = { gain: { value: 0 }, connect: (target: object) => target, disconnect: vi.fn() };
  class Device {
    sampleRate = 8000;
    audioWorklet = { addModule: () => new Promise<void>((resolve) => done.push(resolve)) };
    createMediaStreamSource = () => node;
    createGain = () => node;
    close = close;
  }
  class Input {
    port = { onmessage: null, close: vi.fn() };
    disconnect = vi.fn();
    constructor() {
      available();
    }
  }
  vi.stubGlobal('window', { AudioContext: Device });
  vi.stubGlobal('AudioWorkletNode', Input);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const modulePath = '../../src/sdk/noplugin/player/player/audio-recorder.js';
  const { AudioRecorder } = (await import(modulePath)) as {
    AudioRecorder: new (options: object) => CaptureRecorder;
  };
  const recorder = new AudioRecorder({ audioSourceType: 'mic', sourceStream: {}, enableCompressor: false });
  const oldReady = vi.fn();
  const newReady = vi.fn();
  const old = recorder.open(oldReady);
  const current = recorder.open(newReady);
  expect(done).toHaveLength(2);
  expect(close).toHaveBeenCalledOnce();
  expect(revoke).toHaveBeenCalledOnce();
  done[1]!();
  await current;
  const input = recorder.captureNode;
  done[0]!();
  await old;
  expect(revoke).toHaveBeenCalledTimes(2);
  expect(available).toHaveBeenCalledOnce();
  expect(oldReady).not.toHaveBeenCalled();
  expect(newReady).toHaveBeenCalledOnce();
  expect(recorder.captureNode).toBe(input);
  recorder.close();
  expect(close).toHaveBeenCalledTimes(2);
});
