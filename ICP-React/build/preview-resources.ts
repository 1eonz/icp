/**
 * 独立回放与合成显示共用的准备线程。参照 build/sdk-display.ts，在启动浏览器之前完成组合核验并释放构建器。
 * 此线程只接收用途，不读取录制，也不向浏览器发送路径参数或磁盘上的未验证文件。
 */
import { once } from 'node:events';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { sha256 } from './runtime.ts';

type Purpose = 'recording' | 'player';
type Resource = { name: string; bytes: Uint8Array<ArrayBuffer>; hash: string };

/** 原 37 件整套核对。合成绘制只取播放器，录制页的本地套接字、脚本与计量也在此隔离装配。 */
async function prepare(purpose: Purpose) {
  const { verifiedSdkSnapshot } = await import('./sdk-runtime.ts');
  const { playerPath } = await import('./player-candidate.ts');
  const sdk = await verifiedSdkSnapshot({ integrated: true });
  const player = sdk.resources.get(playerPath);
  if (!player || sdk.resources.size !== 37) throw new Error('回放测试缺少完整的 SDK');
  const files =
    purpose === 'player'
      ? new Map([[playerPath, player]])
      : await (await import('./recording-preview.ts')).recordingPreview(sdk);
  // 专属副本只包含该文件的有效范围。Node 的小 Buffer 可能共用一整块外部存储，不能直接转移。
  const items = Array.from(files, ([name, file]) => ({ name, bytes: new Uint8Array(file), hash: sha256(file) }));
  parentPort!.postMessage(
    items,
    items.map((item) => item.bytes.buffer),
  );
}

/** 等到临时线程正常退出后再交付。重算传输内容的摘要，不允许缺件、重名或截断的缓冲进入对照。 */
export async function previewResources(purpose: Purpose) {
  const worker = new Worker(new URL(import.meta.url), { workerData: purpose });
  let result: Resource[] | undefined;
  worker.once('message', (items: Resource[]) => {
    result = items;
  });
  const [code] = await once(worker, 'exit');
  if (code !== 0 || !result?.length) throw new Error('回放测试准备线程未正常交付');
  const files = new Map<string, Buffer>();
  for (const { name, bytes, hash } of result) {
    const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (files.has(name) || sha256(file) !== hash) throw new Error('回放测试资源传输不一致');
    files.set(name, file);
  }
  return files;
}

if (!isMainThread && (workerData === 'player' || workerData === 'recording')) await prepare(workerData);
