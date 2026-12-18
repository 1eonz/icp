/**
 * 直接运行锁定的解码 Worker 与 WASM，用合成 PCMU RTP 包观察 PCM 回调第三字段。
 * 此探针只用于静态源码映射不一致时确认本地二进制行为，不创建 AudioContext、不连真实网络或设备。
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

interface AudioProbeWindow extends Window {
  __audioWorkerProbe?: Promise<{ cid: number; audio: Array<{ pts: number; size: number }> }>;
}

/** 记录加载文件摘要，避免将探针结论误套到其他 SDK 或 WASM 组合。 */
function sha256(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/**
 * 页面内创建独立解码 Worker，用消息端口完成 WASM 初始化后送入 PCMU 包。
 * 收到首个 PCM 回调或超时后都关闭端口并终止 Worker，避免探针污染后续测试资源统计。
 */
function installAudioWorkerProbe(page: Page, workerUrl: string, cid: number) {
  return page.evaluate(
    ({ workerScriptUrl, streamId }) => {
      const probeWindow = window as AudioProbeWindow;
      probeWindow.__audioWorkerProbe = new Promise((resolve, reject) => {
        const decoderWorker = new Worker(workerScriptUrl, { type: 'module' });
        const decoderChannel = new MessageChannel();
        let isInitialized = false;
        let timeoutId = 0;

        const finish = (result?: { cid: number; audio: Array<{ pts: number; size: number }> }, error?: Error) => {
          if (timeoutId) window.clearTimeout(timeoutId);
          decoderWorker.terminate();
          decoderChannel.port1.close();
          decoderChannel.port2.close();
          if (error) reject(error);
          else resolve(result!);
        };

        decoderWorker.addEventListener('error', (event) => {
          const failure = event as ErrorEvent;
          const details = [
            failure.message,
            failure.filename,
            `line=${failure.lineno}, column=${failure.colno}`,
            String((failure.error as Error | undefined)?.message || failure.error || ''),
            (failure.error as Error | undefined)?.stack || '',
          ]
            .filter(Boolean)
            .join('\n');
          finish(undefined, new Error(details || '解码 Worker 初始化失败'));
        });
        decoderWorker.addEventListener('message', (event: MessageEvent) => {
          if (event.data?.type === 114) {
            finish({
              cid: streamId,
              audio: [{ pts: Number(event.data.pts), size: Number(event.data.size) }],
            });
          }
        });
        decoderChannel.port2.addEventListener('message', (event: MessageEvent) => {
          if (event.data?.type === 11 && !isInitialized) {
            isInitialized = true;
            for (let packetIndex = 0; packetIndex < 5; packetIndex++) {
              const rtpPacket = new Uint8Array(12 + 160);
              const packetView = new DataView(rtpPacket.buffer);
              rtpPacket[0] = 0x80;
              rtpPacket[1] = 0; // 合成 PCMU 负载类型，数据只在本地 Worker 中解码。
              packetView.setUint16(2, packetIndex + 1, false);
              packetView.setUint32(4, 0x01020304 + packetIndex * 160, false);
              packetView.setUint32(8, 0x11223344, false);
              rtpPacket.fill(0xff, 12); // μ-law 静音样本，避免合成语音内容。
              decoderChannel.port2.postMessage({ type: 110, data: rtpPacket.buffer }, [rtpPacket.buffer]);
            }
          }
        });
        decoderChannel.port2.start();
        decoderWorker.postMessage({ type: 3, port: decoderChannel.port1 }, [decoderChannel.port1]);
        decoderWorker.postMessage({
          type: 1,
          cid: streamId,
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
        timeoutId = window.setTimeout(() => finish(undefined, new Error('等待合成 PCM 回调超时')), 25_000);
      });
      return probeWindow.__audioWorkerProbe;
    },
    { workerScriptUrl: workerUrl, streamId: cid },
  );
}

test('@media 音频 Worker 第三回调字段使用锁定 WASM 探测', async ({ page, browserName, baseURL }) => {
  test.setTimeout(90_000);
  const localOrigin = new URL(baseURL!).origin;
  await page.context().route('**/*', (route) => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin === localOrigin || ['blob:', 'data:'].includes(requestUrl.protocol)) return route.continue();
    return route.abort();
  });
  await page.goto(baseURL!);

  const streamId = 0x6a55cafe;
  // 旧页面从 sdk/multi/ 下按相对路径加载 Worker，仿真须保留相同目录层级才能命中对应 WASM 副本。
  const workerUrl = new URL('sdk/multi/js/worker/video.play.worker.js', baseURL!).toString();
  const workerMessages: string[] = [];
  // 只保存最近的短诊断，避免失败时将内联 WASM 的超长路径带进测试报告。
  page.on('console', (message) => {
    if (workerMessages.length >= 12) workerMessages.shift();
    workerMessages.push(`${message.type()}: ${message.text().slice(0, 240)}`);
  });
  let result: Awaited<ReturnType<typeof installAudioWorkerProbe>>;
  try {
    result = await installAudioWorkerProbe(page, workerUrl, streamId);
  } catch (error) {
    throw new Error([String(error), ...workerMessages].join('\n'), { cause: error });
  }
  await expect.poll(() => page.workers().length).toBe(0);
  const expectedPacketTimestamp = 0x01020304;
  const report = {
    browser: browserName,
    streamId,
    callbackValue: result.audio[0]!.pts,
    pcmBytes: result.audio[0]!.size,
    equalsStreamId: result.audio[0]!.pts === streamId,
    equalsFirstRtpTimestamp: result.audio[0]!.pts === expectedPacketTimestamp,
    files: {
      worker: sha256('vendor/sdk/js/worker/video.play.worker.js'),
      wasmGlue: sha256('vendor/sdk/js/worker/wasm/sdk.js'),
      wasmBinary: sha256('vendor/sdk/js/worker/wasm/sdk.wasm'),
    },
  };
  writeFileSync(`dist/reports/audio-worker-probe-${browserName}.json`, JSON.stringify(report, null, 2) + '\n');

  expect(result.audio).toHaveLength(1);
  expect(result.audio[0]!.pts).toBe(streamId);
  expect(result.audio[0]!.size).toBe(320);
  expect(result.audio[0]!.pts).not.toBe(expectedPacketTimestamp);
});
