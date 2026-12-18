/**
 * 独立的免插件实验产物。只生成变更的同名文件和一份可复核的清单，未改文件沿用已校验的原版 Demo。
 * 输出目录由基线和新内容摘要决定。重复构建只校验，不覆盖旧实验或手工文件，不提供上传或发布能力。
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { compareTree, verifyDemoReceipt } from './inventory.ts';
import { output, project, sha256, targets, verifyOutput, verifyResource, within } from './runtime.ts';
import { playerBaseline, playerPath, preparePlayerCandidate } from './player-candidate.ts';

/** 只允许在工程已有输出根下逐层建目录，拒绝链接、同名普通文件和越界路径。 */
function ensureFolder(root: string, child: string) {
  const path = within(root, child);
  if (!existsSync(path)) mkdirSync(path);
  const info = lstatSync(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('拒绝在链接或非目录中构建候选 ' + child);
  return path;
}

/** 内容地址与清单一起复核，校验依据由当前源码重算，不能用待测目录自行生成期望摘要。 */
export async function mediaCandidate(create = false) {
  const dist = within(project, 'dist');
  if (!existsSync(dist) || lstatSync(dist).isSymbolicLink()) throw new Error('请先构建独立的本地 Demo');
  verifyDemoReceipt(output);
  verifyOutput();
  const resource = targets.get(playerPath);
  if (!resource || resource.sha256 !== playerBaseline) throw new Error('播放器来源与候选基线不符');
  verifyResource(resource);
  const transform = await preparePlayerCandidate({ bounded: true, inlineFix: true });
  const data = Buffer.from(transform(readFileSync(resource.source, 'utf8')));
  const digest = sha256(data);
  const receipt = Buffer.from(
    JSON.stringify(
      {
        name: 'icp-react-media-experiment',
        profile: 'sdk',
        sdkVersion: '026.100.090',
        base: 'aa38235',
        changes: ['pcm-output', 'wasm-inline-buffer'],
        files: [{ path: playerPath, input: playerBaseline, sha256: digest, bytes: data.length }],
      },
      null,
      2,
    ) + '\n',
  );
  const folder = 'media-' + sha256(receipt).slice(0, 20);
  if (!create && !existsSync(within(dist, 'experiments'))) throw new Error('请先运行 npm run build:media');
  const parent = ensureFolder(dist, 'experiments');
  const root = within(parent, folder);
  if (!existsSync(root)) {
    if (!create) throw new Error('缺少与当前源码一致的候选，请先运行 npm run build:media');
    // 新目录只允许本次构建创建。并发、失败或盘上已有文件均不得静默重写。
    mkdirSync(root);
    const sdk = ensureFolder(root, 'sdk');
    const multi = ensureFolder(sdk, 'multi');
    const js = ensureFolder(multi, 'js');
    writeFileSync(within(js, 'msp-plugin.js'), data, { flag: 'wx' });
    writeFileSync(within(root, 'media.json'), receipt, { flag: 'wx' });
  }
  compareTree(root, [
    { name: 'media.json', sha256: sha256(receipt) },
    { name: 'sdk', sha256: null },
    { name: 'sdk/multi', sha256: null },
    { name: 'sdk/multi/js', sha256: null },
    { name: playerPath, sha256: digest },
  ]);
  console.log('免插件隔离候选校验通过 dist/experiments/' + folder);
  // 只提供显式登记的响应内容。清单与目录的其他文件不能通过预览站点访问。
  return new Map([[playerPath, readFileSync(within(root, playerPath))]]);
}

if (import.meta.main) await mediaCandidate(!process.argv.includes('--verify'));
