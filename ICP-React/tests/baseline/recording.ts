/**
 * 录音存储的离线对照。加速写入等价 30 分钟的 8 kHz 单声道 Int16，不打开麦克风，
 * 在导出前记录 GC 后的 V8 堆和 ArrayBuffer 增量。此读数不包含浏览器音频设备、WASM 或声卡缓存。
 * 运行 node --expose-gc tests/baseline/recording.ts，比较同一进程、同一信号下的原数组和分块实现。
 */
import assert from 'node:assert/strict';
import { MicrophoneRecording } from '../../src/sdk/noplugin/lifecycle/recording.ts';

// 各组取半小时内的完整回调数。回退的 682 不整除总样本数，保留最末完整回调并报告实际样本数。
const targetSamples = 30 * 60 * 8000;
const mib = 1024 * 1024;

/** 尽量排除上一批临时对象。回收时点和 JIT 仍有噪声，不对读数设置硬性性能断言。 */
function sample() {
  if (!globalThis.gc) throw new Error('请用 node --expose-gc 执行录音对照');
  for (let i = 0; i < 3; i++) globalThis.gc();
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  return { heapUsed, arrayBuffers };
}

/** 非静音每包均含不同振幅。保留正负号并周期性过零，避免只核验默认全零数组。 */
function amplitude(index: number, silent: boolean) {
  return silent ? 0 : (index % 30001) - 15000;
}

/** 两种保存方式均逐包接收新的独占数组。读数之后再逐样本核验，以保证测量时整段录音仍然可达。 */
function measure(compact: boolean, silent: boolean, packetSamples: number) {
  const packets = Math.floor(targetSamples / packetSamples);
  const before = sample();
  const recording = new MicrophoneRecording();
  const original: Int16Array[] = [];
  for (let index = 0; index < packets; index++) {
    const data = new Int16Array(packetSamples).fill(amplitude(index, silent));
    if (compact) assert.equal(recording.append(data), index);
    else original.push(data);
  }
  const after = sample();
  // 输出副本要单独占用整段 PCM 的长度，不把它计入上面的常驻存储读数。
  const output = compact ? recording.exportSamples()! : new Int16Array(packets * packetSamples);
  if (!compact) original.forEach((data, index) => output.set(data, packetSamples * index));
  assert.equal(output.length, packets * packetSamples);
  for (let i = 0; i < packets; i++) {
    const value = amplitude(i, silent);
    for (let j = 0; j < packetSamples; j++) {
      if (output[i * packetSamples + j] !== value) throw new Error('第 ' + i + ' 包第 ' + j + ' 个样本不一致');
    }
  }
  const heap = after.heapUsed - before.heapUsed;
  const bytes = after.arrayBuffers - before.arrayBuffers;
  return {
    packetSamples,
    packets,
    input: silent ? '全零' : '变化电平',
    storage: compact ? '合并' : '逐包',
    heapMiB: (heap / mib).toFixed(2),
    bufferMiB: (bytes / mib).toFixed(2),
    totalMiB: ((heap + bytes) / mib).toFixed(2),
    samples: output.length,
  };
}

const rows = [];
for (const packetSamples of [128, 160, 320, 682]) {
  for (const silent of [false, true]) {
    for (const compact of [false, true]) rows.push(measure(compact, silent, packetSamples));
  }
}
console.log(process.version, '合成约半小时的采样回调，导出前 GC 后的增量，单位 MiB');
console.table(rows);
