/**
 * 独立 SDK 的语音样本回放。只读运行清单中自带的中英文提示音，按原 114 后的播放器入口喂入。
 * 在页面内逐包比对透传内容、回调与本地排程，报告只写时长、计数和文件摘要。禁止使用外部录音或麦克风。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { playerBaseline, playerPath, preparePlayerCandidate } from '../../build/player-candidate';
import { sha256, targets } from '../../build/runtime';
import { fixtureScript } from './media-fixture';
import { audioLifecycle } from './sdk-audio-lifecycle';
import { installSpeechMeter, type SpeechWindow } from './sdk-speech-quality';
import type { PcmAudioScheduler } from '../../src/sdk/audio/adaptive-output';

/** 独立宿主和计数对照使用相同的本机空白页。诊断组另行装配播放器，不能覆盖独立候选的测试响应。 */
async function openSpeechHost(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  await page
    .context()
    .route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
  await page.context().routeWebSocket('**/*', (ws) => ws.close());
  await page.route('**/sdk/multi/speech.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  );
  await page.goto('sdk/multi/speech.html');
}

/** 只在测试宿主内解码 WAV 并规整为 8 kHz 单声道。浏览器的重采样和声道混合可能有少量差异。 */
async function speechTrial({ url, audio, stalled }: { url: string; audio: string; stalled: boolean }) {
  const raw = await fetch(audio).then((response) => response.arrayBuffer());
  const reader = new OfflineAudioContext(1, 8000, 8000);
  const wav = await reader.decodeAudioData(raw);
  const offline = new OfflineAudioContext(1, wav.length, 8000);
  const voice = offline.createBufferSource();
  voice.buffer = wav;
  voice.connect(offline.destination);
  voice.start();
  const input = (await offline.startRendering()).getChannelData(0);
  const { MspPlayer, loadWasm } = await import(url);
  const host = window as Window & {
    MSP_GLOBAL_WASM_INSTANCE?: unknown;
    __pcmProbes?: WeakMap<object, PcmAudioScheduler>;
  };
  const previous = Object.getOwnPropertyDescriptor(host, 'MSP_GLOBAL_WASM_INSTANCE');
  host.MSP_GLOBAL_WASM_INSTANCE = await loadWasm();
  // 构造、解码设备初始化与销毁都有可能失败。宿主借出的全局模块和属性存在性必须原样交回。
  let activePlayer: { stop: () => void } | undefined;
  try {
    const cid = 409;
    const player = new MspPlayer({
      rtpConfig: { cid },
      audioDecodedInWorker: true,
      showControls: false,
      videoFormat: 'h264',
      playerDebug: { isSavedReceivedPCM: false },
      playerConfig: {
        audioConfig: { inputCodec: 'Int16', channels: 1, sampleRate: 8000, flushTime: 20, audioVolume: 0 },
        playConfig: { decodeType: true, systemType: 'window' },
        mediaMode: { video: false, audio: true },
      },
    });
    activePlayer = player;
    const context = player.pcmPlayer.audioCtx as AudioContext;
    // 组合版读取现成的只读统计。其余宿主没有该探针，沿用旧的直送和独立诊断逻辑。
    const quality = (window as SpeechWindow).__measureSpeech?.(player.pcmPlayer.output, context);
    let notifications = 0;
    let mismatches = 0;
    let sent = 0;
    let scheduled = 0;
    let peakAheadMs = 0;
    let firstStartSeconds = 0;
    let tailEndSeconds = 0;
    // 只在本页短暂保留最后 20 ms。尾标可能横跨两次排程，也可能在设备断档后单独淡入。
    const ending = new Int16Array(160);
    let lastBlockFrames = 0;
    let expected = new Uint8Array(320);
    const makeSource = context.createBufferSource.bind(context);
    // 不修改 Web Audio 节点的起播时刻或 PCM。末尾加入一包低于周期判定门限的交替弱信号，
    // 从实际排程缓冲中依次识别，避免把 “最后一次收到数据” 误作 “最后一块已播放”。
    context.createBufferSource = () => {
      const node = makeSource();
      const start = node.start.bind(node);
      node.start = (when = 0) => {
        const buffer = node.buffer!;
        const samples = buffer.getChannelData(0);
        if (!scheduled) firstStartSeconds = when;
        lastBlockFrames = samples.length;
        for (let i = 0; i < samples.length; i++) ending[(scheduled + i) % 160] = Math.round(samples[i]! * 32768);
        scheduled += buffer.length;
        tailEndSeconds = when + buffer.duration;
        peakAheadMs = Math.max(peakAheadMs, (tailEndSeconds - context.currentTime) * 1000);
        start(when);
        quality?.start(when, buffer.length);
      };
      return node;
    };
    player.volume(0);
    if (player.getVolume() !== 0) throw new Error('回放输出未静音');
    await context.resume();
    player.setMediaMode(
      { value: { cid } },
      ({ value }: { value: { cid: number; format: string; data: Uint8Array } }) => {
        if (
          value.cid !== cid ||
          value.format !== 'PCM' ||
          value.data.length !== expected.length ||
          value.data.some((byte, i) => byte !== expected[i])
        )
          mismatches++;
        notifications++;
      },
    );
    // 两组使用相同的设备时钟和输入，只有阻塞组在第 1 秒暂停交付 1200 ms，恢复后按顺序补发。
    // 整段不补静音收尾，验证不足一个 40 ms 块时，播放器也能单独提交末包。
    const packets = Math.ceil(input.length / 160);
    const epoch = context.currentTime;
    for (let i = 0; i <= packets; i++) {
      const at = epoch + (stalled && i >= 50 && i < 110 ? 2.2 : i * 0.02);
      while (context.currentTime < at) await new Promise((done) => setTimeout(done, 5));
      const pcm = new Int16Array(160);
      for (let j = 0; j < pcm.length; j++) {
        const sample = Math.round((input[i * 160 + j] ?? 0) * 32768);
        if (i === packets) pcm[j] = j % 2 === 0 ? 128 : -128;
        else pcm[j] = Math.max(-32768, Math.min(32767, sample));
      }
      const bytes = new Uint8Array(pcm.buffer);
      expected = bytes.slice();
      const deliver = () => player.handleAudioData(bytes, bytes.length, cid, 1);
      if (quality) quality.feed(pcm, deliver);
      else deliver();
      if (bytes.some((byte, index) => byte !== expected[index])) mismatches++;
      sent++;
    }
    // 等待待播上限与设备预排程耗尽。末包延迟取名义结束时刻至排程末端，不把此等待时间算进去。
    await new Promise((done) => setTimeout(done, 1900));
    // 只接受完整尾标或严格符合输出层 2 ms 淡入的整包。任意缺点、弱音被静音或重复上一包都不能通过。
    const tailFaded = lastBlockFrames === 160 && ending[scheduled % 160] === 0;
    let tailSamples = 0;
    for (let i = 0; i < 160; i++) {
      const marker = i % 2 === 0 ? 128 : -128;
      const value = tailFaded && i < 16 ? (marker * i) / 16 : marker;
      if (ending[(scheduled + i) % 160] !== value) break;
      tailSamples++;
    }
    return {
      // 仅 test:audio 的本机响应注册弱引用。退出前取数字快照，避免将销毁清空的样本误认为已排程。
      stats: host.__pcmProbes?.get(player.pcmPlayer)?.stats,
      quality: quality?.finish(),
      pauseMs: stalled ? 1200 : 0,
      sent,
      notifications,
      mismatches,
      scheduled,
      reducedMs: (sent * 160 - scheduled) / 8,
      firstDelayMs: Math.round((firstStartSeconds - epoch) * 1000),
      tailSamples,
      tailFaded: tailFaded && tailSamples === 160,
      // 原件可能只提交了倒数第二包，此时没有尾包延迟可报告。
      tailDelayMs: tailSamples >= 160 ? Math.round((tailEndSeconds - epoch - sent * 0.02) * 1000) : null,
      peakAheadMs,
    };
  } finally {
    try {
      activePlayer?.stop();
    } finally {
      if (previous) Object.defineProperty(host, 'MSP_GLOBAL_WASM_INSTANCE', previous);
      else delete host.MSP_GLOBAL_WASM_INSTANCE;
    }
  }
}

for (const stalled of [false, true]) {
  for (const language of ['cn', 'en']) {
    test(
      '@media-sdk 语音提示' + (stalled ? '中断恢复' : '连续交付') + '的透传和尾包排程 ' + language,
      async ({ page, browserName, browser, baseURL }) => {
        test.setTimeout(45000);
        const files = JSON.parse(process.env.ICP_TEST_FILES!) as Record<string, string>;
        const original = files[playerPath] === playerBaseline;
        const clip = 'assets/audio/' + language + '/486.wav';
        const integrated = process.env.ICP_TEST_INTEGRATED === '1';
        if (integrated) await page.addInitScript(installSpeechMeter);
        await openSpeechHost(page, baseURL!);
        const result = await page.evaluate(speechTrial, {
          url: new URL(playerPath, baseURL!).href,
          audio: new URL(clip, baseURL!).href,
          stalled,
        });
        const report = { version: browser.version(), player: files[playerPath], input: files[clip], ...result };
        mkdirSync('dist/reports', { recursive: true });
        const label = [
          'sdk-speech',
          stalled ? 'stall' : 'steady',
          browserName,
          language,
          files[playerPath]!.slice(0, 12),
        ].join('-');
        writeFileSync('dist/reports/' + label + '.json', JSON.stringify(report, null, 2) + '\n');
        expect(result.sent).toBeGreaterThan(110);
        expect(result.stats).toBeUndefined();
        expect(result.notifications).toBe(result.sent);
        expect(result.mismatches).toBe(0);
        expect(result.scheduled).toBeGreaterThan(0);
        if (integrated) {
          // 样本守恒独立于浏览器定时波动。掉队和追赶必须分开记录，不能用排程减少量推断所有句子都保留。
          const quality = result.quality!;
          expect(quality).toMatchObject({ remainingFrames: 0, failedFrames: 0 });
          expect(quality.peakPendingMs).toBeLessThanOrEqual(350.001);
          expect(quality.trimmedFromNonQuietFrames).toBeLessThanOrEqual(quality.trimmedFrames);
          expect(quality.quietFrames % 160).toBe(0);
          expect(result.sent * 160 - result.scheduled).toBe(
            quality.quietFrames +
              quality.overlapFrames +
              quality.trimmedFrames +
              quality.remainingFrames +
              quality.failedFrames,
          );
          if (stalled) expect(quality.gaps).toBeGreaterThan(0);
        } else expect(result.quality).toBeUndefined();
        if (original) {
          // 锁定原件按整块排程，末包留在半块中。基线变化时先复核，不能拿另一组数据充当对照。
          expect(result.reducedMs).toBe(20);
          expect(result.tailDelayMs).toBeNull();
        } else {
          expect(result.peakAheadMs).toBeLessThanOrEqual(130.001);
          if (!stalled) expect(result.reducedMs).toBe(0);
          expect(result.tailSamples).toBe(160);
          expect(result.tailDelayMs).toBeGreaterThanOrEqual(0);
        }
      },
    );
  }
}

/** 设备暂停期间完全没有输入，恢复时不能沿用暂停前已保留六包的静音抵扣资格。 */
test('@media-sdk 设备无收包暂停恢复、自然结束和挂断时的语音节点', async ({ page, browserName, browser, baseURL }) => {
  const player = (JSON.parse(process.env.ICP_TEST_FILES!) as Record<string, string>)[playerPath]!;
  const original = player === playerBaseline;
  await openSpeechHost(page, baseURL!);
  const result = await page.evaluate(audioLifecycle, { url: new URL(playerPath, baseURL!).href, original });
  mkdirSync('dist/reports', { recursive: true });
  const filename = 'dist/reports/sdk-audio-lifecycle-' + browserName + '-' + player.slice(0, 12) + '.json';
  writeFileSync(filename, JSON.stringify({ version: browser.version(), player, ...result }, null, 2) + '\n');
  expect(result).toMatchObject({
    beforePause: 960,
    afterResume: 960,
    pauses: [true, false],
    stops: 1,
    notifications: 18,
    natural: { nodes: 6, ended: 6 },
    activeAtStop: 1,
    nodes: 7,
    lateNodes: 0,
    state: 'closed',
  });
  // 锁定版由浏览器回收节点。候选要求自然结束和挂断都主动断开连接并清空节点上的回调。
  if (!original) {
    expect(result.natural).toMatchObject({ disconnected: 6, callbacks: 0 });
    expect(result.disconnected).toBe(7);
    expect(result.callbacks).toBe(0);
  }
});

// 诊断组只在 test:audio 改写已核对的锁定响应。原件和完整独立包继续原样加载，分开写报告。
for (const language of ['cn', 'en']) {
  test('@media-audio 提示音断档后的排程分项 ' + language, async ({ page, browser, browserName, baseURL }) => {
    test.setTimeout(45000);
    const clip = 'assets/audio/' + language + '/486.wav';
    const adapt = await preparePlayerCandidate({
      bounded: true,
      inlineFix: true,
      diagnostics: true,
      capture: true,
      adaptive: true,
    });
    let player = '';
    await fixtureScript(page, baseURL!, 'js/msp-plugin.js', (source) => {
      const script = adapt(source);
      player = sha256(Buffer.from(script));
      return script;
    });
    await page.addInitScript(() => Object.defineProperty(window, '__pcmProbes', { value: new WeakMap() }));
    await openSpeechHost(page, baseURL!);
    const result = await page.evaluate(speechTrial, {
      url: new URL(playerPath, baseURL!).href,
      audio: new URL(clip, baseURL!).href,
      stalled: true,
    });
    const report = { version: browser.version(), player, input: targets.get(clip)!.sha256, ...result };
    const filename = 'dist/reports/audio-speech-probe-' + browserName + '-' + language + '.json';
    writeFileSync(filename, JSON.stringify(report, null, 2) + '\n');
    expect(result.notifications).toBe(result.sent);
    expect(result.mismatches).toBe(0);
    expect(result.tailSamples).toBe(160);
    // 断档抵扣已计入数字静音。若剩余样本、超限淘汰或节点创建失败，不能将它们算成正常追赶。
    expect(result.stats).toMatchObject({ queuedFrames: 0, droppedFrames: 0, failedScheduleFrames: 0 });
    const { skippedQuietFrames, gapQuietFrames, shortenedFrames, longPeriodFrames } = result.stats!;
    // 长周期计数已包含在总缩短量。只检查账目关系，匹配量随浏览器重采样和时钟变化。
    expect(longPeriodFrames).toBeGreaterThanOrEqual(0);
    expect(longPeriodFrames).toBeLessThanOrEqual(shortenedFrames);
    expect(result.sent * 160 - result.scheduled).toBe(skippedQuietFrames + shortenedFrames);
    expect(skippedQuietFrames % 160).toBe(0);
    expect(gapQuietFrames % 160).toBe(0);
    expect(gapQuietFrames).toBeLessThanOrEqual(Math.min(skippedQuietFrames, 960));
  });
}
