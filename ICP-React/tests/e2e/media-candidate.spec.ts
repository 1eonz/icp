/**
 * 对独立构建的候选使用真实 HTTP 子路径和相对加载，不通过页面路由替换脚本。
 * 按单项和组合清单区分可变文件，校验共享线程、UMP 和 WASM 原件，避免测试装配掩盖实际输出问题。
 */
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { targets, sha256 } from '../../build/runtime';
import { playerPath } from '../../build/player-candidate';
import { sessionWorkerSignatures } from '../../build/session-codec';
import { workerBuild, workerSignatures } from '../../build/wasm-pair';
import { bridgeFiles } from '../../build/media-candidate';
import { mediaMessages } from '../../src/sdk/protocol/media-messages';
import { loadAudioPlayer } from './audio-fixture';
import { exerciseAudio } from './audio-playback';
import { measureWeakAudio } from './weak-audio';

// 只对照已构建的完整语音候选和显式弱音实验。未启用语音保护的基础组合有不同的缓冲上限。
if (process.env.ICP_TEST_SPEECH === '1') {
  test('@media-bridge 连续弱音实际离线渲染频率、透传和提速中挂断', async ({ page, baseURL, browser, browserName }) => {
    const paced = process.env.ICP_TEST_WEAK_PACE === '1';
    await loadAudioPlayer(page, baseURL!, false, false);
    const result = await page.evaluate(measureWeakAudio, process.env.ICP_TEST_INTEGRATED === '1');
    const variant = process.env.ICP_TEST_VARIANT;
    const digest = JSON.parse(process.env.ICP_TEST_FILES!)[playerPath];
    const report = { variant, version: browser.version(), digest, ...result };
    writeFileSync(
      'dist/reports/weak-audio-' + browserName + '-' + variant + '.json',
      JSON.stringify(report, null, 2) + '\n',
    );
    expect(result).toMatchObject({ notices: 120, invalid: 0, holes: 1, late: 0, state: 'closed' });
    expect(result.disconnected).toBe(result.atStop);
    expect(result.playing).toBeGreaterThan(0);
    expect(result.maxOverlapMs).toBeLessThan(0.125);
    // 同峰值的正弦始终常速。第二批弱噪声才允许提速，挂断时必须还有正在播放的节点。
    expect(result.rates).toEqual(Array(30).fill(1));
    expect(result.durationMs).toBeCloseTo(1200, 3);
    expect(result.activeRate).toBeCloseTo(paced ? 16 / 15 : 1, 5);
    for (const item of result.renderings) {
      // ±1 Hz 容纳两个渲染频率下的取整和浏览器重采样误差。无声的 5 ms 窗口不能被平均值掩盖。
      expect(Math.abs(item.toneHz - 200)).toBeLessThan(1);
      expect(item.minRms).toBeGreaterThan(32);
    }
  });
}

test('@media-candidate 只允许多窗口清单响应变化，保留旧入口与独立 UMP', async ({ request }) => {
  test.setTimeout(90_000);
  const selected = workerBuild(process.env.ICP_TEST_WASM || 'original');
  // 第一阶段与历史 rtp 都采用 64 MiB 和同一组包规则，按清单分别验证真实胶水及二进制。
  const pair = process.env.ICP_TEST_INTEGRATED === '1' ? sessionWorkerSignatures() : workerSignatures(selected);
  // 独立 SDK 会提供完整 37 项，组合只提供改件。两类服务器都应返回本次选定的真实字节。
  const expected = JSON.parse(process.env.ICP_TEST_FILES!) as Record<string, string>;
  const changed = new Set([playerPath]);
  // 只有源码组合重建业务共享线程和 WebCodecs 适配；两个地址都要读取真实响应，历史版本继续对照原锁。
  if (process.env.ICP_TEST_INTEGRATED === '1') {
    changed.add('sdk/multi/js/huaweiSDK/worker.js');
    changed.add('sdk/multi/js/worker/webcodecs.js');
  }
  if (process.env.ICP_TEST_BRIDGE === '1') {
    for (const { path } of Object.values(bridgeFiles)) changed.add(path);
  }
  for (const name of [
    playerPath,
    'sdk/multi/js/huaweiSDK/ICPSDK_ALL.js',
    'sdk/multi/js/huaweiSDK/worker.js',
    'sdk/multi/js/worker/rtp.handle.worker.js',
    'sdk/multi/js/worker/video.play.worker.js',
    'sdk/multi/js/worker/webcodecs.js',
    ...pair.keys(),
    'ump/standalone/js/worker/wasm/sdk.js',
    'ump/standalone/js/worker/wasm/sdk.wasm',
    'ump/standalone/js/msp-plugin.js',
    'ump/standalone/js/huaweiSDK/ICPSDK_ALL.js',
  ]) {
    const baseline = targets.get(name)!;
    const response = await request.get(name + '?v=probe');
    expect(response.ok()).toBe(true);
    const bytes = await response.body();
    if (expected[name]) expect(sha256(bytes), name).toBe(expected[name]);
    if (pair.has(name)) {
      // 两个响应分别重算摘要，既要防止混用，还要确认普通组合未依赖本机缓存。
      expect(sha256(bytes)).toBe(pair.get(name));
      expect(sha256(bytes) === baseline.sha256).toBe(selected === 'original');
      const head = await request.head(name);
      expect(head.headers()['content-type']).toContain(name.endsWith('.wasm') ? 'application/wasm' : 'javascript');
      expect(head.headers()['content-length']).toBe(String(bytes.length));
      await head.dispose();
    } else if (changed.has(name)) {
      expect(sha256(bytes)).not.toBe(baseline.sha256);
      for (const marker of ['__pcmProbes', 'stopCounters', 'stopResults', 'icpStopCounters']) {
        expect(bytes.includes(marker)).toBe(false);
      }
      changed.delete(name);
      const headers = (await request.head(name)).headers();
      expect(headers['content-type']).toContain('javascript');
      expect(headers['content-length']).toBe(String(bytes.length));
    } else {
      expect(sha256(bytes)).toBe(baseline.sha256);
    }
    await response.dispose();
  }
  expect(changed.size).toBe(0);
  expect((await request.get('media.json')).status()).toBe(404);
});

test('@media-candidate 不带诊断钩子的隔离播放器能解码、限排程并回收节点', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const streamingUrls = await loadAudioPlayer(page, baseURL!, false, false);
  expect(streamingUrls).toEqual([]);
  // 直接读取真实播放器在本页预热的实例。Worker 初始内存即使相同，也不能代替这个值。
  const initial = await page.evaluate(() => {
    const host = window as Window & { MSP_GLOBAL_WASM_INSTANCE?: { HEAP8: Int8Array } };
    return host.MSP_GLOBAL_WASM_INSTANCE?.HEAP8.byteLength;
  });
  expect(initial).toBe((process.env.ICP_TEST_PAGE_COMPACT === '1' ? 64 : 512) * 1024 ** 2);
  const workerUrl = new URL('sdk/multi/js/worker/video.play.worker.js', baseURL!).href;
  for (const fromWorker of [false, true]) {
    const result = await page.evaluate(exerciseAudio, {
      workerUrl,
      messages: mediaMessages.DATA_TYPE,
      payload: 0 as const,
      fromWorker,
    });
    expect(result).toMatchObject({ sent: 126, notifications: 126, fed: 124, invalid: 0, stops: 1, replaced: true });
    expect(result.startedSources).toBeGreaterThan(0);
    expect(result.disconnected).toBe(result.startedSources);
    expect(result.scheduledPeakMs).toBeLessThanOrEqual(130.001);
    await expect.poll(() => page.workers().length).toBe(0);
  }
});
