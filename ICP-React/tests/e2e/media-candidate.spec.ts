/**
 * 对独立构建的候选使用真实 HTTP 子路径和相对加载，不通过页面路由替换脚本。
 * 按单项和组合清单区分可变文件，校验共享线程、UMP 和 WASM 原件，避免测试装配掩盖实际输出问题。
 */
import { expect, test } from '@playwright/test';
import { targets, sha256 } from '../../build/runtime';
import { playerPath } from '../../build/player-candidate';
import { workerBuild, workerSignatures } from '../../build/wasm-pair';
import { bridgeFiles } from '../../build/media-candidate';
import { mediaMessages } from '../../src/sdk/protocol/media-messages';
import { loadAudioPlayer } from './audio-fixture';
import { exerciseAudio } from './audio-playback';

test('@media-candidate 只允许多窗口清单响应变化，保留旧入口与独立 UMP', async ({ request }) => {
  test.setTimeout(90_000);
  const selected = workerBuild(process.env.ICP_TEST_WASM || 'original');
  const pair = workerSignatures(selected);
  const changed = new Set([playerPath]);
  if (process.env.ICP_TEST_BRIDGE === '1') {
    for (const { path } of Object.values(bridgeFiles)) changed.add(path);
  }
  for (const name of [
    playerPath,
    'sdk/multi/js/huaweiSDK/ICPSDK_ALL.js',
    'sdk/multi/js/huaweiSDK/worker.js',
    'sdk/multi/js/worker/rtp.handle.worker.js',
    'sdk/multi/js/worker/video.play.worker.js',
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
