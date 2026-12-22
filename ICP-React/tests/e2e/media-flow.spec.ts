/**
 * 隔离的消费、绘制、像素传输、重复开停与连续播放对照。固定同一批运行文件、1080P25、4 Mbps。
 * 仅点呼下行和通知用例显式增加合成 PCMA，其余视频用例不送音频。
 * Playwright 进程负责采样，测试代码和报告不参加 Vite 的编译与旧包交付。
 */
import { test, expect, type Page, type Worker } from '@playwright/test';
import { writeFileSync, readFileSync } from 'node:fs';
import { arch, cpus, freemem, platform, release } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { installFrameProbe, type ProbeWindow } from './frame-probe';
import { sampleProcesses } from './process-memory';
import { observeTransfer, readTransfer, transferDelta } from './transfer-probe';
import { observeYuvDecoder, summarizeYuvTiming, yuvGaps } from './yuv-timing';
import { playbackSample, playbackDelta } from './playback-sample';
import {
  closeAfterMount,
  failSourceSwitch,
  holdVideoContainer,
  trackMediaResources,
  observeBusiness,
  type MediaBusiness,
  type MediaWindow,
} from './call-probe';
import { exerciseVoice } from './voice-probe';
import { watchCallAudio } from './call-audio';
import { parkVideoOpening } from './pending-video';
import { failVideoOpening } from './failed-video';
import { callTimingReport, feedCallAudio, observeCallTiming } from './call-timing';
import { decoderContinuity } from './decoder-continuity';
import { mediaMessages } from '../../src/sdk/protocol/media-messages';
import { sha256 } from '../../build/runtime';
import { prepareRetirement, retirementOptions, retireCalls } from './retire-calls';
import { type DegradeProbe, type FallbackPage, installFallbackFrames } from './fallback-frames';
import { sessionWorkerSignatures } from '../../build/session-codec';
import { workerBuild, workerInitialMiB, workerSignatures } from '../../build/wasm-pair';
import { installOpeningRelease } from '../../src/runtime/media/opening-release';
import { fixtureScript, withFeedClock, withFrameOwner, withOpeningChecks, withSdkStop } from './media-fixture';
import { runLadder } from './stream-ladder';
import { installPixelProbe, withPixelProbe, type PixelWindow } from './scale-pixels';
import { prepareStopProbe, type StopProbe } from './worker-stop-fixture';
import { beginDecodeSample, traceCodec, traceWorker } from './decode-probe';
import { installSurfaceCheck, withWorkerSurface, type SurfaceCheck } from './worker-surface';
import { commonGaps, type ContinuityWindow } from './continuity-probe';
import { drawDelta, installDrawCost, parseDrawMode, withDrawCost } from './draw-cost';
import { measureLogNodes } from './log-nodes';

const count = Number(process.env.ICP_MEDIA_CYCLES || 20);
// 控制组各只改一个变量，写入独立的报告，不能用它们的结果覆盖原链路。
const control = process.env.ICP_CONTROL || 'baseline';
if (!['baseline', 'clear-log', 'revoke-url'].includes(control)) throw new Error('未知的开停对照组');
const seconds = Number(process.env.ICP_FLOW_SECONDS || 10);
const repetitions = Number(process.env.ICP_FLOW_RUNS || 3);
if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > 10)
  throw new Error('对照重复次数范围为 1 至 10');
if (!Number.isInteger(count) || count < 1 || count > 200) throw new Error('开停轮数必须是 1 至 200 的整数');
if (!Number.isInteger(seconds) || seconds < 4 || seconds > 300) throw new Error('慢消费采样时长必须为 4 至 300 秒');

/** 只读站点运行输入，采用同一版本下的完整摘要区分实际媒体链。 */
function environment(page: Page) {
  const overrides = JSON.parse(process.env.ICP_TEST_FILES || '{}') as Record<string, string>;
  return {
    at: new Date().toISOString(),
    browser: page.context().browser()?.version(),
    platform: [platform(), release(), arch()],
    cpu: cpus()[0]?.model,
    source: 'H.264 1920×1080 25 fps 4 Mbps 无音频',
    // 报告同时保留锁定输入和候选覆盖摘要，避免候选结果被误读成原件结果。
    profile: builtBridge ? 'sdk/pkg-candidate' : 'sdk/pkg',
    variant: builtBridge ? bridgeLabel : 'original',
    hardwareAcceleration: '未知',
    files: JSON.parse(readFileSync('build/runtime-lock.json', 'utf8')).sdk,
    overrides,
  };
}

/** 预先阻断所有真实网络连接，并核实没有资源或未处理的脚本错误。 */
test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL!).origin;
  const errors: string[] = [];
  problems.set(context, errors);
  context.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message.slice(0, 100))));
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === host || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
    errors.push('意外站外访问');
    return route.abort();
  });
  await context.routeWebSocket('**/*', (socket) => {
    errors.push('意外网络连接');
    socket.close();
  });
});
const problems = new WeakMap<object, string[]>();
// 组合候选只用审核过的 HTTP 响应，禁止测试再次覆盖页端或 Worker，确保观察到实际发布形态的行为。
// 组合版在消息回调内绘制并归还。原版及历史候选仍按延后绘制的窗口验收。
const integrated = process.env.ICP_TEST_INTEGRATED === '1';
const builtBridge = process.env.ICP_TEST_BRIDGE === '1';
const builtTransfer = process.env.ICP_TEST_TRANSFER === '1';
const bridgeLabel = process.env.ICP_TEST_VARIANT || 'bridge';
const callSuite = builtBridge ? '@media-bridge' : '@media-calls';

/**
 * 在本机正在出图的 WASM 解码线程中注入四次故障。前三次必须原地恢复，第四次只替换解码端。
 * 等到至少十张新画面提交三平面后才能测下一次，避免把故障前已经入队的一张帧误认为恢复。
 * 监控和视频点呼共用此步骤。收包线程与会话必须保留，不能由测试页发送 133 或重开连接。
 * 持续送音时由 beforeFault 等待指定包到达。返回四次安排故障的毫秒时刻，仅用于跨线程分段。
 */
async function exerciseDecoderReplacement(page: Page, beforeFault?: (fault: number) => Promise<void>) {
  const decoder = () => page.workers().find((item) => item.url().includes('video.play.worker.js'));
  const rtp = page.workers().find((item) => item.url().startsWith('blob:'));
  const first = decoder()!;
  expect(first).toBeTruthy();
  expect(rtp).toBeTruthy();
  const planes = async () => (await metrics(page)).frames.yuvUpload!.planes;
  const armed = [];
  for (let fault = 1; fault <= 4; fault++) {
    if (beforeFault) await beforeFault(fault);
    const at = await first.evaluate(() => {
      // 让 evaluate 的同步返回先离开，第四次故障可能在同一轮微任务中直接关闭线程。
      const now = performance.timeOrigin + performance.now();
      setTimeout(() => self.dispatchEvent(new ErrorEvent('error', { message: '合成解码故障' })), 0);
      return now;
    });
    armed.push(at);
    if (fault === 4) {
      await expect.poll(() => Boolean(decoder() && decoder() !== first), { timeout: 10000 }).toBe(true);
    }
    const before = await planes();
    await expect.poll(planes, { timeout: 15000 }).toBeGreaterThanOrEqual(before + 30);
    if (fault < 4) expect(decoder()).toBe(first);
    expect(page.workers()).toContain(rtp);
    expect(page.workers()).toHaveLength(2);
  }
  return armed;
}

// 单路带视频的下行计时另行指定条件。原件通过 test:calls，第一阶段用 test:integrated-bridge，
// 历史实验走 test:bridge。普通回归不制造主线程阻塞。
const timingOption = process.env.ICP_CALL_TIMING;
const timingModes = ['steady', 'stall', 'quiet', 'delivery'];
// 24 秒组用于观察追赶退出和弱噪声。另给出两项合跑入口，保留历史 all 的四组及原有报告名。
const longModes = ['recover', 'noise'];
// 旧原件没有页端换代机制，只测同档的正常通话。单独命名，保留历史原生解码与变速实验读数。
const compareDecoder = timingOption === 'decoder';
const decoderModes = integrated ? ['wasm-steady', 'wasm-restored'] : ['wasm-steady'];

/** 仅开放上述固定的计时场景，避免误把其它试验版标作第一阶段故障组。 */
function timingScenarios(option?: string) {
  if (!option) return [];
  if (option === 'all') return timingModes;
  if (option === 'long') return longModes;
  if (option === 'decoder') {
    if (builtBridge && !integrated) throw new Error('解码恢复计时请用 test:calls 或 test:integrated-bridge');
    return decoderModes;
  }
  if (timingModes.includes(option) || longModes.includes(option)) return [option];
  throw new Error('单路点呼计时只接受 steady、stall、quiet、delivery、recover、noise、long、all 或 decoder');
}

const requestedModes = timingScenarios(timingOption);
for (const callTiming of requestedModes) {
  test(callSuite + ' 视频点呼下行分段计时 ' + callTiming, async ({ page, browserName }, testInfo) => {
    const replaceDecoder = callTiming === 'wasm-restored';
    const mode = compareDecoder ? 'wasm' : 'webcodecs';
    test.setTimeout(replaceDecoder ? 190000 : 110000);
    // quiet 与 delivery 使用同一批弱音和数字静音。区别只在于前者占用主线程、后者延后源投递。
    const quiet = callTiming === 'quiet' || callTiming === 'delivery';
    const noisy = callTiming === 'noise';
    const long = longModes.includes(callTiming);
    const packets = long ? 1200 : 300;
    const stallMs = long || callTiming === 'stall' || callTiming === 'quiet' ? 1200 : 0;
    const holdMs = callTiming === 'delivery' ? 1200 : 0;
    await page.addInitScript(trackMediaResources);
    await page.addInitScript(installFrameProbe, {
      ackAfterClose: false,
      delayMs: 0,
      revokeOnStop: true,
      checkI420: compareDecoder,
      checkYuvUpload: compareDecoder,
    });
    await open(page, mode);
    await start(page, mode);
    await finishWarmup(page);
    await page.evaluate(observeBusiness);
    await page.evaluate(() => (window as unknown as MediaWindow).chooseCall('video', false, 3003));
    const timing = await page.evaluateHandle(observeCallTiming, { quiet, stallMs, noisy });
    try {
      await start(page, mode);
      // 先在模拟点呼的真实解码线程中完成四次恢复，再开始计时。不能据此推断故障期间没有损失。
      if (replaceDecoder) await exerciseDecoderReplacement(page);
      const firstPlanes = compareDecoder ? (await metrics(page)).frames.yuvUpload!.planes : 0;
      const ssrc = await timing.evaluate((probe) => probe.enable());
      const transport = page.workers().filter((item) => item.url().startsWith('blob:'));
      expect(transport).toHaveLength(1);
      const arrival = await transport[0]!.evaluate(feedCallAudio, { ssrc, quiet, holdMs, packets, noisy } as const);
      // 排除预热和等待尾音期间的图像。只有送音频时仍能显示，才是带视频的点呼样本。
      const planes = compareDecoder ? (await metrics(page)).frames.yuvUpload!.planes - firstPlanes : undefined;
      // 只用于收齐未排程的尾块，时间线均截取 start 调用当时。额外等待不计入任何包的时差。
      await wait(2100);
      const report = callTimingReport(arrival, await timing.evaluate((probe) => probe.read()));
      await page.evaluate(() => (window as unknown as MediaWindow).closeCall());
      await expect.poll(() => page.workers().length).toBe(0);
      const { frames } = await stop(page);
      const stats = await page.evaluate(() => (window as unknown as MediaWindow).callStats);
      const label = builtBridge ? bridgeLabel : 'original';
      // 交错复测时每一轮都落盘。首轮保留单次运行的文件名，方便与较早的单次记录对照。
      const repeat = testInfo.repeatEachIndex ? '-run' + (testInfo.repeatEachIndex + 1) : '';
      const filename = 'dist/reports/call-timing-' + browserName + '-' + callTiming + '-' + label + repeat + '.json';
      const signal = noisy ? '弱噪声标记' : '弱音标记';
      const source = '单路模拟点呼，1080p25 H.264，8 kHz PCMA ' + signal + '，每包 20 ms，单声道';
      // 正常组和恢复组均只写脱敏数值，保留浏览器引擎和实际执行的故障场景，离线图不能依赖文件名认组。
      const decoder = compareDecoder ? { engine: browserName, scenario: callTiming, planes } : undefined;
      writeFileSync(
        filename,
        JSON.stringify(
          { ...environment(page), source, quiet, noisy, stallMs, holdMs, report, frames, stats, decoder },
          null,
          2,
        ) + '\n',
      );
      expect(report.invalid).toBe(0);
      expect(report.packets).toBe(packets);
      expect(report.blockedMs).toBeGreaterThanOrEqual(stallMs);
      // 计时器的时钟精度与提前唤醒各浏览器不同，允许不到一个包的误差，仍须观察到这次源端断档。
      if (holdMs) expect(report.sourceLateMs.max).toBeGreaterThan(holdMs - 20);
      const indices = Array.from({ length: packets }, (_, index) => index).filter((i) => !quiet || i % 50 < 25);
      // 原件和语音候选均应保留全部弱音。基础组合会对超量排队执行旧的硬上限，单独区分它的结果。
      const speech = process.env.ICP_TEST_SPEECH === '1';
      if (!builtBridge || speech || compareDecoder) expect(report.timeline.map(({ index }) => index)).toEqual(indices);
      if (!quiet) expect(report.silence).toBe(0);
      if (builtBridge && speech) expect(report.peakAheadMs).toBeLessThanOrEqual(130.001);
      // 不能只看末包延迟。正常送包与未开启试验的版本必须全程常速，长组须实际退出追赶。
      expect(report.pacing).toBeDefined();
      const pace = report.pacing!;
      if (process.env.ICP_TEST_WEAK_PACE !== '1' || callTiming === 'steady') {
        expect(pace).toMatchObject({ peakRate: 1, fasterBlocks: 0, savedMs: 0 });
      } else if (!quiet) {
        expect(pace.fasterBlocks).toBeGreaterThan(0);
        expect(pace.peakRate).toBeCloseTo(16 / 15, 5);
        expect(pace.overlapMs).toBeLessThan(0.125);
        if (long) {
          // 结束时自然排空也会恢复常速。要求在仍有至少一秒新输入时完成，不能只凭最后一块判断。
          expect(pace.lastRate).toBe(1);
          expect(pace.lastFastInput).toBeLessThanOrEqual(packets - 50);
        }
      }
      if (compareDecoder) {
        expect(planes).toBeGreaterThanOrEqual(30);
        expect(frames.invalidI420).toBe(0);
        expect(stats.workersCreated).toBe(replaceDecoder ? 5 : 4);
        expect(stats.capturesStarted).toBe(1);
        if (integrated) expect(frames.yuvAck).toBe(frames.yuvReceived);
      } else expect(frames.frameDrawn).toBeGreaterThan(0);
      expect(frames.frameReceived).toBe(frames.frameClosed);
      expect(stats.requestedDevices).toBe(0);
      expect(stats.workersCreated).toBe(stats.workersClosed);
      expect(stats.capturesStarted).toBe(stats.capturesStopped);
      expect(stats.audioCreated).toBe(stats.audioClosed);
      expect(stats.intervals).toBe(0);
    } finally {
      await timing.evaluate((probe) => probe.dispose());
      await timing.dispose();
    }
  });
}

/**
 * 音频不随故障暂停。保持同一条连接，在第 1、6、11、16 秒附近触发解码恢复，直到第 24 秒。
 * 按实际标记统计少交的音频包，不能将停流期间的包硬凑入恢复后的 300 包对照。
 * 只在显式开启 decoder 专项时运行，普通回归不增加长时送音或注入故障。
 */
if (integrated && builtBridge && compareDecoder) {
  for (const kind of ['video', 'conference'] as const) {
    test('@media-bridge 解码故障期间持续送音 ' + kind, async ({ page, browserName }) => {
      test.setTimeout(190000);
      await page.addInitScript(trackMediaResources);
      await page.addInitScript(installFrameProbe, {
        ackAfterClose: false,
        delayMs: 0,
        revokeOnStop: true,
        checkI420: true,
        checkYuvUpload: true,
        compareYuvUpload: true,
      });
      await open(page, 'wasm');
      await start(page, 'wasm');
      await finishWarmup(page);
      await page.evaluate(observeBusiness);
      await page.evaluate((kind) => {
        const host = window as unknown as MediaWindow;
        host.chooseCall(kind, false, kind === 'video' ? 3003 : 3006);
      }, kind);
      const timing = await page.evaluateHandle(observeCallTiming, {
        quiet: false,
        noisy: false,
        stallMs: 0,
        acrossFaults: true,
      });
      try {
        await start(page, 'wasm');
        const ssrc = await timing.evaluate((probe) => probe.enable());
        const rtp = page.workers().find((item) => item.url().startsWith('blob:'))!;
        // 由页面真实收到的最近编号控制故障时机。媒体仍由原收包线程计时，等待页面不会停掉合成音频。
        const [arrival, armed] = await Promise.all([
          rtp.evaluate(feedCallAudio, { ssrc, quiet: false, holdMs: 0, packets: 1200, noisy: false } as const),
          exerciseDecoderReplacement(page, async (fault) => {
            const target = 50 + (fault - 1) * 250;
            await expect
              .poll(() => timing.evaluate((probe) => probe.lastInput()), {
                timeout: 12000,
                intervals: [100],
              })
              .toBeGreaterThanOrEqual(target);
          }),
        ]);
        // 只等本次最后一包常速排入。浏览器的音频时钟用于量空隙，不能由墙钟或丢包个数推算。
        await expect.poll(() => timing.evaluate((probe) => probe.read().marks.at(-1)?.index)).toBe(1199);
        const audio = await timing.evaluate((probe) => probe.continuity());
        const uploads = await page.evaluate(() => {
          const times = (window as unknown as ProbeWindow).icpYuvTimes!;
          return times.completedMs.map((value) => value + times.origin);
        });
        await page.evaluate(() => (window as unknown as MediaWindow).closeCall());
        await expect.poll(() => page.workers().length).toBe(0);
        const { frames } = await stop(page);
        const read = () => page.evaluate(() => (window as unknown as MediaWindow).callStats);
        await expect
          .poll(async () => {
            const stats = await read();
            return stats.audioCreated - stats.audioClosed;
          })
          .toBe(0);
        const stats = await read();
        const result = decoderContinuity(arrival, armed, uploads, audio);
        const source = '合成 1080p25 H.264 与 8 kHz PCMA，连续送音 24 秒，四次解码故障';
        const filename = 'dist/reports/decoder-continuity-' + browserName + '-' + kind + '.json';
        writeFileSync(
          filename,
          JSON.stringify({ ...environment(page), source, kind, result, stats, frames }, null, 2) + '\n',
        );
        // 故障期间的输入差额如实登记。对已经交给播放器的每包都要求原样排程，不能漏掉恢复后的尾音。
        expect(result.missingAtOutput).toEqual([]);
        expect(frames.invalidI420).toBe(0);
        expect(frames.yuvAck).toBe(frames.yuvReceived);
        expect(frames.revokedUrls).toBe(frames.objectUrls);
        expect(stats).toMatchObject({
          workersCreated: 5,
          workersClosed: 5,
          capturesStarted: 1,
          capturesStopped: 1,
          requestedDevices: 0,
          intervals: 0,
        });
      } finally {
        await timing.evaluate((probe) => probe.dispose());
        await timing.dispose();
      }
    });
  }
}

if (process.env.ICP_TEST_FLOW === '1') {
  /** 真实挂载后、解码尚在启动时立即挂断。两个确认都返回也不能代替实际的浏览器线程列表。 */
  test('@media-bridge 成功挂载后立即挂断，三种时机均退出两只线程', async ({ page, browserName }) => {
    test.setTimeout(100000);
    await page.addInitScript(trackMediaResources);
    await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
    await open(page);
    await start(page);
    await finishWarmup(page);
    await page.evaluate(observeBusiness);
    const read = () => page.evaluate(() => (window as unknown as MediaWindow).callStats);
    const config = environment(page);
    const version = config.overrides['sdk/multi/js/huaweiSDK/ICPSDK_ALL.js']!.slice(0, 12);
    const report = 'dist/reports/video-mounted-' + browserName + '-' + bridgeLabel + '-' + version + '.json';
    const rows = [];
    for (const phase of ['mount', 'microtask', 'timer'] as const) {
      for (const kind of ['video', 'conference', 'monitor', 'video', 'conference', 'monitor'] as const) {
        const before = await page.evaluate(closeAfterMount, { kind, phase });
        await expect.poll(async () => (await read()).closeCalls, { timeout: 15000 }).toBe(before.closeCalls + 1);
        // 该窗口覆盖 500 ms 原有强停预算，不能用调用 terminate 的次数推断线程实际退出。
        await wait(800);
        const after = await read();
        const delta = (name: keyof typeof after) => after[name] - before[name];
        const counts = {
          created: delta('workersCreated'),
          initialized: delta('initializedDecoders'),
          sent: delta('stopsSent'),
          acknowledged: delta('stopAcknowledged'),
          invalid: delta('invalidStops'),
          stopped: delta('workersClosed'),
          remaining: page.workers().length,
          mounted: delta('mounted'),
          unmounted: delta('playersStopped'),
          started: delta('capturesStarted'),
          released: delta('capturesStopped'),
          audio: delta('audioCreated') - delta('audioClosed'),
          intervals: delta('intervals'),
          devices: delta('requestedDevices'),
          children: await page.locator('#early-test-player > *').count(),
        };
        rows.push({ phase, kind, ...counts });
        writeFileSync(
          report,
          JSON.stringify({ ...config, source: '成功挂载后立即挂断，不送媒体包', rows }, null, 2) + '\n',
        );
        const captures = kind === 'monitor' ? 0 : 1;
        expect(counts, phase + ' ' + kind).toEqual({
          created: 2,
          initialized: 1,
          sent: 2,
          acknowledged: 2,
          invalid: 0,
          stopped: 2,
          remaining: 0,
          mounted: 1,
          unmounted: 1,
          started: captures,
          released: captures,
          audio: 0,
          intervals: 0,
          devices: 0,
          children: 0,
        });
      }
    }
  });

  /**
   * 主动挂断发生在 await 已开始但播放器尚未登记时，既不能等到用户允许设备后才释放，
   * 也不能在同号重开后让原处理器重新创建播控对象。先保存各个等待位置的现场再断言。
   */
  test('@media-bridge 主动挂断不等容器、采集或解码探测，同号原位重开', async ({ page, browserName }) => {
    test.setTimeout(130000);
    await page.addInitScript(trackMediaResources);
    await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
    await open(page);
    await start(page);
    await finishWarmup(page);
    await page.evaluate(observeBusiness);
    const rows = [];
    for (const stage of ['dom', 'permission', 'capture', 'decode', 'borrowed'] as const) {
      for (const meeting of [false, true]) {
        const call = await page.evaluateHandle(parkVideoOpening, { stage, meeting });
        const read = () => call.evaluate((item) => item.read());
        try {
          await expect.poll(async () => (await read()).ready).toBe(true);
          const held = await read();
          const before = new Set(page.workers());
          expect(before.size).toBe(2);
          const requested = await call.evaluate((item) => item.close());
          // 先让停止确认窗口过去，旧 Promise 仍不返回。不能把第二次开通时顺带的回收算给第一次挂断。
          await wait(800);
          const blocked = await read();
          const live = page.workers().filter((worker) => before.has(worker)).length;
          await call.evaluate((item) => item.openNext());
          await expect.poll(async () => (await read()).mounted, { timeout: 16000 }).toBe(1);
          await expect.poll(() => page.workers().filter((worker) => before.has(worker)).length).toBe(0);
          await call.evaluate((item) => item.resume());
          await expect.poll(async () => (await read()).returned).toBe(true);
          await expect.poll(() => page.workers().length).toBe(2);
          const reopened = await read();
          await call.evaluate((item) => item.close());
          await expect.poll(() => page.workers().length).toBe(0);
          await expect.poll(async () => (await read()).activeAudio).toBe(0);
          const done = await read();
          rows.push({ stage, meeting, held, requested, blocked, live, reopened, done });
          writeFileSync(
            'dist/reports/video-cancel-' + browserName + '-' + bridgeLabel + '.json',
            JSON.stringify(
              { ...environment(page), source: '3003 / 3006 合成建链，主动挂断后同一容器重开，不喂媒体包', rows },
              null,
              2,
            ) + '\n',
          );
        } finally {
          await call.evaluate((item) => item.dispose());
          await call.dispose();
        }
      }
    }
    for (const { stage, meeting, held, requested, blocked, live, reopened, done } of rows) {
      const label = stage + (meeting ? ' 会议' : ' 点呼');
      const captures = stage === 'dom' ? 0 : 1;
      const borrowed = stage === 'borrowed';
      const starts = stage === 'decode' || borrowed ? 1 : 0;
      const tracks = stage === 'permission' ? ['live', 'live'] : [];
      const retired = stage === 'permission' ? ['ended', 'ended'] : [];
      expect(held, label).toMatchObject({
        workers: 2,
        stopped: 0,
        captures,
        starts,
        releases: 0,
        mounted: 0,
        preview: !!captures,
        tracks,
      });
      expect(requested.releases, label).toBe(captures);
      expect(blocked, label).toMatchObject({
        returned: false,
        stopped: 2,
        sent: 2,
        earlyDecoders: 1,
        acknowledged: 1,
        releases: captures,
        starts,
        stopCalls: captures,
        preview: borrowed,
        borrowed,
        tracks,
        activeAudio: 0,
        intervals: 0,
      });
      expect(live, label).toBe(0);
      expect(reopened, label).toMatchObject({
        workers: 4,
        stopped: 2,
        captures: captures + 1,
        releases: captures,
        starts: starts + 1,
        mounted: 1,
        unmounted: 0,
        decoders: 1,
        preview: true,
        stopCalls: captures,
        tracks: retired,
      });
      expect(done, label).toMatchObject({
        workers: 4,
        stopped: 4,
        captures: captures + 1,
        releases: captures + 1,
        starts: starts + 1,
        mounted: 1,
        unmounted: 1,
        earlyDecoders: 1,
        stopCalls: captures + 1,
        tracks: retired,
        requested: 0,
        sent: 4,
        acknowledged: 3,
        invalid: 0,
        // 组合版按 DOM 对象清理。宿主提供的预览必须仍为原节点，SDK 自建预览必须消失。
        borrowed: integrated && borrowed,
        preview: integrated && borrowed,
        intervals: 0,
        activeAudio: 0,
      });
    }
  });

  /** 以真实计时检查原容器超时通知。构造失败、异步拒绝与同步重入必须分别放弃本代所有的资源。 */
  test('@media-bridge 建链失败保留旧通知与异常，采集构造前后都归还预览', async ({ page, browserName }) => {
    test.setTimeout(95000);
    await page.addInitScript(trackMediaResources);
    await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
    await open(page);
    await start(page);
    await finishWarmup(page);
    await page.evaluate(observeBusiness);
    const rows = [];
    for (const reason of ['missing', 'closed', 'constructor', 'init', 'player', 'reentry'] as const) {
      const call = await page.evaluateHandle(failVideoOpening, {
        reason,
        openType: mediaMessages.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ONPEN,
      });
      const read = () => call.evaluate((entry) => entry.read());
      try {
        if (reason === 'closed') {
          await expect.poll(async () => (await read()).waiting).toBe(true);
          await call.evaluate((entry) => entry.close());
          // 确认先退出旧线程，再由原等待逻辑给出缺少容器通知，二者不可混为一件事。
          await expect.poll(async () => (await read()).stopped).toBe(2);
          expect((await read()).notices).toEqual([]);
        }
        await expect.poll(async () => (await read()).settled, { timeout: 15000 }).toBe(true);
        await expect.poll(() => page.workers().length).toBe(0);
        await expect.poll(async () => (await read()).audio).toBe(0);
        rows.push({ reason, ...(await read()) });
        writeFileSync(
          'dist/reports/video-failure-' + browserName + '-' + bridgeLabel + '.json',
          JSON.stringify(
            { ...environment(page), source: '3003 本地初始化故障与真实容器超时，不送媒体包', rows },
            null,
            2,
          ) + '\n',
        );
      } finally {
        await call.evaluate((entry) => entry.dispose());
        await call.dispose();
      }
    }
    for (const row of rows) {
      const { reason } = row;
      const dom = reason === 'missing' || reason === 'closed';
      const captures = dom || reason === 'constructor' ? 0 : 1;
      expect(row, reason).toMatchObject({
        settled: true,
        rejected: !dom && reason !== 'reentry',
        unexpected: 0,
        preview: false,
        workers: 2,
        stopped: 2,
        sent: 2,
        acknowledged: 1,
        earlyDecoders: 1,
        invalid: 0,
        captures,
        releases: captures,
        starts: reason === 'player' ? 1 : 0,
        mounted: 0,
        audio: 0,
        intervals: 0,
        devices: 0,
      });
      if (dom) expect(row.waitMs, reason).toBeGreaterThanOrEqual(2990);
      expect(row.notices, reason).toEqual(
        dom
          ? [
              {
                eventName: 'onMediaNotify',
                rsp: '-1',
                value: {
                  cid: 4001,
                  playerContainerID: 'early-test-player',
                  desc: 'playerContainerID dom not found in 3000ms',
                },
              },
            ]
          : [],
      );
    }
  });

  /**
   * 原 3003 / 3006 处理器已经登记播放器与采集器，随后才投递初始化命令和挂载 DOM。
   * 每个故障先独立观察 800 ms，覆盖当前 500 ms 退出兜底。测试主动关闭放在取证后，不能冒充自动回收。
   */
  test('@media-bridge 登记后初始化或挂载失败自行释放，同号重开隔离旧通知', async ({ page, browserName }, testInfo) => {
    test.setTimeout(120000);
    await page.addInitScript(trackMediaResources);
    await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
    await open(page);
    await start(page);
    await finishWarmup(page);
    await page.evaluate(observeBusiness);
    const rows = [];
    const config = environment(page);
    const version = config.overrides['sdk/multi/js/huaweiSDK/ICPSDK_ALL.js']!.slice(0, 12);
    const repeat = testInfo.repeatEachIndex ? '-run' + (testInfo.repeatEachIndex + 1) : '';
    const report = 'dist/reports/video-registered-' + browserName + '-' + bridgeLabel + '-' + version + repeat;
    for (const reason of ['decoder', 'encoder', 'mount', 'mounted'] as const) {
      for (const business of ['video', 'conference', 'monitor', 'borrowed'] as const) {
        const monitor = business === 'monitor';
        const meeting = business === 'conference';
        const borrowed = business === 'borrowed';
        // 额外复测实际挂载后抛错，此时容器内同时存在上级控件、原画布及预览。
        if (borrowed && reason !== 'mounted') continue;
        // 监控没有上行，不会触发摄像头编码器初始化。
        if (monitor && reason === 'encoder') continue;
        const call = await page.evaluateHandle(failVideoOpening, {
          reason,
          meeting,
          monitor,
          borrowed,
          openType: mediaMessages.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ONPEN,
        });
        const read = () => call.evaluate((entry) => entry.read());
        try {
          await expect.poll(async () => (await read()).settled, { timeout: 15000 }).toBe(true);
          await wait(800);
          const failed = await read();
          const remaining = page.workers().length;
          const initialMounts = reason === 'mounted' ? 1 : 0;
          const early = reason === 'decoder' ? 1 : 0;
          const captures = monitor ? 0 : 1;
          const label = reason + ' ' + business;
          /** 两个阶段都要求浏览器撤销旧线程。失败时检查是否还能执行任务，不用 terminate 次数代替退出。 */
          async function checkExit(phase: string) {
            try {
              await expect.poll(() => page.workers().length, { message: label + ' ' + phase }).toBe(0);
            } catch (error) {
              const pending = await Promise.all(
                page.workers().map(async (worker) => {
                  const role = worker.url().startsWith('blob:') ? 'rtp' : 'decoder';
                  const state = await Promise.race([
                    worker.evaluate(() => Number.isFinite(performance.now())).catch(() => 'closed'),
                    wait(600).then(() => 'timeout'),
                  ]);
                  return { role, state };
                }),
              );
              const failure = { reason, business, phase, pending, remaining, failed, current: await read() };
              writeFileSync(
                report + '-failure-' + Date.now() + '.json',
                JSON.stringify({ ...config, failure }, null, 2) + '\n',
              );
              throw error;
            }
          }
          // 未修复组也要在同一页跑齐四个失败位置。快照已固定，仅为下一轮收尾，仍保留本轮的失败断言。
          if (!failed.detached) await call.evaluate((entry) => entry.close());
          await checkExit('故障后');
          await expect.poll(async () => (await read()).audio).toBe(0);
          await call.evaluate((entry) => entry.reopen());
          await expect.poll(async () => (await read()).mounted).toBe(initialMounts + 1);
          await call.evaluate((entry) => entry.replay());
          const reopened = await read();
          await call.evaluate((entry) => entry.close());
          await checkExit('同号重开后');
          await expect.poll(async () => (await read()).audio).toBe(0);
          const closed = await read();
          rows.push({ reason, business, meeting, remaining, failed, reopened, closed });
          writeFileSync(
            report + '.json',
            JSON.stringify({ ...config, source: '3003 / 3006 已登记后出错，同号重开，不送媒体包', rows }, null, 2) +
              '\n',
          );
          expect.soft(remaining, label).toBe(0);
          expect.soft(failed, label).toMatchObject({
            failures: 1,
            detached: true,
            rejected: true,
            unexpected: 0,
            notices: [],
            closeCalls: 0,
            workers: 2,
            stopped: 2,
            sent: 2,
            earlyDecoders: early,
            decoders: 1 - early,
            ports: 2 - early,
            acknowledged: 2 - early,
            captures,
            starts: captures,
            releases: captures,
            mounted: initialMounts,
            unmounted: 1,
            children: borrowed ? 2 : 0,
            hostIntact: borrowed,
            preview: borrowed,
            invalid: 0,
            audio: 0,
            intervals: 0,
            devices: 0,
          });
          expect(reopened, label).toMatchObject({
            workers: 4,
            stopped: 2,
            captures: captures + 1,
            releases: captures,
            unmounted: 1,
            preview: true,
          });
          expect(closed, label).toMatchObject({
            stopped: 4,
            sent: 4,
            invalid: 0,
            releases: captures + 1,
            unmounted: 2,
            // 保留宿主按钮的顺序、焦点和预置预览，捕捉清空后再创建同名节点的误实现。
            children: integrated && borrowed ? 2 : 0,
            hostIntact: integrated && borrowed,
            preview: integrated && borrowed,
            intervals: 0,
            devices: 0,
          });
        } finally {
          await call.evaluate((entry) => entry.dispose());
          await call.dispose();
        }
      }
    }
  });

  /** 在旧解码器回报之前立即复用同号。第一代已同步发出两次停止但尚未退出时，新路两只 Worker 必须已经创建。 */
  test('@media-bridge 初始化出错后不等退出确认，同号立即切换电话和会议', async ({ page }) => {
    test.setTimeout(90000);
    await page.addInitScript(trackMediaResources);
    await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
    await open(page);
    await start(page);
    await finishWarmup(page);
    await page.evaluate(observeBusiness);
    for (const meeting of [false, true]) {
      const call = await page.evaluateHandle(failVideoOpening, {
        reason: 'encoder' as const,
        meeting,
        immediate: true,
        openType: mediaMessages.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ONPEN,
      });
      const read = () => call.evaluate((entry) => entry.read());
      try {
        await expect.poll(async () => (await read()).mounted, { timeout: 15000 }).toBe(1);
        await expect.poll(async () => (await read()).stopped).toBe(2);
        await expect.poll(() => page.workers().length).toBe(2);
        await call.evaluate((entry) => entry.replay());
        expect(await read()).toMatchObject({
          overlap: { sent: 2, stopped: 0, workers: 4 },
          detached: true,
          failures: 1,
          rejected: true,
          notices: [],
          unexpected: 0,
          sent: 2,
          stopped: 2,
          acknowledged: 2,
          releases: 1,
          unmounted: 1,
          closeCalls: 0,
          preview: true,
        });
        await call.evaluate((entry) => entry.close());
        await expect.poll(() => page.workers().length).toBe(0);
        await expect.poll(async () => (await read()).audio).toBe(0);
        expect(await read()).toMatchObject({
          sent: 4,
          stopped: 4,
          acknowledged: 4,
          invalid: 0,
          releases: 2,
          unmounted: 2,
          children: 0,
          intervals: 0,
          devices: 0,
        });
      } finally {
        await call.evaluate((entry) => entry.dispose());
        await call.dispose();
      }
    }
  });

  /** 经真实 RTP 线程和解码器交付 PCMA，在第一包通知内挂断点呼，再用相同号码入会。 */
  test('@media-bridge 点呼第一包 PCM 透传中挂断后同号入会不串音', async ({ page, browserName }) => {
    test.setTimeout(120000);
    await page.addInitScript(trackMediaResources);
    await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
    await open(page);
    await start(page);
    await finishWarmup(page);
    await page.evaluate(observeBusiness);
    const read = () => page.evaluate(() => (window as unknown as MediaWindow).callStats);
    const baseline = await read();
    const evidence = [];
    for (const closeInNotice of [true, false]) {
      await page.evaluate((early) => {
        const host = window as unknown as MediaWindow;
        if (early) host.chooseCall('video', false, 3003);
        else host.chooseCall('conference', false, 3006);
      }, closeInNotice);
      const call = await page.evaluateHandle(watchCallAudio, closeInNotice);
      try {
        await start(page);
        const decoder = page.workers().find((item) => item.url().includes('video.play.worker.js'));
        if (!decoder) throw new Error('未找到解码 Worker');
        // 启用 122 和 RTP 包走不同通道。观察真实配置消息到达后再喂包，避免依赖跨线程先后或固定睡眠。
        await decoder.evaluate((request) => {
          const probe = self as typeof self & { pcmEnabled?: boolean };
          function observe(event: MessageEvent) {
            if (event.data.type !== request || event.data.switch !== '1' || event.data.dataType !== '0') return;
            probe.pcmEnabled = true;
            self.removeEventListener('message', observe);
          }
          self.addEventListener('message', observe);
        }, mediaMessages.DATA_TYPE.PROVIDE_MEDIA_DATA_REQUEST);
        const cid = await call.evaluate((probe) => probe.enable());
        expect(cid).toBe(1000);
        await expect
          .poll(() => decoder.evaluate(() => !!(self as typeof self & { pcmEnabled?: boolean }).pcmEnabled))
          .toBe(true);
        await call.evaluate((probe) => probe.send());
        if (!closeInNotice) {
          await expect.poll(() => call.evaluate((probe) => probe.read().feeds)).toBe(4);
          await page.evaluate(() => (window as unknown as MediaWindow).closeCall());
        }
        // 先观察原 SDK 独立释放，再按模拟器停止。两次都必须还清本代设备、Worker 和待绘帧。
        await expect.poll(() => page.workers().length).toBe(0);
        await expect
          .poll(async () => {
            const stats = await read();
            return stats.audioCreated - stats.audioClosed;
          })
          .toBe(0);
        const actual = await call.evaluate((probe) => probe.read());
        const after = await read();
        expect(actual).toEqual(
          closeInNotice
            ? { notices: 1, inputs: 0, feeds: 0, invalid: 0, order: ['通知', '挂断返回'] }
            : {
                notices: 4,
                inputs: 4,
                feeds: 4,
                invalid: 0,
                order: Array(4).fill(['通知', '交给播放器', '播放入队']).flat(),
              },
        );
        expect(after.requestedDevices).toBe(0);
        expect(after.capturesStopped).toBe(after.capturesStarted);
        expect(after.workersClosed).toBe(after.workersCreated);
        expect(after.stopAcknowledged).toBe(after.stopPorts);
        const { frames } = await stop(page);
        const closed = await read();
        expect(closed.intervals).toBe(baseline.intervals);
        expect(frames.objectUrls).toBe(frames.revokedUrls);
        expect(frames.frameReceived).toBe(frames.frameClosed);
        evidence.push({ closeInNotice, actual, closed, frames });
      } finally {
        await call.evaluate((probe) => probe.dispose());
        await call.dispose();
      }
    }
    writeFileSync(
      'dist/reports/pcm-call-' + browserName + '-' + bridgeLabel + '.json',
      JSON.stringify(
        { ...environment(page), source: '合成 1080p25 H.264 与 8 kHz G.711 A 律，单通话 4 包', evidence },
        null,
        2,
      ) + '\n',
    );
  });

  /** 112 是一份独占 I420 字节。关闭时不能继续等页面定时器，尤其在后台或 onclose 已将连接置空时。 */
  test('@media-bridge 首张软件帧待绘时挂断立即确认，原位再开能继续输出', async ({ page }) => {
    test.setTimeout(100000);
    await page.addInitScript(installFrameProbe, {
      ackAfterClose: false,
      delayMs: 0,
      stopAtYuv: true,
      checkI420: true,
      revokeOnStop: true,
    });
    await open(page, 'wasm');
    await page.locator('#btnStart').click();
    await page.waitForFunction(() => 'yuvAtStop' in window, undefined, { timeout: 65000 });
    await expect.poll(() => page.workers().length).toBe(0);
    const first = await page.evaluate(() => (window as unknown as { yuvAtStop: object }).yuvAtStop);
    const idle = await playbackSample(page);
    expect(idle.render.n).toBe(integrated ? 1 : 0);
    expect(idle.frames.yuvAck).toBe(idle.frames.yuvReceived);
    expect(first).toEqual({ bytes: 3110400, acknowledged: 1 });
    await stop(page);
    await start(page, 'wasm');
    const { frames } = await stop(page);
    expect(frames.yuvReceived).toBeGreaterThan(idle.frames.yuvReceived);
    expect(frames.invalidI420).toBe(0);
    expect(frames.yuvAck).toBe(frames.yuvReceived);
  });

  /** 不重写 Worker 或 SDK 响应。两张真实 115 同时到页，定时绘制前旧帧应已关闭，新帧可用。 */
  test('@media-bridge 同一路两帧同时待绘时保留较新帧', async ({ page }) => {
    test.setTimeout(90000);
    await page.addInitScript(installFrameProbe, {
      ackAfterClose: false,
      delayMs: 0,
      pairFirst: true,
      revokeOnStop: true,
    });
    await open(page);
    await start(page);
    const widths = await page.evaluate(() => (window as unknown as { pairedFrames: number[] }).pairedFrames);
    expect(widths).toEqual(integrated ? [0, 0] : [0, 1920]);
    const { frames } = await stop(page);
    expect(frames.frameReceived).toBeGreaterThanOrEqual(2);
    expect(frames.frameDrawn).toBeGreaterThanOrEqual(integrated ? 2 : 1);
    expect(frames.frameClosed).toBe(frames.frameReceived);
    expect(frames.frameAck).toBe(integrated ? frames.frameReceived : 0);
  });

  /** 使用真实播放器与采集器。先让第三方 onStop 同步抛错，再以同一 cid 和容器正常入会、退出。 */
  test('@media-bridge 视频电话停止回调抛错后仍归还资源并原位入会', async ({ page }) => {
    test.setTimeout(100000);
    await page.addInitScript(trackMediaResources);
    await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
    await open(page);
    await start(page);
    await finishWarmup(page);
    await page.evaluate(observeBusiness);
    await page.evaluate(() => {
      const host = window as unknown as MediaWindow & { MspPlayer: new (...args: unknown[]) => { onStop: () => void } };
      host.chooseCall('video', false, 3003);
      const original = host.MspPlayer;
      // 只改下一位实例的回调，第二次入会使用原构造器和回调。
      host.MspPlayer = new Proxy(original, {
        construct(target, args) {
          host.MspPlayer = original;
          const player = new target(...args);
          const previous = player.onStop;
          player.onStop = () => {
            previous.call(player);
            throw new Error('本机停止回调异常');
          };
          return player;
        },
      });
    });
    await start(page);
    const failure = await page.evaluate(() => {
      try {
        (window as unknown as MediaWindow).closeCall();
      } catch (error) {
        return (error as Error).message;
      }
      return '';
    });
    expect(failure).toBe('本机停止回调异常');
    // 在模拟器额外清理前验证，不能让它代替 SDK 回收线程。
    const read = () => page.evaluate(() => (window as unknown as MediaWindow).callStats);
    await expect.poll(() => page.workers().length).toBe(0);
    const after = await read();
    expect(after.capturesStopped).toBe(1);
    expect(after.audioClosed).toBe(after.audioCreated);
    expect(after.workersClosed).toBe(after.workersCreated);
    await stop(page);
    await page.evaluate(() => (window as unknown as MediaWindow).chooseCall('conference', false, 3006));
    await start(page);
    await page.evaluate(() => (window as unknown as MediaWindow).closeCall());
    await expect.poll(() => page.workers().length).toBe(0);
    const done = await read();
    expect(done.capturesStopped).toBe(2);
    expect(done.audioClosed).toBe(done.audioCreated);
    const { frames } = await stop(page);
    expect(frames.frameClosed).toBe(frames.frameReceived);
  });
}
// 固定在第一次 115 入队和绘制之间挂断，复现线程归零但帧没关闭的窗口，不以最终内存猜测所有权。
for (const guard of builtBridge ? [true] : [false, true]) {
  test(callSuite + ' 待绘帧释放 ' + (guard ? '保护' : '原版'), async ({ page, baseURL, browserName }) => {
    test.setTimeout(90000);
    if (guard && !builtBridge) await fixtureScript(page, baseURL!, 'js/huaweiSDK/ICPSDK_ALL.js', withFrameOwner);
    await page.addInitScript(installFrameProbe, {
      ackAfterClose: false,
      delayMs: 0,
      stopAtFrame: 1,
      revokeOnStop: true,
    });
    await open(page);
    await page.locator('#btnStart').click();
    await expect.poll(async () => (await metrics(page)).frames.frameReceived, { timeout: 65000 }).toBe(1);
    await expect.poll(() => page.workers().length).toBe(0);
    await page.waitForFunction(() => document.querySelector<HTMLButtonElement>('#btnStop')!.disabled);
    const { frames } = await metrics(page);
    const suffix = builtBridge ? '-' + bridgeLabel : guard ? '-guard' : '';
    writeFileSync(
      'dist/reports/pending-' + browserName + suffix + '.json',
      JSON.stringify({ ...environment(page), guard, frames }, null, 2) + '\n',
    );
    expect(frames.frameDrawn).toBe(integrated ? 1 : 0);
    if (integrated) expect(frames.frameAck).toBe(1);
    expect(frames.frameClosed).toBe(guard ? 1 : 0);
  });
}
/** 同一张解码帧分别经过中间画布和直接缩放。单独运行，避免像素回读污染分档测试的计时。 */
test('@media-compare 同帧缩放像素差', async ({ page, baseURL, browserName }) => {
  test.setTimeout(90000);
  await fixtureScript(page, baseURL!, 'js/msp-plugin.js', withPixelProbe);
  await fixtureScript(page, baseURL!, 'js/huaweiSDK/ICPSDK_ALL.js', withFrameOwner);
  await page.addInitScript(installPixelProbe);
  await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
  await open(page);
  await start(page);
  await page.waitForFunction(() => (window as unknown as PixelWindow).samples.length === 5);
  const { frames } = await stop(page);
  const samples = await page.evaluate(() => (window as unknown as PixelWindow).samples);
  writeFileSync(
    'dist/reports/scale-pixels-' + browserName + '.json',
    JSON.stringify({ ...environment(page), samples }, null, 2) + '\n',
  );
  expect(frames.frameReceived).toBe(frames.frameClosed);
  expect(frames.objectUrls).toBe(frames.revokedUrls);
  // 检查彩条确实存在。色差仅作为观测值，没有业务画质门限时不据此判定画质合格。
  for (const sample of samples) {
    expect(sample.stagedColor).toBeGreaterThan(0.2);
    expect(sample.directColor).toBeGreaterThan(0.2);
  }
});

/** 只核对解码线程转换前后的同帧差异，保留原播放器分支和消息编号，不把像素回读算入性能。 */
test('@media-compare 离屏转换同帧像素、时标与归还', async ({ page, baseURL, browserName }) => {
  test.setTimeout(90000);
  await fixtureScript(page, baseURL!, 'js/worker/video.play.worker.js', (source) =>
    withWorkerSurface(traceWorker(source), true),
  );
  await fixtureScript(page, baseURL!, 'js/worker/webcodecs.js', traceCodec);
  await fixtureScript(page, baseURL!, 'js/huaweiSDK/ICPSDK_ALL.js', withFrameOwner);
  await page.addInitScript(installSurfaceCheck);
  await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
  await open(page);
  await start(page);
  await page.waitForFunction(() => (window as unknown as SurfaceCheck).surfacePairs.length === 5);
  const { frames } = await stop(page);
  const samples = await page.evaluate(() => (window as unknown as SurfaceCheck).surfacePairs);
  writeFileSync(
    'dist/reports/surface-pixels-' + browserName + '.json',
    JSON.stringify({ ...environment(page), frames, samples }, null, 2) + '\n',
  );
  expect(frames.frameReceived).toBe(frames.frameClosed);
  expect(frames.objectUrls).toBe(frames.revokedUrls);
  for (const sample of samples) {
    expect(sample.sameTime && sample.sameGeometry).toBe(true);
    expect(sample.colorful).toBeGreaterThan(0.2);
  }
});

// 每种分辨率从单路开始，上一档确实退出后才允许增加路数。测试超时另有逐档看门狗。
for (const height of [720, 1080]) {
  test('@media-ladder 分档播放与安全停止 ' + height, async ({ page, baseURL }) => {
    // 最高档最多再重复九轮，逐档无响应与内存保护仍然独立生效。
    // 八小时模式仅执行一轮最高档。长时间播放不改变单次页面无响应与系统内存的保护门限。
    test.setTimeout(process.env.ICP_WALL_SOAK === '1' ? 9 * 3600000 : (builtBridge ? 16 : 7) * 430000);
    const incomplete = await runLadder(page, baseURL!, height, environment(page));
    if (builtBridge && incomplete) test.skip(true, incomplete);
  });
}
test.afterEach(({ context }) => {
  expect(problems.get(context)).toEqual([]);
});

/** 每次导航重新创建文档，避免上一次试验的回调、计数器和实例混入另一个条件。 */
async function open(page: Page, mode = 'webcodecs', streams = 1, noRender = false) {
  await page.goto('sdk/multi/mock-monitor.html' + (noRender ? '?norender=1' : ''));
  // 原下拉框没有四路。只在这一轮临时测试文档内补齐选项，保留原多路循环与所有打包文件。
  await page.locator('#selStreams').evaluate((element: HTMLSelectElement, count) => {
    if (![...element.options].some((option) => option.value === String(count))) element.add(new Option(String(count)));
  }, streams);
  await page.locator('#selStreams').selectOption({ label: String(streams) });
  await page.locator('#selMode').selectOption(mode);
  await page.locator('#selPkg').selectOption('pkg');
  await page.locator('#selBitrate').selectOption('4000000');
}

/** 直至所有监控通道有首个解码输出再开始采样，避免把编制测试源的时间算作稳定播放。 */
async function start(page: Page, mode = 'webcodecs', streams = 1) {
  await page.locator('#btnStart').click();
  await expect(page.locator('#btnStop')).toBeEnabled({ timeout: 65000 });
  await expect(page.locator('#stMode')).toContainText(mode);
  await expect(page.locator('.m-first')).toHaveText(Array(streams).fill(/^\d+$/), { timeout: 20000 });
}

if (integrated && builtBridge) {
  /** 原解码线程先于 1 号配置自行退出。等正式挂载后恢复，保留收包线程，不伪造页面消息。 */
  test('@media-bridge 解码线程在等待容器时退出，原收包线程继续送帧', async ({ page }) => {
    test.setTimeout(105000);
    await page.addInitScript(installFrameProbe, {
      ackAfterClose: false,
      delayMs: 0,
      checkI420: true,
      checkYuvUpload: true,
      revokeOnStop: true,
    });
    await open(page, 'wasm');
    await start(page, 'wasm');
    await finishWarmup(page);
    const before = (await metrics(page)).frames;
    const gate = await page.evaluateHandle(holdVideoContainer);
    const state = () => gate.evaluate((entry) => entry.status);
    const created = page.waitForEvent('worker', (worker) => worker.url().includes('video.play.worker.js'));
    await page.locator('#btnStart').click();
    const decoder = await created;
    await expect.poll(state).toMatchObject({ waiting: true, exits: [] });
    const receiver = page.workers().find((worker) => worker.url().startsWith('blob:'));
    expect(receiver).toBeTruthy();
    try {
      // Firefox 的 worker 创建事件可能先于模块求值，必须等内部错误和消息入口都已装好。
      await expect
        .poll(() => decoder.evaluate(() => typeof self.onerror === 'function' && typeof self.onmessage === 'function'))
        .toBe(true);
      await decoder.evaluate(() => {
        setTimeout(() => self.dispatchEvent(new ErrorEvent('error', { message: '配置前退出' })), 0);
      });
      await expect.poll(state).toMatchObject({ waiting: true, exits: [133, 'workerShutdownComplete'] });
      expect((await metrics(page)).frames.decoderWorkers).toBe(before.decoderWorkers + 1);
    } finally {
      await gate.evaluate((entry) => entry.resume());
      await gate.dispose();
    }
    await expect
      .poll(async () => (await metrics(page)).frames.yuvUpload!.planes, { timeout: 20000 })
      .toBeGreaterThanOrEqual(before.yuvUpload!.planes + 30);
    expect(page.workers()).toContain(receiver);
    expect(page.workers()).not.toContain(decoder);
    expect(page.workers()).toHaveLength(2);
    await finishWarmup(page);
    const { frames } = await metrics(page);
    expect(frames.decoderWorkers).toBe(before.decoderWorkers + 2);
    expect(frames.yuvAck).toBe(frames.yuvReceived);
    expect(frames.invalidI420).toBe(0);
    expect(frames.revokedUrls).toBe(frames.objectUrls);
  });

  /**
   * 在模拟器原建链入口拒绝一次同号换源的端口申请。核对旧路仍有三平面上传、没有启动第三套线程，
   * 最后通过 SDK 自己的本地挂断等待双向确认，避免用模拟器兜底终止冒充正常退出。
   */
  test('@media-bridge 刚挂载即同号换源失败，继续用原连接出画和挂断', async ({ page }) => {
    test.setTimeout(105000);
    await page.addInitScript(trackMediaResources);
    await page.addInitScript(installFrameProbe, {
      ackAfterClose: false,
      delayMs: 0,
      checkI420: true,
      checkYuvUpload: true,
      revokeOnStop: true,
    });
    await open(page, 'wasm');
    await start(page, 'wasm');
    await finishWarmup(page);
    const probe = await page.evaluateHandle(failSourceSwitch);
    const planes = async () => (await metrics(page)).frames.yuvUpload!.planes;
    const before = await planes();
    await start(page, 'wasm');
    await expect.poll(planes).toBeGreaterThanOrEqual(before + 30);
    await expect.poll(() => page.workers().length).toBe(2);
    expect(await probe.evaluate((read) => read())).toMatchObject({
      rejected: true,
      reused: true,
      originalWorkers: true,
      created: 4,
      closed: 2,
      invalidStops: 0,
    });
    await finishWarmup(page);
    expect(await probe.evaluate((read) => read())).toMatchObject({ closed: 4, invalidStops: 0, acknowledged: 2 });
    await probe.dispose();
    const { frames } = await metrics(page);
    expect(frames.yuvAck).toBe(frames.yuvReceived);
    expect(frames.invalidI420).toBe(0);
    expect(frames.revokedUrls).toBe(frames.objectUrls);
  });

  /**
   * 模块首次请求直接返回 503，连线程内部的错误处理器都无法安装。第二次按原路径返回未修改的构建件，
   * 必须在原连接内出画，不允许借助上层重新发起监控。启动时序的两条分支另由受控时钟测试覆盖。
   */
  test('@media-bridge 解码脚本首次加载失败，原窗口换一次线程后正常出画', async ({ context, page }) => {
    test.setTimeout(105000);
    let requests = 0;
    await context.route('**/js/worker/video.play.worker.js', (route) => {
      requests++;
      if (requests === 1) return route.fulfill({ status: 503, body: '' });
      return route.fallback();
    });
    await page.addInitScript(installFrameProbe, {
      ackAfterClose: false,
      delayMs: 0,
      checkI420: true,
      checkYuvUpload: true,
      revokeOnStop: true,
    });
    await open(page, 'wasm');
    await start(page, 'wasm');
    await expect.poll(async () => (await metrics(page)).frames.yuvUpload!.planes).toBeGreaterThanOrEqual(30);
    expect(requests).toBe(2);
    expect(page.workers()).toHaveLength(2);
    const { frames } = await stop(page);
    expect(frames.decoderWorkers).toBe(2);
    expect(frames.objectUrls).toBe(1);
    expect(frames.revokedUrls).toBe(1);
    expect(frames.yuvAck).toBe(frames.yuvReceived);
    expect(frames.invalidI420).toBe(0);
  });

  /**
   * 只在宿主拒绝 WebGL。原收包、解码线程照常发送 I420，直接从可见画布缩小采样，
   * 防止把 handleYUVData 调用次数或 130 确认误判为出图。恢复后还要看到原链路上传三平面。
   */
  test('@media-bridge 缺少 WebGL 时连续显示软件帧，恢复后切回三平面并归还资源', async ({ page }) => {
    test.setTimeout(105000);
    await page.addInitScript(installFrameProbe, {
      ackAfterClose: false,
      delayMs: 0,
      checkI420: true,
      checkYuvUpload: true,
      revokeOnStop: true,
    });
    await open(page, 'wasm');
    const restore = await page.evaluateHandle(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        if (type === 'webgl' || type === 'experimental-webgl') return null;
        return Reflect.apply(original, this, [type, ...args]);
      } as typeof original;
      return () => {
        HTMLCanvasElement.prototype.getContext = original;
      };
    });
    await start(page, 'wasm');
    const output = page.locator('[id^="pkg-box-"] canvas').first();
    await expect(output).toBeVisible();
    // 只统计缩略图的亮度与颜色变化，测试报告中不保存实际视频内容。
    const sample = () =>
      output.evaluate((canvas: HTMLCanvasElement) => {
        const preview = document.createElement('canvas');
        preview.width = 32;
        preview.height = 18;
        const context = preview.getContext('2d')!;
        context.drawImage(canvas, 0, 0, 32, 18);
        const pixels = context.getImageData(0, 0, 32, 18).data;
        let bright = 0;
        let total = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          const sum = pixels[i]! + pixels[i + 1]! + pixels[i + 2]!;
          if (sum > 150) bright++;
          total += sum;
        }
        return { bright, total };
      });
    await expect.poll(async () => (await sample()).bright).toBeGreaterThan(50);
    const first = await sample();
    await expect.poll(async () => (await sample()).total).not.toBe(first.total);
    expect((await metrics(page)).frames.yuvUpload!.planes).toBe(0);
    const workers = page.workers();
    await restore.evaluate((reset) => reset());
    await restore.dispose();
    await expect
      .poll(async () => (await metrics(page)).frames.yuvUpload!.planes, { timeout: 12000 })
      .toBeGreaterThanOrEqual(30);
    expect(page.workers()).toHaveLength(2);
    for (const worker of workers) expect(page.workers()).toContain(worker);
    const { frames } = await stop(page);
    expect(frames.yuvReceived).toBeGreaterThan(10);
    expect(frames.yuvAck).toBe(frames.yuvReceived);
    expect(frames.invalidI420).toBe(0);
    expect(frames.revokedUrls).toBe(frames.objectUrls);
  });

  /**
   * 在已出画的真实解码线程内派发错误事件，不改组合产物，也不在宿主伪造 133 或新帧。
   * 同一线程前三次都要重新出画，第四次才换线程。核对原收包端身份、实际三平面上传及挂断后的退出。
   */
  test('@media-bridge 连续故障三次自愈，耗尽后保留收包线程并重新出画', async ({ page }) => {
    test.setTimeout(120000);
    await page.addInitScript(installFrameProbe, {
      ackAfterClose: false,
      delayMs: 0,
      checkI420: true,
      checkYuvUpload: true,
      revokeOnStop: true,
    });
    await open(page, 'wasm');
    await start(page, 'wasm');
    await exerciseDecoderReplacement(page);
    const { frames } = await stop(page);
    expect(frames.invalidI420).toBe(0);
    expect(frames.yuvAck).toBe(frames.yuvReceived);
    expect(frames.revokedUrls).toBe(frames.objectUrls);
  });
}

/** 直接请求已构建的两个候选。测试只计时，不替换 112 或补发 130，真实转移列表由 Worker 自身创建。 */
test('@media-bridge WASM 独占 I420 输出、目标绘制与原 130 确认', async ({ page, browserName }) => {
  test.setTimeout(90000);
  await page.addInitScript(installFrameProbe, {
    ackAfterClose: false,
    delayMs: 0,
    checkI420: true,
    checkYuvUpload: true,
    revokeOnStop: true,
  });
  await open(page, 'wasm');
  await start(page, 'wasm');
  const worker = await observeTransfer(page, builtTransfer ? 'built' : false);
  const first = await readTransfer(worker);
  const before = await playbackSample(page);
  await page.waitForFunction((until) => performance.now() >= until, before.clockMs + 5000);
  const after = await playbackSample(page);
  const timing = transferDelta(first, await readTransfer(worker), builtTransfer);
  const rates = playbackDelta(before, after, 'wasm', 1, false);
  const { frames } = await stop(page);
  writeFileSync(
    'dist/reports/wasm-' + browserName + '-' + bridgeLabel + '.json',
    JSON.stringify({ ...environment(page), variant: bridgeLabel, timing, rates, frames }, null, 2) + '\n',
  );
  expect(frames.invalidI420).toBe(0);
  expect(frames.yuvAck).toBe(frames.yuvReceived);
  expect(frames.yuvReceived).toBeGreaterThan(0);
  // 一次原 WebGL 绘制必须完整提交三平面。统计与播放器同步段使用同一前后快照，排除采样边界的在途帧。
  const uploaded = after.frames.yuvUpload!.planes - before.frames.yuvUpload!.planes;
  const borrowed = after.frames.yuvUpload!.fromWorker - before.frames.yuvUpload!.fromWorker;
  expect(uploaded).toBe(3 * rates.renderCalls);
  expect(borrowed).toBe(process.env.ICP_TEST_FLOW === '1' ? uploaded : 0);
  expect(frames.frameReceived).toBe(0);
  expect(frames.revokedUrls).toBe(frames.objectUrls);
});

/**
 * 单路 1080p 软解下比较两种页面上传方式。保持同一解码器与真实合成源，连接内交错两种顺序各三轮。
 * 观察器和绘制计时始终开启。同步段包含浏览器接收纹理的等待，不测显示器呈现，也不替代进程内存测试。
 */
if (process.env.ICP_YUV_COMPARE === '1' && process.env.ICP_TEST_FLOW === '1')
  test('@media-bridge 同一连接软解上传交错对照', async ({ page, browserName, baseURL }) => {
    test.setTimeout(165000);
    const clock = process.env.ICP_YUV_CLOCK ?? 'original';
    if (clock !== 'original' && clock !== 'aligned') throw new Error('合成源时基只支持 original 或 aligned');
    // 仅显式校时对照替换已核对摘要的模拟器响应，保留同一份已构建的 SDK、播放器及解码线程。
    let alignedDigest: string | undefined;
    if (clock === 'aligned') {
      await fixtureScript(page, baseURL!, 'js/mock-monitor.js', (source) => {
        const aligned = withFeedClock(source);
        alignedDigest = sha256(Buffer.from(aligned));
        return aligned;
      });
    }
    await page.addInitScript(installFrameProbe, {
      ackAfterClose: false,
      delayMs: 0,
      checkI420: true,
      checkYuvUpload: true,
      compareYuvUpload: true,
      revokeOnStop: true,
    });
    await open(page, 'wasm');
    if (clock === 'aligned') expect(alignedDigest).toHaveLength(64);
    await start(page, 'wasm');
    const decoder = page.workers().find((worker) => worker.url().includes('video.play.worker.js'));
    const transport = page.workers().find((worker) => worker.url().startsWith('blob:'));
    expect(decoder).toBeTruthy();
    expect(transport).toBeTruthy();
    const readDecoder = await observeYuvDecoder(decoder!);
    const rows = [];
    const sampleMs = 5000;
    const warmupMs = 500;
    for (let pair = 0; pair < 6; pair++) {
      // 每次切换后留半秒供在途帧和执行引擎稳定。两次快照都在页面同一任务内取得所有计数。
      const order = pair % 2 === 0 ? [true, false] : [false, true];
      for (const copy of order) {
        const switchedMs = await page.evaluate((copy) => (window as unknown as ProbeWindow).icpCompareYuv!(copy), copy);
        await wait(warmupMs);
        const before = await playbackSample(page);
        await page.waitForFunction((end) => performance.now() >= end, before.clockMs + sampleMs);
        const after = await playbackSample(page);
        const rates = playbackDelta(before, after, 'wasm', 1, false);
        const first = before.frames.yuvUpload!;
        const last = after.frames.yuvUpload!;
        const planes = last.planes - first.planes;
        const fromWorker = last.fromWorker - first.fromWorker;
        expect(planes).toBe(3 * rates.renderCalls);
        expect(fromWorker).toBe(copy ? 0 : planes);
        expect(page.workers()).toContain(decoder);
        expect(page.workers()).toContain(transport);
        // 按同步快照中的平面计数取左右边界。不能按毫秒截断，Firefox 可能把相邻任务记在同一毫秒。
        expect(first.planes % 3).toBe(0);
        rows.push({
          pair: pair + 1,
          copy,
          switchedMs,
          startMs: before.clockMs,
          endMs: after.clockMs,
          firstIndex: first.planes / 3,
          ...rates,
          planes,
          fromWorker,
          meanRenderMs: rates.renderSyncMs / rates.renderCalls,
        });
      }
    }
    const workerTimes = await readDecoder();
    const { frames } = await stop(page);
    const pageTimes = await page.evaluate(() => (window as unknown as ProbeWindow).icpYuvTimes!);
    const continuous = summarizeYuvTiming(pageTimes, workerTimes, rows);
    expect(pageTimes.completedMs.length * 3).toBe(frames.yuvUpload!.planes);
    expect(pageTimes.received.length).toBe(frames.yuvReceived);
    expect(continuous.toPageMs?.count).toBeGreaterThan(0);
    expect(continuous.idrCount).toBeGreaterThan(1);
    // 逐段只取稳定区内的相邻提交，另报完整时间线，避免切换时跨段的卡顿被两边同时遗漏。
    const segments = rows.map((row) => {
      const times = pageTimes.completedMs.slice(row.firstIndex, row.firstIndex + row.renderCalls);
      expect(times).toHaveLength(row.renderCalls);
      expect(times.length).toBeGreaterThan(1);
      const uploadGapMs = yuvGaps(times)!;
      expect(uploadGapMs.negative).toBe(0);
      return { ...row, uploadGapMs };
    });
    expect(frames.invalidI420).toBe(0);
    expect(frames.yuvReceived).toBe(frames.yuvAck);
    expect(frames.frameReceived).toBe(0);
    expect(frames.decoderWorkers).toBe(1);
    expect(frames.objectUrls).toBe(1);
    expect(frames.revokedUrls).toBe(frames.objectUrls);
    // 每个时基写独立文件，仅输出计数、耗时和长间隔所在的阶段。
    writeFileSync(
      'dist/reports/yuv-compare-' + browserName + '-' + bridgeLabel + '-' + clock + '.json',
      JSON.stringify(
        { ...environment(page), clock, alignedDigest, sampleMs, warmupMs, rows: segments, continuous, frames },
        null,
        2,
      ) + '\n',
    );
  });

/**
 * 在本机已经出图的连接上触发真实降级函数。先走浏览器内部重建，再让页面接到原 128 并换成单线程软解。
 * 换代前后核对 RTP 壳、解码器身份、实际画面、软解像素、合成帧的归还和停流确认，不依赖真实 GPU 故障。
 */
test('@media-wasm WebCodecs 降级后换解码器，RTP 保留且 112 恢复绘制', async ({
  page,
  baseURL,
  browserName,
  browser,
}) => {
  test.setTimeout(110000);
  const build = workerBuild(process.env.ICP_TEST_WASM);
  await prepareStopProbe(page, baseURL!, true, true, 'off', false, true, true);
  await page.addInitScript(trackMediaResources);
  await page.addInitScript(installFrameProbe, {
    ackAfterClose: false,
    delayMs: 0,
    checkI420: true,
    revokeOnStop: true,
  });
  await page.addInitScript(installFallbackFrames);
  await open(page);
  await start(page);
  const read = () =>
    page.evaluate(() => {
      const host = window as unknown as FallbackPage & MediaWindow & ProbeWindow;
      return { ...host.icpFallback, frames: host.icpMediaProbe, stats: host.callStats };
    });
  const before = await read();
  const decoder = () => page.workers().find((worker) => worker.url().includes('video.play.worker.js'));
  const rtp = page.workers().find((worker) => worker.url().startsWith('blob:'));
  const first = decoder()!;
  expect(rtp).toBeTruthy();
  expect(first).toBeTruthy();
  expect(before.frames.frameDrawn).toBeGreaterThan(0);
  const startMs = performance.now();
  // 故障由显式测试调用模拟。浏览器内部的软件解码可能不可用，原代码允许直接请求 WASM。
  await first.evaluate(() => (globalThis as DegradeProbe).icpTestDegrade());
  await expect
    .poll(async () => {
      if (decoder() !== first) return true;
      return first.evaluate(() => (globalThis as DegradeProbe).icpReadLinear().tier !== 0).catch(() => false);
    })
    .toBe(true);
  let software = false;
  let softwareFormat: string | null | undefined;
  if (decoder() === first) {
    const state = await first.evaluate(() => (globalThis as DegradeProbe).icpReadLinear()).catch(() => undefined);
    if (state?.tier === 1) {
      software = true;
      // 先看软件档实际格式，再单独验该格式的绘制。若直接跳到 WASM 则不能拿后者的画面充数。
      await expect
        .poll(async () => first.evaluate(() => !!(globalThis as DegradeProbe).icpFirstSoftware), { timeout: 12000 })
        .toBe(true);
      softwareFormat = await first.evaluate(() => (globalThis as DegradeProbe).icpFirstSoftware!.format);
      const drawings = async () => {
        const data = await read();
        return softwareFormat === 'I420' ? data.drawn : data.frames.frameDrawn;
      };
      const seen = await drawings();
      await expect.poll(drawings, { timeout: 12000 }).toBeGreaterThanOrEqual(seen + 5);
      expect(decoder()).toBe(first);
      await first.evaluate(() => (globalThis as DegradeProbe).icpTestDegrade());
    }
  }
  await expect.poll(() => Boolean(decoder() && decoder() !== first), { timeout: 10000 }).toBe(true);
  // 两次降级都产生 112。等新线程出现，再取基数，避免拿上一个档位绘制的图片当作 WASM 已出图。
  const switched = await read();
  await expect.poll(async () => (await read()).drawn, { timeout: 20000 }).toBeGreaterThanOrEqual(switched.drawn + 10);
  const firstSoftMs = performance.now() - startMs;
  const next = decoder()!;
  expect(next).toBeTruthy();
  expect(next).not.toBe(first);
  expect(page.workers()).toContain(rtp);
  expect(page.workers()).toHaveLength(2);
  const status = await next.evaluate(() => (globalThis as DegradeProbe).icpReadLinear());
  expect(Number(status.cid)).toBe(1000);
  expect(status.tier).toBe(2);
  expect(status.bytes).toBeGreaterThanOrEqual(workerInitialMiB(build) * 1024 ** 2);
  const active = await read();
  await stop(page);
  const end = await read();
  const outcomes = await page.evaluate(() => (window as unknown as StopProbe).stopResults);
  writeFileSync(
    'dist/reports/wasm-fallback-' + browserName + '-' + build + '.json',
    JSON.stringify(
      {
        build,
        version: browser.version(),
        software,
        softwareFormat,
        firstSoftMs,
        status,
        before,
        switched,
        active,
        end,
        outcomes,
      },
      null,
      2,
    ) + '\n',
  );
  expect(end.frames.wasmRequests).toBe(1);
  expect(end.frames.invalidI420).toBe(0);
  expect(end.frames.yuvReceived).toBeGreaterThanOrEqual(10);
  expect(end.frames.yuvAck).toBe(end.frames.yuvReceived);
  expect(end.frames.frameReceived).toBe(end.frames.frameClosed);
  expect(end.frames.objectUrls).toBe(end.frames.revokedUrls);
  expect(end.created).toBe(end.closed);
  expect(end.created).toBeGreaterThanOrEqual(end.drawn);
  expect(end.stats.workersCreated).toBe(3);
  expect(end.stats.workersClosed).toBe(3);
  // 锁定的 128 分支直接终止被取代的解码器。末次主动停止只涉及保留的 RTP 和新解码器。
  expect(outcomes).toEqual(['acknowledged', 'acknowledged']);
  expect(end.stats.invalidStops).toBe(0);
  expect(end.stats.intervals).toBe(0);
});

/** 原页面按秒显示数据，读取时保留样本本身的时间值，以便辨别跳秒和慢设备。 */
async function metrics(page: Page) {
  return page.evaluate(() => {
    const value = (selector: string) => Number(document.querySelector(selector)?.textContent);
    return {
      frames: (window as unknown as ProbeWindow).icpMediaProbe,
      clockMs: performance.now(),
      seconds: value('#stRun'),
      firstOutputMs: value('.m-first'),
      decoded: value('.m-total'),
      renderSkips: value('.m-drop'),
    };
  });
}

/** 终止线程之后等待已排入主线程的帧归还。没有条件补齐 close 时使用原始计数报告问题。 */
async function stop(page: Page) {
  await page.locator('#btnStop').click();
  await expect.poll(() => page.workers().length).toBe(0);
  await expect
    .poll(
      async () => {
        const { frames } = await metrics(page);
        return frames.frameReceived - frames.frameClosed;
      },
      { timeout: 3000 },
    )
    .toBe(0);
  return metrics(page);
}

/** 组合预热先从模拟器的第一个 cid 退出，等待 SDK 自行撤走 Worker 后再收回模拟器的循环与统计。 */
async function finishWarmup(page: Page, closeBeforeStop = builtBridge) {
  if (closeBeforeStop) {
    await page.evaluate(() => {
      const sdk = window as unknown as {
        cloudICP: { dispatch: { noplugin: { closeMspPlayerAndDom: (cid: number) => void } } };
      };
      sdk.cloudICP.dispatch.noplugin.closeMspPlayerAndDom(1000);
    });
    await expect.poll(() => page.workers().length).toBe(0);
  }
  await stop(page);
}

/** 先热身再只触发已建链但未出图的取消。独立模块对照和本业务对照共用停止方式及次数。 */
test('@media-retire 监控、电话和会议反复在初始化前挂断，确认每代退出', async ({ page, baseURL, browserName }) => {
  const { mode, count } = retirementOptions();
  test.setTimeout(90000 + count * 3000);
  await prepareRetirement(page, baseURL!, mode);
  await page.addInitScript(trackMediaResources);
  await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
  await open(page);
  await start(page);
  await finishWarmup(page, true);
  await retireCalls(page, browserName, mode, count);
});

// 仅测试已包含纯音频保护的组合。真实 RTP 壳和原编码器均在本地，不调用登录或服务端发起呼叫。
if (builtBridge && process.env.ICP_TEST_CAPTURE === '1') {
  test('@media-bridge 纯语音组呼换权、点呼同号重开和重新开麦', async ({ page, browserName, browser }) => {
    test.setTimeout(100000);
    await page.addInitScript(trackMediaResources);
    await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
    await open(page);
    await start(page);
    await finishWarmup(page);
    const data = await page.evaluate(exerciseVoice);
    writeFileSync(
      'dist/reports/voice-' + browserName + '-' + bridgeLabel + '.json',
      JSON.stringify({ browser: browser.version(), ...data }, null, 2) + '\n',
    );
    const { initial, final } = data;
    expect(data.speakerAlive).toBe(true);
    expect(data.roleKept).toBe(true);
    expect(data.answerAlive).toBe(true);
    expect(data.wrongLink).toBe(0);
    expect(data.closed).toBe(4);
    expect(data.players).toEqual([true, true, true, true]);
    expect(data.captures.map((capture) => capture.starts)).toEqual([1, 0, 0, 0, 2]);
    // 最后一路点呼中途显式停麦又重开，最终挂断共两次。其余实例只归还一次。
    expect(data.captures.map((capture) => capture.stops)).toEqual([1, 1, 1, 1, 2]);
    expect(final.requestedDevices).toBe(0);
    expect(final.workersCreated - initial.workersCreated).toBe(4);
    expect(final.workersClosed).toBe(final.workersCreated);
    expect(final.stopAcknowledged - initial.stopAcknowledged).toBe(4);
    expect(final.invalidStops).toBe(0);
    expect(final.intervals).toBe(0);
    expect(final.audioCreated).toBe(final.audioClosed);
    await expect.poll(() => page.workers().length).toBe(0);
  });
}

// 两组共用原码流、待绘帧保护和原子观测点。只比较 SDK 主动释放时是否等待本次停止的私有确认。
for (const confirm of [false, true]) {
  const variant = confirm ? 'confirmed' : 'immediate';
  test('@media-stop 同页重复停止及 Worker 清理进度 ' + variant, async ({ page, baseURL, browserName }) => {
    test.setTimeout(240_000);
    await prepareStopProbe(page, baseURL!, confirm);
    await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
    await open(page);
    const rows = [];
    for (const mode of ['webcodecs', 'wasm', 'webcodecs', 'wasm']) {
      await page.locator('#selMode').selectOption(mode);
      await start(page, mode);
      const startMs = performance.now();
      const result = await stop(page);
      const elapsedMs = performance.now() - startMs;
      const counters = await page.evaluate(() => {
        const host = window as unknown as StopProbe;
        return { samples: Array.from(host.stopCounters ?? []), outcomes: host.stopResults.slice() };
      });
      rows.push({
        mode,
        elapsedMs,
        ...counters,
        received: result.frames.frameReceived,
        closed: result.frames.frameClosed,
      });
      writeFileSync(
        'dist/reports/stop-' + browserName + '-' + variant + '.json',
        JSON.stringify({ env: environment(page), rows }, null, 2) + '\n',
      );
      const n = rows.length;
      // 两个 Worker 均必须在开流时拿到探针，且恰好收到一次页面停止投递。原组只记录分支执行次数。
      for (const offset of [0, 4]) expect(counters.samples.slice(offset, offset + 2)).toEqual([n, n]);
      if (confirm) {
        expect(counters.outcomes).toEqual(Array(n * 2).fill('acknowledged'));
        expect(counters.samples).toEqual(Array(8).fill(n));
      }
    }
    console.log(variant, rows.at(-1));
  });
}

// 分别隔离双路 WebCodecs 渲染和单路 WASM 的跨线程交付。每对条件轮换先后次序，防止混用不同页的计数。
for (const kind of ['render', 'transfer'] as const) {
  const wasm = kind === 'transfer';
  const mode = wasm ? 'wasm' : 'webcodecs';
  const streams = wasm ? 1 : 2;
  const subject = wasm ? 'WASM 独占 I420 副本转移' : '双路 WebCodecs 跳过绘制';
  test('@media-compare ' + subject, async ({ page, context }) => {
    test.setTimeout(repetitions * 2 * (100000 + seconds * 1500));
    const conditions = [];
    const config = { ...environment(page), kind, mode, streams, warmupSeconds: 3, seconds, repetitions };
    for (let run = 1; run <= repetitions; run++) {
      for (const experiment of run % 2 ? [false, true] : [true, false]) {
        const tab = await context.newPage();
        try {
          await tab.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, checkI420: wasm });
          await open(tab, mode, streams, !wasm && experiment);
          await start(tab, mode, streams);
          // 首帧之后才观察运行中的原线程，两个 WASM 条件都安装计时器。WebCodecs 不替换任何线程方法。
          const worker = wasm ? await observeTransfer(tab, experiment) : undefined;
          await tab.waitForFunction(() => Number(document.querySelector('#stRun')?.textContent) >= 3);
          const before = worker ? await readTransfer(worker) : undefined;
          const from = await playbackSample(tab);
          await tab.waitForFunction((until) => performance.now() >= until, from.clockMs + seconds * 1000, {
            polling: 50,
            timeout: (seconds + 15) * 1000,
          });
          const to = await playbackSample(tab);
          const transfer = worker && before ? transferDelta(before, await readTransfer(worker), experiment) : undefined;
          const rates = playbackDelta(from, to, mode, streams, !wasm && experiment);
          const end = await stop(tab);
          expect(end.frames.invalidI420).toBe(0);
          if (wasm) expect(end.frames.yuvAck).toBe(end.frames.yuvReceived);
          const row = { run, experiment, rates, transfer, from, to, end };
          conditions.push(row);
          console.log(subject, run, experiment ? '实验' : '基线', JSON.stringify({ rates, transfer }));
        } finally {
          // 即便采样断言失败也要终止该文档拥有的专用 Worker，避免干扰下一轮。
          await tab.close();
        }
      }
      writeFileSync('dist/reports/' + kind + '.json', JSON.stringify({ ...config, conditions }, null, 2) + '\n');
    }
  });
}

/**
 * 在同一文档轮换监控、视频电话、视频会议。先核对原 SDK 自己回收的资源，
 * 再调用模拟器停止按钮。原模拟器最后还会主动 terminate 两个线程，不能只看它兜底后的数量。
 */
for (const group of builtBridge ? [bridgeLabel] : ['baseline', 'guard', 'confirmed']) {
  const protect = group !== 'baseline';
  const confirmed = group === 'confirmed';
  const title = confirmed
    ? '@media-stop 三种业务确认释放'
    : callSuite + ' 监控、视频电话、会议交替开停和首帧前释放 ' + (protect ? '建链与待绘帧保护' : '原版');
  test(title, async ({ page, baseURL, browserName, browser }) => {
    const rounds = Number(process.env.ICP_CALL_ROUNDS || 6);
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 100) throw new Error('交替开停轮数应为 1 至 100');
    // 可选延长最后一次释放后的同页观察。保持每轮即时断言，禁止用晚到的回落掩盖提前挂断残留。
    const coolSeconds = Number(process.env.ICP_CALL_COOL_SECONDS || 0);
    if (![0, 30, 60].includes(coolSeconds)) throw new Error('交替开停尾部观察可选 0、30、60 秒');
    test.setTimeout(100000 + rounds * 3 * 35000 + coolSeconds * 1000);
    const kinds: MediaBusiness[] = ['monitor', 'video', 'conference'];
    const suffix = coolSeconds ? '-rounds' + rounds + '-cool' + coolSeconds : '';
    const file = 'dist/reports/calls-' + browserName + (protect ? '-' + group : '') + suffix + '.json';
    // 首轮失败也要能序列化空列表。每一项只写报告，不从 JSON 反向驱动下一轮业务。
    const rows: object[] = [];
    // 电话出图后的正常停流也可能命中待绘窗口。组合实验同时核查建链与帧的归属，单项另有固定时序对照。
    if (confirmed) await prepareStopProbe(page, baseURL!, true, true);
    else if (protect && !builtBridge)
      await fixtureScript(page, baseURL!, 'js/huaweiSDK/ICPSDK_ALL.js', (source) =>
        withFrameOwner(withOpeningChecks(source)),
      );
    await page.addInitScript(trackMediaResources);
    await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
    await open(page);
    await start(page);
    await finishWarmup(page);
    // 显式传 undefined 让实验在浏览器内取当前 SDK。撤销函数留在该测试页，
    // 避免将函数作为普通 JSON 取回 Node。每组拥有独立文档，失败时 Playwright 也会关闭整页。
    const cleanup = protect && !builtBridge ? await page.evaluateHandle(installOpeningRelease, undefined) : undefined;
    await page.evaluate(observeBusiness);
    const read = () => page.evaluate(() => (window as unknown as MediaWindow).callStats);
    const baseline = await read();
    // 不对 Gecko 调 CDP。可用物理内存是整机读数，不能当成本页占用。
    const processSession = browserName === 'chromium' ? await browser.newBrowserCDPSession() : undefined;
    const memory = async () => ({
      freeBytes: freemem(),
      // 本机媒体页可能尚未收到空闲预热回调，缺失时留空。单独记录共享页端长度，不能把它按 Worker 数量相乘。
      pageHeapBytes: await page.evaluate(() => {
        const host = window as Window & { MSP_GLOBAL_WASM_INSTANCE?: { HEAP8: Int8Array } };
        return host.MSP_GLOBAL_WASM_INSTANCE?.HEAP8.byteLength ?? null;
      }),
      processes: processSession ? await sampleProcesses(processSession) : null,
    });
    const config = {
      ...environment(page),
      browserName,
      rounds,
      coolSeconds,
      baseline,
      initialMemory: await memory(),
      protect,
      openingChecks: protect,
      pendingFrames: protect,
      confirmed,
      builtBridge,
      source: '1080p25 H.264，模拟下行，原无设备静默采集。提前关闭组不向解码器送包。',
    };
    for (let round = 1; round <= rounds; round++) {
      const early = round % 2 === 0;
      // 每四轮覆盖一次接通码与释放时机的笛卡尔积。监控只使用原 3003。
      for (const kind of kinds) {
        const rsp = kind !== 'monitor' && (round - 1) % 4 >= 2 ? 3006 : 3003;
        const before = await read();
        await page.evaluate(({ kind, early, rsp }) => (window as unknown as MediaWindow).chooseCall(kind, early, rsp), {
          kind,
          early,
          rsp,
        });
        // 完整组合在 waitForDom 的同步入口收到挂断，此时未申请采集或画布。
        // 按本次实际停止请求定位测试时刻，并在收尾核对这一路确实没有挂载，不能用未开始的空测通过。
        const beforeMount = early && builtBridge && process.env.ICP_TEST_FLOW === '1';
        if (early) {
          await page.evaluate(() => (window as unknown as MediaWindow).startEarly());
          if (beforeMount) {
            await expect
              .poll(async () => (await read()).earlyRequests, { timeout: 16000 })
              .toBe(before.earlyRequests + 1);
            await expect.poll(async () => (await read()).stopsSent).toBe(before.stopsSent + 2);
          } else await expect.poll(async () => (await read()).mounted, { timeout: 16000 }).toBe(before.mounted + 1);
        } else await start(page);
        const active = await read();
        const workersBeforeClose = page.workers().length;
        if (!early) await page.evaluate(() => (window as unknown as MediaWindow).closeCall());
        // 观察一个完整的短周期，分别记录播放器未登记时的请求结果和再次显式收尾后的资源。
        await page.waitForFunction(
          (until) => performance.now() >= until,
          await page.evaluate(() => performance.now() + 250),
        );
        const afterRequest = await read();
        if (!early || protect) {
          // terminate 已经被调用不代表浏览器能立即撤走线程。若仍有残留，保留角色和原子进度，便于定位阻塞点。
          try {
            await expect.poll(() => page.workers().length).toBe(0);
          } catch (error) {
            const pending = page.workers().map((worker) => {
              if (worker.url().startsWith('blob:')) return 'rtp';
              return worker.url().includes('video.play.worker') ? 'decoder' : 'other';
            });
            const progress = confirmed
              ? await page.evaluate(() => {
                  const host = window as unknown as StopProbe;
                  return { samples: Array.from(host.stopCounters ?? []), outcomes: host.stopResults.slice() };
                })
              : undefined;
            // 只读单个测试线程的单调时钟，区分可执行任务的线程与浏览器调试接口尚未撤销的引用。
            const responsive = await Promise.all(
              page
                .workers()
                .map((worker) =>
                  Promise.race([
                    worker.evaluate(() => Number.isFinite(performance.now())).catch(() => false),
                    wait(600).then(() => 'timeout'),
                  ]),
                ),
            );
            const failure = { round, kind, rsp, pending, responsive, afterRequest, progress, current: await read() };
            writeFileSync(file, JSON.stringify({ ...config, rows, failure }, null, 2) + '\n');
            throw error;
          }
        }
        const remaining = page.workers().length;
        // 基线若首次释放丢失，按模拟器的做法额外收尾，防止每轮残留问题累积拖垮本机。
        if (early && remaining) await page.evaluate(() => (window as unknown as MediaWindow).closeCall());
        // 原版可能在停止线程的瞬间遗留一张待绘帧。留下失败轮的现场，不能只落盘前一轮成功数据。
        const end = await (early ? metrics(page) : stop(page)).catch(async (error: unknown) => {
          const failure = { round, kind, rsp, remaining, afterRequest, end: await metrics(page) };
          writeFileSync(file, JSON.stringify({ ...config, rows, failure }, null, 2) + '\n');
          throw error;
        });
        await expect.poll(() => page.workers().length).toBe(0);
        await expect
          .poll(async () => {
            const stats = await read();
            return stats.audioCreated - stats.audioClosed;
          })
          .toBe(baseline.audioCreated - baseline.audioClosed);
        const closed = await read();
        const stoppedMemory = kind === 'conference' ? await memory() : undefined;
        // 包括预热在内，每轮所有线程都须成功执行主动停止分支。兜底终止虽能归零，但要单独判失败。
        const stopResults = confirmed
          ? await page.evaluate(() => (window as unknown as StopProbe).stopResults.slice())
          : undefined;
        rows.push({
          round,
          rsp,
          kind,
          early,
          workersBeforeClose,
          remaining,
          before,
          active,
          afterRequest,
          closed,
          end,
          stoppedMemory,
          stopResults,
        });
        writeFileSync(file, JSON.stringify({ ...config, rows }, null, 2) + '\n');
        console.log(
          kind,
          round,
          early ? '建链中释放' : '出图后释放',
          '原释放后线程',
          remaining,
          '兜底后定时器',
          closed.intervals,
        );
        expect(closed.requestedDevices).toBe(0);
        expect(closed.workersCreated).toBe(closed.workersClosed);
        expect(closed.invalidStops).toBe(0);
        expect(closed.stopsSent).toBe(closed.workersCreated);
        if (confirmed || builtBridge) {
          // 用真实 MessageChannel 的回包独立复核，不能仅依赖诊断字符串或 terminate 计数。
          expect(closed.unstartedStopped).toBe(closed.earlyRequests);
          expect(closed.stopPorts).toBe(closed.workersCreated - closed.earlyRequests);
          expect(closed.stopAcknowledged).toBe(closed.stopPorts);
        }
        if (confirmed) {
          // 明确挂断且尚未发出初始化的解码线程没有编解码器需要清理，由原路径直接终止。其余线程均需确认。
          expect(stopResults?.filter((status) => status === 'unstarted')).toHaveLength(closed.earlyRequests);
          expect(stopResults?.filter((status) => status === 'acknowledged')).toHaveLength(
            closed.workersCreated - closed.earlyRequests,
          );
        }
        expect(closed.captures).toBe(closed.capturesStopped);
        expect(closed.playersStopped).toBe(closed.mounted);
        expect(active.capturesStarted - before.capturesStarted).toBe(beforeMount || kind === 'monitor' ? 0 : 1);
        if (beforeMount) {
          expect(closed.mounted).toBe(before.mounted);
          expect(closed.captures).toBe(before.captures);
          expect(closed.audioCreated).toBe(before.audioCreated);
          expect(closed.initializedDecoders).toBe(before.initializedDecoders);
          expect(closed.workersCreated - before.workersCreated).toBe(2);
          expect(closed.workersClosed - before.workersClosed).toBe(2);
        }
        expect(closed.intervals).toBe(baseline.intervals);
        expect(end.frames.frameReceived).toBe(end.frames.frameClosed);
        expect(end.frames.objectUrls).toBe(end.frames.revokedUrls);
        expect(afterRequest.closeCalls - before.closeCalls).toBe(1);
        if (!early || protect) expect(remaining).toBe(0);
        if (freemem() < 1.5 * 1024 ** 3) throw new Error('本机内存余量不足，已结束当前测试');
      }
    }
    if (coolSeconds) {
      // 最后一轮已经完成常规停止与即时检查。此处不切页、不强制 GC，观察迟到的重建和浏览器自然回落。
      const started = performance.now();
      const reference = await read();
      const initial = (await metrics(page)).frames;
      const cooldown: object[] = [];
      for (const target of [3, 10, 20, 30, 60]) {
        if (target > coolSeconds) break;
        await wait(Math.max(0, target * 1000 - (performance.now() - started)));
        const stats = await read();
        const { frames } = await metrics(page);
        const workers = page.workers().length;
        const elapsedMs = Math.round(performance.now() - started);
        cooldown.push({
          elapsedMs,
          stats,
          workers,
          received: frames.frameReceived,
          closed: frames.frameClosed,
          drawn: frames.frameDrawn,
          urls: frames.objectUrls,
          revoked: frames.revokedUrls,
          memory: await memory(),
        });
        writeFileSync(file, JSON.stringify({ ...config, rows, cooldown }, null, 2) + '\n');
        // 即使新建资源又马上释放，累计计数也会变化。除了没有残留，还要确认旧会话不再启动。
        expect(stats).toEqual(reference);
        expect(workers).toBe(0);
        expect(frames.frameReceived).toBe(initial.frameReceived);
        expect(frames.frameClosed).toBe(initial.frameClosed);
        expect(frames.frameDrawn).toBe(initial.frameDrawn);
        expect(frames.objectUrls).toBe(initial.objectUrls);
        expect(frames.revokedUrls).toBe(initial.revokedUrls);
      }
    }
    await processSession?.detach();
    if (cleanup) {
      await cleanup.evaluate((uninstall) => uninstall());
      await cleanup.dispose();
    }
  });
}

/**
 * 固定停在静默采集已经启动、播放器还未登记的时刻。复用真实解码 Worker 和原 onclose，
 * 在同一个文档里故意让旧处理器最后完成，核对旧回调不会覆盖新号码的 map 条目。
 */
test(callSuite + ' 建链探测时断开、同号重开和换页回收', async ({ page, baseURL, browserName }) => {
  test.setTimeout(105000);
  if (!builtBridge) await fixtureScript(page, baseURL!, 'js/huaweiSDK/ICPSDK_ALL.js', withOpeningChecks);
  await page.addInitScript(trackMediaResources);
  await page.addInitScript(installFrameProbe, { ackAfterClose: false, delayMs: 0, revokeOnStop: true });
  await open(page);
  await start(page);
  await finishWarmup(page);
  if (!builtBridge) await page.evaluateHandle(installOpeningRelease, undefined);
  await page.evaluate(observeBusiness);
  const read = () => page.evaluate(() => (window as unknown as MediaWindow).callStats);
  // 只记录角色、相对耗时和计数。不要在报告里保存 Worker 对象、Blob 地址或真实用户信息。
  const evidence = [];
  // 每次只阻塞下一路的解码能力探测。断线使用原 onclose，异常处理走无远端服务的本地分支。
  for (const reason of ['disconnect', 'reuse', 'pagehide']) {
    const before = await read();
    await page.evaluate((reason) => {
      const host = window as unknown as MediaWindow & {
        resumeProbe: () => void;
        replayOldEvents: () => void;
        probeBlocked: boolean;
        cloudICP: {
          dispatch: {
            noplugin: {
              checkVideoDecodeSupport: (config: unknown) => Promise<void>;
              buildWebsocketCon: (...args: unknown[]) => {
                onclose: (data: unknown) => void;
                onerror: (data: unknown) => void;
              };
            };
          };
        };
      };
      const runtime = host.cloudICP.dispatch.noplugin;
      const probe = runtime.checkVideoDecodeSupport;
      const build = runtime.buildWebsocketCon;
      host.probeBlocked = false;
      runtime.checkVideoDecodeSupport = (config) => {
        runtime.checkVideoDecodeSupport = probe;
        return new Promise<void>((resolve) => {
          host.resumeProbe = resolve;
          host.probeBlocked = true;
        }).then(() => probe.call(runtime, config));
      };
      host.chooseCall('conference', false, 3006);
      runtime.buildWebsocketCon = function (...args) {
        runtime.buildWebsocketCon = build;
        const link = build.apply(this, args);
        // 让旧连接的错误、关闭消息在同号新播放器挂载后才到达，验证按 cid 清理不会误伤新路。
        host.replayOldEvents = () => {
          link.onerror({ cid: 4001, code: 1006 });
          link.onclose({ cid: 4001, code: 1000 });
        };
        if (reason === 'disconnect') host.closeCall = () => link.onclose({ cid: 4001, code: 1000 });
        return link;
      };
      host.startEarly();
    }, reason);
    await page.waitForFunction(() => (window as unknown as { probeBlocked: boolean }).probeBlocked);
    await expect.poll(() => page.workers().length).toBe(2);
    const old = new Set(page.workers());
    const started = performance.now();
    /** 失败时记录残留角色、停止确认和浏览器是否仍可执行任务，不保留 Worker 地址或业务对象。 */
    async function checkExited(which: 'old' | 'all') {
      const pending = () => page.workers().filter((worker) => which === 'all' || old.has(worker));
      try {
        await expect.poll(() => pending().length, { message: reason + ' 等待专用线程退出 ' + which }).toBe(0);
      } catch (error) {
        const remaining = await Promise.all(
          pending().map(async (worker) => {
            // 有些浏览器调试器仍列出已经不可执行的 Worker。两种情况都视为未通过，另记探测结果。
            const role = worker.url().startsWith('blob:') ? 'rtp' : 'decoder';
            const state = await Promise.race([
              worker
                .evaluate(() => (typeof globalThis.onmessage === 'function' ? 'listening' : 'loading'))
                .catch(() => 'closed'),
              wait(500).then(() => 'unresponsive'),
            ]);
            return { role, state, previous: old.has(worker) };
          }),
        );
        const label = builtBridge ? bridgeLabel : 'guard';
        const report = {
          reason,
          which,
          before,
          after: await read(),
          remaining,
          elapsedMs: Math.round(performance.now() - started),
        };
        console.log('退出超时', JSON.stringify(report));
        writeFileSync(
          'dist/reports/exit-' + browserName + '-' + label + '-' + Date.now() + '.json',
          JSON.stringify(report, null, 2) + '\n',
        );
        throw error;
      }
    }
    if (reason === 'reuse') {
      await page.evaluate(() => (window as unknown as MediaWindow).startEarly());
      await expect.poll(async () => (await read()).mounted).toBe(before.mounted + 1);
    } else if (reason === 'disconnect') {
      await page.evaluate(() => (window as unknown as MediaWindow).closeCall());
    } else {
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    }
    await expect.poll(async () => (await read()).capturesStopped).toBe(before.capturesStopped + 1);
    await page.evaluate(() => (window as unknown as { resumeProbe: () => void }).resumeProbe());
    if (reason === 'reuse') {
      await page.evaluate(() => (window as unknown as { replayOldEvents: () => void }).replayOldEvents());
      expect((await read()).playersStopped).toBe(before.playersStopped);
      // 本地挂断不等待旧线程的清理回报。新路已挂载时，旧 Worker 可能仍在退出，不能只看瞬时总数。
      // 按实际实例身份分别断言旧路全部消失、新路的 RTP 和解码线程都保留，避免误关新路也凑出两个。
      const remaining = () => page.workers().filter((worker) => old.has(worker));
      const overlapping = remaining().map((worker) => (worker.url().startsWith('blob:') ? 'rtp' : 'decoder'));
      await checkExited('old');
      await expect.poll(() => page.workers().length).toBe(2);
      const live = page.workers();
      expect(live.every((worker) => !old.has(worker))).toBe(true);
      expect(live.filter((worker) => worker.url().includes('video.play.worker.js'))).toHaveLength(1);
      expect(live.filter((worker) => worker.url().startsWith('blob:'))).toHaveLength(1);
      const active = await read();
      expect(active.workersCreated - before.workersCreated).toBe(4);
      expect(active.workersClosed - before.workersClosed).toBe(2);
      expect(active.playersStopped).toBe(before.playersStopped);
      evidence.push({ reason, overlapping, elapsedMs: Math.round(performance.now() - started), active });
      await page.evaluate(() => {
        const api = window as unknown as {
          cloudICP: { dispatch: { noplugin: { closeMspPlayerAndDom: (cid: number) => void } } };
        };
        api.cloudICP.dispatch.noplugin.closeMspPlayerAndDom(4001);
      });
    }
    await checkExited('all');
    const after = await read();
    expect(after.mounted - before.mounted).toBe(reason === 'reuse' ? 1 : 0);
    expect(after.captures).toBe(after.capturesStopped);
    expect(after.playersStopped).toBe(after.mounted);
    expect(after.workersCreated).toBe(after.workersClosed);
    expect(after.invalidStops).toBe(0);
    expect(after.stopsSent).toBe(after.workersCreated);
    if (builtBridge) {
      // 三种中断各有一只未初始化的解码器。只有同号重开后的新路实际发过初始化。
      expect(after.unstartedStopped - before.unstartedStopped).toBe(1);
      expect(after.initializedDecoders - before.initializedDecoders).toBe(reason === 'reuse' ? 1 : 0);
      expect(after.stopPorts).toBe(after.workersCreated - after.unstartedStopped);
      expect(after.stopAcknowledged).toBe(after.stopPorts);
    }
    await expect.poll(async () => (await read()).audioClosed).toBe(after.audioCreated);
    evidence.push({ reason, after: await read() });
    const label = builtBridge ? bridgeLabel : 'guard';
    writeFileSync(
      'dist/reports/reuse-' + browserName + '-' + label + '.json',
      JSON.stringify({ ...environment(page), label, evidence }, null, 2) + '\n',
    );
  }
});

// 25 fps 的周期约为 40 ms。人为延迟 90 ms 后再送入原处理器，便于观察多帧同时被主线程持有。
// 这里模拟的是异步消费者变慢，不等同于真实网络拥塞、主线程阻塞或设备解码不足。
test('@media-flow 单消费者慢绘制，确认与有界队列的独立对照', async ({ page, context }) => {
  test.setTimeout(repetitions * 3 * (85000 + seconds * 1500));
  const conditions = [];
  const groups = [
    { policy: 'baseline', ackAfterClose: false, capacity: 0 },
    { policy: 'ack', ackAfterClose: true, capacity: 0 },
    // 25 帧/秒 × 0.09 秒 ≈ 2.25 帧，向上取整为 3。只是本固定输入的实验值。
    { policy: 'bounded', ackAfterClose: false, capacity: 3 },
  ];
  for (let run = 1; run <= repetitions; run++) {
    // 轮换执行次序，让三种条件分别出现在开头、中间、末尾，减轻热机和系统负载的影响。
    for (const { policy, ackAfterClose, capacity } of groups) {
      const tab = await context.newPage();
      await tab.addInitScript(installFrameProbe, { ackAfterClose, delayMs: 90, capacity });
      await open(tab);
      await start(tab);
      // 初次 ACK 之前 Worker 仍按旧页面策略发送，启动突发单列，不能混进稳定期峰值。
      await tab.waitForFunction(() => Number(document.querySelector('#stRun')?.textContent) >= 3);
      await tab.evaluate(() => {
        const frames = (window as unknown as ProbeWindow).icpMediaProbe;
        frames.samplePeak = frames.frameReceived - frames.frameClosed;
      });
      const from = await metrics(tab);
      await tab.waitForFunction(
        (end) => Number(document.querySelector('#stRun')?.textContent) >= end,
        from.seconds + seconds,
        { timeout: (seconds + 15) * 1000 },
      );
      const to = await metrics(tab);
      const end = await stop(tab);
      await tab.close();
      const drawn = to.frames.frameDrawn - from.frames.frameDrawn;
      const drawFps = Number(((drawn * 1000) / (to.clockMs - from.clockMs)).toFixed(2));
      const row = { run, policy, ackAfterClose, capacity, delayMs: 90, drawFps, from, to, end };
      conditions.push(row);
      console.log(
        '慢消费',
        JSON.stringify({
          run,
          policy,
          drawFps,
          peak: end.frames.framePeak,
          stablePeak: to.frames.samplePeak,
          frames: end.frames.frameReceived,
          ack: end.frames.frameAck,
        }),
      );
      if (capacity) expect(end.frames.queuedPeak).toBeLessThanOrEqual(capacity);
      expect(drawn).toBeGreaterThan(0);
      if (ackAfterClose) expect(end.frames.frameAck).toBeGreaterThan(0);
      else expect(end.frames.frameAck).toBe(0);
    }
    groups.push(groups.shift()!);
    writeFileSync('dist/reports/flow.json', JSON.stringify({ ...environment(page), conditions }, null, 2) + '\n');
  }
});

const chainName = builtBridge ? '候选组合链' : '原打包链';

/** 每路有壳与解码两个线程。只认原生端口回传的确认，超时强制退出即使线程归零也必须报告失败。 */
function checkSdkStop(resources: MediaWindow['callStats'], frames: ProbeWindow['icpMediaProbe'], links: number) {
  const threads = links * 2;
  expect(resources).toMatchObject({
    workersCreated: threads,
    workersClosed: threads,
    stopsSent: threads,
    stopPorts: threads,
    stopAcknowledged: threads,
    invalidStops: 0,
    requestedDevices: 0,
    intervals: 0,
    audioClosed: resources.audioCreated,
  });
  expect(frames.frameReceived).toBe(frames.frameClosed);
  expect(frames.objectUrls).toBe(frames.revokedUrls);
}

test('@media-cycles ' + chainName + '重复启停同一页面', async ({ page, browserName, baseURL }) => {
  test.setTimeout(90000 + count * 20000);
  if (builtBridge) {
    if (control !== 'baseline') throw new Error('候选开停固定由 SDK 释放线程和测试页回收临时 URL，不叠加原件对照');
    await page.addInitScript(trackMediaResources);
    await fixtureScript(page, baseURL!, 'js/mock-monitor.js', withSdkStop);
  }
  await page.addInitScript(installFrameProbe, {
    ackAfterClose: false,
    delayMs: 0,
    revokeOnStop: builtBridge || control === 'revoke-url',
  });
  await open(page);
  // Firefox 仍检查所有可观察资源，不使用不存在的 CDP 堆与脱离节点数据。
  const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
  const rows = [];
  try {
    for (let round = 1; round <= count; round++) {
      await start(page);
      const running = await metrics(page);
      expect(running.frames.frameDrawn).toBeGreaterThan(rows.at(-1)?.end.frames.frameDrawn ?? 0);
      const activeWorkers = page.workers().length;
      const end = await stop(page);
      const resources = builtBridge ? await page.evaluate(() => (window as unknown as MediaWindow).callStats) : null;
      // 仅对本地临时测试页面清除日志，保留相同播放链。对照 DOM 计数从而排除日志文本的影响。
      if (control === 'clear-log') await page.evaluate(() => document.getElementById('log')?.replaceChildren());
      // 模拟页每条日志含一个 div 和文本节点，最多保留 600 行。区分日志增长与脱离文档的播放器。
      const { logNodes, visibleNodes, canvases } = await page.evaluate(() => {
        function size(root: Node) {
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_ALL);
          let total = 0;
          while (walker.nextNode()) total++;
          return total;
        }
        return {
          logNodes: size(document.getElementById('log')!),
          visibleNodes: size(document),
          canvases: document.querySelectorAll('canvas').length,
        };
      });
      // 每次关停后使用相同 GC 条件观察 JS 可达对象。它不是 GPU、WASM、进程 RSS 或真实用户的自然回落曲线。
      await cdp?.send('HeapProfiler.collectGarbage');
      const heap = await cdp?.send('Runtime.getHeapUsage');
      const dom = await cdp?.send('Memory.getDOMCounters');
      rows.push({
        round,
        activeWorkers,
        stoppedWorkers: page.workers().length,
        end,
        resources,
        jsHeapBytes: heap?.usedSize ?? null,
        backingBytes: heap?.backingStorageSize ?? null,
        documents: dom?.documents ?? null,
        nodes: dom?.nodes ?? null,
        logNodes,
        visibleNodes,
        canvases,
        nonLogNodes: dom ? dom.nodes - logNodes : null,
        jsEventListeners: dom?.jsEventListeners ?? null,
      });
      if (resources) checkSdkStop(resources, end.frames, round);
      console.log('轮次', round, '停流后 Worker', page.workers().length, 'JS 堆', heap?.usedSize ?? '未知');
    }
  } finally {
    // 只在最后请求一次脱离文档的节点摘要，避免持续打开 DOM 调试域本身改变保留关系。
    // 仅按标签名计数，不写出原元素属性或业务内容。
    let detached: Record<string, number> | undefined;
    // 所有开停已结束。先在未开启 DOM 调试域前校准，不把校准后的数字写回历史行。
    const logCalibration = cdp && rows.length === count ? await measureLogNodes(page, cdp) : undefined;
    try {
      if (cdp) {
        await cdp.send('DOM.enable');
        const result = await cdp.send('DOM.getDetachedDomNodes');
        detached = {};
        for (const info of result.detachedNodes) {
          const tag = info.treeNode.nodeName;
          detached[tag] = (detached[tag] ?? 0) + 1;
        }
      }
    } catch {
      console.log('当前浏览器不提供脱离文档的节点摘要。');
    }
    await cdp?.detach();
    const reportPrefix = builtBridge ? 'cycles-' + bridgeLabel : 'cycles';
    const reportName = reportPrefix + (control === 'baseline' ? '' : '-' + control) + (cdp ? '' : '-' + browserName);
    writeFileSync(
      'dist/reports/' + reportName + '.json',
      JSON.stringify({ ...environment(page), control, count, rows, detached, logCalibration }, null, 2) + '\n',
    );
  }
  expect(rows).toHaveLength(count);
});

/**
 * 连续播放和停流后自然回落。默认运行 180 秒、停止后跟踪 30 秒。这里不主动 GC，
 * 由浏览器自行决定回收时机。播放中的工作集、JS 堆和帧持有数量是三个独立指标。
 */
const stabilityTitle = '@media-stability ' + chainName + '连续播放、内存采样与停流回落';
test(stabilityTitle, async ({ page, browser, browserName, baseURL }) => {
  const mode = process.env.ICP_STABLE_MODE || 'webcodecs';
  const wasm = process.env.ICP_TEST_WASM ? workerBuild(process.env.ICP_TEST_WASM) : undefined;
  const streams = Number(process.env.ICP_STABLE_STREAMS || 1);
  const duration = Number(process.env.ICP_STABLE_SECONDS || 180);
  const cool = Number(process.env.ICP_COOL_SECONDS || 30);
  // 默认只观察。显式比较时两组都装计时器，唯一的差别在于是否转移已复制的 I420 缓冲区。
  const delivery = process.env.ICP_WASM_DELIVERY || 'original';
  if (!['wasm', 'webcodecs'].includes(mode) || ![1, 2, 4].includes(streams)) throw new Error('未知的解码方式或路数');
  if (!['original', 'copy', 'transfer'].includes(delivery)) throw new Error('未知的像素传输方式');
  if (delivery !== 'original' && (mode !== 'wasm' || streams !== 1))
    throw new Error('独占缓冲区传输实验只支持单路 WASM');
  if (!Number.isInteger(duration) || duration < 15 || duration > 28800) throw new Error('采样时长应为 15 至 28800 秒');
  if (!Number.isInteger(cool) || cool < 5 || cool > 600) throw new Error('停流观察时长应为 5 至 600 秒');
  // 同一个文档连续开停，每轮独立保留播放与冷却阶段。比较时两组均保护待绘帧，避免用漏帧换取低读数。
  const rounds = Number(process.env.ICP_STABLE_ROUNDS ?? 1);
  const stopMode = process.env.ICP_STABLE_STOP || (builtBridge ? 'sdk' : 'original');
  // 连续性观测只用于有帧释放保护的 WebCodecs 对照，避免用吞掉帧或提前终止模拟器的结果比较间隔。
  const clock = process.env.ICP_STABLE_CLOCK || 'off';
  if (clock !== 'off' && clock !== 'original' && clock !== 'aligned') throw new Error('未知的合成源时钟');
  if (clock !== 'off' && (mode !== 'webcodecs' || stopMode === 'original'))
    throw new Error('连续性观测需要 WebCodecs 及 guard 或 confirmed 停止保护');
  // 每个条件必须用相同的合成源时基和相同观察点，避免将送入时钟误差误判成缩放开销。
  const drawMode = parseDrawMode(process.env.ICP_STABLE_DRAW);
  if (builtBridge) {
    // 单项探针会改写 SDK 或 Worker，因而不能再声称测的是清单内的六文件。只撤去模拟器的二次终止。
    if (stopMode !== 'sdk' || delivery !== 'original' || clock !== 'off' || drawMode !== 'off')
      throw new Error('候选稳态仅允许 SDK 自身停止，不叠加传输、校时或绘制探针');
    await fixtureScript(page, baseURL!, 'js/mock-monitor.js', withSdkStop);
  }
  if (drawMode !== 'off') {
    if (clock !== 'aligned') throw new Error('绘制计时仅允许校时组');
    await page.addInitScript(installDrawCost);
    await fixtureScript(page, baseURL!, 'js/msp-plugin.js', (source) => withDrawCost(source, drawMode));
  }
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 12) throw new Error('连续开停轮数须为 1～12');
  if (!builtBridge && !['original', 'guard', 'confirmed'].includes(stopMode)) throw new Error('不支持的停止策略');
  if (!builtBridge && wasm && (stopMode !== 'confirmed' || delivery !== 'original' || drawMode !== 'off'))
    throw new Error('复编稳态只比较原交付方式和同一路径的确认停流，禁止叠加其它传输或绘制实验');
  // 两个对照组均去掉模拟器额外的 terminate，保留相同的待绘帧保护与异步检查，仅停止策略不同。
  if (!builtBridge && stopMode !== 'original')
    await prepareStopProbe(page, baseURL!, stopMode === 'confirmed', true, clock, drawMode === 'worker', !!wasm);
  test.setTimeout(rounds * (120000 + (duration + cool) * 1600));
  const suffix = rounds === 1 && stopMode === 'original' ? '' : '-' + stopMode + '-r' + rounds + '-cool' + cool;
  const id =
    'stability-' +
    mode +
    '-' +
    streams +
    '-' +
    duration +
    (delivery === 'original' ? '' : '-' + delivery) +
    suffix +
    (clock === 'off' ? '' : '-clock-' + clock) +
    (drawMode === 'off' ? '' : '-draw-' + drawMode) +
    (wasm && !builtBridge ? '-worker-' + wasm : '') +
    (builtBridge ? '-' + bridgeLabel : '') +
    (browserName === 'chromium' ? '' : '-' + browserName);
  await page.addInitScript(trackMediaResources);
  await page.addInitScript(installFrameProbe, {
    ackAfterClose: false,
    delayMs: 0,
    checkI420: delivery !== 'original' || (!!wasm && mode === 'wasm'),
    perStream: true,
    // 壳线程是模拟器专用的 Blob。两组都随线程归还，不能将模拟器未释放的 URL 计成 SDK 泄漏。
    revokeOnStop: stopMode !== 'original',
  });
  await open(page, mode, streams);
  // Gecko 不支持 Chromium 调试协议。仍核对逐路计数与退出，不填造进程内存或 JS 堆读数。
  const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
  const processSession = browserName === 'chromium' ? await browser.newBrowserCDPSession() : null;
  const rows: Awaited<ReturnType<typeof snapshot>>[] = [];
  // files 为只读基线，实际替换的两个响应另列整份摘要。只在显式实验时采样线性内存。
  // 组合沿用 RTP 分档标签，实际响应来自本轮按需解码供件。不能把历史对照的摘要写进新报告。
  const workerFiles = wasm
    ? Object.fromEntries(integrated ? sessionWorkerSignatures() : workerSignatures(wasm))
    : undefined;
  const config = {
    ...environment(page),
    mode,
    streams,
    duration,
    cool,
    delivery,
    rounds,
    stopMode,
    clock,
    drawMode,
    wasm,
    workerFiles,
  };
  type Linear = { cid: number; bytes: number; tier: number };
  /** 不保留 Worker 或 HEAP8。编号和字节数来自同一同步读取，不跨线程拼凑同一路的增长数据。 */
  async function linearMemory() {
    const decoders = page.workers().filter((worker) => worker.url().includes('video.play.worker.js'));
    const samples = await Promise.all(
      decoders.map((worker) =>
        worker.evaluate(() => (globalThis as typeof globalThis & { icpReadLinear: () => Linear }).icpReadLinear()),
      ),
    );
    samples.sort((a, b) => a.cid - b.cid);
    expect(samples).toHaveLength(streams);
    expect(new Set(samples.map((item) => item.cid)).size).toBe(streams);
    for (const sample of samples) {
      expect(sample.bytes).toBeGreaterThanOrEqual(workerInitialMiB(wasm!) * 1024 ** 2);
      expect(sample.bytes % 65536).toBe(0);
      if (mode === 'wasm') expect(sample.tier).toBe(2);
      else expect(sample.tier).toBeLessThan(2);
    }
    return samples;
  }
  const continuity: Awaited<ReturnType<typeof readContinuity>>[] = [];
  let round = 0;
  let decoder: Worker | undefined;

  /** 按页面单调时钟计算帧率，同步保留每路解码总数。预热、采样和停流时刻分开记录。 */
  async function snapshot(phase: string) {
    const { frames, clockMs, seconds } = await metrics(page);
    // 只在播放阶段读取现存线程。停止后线程已被 terminate，不保留对线程和像素的额外引用。
    const transfer = decoder ? await readTransfer(decoder) : undefined;
    const playback = phase === 'playing' ? await playbackSample(page) : undefined;
    const linear = phase === 'playing' && wasm && !builtBridge ? await linearMemory() : undefined;
    const decoded = await page
      .locator('.m-total')
      .evaluateAll((nodes) => nodes.map((node) => Number(node.textContent)));
    const heap = await cdp?.send('Runtime.getHeapUsage');
    const processes = processSession ? await sampleProcesses(processSession) : null;
    const resources = await page.evaluate(() => (window as unknown as MediaWindow).callStats);
    return {
      phase,
      round,
      resources,
      linear,
      transfer,
      playback,
      clockMs,
      seconds,
      frames,
      decoded,
      workers: page.workers().length,
      jsHeapBytes: heap?.usedSize ?? null,
      backingBytes: heap?.backingStorageSize ?? null,
      processes,
    };
  }
  /** 每轮更新本次报告，即使浏览器中途无响应，也可以从上一个采样点追查。 */
  async function record(phase: string) {
    const row = await snapshot(phase);
    rows.push(row);
    writeFileSync('dist/reports/' + id + '.json', JSON.stringify({ ...config, rows, continuity }, null, 2) + '\n');
    const rss = row.processes?.workingSetBytes ?? null;
    console.log(
      id,
      phase,
      row.seconds + 's',
      mode === 'webcodecs' ? '绘制' : '收到 YUV',
      mode === 'webcodecs' ? row.frames.frameDrawn : row.frames.yuvReceived,
      '进程工作集合计',
      rss === null ? '未知' : Math.round(rss / 2 ** 20) + ' MiB',
    );
    if (phase === 'playing' && freemem() < 1024 ** 3) throw new Error('本机可用内存不足 1 GiB，已停止本次媒体测试');
    return row;
  }
  /** 结束前各读取一次。页面计数从本轮首帧开始，线程计数从所有路出图后开始，不跨边界相减。 */
  async function readContinuity(read: Awaited<ReturnType<typeof beginDecodeSample>>) {
    const workers = await read();
    const sample = await page.evaluate(() => {
      const host = window as unknown as ContinuityWindow & ProbeWindow;
      const state = host.icpGaps!.snapshot(performance.now());
      return { ...state, draws: host.icpMediaProbe.streams.slice(-state.rows.length) };
    });
    expect(sample.rows).toHaveLength(streams);
    for (const [index, row] of sample.rows.entries()) {
      const worker = workers[index]!;
      expect(worker.submitted).toBeGreaterThan(0);
      expect(worker.transferred).toBeGreaterThan(0);
      // 只要出现一次不支持、异常回退或已准备但未发送，均不能将此轮算作成功的离屏转换。
      expect(worker.fallback).toBe(0);
      expect(worker.prepared).toBe(drawMode === 'worker' ? worker.transferred : 0);
      expect(row.feedCount).toBe(sample.rows[0]!.feedCount);
      expect(row.drawCount).toBeGreaterThan(0);
      // 同一任务内抓两套独立计数，任何错路、重建或重复采样都会使这组核对失败。
      expect(sample.draws[index]).toMatchObject({
        received: row.arrivalCount,
        drawn: row.drawCount,
        longestGapMs: row.maxDrawGapMs,
        stalls: row.stalls,
      });
    }
    return { round, workers, ...sample, common: commonGaps(sample) };
  }
  /** 独立一轮的增量从本轮首个播放采样计算，保留跨轮累计计数供核对。 */
  async function measureRound() {
    await start(page, mode, streams);
    const read = clock === 'off' ? undefined : await beginDecodeSample(page, streams);
    if (delivery !== 'original') decoder = await observeTransfer(page, delivery === 'transfer');
    let current = await record('playing');
    const first = current;
    // 原面板在下一次秒级刷新前可能仍显示上一轮结束的秒数。按本轮首个出图样本的单调时钟定终点。
    const playingUntil = first.clockMs + duration * 1000;
    while (current.clockMs < playingUntil) {
      const until = Math.min(current.clockMs + 15000, playingUntil);
      await page.waitForFunction((goal) => performance.now() >= goal, until, {
        polling: 100,
        timeout: 30000,
      });
      const previous = current;
      current = await record('playing');
      expect(current.decoded).toHaveLength(streams);
      // 末尾若不足一个完整统计周期，不要求恰好多出一帧，最终仍会核对从启动到结束的增量。
      if (current.clockMs - previous.clockMs >= 5000) {
        for (let i = 0; i < streams; i++) expect(current.decoded[i]).toBeGreaterThan(previous.decoded[i]!);
      }
    }
    if (mode === 'webcodecs') expect(current.frames.frameDrawn).toBeGreaterThan(first.frames.frameDrawn);
    else expect(current.frames.yuvReceived).toBeGreaterThan(first.frames.yuvReceived);
    if (decoder) {
      const result = transferDelta(first.transfer!, current.transfer!, delivery === 'transfer');
      const rates = playbackDelta(first.playback!, current.playback!, 'wasm', 1, false);
      console.log('稳定期像素交付', delivery, JSON.stringify({ result, rates }));
      decoder = undefined;
    }
    if (drawMode !== 'off') {
      const before = first.playback!;
      const after = current.playback!;
      const costs = drawDelta(before.drawCosts!, after.drawCosts!, after.render.n - before.render.n, drawMode);
      console.log('单帧同步绘制毫秒', drawMode, JSON.stringify(costs));
    }
    if (read) continuity.push(await readContinuity(read));
    await stop(page);
    const stopped = await record('stopped');
    if (builtBridge) checkSdkStop(stopped.resources, stopped.frames, round * streams);
    else if (stopMode !== 'original') {
      const count = round * streams * 2;
      expect(stopped.resources).toMatchObject({
        workersCreated: count,
        workersClosed: count,
        stopsSent: count,
        invalidStops: 0,
        requestedDevices: 0,
      });
      expect(stopped.frames.objectUrls).toBe(stopped.frames.revokedUrls);
    }
    if (mode === 'wasm') {
      expect(stopped.frames.invalidI420).toBe(0);
      if (wasm) expect(stopped.frames.yuvReceived).toBeGreaterThan(0);
      expect(stopped.frames.yuvAck).toBe(stopped.frames.yuvReceived);
    }
    const deadline = stopped.clockMs + cool * 1000;
    // 停止后原计时器不再推进，直接按浏览器单调时钟观察，不通过强制回收获得偏低读数。
    let previous = stopped;
    while (previous.clockMs < deadline) {
      const until = Math.min(previous.clockMs + 15000, deadline);
      await page.waitForFunction((goal) => performance.now() >= goal, until, { timeout: 30000, polling: 250 });
      previous = await record('idle');
      expect(previous.workers).toBe(0);
      expect(previous.resources.audioCreated).toBe(previous.resources.audioClosed);
      expect(previous.resources.intervals).toBe(rows[0]!.resources.intervals);
      expect(previous.resources.workersCreated).toBe(stopped.resources.workersCreated);
      expect(previous.frames.frameReceived).toBe(stopped.frames.frameReceived);
      expect(previous.frames.frameReceived).toBe(previous.frames.frameClosed);
      expect(previous.frames.frameDrawn).toBe(stopped.frames.frameDrawn);
      expect(previous.frames.yuvReceived).toBe(stopped.frames.yuvReceived);
    }
    if (stopMode === 'confirmed') {
      const results = await page.evaluate(() => (window as unknown as StopProbe).stopResults);
      expect(results).toEqual(Array(round * streams * 2).fill('acknowledged'));
    }
  }
  try {
    await record('before');
    for (round = 1; round <= rounds; round++) await measureRound();
  } finally {
    if (await page.locator('#btnStop').isEnabled()) await page.locator('#btnStop').click();
    await cdp?.detach();
    await processSession?.detach();
  }
});
