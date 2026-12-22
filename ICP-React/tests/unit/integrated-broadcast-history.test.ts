/**
 * 本机模拟广播图。使用真实录音器的 4096 样本回调，验证循环文件复用、单个样本差异、重开和外部接管。
 * 不访问网络、声卡或真实广播文件。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { BroadcastRecording } from '../../src/sdk/noplugin/lifecycle/recording';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** 把浏览器本应交付的 Int16 数据直接送进广播节点，保留事件目标检查。 */
function createAudioGraph() {
  const processor = { connect: vi.fn(), disconnect: vi.fn(), onaudioprocess: null as null | ((event: object) => void) };
  const source = { connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null };
  class Device {
    createBufferSource = () => source;
    createScriptProcessor = () => processor;
    close = vi.fn();
  }
  vi.stubGlobal('window', { AudioContext: Device });
  vi.useFakeTimers();
  const send = (pcm: Int16Array) =>
    processor.onaudioprocess!({ target: processor, inputBuffer: { getChannelData: () => pcm } });
  return { source, processor, send };
}

type Recorder = {
  pcmBuffer: Int16Array[];
  getRecordData(): Int16Array;
  open(): Promise<void>;
  processAndSendPcmFloat32(audio: object, bits: number): void;
  close(): void;
};

test.each(['file.wav', 'amr.base64'])(
  '内部 %s 广播按原包次序导出，关闭处理器后仍可取回，展开后可单独修改',
  async (audioSourceType) => {
    const { source, processor, send } = createAudioGraph();
    const path = '../../src/sdk/noplugin/player/player/audio-recorder.js';
    const { AudioRecorder } = (await import(path)) as {
      AudioRecorder: new (config: object, compact: boolean) => Recorder;
    };
    const onProcess = vi.fn();
    const recorder = new AudioRecorder({ audioSourceType, onProcess }, true);
    await recorder.open();
    recorder.processAndSendPcmFloat32({}, 16);
    const pcm = new Int16Array(4096).fill(1);
    send(pcm);
    send(pcm);
    pcm[1003] = -1;
    send(pcm);
    expect(onProcess.mock.calls.map((call) => call.slice(2))).toEqual([
      [512, 8000, 0],
      [1024, 8000, 1],
      [1536, 8000, 2],
    ]);
    recorder.close();
    expect(source.onended).toBeNull();
    expect(processor.onaudioprocess).toBeNull();
    expect(processor.disconnect).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    expect(Object.getOwnPropertyDescriptor(recorder, 'pcmBuffer')?.get).toBeTypeOf('function');
    const data = recorder.getRecordData();
    expect(data).toHaveLength(12288);
    expect(data[8192 + 1003]).toBe(-1);
    expect(data[1003]).toBe(1);
    data.fill(0);
    recorder.pcmBuffer[1]![0] = 8;
    expect(recorder.getRecordData()[0]).toBe(1);
    expect(recorder.getRecordData()[4096]).toBe(8);
  },
);

/** 检查实际持有的样本量，不能通过只保存一轮、缩短时长来过关。 */
test('循环 600 次只保留三份不同的样本，同一位置有细微差异不会复用错误数据', () => {
  const history = new BroadcastRecording();
  const block = new Int16Array(4096);
  for (let i = 0; i < 1800; i++) {
    block[1003] = i % 3;
    history.append(block);
  }
  expect(history.samples).toBe(4096 * 1800);
  // 仅在测试内查看内部引用。生产环境的 expand 会为每个调用方复制包，不能用来计数。
  const packets = Reflect.get(history, 'packets') as Int16Array[];
  expect(new Set(packets).size).toBe(3);
  expect(packets[1799]![1003]).toBe(2);
});

/** 两包末尾的加权和相同，查找会命中同一候选。逐样本复核必须区分这两段不同声音。 */
test('广播索引命中不同波形时，仍按原顺序导出全部样本', () => {
  const history = new BroadcastRecording();
  const pcm = new Int16Array(4096);
  pcm.set([1, 0], 4094);
  history.append(pcm);
  pcm.set([0, 31], 4094);
  history.append(pcm);
  pcm.fill(0);
  const output = history.exportSamples()!;
  expect(output).toHaveLength(8192);
  expect(Array.from(output.slice(4094, 4096))).toEqual([1, 0]);
  expect(Array.from(output.slice(8190))).toEqual([0, 31]);
});

/** 超过查重窗口后仍须完整导出。索引有限，已保存的包既不能截断，也不能指向上次传入的可变缓冲。 */
test('连续广播超过 512 个不同包，淘汰索引不截断录音也不影响重新遇到的首包', () => {
  const history = new BroadcastRecording();
  const pcm = new Int16Array(4096);
  for (let i = 0; i < 513; i++) {
    pcm[0] = i;
    expect(history.append(pcm)).toBe(i);
  }
  pcm[0] = 0;
  expect(history.append(pcm)).toBe(513);
  expect(Reflect.get(history, 'recent').size).toBe(512);
  const output = history.exportSamples()!;
  expect(output).toHaveLength(514 * 4096);
  for (let i = 0; i < 514; i++) expect(output[i * 4096]).toBe(i % 513);
});
