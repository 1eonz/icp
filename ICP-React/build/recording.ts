/** 本地录制核验。目录来自显式命令行，仅读普通索引和包文件，不跟随链接，不拼接索引中的路径。 */
import { openAsBlob } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { readRecording, RecordingError } from '../src/runtime/mock/recording/format.ts';

/** 文件顺序由真实目录提供。只返回本机只读句柄，不从索引生成外部路径。 */
export async function recordingFiles(directory: string) {
  // 用户显式选择本机目录。先排除共享路径和目录链接，避免原本只读的离线检查隐式访问远端。
  const root = resolve(directory);
  if (!directory.trim() || root.startsWith('\\\\') || root.startsWith('//') || !(await lstat(root)).isDirectory())
    throw new RecordingError('请指定本机普通录制目录');
  const files = [];
  for (const item of await readdir(root, { withFileTypes: true })) {
    if (item.name !== 'index.json' && !/^rtp_.*\.bin$/i.test(item.name)) continue;
    if (!item.isFile() || files.length >= 17) throw new RecordingError('只允许一个索引和最多 16 个普通录制文件');
    const file = await openAsBlob(join(root, item.name));
    files.push({ name: item.name, size: file.size, arrayBuffer: () => file.arrayBuffer() });
  }
  return files;
}

/** 顺序扫描并返回可入库的纯数字统计。命令行不创建任何副本或输出现场文件名。 */
export async function verifyRecording(directory: string) {
  return (await readRecording(await recordingFiles(directory), 'verify')).map(({ summary }) => summary);
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 3) throw new RecordingError('用法：npm run verify:recording -- <录制目录>');
    const routes = await verifyRecording(process.argv[2]!);
    console.table(routes);
    console.log(
      '核验通过，' +
        routes.length +
        ' 路，' +
        routes.reduce((n, r) => n + r.packets, 0) +
        ' 包，' +
        routes.reduce((n, r) => n + r.bytes, 0) +
        ' 字节 RTP',
    );
  } catch (error) {
    console.error(error instanceof RecordingError ? error.message : '无法读取本地录制目录');
    process.exitCode = 1;
  }
}
