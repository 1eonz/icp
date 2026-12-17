/** 对原运行时与新输出分别校验，校验过程不会修改期望值。 */
import { output, verifySources, verifyOutput } from './runtime.ts';
import { verifyDemoReceipt } from './inventory.ts';
if (process.argv.includes('--dist')) {
  // 回执负责发现 UI 或空目录增删，运行时锁独立验证原 SDK、播放器、WASM 和离线数据的字节。
  const contents = verifyDemoReceipt(output);
  verifyOutput();
  console.log('整站与构建回执一致，共 ' + contents.filter((entry) => entry.sha256 !== null).length + ' 个文件。');
} else verifySources();
