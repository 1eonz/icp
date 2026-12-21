/**
 * 复核本次 eSDK_JS 补齐的 install 播放器是否来自同级 lib 源码。只读旧工程，
 * 在本工程独立临时目录调用旧版 Vite；不安装依赖、不执行发布批处理、不自动回写原路径。
 * 本机需要旧工程自带的 node_modules_tmp 工具包，普通 Demo 或 SDK 构建不依赖它。
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { project, sha256 } from '../../build/runtime.ts';

const sdk = resolve(project, '../eSDK_JS');
const player = resolve(sdk, 'WEB_PLAYER/jssdk_media_wasm-player');
const tools = resolve(player, 'node_modules_tmp');
const plugin = resolve(sdk, 'JS_SDK/NoPlugin/install/msp-plugin.js');

// 这些是本次离线构建使用的工具配置和已安装依赖清单。配置或版本变动后先核对差异。
const inputs = {
  'package.json': 'a564fa97c420bf80178343c3a2bb72b4b97fb5d1bc67ec996e73b0bf49d6733a',
  'vite.config.js': '7fe1b7d70bf5e03714d8e8e2e2eda02b151f90e7b82d1d5186513db35cbc2c66',
  'node_modules/.package-lock.json': '696ebe2d669b14123211dbd3d518995f3dd57a87fd4409f7bd492779e7410490',
};
for (const [name, digest] of Object.entries(inputs)) {
  const file = resolve(tools, name);
  if (!existsSync(file) || sha256(readFileSync(file)) !== digest) {
    throw new Error('缺少对应版本的播放器构建工具或配置已变更，请核对 node_modules_tmp/' + name);
  }
}

const cache = resolve(project, '.cache');
mkdirSync(cache, { recursive: true });
const work = mkdtempSync(resolve(cache, 'baseline-player-'));
try {
  // 暂存目录中也有旧 lib，必须从正式源码目录读取，避免遗漏 WebGL 导出和 PCM 上限。
  for (const name of ['package.json', 'vite.config.js', 'node_modules']) {
    cpSync(resolve(tools, name), resolve(work, name), { recursive: true });
  }
  cpSync(resolve(player, 'lib'), resolve(work, 'lib'), { recursive: true });
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], {
    cwd: work,
    stdio: 'inherit',
    windowsHide: true,
  });
  // Vite 生成 LF。旧 install 文件按仓库约定保存 CRLF，除行尾编码外须逐字节一致。
  const bundle = readFileSync(resolve(work, 'dist/msp-plugin.js'), 'utf8');
  const packed = Buffer.from(bundle.replace(/\r?\n/g, '\r\n'));
  const digest = sha256(packed);
  if (!packed.equals(readFileSync(plugin))) throw new Error('install 播放器与隔离构建结果不同，重建摘要 ' + digest);
  console.log('install 播放器已由正式 lib 重建并核对，SHA-256', digest);
} finally {
  // 只清理本进程创建的目录。保留用户的工具目录、原始备份与所有历史输出。
  rmSync(work, { recursive: true, force: true });
}
