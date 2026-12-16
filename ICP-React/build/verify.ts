/** 对原运行时与新输出分别校验，校验过程不会修改期望值。 */
import { verifySources, verifyOutput } from './runtime.ts';
if (process.argv.includes('--dist')) verifyOutput();
else verifySources();
