/**
 * 独立多窗口 .090 页端共享 WASM 回归。使用实际 G.711 A 律解码与静音 Web Audio 输出，
 * 核对同号重开、两路交替停止、回调中挂断和加载途中取消。只保存计数，不保存媒体数据和播放器引用。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { playerBaseline, playerPath } from '../../build/player-candidate';
import { installCameraProbe, type CameraProbeWindow } from './camera-probe';
import { verifyVoiceOwners } from './sdk-voice-owners';

type Decoder = {
  HEAP8: Int8Array;
  _malloc: (bytes: number) => number;
  _free: (ptr: number) => void;
  addFunction: (callback: (...args: number[]) => void, signature: string) => number;
  _InitDecoder: (mode: number, video: number, audio: number, demux: number) => void;
};
type Player = {
  play: (packet: ArrayBuffer) => void;
  stop: () => unknown;
  setMediaMode: (
    params: object,
    notify: (event: { value: { cid: number; data: Uint8Array; format: string } }) => void,
  ) => void;
  pcmPlayer: { audioCtx: AudioContext };
  _pendingRtp?: ArrayBuffer[] | null;
};
interface Runtime extends Window {
  MSP_GLOBAL_WASM_INSTANCE?: Decoder;
  MSP_GLOBAL_WASM_INSTANCE_PROMISE?: Promise<Decoder>;
  decoderRefs?: WeakRef<Player>[];
}

/** 每个页面只运行一次。原型与脚本保持不变，只旁观当前 WASM 模块实际登记的函数表下标。 */
async function runDecoderCycles({ url, rounds }: { url: string; rounds: number }) {
  const host = window as unknown as Runtime;
  const media = await import(url);
  const wasm: Decoder = await media.loadWasm();
  // 线性内存长度只能看见扩容，不能说明分配器内部有多少未释放空间。
  const heapBefore = wasm.HEAP8.byteLength;
  const add = wasm.addFunction;
  const init = wasm._InitDecoder;
  const slots = new Set<number>();
  const signatures: Record<string, number> = {};
  const refs: WeakRef<Player>[] = [];
  host.decoderRefs = refs;
  let initializations = 0;
  let plays = 0;
  let stops = 0;
  let opened = 0;
  let closed = 0;
  let notices = 0;
  let invalid = 0;
  let expected = 0;
  let interrupted = false;
  const active = new Set<Player>();
  wasm.addFunction = function (callback, signature) {
    const index = add.call(this, callback, signature);
    slots.add(index);
    signatures[signature] = (signatures[signature] ?? 0) + 1;
    return index;
  };
  wasm._InitDecoder = function (mode, video, audio, demux) {
    if (![video, audio, demux].every((index) => slots.has(index))) invalid++;
    initializations++;
    return init.call(this, mode, video, audio, demux);
  };

  /** 停止后等待浏览器音频上下文真正关闭，不靠清空成员变量判断。 */
  async function stop(player: Player) {
    const context = player.pcmPlayer.audioCtx;
    active.delete(player);
    const result = player.stop();
    const deadline = performance.now() + 2000;
    while (context.state !== 'closed' && performance.now() < deadline) await new Promise((done) => setTimeout(done, 5));
    if (context.state === 'closed') closed++;
    return result;
  }

  /** generation 区分同一 cid 的不同会话。借用现有音量入口静音，禁止设备采集。 */
  function open(cid: number, generation: number, interrupt = false) {
    const player: Player = new media.MspPlayer({
      rtpConfig: { cid },
      showControls: false,
      audioDecodedInWorker: false,
      onStop: () => stops++,
      onPlay: () => plays++,
      playerConfig: {
        audioConfig: { inputCodec: 'Int16', channels: 1, sampleRate: 8000, flushTime: 20, audioVolume: 0 },
        playConfig: { decodeType: true, systemType: 'window' },
        mediaMode: { audio: true, video: false },
      },
    });
    active.add(player);
    refs.push(new WeakRef(player));
    opened++;
    player.setMediaMode({ value: { cid } }, ({ value }) => {
      notices++;
      const data = value.data;
      if (generation !== expected || value.cid !== cid || value.format !== 'PCM' || data.length !== 320) invalid++;
      // 每包应为 160 个 +8 的小端采样。检查所有字节，避免只核对第一个点而漏掉坏包。
      if (data.some((byte, i) => byte !== (i % 2 === 0 ? 8 : 0))) invalid++;
      if (interrupt) {
        interrupted = true;
        closing = stop(player);
      }
    });
    return player;
  }

  let closing: Promise<unknown> | undefined;
  /** 构造一包 20 ms 的 PCMA。每次 play 都在同一调用栈完成回调，不能用下一次的回执补齐。 */
  function send(player: Player, generation: number) {
    const packet = new Uint8Array(172);
    packet[0] = 0x80;
    packet[1] = 8;
    const view = new DataView(packet.buffer);
    view.setUint16(2, notices + 1);
    view.setUint32(4, 1000 + notices * 160);
    view.setUint32(8, 123456);
    packet.fill(0xd5, 12);
    expected = generation;
    const before = notices;
    player.play(packet.buffer);
    if (notices !== before + 1) invalid++;
  }

  try {
    // 每轮先停当前路并恢复前一路，再停非当前路。两轮间复用 cid，任何串代都应计错。
    for (let round = 0; round < rounds; round++) {
      const id = 3 * round + 1;
      const first = open(701, id);
      send(first, id);
      const second = open(702, id + 1);
      send(second, id + 1);
      await stop(second);
      send(first, id);
      const third = open(702, id + 2);
      await stop(first);
      send(third, id + 2);
      await stop(third);
    }
    // 透传回调可以同步结束点呼。原件返回时还会尝试给已经销毁的 PCM 播放器喂数据。
    const interruptedId = 3 * rounds + 1;
    const interrupt = open(701, interruptedId, true);
    let errorName = '';
    try {
      send(interrupt, interruptedId);
    } catch (error) {
      errorName = (error as Error).name;
    }
    await closing;
    const next = open(701, interruptedId + 1);
    send(next, interruptedId + 1);
    await stop(next);

    // 清空本页预热引用并延后模块返回。未完成初始化的 stop 仍返回原 Error，不得新增成功回调。
    delete host.MSP_GLOBAL_WASM_INSTANCE;
    let resolve!: (value: Decoder) => void;
    host.MSP_GLOBAL_WASM_INSTANCE_PROMISE = new Promise((done) => {
      resolve = done;
    });
    const early = open(701, interruptedId + 2);
    for (let i = 0; i < 201; i++) early.play(new ArrayBuffer(172));
    const buffered = early._pendingRtp?.length;
    const failed = (await stop(early)) instanceof Error;
    resolve(wasm);
    await new Promise((done) => setTimeout(done, 0));
    const retained = early._pendingRtp?.length ?? 0;
    return {
      heapBefore,
      heapAfter: wasm.HEAP8.byteLength,
      opened,
      closed,
      slots: slots.size,
      signatures,
      initializations,
      plays,
      stops,
      notices,
      invalid,
      interrupted,
      errorName,
      buffered,
      retained,
      failed,
    };
  } finally {
    host.MSP_GLOBAL_WASM_INSTANCE = wasm;
    delete host.MSP_GLOBAL_WASM_INSTANCE_PROMISE;
    wasm.addFunction = add;
    wasm._InitDecoder = init;
    for (const player of active) await stop(player);
  }
}

/**
 * 在完整页端实验内验证同步异常与重入。第二位消费者在 PCM 回调中关闭自己，并让第一位立即送包。
 * 退出旧栈之前要完成第一位输出。旧错误仍以同一对象返回，随后再开同号也必须可收音。
 */
async function nestedDecoder(url: string) {
  const { MspPlayer, loadWasm } = await import(url);
  const wasm: Decoder = await loadWasm();
  const order: string[] = [];
  const heap = wasm.HEAP8;
  const initial = heap.byteLength;
  let verified = 0;
  const failure = new Error('上级同步中断');
  const players = new Set<Player>();
  const contexts: AudioContext[] = [];
  const data = new Uint8Array(172).fill(0xd5);
  data[0] = 128;
  data[1] = 8;
  const header = new DataView(data.buffer);
  header.setUint32(8, 8911);
  let sequence = 0;

  /** 只出本机一包 20 ms 的 A 律数据，每次新建输入避免嵌套时改变外层字节。 */
  function send(player: Player) {
    header.setUint16(2, ++sequence);
    header.setUint32(4, sequence * 160);
    player.play(data.slice().buffer);
  }

  function stop(player: Player) {
    if (!players.delete(player)) return;
    player.stop();
  }

  /** 三个播放器都使用安静的同一套参数。只允许收到本路完整的 320 字节 PCM。 */
  function open(id: number, label: string, notify?: () => void) {
    const player: Player = new MspPlayer({
      rtpConfig: { cid: id },
      showControls: false,
      audioDecodedInWorker: false,
      playerConfig: {
        audioConfig: { inputCodec: 'Int16', channels: 1, sampleRate: 8000, flushTime: 20, audioVolume: 0 },
        playConfig: { decodeType: true, systemType: 'window' },
        mediaMode: { audio: true, video: false },
      },
    });
    players.add(player);
    contexts.push(player.pcmPlayer.audioCtx);
    player.setMediaMode({ value: { cid: id } }, ({ value }) => {
      if (value.cid !== id || value.format !== 'PCM' || value.data.length !== 320) throw new Error('同步交付串路');
      // 在第二路 PCM 回调中强制触发小容量组增长，检查当前透传的副本、下一路同步重入和之后重开。
      // 两组申请相同空间但不写满，不能把申请大小当作工作集增加量。
      if (notify) {
        const temporary = wasm._malloc(64 * 1024 ** 2);
        if (!temporary) throw new Error('同步回调内申请扩容测试空间失败');
        wasm._free(temporary);
      }
      if (value.data.length !== 320 || value.data.some((item, i) => item !== (i % 2 === 0 ? 8 : 0)))
        throw new Error('解码器内存变化影响已交付的 PCM');
      verified++;
      order.push(label);
      notify?.();
    });
    return player;
  }

  try {
    const first = open(801, '第一路');
    const second = open(802, '第二路', () => {
      stop(second);
      send(first);
      throw failure;
    });
    try {
      send(second);
    } catch (error) {
      if (error !== failure) throw error;
      order.push('同步捕获');
    }
    send(first);
    stop(first);
    const next = open(802, '同号重开');
    send(next);
    stop(next);
    const deadline = performance.now() + 2000;
    while (contexts.some((item) => item.state !== 'closed') && performance.now() < deadline)
      await new Promise((done) => setTimeout(done, 5));
    return {
      order,
      verified,
      closed: contexts.filter((item) => item.state === 'closed').length,
      growth: { initial, after: wasm.HEAP8.byteLength, detached: heap.byteLength === 0 },
    };
  } finally {
    for (const player of players) stop(player);
  }
}

test('@media-sdk 纯语音重开、解码回调复用和透传中同步挂断', async ({ page, browserName, browser, baseURL }) => {
  test.setTimeout(90000);
  const hash = JSON.parse(process.env.ICP_TEST_FILES!)[playerPath];
  const original = hash === playerBaseline;
  const errors: string[] = [];
  const origin = new URL(baseURL!).origin;
  page.on('pageerror', (error) => errors.push(error.name));
  await page
    .context()
    .route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
  await page.context().routeWebSocket('**/*', (ws) => ws.close());
  await page.route('**/sdk/multi/decoder.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  );
  const native = process.env.ICP_TEST_PAGE_CODEC === '1';
  if (native) await page.addInitScript(installCameraProbe);
  await page.goto('sdk/multi/decoder.html');
  // 同页累计 99 个播放器。每轮三路开停、四次输出（含一次恢复），末尾另做同步中断、再开与预热前挂断。
  const rounds = 32;
  const result = await page.evaluate(runDecoderCycles, { url: new URL(playerPath, baseURL!).href, rounds });
  // Chromium 强制回收仅供定位保留关系。函数登记数不依赖 GC 时机，Firefox 不填造可达数。
  let reachable: number | null = null;
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Runtime.discardConsoleEntries');
      await cdp.send('HeapProfiler.collectGarbage');
      reachable = await page.evaluate(
        () => (window as unknown as Runtime).decoderRefs!.filter((ref) => ref.deref()).length,
      );
    } finally {
      await cdp.detach();
    }
  }
  mkdirSync('dist/reports', { recursive: true });
  const probe = await page.evaluate(() => {
    const state = window as unknown as CameraProbeWindow & Runtime;
    const module = state.MSP_GLOBAL_WASM_INSTANCE;
    if (!state.nativeCamera || !module) return null;
    return { ...state.nativeCamera.decoder, privateVisible: '_RetirePageDecoder' in module };
  });
  // 基础计数已经完成。单列嵌套试验，不能把它的额外初始化算入上面的 32 轮。
  const nested = native ? await page.evaluate(nestedDecoder, new URL(playerPath, baseURL!).href) : null;
  const report = { browser: browser.version(), hash, ...result, reachable, errors, probe, nested };
  writeFileSync(
    'dist/reports/decoder-' + browserName + '-' + hash.slice(0, 12) + '.json',
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log('纯语音回收', JSON.stringify(report));
  expect(errors).toEqual([]);
  // 每轮第 2 个窗口退出时恢复第 1 个窗口，只有第 3 个窗口最后离开才走释放。末尾另有回调内挂断和重开。
  if (native) {
    expect(probe).toEqual({ initialized: rounds * 4 + 2, retired: rounds + 2, ignored: 0, privateVisible: false });
    expect(nested).toMatchObject({
      order: ['第二路', '第一路', '同步捕获', '第一路', '同号重开'],
      verified: 4,
      closed: 3,
    });
    const compact = process.env.ICP_TEST_PAGE_COMPACT === '1';
    const initial = (compact ? 64 : 512) * 1024 ** 2;
    expect(result.heapBefore).toBe(initial);
    expect(result.heapAfter).toBe(initial);
    expect(nested!.growth.initial).toBe(initial);
    expect(nested!.growth.detached).toBe(compact);
    if (compact) expect(nested!.growth.after).toBeGreaterThan(initial);
    else expect(nested!.growth.after).toBe(initial);
  }
  expect(result).toMatchObject({
    opened: rounds * 3 + 3,
    closed: rounds * 3 + 3,
    plays: rounds * 4 + 1,
    stops: rounds * 3 + 2,
    notices: rounds * 4 + 2,
    invalid: 0,
    initializations: rounds * 4 + 2,
    interrupted: true,
    buffered: 200,
    failed: true,
    errorName: original ? 'TypeError' : '',
    retained: original ? 200 : 0,
    slots: original ? (rounds * 3 + 2) * 3 : 3,
  });
  const registrations = original ? rounds * 3 + 2 : 1;
  expect(result.signatures).toEqual({ viiiiii: registrations, viii: registrations, viiii: registrations });
});

// 直接比较原样本。两路各 12 包，第二路暂停前六包，重建后再单发 12 包。禁止通过静音掩盖串路。
if (process.env.ICP_TEST_INTEGRATED === '1') {
  for (const pt of [0, 8, 114] as const) {
    test('@media-sdk 多路语音独立送包、暂停与同号重开 PT ' + pt, async ({ page, baseURL }) => {
      const origin = new URL(baseURL!).origin;
      const errors: string[] = [];
      page.on('pageerror', (error) =>
        errors.push([error.name, error.message, error.stack?.split('\n')[1]].join(' ').slice(0, 230)),
      );
      await page
        .context()
        .route('**/*', (route) =>
          new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
        );
      await page.context().routeWebSocket('**/*', (ws) => ws.close());
      await page.route('**/sdk/multi/owners.html', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
      );
      await page.goto('sdk/multi/owners.html');
      // 第二轮整数编号相同，复用同一页端堆继续核对解码历史和回调归属。
      for (const second of ['0222', '0111']) {
        const observed = await page.evaluate(verifyVoiceOwners, {
          url: new URL(playerPath, baseURL!).href,
          pt,
          second,
        });
        console.log('语音隔离', pt, second, JSON.stringify(observed));
        expect(observed).toEqual({
          wrongOwner: 0,
          wrongPcm: 0,
          firstMismatch: -1,
          invalid: 0,
          feeds: 30,
          delivered: 36,
          firstFour: [0, 1, 0, 1],
          closed: 5,
        });
      }
      // 关闭设备后尚未完成的 suspend/resume 可能在下一轮事件才被拒绝，完整收集浏览器未处理异常。
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)));
      expect(errors).toEqual([]);
    });
  }
}
