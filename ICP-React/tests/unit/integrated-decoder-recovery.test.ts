/**
 * 以实际分片和模块执行线程恢复。替换网络、原生解码器与堆，故障时钟可控。
 * 断言输出消息和独立端口，避免只凭 ready 标志推断透传或资源退出成功。
 */
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { afterEach, expect, test, vi } from 'vitest';
import { modules } from '../../build/integrated/fragments';
import { observeReplayDecoder } from '../../build/recording-preview';
import * as lifecycle from '@/sdk/noplugin/lifecycle/decoder';
import { mediaPage, resetMediaPage } from './media-page';

afterEach(resetMediaPage);

/** 正式模块的两个 import 由本地替身注入。适配器使用实际代码，未加载任何远端脚本或设备。 */
function decoderThread(recording = false) {
  vi.useFakeTimers();
  const messages: { type: string | number; cid?: number; format?: string; msg?: string }[] = [];
  const close = vi.fn();
  const error = vi.fn();
  const warn = vi.fn();
  const initEncoder = vi.fn();
  const initDecoder = vi.fn();
  const configure = vi.fn();
  const supports = vi.fn(async () => ({ supported: true }));
  const wasm = vi.fn(async () => ({
    _StopRTPParse: vi.fn(),
    addFunction: () => 1,
    _InitEncoder: initEncoder,
    _InitDecoder: initDecoder,
    HEAP8: new Int8Array([0, 0, 1, 103, 5, 7]),
  }));
  const context = createContext({
    console: { log: vi.fn(), info: vi.fn(), error, warn },
    performance,
    Date,
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
    VideoDecoder: class {
      static isConfigSupported = supports;
      configure = configure;
      close = vi.fn();
    },
    Worker: class {},
    icpDecoderLifecycle: lifecycle,
    wasm,
    close,
    postMessage: (data: (typeof messages)[number]) => messages.push(data),
  });
  context.self = context;
  const read = (script: string) => runInContext(script, context);
  const source = (name: string) => readFileSync('src/sdk/noplugin/decoder/' + name + '.js', 'utf8');
  context.VideoStreamDecoder = read(
    source('webcodecs').replace('export default class', 'class') + '\n;VideoStreamDecoder',
  );
  const script = modules.decoder
    .map(source)
    .join('\n;\n')
    .replace(/^(export \{\};|import [^\n]*;).*$/gm, '');
  // 回放统计仅装在测试用的内存副本中，原有用例仍直接执行未插入计数的正式分片。
  read(recording ? observeReplayDecoder(script).toString('utf8') : script);
  const port = { postMessage: vi.fn(), start: vi.fn(), close: vi.fn() };
  const send = (data: object, ports?: object[]) => context.onmessage({ data, ports }) as Promise<void>;
  void send({ type: 3, port });
  const config = (web = false) => ({
    type: 1,
    cid: 42,
    mspPlayConfig: { videoPtType: 102, videoFormat: 'h264', decodeMode: web ? 1 : 0, useWebcodecs: web },
    debug: false,
  });
  const camera = { type: 2, frameWidth: 640, frameHeight: 480, encodeFrameRate: 25 };
  const subscribe = { type: 122, cid: 42, dataType: '2', switch: '1' };
  /** PCM 和压缩帧各输出一份，检查对外字段而不改写原格式枚举。 */
  const sample = () => {
    messages.length = 0;
    read('handleAudioData(0,4,90);publishCompressedFrame(new Int8Array([5]),5)');
    return messages.map(({ type, cid, format }) => ({ type, cid, format }));
  };
  return {
    read,
    send,
    config,
    camera,
    subscribe,
    sample,
    port,
    messages,
    close,
    error,
    warn,
    wasm,
    initEncoder,
    initDecoder,
    supports,
    configure,
  };
}

/**
 * 用 110 的真实入口模拟突发下行。只替代原生同步组帧动作，时标切换时按 i32 回调上一张，
 * 交付、130 回执、音频分流和定时器都执行正式分片。标记值记录实际送入堆的顺序。
 */
async function burstStream(negotiate = true) {
  const { read, send, config, messages } = decoderThread();
  await send(config());
  read(`
    const trace = [];
    let stamp = 0xffffff00;
    decoderInput.push = (instance, cid, packet) => {
      trace.push(packet[13]);
      if ((packet[1] & 127) !== 102 || rtpTimestamp(packet) === stamp) return;
      stamp = rtpTimestamp(packet);
      handleYUVData(0, 6, 0, 2, 2, stamp | 0);
    };
    handleYUVData(0, 6, 0, 2, 2, 0);
  `);
  if (negotiate) await send({ type: 130, seq: 1 });
  read('handleYUVData(0, 6, 0, 2, 2, stamp | 0)');
  const receive = read('workerPort.onmessage');
  /** 音频和视频的序号独立，末字节仅作测试标记。可省略收包时刻以覆盖旧端口。 */
  function packet(tag: number, timestamp: number, pt = 102, timed = true) {
    const bytes = new Uint8Array(14);
    bytes.set([128, pt | 128]);
    new DataView(bytes.buffer).setUint32(4, timestamp);
    bytes.set([0x41, tag], 12);
    const receivedAtMs = timed ? performance.timeOrigin + performance.now() : undefined;
    receive({ data: { type: 110, data: bytes.buffer, receivedAtMs } });
  }
  return { packet, read, send, trace: read('trace') as number[], images: () => messages.filter((m) => m.type === 112) };
}

test('混音随到随解，回绕前的同组分片直送，匹配回执后同批多帧仍共用原截止时刻', async () => {
  const { packet, read, send, trace, images } = await burstStream();
  packet(1, 0, 0);
  packet(2, 0xffffff00);
  vi.advanceTimersByTime(2);
  packet(3, 0);
  packet(4, 0);
  packet(5, 3000);
  packet(6, 160, 0);
  expect(trace).toEqual([1, 2, 6]);
  await send({ type: 130, seq: 1 });
  await send({ type: 131, seq: 2 });
  expect(read('g_rtpCacheBuffer.length')).toBe(3);
  vi.advanceTimersByTime(4);
  await send({ type: 130, seq: 2 });
  await send({ type: 130, seq: 2 });
  expect(trace).toEqual([1, 2, 6, 3, 4]);
  expect(images()).toHaveLength(3);
  vi.advanceTimersByTime(5);
  expect(read('g_rtpCacheBuffer.length')).toBe(1);
  // 送出第 2 张满 12 ms 就排空，第 3 张仍在途。迟到的确认不能再送一次第 5 包。
  vi.advanceTimersByTime(1);
  expect(trace).toEqual([1, 2, 6, 3, 4, 5]);
  expect(read('g_yuvDropCount')).toBe(1);
  await send({ type: 130, seq: 3 });
  vi.advanceTimersByTime(30);
  expect(images()).toHaveLength(3);
  expect(trace).toHaveLength(6);
});

test('页面无响应时第 64 包整批放行，后台计时器被延后仍由新包检查期限', async () => {
  const { packet, read, trace } = await burstStream();
  packet(0, 0, 0);
  for (let tag = 1; tag <= 63; tag++) packet(tag, 3000);
  expect(trace).toEqual([0]);
  packet(64, 3000);
  expect(trace).toEqual(Array.from({ length: 65 }, (_, index) => index));
  expect(read('videoAckWait')).toBeNull();
  packet(65, 6000);
  read('clearTimeout(videoAckWait.timer)');
  vi.advanceTimersByTime(50);
  packet(66, 9000);
  expect(trace.slice(-2)).toEqual([65, 66]);
  expect(read('videoAckWait')).toBeNull();
  expect(read('g_yuvInFlightSeq')).toBe(2);
});

test.each(['挂断', '自愈', '换端口'])('%s 时撤销等待，原代定时器与迟到确认都不能补解旧包', async (action) => {
  const { packet, read, send, trace } = await burstStream();
  packet(1, 0, 0);
  packet(2, 3000);
  expect(read('g_rtpCacheBuffer.length')).toBe(1);
  if (action === '挂断') await send({ type: 101 }, [{ postMessage: vi.fn(), close: vi.fn() }]);
  if (action === '自愈') read("startWorkerRecovery('controlled')");
  if (action === '换端口') await send({ type: 3, port: { start: vi.fn(), close: vi.fn() } });
  await vi.advanceTimersByTimeAsync(0);
  await send({ type: 130, seq: 2 });
  await vi.advanceTimersByTimeAsync(25);
  expect(read('g_rtpCacheBuffer.length')).toBe(0);
  expect(read('videoAckWait')).toBeNull();
  expect(trace).toEqual([1]);
});

/** 仅在已确认可控的编码与线程组合上等待，其余档位仍由原生入口按到达顺序同步消费。 */
test.each(['纯视频', '旧端口', '无回执', 'PCMA', 'AMR', 'H.265', 'WebCodecs', 'pthread'])(
  '%s 路径保持直送',
  async (kind) => {
    const { packet, read, trace } = await burstStream(kind !== '无回执');
    if (kind === 'H.265') read('g_videoPtType = 104');
    if (kind === 'WebCodecs') read('g_iDecodeType = 0');
    if (kind === 'pthread') read('g_ptWorkers.push({ gen: g_initGeneration, loaded: true })');
    const otherAudio: Record<string, number> = { PCMA: 8, AMR: 114 };
    const audioPt = otherAudio[kind] ?? 0;
    if (kind !== '纯视频') packet(1, 0, audioPt, kind !== '旧端口');
    packet(2, 3000, kind === 'H.265' ? 104 : 102);
    expect(trace.at(-1)).toBe(2);
    expect(read('videoAckWait')).toBeNull();
  },
);

/** 回放只计已分流到软解入口的 PCMU。不能把整个 110 入包数或其它音频负载都当成会议混音。 */
test('会议回放对照分开统计所有入包与实际 PCMU 提交，不复制音频字节', async () => {
  const { read, send, config, messages } = decoderThread(true);
  await send(config());
  read('decoderInput.push = () => {}');
  const deliver = read('workerPort.onmessage');
  for (const pt of [0, 128, 8, 114, 102]) {
    const bytes = new Uint8Array(14);
    bytes.set([128, pt]);
    deliver({ data: { type: 110, data: bytes.buffer } });
  }
  vi.advanceTimersByTime(500);
  expect(messages.at(-1)).toMatchObject({ recordingStats: { decoderPackets: 5, pcmuSubmitted: 2 } });
});

/** 在真实分片的两种输出上复现连续出帧。过期和重复回执不能多计，丢弃的边界与确认时长分别核验。 */
test.each([
  { type: 112, ack: 130, output: 'handleYUVData(0,6,0,2,2,0)' },
  { type: 115, ack: 131, output: 'handleFrame({timestamp:0})' },
])('回放的 $type 只旁观在途时间与对应序号，不改变单帧限流', async ({ type, ack, output }) => {
  const { send, config, read, messages } = decoderThread(true);
  await send(config());
  // 第一张用 40 ms 确认并启用原有背压。第二张在 50 ms 获得确认，此前有四张新输出被丢弃。
  read(output);
  vi.advanceTimersByTime(40);
  await send({ type: ack, seq: 1 });
  read(output);
  await send({ type: ack, seq: 1 });
  for (const delta of [4, 1, 34, 1]) {
    vi.advanceTimersByTime(delta);
    read(output);
  }
  vi.advanceTimersByTime(10);
  await send({ type: ack, seq: 2 });
  await send({ type: ack, seq: 2 });
  vi.advanceTimersByTime(410);
  expect(messages.filter((item) => item.type === type)).toHaveLength(2);
  expect(messages.at(-1)).toMatchObject({
    recordingStats: {
      delivered: 2,
      dropped: 4,
      dropBefore5Ms: 1,
      dropAtLeast40Ms: 1,
      ackCount: 2,
      ackTotalMs: 90,
      ackMaxMs: 50,
      ackAtLeast40Ms: 2,
      ackAtLeast50Ms: 1,
      pending: false,
    },
  });
});

/** 真实的 129 消息会把各参数以空格连接。对照有值、零队列和缺少查询接口时的标签及原降级请求。 */
test.each([
  { reason: 'first-frame-timeout', label: 'no first frame', queue: 7 },
  { reason: 'first-frame-timeout', label: 'no first frame', queue: -1 },
  { reason: 'frame-stall', label: 'output stall', queue: 0 },
  { reason: 'frame-stall', label: 'output stall', queue: -1 },
])('降级诊断 $reason 在队列为 $queue 时仍标出 cid', ({ reason, label, queue }) => {
  const { read, messages } = decoderThread();
  // 从 WebCodecs 软件档触发，分别越过 4 秒首帧和 2 秒停滞阈值。最近一次输入保持在当前时刻。
  vi.advanceTimersByTime(5001);
  read(`
    g_cid = 42;
    g_decodeTier = 1;
    g_firstDemuxMs = g_firstKeyFrameFedMs = g_lastOutputMs = 1;
    g_lastDemuxMs = performance.now();
    g_firstFrameOut = ${reason === 'frame-stall'};
    webVideoCodecsDecoder = { readyFlag: true };
    if (${queue} >= 0) webVideoCodecsDecoder.getDecodeQueueSize = () => ${queue};
    checkDecodeHealth();
    checkDecodeHealth();
  `);
  const diagnostic = messages.filter((m) => m.type === 129 && m.msg?.includes('check fail: ' + label));
  expect(diagnostic).toHaveLength(1);
  expect(diagnostic[0]?.cid).toBe(42);
  expect(diagnostic[0]?.msg).toMatch(new RegExp('queue: ' + queue + ' *, cid: 42$'));
  expect(messages.filter((m) => m.type === 132 || m.type === 128)).toEqual([
    { type: 132, cid: 42, tier: 2 },
    { type: 128, cid: 42, reason },
  ]);
});

test('自愈耗尽只发送一次内部故障与旧退出通知，保留初次加三次上限', async () => {
  const { wasm, send, config, close, messages, read, port } = decoderThread();
  wasm.mockRejectedValue(new Error('模拟加载失败'));
  await send(config());
  await vi.advanceTimersByTimeAsync(0);
  read("startWorkerRecovery('late')");
  await vi.advanceTimersByTimeAsync(0);
  expect(wasm).toHaveBeenCalledTimes(4);
  // 私有端口只暂停本连接的转移，先交接再关闭。页面仍只收到原来两条退出消息。
  expect(port.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 133 });
  expect(port.postMessage).toHaveBeenCalledBefore(port.close);
  expect(messages.map((m) => m.type)).toEqual([133, 'workerShutdownComplete']);
  expect(close).toHaveBeenCalledOnce();
});

/**
 * 恢复耗尽时，RTP 线程可在收到暂停命令前已经转移了后续语音。由同一端口的有序消息模拟交叉到达，
 * 每次 structuredClone 都真实转移所有权。新端只允许收到未开始解码的完整包，绝不复制已消费的声音。
 */
test.each(['正常', '主动挂断', '旧端口无响应', '归还后无确认', '没有在途语音', '发送失败'])(
  '换解码线程时按端口顺序交还未解码的语音，%s',
  async (scenario) => {
    const { send, config, read, close, port, messages } = decoderThread();
    await send(config());
    const control: { type: number; phase?: string; packets?: { bytes: ArrayBuffer; receivedMs: number }[] }[] = [];
    port.postMessage.mockImplementation((message, transfer = []) => {
      if (scenario === '发送失败') throw new Error('端口已关闭');
      control.push(structuredClone(message, { transfer }));
    });
    const deliver = (data: object) => read('workerPort.onmessage')({ data });
    const now = performance.timeOrigin + performance.now();
    /** 每个声音包都带有收包端自己的单调时刻，转移等待不能延长 200 ms 有效期。 */
    function packet(id: number, type: number, ageMs = 1) {
      const bytes = new Uint8Array(13);
      bytes.set([128, type]);
      bytes[12] = id;
      deliver({ type: 110, receivedAtMs: now - ageMs, data: bytes.buffer });
      return bytes;
    }
    read('let decoded=[];pushAudioRtpToWasm=(bytes)=>decoded.push(bytes[12]);');
    packet(10, 8);
    read("g_workerErrorRecoverCount=3;g_lastRecoverAtMs=Date.now();startWorkerRecovery('last')");
    if (scenario === '发送失败') {
      await vi.advanceTimersByTimeAsync(0);
      expect(close).toHaveBeenCalledOnce();
      return;
    }
    expect(control).toEqual([{ type: 133, phase: 'pause' }]);
    expect(messages).toEqual([]);
    const incoming = scenario !== '没有在途语音';
    const originals = incoming ? [packet(12, 0), packet(13, 136), packet(14, 114)] : [];
    packet(15, 8, 210);
    packet(16, 102);
    // 只有已消费的 10 号进入旧解码器。另一个方向的无关通知既不补发，也不能提前结束交接。
    deliver({ type: 133, phase: 'stored' });
    expect(read('decoded')).toEqual([10]);
    if (scenario === '主动挂断') {
      const ack = { postMessage: vi.fn(), close: vi.fn() };
      await send({ type: 101 }, [ack]);
      await vi.advanceTimersByTimeAsync(60);
      expect(ack.postMessage).toHaveBeenCalledExactlyOnceWith(true);
      expect(messages).toEqual([]);
      expect(close).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
      return;
    }
    if (scenario !== '旧端口无响应') {
      deliver({ type: 133, phase: 'paused' });
      if (incoming) {
        expect(control[1]).toMatchObject({ type: 133, phase: 'return' });
        expect(control[1]!.packets!.map((p) => new Uint8Array(p.bytes)[12])).toEqual([12, 13, 14]);
        expect(originals.every((bytes) => !bytes.byteLength)).toBe(true);
        // 先等 RTP 端确认已经收回，页面才能换掉原端口。
        expect(messages).toEqual([]);
        deliver({ type: 133, phase: 'paused' });
        if (scenario === '正常') deliver({ type: 133, phase: 'stored' });
      }
    }
    await vi.advanceTimersByTimeAsync(0);
    if (scenario === '旧端口无响应' || scenario === '归还后无确认') {
      expect(close).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(40);
    }
    expect(control).toHaveLength(incoming && scenario !== '旧端口无响应' ? 2 : 1);
    expect(messages.map((item) => item.type)).toEqual([133, 'workerShutdownComplete']);
    expect(port.close).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  },
);

/**
 * 只在当前连接的最后一次解码恢复失败后报告。自愈、换线程、过期回包和主动关闭
 * 都不代表平台通话结束，通知中保留原 cid 类型和显示容器，不把故障交给服务器释放。
 */
test.each([133, 'workerShutdownComplete', 'error'])(
  '解码 %s 耗尽时先撤销退出线程，再按旧媒体失败入口通知一次',
  async (type) => {
    const { open, callbacks, workers, sdk, links, restfulRequest, read } = mediaPage();
    const cid = '0042';
    const entry = await open({ cid });
    const link = entry.connect;
    const receiver = link.rtpHandleWorker;
    const notify = vi.fn(() => {
      // 记录上级同步回调可见的归属，避免异常隔离吞掉断言。
      return [
        link.videoDecodeWorker,
        entry.videoDecodeWorker,
        entry.capture!.videoWorker,
        read('g_hardwareDecodeSessionCount'),
      ];
    });
    callbacks[4] = notify;
    const original = link.videoDecodeWorker;
    const prior = original.onmessage;
    await original.send({ type: 133, cid });
    const current = link.videoDecodeWorker;
    const deliver = current.onmessage;
    const fail = current.onerror!;
    await prior({ target: original, data: { type, cid } });
    await current.send({ type: 133, cid: 42 });
    expect(notify).not.toHaveBeenCalled();
    if (type === 'error') fail(new Event('error'));
    else await current.send({ type, cid });
    await deliver({ target: current, data: { type: 133, cid } });
    fail(new Event('error'));
    expect(notify.mock.calls).toEqual([
      [
        {
          eventName: 'onMediaNotify',
          rsp: '-1',
          value: { cid, playerContainerID: 'box', desc: '解码线程恢复失败' },
        },
      ],
    ]);
    expect(notify.mock.results[0]!.value).toEqual([null, null, null, 0]);
    expect(link.rtpHandleWorker).toBe(receiver);
    expect(entry.capture!.stop).not.toHaveBeenCalled();
    expect(links.get(cid)).toBe(entry);
    expect(restfulRequest).not.toHaveBeenCalled();
    expect(workers).toHaveLength(3);
    sdk.closeMspPlayerAndDom(cid);
    await vi.advanceTimersByTimeAsync(500);
    expect(notify).toHaveBeenCalledOnce();
    expect(links.size).toBe(0);
    for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
  },
);

/** 退出故障不能让本地采集继续向死线程投递。释放仍按当前连接通知，最后把首个异常交还调用者。 */
test('第二代解码线程终止抛错后仍解绑并仅通知当前通话一次', async () => {
  const { open, callbacks, sdk, read } = mediaPage();
  const entry = await open();
  const link = entry.connect;
  const receiver = link.rtpHandleWorker;
  const notify = vi.fn();
  callbacks[4] = notify;
  await link.videoDecodeWorker.send({ type: 133, cid: 42 });
  const current = link.videoDecodeWorker;
  const exitError = new Error('旧解码线程无法终止');
  current.terminate.mockImplementationOnce(() => {
    throw exitError;
  });
  expect(entry.capture!.videoWorker).toBe(current);
  expect(() => read('recoverFailedDecoder')(link, current)).toThrow(exitError);
  read('recoverFailedDecoder')(link, current);
  expect(entry.capture!.videoWorker).toBeNull();
  expect(current.terminate).toHaveBeenCalledOnce();
  expect(notify).toHaveBeenCalledExactlyOnceWith({
    eventName: 'onMediaNotify',
    rsp: '-1',
    value: { cid: 42, playerContainerID: 'box', desc: '解码线程恢复失败' },
  });
  expect(link.rtpHandleWorker).toBe(receiver);
  expect(entry.capture!.stop).not.toHaveBeenCalled();
  sdk.closeMspPlayerAndDom(42);
  await vi.advanceTimersByTimeAsync(500);
  expect(vi.getTimerCount()).toBe(0);
});

test('解码交接同步失败时兼容旧页面事件表，宿主回调挂断并抛错不影响同号新路', async () => {
  const { open, context, sdk, workers, links } = mediaPage();
  const entry = await open();
  const notify = vi.fn(() => {
    sdk.closeMspPlayerAndDom(42);
    throw new Error('宿主退出');
  });
  context.cloudICP.dispatch.event = { EVENT_LIST: { MSPNotify: { onMediaNotify: notify } } };
  const original = entry.connect.videoDecodeWorker;
  const late = original.onmessage;
  entry.connect.rtpHandleWorker.postMessage.mockImplementationOnce(() => {
    throw new Error('端口交接失败');
  });
  await original.send({ type: 133, cid: 42 });
  expect(notify).toHaveBeenCalledOnce();
  expect(links.size).toBe(0);
  const next = await open();
  await late({ target: original, data: { type: 133, cid: 42 } });
  await vi.advanceTimersByTimeAsync(500);
  expect(links.get(42)).toBe(next);
  expect(next.connect.videoDecodeWorker).toBe(workers.at(-1));
  expect(next.capture!.stop).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledOnce();
});

/** 距上次恢复满 60 秒才开始新一轮计数。连续故障与跨过恢复周期的故障不可合并。 */
test('解码恢复间隔满一分钟重新计数，后续连续失败仍限制三次', async () => {
  const { send, config, read, close, initDecoder } = decoderThread();
  await send(config());
  for (let attempt = 0; attempt < 3; attempt++) {
    read("startWorkerRecovery('test')");
    await vi.advanceTimersByTimeAsync(0);
  }
  await vi.advanceTimersByTimeAsync(60000);
  for (let attempt = 0; attempt < 3; attempt++) {
    read("startWorkerRecovery('test')");
    await vi.advanceTimersByTimeAsync(0);
  }
  expect(initDecoder).toHaveBeenCalledTimes(7);
  expect(close).not.toHaveBeenCalled();
  read("startWorkerRecovery('test')");
  await vi.advanceTimersByTimeAsync(0);
  expect(close).toHaveBeenCalledOnce();
});

/** 摄像头初始化失败不能把包送向未准备好的 WASM。再次下发同规格时要重新绑定，成功后才允许复用。 */
test.each(['非零', '抛错', '回调无效'])('命令 2 初始化%s时不提交实例，归还本次回调并允许重试', async (kind) => {
  const { send, config, camera, initEncoder, read, error } = decoderThread();
  await send(config());
  read(`
    const removed = [];
    let slot = 16;
    wasmInstance.addFunction = () => ++slot;
    wasmInstance.removeFunction = pointer => removed.push(pointer);
  `);
  if (kind === '非零') initEncoder.mockReturnValueOnce(-1);
  if (kind === '抛错')
    initEncoder.mockImplementationOnce(() => {
      throw new TypeError('测试');
    });
  if (kind === '回调无效') read('slot = -1');
  await send(camera);
  expect(read('[g_cameraEncoderIsInit, g_encodeWasmInstance, removed]')).toEqual([
    false,
    null,
    kind === '回调无效' ? [] : [17],
  ]);
  expect(error).toHaveBeenCalledTimes(1);
  initEncoder.mockReturnValue(0);
  await send(camera);
  await send(camera);
  expect(read('[g_cameraEncoderIsInit, g_encodeWasmInstance === wasmInstance]')).toEqual([true, true]);
  expect(initEncoder).toHaveBeenCalledTimes(kind === '回调无效' ? 1 : 2);
  await send({ type: 101 });
});

/** 旧调用在原生初始化栈内遇到停止或新规格，返回成功也只能撤销自己的回调。 */
test.each(['停止', '新规格'])('命令 2 同步遇到%s，旧结果不得重新取得摄像头发送资格', async (stage) => {
  const { send, config, camera, initEncoder, read } = decoderThread();
  await send(config());
  read(`
    const removed = [];
    wasmInstance.addFunction = () => 31;
    wasmInstance.removeFunction = pointer => removed.push(pointer);
  `);
  initEncoder.mockImplementationOnce(() => {
    if (stage === '停止') read('g_decoderRetiring = true; g_initGeneration++');
    else read('g_cameraConfig = { frameWidth: 320, frameHeight: 240, encodeFrameRate: 25 }');
    return 0;
  });
  await send(camera);
  expect(read('[g_cameraEncoderIsInit, g_encodeWasmInstance, removed]')).toEqual([false, null, [31]]);
  await send({ type: 101 });
});

/** 3003/3006 实际送入小写编码名，旧独立宿主也会传负载编号。两种写法都应报告帧自身的编码。 */
test.each([
  { pt: 102, name: 'h264', format: 'H264' },
  { pt: 104, name: 'h265', format: 'H265' },
  { pt: 102, name: 102, format: 'H264' },
  { pt: 104, name: '104', format: 'H265' },
])('透传保留 $name 的原始编码和纯数字字符串 cid，复位后仍一致', async ({ pt, name, format }) => {
  const { send, read, config, subscribe, sample } = decoderThread();
  const options = config();
  await send({ ...options, mspPlayConfig: { ...options.mspPlayConfig, videoPtType: pt, videoFormat: name } });
  await send({ ...subscribe, cid: '0016' });
  const expected = [
    { type: 114, cid: '0016', format: 'PCM' },
    { type: 124, cid: '0016', format },
  ];
  expect(sample()).toEqual(expected);
  read("startWorkerRecovery('test')");
  await vi.advanceTimersByTimeAsync(0);
  expect(sample()).toEqual(expected);
  await send({ type: 101 });
});

test('同线程复位后恢复 114、124 与摄像头参数，最终停止不再重启', async () => {
  const { send, read, config, camera, subscribe, sample, initEncoder, close, messages } = decoderThread();
  await send(config());
  await send(camera);
  await send(subscribe);
  const before = sample();
  expect(before.map((m) => m.type)).toEqual([114, 124]);
  read("startWorkerRecovery('test')");
  await vi.advanceTimersByTimeAsync(0);
  expect(sample()).toEqual(before);
  expect(initEncoder).toHaveBeenCalledTimes(2);
  expect(initEncoder).toHaveBeenLastCalledWith(1, 640, 480, 25);
  const ack = { postMessage: vi.fn(), close: vi.fn() };
  await send({ type: 101 }, [ack]);
  expect(ack.postMessage).toHaveBeenCalledExactlyOnceWith(true);
  expect(read('g_getMediaDataJson')).toBeNull();
  read("startWorkerRecovery('late')");
  expect(close).not.toHaveBeenCalled();
  expect(messages.find((m) => m.type === 133)).toBeUndefined();
});

test('自愈加载期间关闭订阅，不得从故障前的快照复活', async () => {
  const { send, config, subscribe, read, sample } = decoderThread();
  await send(config());
  await send(subscribe);
  read("startWorkerRecovery('test')");
  await send({ ...subscribe, switch: '0' });
  await vi.advanceTimersByTimeAsync(0);
  expect(sample()).toEqual([{ type: 114, cid: undefined, format: undefined }]);
});

test.each(['明确不支持', '拒绝', '配置失败'])(
  '线程原生解码探测%s，当次初始化直接输出 I420 并通知页面',
  async (reason) => {
    const { config, send, supports, configure, initDecoder, messages, read } = decoderThread();
    if (reason === '明确不支持') supports.mockResolvedValue({ supported: false });
    if (reason === '拒绝') supports.mockRejectedValue(new Error('拒绝查询'));
    if (reason === '配置失败') {
      configure.mockImplementation(() => {
        throw new TypeError('配置错误');
      });
    }
    await send(config(true));
    expect(initDecoder).toHaveBeenCalledExactlyOnceWith(0, 1, 1, 1);
    expect(messages.filter((item) => item.type === 132)).toEqual([{ type: 132, cid: 42, tier: 2 }]);
    expect(read('g_decodeTier')).toBe(2);
  },
);

test('原生能力一直无结果，三秒后本路使用 WASM，迟到支持结果不再抢占', async () => {
  const { config, send, supports, configure, initDecoder } = decoderThread();
  let resolveProbe!: (result: { supported: boolean }) => void;
  supports.mockReturnValue(
    new Promise((resolve) => {
      resolveProbe = resolve;
    }),
  );
  const pending = send(config(true));
  await vi.advanceTimersByTimeAsync(3000);
  expect(initDecoder).toHaveBeenCalledExactlyOnceWith(0, 1, 1, 1);
  resolveProbe({ supported: true });
  await pending;
  expect(configure).not.toHaveBeenCalled();
});

test('编码入口异常只输出阶段、编号和异常类别，不能携带业务数据', async () => {
  const { config, send, camera, initEncoder, error } = decoderThread();
  await send(config());
  initEncoder.mockImplementation(() => {
    throw new TypeError('private-audio');
  });
  await send(camera);
  const text = JSON.stringify(error.mock.calls);
  expect(text).toContain('TypeError');
  expect(text).toContain('type=2');
  expect(text).toContain('initializeCamera');
  expect(text).not.toContain('private-audio');
});

/** 注入三个不同来源的原生错误，不能透出音视频内容或自定义异常名，也不能因限频跳过后续处理。 */
test('音频送包、视频解复用和统计读取分别限制诊断，只保留固定阶段和异常类别', async () => {
  const { read, send, config, error, warn } = decoderThread();
  await send(config());
  read(`
    let attempts = 0;
    decoderInput.push = () => { attempts++; throw new RangeError('private-audio'); };
    wasmInstance._GetVideoStatistics = () => { throw { name: 'private-statistics' }; };
    Object.defineProperty(wasmInstance, 'HEAP8', { get() { throw new TypeError('private-picture'); } });
    const fail = () => {
      pushAudioRtpToWasm(new Uint8Array(12));
      handleDemuxData(0, 6, 1, 3600);
      return GetVideoInfo(42);
    };
  `);
  expect(read('fail(); fail()')).toBeNull();
  expect(read('attempts')).toBe(2);
  expect(warn.mock.calls).toEqual([['[W.Decoder][pushAudioRtpToWasm] RangeError']]);
  expect(error.mock.calls).toEqual([['[W.Decoder][handleDemuxData] TypeError'], ['[W.Decoder][GetVideoInfo] Error']]);
  vi.advanceTimersByTime(5000);
  read('console.error = console.warn = () => { throw new Error("日志不可用"); }');
  expect(read('fail()')).toBeNull();
  expect(read('attempts')).toBe(3);
});

/** 用同步拒绝模拟端口已关闭、视频帧转移失败。日志不能包含异常正文，失败的帧仍归还本地句柄。 */
test('输出失败按 11、115、133 分别限频，异常名称脱敏且不触发降级', async () => {
  const { send, config, error, port, read, messages } = decoderThread();
  port.postMessage.mockImplementation(() => {
    throw new DOMException('private-port', 'InvalidStateError');
  });
  await send(config(true));
  messages.length = 0;
  read(`
    let closed = 0;
    const decoder = webVideoCodecsDecoder;
    const deliver = () => decoder.acceptFrame({timestamp: 90, close: () => closed++}, decoder.generation);
    self.postMessage = () => { throw {name: 'DataCloneError', message: 'private-video'}; };
    deliver();
    deliver();
  `);
  // 退出通知的分类必须独立于就绪失败。宿主自定义错误名也可能含有用户数据。
  port.postMessage.mockImplementation(() => {
    throw { name: 'private-name', message: 'private-message' };
  });
  read('sendDataToRtpWorker({type:133});sendDataToRtpWorker({type:133})');
  vi.advanceTimersByTime(4999);
  read('deliver()');
  expect(error.mock.calls).toEqual([
    ['[W.Decoder][sendDataToRtpWorker] type=11 InvalidStateError'],
    ['[W.Decoder][handleFrame] type=115 DataCloneError'],
    ['[W.Decoder][sendDataToRtpWorker] type=133 Error'],
  ]);
  vi.advanceTimersByTime(1);
  read('deliver()');
  expect(error).toHaveBeenCalledTimes(4);
  expect(error).toHaveBeenLastCalledWith('[W.Decoder][handleFrame] type=115 DataCloneError');
  expect(read('closed')).toBe(4);
  expect(read('g_demuxInFlight || g_degradeTriggered || g_wasmFallbackRequested')).toBe(false);
  expect(messages).toEqual([]);
});

/** 旧 WASM 会将 SPS 或 VPS 的独立回调也标成 5 或 19。只有真正的图像切片才能恢复本地预览。 */
test.each([102, 104] as const)('PT %i 独立参数集保持原透传，不能解除等关键帧或触发首帧超时', async (pt) => {
  const { send, config, read, subscribe, messages } = decoderThread();
  await send(config());
  await send(subscribe);
  messages.length = 0;
  read(`
    g_videoPtType=${pt};g_waitKeyFrame=true;g_waitKeyStartMs=performance.now();g_missingReference=true;
    const calls=[];webVideoCodecsDecoder={readyFlag:true,getDecodeQueueSize:()=>0,
    decode:(bytes,time,key)=>calls.push({bytes:[...bytes],time,key})};
  `);
  /** 只替换本地堆视图，先发各自独立的参数集，再发预测帧和真正的独立画面。 */
  const packet = (nal: number, kind: number, stamp: number) => {
    const part = pt === 102 ? [0, 0, 1, nal, 42] : [0, 0, 0, 1, nal << 1, 1, 42];
    read(
      'wasmInstance.HEAP8=new Int8Array([' +
        part +
        ']);handleDemuxData(0,' +
        part.length +
        ',' +
        kind +
        ',' +
        stamp +
        ')',
    );
    return part;
  };
  const keyType = pt === 102 ? 5 : 19;
  const parameters = pt === 102 ? [7, 8] : [32, 33, 34];
  const saved = parameters.flatMap((nal) => packet(nal, keyType, 1800 + nal));
  expect(read('calls.length')).toBe(0);
  expect(read('g_waitKeyFrame && g_missingReference && !g_firstKeyFrameFedMs')).toBe(true);
  expect(messages.filter((m) => m.type === 124)).toHaveLength(parameters.length);
  packet(1, 1, 3600);
  expect(read('calls.length')).toBe(0);
  const picture = packet(pt === 102 ? 5 : 20, pt === 102 ? 5 : 20, 7200);
  expect(read('calls')).toEqual([{ bytes: [...saved, ...picture], time: 7200, key: true }]);
  expect(read('g_waitKeyFrame || g_missingReference')).toBe(false);
  const exposed = messages.filter((m) => m.type === 124) as { data?: Int8Array }[];
  expect(exposed).toHaveLength(parameters.length + 1);
  expect(Array.from(exposed.at(-1)!.data!)).toEqual(picture);
  packet(1, 1, 10800);
  expect(read('calls[1].key')).toBe(false);
  expect(read('calls[1].bytes.length')).toBe(picture.length);
});

/** 在已起播的 H.264 预览上拒绝控制台输出。只记录真实的 124 和解码调用，核对原始先后顺序。 */
async function demuxWithFailingConsole() {
  const { send, config, read, subscribe, error } = decoderThread();
  await send(config());
  await send(subscribe);
  read(`
    previewAccess.inspect(new Uint8Array(wasmInstance.HEAP8), true);
    let depth = 1;
    const trace = [];
    self.postMessage = (data) => trace.push(data.type);
    webVideoCodecsDecoder = {
      readyFlag: true, getDecodeQueueSize: () => depth,
      decode: (bytes, time, key) => trace.push(key ? 'IDR' : 'P')
    };
    const picture = (key) => {
      wasmInstance.HEAP8[3] = key ? 0x65 : 0x41;
      handleDemuxData(0, 6, key ? 5 : 1, 3600);
    };
    console.info = console.warn = () => { throw new Error('console disabled'); };
  `);
  return { read, error };
}

/** 首次过载和回落后再次过载都不能让失败的告警跳过参考帧检查。 */
test('高水位日志抛错仍丢弃预测帧，下一张关键帧先透传再送解码', async () => {
  const { read, error } = await demuxWithFailingConsole();
  read('depth=51;picture(false);depth=1;picture(false);depth=51;picture(false)');
  expect(read('trace')).toEqual([]);
  expect(read('g_missingReference && g_realtimeDropCount === 3')).toBe(true);
  read('depth=1;picture(true);picture(false)');
  expect(read('trace')).toEqual([124, 'IDR', 124, 'P']);
  expect(error).not.toHaveBeenCalled();
});

/** 由原 127 入口开始等待，严格超过五秒才允许旧超时分支工作。两种结束日志均不能吞掉恢复帧。 */
test.each(['关键帧', '超时'])('127 等待结束日志抛错仍按原顺序恢复，%s', async (reason) => {
  const { read, error } = await demuxWithFailingConsole();
  read('workerPort.onmessage({data:{type:127}}); picture(false)');
  vi.advanceTimersByTime(5000);
  read('picture(false)');
  expect(read('trace')).toEqual([]);
  if (reason === '超时') vi.advanceTimersByTime(1);
  read(reason === '超时' ? 'picture(false)' : 'picture(true)');
  expect(read('trace')).toEqual([124, reason === '超时' ? 'P' : 'IDR']);
  expect(read('g_waitKeyFrame')).toBe(false);
  expect(error).not.toHaveBeenCalled();
});

/** 缺失参考时持续输入预测帧，确认 5 秒是本地提示边界，透传和预览仍需等实际随机访问点。 */
test('过载后只来预测帧时每 5 秒最多提示一次，关键帧恢复压缩透传并重新计时', async () => {
  const { send, config, read, subscribe, messages, warn } = decoderThread();
  await send(config());
  await send(subscribe);
  messages.length = 0;
  read(`
    g_decodeTier = 0;
    g_firstFrameOut = true;
    previewAccess.inspect(new Uint8Array(wasmInstance.HEAP8), true);
    const decoded = [];
    let depth = 51;
    webVideoCodecsDecoder = {
      readyFlag: true, getDecodeQueueSize: () => depth, decode: (bytes, time, key) => decoded.push([time, key])
    };
    const predict = (time = 3600) => { wasmInstance.HEAP8[3] = 0x41; handleDemuxData(0, 6, 1, time); };
    predict();
    depth = 1;
  `);
  // 排除原有的过载起始警告。即使已经回落到一帧，跳过的预测帧仍可能是后续画面的参考。
  warn.mockClear();
  vi.advanceTimersByTime(4999);
  read('predict()');
  expect(warn).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  read('predict();predict();checkDecodeHealth()');
  expect(warn).toHaveBeenCalledExactlyOnceWith('[W.Decoder][MissingReference] waiting for key frame', {
    waitedMs: 5000,
    queueFrames: 1,
  });
  vi.advanceTimersByTime(5000);
  expect(warn).toHaveBeenCalledOnce();
  // 即使宿主的控制台拒绝输出，仍须保留缺失标记。不能到时投递残链或触发软件降级。
  warn.mockImplementationOnce(() => {
    throw new Error('console disabled');
  });
  read('predict();checkDecodeHealth()');
  expect(warn).toHaveBeenCalledTimes(2);
  expect(read('g_missingReference && !g_realtimeDropping')).toBe(true);
  expect(read('decoded')).toEqual([]);
  expect(messages).toEqual([]);

  // 同一批字节通过真实订阅产生 124，预览从 IDR 开始恢复，下一轮过载不继承旧等待时间。
  read('wasmInstance.HEAP8[3]=0x65;handleDemuxData(0,6,5,7200);predict(10800)');
  expect(read('decoded')).toEqual([
    [7200, true],
    [10800, false],
  ]);
  // VM 的数组原型与接收端不同，按跨线程消息的结构化克隆语义检查类型、字段与完整压缩字节。
  expect(structuredClone(messages)).toEqual([
    { type: 124, cid: 42, format: 'H264', data: new Int8Array([0, 0, 1, 0x65, 5, 7]) },
    { type: 124, cid: 42, format: 'H264', data: new Int8Array([0, 0, 1, 0x41, 5, 7]) },
  ]);
  vi.advanceTimersByTime(5000);
  read('depth=51;predict();depth=1');
  warn.mockClear();
  vi.advanceTimersByTime(4999);
  read('predict()');
  expect(warn).not.toHaveBeenCalled();
});

test('队列下降后仅在参考链完整时继续，长关键帧间隔不会被误判成解码停滞', async () => {
  const { send, read, config } = decoderThread();
  await send(config());
  read(
    'g_decodeTier=0;g_firstFrameOut=true;g_lastOutputMs=-50000;previewAccess.inspect(new Uint8Array(wasmInstance.HEAP8),true);let depth=51;let count=0;webVideoCodecsDecoder={readyFlag:true,getDecodeQueueSize:()=>depth,decode:()=>count++}',
  );
  // 原生模块的标记不一定代表图像类型。用真实 H.264 头表示 P 和 IDR，不能一律塞 SPS。
  read('wasmInstance.HEAP8[3]=0x41;handleDemuxData(0,6,1,1);depth=1;handleDemuxData(0,6,1,2)');
  expect(read('g_realtimeDropping')).toBe(false);
  expect(read('count')).toBe(0);
  read('wasmInstance.HEAP8[3]=0x65;handleDemuxData(0,6,5,3);wasmInstance.HEAP8[3]=0x41;handleDemuxData(0,6,1,4)');
  expect(read('count')).toBe(2);
  // 高水位收到关键帧，下一帧已回落。中间没有丢包时不应多等一个 GOP。
  read(
    'depth=51;wasmInstance.HEAP8[3]=0x65;handleDemuxData(0,6,5,5);depth=1;wasmInstance.HEAP8[3]=0x41;handleDemuxData(0,6,1,6)',
  );
  expect(read('count')).toBe(4);
});

/**
 * 模块已经加载并接好端口，但 WebSocket 还未打开，线程尚未收到 1 号配置和正式 cid。
 * 此时内部故障由 self.onerror 接管，页端不会再收到加载失败事件，必须能用真实退出消息认出这只线程。
 */
test.each([false, true])('线程在收到初始配置前自行退出，挂断优先 %s', async (cancelled) => {
  const original = decoderThread();
  expect(original.read("self.onerror('初始化前故障')")).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(original.close).toHaveBeenCalledOnce();
  expect(original.messages.map((message) => message.type)).toEqual([133, 'workerShutdownComplete']);
  const { start, value, workers, sdk, links, read } = mediaPage();
  await start({ value });
  const [rtp, decoder] = workers;
  for (const message of original.messages) await decoder!.send(message);
  expect(workers).toHaveLength(2);
  if (cancelled) sdk.closeMspPlayerAndDom(value.cid);
  await rtp!.send({ type: 5, cid: value.cid });
  await vi.advanceTimersByTimeAsync(0);
  expect(workers).toHaveLength(cancelled ? 2 : 3);
  expect(decoder!.postMessage.mock.calls.some(([message]) => message.type === 1)).toBe(false);
  if (!cancelled) {
    const current = links.get(value.cid)!;
    expect(current.connect.rtpHandleWorker).toBe(rtp);
    expect(current.videoDecodeWorker).toBe(workers[2]);
    expect(current.capture!.videoWorker).toBe(workers[2]);
    expect(current.player.mount).toHaveBeenCalledOnce();
    sdk.closeMspPlayerAndDom(value.cid);
  }
  await vi.advanceTimersByTimeAsync(500);
  expect(read('g_hardwareDecodeSessionCount')).toBe(0);
  expect(links.size).toBe(0);
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});

/** 仅 1 号配置发送前允许初始数字 0。已赋号后，数字 0、同值字符串或旧对象的退出通知均无效。 */
test('初始 cid 只在当前线程尚未收到配置前有效，单独的 133 也能触发一次重建', async () => {
  const { start, value, workers, links, sdk } = mediaPage();
  await start({ value });
  await workers[1]!.send({ type: 133, cid: 0 });
  await workers[0]!.send({ type: 5, cid: value.cid });
  await vi.advanceTimersByTimeAsync(0);
  expect(workers).toHaveLength(3);
  const active = workers[2]!;
  for (const cid of [0, String(value.cid)]) await active.send({ type: 133, cid });
  expect(links.get(value.cid)?.videoDecodeWorker).toBe(active);
  expect(active.terminate).not.toHaveBeenCalled();
  sdk.closeMspPlayerAndDom(value.cid);
  await vi.advanceTimersByTimeAsync(500);
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});

/** 脚本加载失败既可能早于 WebSocket 打开，也可能晚于整个媒体登记，均只允许一次本地重建。 */
test.each([true, false])('解码脚本加载失败，发生在开通前 %s，二次失败和旧错误不重复换代', async (early) => {
  const { workers, links, sdk, start, value, read } = mediaPage();
  await start({ value });
  const [rtp, decoder] = workers;
  const fail = decoder!.onerror!;
  if (early) fail(new Event('error'));
  expect(workers).toHaveLength(2);
  await rtp!.send({ type: 5, cid: value.cid });
  await vi.advanceTimersByTimeAsync(0);
  if (!early) fail(new Event('error'));
  const entry = links.get(value.cid)!;
  expect(workers).toHaveLength(3);
  expect(entry.connect.rtpHandleWorker).toBe(rtp);
  expect(entry.videoDecodeWorker).toBe(workers[2]);
  expect(entry.capture!.videoWorker).toBe(workers[2]);
  expect(entry.player.mount).toHaveBeenCalledOnce();
  expect(decoder!.terminate).toHaveBeenCalledOnce();
  expect(read('g_hardwareDecodeSessionCount')).toBe(0);
  fail(new Event('error'));
  expect(entry.videoDecodeWorker).toBe(workers[2]);
  workers[2]!.onerror!(new Event('error'));
  expect(entry.videoDecodeWorker).toBeNull();
  expect(entry.capture!.videoWorker).toBeNull();
  expect(entry.capture!.stop).not.toHaveBeenCalled();
  expect(workers).toHaveLength(3);
  sdk.closeMspPlayerAndDom(value.cid);
  await vi.advanceTimersByTimeAsync(500);
  expect(links.size).toBe(0);
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce();
});

/** 从浏览器错误入口开始自愈时，要阻止同一个运行时错误冒泡到页端并提前消耗额外的换代名额。 */
test('线程能处理的运行异常不交给页端重建，也不记录应用错误正文', async () => {
  const { send, config, read, initDecoder, error } = decoderThread();
  await send(config());
  expect(read("self.onerror('测试原始错误正文')")).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(initDecoder).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(error.mock.calls)).not.toContain('测试原始错误正文');
});

test.each([133, 'workerShutdownComplete'])(
  '故障 %s 原位换一次解码线程，旧事件、重复故障和挂断不能重建第二次',
  async (type) => {
    const { open, sdk, workers, links, read } = mediaPage();
    const entry = await open();
    const decoder = entry.connect.videoDecodeWorker;
    const old = decoder.onmessage;
    sdk.setMediaMode({ value: { cid: 42, type: '2', switch: '1' } });
    await decoder.send({ type, cid: 42 });
    const next = entry.connect.videoDecodeWorker;
    expect(next).not.toBe(decoder);
    expect(entry.connect.rtpHandleWorker).toBe(workers[0]);
    expect(next.postMessage.mock.calls.map(([data]) => data.type)).toEqual([3, 1, 122]);
    await old({ data: { type: 'workerShutdownComplete' }, target: decoder });
    expect(workers).toHaveLength(3);
    expect(entry.capture!.stop).not.toHaveBeenCalled();
    expect(read('g_hardwareDecodeSessionCount')).toBe(0);
    await next.send({ type: 133, cid: 42 });
    expect(workers).toHaveLength(3);
    expect(entry.videoDecodeWorker).toBeNull();
    expect(entry.capture!.videoWorker).toBeNull();
    expect(links.get(42)).toBe(entry);
    sdk.closeMspPlayerAndDom(42);
    await vi.advanceTimersByTimeAsync(500);
    expect(links.size).toBe(0);
    for (const w of workers) expect(w.terminate).toHaveBeenCalledOnce();
  },
);

/**
 * 满屏监控遇到同一批解码故障。倒序交接时一路收包线程拒收新端口，其余路仍须各自恢复。
 * 所有窗口使用相同的帧序号，专门检查回执归属、旧代帧关闭和硬件偏好名额，避免只核对汇总数量。
 */
test('16 路同时收到 133，单路交接失败不影响其余窗口，旧帧与迟到退出不能驱动新代', async () => {
  const { open, sdk, workers, players, links, read } = mediaPage();
  const wall = [];
  const rejected = 8;
  for (let cid = 1; cid <= 16; cid++) {
    const row = await open({ cid, call: { callType: 4 }, windowInfos: { playerContainerID: 'box-' + cid } });
    const { rtpHandleWorker: receiver, videoDecodeWorker: original } = row.connect;
    wall.push({ cid, row, receiver, original, deliver: original.onmessage });
    if (cid === rejected) {
      receiver.postMessage.mockImplementationOnce(() => {
        throw new Error('模拟收包线程拒收替换端口');
      });
    }
  }
  expect(read('g_hardwareDecodeSessionCount')).toBe(16);
  // 不推进时钟，模拟浏览器在同一批任务里逐路报告退出，再补上原字符串和最后一张 115。
  for (const { cid, original } of wall.reverse()) await original.send({ type: 133, cid });
  expect(workers).toHaveLength(48);
  expect(read('g_hardwareDecodeSessionCount')).toBe(0);
  for (const { cid, row, receiver, original, deliver } of wall) {
    const close = vi.fn();
    await deliver({ data: { type: 'workerShutdownComplete' }, target: original });
    await deliver({ data: { type: 115, seq: 1, frameDecData: { close } }, target: original });
    expect(close).toHaveBeenCalledOnce();
    expect(original.postMessage).toHaveBeenCalledWith({ type: 131, seq: 1 });
    expect(original.terminate).toHaveBeenCalledOnce();
    expect(row.player.handleFrame).not.toHaveBeenCalled();
    expect(row.connect.rtpHandleWorker).toBe(receiver);
    expect(receiver.terminate).not.toHaveBeenCalled();
    if (cid === rejected) {
      expect(row.videoDecodeWorker).toBeNull();
      expect(row.connect.videoDecodeWorker).toBeNull();
      continue;
    }
    const active = row.connect.videoDecodeWorker;
    expect(row.videoDecodeWorker).toBe(active);
    expect(active.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 1, cid }));
    await active.send({ type: 112, seq: 1, data: new Uint8Array(6), size: 6, width: 2, height: 2 });
    expect(active.postMessage).toHaveBeenCalledWith({ type: 130, seq: 1 });
    expect(row.player.handleYUVData).toHaveBeenCalledOnce();
  }
  // 失败路仍能按原编号主动重开。其旧线程超时退出时，不能扣减这次新申请的硬件偏好。
  sdk.closeMspPlayerAndDom(rejected);
  const reopened = await open({ cid: rejected, call: { callType: 4 } });
  await vi.advanceTimersByTimeAsync(500);
  expect(links.size).toBe(16);
  expect(links.get(rejected)).toBe(reopened);
  expect(read('g_hardwareDecodeSessionCount')).toBe(1);
  for (const { cid } of wall) sdk.closeMspPlayerAndDom(cid);
  await vi.advanceTimersByTimeAsync(500);
  expect(links.size).toBe(0);
  expect(read('g_hardwareDecodeSessionCount')).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  expect(workers).toHaveLength(50);
  for (const thread of workers) expect(thread.terminate).toHaveBeenCalledOnce();
  for (const player of players) expect(player.stop).toHaveBeenCalledOnce();
});

test('128 正常降档沿用最后一次订阅，主动关闭后再换代不重放', async () => {
  const { open, sdk } = mediaPage();
  const { connect } = await open();
  Object.assign(connect, { mspPlayConfig: { decodeMode: 1 } });
  sdk.setMediaMode({ value: { cid: 42, type: '1', switch: '1' } });
  await connect.videoDecodeWorker.send({ type: 128 });
  expect(connect.videoDecodeWorker.postMessage).toHaveBeenCalledWith({
    type: 122,
    cid: 42,
    dataType: '1',
    switch: '1',
  });
  sdk.setMediaMode({ value: { cid: 42, type: '1', switch: '0' } });
  await connect.videoDecodeWorker.send({ type: 133, cid: 42 });
  expect(connect.videoDecodeWorker.postMessage.mock.calls.map(([m]) => m.type)).not.toContain(122);
});

/**
 * 原端口在自愈期间仍在发送。阻塞一次工厂，再给新堆装最小输入观察器。
 * 调用真实的 12 字节头检查、类型判断、计龄、堆写入和释放，不依赖私有数组结构。
 */
test.each(['数量上限', '超过时限', '换端口', '挂断'])(
  '解码器内部自愈只补最近十包和 200 ms 内的语音，%s',
  async (outcome) => {
    const { send, config, wasm, read } = decoderThread();
    await send(config());
    const bytes = new Int8Array(1600);
    const allocate = vi.fn(() => 1);
    const submitted: number[] = [];
    const free = vi.fn();
    const initial = wasm.mock.results[0]!;
    if (initial.type !== 'return') throw new Error('模拟解码器首次加载未完成');
    const heap = {
      ...(await initial.value),
      HEAP8: bytes,
      _malloc: allocate,
      _free: free,
      _PushVideoRTPPacket: (cid: number, at: number, size: number) => {
        expect([cid, at, size]).toEqual([42, 1, 13]);
        submitted.push(bytes[at + 12]!);
      },
    };
    let resume!: () => void;
    wasm.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resume = () => resolve(heap);
        }),
    );
    // 与真实解码端共用受控的 performance.now，测试期间仅推进假时钟。
    read("startWorkerRecovery('controlled')");
    await vi.advanceTimersByTimeAsync(0);
    const deliver = read('receiveDecoderPacket');
    /** 在固定头之后写一个标记字节，以验证只补原包、没有重复或错序。 */
    function packet(id: number, type: number) {
      const data = new Uint8Array(13);
      data[0] = 128;
      data[1] = type;
      data[12] = id;
      deliver(data.buffer);
    }
    for (let id = 0; id < 12; id++) packet(id, [0, 8, 114, 128, 136, 242][id % 6]!);
    let expected: number[] = [];
    if (outcome === '超过时限') {
      // 队首第 11 号仍在数量上限内，但已经 220 ms。其余九包只有 100 ms。
      await vi.advanceTimersByTimeAsync(120);
      for (let id = 12; id <= 20; id++) packet(id, 8);
      expected = [12, 13, 14, 15, 16, 17, 18, 19, 20];
      await vi.advanceTimersByTimeAsync(100);
    } else if (outcome === '数量上限') {
      // 有无 marker 的三种音频都认可，刚好 200 ms 仍有效。
      expected = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      await vi.advanceTimersByTimeAsync(200);
    }
    // 视频、过短和过长的输入不能占用语音名额。
    packet(21, 102);
    packet(22, 104);
    deliver(new ArrayBuffer(7));
    deliver(new ArrayBuffer(1501));
    if (outcome === '换端口') await send({ type: 3, port: { start: vi.fn(), postMessage: vi.fn(), close: vi.fn() } });
    const closing = outcome === '挂断' ? send({ type: 101 }, [{ postMessage: vi.fn(), close: vi.fn() }]) : undefined;
    resume();
    await closing;
    await vi.advanceTimersByTimeAsync(0);
    expect(submitted).toEqual(expected);
    // 同步音频只借一次专用输入区，未补包的替代端口不申请内存。只有本代停止才会退还。
    expect(allocate).toHaveBeenCalledTimes(expected.length ? 1 : 0);
    expect(free).not.toHaveBeenCalled();
    if (outcome !== '挂断') await send({ type: 101 }, [{ postMessage: vi.fn(), close: vi.fn() }]);
    expect(free).toHaveBeenCalledTimes(expected.length ? 1 : 0);
  },
);
