/**
 * 同一份真实播放器在空白宿主中运行。原件保留可复现的旧行为，完整候选必须在夹具介入前独立回收。
 * 使用各组播放器的内容摘要命名，避免普通站点、独立 SDK、逐路画布和音频实验混用结果。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { playerBaseline, playerPath } from '../../build/player-candidate';
import { exerciseCamera, reopenCamera } from './camera-input';
import { installCameraProbe, type CameraProbeWindow } from './camera-probe';

const group = process.env.ICP_TEST_FLOW === '1' ? '@media-bridge' : '@media-sdk';

test(group + ' 摄像头上行编码、迟到与挂断', async ({ page, baseURL, browserName, browser }) => {
  const hash = JSON.parse(process.env.ICP_TEST_FILES!)[playerPath] as string;
  const guarded = hash !== playerBaseline;
  // 默认两轮覆盖函数编号重用。单页内联模块共享原编码上下文，限制重复次数，防止旧版堆增长耗尽本机。
  const rounds = Number(process.env.ICP_CAMERA_ROUNDS ?? 2);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 8) throw new Error('摄像头对照仅接受 1 至 8 轮');
  test.setTimeout(60000 + rounds * 12000);
  const errors: string[] = [];
  const origin = new URL(baseURL!).origin;
  page.on('pageerror', (error) => {
    // 旧原生编码器可能在控制器已关闭后再次 enqueue。只允许这一个已记录的旧组反例。
    errors.push(/enqueue/i.test(error.message) && /closed/i.test(error.message) ? 'closed-enqueue' : error.name);
  });
  await page
    .context()
    .route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
  await page.context().routeWebSocket('**/*', (socket) => socket.close());
  await page.route('**/camera.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta charset="utf-8"><title>合成采集</title>',
    }),
  );
  const native = process.env.ICP_TEST_CAMERA === '1';
  if (native) await page.addInitScript(installCameraProbe);
  await page.goto('sdk/multi/camera.html');
  const url = new URL(playerPath, baseURL!).href;
  const data = await page.evaluate(exerciseCamera, { url, rounds, guarded });
  // 同页重开会启动另一轮采集。此处先保存原生顺序，避免把后面的重开和相机掉线计入本组。
  const probe = await page.evaluate(() => (window as unknown as CameraProbeWindow).nativeCamera);
  // Chromium 只在全部计数完成后请求回收。弱引用用作诊断，不把 GC 的时刻当作通过条件。
  let reachable: number | null = null;
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Runtime.discardConsoleEntries');
      await cdp.send('HeapProfiler.collectGarbage');
      reachable = await page.evaluate(
        () => (window as unknown as { cameraRefs: WeakRef<object>[] }).cameraRefs.filter((ref) => ref.deref()).length,
      );
    } finally {
      await cdp.detach();
    }
  }
  // 原件的可写流只构造一次，同一对象复用是本次候选额外覆盖的恢复路径。
  const reopened = guarded ? await page.evaluate(reopenCamera, url) : null;
  mkdirSync('dist/reports', { recursive: true });
  const report = {
    at: new Date().toISOString(),
    browser: browser.version(),
    hash,
    rounds,
    guarded,
    errors,
    reachable,
    reopened,
    probe,
    ...data,
  };
  writeFileSync(
    'dist/reports/camera-' + browserName + '-' + hash.slice(0, 12) + '-r' + rounds + '.json',
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(
    '摄像头上行',
    browserName,
    hash.slice(0, 12),
    data.rows.length,
    '次，回收后可达',
    reachable,
    '，异常',
    errors,
  );
  if (native) {
    expect(probe).toMatchObject({ instances: 1, privateVisible: false });
    let current = 0;
    let successful = 0;
    let pending = 0;
    let removed = 0;
    // 每次初始化覆盖前一代。过期编号也需要移出函数表，但绝不能销毁另一个正在使用的编码器。
    for (const { kind, pointer, result } of probe!.events) {
      expect(pointer).toBeGreaterThan(0);
      if (kind === 'remove') {
        expect(pending).toBe(pointer);
        pending = 0;
        removed++;
        continue;
      }
      expect(pending).toBe(0);
      if (kind === 'init') {
        expect(result).toBe(0);
        current = pointer;
        continue;
      }
      expect(result).toBe(Number(current === pointer));
      if (result) {
        current = 0;
        successful++;
      }
      pending = pointer;
    }
    expect({ current, pending }).toEqual({ current: 0, pending: 0 });
    expect(successful).toBe(data.rows.length);
    expect(removed).toBe(data.rows.reduce((count, row) => count + row.removed, 0));
  }
  if (guarded) expect(errors).toEqual([]);
  else expect(errors.filter((name) => name !== 'closed-enqueue')).toEqual([]);
  if (reopened) {
    expect(reopened).toMatchObject({
      late: 0,
      oldAttached: false,
      errors: 0,
      retained: true,
      silent: true,
      silentReleased: true,
      opens: data.canProcess ? 5 : 4,
    });
    for (const row of reopened.rows) {
      expect(row).toMatchObject({ stable: true, ended: true, preview: 0, timer: null, attached: false });
      expect(row.markers).toBeGreaterThanOrEqual(4);
    }
  }
  expect(data.rows.length).toBeGreaterThanOrEqual(rounds * (guarded ? 4 : 2));
  for (const row of data.rows) {
    const { mode, hold, before, atStop } = row;
    const hard = mode === 'hard';
    const canvas = mode === 'canvas';
    const normal = hold === 'normal';
    const interrupted = hold === 'interrupt';
    // 组合版的音视频共用基础函数表编号。软件和画布路径仍配置两次编码器，
    // 每次 _InitEncoder 都必须使用已登记的指针，测试夹具在 unexpected 中核对。
    const initCount = hard || hold === 'loader' ? 1 : 2;
    const callbackCount = process.env.ICP_TEST_INTEGRATED === '1' ? 1 : initCount;
    expect(row, mode + ' ' + hold).toMatchObject({
      calls: 1,
      unexpected: 0,
      invalid: 0,
      returned: true,
      hiddenVideo: false,
      locked: false,
      previewLeft: false,
      added: callbackCount,
      initialized: initCount,
      compared: mode === 'soft' ? row.encoded : 0,
      different: 0,
      allocations: row.encoded,
      frees: row.encoded,
    });
    expect(atStop.ended).toBe(true);
    expect(atStop.timer).toBe(false);
    expect(before.waiting).toBe(!normal);
    if (normal) {
      expect(before.markers).toBeGreaterThanOrEqual(3);
      expect(before.packets).toBeGreaterThanOrEqual(before.markers);
      if (!hard) expect(row.encoded).toBeGreaterThanOrEqual(3);
    } else expect(before.packets).toBe(Number(interrupted));
    if (!guarded) {
      // 旧版正常输出仍要验证。迟到定时器是否赶上下一次绘制取决于浏览器，单独记录次数。
      expect(row.timer).toBe(hold === 'play');
      expect(row.active).toBe(Number(hard));
      expect(row.configured).toBe(Number(hard));
      expect(row.slots).toBe(Number(mode === 'soft'));
      expect(row.attached).toBe(canvas);
      if (mode === 'soft') expect(row.surfaces).toBe(row.encoded);
      continue;
    }
    expect(row).toMatchObject({
      late: 0,
      timer: false,
      slots: 0,
      removed: row.added,
      active: 0,
      closed: row.created,
      attached: false,
      canvasPixels: 0,
      previewAttached: false,
      surfacePixels: 0,
      surfaces: Number(mode === 'soft' && row.encoded > 0),
      created: Number(hard && hold !== 'probe'),
      configured: Number(hard && (normal || interrupted)),
      probes: hard ? (hold === 'probe' ? 1 : 2) : 0,
    });
    expect(atStop.closed).toBe(before.instances);
    expect(atStop.removed).toBe(before.added);
    expect(row.packets).toBe(before.packets);
  }
});
