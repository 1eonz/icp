/** 本机启动、解码重建和短音频末包对照。原版、上游等效分支与就绪即排空分别运行，不接入真实上级。 */
import { writeFileSync } from 'node:fs';
import { cpus, platform, release } from 'node:os';
import { expect, test } from '@playwright/test';
import { mediaMessages } from '../../src/sdk/protocol/media-messages';
import { prepareStartup } from './audio-startup-fixture';
import { exerciseStartup } from './audio-startup';

for (const policy of ['locked', 'early', 'ready'] as const) {
  test('@media-audio 先到音频与解码重建 ' + policy, async ({ page, baseURL, browserName, browser }) => {
    test.setTimeout(120000);
    await prepareStartup(page, baseURL!, policy);
    const observations = [];
    for (const payload of [0, 8, 114] as const) {
      const rounds = await page.evaluate(exerciseStartup, {
        base: new URL('sdk/multi/js/worker/', baseURL!).href,
        messages: mediaMessages.DATA_TYPE,
        payload,
      });
      await expect.poll(() => page.workers().length).toBe(0);
      observations.push({ payload, rounds });
    }
    const env = { browserName, version: browser.version(), os: platform() + ' ' + release(), cpu: cpus()[0]?.model };
    writeFileSync(
      'dist/reports/audio-startup-' + browserName + '-' + policy + '.json',
      JSON.stringify({ env, policy, observations }, null, 2) + '\n',
    );
    // 锁定版须再等下一批数据。上游分支把十包送到未初始化的解码器，若只测末包时延会掩盖整段丢失。
    for (const { payload, rounds } of observations) {
      expect(rounds).toHaveLength(2);
      for (const { generation, boundaries, order, invalid, peak } of rounds) {
        expect(invalid).toBe(0);
        expect(boundaries).toMatchObject([
          {
            phase: 'early',
            queued: policy === 'early' ? 0 : 10,
            forwarded: policy === 'early' ? 10 : 0,
            initialized: false,
            output: 0,
          },
          {
            phase: 'ready',
            queued: policy === 'locked' ? 10 : 0,
            forwarded: policy === 'locked' ? 0 : 10,
            initialized: true,
            output: policy === 'ready' ? 10 : 0,
          },
          { phase: 'next', queued: 0, forwarded: 12, initialized: true, output: policy === 'early' ? 2 : 12 },
        ]);
        const complete = Array.from({ length: 12 }, (_, index) => index);
        expect(boundaries.at(-1)!.sequences).toEqual(complete.map((index) => generation * 12 + index + 1));
        if (payload === 114) expect(peak).toBeGreaterThan(0);
        else expect(order).toEqual(policy === 'early' ? complete.slice(10) : complete);
      }
    }
  });
}
