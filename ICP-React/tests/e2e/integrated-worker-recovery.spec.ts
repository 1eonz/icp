/**
 * 第一阶段的历史摄像头入口。宿主只初始化一次真实媒体线程和摄像头，之后向同一线程注入故障。
 * 不依赖真实设备、不改写工作线程源码。117 送 I420，116 送由该编码器生成的 H.264，
 * 从 111 回送 RTP 并检查 112，验证自愈后编码、封装、解码和最终停机仍能一起工作。
 */
import { expect, test } from '@playwright/test';
import { mediaMessages } from '../../src/sdk/protocol/media-messages';

type Types = typeof mediaMessages.DATA_TYPE;

/** 在测试页面持有原端口。每次重新收到 11 都必须来自同一只 Worker，不从页面重发摄像头配置。 */
function connectLoopback({ path, types }: { path: string; types: Types }) {
  const worker = new Worker(path, { type: 'module' });
  const pipe = new MessageChannel();
  const width = 320;
  const height = 180;
  const ssrcVideo = 541883;
  const info = {
    ready: 0,
    packets: 0,
    markers: 0,
    pictures: 0,
    invalid: 0,
    stopped: false,
    tiers: [] as { cid: number; tier: number; pictures: number }[],
  };
  // 灰色静止图的一张关键帧足够小，能直接重组单个 NAL。测试只在页面内暂存首帧，不带到报告中。
  const first: number[] = [];
  const yuv = new Uint8Array((width * height * 3) / 2).fill(128);
  yuv.fill(185, 0, width * height);
  pipe.port2.onmessage = ({ data }) => {
    if (data.type === types.DECODE_WORKER_INIT_WASM_OVER) info.ready++;
  };
  worker.onmessage = ({ data }) => {
    // 档位与画面由同一消息通道送达。初次探测超时应当原位转 WASM，无需向页面请求替换线程。
    if (data.type === types.DECODE_TIER_CHANGED) {
      info.tiers.push({ cid: data.cid, tier: data.tier, pictures: info.pictures });
      return;
    }
    if (data.type === types.REQUEST_WASM_FALLBACK || data.type === types.DECODER_RECOVERY_EXHAUSTED) info.invalid++;
    if (data.type === types.YUV_DATA) {
      const pixels = new Uint8Array(data.data);
      if (data.width !== width || data.height !== height || pixels.length !== yuv.length || pixels[0]! < 150)
        info.invalid++;
      info.pictures++;
      worker.postMessage({ type: types.YUV_DATA_ACK, seq: data.seq });
      return;
    }
    if (data.type !== types.SEND_RTP_DATA) return;
    const bytes: Uint8Array = data.start;
    if (
      bytes.length !== data.size ||
      bytes.length <= 12 ||
      bytes[0] !== 128 ||
      (bytes[1]! & 127) !== 102 ||
      new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(8) !== ssrcVideo
    ) {
      info.invalid++;
      return;
    }
    info.packets++;
    if (!info.markers) {
      // 只重用完整单元。若源帧增大到必须分片，立即报告夹具不再适用，避免错误拼接后误判 SDK。
      const unit = bytes[12]! & 31;
      if (unit >= 24) info.invalid++;
      else first.push(0, 0, 0, 1, ...bytes.subarray(12));
    }
    if (bytes[1]! & 128) info.markers++;
    pipe.port2.postMessage({ type: types.RECV_RTP_DATA, data: bytes.buffer }, [bytes.buffer]);
  };
  return {
    info,
    /** 先让浏览器完成 Worker 脚本加载，便于只在测试线程中控制能力查询。每路仅发一次 1 和 2。 */
    start(useWebcodecs: boolean) {
      worker.postMessage({ type: types.INIT_MESSAGE_CHANNEL, port: pipe.port1 }, [pipe.port1]);
      worker.postMessage({
        type: types.INIT_WORKER_VIDEO_DECODER,
        cid: 932,
        debug: false,
        mspPlayConfig: { decodeMode: useWebcodecs ? 1 : 0, videoPtType: 102, systemType: 0, useWebcodecs },
      });
      worker.postMessage({
        type: types.INIT_CAMERA_VIDEO_ENCODER,
        frameWidth: width,
        frameHeight: height,
        encodeFrameRate: 25,
      });
    },
    /** 两种输入使用相同的 SSRC，均须产生能被真实下行解码器消费的完整帧。 */
    async send(encoded: boolean) {
      const type = encoded ? types.CAMERA_H264_DATA : types.CAMERA_YUV_DATA;
      // 接收端会等待下一个时间戳确认帧边界。用 25 帧/秒的连续输入覆盖起播缓存和 130 确认往返。
      const data = encoded ? new Uint8Array(first) : yuv;
      for (let i = 0; i < 6; i++) {
        worker.postMessage({ type, data, ssrcVideo });
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
    },
    /** 私有端口只确认此次停止。所有端口均由测试文档在最后归还。 */
    stop() {
      const end = new MessageChannel();
      end.port1.onmessage = ({ data }) => {
        info.stopped = data === true;
        end.port1.close();
      };
      worker.postMessage({ type: types.CMD_STOP }, [end.port2]);
    },
    release() {
      pipe.port2.close();
      worker.terminate();
    },
  };
}

if (process.env.ICP_TEST_INTEGRATED === '1') {
  test('@media-bridge 摄像头 116 和 117 自愈后恢复实际 RTP 上行与解码回环', async ({ page, baseURL }) => {
    test.setTimeout(60000);
    await page.goto(baseURL!);
    const path = new URL('sdk/multi/js/worker/video.play.worker.js', baseURL).href;
    const created = page.waitForEvent('worker', (worker) => worker.url() === path);
    const owner = await page.evaluateHandle(connectLoopback, { path, types: mediaMessages.DATA_TYPE });
    const worker = await created;
    const state = () => owner.evaluate((item) => item.info);
    try {
      await owner.evaluate((item) => item.start(false));
      for (let generation = 1; generation <= 4; generation++) {
        if (generation > 1) {
          await worker.evaluate(() => self.dispatchEvent(new ErrorEvent('error', { message: '摄像头回环自愈' })));
        }
        await expect.poll(state, { timeout: 10000 }).toMatchObject({ ready: generation, invalid: 0 });
        for (const encoded of [false, true]) {
          const before = await state();
          await owner.evaluate((item, compressed) => item.send(compressed), encoded);
          await expect.poll(state).toMatchObject({ markers: before.markers + 6, invalid: 0 });
          await expect.poll(async () => (await state()).pictures).toBeGreaterThanOrEqual(before.pictures + 3);
        }
      }
      await owner.evaluate((item) => item.stop());
      await expect.poll(state).toMatchObject({ ready: 4, markers: 48, stopped: true, invalid: 0 });
    } finally {
      await owner.evaluate((item) => item.release());
      await owner.dispose();
    }
    await expect.poll(() => page.workers().length).toBe(0);
  });

  /**
   * 原生能力查询长时间无结果时，解码器仍须使用原收包端口。只拦截这只线程的一次浏览器查询，
   * 真实 WASM 负责摄像头编码、RTP 解复用和软件解码。第一批出画后再放行迟到的支持结果。
   */
  test('@media-bridge 原生解码探测超时后原线程转 WASM，迟到支持不打断画面', async ({ page, baseURL }) => {
    test.setTimeout(45000);
    await page.goto(baseURL!);
    const path = new URL('sdk/multi/js/worker/video.play.worker.js', baseURL).href;
    const created = page.waitForEvent('worker', (worker) => worker.url() === path);
    const owner = await page.evaluateHandle(connectLoopback, { path, types: mediaMessages.DATA_TYPE });
    const worker = await created;
    const state = () => owner.evaluate((item) => item.info);
    try {
      const probe = await worker.evaluateHandle(() => {
        let started = 0;
        let count = 0;
        let release: () => void;
        const pending = new Promise<{ supported: boolean }>((resolve) => {
          release = () => resolve({ supported: true });
        });
        // 只盖住本轮能力探测，保留浏览器原来的构造器和解码行为，线程终止时一同销毁。
        Object.defineProperty(VideoDecoder, 'isConfigSupported', {
          configurable: true,
          value() {
            started = performance.now();
            count++;
            return pending;
          },
        });
        return () => {
          release();
          return { count, elapsedMs: performance.now() - started };
        };
      });
      await owner.evaluate((item) => item.start(true));
      const tiers = [{ cid: 932, tier: 2, pictures: 0 }];
      await expect.poll(state, { timeout: 12000 }).toMatchObject({ ready: 1, tiers, invalid: 0 });
      await owner.evaluate((item) => item.send(false));
      await expect.poll(async () => (await state()).pictures).toBeGreaterThanOrEqual(3);
      const before = await state();
      const timing = await probe.evaluate((finish) => finish());
      await probe.dispose();
      expect(timing.count).toBe(1);
      expect(timing.elapsedMs).toBeGreaterThanOrEqual(3000);
      await owner.evaluate((item) => item.send(true));
      await expect.poll(async () => (await state()).pictures).toBeGreaterThanOrEqual(before.pictures + 3);
      await owner.evaluate((item) => item.stop());
      await expect.poll(state).toMatchObject({ ready: 1, tiers, markers: 12, stopped: true, invalid: 0 });
    } finally {
      await owner.evaluate((item) => item.release());
      await owner.dispose();
    }
    await expect.poll(() => page.workers().length).toBe(0);
  });
}
