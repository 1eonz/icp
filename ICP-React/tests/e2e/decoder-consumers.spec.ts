/**
 * 直接从组合站点加载实际的解码 Worker，与普通组合逐项核对两种 114 形态。
 * 主线程的播放与旁听各保留同一包的只读视图。等后续包覆盖 WASM 工作区且线程退出后再逐字节复核。
 */
import { expect, test } from '@playwright/test';
import { mediaMessages } from '../../src/sdk/protocol/media-messages';

type MessageTypes = typeof mediaMessages.DATA_TYPE;
type Output = { type: number; start: Uint8Array; size: number; pts: number; cid?: number; format?: string };
type Scope = typeof globalThis & { observed: { count: number; listed: number; detached: number } };
type ConsumerPage = Window & { decoder: Worker };

/** 只看发送前列表和返回后长度。直接把原参数交回浏览器，不由探针添加列表或复制字节。 */
function watchDecoder(type: number) {
  const scope = globalThis as Scope;
  const stats = { count: 0, listed: 0, detached: 0 };
  scope.observed = stats;
  scope.postMessage = new Proxy(scope.postMessage, {
    apply(method, receiver, args) {
      if (args[0]?.type !== type) return Reflect.apply(method, receiver, args);
      const buffer = args[0].start.buffer;
      if (args.length === 2 && args[1]?.length === 1 && args[1][0] === buffer) stats.listed++;
      const result = Reflect.apply(method, receiver, args);
      stats.count++;
      if (!buffer.byteLength) stats.detached++;
      return result;
    },
  });
}

/** 每个条件各用一只解码器，等当前通道的 11 后再送 32 包交替 PCMA，避免启动和缓冲所有权相互影响。 */
async function playBatch({ types, dataType }: { types: MessageTypes; dataType: string | null }) {
  const { decoder } = window as unknown as ConsumerPage;
  const cid = 901;
  const pipe = new MessageChannel();
  const count = 32;
  const playback: Output[] = [];
  const other: Uint8Array[] = [];
  let failure = false;
  decoder.onerror = () => {
    failure = true;
  };
  decoder.addEventListener('message', ({ data }) => {
    if (data.type === types.AUDIO_DATA) playback.push(data);
  });
  decoder.onmessage = ({ data }) => {
    if (data.type === types.AUDIO_DATA) other.push(data.start);
  };
  pipe.port2.onmessage = ({ data }) => {
    if (data.type !== types.DECODE_WORKER_INIT_WASM_OVER) return;
    for (let n = 0; n < count; n++) {
      const packet = new Uint8Array(172);
      const view = new DataView(packet.buffer);
      packet.set([128, 8]);
      view.setUint16(2, n + 1);
      view.setUint32(4, 10000 + n * 160);
      view.setUint32(8, 123456);
      packet.fill(n % 2 ? 0x55 : 0xd5, 12);
      pipe.port2.postMessage({ type: types.RECV_RTP_DATA, data: packet.buffer }, [packet.buffer]);
    }
  };
  try {
    decoder.postMessage({ type: types.INIT_MESSAGE_CHANNEL, port: pipe.port1 }, [pipe.port1]);
    if (dataType !== null) decoder.postMessage({ type: types.PROVIDE_MEDIA_DATA_REQUEST, cid, switch: '1', dataType });
    decoder.postMessage({
      type: types.INIT_WORKER_VIDEO_DECODER,
      cid,
      debug: false,
      mspPlayConfig: {
        decodeMode: 1,
        videoPtType: 102,
        systemType: 0,
        canvasWidth: 640,
        canvasHeight: 360,
        useWebcodecs: false,
      },
    });
    const deadline = performance.now() + 20000;
    while (playback.length < count || other.length < count) {
      if (failure || performance.now() > deadline) throw new Error('实际候选 114 输出不完整');
      await new Promise((done) => setTimeout(done, 10));
    }
  } finally {
    pipe.port2.close();
  }
  // 将核验留在同一个文档，确保原 Worker 被销毁后页面依然持有完整的数据。只导出计数和字段名。
  return () => {
    let invalid = 0;
    const fields = new Set<string>();
    const buffers = new Set<ArrayBufferLike>();
    for (const [index, packet] of playback.entries()) {
      fields.add(Object.keys(packet).sort().join(','));
      const view = packet.start;
      if (view !== other[index] || !(view instanceof Uint8Array) || packet.size !== 320 || packet.pts !== cid)
        invalid++;
      if ((dataType === '0' || dataType === '2') && (packet.cid !== cid || packet.format !== 'PCM')) invalid++;
      if (view.byteOffset || view.byteLength !== 320 || view.buffer.byteLength !== 320) invalid++;
      buffers.add(view.buffer);
      const samples = new DataView(view.buffer);
      for (let i = 0; i < 320; i += 2) if (samples.getInt16(i, true) !== (index % 2 ? -8 : 8)) invalid++;
    }
    return { fields: [...fields], buffers: buffers.size, playback: playback.length, other: other.length, invalid };
  };
}

test('@media-bridge 两种 114 在解码器退出后仍能由多个消费者读取', async ({ page, baseURL }) => {
  test.setTimeout(120000);
  const url = new URL('sdk/multi/js/worker/video.play.worker.js', baseURL!);
  const types = mediaMessages.DATA_TYPE;
  const transfer = process.env.ICP_TEST_TRANSFER === '1';
  await page.goto(baseURL!);
  for (const dataType of [null, '0', '1', '2']) {
    const created = page.waitForEvent('worker');
    await page.evaluate((path) => {
      (window as unknown as ConsumerPage).decoder = new Worker(path, { type: 'module' });
    }, url.href);
    const worker = await created;
    expect(worker.url()).toBe(url.href);
    try {
      await worker.evaluate(watchDecoder, types.AUDIO_DATA);
      const check = await page.evaluateHandle(playBatch, { types, dataType });
      try {
        const observed = await worker.evaluate(() => (globalThis as Scope).observed);
        expect(observed).toEqual({ count: 32, listed: transfer ? 32 : 0, detached: transfer ? 32 : 0 });
        await page.evaluate(() => (window as unknown as ConsumerPage).decoder.terminate());
        await expect.poll(() => page.workers().length).toBe(0);
        const withFormat = dataType === '0' || dataType === '2';
        expect(await check.evaluate((verify) => verify())).toEqual({
          fields: [withFormat ? 'cid,format,pts,size,start,type' : 'pts,size,start,type'],
          playback: 32,
          other: 32,
          buffers: 32,
          invalid: 0,
        });
      } finally {
        await check.dispose();
      }
    } finally {
      await page.evaluate(() => (window as unknown as ConsumerPage).decoder.terminate());
    }
  }
});
