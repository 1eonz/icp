/**
 * 独立分档压测。依次复用同一页的合成源，各档都重新建链并等待停流，禁止跳过低档。
 * 普通实验用原锁，历史候选核对四或六个改件，第一阶段组合核对全套 37 件。仅在本机模拟器改动喂流、尺寸和兜底清理。
 */
import type { Page } from '@playwright/test';
import { totalmem } from 'node:os';
import { writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { workerBuild, workerInitialMiB } from '../../build/wasm-pair';
import { installFrameProbe, type ProbeWindow } from './frame-probe';
import { drawingDelta, installLadderDrawing, type DrawingWindow } from './ladder-drawing';
import { beginDecodeSample, traceCodec, traceWorker, withFrameWindow, withShortQueue } from './decode-probe';
import { summarizeDelivery, withDeliveryTiming } from './delivery-timing';
import {
  fixtureScript,
  substitute,
  withFeedClock,
  withFrameOwner,
  withImmediateDraw,
  withLightDemux,
  withVideoOnly,
  withSdkStop,
} from './media-fixture';
import { watchMemory, memoryBlock } from './ladder-memory';
import { sampleProcesses } from './process-memory';
import { trackMediaResources, type MediaWindow } from './call-probe';
import { readScaleTargets, summarizeScaling, withPacingProbe, withScaleProbe, type ScaleWindow } from './scale-probe';

const levels = [1, 2, 4, 9, 16, 24, 36];
// 使用独立参数和文件后缀，避免计时对照覆盖旧数据，错误拼写也不能误跑原版。
if (!['original', 'guard', 'light', 'video-only'].includes(process.env.ICP_LADDER_DEMUX || 'original'))
  throw new Error('分档路径可选 original、guard、light、video-only');
if (!['original', 'aligned'].includes(process.env.ICP_LADDER_CLOCK || 'original'))
  throw new Error('喂流时钟可选 original、aligned');
// 组合测试的清单由启动器按源码重算。旧 ladder 仍保留全部对照选项，不能再在已校验的组合上叠加脚本替换。
const bridge = process.env.ICP_TEST_BRIDGE === '1';
// 源码组合由页面自身确认 115。探针只观察，不能再由测试工具代发一次 131。
const integrated = process.env.ICP_TEST_INTEGRATED === '1';
const files = JSON.parse(process.env.ICP_TEST_FILES || '{}') as Record<string, string>;
const build = workerBuild((bridge && process.env.ICP_TEST_WASM) || 'original');
const initialMiB = workerInitialMiB(build);
const aligned = bridge || process.env.ICP_LADDER_CLOCK === 'aligned';
// 逐段计数与延长停流观察分别开启，报告后缀区分，原基线继续使用同样的脚本和三秒观察。
if (!['0', '1'].includes(process.env.ICP_LADDER_TRACE || '0')) throw new Error('解码分段观察可选 0、1');
const trace = process.env.ICP_LADDER_TRACE === '1';
// 跨线程观察需要额外读取逐帧数字，单独开启。每路最多保留 2048 个序号，超限不输出误导性统计。
const timeline = process.env.ICP_LADDER_TIMELINE === '1';
const timingLimit = timeline ? 2048 : 0;
// 这一项只拆分页面同步绘制。禁止叠加到旧码流替换、正式 16 路验收或八小时长稳组。
const measureDrawing = process.env.ICP_LADDER_CANVAS === '1';
if (
  !['0', '1'].includes(process.env.ICP_LADDER_CANVAS || '0') ||
  (measureDrawing && (!integrated || !bridge || process.env.ICP_WALL_BATCH))
)
  throw new Error('ICP_LADDER_CANVAS 可选 0、1，仅限单独的组合版逐路分档');
if (!['0', '1'].includes(process.env.ICP_LADDER_TIMELINE || '0') || (timeline && !trace))
  throw new Error('跨线程计时可选 0、1，启用时需要 ICP_LADDER_TRACE=1');
const coolSeconds = Number(process.env.ICP_LADDER_COOL_SECONDS || 3);
if (![3, 30, 60].includes(coolSeconds)) throw new Error('末档停流观察可选 3、30、60 秒');
const videoOnly = process.env.ICP_LADDER_DEMUX === 'video-only';
// 固定合成视频的独立队列实验。只允许与解码计数同时使用，不能把改变水位的结果混入原组。
const queue = process.env.ICP_LADDER_QUEUE || 'original';
const shortQueue = queue === 'short';
// 另一组只对已消费的 115 回原协议的 131，由 Worker 自己决定是否继续转移，保持解码队列原水位。
const startup = queue === 'startup';
const capacity = queue === 'window3' || startup ? 3 : queue === 'window2' ? 2 : 0;
const windowed = capacity > 0;
const ackAfterClose = windowed || queue === 'ack';
if (
  !['original', 'short', 'ack', 'window2', 'window3', 'startup'].includes(queue) ||
  ((shortQueue || ackAfterClose) && !(trace && videoOnly))
)
  throw new Error('队列实验仅用于 video-only 且须开启分段观察，可选 original、short、ack、window2、window3、startup');
if (startup && !timeline) throw new Error('启动限流必须开启跨线程计时，核实每路首条确认前的实际发送数');
const light = videoOnly || process.env.ICP_LADDER_DEMUX === 'light';
const guard = light || process.env.ICP_LADDER_DEMUX === 'guard';
// 调度对照保持帧归还算法相同，禁止将两项变化一起算作调度收益。
const immediate = process.env.ICP_LADDER_DRAW === 'immediate';
if (!['timer', 'immediate'].includes(process.env.ICP_LADDER_DRAW || 'timer') || (immediate && !guard))
  throw new Error('绘制可选 timer、immediate，同步绘制需要 guard、light 或 video-only 路径');
const maximum = Number(process.env.ICP_LADDER_MAX || (bridge ? 16 : 9));
// 每次实验可分配独立编号，交错运行时保留旧报告。只允许固定枚举和短数字，禁止把路径拼入报告名。
const scale = process.env.ICP_LADDER_SCALE || 'off';
const run = process.env.ICP_LADDER_RUN || '';
if (!['off', 'staged', 'direct'].includes(scale) || (scale !== 'off' && !(trace && aligned && videoOnly)))
  throw new Error('缩放实验仅适用已校正时基、启用计数的纯视频组，可选 staged 或 direct');
if (run && !/^[1-9]\d?$/.test(run)) throw new Error('实验编号可选 1 至 99');
const seconds = Number(process.env.ICP_LADDER_SECONDS || 10);
// 先通过低档的保护检查，只有上限档延长稳态时间。长测可关闭逐帧计时以控制观测成本。
const lastSeconds = Number(process.env.ICP_LADDER_LAST_SECONDS || seconds);
const soak = process.env.ICP_WALL_SOAK === '1';
if (soak && (!bridge || maximum !== 16 || lastSeconds !== 28800 || !process.env.ICP_WALL_BATCH))
  throw new Error('长稳模式只允许整组入口进行 16 路八小时验证');
if (!Number.isInteger(lastSeconds) || lastSeconds < seconds || (!soak && lastSeconds > 300))
  throw new Error('末档采样不能短于前档或超过 300 秒');
if (timeline && lastSeconds > 60) throw new Error('逐帧计时适用于 60 秒以内的稳态观察，请关闭该选项后进行长测');
if (!levels.includes(maximum) || !Number.isInteger(seconds) || seconds < 5 || seconds > 300)
  throw new Error('分档上限可选 1/2/4/9/16/24/36，采样时长为 5 至 300 秒');

// 同一页面依次完成低档保护检查后重复最高档，核对同号重开、停流回落和长尾占用。
const repeats = Number(process.env.ICP_LADDER_ROUNDS || 1);
if (soak && repeats !== 1) throw new Error('八小时长稳仅允许单轮');
if (!Number.isInteger(repeats) || repeats < 1 || repeats > 10 || (repeats !== 1 && !bridge))
  throw new Error('仅组合分档可重复最高档，轮数为 1 至 10');
if (bridge && (guard || trace || scale !== 'off' || process.env.ICP_LADDER_CLOCK === 'original' || maximum > 16))
  throw new Error('完整组合仅支持校时、原始解码和绘制，最高 16 路');

/** 在采样结束后读取每路可见区域与彩条。用页面宿主定位，避免截取原模拟页隐藏的空白 canvas。 */
function wallTargets() {
  return Array.from(document.querySelectorAll<HTMLCanvasElement>('[id^="pkg-box-"] canvas'))
    .filter((canvas) => canvas.getBoundingClientRect().width > 0)
    .map((canvas) => {
      const { x, y, width, height, right, bottom } = canvas.getBoundingClientRect();
      const visible = x >= 0 && y >= 0 && right <= innerWidth && bottom <= innerHeight && height > 0;
      const row = canvas.getContext('2d')!.getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1).data;
      let colorful = 0;
      for (let i = 0; i < row.length; i += 4) {
        const rgb = [row[i]!, row[i + 1]!, row[i + 2]!];
        if (Math.max(...rgb) - Math.min(...rgb) > 60) colorful++;
      }
      return { x, y, width, height, visible, ratio: colorful / canvas.width };
    });
}

type Host = DrawingWindow & MediaWindow & ScaleWindow;

/** feedTick 一轮向所有路各送一张压缩帧，计数跨档累计；解码输出按实际交给页面的 115 计。 */
function samplePage() {
  const host = window as unknown as Host;
  return {
    now: performance.now(),
    input: host.__tdiag?.feed.n ?? 0,
    // 不能序列化 WeakSet 或媒体对象，页面只交出数字计数。关闭实验的老路径没有这些字段。
    scale: host.icpScale && {
      staged: host.icpScale.staged,
      direct: host.icpScale.direct,
      pacing: host.icpPacing,
      costs: host.__tdiag,
    },
    costs: host.__tdiag,
    drawing: host.icpLadderDrawing,
    resources: host.callStats,
    probe: host.icpMediaProbe,
    failed: document.getElementById('log')?.textContent?.includes('启动失败'),
    running: !document.querySelector<HTMLButtonElement>('#btnStop')!.disabled,
  };
}
type Sample = ReturnType<typeof samplePage>;

/** 稳定期按两次同源时钟的差计算。首绘时间从发起该档开始，首档另含一次测试源编码。 */
export function ladderRates(start: Sample, from: Sample, to: Sample) {
  const elapsedMs = to.now - from.now;
  const fps = (count: number) => Number(((count * 1000) / elapsedMs).toFixed(2));
  const streams = to.probe.streams.slice(start.probe.streams.length).map((stream, index) => {
    const previous = from.probe.streams[start.probe.streams.length + index]!;
    return {
      firstMs: Math.round(stream.firstDrawMs! - start.now),
      receiveFps: fps(stream.received - previous.received),
      drawFps: fps(stream.drawn - previous.drawn),
      longestGapMs: Math.round(Math.max(stream.longestGapMs, to.now - stream.lastDrawMs!)),
      stalls: stream.stalls,
      width: stream.width,
      height: stream.height,
    };
  });
  return {
    elapsedMs,
    inputFps: fps(to.input - from.input),
    streams,
    slowest: Math.min(...streams.map((s) => s.drawFps)),
  };
}

/** 保留 4 Mbps、25 fps、每个 GOP 50 帧和原包建链顺序。时基对照需显式开启，和分辨率共用一次响应。 */
async function prepare(page: Page, baseURL: string, height: number) {
  if (bridge) {
    await page.addInitScript(trackMediaResources);
    await page.setViewportSize({ width: 1600, height: 1080 });
  }
  if (scale !== 'off') {
    await fixtureScript(page, baseURL, 'js/msp-plugin.js', (source) => withScaleProbe(source, scale === 'direct'));
    await page.addInitScript(trackMediaResources);
  }
  if (guard)
    await fixtureScript(page, baseURL, 'js/huaweiSDK/ICPSDK_ALL.js', immediate ? withImmediateDraw : withFrameOwner);
  if (light || trace) {
    // 组帧和计数针对同一响应，只验证和读取一次，避免后注册的路由覆盖禁用 WASM 的保护。
    await fixtureScript(page, baseURL, 'js/worker/video.play.worker.js', (source) => {
      const worker = videoOnly ? withVideoOnly(source) : light ? withLightDemux(source) : source;
      if (!trace) return worker;
      let sample = worker;
      if (capacity) sample = withFrameWindow(worker, capacity, timeline, startup);
      if (shortQueue) sample = withShortQueue(worker);
      if (timeline) sample = withDeliveryTiming(sample, timingLimit);
      return traceWorker(sample, windowed, timeline);
    });
    if (trace) await fixtureScript(page, baseURL, 'js/worker/webcodecs.js', traceCodec);
  }
  await page.addInitScript(installFrameProbe, {
    ackAfterClose,
    timingLimit,
    delayMs: 0,
    perStream: true,
    wallTarget: bridge,
    revokeOnStop: true,
  });
  if (height === 720 || aligned) {
    await fixtureScript(page, baseURL, 'js/mock-monitor.js', (original) => {
      const timed = aligned ? withFeedClock(bridge ? withSdkStop(original) : original) : original;
      const source = scale === 'off' ? timed : withPacingProbe(timed);
      if (height !== 720) return source;
      const sized = substitute(source, 'var SRC_W = 1920, SRC_H = 1080;', 'var SRC_W = 1280, SRC_H = 720;');
      return substitute(sized, "fmt: '4',", "fmt: '3',").replaceAll('1080P', '720P');
    });
  }
  await page.goto('sdk/multi/mock-monitor.html');
  // 必须在真实归属探针之后再观察绘制，避免把原尺寸中间表面另计为一张显示帧。
  if (measureDrawing) await page.evaluate(installLadderDrawing);
  // 卡片始终为四列，最后一行 16 路也必须完全位于视口内。上方原有控制区保留用于启动和停止。
  if (bridge)
    await page.addStyleTag({
      content:
        '#grid{position:fixed;left:0;bottom:0;width:100%;grid-template-columns:repeat(4,minmax(0,1fr));gap:2px;margin:0;pointer-events:none} .card .metrics{display:none}',
    });
  await page.locator('#selMode').selectOption('webcodecs');
  await page.locator('#selPkg').selectOption('pkg');
  await page.locator('#selBitrate').selectOption('4000000');
}

/** 每个分辨率独立冷启动。阶段一旦未完成即保留报告，资源不足为保护性停止，崩溃或指标不符则测试失败。 */
export async function runLadder(page: Page, baseURL: string, height: number, metadata: object) {
  // Playwright 收集通话用例时也会加载本文件。四或六份改件的限制只适用于分档入口，
  // 在准备页面和申请媒体资源前严格检查，避免把独立 SDK 的 37 项清单误判为分档清单。
  const requiredFiles = integrated ? 37 : build === 'original' ? 4 : 6;
  if (bridge && Object.keys(files).length !== requiredFiles) throw new Error('组合分档缺少已校验文件清单');
  const browser = page.context().browser()!;
  const engine = browser.browserType().name();
  const variant = videoOnly ? '-video-only' : light ? '-light' : guard ? '-guard' : '';
  const suffix =
    (bridge ? '-' + process.env.ICP_TEST_VARIANT + '-x' + repeats : '') +
    variant +
    (aligned ? '-aligned' : '') +
    (immediate ? '-immediate' : '') +
    (trace ? '-trace' : '') +
    (timeline ? '-timeline' : '') +
    (queue === 'original' ? '' : '-' + queue) +
    (scale === 'off' ? '' : '-' + scale) +
    (run ? '-run' + run : '') +
    (lastSeconds !== seconds ? '-last' + lastSeconds : '') +
    (coolSeconds > 3 ? '-cool' + coolSeconds : '') +
    (measureDrawing ? '-canvas' : '');
  // 现场整组测试每次分配新目录。仅接受启动器生成的短名称，不能把环境变量作为任意文件路径。
  const batch = process.env.ICP_WALL_BATCH;
  if (batch && (!bridge || !/^wall16-[a-zA-Z0-9]{6}$/.test(batch))) throw new Error('十六路报告目录不符');
  const folder = batch ? 'dist/reports/' + batch : 'dist/reports';
  const file = folder + '/ladder-' + engine + '-' + height + suffix + '.json';
  const processSession = engine === 'chromium' ? await browser.newBrowserCDPSession() : null;
  const processes = () => (processSession ? sampleProcesses(processSession) : null);
  const monitor = watchMemory();
  // 用同一批逐路数据生成紧凑统计。记录最低一路和长停顿，避免平均值掩盖个别黑屏。
  const summary: object[] = [];
  const rows: object[] = [];
  const save = () =>
    writeFileSync(
      file,
      JSON.stringify(
        {
          ...metadata,
          // 实测设备按操作系统可见总量登记，不以现场标称 32 GB 反推测试机的可用内存或吞吐。
          physicalMiB: Math.round(totalmem() / 1024 ** 2),
          workerInitialMiB: videoOnly ? null : initialMiB,
          overrides: files,
          repeats,
          source: 'H.264 ' + height + 'p25 4 Mbps 合成下行，无音频',
          light,
          guard,
          aligned,
          videoOnly,
          immediate,
          trace,
          timeline,
          queue,
          scale,
          run,
          shortQueue,
          ackAfterClose,
          sdkAcknowledges: integrated,
          windowed,
          capacity,
          coolSeconds,
          engine,
          maximum,
          seconds,
          lastSeconds,
          summary,
          rows,
        },
        null,
        2,
      ) + '\n',
    );
  try {
    await monitor.ready();
    await prepare(page, baseURL, height);
    const steps = [...levels.filter((count) => count < maximum), ...Array<number>(repeats).fill(maximum)];
    for (const count of steps) {
      const before = monitor.read();
      const reason = memoryBlock(before, count, videoOnly, initialMiB);
      const row = {
        count,
        before,
        status: reason ? 'blocked' : 'opening',
        reason,
        minFreeMiB: before.availableMiB,
        minCommitMiB: before.commitMiB,
        samples: [] as object[],
        rates: undefined as ReturnType<typeof ladderRates> | undefined,
      };
      rows.push(row);
      save();
      if (reason) {
        console.log(height, count, reason, before);
        if (!before.commitMiB || before.commitMiB < 0) throw new Error(reason);
        // 资源不足时留存前档实测，并将完整组合标记为未测到目标，避免只看 Playwright 绿灯。
        return count + ' 路未启动，' + reason;
      }
      // 定时检查与页面执行互相独立。即使页面 evaluate、启动或停止一直挂起也停止本档。
      let heartbeat = performance.now();
      let alarm: ReturnType<typeof setInterval> | undefined;
      const watchdog = new Promise<never>((_, reject) => {
        alarm = setInterval(() => {
          const memory = monitor.read();
          row.minFreeMiB = Math.min(row.minFreeMiB, memory.availableMiB);
          if (memory.commitMiB !== null) row.minCommitMiB = Math.min(row.minCommitMiB!, memory.commitMiB);
          const danger = memoryBlock(memory);
          if (danger || performance.now() - heartbeat > 8000) reject(new Error(danger || '页面超过 8 秒无响应'));
        }, 350);
      });

      // 长稳仍每秒读各路状态，内存保护独立运行。每分钟记一次完整计数和进程内存，
      // 同时滚动保留最后一次心跳，避免累计 28800 份页面记录并在每一秒反复重写。
      let lastCheckpoint = -Infinity;
      /** 报告只存计数，防止崩溃时丢失最后一次成功的心跳。 */
      async function read(phase: string) {
        const result = await page.evaluate(samplePage);
        heartbeat = performance.now();
        if (result.failed) throw new Error('模拟源或媒体建链启动失败');
        const { probe, now, input } = result;
        const snapshot = {
          phase,
          now,
          input,
          workers: page.workers().length,
          ...monitor.read(),
          received: probe.frameReceived,
          closed: probe.frameClosed,
          acknowledged: probe.frameAck,
          closedAfterStop: probe.closeAfterStop,
          drawn: probe.frameDrawn,
          costs: result.costs,
          resources: result.resources,
          urls: probe.objectUrls,
          revoked: probe.revokedUrls,
          assemblers: probe.assemblers,
          wasmRequests: probe.wasmRequests,
          firstNal: probe.firstNal,
        };
        if (soak && count === maximum && phase === 'playing') {
          Object.assign(row, { lastHeartbeat: snapshot });
          if (now - lastCheckpoint < 60000) return result;
          lastCheckpoint = now;
          Object.assign(snapshot, { processes: await processes(), streams: probe.streams.slice(-count) });
        }
        row.samples.push(snapshot);
        save();
        if (videoOnly && probe.wasmRequests) throw new Error('纯视频实验请求 WASM，终止本档');
        return result;
      }

      /** 一次只运行一档。启动和停流均有硬截止，防止无首帧、冻结和线程未退出被平均值掩盖。 */
      async function measure() {
        await page.locator('#selStreams').evaluate((element: HTMLSelectElement, count) => {
          if (![...element.options].some((option) => option.value === String(count)))
            element.add(new Option(String(count)));
          element.value = String(count);
        }, count);
        Object.assign(row, { startProcesses: await processes() });
        const start = await read('start');
        const offset = start.probe.streams.length;
        await page.locator('#btnStart').click();
        let from = start;
        let warmed = false;
        while (!warmed) {
          await wait(500);
          from = await read('warmup');
          if (from.now - start.now > 60000) throw new Error('60 秒仍未全部出图');
          if (
            from.running &&
            from.input - start.input > 200 &&
            !from.probe.streams.slice(offset).some((stream) => stream.drawn)
          )
            throw new Error('已送入超过 4 组 GOP，仍然没有首绘');
          const streams = from.probe.streams.slice(offset);
          if (from.probe.yuvReceived || streams.length > count) throw new Error('出现 YUV 或线程重建，无法按原路计量');
          warmed = from.running && streams.length === count && streams.every((stream) => stream.drawn > 0);
        }
        if (light && from.probe.assemblers - start.probe.assemblers !== count)
          throw new Error('没有逐路进入实验组帧器，不能将原 WASM 结果计入实验');
        row.status = 'playing';
        // 线程与页面的读取时刻会有轻微偏差。分别记录时长，用各自时钟算速率。
        const readDecoders = trace ? await beginDecodeSample(page, count) : undefined;
        let to = from;
        const durationMs = (count === maximum ? lastSeconds : seconds) * 1000;
        while (to.now - from.now < durationMs) {
          await wait(1000);
          to = await read('playing');
          const streams = to.probe.streams.slice(offset);
          if (to.probe.yuvReceived || streams.length !== count || page.workers().length !== count * 2)
            throw new Error('解码模式或线程数量改变');
          if (streams.some((s) => !s.lastDrawMs || to.now - s.lastDrawMs > 3000))
            throw new Error('某路连续 3 秒没有绘制');
          if (streams.some((s) => s.height !== height || s.width !== (height * 16) / 9))
            throw new Error('实际解码尺寸不符');
        }
        row.rates = ladderRates(start, from, to);
        if (measureDrawing) {
          // 与各路 FPS 共用同一对快照。最终核图和停止后的待绘帧不会混入本次稳定段。
          const drawn = to.probe.frameDrawn - from.probe.frameDrawn;
          Object.assign(row, { drawing: drawingDelta(from.drawing, to.drawing, drawn, row.rates.elapsedMs) });
        }
        if (bridge) {
          const targets = await page.evaluate(wallTargets);
          Object.assign(row, { targets });
          const distinct = new Set(targets.map(({ x, y }) => [x, y].join(',')));
          if (
            targets.length !== count ||
            distinct.size !== count ||
            targets.some((target) => !target.visible || !(target.ratio >= 0.2))
          )
            throw new Error('缺少可见画布或实际彩条');
        }
        if (scale !== 'off') {
          Object.assign(row, { scaling: summarizeScaling(from.scale, to.scale, scale === 'direct') });
        }
        let deliveryFailed = false;
        if (readDecoders) {
          const decoders = await readDecoders();
          if (timeline) {
            // 时间点按 Worker 实例隔离。每档只读取一次，随即交还页面索引，避免下一档继续保留上一档明细。
            const times = await page.evaluate((offset) => {
              const all = (window as unknown as ProbeWindow).icpPageTimings!;
              const active = all.slice(offset);
              all.fill([], offset);
              return active;
            }, offset);
            if (times.length !== count) throw new Error('页面计时与解码线程数不符');
            const timings = decoders.map(({ index, timing }) => {
              if (!timing?.sent.length || !times[index]?.length) throw new Error('缺少同路配对的帧时间');
              return summarizeDelivery(timing, times[index]);
            });
            Object.assign(row, { timings });
            // 不能仅以有输出判通过。启动限流必须每路首批只有一张，并且确实收到了本路返回的确认。
            if (startup) deliveryFailed = timings.some((sample) => sample.beforeFirstAck !== 1 || !sample.roundTripMs);
          }
          // 明细只用于内存中配对。报告保留每路分布和超时样本，不保存绝对时钟。
          for (const decoder of decoders) delete decoder.timing;
          Object.assign(row, { decoders });
          if (decoders.some((d) => !d.markers || !d.assembled || !d.submitted || !d.output || !d.transferred))
            throw new Error('稳定播放期间缺少解码阶段计数');
          // 窗口超时按失败记录，仍须走正常停流路径。否则销毁页面后无法复核资源是否显式归还。
          deliveryFailed ||=
            windowed &&
            decoders.some(({ delivery }) => !delivery?.acknowledged || delivery.peak > capacity || delivery.expired);
          if (deliveryFailed) row.reason = '发送窗口未完成确认、超出上限或发生超时放行';
        }
        if (!deliveryFailed) Object.assign(row, { playingProcesses: await processes() });
        if (scale !== 'off') {
          // 读回像素可能触发 GPU 到 CPU 的同步，放在所有计时和播放进程取样之后。
          const targets = await page.evaluate(readScaleTargets);
          Object.assign(row, { targets });
          if (targets.length !== count || targets.some((t) => !t.width || t.colorful < t.width / 5))
            throw new Error('缩放后缺少可见目标或合成彩条');
        }
        row.status = 'stopping';
        save();
        await page.locator('#btnStop').click();
        const stalled = row.rates.slowest < 5 || row.rates.streams.some((s) => s.longestGapMs >= 2000);
        const observeCool = coolSeconds > 3 && (count === maximum || stalled);
        const stopMs = observeCool ? await page.evaluate(() => performance.now()) : 0;
        await wait(500);
        const stopped = await read('stopped');
        await wait(2500);
        let lastIdle = stopped;
        /** 先核对原三秒门限，延长观察不能把较早的残留覆盖成成功。 */
        async function checkIdle(phase: string) {
          const idle = await read(phase);
          const probe = idle.probe;
          if (scale !== 'off' || bridge) {
            const resources = idle.resources;
            if (
              bridge &&
              (resources.invalidStops ||
                resources.workersCreated - start.resources.workersCreated !== count * 2 ||
                resources.initializedDecoders - start.resources.initializedDecoders !== count ||
                resources.stopsSent !== resources.workersCreated ||
                resources.stopPorts !== resources.stopsSent ||
                resources.stopAcknowledged !== resources.stopPorts)
            )
              throw new Error('实际建链、101 停止和私有端口确认不匹配');
            if (
              resources.requestedDevices ||
              resources.intervals !== start.resources.intervals ||
              resources.workersCreated !== resources.workersClosed ||
              resources.audioCreated - resources.audioClosed !==
                start.resources.audioCreated - start.resources.audioClosed
            )
              throw new Error('停流后线程、音频或周期定时器没有回到基线');
          }
          // 按本档计算。已经终止的线程不能再收到确认，迟到的关闭从应答数中单独扣除。
          const replies = probe.frameAck - start.probe.frameAck;
          const eligible =
            probe.frameClosed - start.probe.frameClosed - (probe.closeAfterStop - start.probe.closeAfterStop);
          // 组合 SDK 在停止等待期仍会尝试归还迟到的帧，终止前每一张收到的 115 都要有同号确认。
          const expectedReplies = integrated ? probe.frameClosed - start.probe.frameClosed : eligible;
          if (ackAfterClose || integrated ? replies !== expectedReplies || !replies : replies !== 0)
            throw new Error('115 帧关闭与 131 确认次数不符');
          if (
            page.workers().length ||
            probe.frameReceived !== probe.frameClosed ||
            probe.objectUrls !== probe.revokedUrls ||
            probe.frameDrawn !== stopped.probe.frameDrawn
          )
            throw new Error('停流仍有线程、在途帧、壳 URL 或继续绘制');
          if (bridge) {
            // 总数相等可能掩盖某一路漏绘。逐路按本代解码线程计数，保留首帧、归还、跳过和停止后的快照。
            const closed = probe.streams.slice(offset);
            if (
              closed.length !== count ||
              closed.some((lane) => lane.closed !== lane.received || lane.drawn > lane.closed)
            )
              throw new Error('某路的收帧与关闭计数不一致');
            Object.assign(row, {
              returned: closed.map(({ received, drawn, closed }) => ({
                received,
                drawn,
                closed,
                skipped: closed - drawn,
              })),
            });
          }
          lastIdle = idle;
          return idle.now;
        }
        const idleMs = await checkIdle('idle');
        const idleProcesses = await processes();
        Object.assign(row, { idleProcesses });
        if (deliveryFailed) throw new Error(row.reason);
        if (row.rates.slowest <= 0 || row.rates.inputFps <= 0) throw new Error('稳定期无输入或无绘制');
        // 仅用于避免在已经明显无法连续播放时加压，不代表业务帧率验收标准。
        if (stalled) row.reason = '本档最慢一路低于 5 fps 或出现至少 2 秒绘制间隔，停止升档';
        if (observeCool) {
          // 只延长路数到顶或遇到卡顿保护的档位。保持页面心跳与系统内存保护，进程快照保留原三秒结果。
          const cooldown = [{ elapsedMs: idleMs - stopMs, processes: idleProcesses }];
          Object.assign(row, { cooldown });
          let now = idleMs;
          for (const target of [10, 20, 30, 60]) {
            if (target > coolSeconds) break;
            while (now - stopMs < target * 1000) {
              await wait(1000);
              now = await checkIdle('cooldown');
            }
            cooldown.push({ elapsedMs: now - stopMs, processes: await processes() });
            save();
          }
        }
        if (bridge) {
          const first = row.rates.streams.map((lane) => lane.firstMs);
          const done = lastIdle.probe.streams.slice(offset);
          const stats = lastIdle.resources;
          summary.push({
            count,
            // 本档各窗口从开始到首绘的跨度包含逐路建链和首档制备合成源。
            allVisibleMs: Math.max(...first),
            elapsedMs: row.rates.elapsedMs,
            inputFps: row.rates.inputFps,
            slowestFps: row.rates.slowest,
            maxGapMs: Math.max(...row.rates.streams.map((lane) => lane.longestGapMs)),
            stalls: row.rates.streams.reduce((sum, lane) => sum + lane.stalls, 0),
            skipped: done.reduce((sum, lane) => sum + lane.closed - lane.drawn, 0),
            unclosed: done.reduce((sum, lane) => sum + lane.received - lane.closed, 0),
            stopAcknowledged: stats.stopAcknowledged - start.resources.stopAcknowledged,
            remaining: page.workers().length,
            minFreeMiB: row.minFreeMiB,
            minCommitMiB: row.minCommitMiB,
          });
        }
        row.status = 'complete';
        console.log(height, count, row.rates.inputFps, row.rates.slowest, row.minFreeMiB, row.minCommitMiB, row.reason);
      }
      try {
        await Promise.race([measure(), watchdog]);
      } catch (error) {
        row.status = 'failed';
        row.reason = String(error).slice(0, 240);
        save();
        // 放弃本档时销毁测试文档，不等待已失去响应的页面自行点击停止。
        await page.close().catch(() => undefined);
        throw error;
      } finally {
        clearInterval(alarm);
        save();
      }
      if (row.reason) return count + ' 路触发保护，' + row.reason;
    }
  } finally {
    monitor.dispose();
    await processSession?.detach();
  }
}
