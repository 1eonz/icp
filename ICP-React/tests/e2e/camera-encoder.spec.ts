/**
 * 离线编码器比较。独立 SDK 的原件与实际页端运行件逐组核对，复编试验另对照两份分配器计量模块。
 * 既核对真实包序与正文，又区分线性内存和分配器已占用空间。测试服务器不暴露缓存目录。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { cameraPair } from '../../build/camera-pair';
import { sessionCodecs, sessionMetrics } from '../../build/session-codec';
import { verifiedWorker } from '../../build/wasm-pair';
import { sha256 } from '../../build/runtime';
import { playerPath } from '../../build/player-candidate';
import { roundTripCodec, runCodec, type CodecResult } from './wasm-codec';
import { inspectDecoderHeap } from './page-decoder-heap';
import { inspectCameraEncoder } from './camera-encoder';

type Output = Awaited<ReturnType<typeof inspectCameraEncoder>>;

if (process.env.ICP_TEST_CAMERA === '1') {
  test('@media-sdk 上行编码器复编分配器与原件逐包对照', async ({ page, baseURL, browser, browserName }) => {
    test.setTimeout(150000);
    const hash = JSON.parse(process.env.ICP_TEST_FILES!)[playerPath];
    const origin = new URL(baseURL!).origin;
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.name));
    await page.context().route('**/*', (route) => {
      const url = new URL(route.request().url());
      return url.origin === origin || url.protocol === 'blob:' ? route.continue() : route.abort();
    });
    await page.context().routeWebSocket('**/*', (socket) => socket.close());
    await page.route('**/camera-codec.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' }),
    );
    await page.goto('sdk/multi/camera-codec.html');
    // 原页端内联字节与多窗口原单线程文件已在构建侧逐字节核对。原始对照仍使用自身对应胶水。
    const source = inspectCameraEncoder.toString();
    const versions: Record<string, { script: string; binary: string }> = {};
    const results: Record<string, Output> = {};
    const loop: Record<string, CodecResult> = {};
    const decoder: Record<string, Awaited<ReturnType<typeof inspectDecoderHeap>>> = {};
    const pageCodec = process.env.ICP_TEST_PAGE_CODEC === '1';
    const compact = process.env.ICP_TEST_PAGE_COMPACT === '1';
    const pageMeasured = compact ? 'measured64' : 'measured';
    const pageRuntime = compact ? 'page64' : 'page';
    const measured = pageCodec ? pageMeasured : 'after';
    const runtime = pageCodec ? pageRuntime : 'camera';
    // 新检出仅需跟随仓库的两对运行件。额外的同工具链分配器对照显式开启，不以缓存存在与否偷偷改变套件。
    const integrated = process.env.ICP_TEST_INTEGRATED === '1';
    const metrics = !integrated || process.env.ICP_NATIVE_METRICS === '1';
    const groups = metrics ? (['original', 'before', measured, runtime] as const) : (['original', runtime] as const);
    /** 计量件只用于显式对照。当前组合不能借用上一批计量结果，临时目录也必须通过八组核对。 */
    function selectPair(name: (typeof groups)[number]) {
      if (name === 'original') return original();
      if (integrated && name === runtime) return sessionCodecs().page;
      if (integrated && name === measured) {
        const folder = process.env.ICP_SESSION_PAIRS;
        if (!folder) throw new Error('原生计量需指定本次复编目录 ICP_SESSION_PAIRS');
        return sessionMetrics(folder);
      }
      return cameraPair(name);
    }
    for (const name of groups) {
      const { glue, binary } = selectPair(name);
      versions[name] = { script: sha256(glue), binary: sha256(binary) };
      const url = new URL('isolate/' + name + '/sdk.js', baseURL!).href;
      await page.route(url, (route) => route.fulfill({ body: glue, contentType: 'text/javascript' }));
      await page.route(new URL('sdk.wasm', url).href, (route) =>
        route.fulfill({ body: binary, contentType: 'application/wasm' }),
      );
      results[name] = await page.evaluate(runCodec<Output>, { path: url, source });
      await expect.poll(() => page.workers().length).toBe(0);
      // 页端替换的是整对模块。原件与无计量件另开线程回环，以便独立核对解码 PCM、I420 和时间戳。
      if (name === 'original' || name === runtime) {
        loop[name] = await page.evaluate(runCodec<CodecResult>, { path: url, source: roundTripCodec.toString() });
      } else {
        decoder[name] = await page.evaluate(runCodec<Awaited<ReturnType<typeof inspectDecoderHeap>>>, {
          path: url,
          source: inspectDecoderHeap.toString(),
        });
      }
      await expect.poll(() => page.workers().length).toBe(0);
    }
    /** 避免用独立 SDK 的复编 RTP Worker 代替 .090 原件。 */
    function original() {
      const files = verifiedWorker('original');
      const name = 'sdk/multi/js/worker/wasm/sdk.js';
      return { glue: files.get(name)!, binary: files.get(name.replace('sdk.js', 'sdk.wasm'))! };
    }
    mkdirSync('dist/reports', { recursive: true });
    const report = {
      browser: browser.version(),
      at: new Date().toISOString(),
      hash,
      versions,
      errors,
      results,
      loop,
      decoder,
    };
    writeFileSync(
      'dist/reports/camera-encoder-' + browserName + '-' + hash.slice(0, 12) + '.json',
      JSON.stringify(report, null, 2) + '\n',
    );
    expect(errors).toEqual([]);
    for (const [name, value] of Object.entries(results)) {
      const retired = name === measured || name === runtime;
      expect(value.wrong, name).toBe(0);
      expect(value.retired).toBe(retired ? 20 : 0);
      expect(value.interrupted).toBe(retired ? 4 : 0);
      // 旧件和旧逻辑计量始终保留 512 MiB。普通 640×360 轮次不应意外扩容，小容量也单独断言。
      expect(value.beforeHeap).toBe((compact && retired ? 64 : 512) * 1024 ** 2);
      expect(value.afterHeap).toBe(value.beforeHeap);
      expect(value.rows).toHaveLength(16);
      expect(value.content).toEqual(results.original!.content);
    }
    const reference = loop.original!;
    expect(reference.audio).toBe(48);
    expect(reference.video).toBeGreaterThan(8);
    for (const [name, run] of Object.entries(loop)) {
      expect(run.invalid).toBe(0);
      expect(run.output).toEqual(reference.output);
      expect(run.times).toEqual(reference.times);
      expect(run.released).toEqual(reference.released);
      // 两段真实回环之间额外申请 64 MiB。仅小容量组会触发扩容，旧 JS 视图应失效，后续回调须读新堆。
      const grows = compact && name === runtime;
      expect(run.initial).toBe((grows ? 64 : 512) * 1024 ** 2);
      expect(run.growth.from).toBe(run.initial);
      expect(run.growth.detached).toBe(grows);
      if (grows) expect(run.growth.to).toBeGreaterThan(run.growth.from);
      else expect(run.growth.to).toBe(run.growth.from);
    }
    if (!metrics) return;
    for (const run of Object.values(decoder)) {
      expect(run.pcm).toBe(32);
      expect(run.unexpected).toBe(0);
      expect(run.rows).toHaveLength(32);
      console.log('页端解码分配器', run.start, run.rows[0]!.stopped, run.last);
    }
    // 完整页端实验应在每次关闭后回到首轮水位，不能只靠销毁线程或不再递增线性内存来判定。
    const legacy = decoder.before!;
    expect(legacy.last).toBeGreaterThan(legacy.rows[0]!.idle);
    if (pageCodec) {
      const fixed = decoder[measured]!;
      expect(fixed.retired).toBe(32);
      expect(fixed.rows.every((row) => row.idle === fixed.baseline)).toBe(true);
      expect(fixed.last).toBe(fixed.start);
      expect(fixed.reentrant).toMatchObject({ previous: 1, next: 1, repeated: 0, delivered: 1 });
      expect(fixed.reentrant?.after).toBe(fixed.baseline);
      expect(fixed.tail.every((bytes) => bytes === fixed.baseline)).toBe(true);
      expect(fixed.tail).toHaveLength(16);
      expect(fixed.pictures).toEqual([
        { generation: 'old', last: 11, type: 5, timestamp: 3600 },
        { generation: 'new', last: 21, type: 5, timestamp: 39600 },
        { generation: 'new', last: 22, type: 5, timestamp: 43200 },
      ]);
    }
    const before = results.before!;
    const after = results[measured]!;
    expect(before.after!).toBeGreaterThan(before.rows[0]!.stopped!);
    // 首轮可能初始化了 FFmpeg 或分配器的常驻表，后续重复释放须回到同一水位。
    expect(after.rows.every((row) => row.stopped === after.rows[0]!.stopped)).toBe(true);
    expect(after.last).toBe(after.after);
    expect(after.after!).toBeLessThan(before.after!);
    console.log('上行复编计量', before.start, before.after, after.start, after.after, after.last, after.content.sha256);
  });
}
