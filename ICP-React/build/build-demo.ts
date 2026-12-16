/**
 * 每次只写专属暂存目录，先通过文件清单和字节校验，再替换独立调试站点。
 * 对输出中的手工文件一律报错保留。不会执行旧的拼接、下载、上传和发布流程。
 */
import { build } from 'vite';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { output, project, targets, verifyOutput, verifySources, within, sha256 } from './runtime.ts';

/** 生成所有输出的字节清单，供下次替换时识别已有产物，区别于独立维护的运行时锁。 */
function inventory(root: string) {
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .sort()
    .map((name) => {
      const path = within(root, name);
      const info = lstatSync(path);
      if (info.isSymbolicLink()) throw new Error('拒绝覆盖链接 ' + name);
      return { name: name.replaceAll('\\', '/'), sha256: info.isFile() ? sha256(readFileSync(path)) : null };
    });
}

verifySources(false);
const dist = dirname(output);
mkdirSync(dist, { recursive: true });
if (lstatSync(dist).isSymbolicLink()) throw new Error('输出根不能是链接');
const reports = resolve(dist, 'reports');
mkdirSync(reports, { recursive: true });
if (lstatSync(reports).isSymbolicLink()) throw new Error('报告目录不能是链接');
const marker = resolve(reports, 'demo-files.json');
const replace = existsSync(output);
if (replace) {
  if (lstatSync(output).isSymbolicLink() || !existsSync(marker))
    throw new Error('已有站点缺少本工程清单，请先保留该目录');
  const old = JSON.parse(readFileSync(marker, 'utf8'));
  if (old.name !== 'icp-react' || JSON.stringify(old.files) !== JSON.stringify(inventory(output)))
    throw new Error('发现手动修改的站点，已保留');
}
const temp = mkdtempSync(resolve(dist, 'build-'));
const next = resolve(temp, 'next');
const previous = resolve(temp, 'previous');
const receipt = resolve(temp, 'files.json');
let keepPrevious = false;
try {
  // 由 Node 26 直接读取 TS 配置，避免把临时配置模块写入只读的依赖目录。
  await build({
    configLoader: 'native',
    configFile: resolve(project, 'vite.config.ts'),
    build: { outDir: next, emptyOutDir: false },
  });
  for (const [name, file] of targets) {
    const path = within(next, name);
    mkdirSync(dirname(path), { recursive: true });
    copyFileSync(file.source, path);
  }
  verifyOutput(next);
  writeFileSync(
    receipt,
    JSON.stringify({ name: 'icp-react', baseline: 'ICP-D 恢复样本，非正式包', files: inventory(next) }, null, 2) + '\n',
  );
  if (replace) renameSync(output, previous);
  try {
    renameSync(next, output);
    renameSync(receipt, marker);
  } catch (error) {
    // Windows 目录占用时恢复可用站点。恢复失败则保留暂存内容，便于人工核对。
    keepPrevious = true;
    if (existsSync(output)) renameSync(output, next);
    if (replace) renameSync(previous, output);
    keepPrevious = false;
    throw error;
  }
} finally {
  if (!keepPrevious && dirname(temp) === dist) rmSync(temp, { recursive: true, force: true });
}
