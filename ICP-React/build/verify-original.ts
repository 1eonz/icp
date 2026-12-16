/**
 * 独立的备份对照操作，日常开发与构建不需要相邻原工程。
 * 只读还原包索引，按文件名、摘要与空目录检查增删改，不执行还原脚本，也不在原工程写标记。
 */
import { createReadStream, readdirSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { project, resources, samples, verifyResource, within, sha256 } from './runtime.ts';

/** 备份内部用 UTF-8 的 Base64 保存相对路径，Windows 分隔符只在磁盘访问时转换。 */
function decode(text: string) {
  return Buffer.from(text, 'base64').toString('utf8');
}

const root = resolve(project, '../eSDK_JS');
const files = new Map<string, string>();
const empty = new Set<string>();
let started = false;
let ended = false;
let expected: { files: number; dirs: number; bytes: number } | undefined;
// D 行是内容，不需要解压来建立文件索引。逐行读取可避免把整个备份及解码结果同时驻留进程。
const stream = createReadStream(resolve(project, '../restore-eSDK_JS.txt'), { encoding: 'utf8' });
for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
  if (line === '#===ESDKJS-PAYLOAD-BEGIN===') {
    started = true;
    continue;
  }
  if (!started) continue;
  if (line === '#===ESDKJS-PAYLOAD-END===') {
    ended = true;
    break;
  }
  if (line.startsWith('M ')) expected = JSON.parse(decode(line.slice(2)));
  if (line.startsWith('E ')) empty.add(decode(line.slice(2)));
  if (line.startsWith('F ')) {
    const [, hash, , name] = line.split(' ');
    if (!hash || !name) throw new Error('还原索引格式异常');
    files.set(decode(name), hash.toLowerCase());
  }
}
stream.destroy();
if (!ended || !expected || files.size !== expected.files || empty.size !== expected.dirs)
  throw new Error('还原包索引不完整');

let bytes = 0;
/** 目录和文件都以磁盘实际名称比较，在大小写不敏感的系统上也能发现资源改名。 */
function compare(folder = '') {
  const list = readdirSync(folder ? within(root, folder) : root, { withFileTypes: true });
  if (!list.length && !empty.delete(folder)) throw new Error('多出空目录 ' + folder);
  for (const entry of list) {
    const name = folder ? folder + '/' + entry.name : entry.name;
    if (entry.isDirectory()) {
      compare(name);
      continue;
    }
    if (!entry.isFile() || !files.has(name)) throw new Error('多出文件或链接 ' + name);
    const data = readFileSync(within(root, name));
    if (sha256(data) !== files.get(name)) throw new Error('文件内容变化 ' + name);
    files.delete(name);
    bytes += data.length;
  }
}
compare();
if (files.size || empty.size || bytes !== expected.bytes)
  throw new Error('原工程存在缺失文件或目录 ' + [...files.keys(), ...empty].slice(0, 3).join('、'));
console.log('全树与还原索引一致，' + expected.files + ' 个文件，' + expected.dirs + ' 个空目录，' + bytes + ' 字节。');

const originals = resources.filter((file) => file.profile !== 'mock');
for (const file of originals) {
  verifyResource(file, within(resolve(project, '../eSDK_JS', samples[file.profile]), file.path));
}
console.log('与原始工程比对一致，已核对 ' + originals.length + ' 个入口及相关文件。');
