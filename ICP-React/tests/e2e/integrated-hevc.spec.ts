/**
 * H.265 长关键帧间隔的解码线程专项。从真实解码线程的私有端口发 RTP，核对收到的 I420 像素，
 * 验证只有一个独立画面时，后续预测帧仍可改变画面。无需浏览器提供 HEVC 编码器，不依赖 BDC、摄像头或外部下载。
 * 这里只测解码输入到输出，未经过收包线程、网络和最终绘制。合成灰阶样例的制作方法见 docs/media-review.md。
 */
import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { sha256, targets } from '../../build/runtime';
import { mediaMessages } from '../../src/sdk/protocol/media-messages';

const decoderPath = 'sdk/multi/js/worker/video.play.worker.js';
const clipHash = '25ccd79ae3016ca12cdce7a3c9077022913e7af86e54266fb772d628c9e5403b';

/**
 * 只拆已知样例的三、四字节 Annex B 起始码。一个视频帧恰含一个图像单元，前三个单元是解码参数。
 * 先独立检查只有一个 IDR、其后 535 个预测单元，避免靠第二个关键帧产生的亮度变化误判长 GOP 已修复。
 */
function loadGrayUnits() {
  const clip = readFileSync('tests/e2e/fixtures/gray-step.hevc');
  expect(sha256(clip)).toBe(clipHash);
  const units: number[][] = [];
  let start = 0;
  for (let i = 2; i < clip.length; i++) {
    if (clip[i] !== 1 || clip[i - 1] || clip[i - 2]) continue;
    const before = i - (clip[i - 3] === 0 ? 3 : 2);
    if (start) units.push(Array.from(clip.subarray(start, before)));
    start = i + 1;
  }
  units.push(Array.from(clip.subarray(start)));
  const types = units.map((unit) => (unit[0]! >>> 1) & 63);
  expect(types.slice(0, 4)).toEqual([32, 33, 34, 20]);
  expect(types.slice(4)).toEqual(Array<number>(535).fill(1));
  expect(units.every((unit) => unit.length >= 3 && unit.length <= 1400)).toBe(true);
  return units;
}

type Trial = {
  url: string;
  types: typeof mediaMessages.DATA_TYPE;
  units: number[][];
  integrated: boolean;
  ticks: 3000 | 3600;
};

/**
 * 按每张 40 ms 的绝对进度送入，分别使用 90 kHz 的正常步进 3600 和现场需兼容的 3000。按 130 归还实际输出序号。
 * 末张没有下一个时标触发组帧，因而不要求在挂断时额外排空，更不能在夹具中另送一个关键帧。
 */
async function playLongGroup({ url, types, units, integrated, ticks }: Trial) {
  const worker = new Worker(url, { type: 'module' });
  const channel = new MessageChannel();
  const stop = new MessageChannel();
  let stopPortSent = false;
  let failure = '';
  let ready = 0;
  let packets = 0;
  let dark = 0;
  let bright = 0;
  let invalid = 0;
  let stopped: boolean | null = null;
  let firstBrightInput = 0;
  let pictures = 0;
  let submitted = 0;

  /** 按原固定头发送独占缓冲。接收时刻和媒体时标分离，不能把两种时间的差值当成排队长度。 */
  function send(unit: number[], timestamp: number, last: boolean) {
    const bytes = new Uint8Array(12 + unit.length);
    const header = new DataView(bytes.buffer);
    bytes.set([128, 104 | (last ? 128 : 0)]);
    header.setUint16(2, ++packets);
    header.setUint32(4, timestamp);
    header.setUint32(8, 520099);
    bytes.set(unit, 12);
    const receivedAtMs = performance.timeOrigin + performance.now();
    channel.port2.postMessage({ type: types.RECV_RTP_DATA, data: bytes.buffer, receivedAtMs }, [bytes.buffer]);
  }

  /** 响应超时、解码失败和正常退场分开判定，防止浏览器的 terminate 被当成 SDK 停止确认。 */
  async function waitUntil(done: () => boolean, timeoutMs: number) {
    const end = performance.now() + timeoutMs;
    while (!done()) {
      if (failure || performance.now() >= end) throw new Error(failure || '等待 H.265 解码线程响应超时');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  worker.onerror = (event) => {
    failure = event.message || 'H.265 线程异常退出';
  };
  channel.port2.onmessage = ({ data }) => {
    if (data.type === types.DECODE_WORKER_INIT_WASM_OVER) ready++;
  };
  stop.port1.onmessage = ({ data }) => {
    stopped = data === true;
  };
  worker.onmessage = ({ data }) => {
    if (data.type === types.DECODER_RECOVERY_EXHAUSTED || data.type === types.REQUEST_WASM_FALLBACK)
      failure = 'H.265 软解过程中意外切档或退出';
    if (data.type !== types.YUV_DATA) return;
    pictures++;
    const pixels = new Uint8Array(data.data.buffer, data.data.byteOffset, data.data.byteLength);
    const luma = pixels[0];
    // 检查输出大小、次序以及亮度两端。第 513 张是浅灰，须等第 514 张到达才能输出，此后不能回到深灰。
    if (
      data.seq !== pictures ||
      data.width !== 160 ||
      data.height !== 96 ||
      data.size !== pixels.length ||
      pixels.length !== (160 * 96 * 3) / 2 ||
      luma !== pixels[160 * 96 - 1]
    )
      invalid++;
    if (luma === 40 && !bright) dark++;
    else if (luma === 180 && submitted >= 514) {
      if (!bright) firstBrightInput = submitted;
      bright++;
    } else invalid++;
    worker.postMessage({ type: types.YUV_DATA_ACK, seq: data.seq });
  };
  try {
    worker.postMessage({ type: types.INIT_MESSAGE_CHANNEL, port: channel.port1 }, [channel.port1]);
    worker.postMessage({
      type: types.INIT_WORKER_VIDEO_DECODER,
      cid: 941,
      debug: false,
      mspPlayConfig: { decodeMode: 0, videoPtType: 104, systemType: 0, useWebcodecs: false },
    });
    await waitUntil(() => ready > 0, 15000);
    const began = performance.now();
    let maxOffsetMs = 0;
    const periodMs = 40;
    for (const [frame, unit] of units.slice(3).entries()) {
      if (failure) throw new Error(failure);
      // 不能逐轮简单等待 40 ms。定时器误差会逐帧相加，20 秒后足以跨过旧逻辑的 1.5 秒追赶阈值。
      // 以同一单调时钟原点校正后续目标。错过完整一帧时放弃样本，不集中补发掩盖发送端停顿。
      const offset = Math.abs(performance.now() - began - frame * periodMs);
      if (offset >= periodMs) throw new Error('H.265 合成源错过完整周期，不能用于时标对照');
      maxOffsetMs = Math.max(maxOffsetMs, offset);
      submitted++;
      const timestamp = 90000 + frame * ticks;
      // VPS、SPS、PPS 和 IDR 属于同一时标，只有最后一包标记帧尾。其后的预测画面都只有一个单元。
      if (!frame) {
        for (const parameter of units.slice(0, 3)) send(parameter, timestamp, false);
      }
      send(unit, timestamp, true);
      const waitMs = began + submitted * periodMs - performance.now();
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, waitMs)));
    }
    const elapsedMs = Math.round(performance.now() - began);
    // 原件长组会停止出图，两组同样留出解码收尾时间，不等待原件本就无法达到的亮度变化。
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (integrated) {
      worker.postMessage({ type: types.CMD_STOP }, [stop.port2]);
      stopPortSent = true;
      await waitUntil(() => stopped !== null, 3000);
    } else {
      // 原件没有私有停止回执。保留 null，宿主结束线程不能证明其内部资源都已提前回收。
      worker.postMessage({ type: types.CMD_STOP });
    }
    if (failure) throw new Error(failure);
    return {
      ticks,
      submitted,
      packets,
      elapsedMs,
      maxOffsetMs,
      ready,
      pictures,
      dark,
      bright,
      firstBrightInput,
      invalid,
      stopped,
    };
  } finally {
    channel.port2.close();
    stop.port1.close();
    if (!stopPortSent) stop.port2.close();
    worker.terminate();
  }
}

// 单次约 22 秒，仅在独立专项中启用。原件和组合版分开记录，不能把其它候选误当作原件对照。
if (process.env.ICP_HEVC_LONG_GOP === '1') {
  for (const ticks of [3600, 3000] as const) {
    test(
      '@media-sdk H.265 长关键帧间隔检查第 500 张之后的灰度变化，步进 ' + ticks,
      async ({ page, baseURL, browser, browserName }) => {
        test.setTimeout(60000);
        const integrated = process.env.ICP_TEST_INTEGRATED === '1';
        const files = JSON.parse(process.env.ICP_TEST_FILES ?? '{}') as Record<string, string>;
        expect(Object.keys(files)).toHaveLength(37);
        expect(files[decoderPath]).toBeTruthy();
        expect(files[decoderPath] === targets.get(decoderPath)?.sha256).toBe(!integrated);
        const host = new URL('sdk/multi/long-gop.html', baseURL!);
        await page
          .context()
          .route('**/*', (route) =>
            new URL(route.request().url()).origin === host.origin ? route.continue() : route.abort(),
          );
        await page.context().routeWebSocket('**/*', (socket) => socket.close());
        await page.route(host.href, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
        await page.goto(host.href);
        const url = new URL(decoderPath, baseURL!).href;
        const result = await page.evaluate(playLongGroup, {
          url,
          types: mediaMessages.DATA_TYPE,
          units: loadGrayUnits(),
          integrated,
          ticks,
        });
        await expect.poll(() => page.workers().length).toBe(0);
        console.log('H.265 长组', result);
        expect(result).toMatchObject({
          submitted: 536,
          packets: 539,
          ready: 1,
          invalid: 0,
          stopped: integrated ? true : null,
        });
        expect(result.pictures).toBe(result.dark + result.bright);
        // 536 张只具备 535 次换时标机会。禁止重复交付、提前冲刷尾帧或用错这组灰阶的切换位置。
        expect(result.pictures).toBeLessThanOrEqual(535);
        expect(result.dark).toBeLessThanOrEqual(512);
        expect(result.bright).toBeLessThanOrEqual(23);
        // 限流时 130 在途可能使少数帧只在 Worker 内解码。以真正出现第二种亮度判定长组是否走完。
        expect(result.maxOffsetMs).toBeLessThan(40);
        if (integrated) {
          expect(result.dark).toBeGreaterThan(450);
          expect(result.pictures).toBeGreaterThan(500);
          expect(result.bright).toBeGreaterThan(0);
          expect(result.firstBrightInput).toBeGreaterThanOrEqual(514);
        } else {
          // 原件对照也必须解出足够多的深灰画面，不能把解码器根本没启动误认成复现。
          // 步进 3000 时每张相差约 6.67 ms，约第 225 张就能累计到旧墙钟判断使用的 1.5 秒。
          if (ticks === 3600) expect(result.dark).toBeGreaterThan(450);
          else {
            expect(result.dark).toBeGreaterThan(180);
            expect(result.dark).toBeLessThan(450);
          }
          expect(result.pictures).toBeLessThanOrEqual(500);
          expect(result.bright).toBe(0);
        }
        mkdirSync('dist/reports', { recursive: true });
        const sample = (ticks === 3600 ? 'hevc-long-' : 'hevc-drift-') + (integrated ? 'integrated-' : 'original-');
        const name = 'dist/reports/' + sample + browserName + '.json';
        const report = { at: new Date().toISOString(), version: browser.version(), files, clipHash, ...result };
        writeFileSync(name, JSON.stringify(report, null, 2) + '\n');
      },
    );
  }
}
