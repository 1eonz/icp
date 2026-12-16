/**
 * 新 Demo 的原文件来源和字节校验清单。开发服务器和构建器均从这些明确的文件组合读取资源。
 * 多窗口、独立 UMP 与内嵌 UMP 分别登记，因为同一个版本号下的运行文件也可能不同。
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import lock from './runtime-lock.json' with { type: 'json' };

export const project = resolve(import.meta.dirname, '..');
export const output = resolve(project, 'dist/demo-react');
export const samples = {
  sdk: 'JS_DEV/Multi-Window/html',
  ump: 'JS_DEV/ump',
  nested: 'JS_DEV/Multi-Window/html/ump',
  single: 'JS_DEV/src',
  mock: 'mock',
} as const;
export type Profile = keyof typeof samples;
export type Resource = {
  profile: Profile;
  path: string;
  source: string;
  bytes: number;
  sha256: string;
  target?: string;
};

/** 仅把允许进入调试站点的 SDK 文件逐字节复制。旧 Demo 页面自身仍保留在原位置。 */
function getTarget(profile: Profile, path: string): string | undefined {
  if (profile === 'mock') return 'mock/' + path;
  if (profile === 'single' || profile === 'nested' || path === 'index.html') return undefined;
  if (profile === 'ump') return 'ump/standalone/' + path;
  if (path.startsWith('assets/audio/')) return path;

  const isWorkerResource = path.startsWith('js/worker/') || path.startsWith('js/yuv-render/');
  const isSdkResource = [
    'js/huaweiSDK/worker.js',
    'js/huaweiSDK/ICPSDK_ALL.js',
    'js/amrnb.min.js',
    'js/msp-plugin.js',
    'mock-monitor.html',
    'js/mock-monitor.js',
    'js/OpenSource/jquery.min.js',
    'js/strings_zh.properties.js',
    'js/strings_en.properties.js',
  ].includes(path);

  return isWorkerResource || isSdkResource ? 'sdk/multi/' + path : undefined;
}

/** 确保每一个读取和复制的路径仍处于登记过的样本根目录内。 */
export function within(root: string, path: string): string {
  const absoluteRoot = resolve(root);
  const destination = resolve(absoluteRoot, path);
  if (!destination.startsWith(absoluteRoot + sep)) throw new Error('资源路径越出登记的目录');
  return destination;
}

export const resources: Resource[] = (Object.keys(samples) as Profile[]).flatMap((profile) => {
  const folder = profile === 'mock' ? resolve(project, 'mock') : resolve(project, 'vendor', profile);
  return Object.entries(lock[profile]).map(([path, signature]) => ({
    profile,
    path,
    source: within(folder, path),
    bytes: Number(signature[0]),
    sha256: String(signature[1]),
    target: getTarget(profile, path),
  }));
});

/** 拒绝重复的目标路径，避免一个入口的文件被后处理顺序覆盖。 */
export const targets = new Map<string, Resource>();
for (const resource of resources) {
  if (!resource.target) continue;
  if (targets.has(resource.target)) throw new Error('输出路径重复 ' + resource.target);
  targets.set(resource.target, resource);
}

/** 计算与清单同样采用 SHA-256 的文件摘要。 */
export function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

/** 对单个源文件或输出文件检查长度和完整摘要，并标记具体样本及相对路径。 */
export function verifyResource(resource: Resource, path = resource.source): void {
  try {
    const data = readFileSync(path);
    if (statSync(path).size !== resource.bytes || sha256(data) !== resource.sha256) {
      throw new Error('长度或 SHA-256 与已登记样本不一致');
    }
  } catch (error) {
    throw new Error('[' + resource.profile + '] ' + resource.path + ' 校验失败，' + (error as Error).message, {
      cause: error,
    });
  }
}

/** 显式校验覆盖所有备份和 fixture。普通构建只检查本次复制到 Demo 的文件，避免单窗口缺件拖住开发。 */
export function verifySources(all = true): void {
  const inputs = all
    ? resources.filter((item) => item.target || (item.profile === 'nested' && item.path !== 'index.html'))
    : Array.from(targets.values());
  for (const resource of inputs) verifyResource(resource);
  console.log('原始输入校验通过 ' + inputs.length + ' 个文件');
  if (all) console.log('单窗口只有模板，未混入其它入口。核查全部原件请运行 npm run verify:original。');
}

/** 产物只能含三个应用入口、对应 React 构建文件和锁定的原样资源。 */
export function verifyOutput(root = output): void {
  const entries = ['index.html', 'sdk/multi/index.html', 'ump/standalone/index.html'];
  for (const [name, resource] of targets) verifyResource(resource, within(root, name));
  for (const page of entries) {
    if (!readFileSync(within(root, page), 'utf8').includes('type="module"')) {
      throw new Error('缺少可执行的 React 页面入口 ' + page);
    }
  }
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error('Demo 输出不允许链接 ' + entry.name);
    if (!entry.isFile()) continue;
    const path = relative(root, resolve(entry.parentPath, entry.name)).split(sep).join('/');
    const isPage = entries.includes(path);
    const isLockedAsset = targets.has(path);
    const isReactAsset = /^ui\/[\w.-]+\.(?:js|css)$/.test(path);
    if (!isPage && !isLockedAsset && !isReactAsset) throw new Error('产物出现未登记文件 ' + path);
  }
  console.log('构建产物校验通过 ' + entries.length + ' 个页面和 ' + targets.size + ' 个锁定文件');
}

/** 读取严格限定在指定输出目录内的静态资源，防止预览服务访问其它本地路径。 */
export function resolveStatic(root: string, name: string): string {
  const actual = realpathSync(within(root, name));
  const actualRoot = realpathSync(root);
  if (!actual.startsWith(actualRoot + sep)) throw new Error('实际资源路径越出预览站点');
  return actual;
}

export const mime: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};
