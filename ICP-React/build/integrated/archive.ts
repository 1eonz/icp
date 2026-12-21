/**
 * 第一阶段试用包的本地命令。只接受当前 37 份运行件的只读复核结果，禁止选择其它目录、历史候选或任意输出路径。
 * Python 只负责标准 ZIP 的封装与解包。普通构建、浏览器调试和现场接入均不依赖 Python。
 */
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { project } from '../runtime.ts';
import { verifiedIntegratedDigest } from '../sdk-runtime.ts';

const { values } = parseArgs({ options: { verify: { type: 'boolean', default: false } } });
// 先按当前源码重算并核对输出目录。目录缺件、摘要漂移或混入其它文件时不启动压缩，更不能隐式重建。
const digest = await verifiedIntegratedDigest();
const args = ['-I', '-B', '-X', 'utf8', 'build/integrated/archive.py', digest];
if (values.verify) args.push('--verify');
const child = spawnSync('python', args, { cwd: project, windowsHide: true, stdio: 'inherit' });
if (child.error) throw new Error('试用 ZIP 需要本机 Python 3，请检查 python 命令', { cause: child.error });
// 透传打包或核验失败，避免调用方拿到旧压缩包时仍显示本次操作成功。
if (child.status !== 0) process.exitCode = child.status ?? 1;
