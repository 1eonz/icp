/**
 * 显式选择本机素材的回放测试。只托管已核验的组合预览，不在请求、日志、截图、视频或 trace 中保存现场内容。
 * 每批开始和播放中都执行现有内存保护。先顺序验证全部路，再由操作者指定并发数，不能自动降档后宣称满载通过。
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { Browser } from '@playwright/test';
import { recordingFiles } from '../../build/recording.ts';
import { mockAudioSsrc, readRecording } from '../../src/runtime/mock/recording/format.ts';
import { createPreview } from '../../build/preview.ts';
import { previewResources } from '../../build/preview-resources.ts';
import { project } from '../../build/runtime.ts';
import { memoryBlock, watchMemory } from '../e2e/ladder-memory.ts';
import { installTailProbe, readTailProbe } from './recording-tail.ts';
import { observeMediaDelivery } from './recording-media.ts';
import { observeRejectedCall } from './recording-call.ts';
import { observeVoiceTrack, replayVoiceTrack } from './recording-voice.ts';
import baseline from '../../mock/recordings/mixed16.json' with { type: 'json' };

class LocalFailure extends Error {}
// 和 test:wall16 的退出码一致，便于区分“未达到机器预算”和“观察到了播放断言失败”。
class MemoryLimit extends LocalFailure {}

/** 严格区分缺素材、预算不足、回放中断和实际验证失败。错误输出不携带文件名、页面内容或本地目录。 */
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new LocalFailure(message);
}

/**
 * 单路会议专用的起播观察。只在测试响应中数首次就绪前暂存的混音和就绪时实际补投的混音。
 * 原方法仍负责 10 包和 200 ms 双限，观察器不复制或访问包体。若有换代或多次就绪，外层拒绝归因。
 */
function observeStartingAudio(resources: Map<string, Buffer>) {
  const path = 'sdk/recording/js/worker/rtp.original.js';
  const script = resources.get(path);
  check(
    script && script.includes('const startingAudio = new icpTransportLifecycle.StartingAudio();'),
    '起播语音入口已改变',
  );
  const observer = [
    'let replayHeld = 0;',
    'const holdAudio = startingAudio.hold.bind(startingAudio);',
    'const flushAudio = startingAudio.flush.bind(startingAudio);',
    'startingAudio.hold = (bytes, time) => { replayHeld++; holdAudio(bytes, time); };',
    'startingAudio.flush = (now, send) => {',
    '  let forwarded = 0;',
    '  flushAudio(now, (bytes, time) => { send(bytes, time); forwarded++; });',
    '  console.info("ICP_AUDIO_START=" + replayHeld + "," + forwarded);',
    '};',
  ];
  resources.set(path, Buffer.concat([script, Buffer.from('\n' + observer.join('\n') + '\n')]));
}

/** 只在本机临时端口服务当前核验组合。批间先停止、检查资源归零，再交给下一批文件。 */
async function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      batch: { type: 'string', default: '1' },
      from: { type: 'string', default: '1' },
      count: { type: 'string' },
      full: { type: 'boolean' },
      tile: { type: 'boolean' },
      'full-texture': { type: 'boolean' },
      auto: { type: 'boolean' },
      mixed16: { type: 'boolean' },
      controls: { type: 'boolean' },
      repeat: { type: 'boolean' },
      'probe-tail': { type: 'boolean' },
      'probe-audio': { type: 'boolean' },
      'probe-media': { type: 'boolean' },
      'probe-voice': { type: 'boolean' },
      'probe-call': { type: 'string' },
      'direct-video': { type: 'boolean' },
    },
  });
  const batch = Number(values.batch);
  check(
    positionals.length === 1 && Number.isInteger(batch) && batch >= 1 && batch <= 16,
    '用法：npm run test:recording -- <目录> [--batch=1] [--from=1] [--count=16] [--mixed16] [--full] [--tile] [--auto] [--full-texture] [--controls] [--repeat] [--probe-tail] [--probe-audio] [--probe-media] [--probe-voice] [--probe-call=video|conference] [--direct-video]',
  );
  check(!(values.full && values.repeat), '整段收尾和循环重开需分别验证');
  // 与独立显示对照共用宽度变量。只在明确指定 --tile 时改变测试页的 CSS 上限，
  // 以便同一对 1080p 录像分别测整数和非整数缩放，不改播放器、设备像素比或其它页面。
  const tileWidth = Number(values.tile ? process.env.ICP_PREVIEW_WIDTH || 384 : 384);
  check(Number.isInteger(tileWidth) && tileWidth >= 160 && tileWidth <= 480, '小窗宽度应为 160～480 的整数像素');
  const engine = process.env.ICP_BROWSER || 'chrome';
  check(engine === 'chrome' || engine === 'firefox', '只支持 chrome 或 firefox');
  const cache = resolve(project, '.cache/browsers');
  if (engine === 'firefox' && !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(cache))
    process.env.PLAYWRIGHT_BROWSERS_PATH = cache;
  // 浏览器路径在模块加载时确定。尊重显式选择，缺省才采用项目缓存。
  const { chromium, firefox } = await import('@playwright/test');
  const directory = positionals[0]!;
  const files = await recordingFiles(directory);
  const all = (await readRecording(files, 'verify')).map((row) => row.summary);
  if (values.mixed16) check(JSON.stringify(all) === JSON.stringify(baseline), '文件统计与 16 路匿名基线不匹配');
  const first = Number(values.from);
  const count = values.count === undefined ? all.length - first + 1 : Number(values.count);
  check(
    Number.isInteger(first) && first >= 1 && Number.isInteger(count) && count >= 1 && first + count - 1 <= all.length,
    '选择的路号范围不在索引内',
  );
  const summaries = all.slice(first - 1, first - 1 + count);
  const probe = values['probe-tail'];
  const mediaProbe = values['probe-media'];
  const voiceProbe = values['probe-voice'];
  const callProbe = values['probe-call'];
  // 单独检验视频点呼或会议的采集失败。只用原本就带混音的单路下行，避免拿无音频的监控冒充通话。
  check(callProbe === undefined || callProbe === 'video' || callProbe === 'conference', '请指定 video 或 conference');
  if (callProbe)
    check(
      batch === 1 &&
        count === 1 &&
        summaries[0]!.audioPackets &&
        !values.controls &&
        !values.repeat &&
        !probe &&
        !voiceProbe,
      '采集拒绝核验须单独使用单路会议，不能同测纯语音、循环、交互或尾帧',
    );
  if (voiceProbe)
    check(
      batch === 1 && count === 1 && summaries[0]!.audioPackets && !values.controls && !values.repeat && !probe,
      '纯语音对照须使用单路会议，不同时循环、操作或排空尾帧',
    );
  if (mediaProbe)
    check(
      batch === 1 && !values.repeat && !values.controls && !probe,
      '媒体订阅核验须逐路执行，不同时循环、操作或排空尾帧',
    );
  if (probe)
    check(
      batch === 1 && count === 1 && values.full && values.auto && !values.controls && !values.repeat,
      '尾帧对照只允许 --auto --full --count=1，不能同时测试并发、操作或循环',
    );
  // 校验后的索引只参与查表。只把实际目录枚举中的普通文件传给选择框，不能用索引指定路径。
  const indexFile = resolve(directory, 'index.json');
  const index = files.find((row) => row.name === 'index.json')!;
  const entries = JSON.parse(new TextDecoder().decode(await index.arrayBuffer())).routes as { file: string }[];
  const names = files.map((row) => row.name).filter((name) => /^rtp_\d+\.bin$/.test(name));
  const base = '/icp-test/';
  const resources = await previewResources('recording');
  if (probe) installTailProbe(resources, summaries[0]!.packets);
  const audioProbe = values['probe-audio'];
  if (audioProbe) {
    check(
      batch === 1 && count === 1 && summaries[0]!.audioPackets && values.full && !values.controls && !probe,
      '起播语音观察只允许单路会议整段回放，不能同时操作或排空尾帧',
    );
    observeStartingAudio(resources);
  }
  // 同一组合、同一套回放计数的直送对照。仅修改本次测试内存中的响应，禁止引入业务开关或覆盖原 SDK。
  // 锚点不唯一时拒绝测量，防止源代码改变后把两次相同的短等待误标为对照。
  if (values['direct-video']) {
    check(
      count === 1 && batch === 1 && summaries[0]!.audioPackets && values.full && !values.auto && !values.controls,
      '视频直送对照只允许单路会议 WASM 整段回放',
    );
    const path = 'sdk/recording/js/worker/video.play.worker.js';
    const script = resources.get(path)?.toString('utf8');
    const budget = 'const VIDEO_ACK_GRACE_MS = 12;';
    check(script && script.split(budget).length === 2, '视频短等待预算与对照条件不一致');
    resources.set(path, Buffer.from(script.replace(budget, 'const VIDEO_ACK_GRACE_MS = 0;')));
  }
  const server = createPreview(base, resources, true);
  const memory = watchMemory();
  let browser: Browser | undefined;
  let guard: ReturnType<typeof setInterval> | undefined;
  let blocked = '';
  try {
    await memory.ready();
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    check(address && typeof address === 'object', '本地预览未启动');
    const origin = 'http://127.0.0.1:' + address.port;
    browser = engine === 'firefox' ? await firefox.launch() : await chromium.launch({ channel: 'chrome' });
    // 大墙按报告的可见区域检查。三、四路仍展开逐项统计，给第二排留足高度，不把滚动区外的帧算作同屏。
    // 单、双路保持旧视口，避免既有对照因浏览器布局变化而不可比。
    const viewport = batch > 4 ? { width: 1920, height: 889 } : { width: 1440, height: batch > 2 ? 1440 : 920 };
    const page = await browser.newPage({ viewport, serviceWorkers: 'block', acceptDownloads: false });
    let external = 0;
    let failures = 0;
    let decodingErrors = 0;
    const tailSamples: NonNullable<ReturnType<typeof readTailProbe>>[] = [];
    const audioStart: { held: number; forwarded: number }[] = [];
    await page.context().route('**/*', (route) => {
      if (
        route
          .request()
          .url()
          .startsWith(origin + base) &&
        route.request().method() === 'GET'
      )
        return route.continue();
      external++;
      return route.abort();
    });
    await page.context().routeWebSocket('**/*', (socket) => {
      external++;
      return socket.close();
    });
    page.on('pageerror', () => failures++);
    // 只验内存里的摘要链接，不允许任何自动下载。若播放器错误启用了调试输出，立即取消并判本次失败。
    page.on('download', (file) => {
      failures++;
      void file.cancel().catch(() => undefined);
    });
    page.on('response', (response) => {
      if (response.status() >= 400) failures++;
    });
    // 只累计缺少参考信息的底层诊断，不能复制附有调试信息的控制台原文。
    page.on('console', (message) => {
      if (audioProbe) {
        const counts = /^ICP_AUDIO_START=(\d+),(\d+)$/.exec(message.text());
        if (counts) audioStart.push({ held: Number(counts[1]), forwarded: Number(counts[2]) });
      }
      if (probe) {
        const tail = readTailProbe(message.text());
        if (tail) tailSamples.push(tail);
      }
      if (
        /Error parsing NAL unit|non-existing PPS|decode_slice_header error|PPS id out of range|no frame!/.test(
          message.text(),
        )
      )
        decodingErrors++;
    });
    let mode = '首画短测';
    if (probe) mode = '尾帧排空对照，不用于帧率比较';
    else if (values['direct-video']) mode = '整段，视频直送对照（仅测试响应等待 0 ms）';
    else if (values.repeat) mode = '循环重开';
    else if (values.full) mode = '整段';
    console.log(engine, browser.version(), values.auto ? '自动探测' : 'WASM', mode);
    // 监测在浏览器之外运行。页面忙碌或者等待播放结束时同样可由 Node 中止。
    guard = setInterval(() => {
      const reason = memoryBlock(memory.read());
      if (!blocked && reason) {
        blocked = reason;
        void browser?.close();
      }
    }, 1000);
    await page.goto(origin + base + 'sdk/recording/');
    const start = page.getByRole('button', { name: '开始回放' });
    const stop = page.getByRole('button', { name: '停止' });
    const tile = page.getByRole('checkbox', { name: '384 像素小窗' });
    const repeat = page.getByRole('checkbox', { name: '循环重开' });
    const fullTexture = page.getByRole('checkbox', { name: '原尺寸亮度纹理对照' });
    await page.getByRole('combobox', { name: '解码' }).selectOption(values.auto ? 'auto' : 'wasm');
    if (values.tile) {
      if (tileWidth !== 384) {
        await page.addStyleTag({ content: '.icp-recording .wall.tile .screen { max-width: ' + tileWidth + 'px }' });
        console.log('测试窗口 CSS 宽度上限', tileWidth, 'px，实际位图见各路 canvas');
      }
      await tile.check();
    }
    if (values.repeat) await repeat.check();
    if (values['full-texture']) {
      await fullTexture.check();
      console.log('对照组，保持原始亮度纹理大小');
    }
    /** 正常停止、快速取消和自动收尾均要让原线程自行退出。无需关闭整个浏览器来掩盖残留。 */
    async function verifyReleased() {
      await page.waitForFunction(() => !document.querySelector('article canvas'));
      for (let attempt = 0; attempt < 50 && page.workers().length; attempt++) await page.waitForTimeout(100);
      check(!page.workers().length, '停止后仍有专用工作线程');
      check(!external && !failures, '存在越界请求、资源加载失败或页面错误');
    }
    /** 读取数字属性，避免把文件名、链接或窗口内容写入测试输出。 */
    async function samples() {
      return page
        .locator('article')
        .evaluateAll((tiles) => tiles.map((item) => ({ ...(item as HTMLElement).dataset })));
    }
    /** 汇总数字出现前后分别观察实际位置，控制条折行或第二排越过可见区时不能报告为同屏。 */
    async function checkWall() {
      const visible = await page.locator('article .screen').evaluateAll((tiles) =>
        tiles.every((item) => {
          const box = item.getBoundingClientRect();
          return (
            box.width > 0 &&
            box.height > 0 &&
            box.top >= 0 &&
            box.left >= 0 &&
            box.bottom <= innerHeight &&
            box.right <= innerWidth
          );
        }),
      );
      check(visible, '多路测试的可见区不足，不能将视口外的窗口当作前台绘制');
    }
    if (values.controls) {
      // 只给无效索引和合成空文件。校验失败后可直接再选，不得启动任何媒体连接或显示原文。
      await page.locator('input[type=file]').setInputFiles([
        { name: 'index.json', mimeType: 'application/json', buffer: Buffer.from('private-test') },
        { name: 'rtp_1.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(0) },
      ]);
      await page.getByRole('status').getByText('录制索引或内嵌头不是有效的 JSON 对象').waitFor();
      check(!(await start.isEnabled()), '校验失败后仍可开播');
      await verifyReleased();
    }
    /** 两次核对相同的启动门槛。选择前防止把大批文件先读进浏览器，选择后计入实际保留的包体。 */
    async function checkMemory(streams: number, stage: string) {
      let before = memory.read();
      for (let step = 0; step < 10 && memoryBlock(before, streams, false, 64); step++) {
        await page.waitForTimeout(1000);
        before = memory.read();
      }
      const reason = memoryBlock(before, streams, false, 64);
      if (reason || stage === '启动前') console.log(stage, '并发', streams, before);
      if (reason) throw new MemoryLimit(reason);
    }
    for (let index = 0; index < summaries.length; index += batch) {
      const rows = summaries.slice(index, index + batch);
      // 分批只保留将要播放的媒体，上一批释放后等待系统计数器更新。整个过程不降低原内存门限。
      const selected = names.filter((name) => rows.some((row) => entries[row.route - 1]?.file === name));
      check(selected.length === rows.length, '录制清单在核验后发生变化');
      console.log('起始路', first + index);
      await checkMemory(rows.length, '选择前');
      await page
        .locator('input[type=file]')
        .setInputFiles([indexFile, ...selected.map((name) => resolve(directory, name))]);
      await page.waitForFunction(() => document.querySelector('[role=status]')?.textContent?.startsWith('已校验'));
      if (rows.some((row) => row.audioPackets)) {
        // 真实混音仅做无声回归。开播前检查选择状态，停止后还要检查实际播放器的读回值。
        check(!(await page.getByRole('checkbox', { name: '播放会议声音' }).isChecked()), '会议回放没有默认静音');
      }
      await checkMemory(rows.length, '启动前');
      await page.getByRole('combobox', { name: '路数' }).selectOption(String(rows.length));
      if (rows.length > 1) await checkWall();
      if (values.controls) {
        // 刚开始建链就主动停止，专用线程和旧定时器不能重新向原容器写入。
        await start.click();
        await stop.click();
        await verifyReleased();
      }
      const initialErrors = decodingErrors;
      // 只跟踪校验通过后的私有包体，媒体始终留在隔离浏览器内。自动化只取得句柄和最终统计。
      const voice = voiceProbe ? await page.evaluateHandle(observeVoiceTrack) : undefined;
      const call = callProbe ? await page.evaluateHandle(observeRejectedCall, callProbe === 'conference') : undefined;
      await start.click();
      const media = mediaProbe ? await page.evaluateHandle(observeMediaDelivery, rows[0]!.pt) : undefined;
      const timeout = Math.max(...rows.map((row) => (values.full ? row.durationMs : row.firstConfigMs || 0))) + 25000;
      if (values.controls) {
        await page.waitForFunction(() => Number(document.querySelector('article')?.dataset.drawn) >= 5, null, {
          timeout,
        });
        await page.getByRole('button', { name: '暂停输入' }).click();
        // 两次跨过 500 ms 的采样周期，排除一次已在路上的进度通知。
        await page.waitForTimeout(1200);
        const paused = await samples();
        await page.waitForTimeout(1200);
        const next = await samples();
        check(
          paused.every((row, i) => row.packets === next[i]?.packets && row.pcmBlocks === next[i]?.pcmBlocks),
          '暂停后仍在持续送包',
        );
        await page.getByRole('button', { name: '继续输入' }).click();
        await page.waitForFunction(
          (last) => Number(document.querySelector('article')?.dataset.drawn) > last,
          Number(next[0]!.drawn),
        );
        // 在有实帧的跑次里放大再切回小窗，观察位图变化。只有单路才有充足版面宽度保证缩放。
        if (rows.length === 1 && values.tile) {
          await tile.uncheck();
          await page.waitForFunction(
            () => Number(document.querySelector('article canvas')?.getAttribute('width')) > 640,
          );
          await tile.check();
          await page.waitForFunction(
            (width) => document.querySelector('article canvas')?.getAttribute('width') === String(width),
            tileWidth,
          );
        }
        console.log('校验失败重选、取消、暂停、恢复和窗口检查通过');
      }
      if (values.repeat) {
        await page.waitForFunction(
          () => document.querySelector('[role=status]')?.textContent?.startsWith('第 2 轮'),
          null,
          { timeout: Math.max(...rows.map((row) => row.durationMs)) + 25000 },
        );
        console.log('首轮收尾后已重新建立第二轮');
      }
      if (values.full) {
        await page.waitForFunction(
          () => document.querySelector('[role=status]')?.textContent?.startsWith('回放结束'),
          null,
          { timeout },
        );
      } else {
        await page.waitForFunction(
          (count) => {
            const tiles = Array.from(document.querySelectorAll<HTMLElement>('article'));
            return (
              tiles.length === count &&
              tiles.every((tile) => Number(tile.dataset.drawn) >= 12 && Number(tile.dataset.decoded) >= 12)
            );
          },
          rows.length,
          { timeout },
        );
      }
      // 短测先冻结本轮再取读数，避免在断言和点击停止之间多一次 500 ms 采样，误报导出数据错位。
      if (!values.full) await stop.click();
      if (rows.length > 1) await checkWall();
      const results = await samples();
      if (media) {
        const counts = await media.evaluate((read) => read());
        await media.dispose();
        console.log('媒体订阅核对', JSON.stringify(counts));
        // 软解直接输出 I420，不能把没有解复用回调的路径冒充压缩透传成功。换代也不混算。
        const row = results[0]!;
        check(
          row.restarts === '0' &&
            counts.invalid === 0 &&
            counts.delivered === counts.pcm + counts.compressed &&
            (rows[0]!.audioPackets ? counts.pcm > 0 : counts.pcm === 0) &&
            (!Number(row.webCodecsFrames) || counts.compressed > 0),
          '单代透传的格式、字节、编号或通知数量不符',
        );
      }
      if (audioProbe) {
        // 音频在视频之前单独补投。只有每个未提交的音频包都能由起播保护解释，才接受这轮测量。
        const item = results[0];
        const audio = rows[0]!.audioPackets!;
        const sample = audioStart[0];
        check(sample && audioStart.length === 1 && item?.restarts === '0', '没有取得单代起播语音计数');
        const { held, forwarded } = sample;
        const missed = held - forwarded;
        check(
          held <= audio && forwarded <= Math.min(held, 10) && missed === audio - Number(item.pcmuSubmitted),
          '未提交的混音包与起播保护计数不一致',
        );
        console.log('起播混音核对', JSON.stringify({ held, forwarded, missed }));
      }
      if (probe) {
        // 限制单次观测且必须全部走同一代 WebCodecs，原始解码与排空后的合计也应和最后一轮采样相符。
        const row = results[0];
        check(
          tailSamples.length === 1 &&
            row?.restarts === '0' &&
            row.wasmFrames === '0' &&
            Number(row.decoded) === tailSamples[0]!.after,
          '未取得完整的单代 WebCodecs 尾帧读数，请检查解码路径与线程状态',
        );
        console.log('尾帧排空对照', JSON.stringify(tailSamples[0]));
      } else {
        console.log('数字摘要', JSON.stringify(results), '解码诊断条数', decodingErrors - initialErrors);
        // 只输出页面汇总区域的固定标签与数字，禁止读取播放器内部文本、文件选择框或控制台原文。
        console.log(
          '本轮绘制统计',
          (await page.locator('[aria-label="本轮绘制统计"] > *').allTextContents()).join('，'),
        );
      }
      check(
        results.length === rows.length &&
          results.every((item, i) => {
            const row = rows[i]!;
            // 纯监控不得意外带出音频。启动保护可舍弃过期语音，所有已送达的块必须恰好是 20 ms 的 PCM。
            const blocks = Number(item.pcmBlocks);
            const audioValid = row.audioPackets
              ? blocks > 0 && blocks <= row.audioPackets && item.audioGain === '0'
              : blocks === 0 && item.audioGain === undefined;
            return (
              audioValid &&
              Number(item.pcmSamples) === blocks * 160 &&
              Number(item.route) === row.route &&
              Number(item.drawn) > 0 &&
              Number(item.drawn) <= Number(item.received) &&
              Number(item.wasmFrames) + Number(item.webCodecsFrames) === Number(item.received) &&
              (values.auto || Number(item.webCodecsFrames) === 0) &&
              Number(item.sampled) <= Number(item.drawn) &&
              // 仅在一两路有足够可见宽度。多格尺寸受整墙布局限制，只记录实际值。
              (!values.tile || rows.length > 2 || item.canvas?.startsWith(tileWidth + 'x')) &&
              (rows.length > 1 || Number(item.sampled) === 0) &&
              (!values['full-texture'] || Number(item.sampled) === 0) &&
              Number(item.decoded) > 0 &&
              Number(item.decoderPackets) > 0 &&
              Number(item.first) > 0 &&
              (!values.full ||
                (Number(item.packets) === row.packets &&
                  Number(item.decoderPackets) <= row.packets &&
                  // 只在整段排空后核对两端的独立采样。音频少于文件包数的部分须能在进解码端之前解释。
                  Number(item.pcmuSubmitted) === blocks &&
                  (row.audioPackets ?? 0) - blocks <= row.packets - Number(item.decoderPackets) &&
                  Number(item.decoded) === Number(item.received) + Number(item.dropped)))
            );
          }),
        '回放统计或全量收尾不一致',
      );
      check(!(await stop.isEnabled()), '结束后仍处于回放状态');
      await verifyReleased();
      if (call) {
        // 画布、线程、PCM 及静音沿用上面的实际检查。这里再对照设备请求、失败次数和本地预览的退出。
        const stats = await call.evaluate((read) => read());
        await call.dispose();
        console.log('本机采集拒绝后下行核对', callProbe, JSON.stringify(stats));
        check(
          stats.openings === 1 && stats.requests === 1 && stats.failures === 1 && !stats.starts && !stats.invalid,
          '视频采集拒绝、失败通知或挂断清理不符',
        );
      }
      if (voice) {
        const { audioPackets: packets, durationMs, route } = rows[0]!;
        const ssrc = mockAudioSsrc(route);
        const track = await voice.evaluateHandle((read, input) => read(input), { packets: packets!, ssrc });
        await voice.dispose();
        try {
          // 先后复用同一份混音。每次只允许一只本地收包线程，结束后核对退出再进行下一次。
          for (const rsp of [1006, 2003, 2007]) {
            await checkMemory(1, '纯语音前');
            const stats = await page.evaluate(replayVoiceTrack, { track, rsp, ssrc, durationMs });
            console.log('纯语音逐样本核对', JSON.stringify(stats));
            check(
              stats.sent === packets &&
                stats.delivered === packets &&
                !stats.invalid &&
                !stats.requests &&
                stats.switched === Number(rsp === 1006),
              '纯语音回调、换权或逐样本数据不符',
            );
            await verifyReleased();
          }
        } finally {
          await track.dispose();
        }
      }
      // 只读取固定字段验证本地下载内容，不触发磁盘写入。停止后再换对照开关不应改写上一次条件。
      const save = page.getByRole('link', { name: '保存本轮统计' });
      await save.waitFor();
      const href = await save.getAttribute('href');
      const prefix = 'data:application/json;charset=utf-8,';
      check(href?.startsWith(prefix), '统计文件不在本机内存中');
      const report = JSON.parse(decodeURIComponent(href!.slice(prefix.length)));
      const sdkId = await page.locator('#root').getAttribute('data-sdk');
      check(
        sdkId &&
          /^integrated-[0-9a-f]{20}$/.test(sdkId) &&
          report.sdkId === sdkId &&
          report.completed === !!values.full &&
          !report.hidden &&
          (values.controls || !report.layoutChanged) &&
          report.fullTexture === !!values['full-texture'] &&
          report.decoder === (values.auto ? 'auto' : 'WASM') &&
          report.paused === (!!values.controls && !values.repeat) &&
          report.routes.length === results.length &&
          results.every((row, i) => {
            const entry = report.routes[i];
            // 两个耗时档位相互包含，超过 50 ms 的确认必定也超过 40 ms，不能相加当作丢弃。
            return (
              entry.drawn === Number(row.drawn) &&
              entry.route === Number(row.route) &&
              entry.pt === rows[i]!.pt &&
              entry.durationMs === rows[i]!.durationMs &&
              entry.audioPackets === (rows[i]!.audioPackets ?? 0) &&
              entry.sourceMismatches === (rows[i]!.sourceMismatches ?? 0) &&
              entry.pcmuSubmitted === Number(row.pcmuSubmitted) &&
              entry.pcmBlocks === Number(row.pcmBlocks) &&
              entry.pcmSamples === Number(row.pcmSamples) &&
              entry.audioGain === (rows[i]!.audioPackets ? 0 : null) &&
              entry.dropBefore5Ms === Number(row.dropBefore5Ms) &&
              entry.dropAtLeast40Ms === Number(row.dropAtLeast40Ms) &&
              entry.dropBefore5Ms + entry.dropAtLeast40Ms <= entry.dropped &&
              entry.wasmFrames + entry.webCodecsFrames === entry.received &&
              entry.ackCount === Number(row.ackCount) &&
              entry.ackAtLeast40Ms === Number(row.ackAtLeast40Ms) &&
              entry.ackAtLeast50Ms === Number(row.ackAtLeast50Ms) &&
              entry.ackAtLeast50Ms <= entry.ackAtLeast40Ms &&
              entry.ackAtLeast40Ms <= entry.ackCount &&
              (!values.full || entry.ackCount > 0)
            );
          }),
        '统计文件与本轮控制或窗口读数不一致',
      );
      await fullTexture.setChecked(!values['full-texture']);
      check((await save.getAttribute('href')) === href, '停止后更改对照条件影响了上轮统计');
      await fullTexture.setChecked(!!values['full-texture']);
      if (!values.full)
        check(await page.locator('article header').first().getByText('已停止').isVisible(), '停止后状态没有更新');
      await page.getByRole('button', { name: '清空' }).click();
      check(!(await save.count()), '清空后仍保留上轮统计');
    }
    check((await page.locator('article').count()) === 0, '清空后仍持有回放窗口');
    console.log(
      '验证完成',
      summaries.length,
      '路，最大实测并发',
      Math.min(batch, summaries.length),
      '越界请求',
      external,
      '解码诊断条数',
      decodingErrors,
    );
  } catch (error) {
    if (blocked) throw new MemoryLimit(blocked);
    throw error;
  } finally {
    clearInterval(guard);
    memory.dispose();
    await browser?.close();
    server.close();
  }
}

run().catch((error) => {
  // 仅保留本脚本的位置，便于区分浏览器启动、文件导入与首画超时。原始调用栈可能带源路径。
  const line = error instanceof Error ? error.stack?.match(/replay-recording\.ts:(\d+):/)?.[1] : undefined;
  console.error(
    error instanceof LocalFailure
      ? error.message
      : '录制回放失败，请检查本地组合和浏览器环境，检查位置 ' + (line || '未知'),
  );
  process.exitCode = error instanceof MemoryLimit ? 2 : 1;
});
