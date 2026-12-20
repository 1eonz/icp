/**
 * 直接取 .090 录音器的时长算法与分包片段作为参考，比较任意块边界、非零视图偏移、WASM 堆增长和编码拒绝。
 * 本项不编码真实音频。长录音用属性读取次数衡量重复遍历，不以本机某一次运行耗时判定测试通过。
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';
import { createCaptureDuration, sendCapturePcm } from '@/sdk/audio/capture-pcm';
import { withCapturePcm } from '../../build/capture-pcm';
import { withCaptureLifecycle } from '../../build/capture-lifecycle';

const source = readFileSync('vendor/sdk/js/msp-plugin.js', 'utf8');
type Capture = Parameters<typeof sendCapturePcm>[0];
type Send = (this: Capture, block: Int16Array) => void;

/** 限定到已读过的麦克风分支，避免用候选算法自行推导期望结果。 */
function originalSender() {
  const start = source.indexOf('const t=160,u=this._pcmRemainder');
  const end = source.indexOf('}catch(J){console.error("Audio processing error:"', start);
  if (start < 0 || end <= start) throw new Error('分包基线变化');
  return runInNewContext('(function(J){' + source.slice(start, end) + '})') as Send;
}

/** 每次申请都换一块新堆，且返回非零指针。检查前后哨兵值和异常后的释放顺序。 */
function recorder(rejectFrame = 0) {
  const packets: Uint8Array[] = [];
  const operations: string[] = [];
  const capture: Capture = {
    audioOutputFormat: 114,
    ssrcAudio: 531,
    wasmInstance: {
      HEAP8: new Int8Array(0),
      _malloc(bytes) {
        operations.push('申请 ' + bytes);
        this.HEAP8 = new Int8Array(400).fill(11);
        return 40;
      },
      _EncodePcm(pointer, bytes, ssrc, format) {
        operations.push(['编码', pointer, bytes, ssrc, format].join(' '));
        expect(this.HEAP8[pointer - 1]).toBe(11);
        expect(this.HEAP8[pointer + bytes]).toBe(11);
        packets.push(new Uint8Array(this.HEAP8.buffer, pointer, bytes).slice());
        if (rejectFrame === packets.length) throw new Error('合成编码失败');
      },
      _free(pointer) {
        operations.push('归还 ' + pointer);
        this.HEAP8.fill(0);
      },
    },
  };
  return { capture, packets, operations };
}

test('跨块、半包、整包、非零偏移及多包到达，WASM 输入字节、指针、调用顺序和剩余样本与原版相同', () => {
  const original = originalSender();
  const old = recorder();
  const next = recorder();
  let seed = 524287;
  for (const size of [
    0,
    1,
    127,
    32,
    160,
    159,
    1,
    1,
    160,
    681,
    682,
    683,
    4096,
    0,
    327,
    158,
    8192,
    ...Array<number>(90).fill(128),
  ]) {
    const bytes = new Int16Array(size + 11);
    const input = bytes.subarray(5, 5 + size);
    // 取确定序列的不同片段，覆盖 Int16 正负数，视图两侧保留未参与编码的哨兵。
    for (let i = 0; i < size; i++) {
      seed = (seed * 48271) % 2147483647;
      input[i] = seed;
    }
    const before = input.slice();
    original.call(old.capture, input);
    sendCapturePcm(next.capture, input);
    expect(input).toStrictEqual(before);
    bytes.fill(0);
    expect([...next.capture._pcmRemainder!]).toStrictEqual([...old.capture._pcmRemainder!]);
    expect(next.capture._pcmRemainder!.length).toBeLessThan(160);
    expect(next.capture._pcmRemainder!.buffer.byteLength).toBe(next.capture._pcmRemainder!.length * 2);
  }
  expect(next.operations).toStrictEqual(old.operations);
  expect(next.packets).toStrictEqual(old.packets);
});

test('同步编码抛错也必须归还地址，并保留上次调用完成后的尾部', () => {
  const old = recorder(2);
  const next = recorder(2);
  const original = originalSender();
  const prefix = new Int16Array([8, 9, 12]);
  original.call(old.capture, prefix);
  sendCapturePcm(next.capture, prefix);
  const block = new Int16Array(420).fill(-278);
  expect(() => original.call(old.capture, block)).toThrow('合成编码失败');
  expect(() => sendCapturePcm(next.capture, block)).toThrow('合成编码失败');
  expect(next.operations).toStrictEqual(old.operations);
  expect(next.operations.at(-1)).toBe('归还 40');
  expect(next.packets).toStrictEqual(old.packets);
  expect(next.capture._pcmRemainder).toStrictEqual(prefix);
});

test('首包同步挂断后只归还原地址，不再编码第二包或改写重开后的尾部', () => {
  const { capture, operations, packets } = recorder();
  const previous = capture.wasmInstance;
  const encode = previous._EncodePcm.bind(previous);
  const fresh = recorder();
  const nextTail = new Int16Array([-123]);
  let current = true;
  previous._EncodePcm = (...args) => {
    encode(...args);
    // 模拟首包通知内调用 stop 并重开。即使换了模块，旧地址也必须交还给申请它的那个模块。
    current = false;
    capture.wasmInstance = fresh.capture.wasmInstance;
    capture._pcmRemainder = nextTail;
  };
  sendCapturePcm(capture, new Int16Array(479).fill(888), () => current);
  expect(operations).toEqual(['申请 320', '编码 40 320 531 114', '归还 40']);
  expect(packets).toHaveLength(1);
  expect(fresh.operations).toEqual([]);
  expect(capture._pcmRemainder).toBe(nextTail);
});

test('分配失败时保留原尾包，堆起点、编码器和释放接口均不受影响', () => {
  const { capture, operations } = recorder();
  const tail = new Int16Array([22]);
  capture._pcmRemainder = tail;
  const memory = new Int8Array(512).fill(11);
  capture.wasmInstance.HEAP8 = memory;
  capture.wasmInstance._malloc = () => 0;
  expect(() => sendCapturePcm(capture, new Int16Array(159))).toThrow('麦克风编码输入分配失败');
  expect(memory.every((value) => value === 11)).toBe(true);
  expect(capture._pcmRemainder).toBe(tail);
  expect(operations).toHaveLength(0);
});

test('按完整采样数换算毫秒，交替录音、清空广播、替换历史及块长不等时仍与原计算相同', () => {
  const timing = createCaptureDuration();
  const one: Int16Array[] = [];
  const other: Int16Array[] = [];
  for (let step = 0; step < 300; step++) {
    const history = step % 3 === 0 ? one : other;
    if (step % 19 === 0) history.length = 0;
    if (step % 37 === 0) history.splice(0, history.length, new Int16Array(55));
    history.push(new Int16Array((step * 31) % 690));
    for (const rate of [8000, 44100, 48000]) {
      const samples = history.reduce((sum, chunk) => sum + chunk.length, 0);
      expect(timing(history, rate)).toBe(Math.round((samples / rate) * 1000));
    }
    if (history === one && step % 9 === 0) history.length = 0;
  }
});

test('一小时历史后追加下一块只读常数个块，原完整录音不截断', () => {
  let reads = 0;
  const timing = createCaptureDuration();
  const chunks = (3600 * 8000) / 128;
  const history = new Proxy(new Array<Int16Array>(chunks).fill(new Int16Array(128)), {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    },
  });
  expect(timing(history, 8000)).toBe(3600000);
  expect(reads).toBeGreaterThanOrEqual(chunks);
  reads = 0;
  history.push(new Int16Array(128));
  expect(timing(history, 8000)).toBe(3600016);
  expect(reads).toBeLessThanOrEqual(3);
  expect(history).toHaveLength(chunks + 1);
});

test('麦克风分包依赖采集生命周期，直接读取历史方法保持原文', () => {
  expect(() => withCapturePcm(source)).toThrow('缺少采集生命周期');
  const guarded = withCaptureLifecycle(source);
  const output = withCapturePcm(guarded);
  expect(output.split('icpCaptureDuration(this.pcmBuffer,this.config.sampleRate)')).toHaveLength(4);
  expect(output).toContain('sendCapturePcm(this,J,icpInput)');
  expect(output.split('this._pcmRemainder=undefined;')).toHaveLength(2);
  expect(output).toContain('icpCaptureGuard.release(this);this._pcmRemainder=undefined;this.showTips(');
  const original = guarded.slice(guarded.indexOf('_calculateDuration(){'), guarded.indexOf('var zB=typeof globalThis'));
  expect(original).toContain('getRecordData()');
  expect(output).toContain(original);
  expect(() => withCapturePcm(output)).toThrow('重复装配');
  expect(() =>
    withCapturePcm(guarded.replace('const t=160,u=this._pcmRemainder', 'const t=80,u=this._pcmRemainder')),
  ).toThrow('不唯一');
});
