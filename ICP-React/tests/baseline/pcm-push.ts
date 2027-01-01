/**
 * 在 ICP-React 下运行 node tests/baseline/pcm-push.ts。只对照 CallAudio.push 的 CPU 开销，
 * 以固定音频时钟模拟突发收包，不启动硬件、不排程或播放。结果不代表整站吞吐或实际通话延迟。
 */
import { deepStrictEqual } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { cpus } from 'node:os';
import type { createCallAudio } from '../../src/sdk/noplugin/lifecycle/call-audio.ts';

const base = '9d98284153746c109d5f52c7f6c1081b43dda925';
const path = 'src/sdk/noplugin/lifecycle/call-audio.ts';
const original = execFileSync('git', ['show', base + ':ICP-React/' + path], { encoding: 'utf8' });
// 让两版共用同一批本地调度依赖。仅在动态导入期间给工程内的省略后缀引用补 .ts，不写旧源码到磁盘。
const hooks = registerHooks({
  resolve(name, context, next) {
    return next(name.startsWith('.') && !/\.(?:ts|js)(\?|$)/.test(name) ? name + '.ts' : name, context);
  },
  load(url, context, next) {
    if (!url.endsWith('/call-audio.ts?before')) return next(url, context);
    return { format: 'module', shortCircuit: true, source: stripTypeScriptTypes(original) };
  },
});
const before: typeof createCallAudio = (await import('../../' + path + '?before')).createCallAudio;
const after = (await import('../../src/sdk/noplugin/lifecycle/call-audio.ts')).createCallAudio;
hooks.deregister();

/** 每轮单独建立标准单声道队列。只计 push 时间，每包 160 个 16 位样本，对应 8 kHz 下 20 ms。 */
function run(create: typeof createCallAudio, samples: Int16Array[], packets: number) {
  const options = {
    inputCodec: 'Int16',
    channels: 1,
    sampleRate: 8000,
    flushTime: 20,
    startDelay: 0.05,
    maxDelay: 0.35,
  };
  const clock = { state: 'running', currentTime: 0 } as AudioContext;
  const queue = create(options, clock, {} as GainNode, {} as AnalyserNode)!;
  const start = performance.now();
  for (let i = 0; i < packets; i++) queue.push(samples[i % samples.length]!);
  const elapsedMs = performance.now() - start;
  const stats = queue.stats;
  queue.destroy();
  return { elapsedMs, stats };
}

/** 交替先后顺序并逐轮检查排队、舍弃与未播时长。统计中位数，另列全部原始耗时便于识别机器负载波动。 */
function compare(label: string, pattern: number[]) {
  const input = pattern.map((value) => new Int16Array(160).fill(value));
  const measurements = [[], []] as [number[], number[]];
  for (const create of [before, after]) run(create, input, 40000);
  for (let round = 0; round < 9; round++) {
    const order = round % 2 ? [after, before] : [before, after];
    const results = order.map((create) => run(create, input, 150000));
    if (round % 2) results.reverse();
    deepStrictEqual(results[0]!.stats, results[1]!.stats);
    results.forEach(({ elapsedMs }, i) => measurements[i]!.push(+elapsedMs.toFixed(2)));
  }
  const [oldMs, newMs] = measurements.map((values) => values.toSorted((a, b) => a - b)[4]!);
  console.log(label, { oldMs, newMs, speedup: +(oldMs! / newMs!).toFixed(2), measurements });
}

console.log({ base, node: process.version, cpu: cpus()[0]?.model, packets: 150000 });
compare('静音边界', [-8, 8]);
compare('交替有声与静音', [9, 0]);
compare('持续有声', [29]);
