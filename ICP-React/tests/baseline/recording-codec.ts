/**
 * 用本机录制逐包对照专用线程 v1 与 v2。仅使用一个独立 Node 进程、两个独立的 64 MiB 软解实例。
 * 不启动浏览器或网络，不测墙钟吞吐。每次只持有一路、一个输入包触发的旧版结果，不输出文件名、像素或摘要。
 */
import { pathToFileURL } from 'node:url';
import { recordingFiles } from '../../build/recording.ts';
import { readSource } from '../../build/integrated/sources.ts';
import { sessionCodecs, sessionDirectory } from '../../build/session-codec.ts';
import { project, sha256, within } from '../../build/runtime.ts';
import { readRecording, RecordingError } from '../../src/runtime/mock/recording/format.ts';
import { createRtpInput } from '../../src/sdk/noplugin/lifecycle/worker-codec.ts';
import type { ModuleApi } from '../e2e/wasm-codec.ts';

// 只在本命令中提供 Emscripten 的环境标志和预先核验的本地二进制。禁用浏览器路径回退。
Object.assign(globalThis, { window: {}, document: { currentScript: null } });
const cid = 800001;

/** 两个角色用相同的私有调用方式，但登记独立回调、输入区和统计表。只清点错误输出，不打印日志正文。 */
async function decoder(folder: string, binary: Buffer, output: (...args: number[]) => void) {
  const factory = (await import(pathToFileURL(within(folder, 'sdk.js')).href)).default;
  let diagnostics = 0;
  const wasm: ModuleApi = await factory({
    wasmBinary: binary,
    print() {},
    printErr() {
      diagnostics++;
    },
  });
  const input = createRtpInput();
  const callback = wasm.addFunction(output, 'viiiiii');
  // PCMU 每个 20 ms 包解出 160 个 Int16 采样。原生回调的第三参为呼叫号，每次只保留当前块供比对。
  const pcm = Buffer.alloc(320);
  let blocks = 0;
  const audio = wasm.addFunction((pointer, bytes, id) => {
    if (id !== cid || bytes !== pcm.length || pointer <= 0 || pointer + bytes > wasm.HEAP8.byteLength)
      throw new RecordingError('混音回调的呼叫号或采样范围异常');
    pcm.set(wasm.HEAP8.subarray(pointer, pointer + bytes));
    blocks++;
  }, 'viii');
  for (const flag of [101, 102, 103]) wasm._SetWasmLogFlag(flag, 0);
  return {
    wasm,
    pcm,
    /** 先前一路已正常停止。使用新的软解上下文，不沿用任何音视频参考。 */
    start() {
      diagnostics = 0;
      wasm._InitDecoder(0, callback, audio, 0);
    },
    /** 输入按正常 Worker 的可见区借用，原生统计指针只在返回前转为字符串。 */
    push(packet: Uint8Array) {
      blocks = 0;
      input.push(wasm, cid, packet);
      if (blocks !== Number((packet[1]! & 127) === 0)) throw new RecordingError('逐包混音回调次数异常');
      return wasm.UTF8ToString(wasm._GetVideoStatistics(cid));
    },
    /** 停止后组帧尾包和统计都应消失。原生回调表由本轮最后一条路完成后统一撤销。 */
    stop() {
      input.release();
      wasm._StopRTPParse(cid);
      if (wasm.UTF8ToString(wasm._GetVideoStatistics(cid)) !== 'cid not found (cid:800001)')
        throw new RecordingError('停流统计未释放');
      return diagnostics;
    },
    close() {
      input.release();
      wasm._StopRTPParse(cid);
      wasm.removeFunction(callback);
      wasm.removeFunction(audio);
      pcm.fill(0);
    },
  };
}

/** 回调内将本次内存视图转为只读范围。堆扩容会替换旧视图，禁止把它带进下一次送包。 */
function pixels(wasm: ModuleApi, pointer: number, size: number, width: number, height: number) {
  if (pointer <= 0 || size <= 0 || pointer + size > wasm.HEAP8.byteLength || size !== width * height * 1.5)
    throw new RecordingError('原生回调给出了无效的图像范围');
  return wasm.HEAP8.subarray(pointer, pointer + size);
}

/** 完整文件校验在首包前执行，第二次按路读入去头并改写同步源，避免同时缓存所有实际录像。 */
async function compare(directory: string) {
  const files = await recordingFiles(directory);
  const index = files.find((file) => file.name === 'index.json');
  const expected = await readRecording(files, 'verify');
  if (!index) throw new RecordingError('缺少本机索引');
  const { worker } = sessionCodecs();
  const oldFolder = within(project, 'vendor/media/sessions-v1/worker64');
  const oldBinary = readSource(oldFolder, 'sdk.wasm');
  if (
    !readSource(oldFolder, 'sdk.js').equals(worker.glue) ||
    sha256(oldBinary) !== '691cb404d6fdebcf969c1678598b0b04000b67f1f110963ac63463bfb5e45883'
  )
    throw new RecordingError('旧版软解对照与登记不符');
  // 不能借用已返回的堆内帧。旧版结果只复制到可复用的比较区，新版直接在同步回调中逐字节比对。
  const frames: { data: Buffer; pts: number; width: number; height: number; timestamp: number }[] = [];
  let emitted = 0;
  let compared = 0;
  let clockMs = 0;
  const control = await decoder(oldFolder, oldBinary, (pointer, size, pts, width, height, timestamp) => {
    const picture = pixels(control.wasm, pointer, size, width, height);
    const prior = frames[emitted]?.data;
    const data = prior?.length === size ? prior : Buffer.alloc(size);
    data.set(picture);
    frames[emitted++] = { data, pts, width, height, timestamp };
  });
  const current = await decoder(
    within(sessionDirectory('worker'), 'worker64'),
    worker.binary,
    (pointer, size, pts, width, height, timestamp) => {
      const old = frames[compared++];
      const picture = pixels(current.wasm, pointer, size, width, height);
      if (
        !old ||
        compared > emitted ||
        old.width !== width ||
        old.height !== height ||
        old.pts !== pts ||
        old.timestamp !== timestamp ||
        !old.data.equals(new Uint8Array(picture.buffer, picture.byteOffset, picture.byteLength))
      )
        throw new RecordingError('新旧版的图像、时标或回调次序不一致');
    },
  );
  const time = Object.getOwnPropertyDescriptor(performance, 'now');
  const results = [];
  try {
    // 同一毫秒注入两组，既检查前 5 秒筛选又可逐包对照原生滑动码率。录制本身的 90 kHz 时标不变。
    Object.defineProperty(performance, 'now', { value: () => clockMs, configurable: true });
    for (const file of files) {
      if (file === index) continue;
      const [route] = await readRecording([index, file], 'preview');
      if (!route || JSON.stringify(route.summary) !== JSON.stringify(expected[route.summary.route - 1]?.summary))
        throw new RecordingError('回放期间文件发生变化');
      const data = await route.body.arrayBuffer();
      const view = new DataView(data);
      let count = 0;
      let packets = 0;
      let pcmBlocks = 0;
      let lastOutputAt: number | undefined;
      let sameTime = 0;
      let within5Ms = 0;
      let maxGapMs = 0;
      const start = clockMs + 1000;
      control.start();
      current.start();
      for (let offset = 0; offset < data.byteLength;) {
        emitted = compared = 0;
        const length = view.getUint32(offset, true);
        clockMs = start + view.getFloat64(offset + 4, true);
        const packet = new Uint8Array(data, offset + 12, length);
        const previous = control.push(packet);
        const actual = current.push(packet);
        const audio = (packet[1]! & 127) === 0;
        // 录制可能以混音开始，尚无视频统计。视频出现后仍核对每包的码率、帧率、丢包率和出图次数。
        if (audio) {
          if (emitted || !control.pcm.equals(current.pcm)) throw new RecordingError('新旧版混音样本或出图次序不一致');
          pcmBlocks++;
        }
        if ((packets + 1 > pcmBlocks && !previous.startsWith(cid + '|')) || previous !== actual || emitted !== compared)
          throw new RecordingError('第 ' + route.summary.route + ' 路统计或出帧次数不一致');
        // 用触发输出的输入包在文件中的采集时刻度量突发。两张解码输出可能由同一包触发，
        // 也可能被间隔很短的两个包触发。5 ms 只是分布统计，不能当作浏览器确认时限或实际解码耗时。
        for (let i = 0; i < compared; i++) {
          if (lastOutputAt !== undefined) {
            const gap = clockMs - lastOutputAt;
            if (gap === 0) sameTime++;
            if (gap < 5) within5Ms++;
            maxGapMs = Math.max(maxGapMs, gap);
          }
          lastOutputAt = clockMs;
        }
        count += compared;
        packets++;
        offset += length + 12;
      }
      const before = control.stop();
      const after = current.stop();
      if (!count || packets !== route.summary.packets) throw new RecordingError('存在未出图或未读完整的路');
      if (pcmBlocks !== (route.summary.audioPackets ?? 0)) throw new RecordingError('混音块数与索引不一致');
      const row = {
        route: route.summary.route,
        packets,
        frames: count,
        pcmBlocks,
        before,
        after,
        sameTime,
        within5Ms,
        maxGapMs: Number(maxGapMs.toFixed(2)),
      };
      results.push(row);
      console.log('逐包一致', JSON.stringify(row));
    }
    if (results.length !== expected.length) throw new RecordingError('未完成全部路');
    console.log(
      '核验完成',
      results.length,
      '路',
      results.reduce((n, row) => n + row.packets, 0),
      '包',
      results.reduce((n, row) => n + row.frames, 0),
      '帧',
      '新旧版本的错误输出条数分别为',
      results.reduce((n, row) => n + row.after, 0),
      '和',
      results.reduce((n, row) => n + row.before, 0),
      '触发包采集时刻相同的相邻输出',
      results.reduce((n, row) => n + row.sameTime, 0),
      '个，间隔小于 5 ms（含同刻）',
      results.reduce((n, row) => n + row.within5Ms, 0),
      '个',
    );
  } finally {
    if (time) Object.defineProperty(performance, 'now', time);
    else Reflect.deleteProperty(performance, 'now');
    frames.length = 0;
    control.close();
    current.close();
  }
}

try {
  if (process.argv.length !== 3) throw new RecordingError('用法：npm run test:recording-codec -- <本机目录>');
  await compare(process.argv[2]!);
} catch (error) {
  console.error(error instanceof RecordingError ? error.message : '请核对本机录制和两套配对的编解码器');
  process.exitCode = 1;
}
