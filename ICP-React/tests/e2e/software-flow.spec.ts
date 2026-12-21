/**
 * 在经独立清单核对的解码脚本末尾追加测试入口，直接调用软件档复制器。
 * 只在本机测试响应生效，不在 SDK 新增调试对象。保留原模块导入、浏览器 copyTo、112 和 130。
 */
import { expect, test } from '@playwright/test';
import { sha256, targets } from '../../build/runtime';

const path = 'sdk/multi/js/worker/video.play.worker.js';
const hashes = JSON.parse(process.env.ICP_TEST_FILES ?? '{}') as Record<string, string>;
const integrated = process.env.ICP_TEST_INTEGRATED === '1';

// 同一任务内的第二次 copy 一定发生在第一次异步返回之前。输出只有第一帧，下一任务可再次输出。
// 检查实际转移后缓冲分离，下一帧仍从新分配的独占字节生成，避免上一代复用已经失效的视图。
const exercise = `
const send = self.postMessage.bind(self);
let detached = 0;
self.postMessage = (message, transfers) => {
  send(message, transfers);
  if (message.type === 112 && message.data.byteLength === 0) detached++;
};
const oldHandler = self.onmessage;
self.onmessage = async function (event) {
  if (event.data.type === 130) {
    await oldHandler.call(this, event);
    send({ ack: event.data.seq, active: g_yuvInFlight, skipped: g_yuvDropCount, detached });
    return;
  }
  const bytes = new Uint8Array(1920 * 1080 * 3 / 2);
  bytes.fill(128);
  bytes[0] = event.data.mark;
  const frame = new VideoFrame(bytes, {format:'I420', codedWidth:1920, codedHeight:1080, timestamp:event.data.mark});
  try {
    const done = icpSoftwareFrame.copy(frame);
    for (let i = 0; i < 15; i++) void icpSoftwareFrame.copy(frame);
    await done;
  } finally {
    frame.close();
  }
};`;

// 源码组合的软解 VideoFrame 直接经 115 转移。112 由 WASM 产生，使用独立的有符号堆模拟器覆盖实际输出函数。
// 先交付一次 130 协商，前一个序号不能放行当前在途帧；同一任务内另外 15 次输入不应再复制。
const integratedExercise = `
const send = self.postMessage.bind(self);
let detached = 0;
self.postMessage = (message, transfers) => {
  send(message, transfers);
  if (message.type === 112 && message.data.byteLength === 0) detached++;
};
const originalMessage = self.onmessage;
self.onmessage = async function(event) {
  if (event.data.type === 130) {
    await originalMessage.call(this, event);
    send({ack:event.data.seq, active:g_yuvInFlight, skipped:g_yuvDropCount, detached});
    return;
  }
  const bytes = 1920 * 1080 * 3 / 2;
  wasmInstance = {HEAP8:new Int8Array(bytes + 8)};
  wasmInstance.HEAP8[8] = event.data.mark;
  await originalMessage.call(this, {data:{type:130,seq:0}});
  handleYUVData(8, bytes, event.data.mark, 1920, 1080, 0);
  await originalMessage.call(this, {data:{type:130,seq:0}});
  for (let i = 0; i < 15; i++) handleYUVData(8, bytes, 0, 1920, 1080, 0);
  if (wasmInstance.HEAP8.byteLength !== bytes + 8) throw new Error('错误转移了 WASM 堆');
};`;

if (hashes[path] && hashes[path] !== targets.get(path)?.sha256)
  test('@media-sdk 软件档仅复制一个在途副本，原 130 解除限制且字节完整', async ({ page, baseURL }) => {
    const url = new URL(path, baseURL!).href;
    // Worker 自身的依赖也必须从独立 SDK 读取，不允许向站外发起请求或建立真实媒体连接。
    const origin = new URL(url).origin;
    await page
      .context()
      .route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
    await page.context().routeWebSocket('**/*', (socket) => socket.close());
    await page.route('**/sdk/multi/frames.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
    );
    await page.route(url, async (route) => {
      const response = await route.fetch({ maxRedirects: 0 });
      const data = await response.body();
      expect(sha256(data)).toBe(hashes[path]);
      const probe = integrated ? integratedExercise : exercise;
      await route.fulfill({ contentType: 'text/javascript', body: Buffer.concat([data, Buffer.from(probe)]) });
    });
    await page.goto('sdk/multi/frames.html');
    const result = await page.evaluate(async (url) => {
      const worker = new Worker(url, { type: 'module' });
      try {
        return await new Promise<object[]>((resolve, reject) => {
          const rows: object[] = [];
          const timer = setTimeout(() => reject(new Error('等待软件帧超时')), 12000);
          worker.onerror = (event) => reject(new Error(event.message));
          worker.onmessage = ({ data }) => {
            if (data.type === 112) {
              rows.push({ seq: data.seq, pts: data.pts, mark: data.data[0], bytes: data.data.byteLength });
              worker.postMessage({ type: 130, seq: data.seq });
            } else if (data.ack) {
              rows.push(data);
              if (data.ack === 1) worker.postMessage({ mark: 71 });
              else {
                clearTimeout(timer);
                resolve(rows);
              }
            }
          };
          worker.postMessage({ mark: 42 });
        });
      } finally {
        worker.terminate();
      }
    }, url);
    expect(result).toEqual([
      { seq: 1, pts: 42, mark: 42, bytes: 3110400 },
      { ack: 1, active: false, skipped: 15, detached: 1 },
      { seq: 2, pts: 71, mark: 71, bytes: 3110400 },
      { ack: 2, active: false, skipped: 30, detached: 2 },
    ]);
    await expect.poll(() => page.workers().length).toBe(0);
  });
