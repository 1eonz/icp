/** .090 页端通过静态声明核对旧接入名及参数。以下只改内存里的源字符串，不写入锁定文件。 */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { scanDispatch, verifyDispatchContract } from '../../build/api-coverage';

const page = readFileSync('vendor/sdk/js/huaweiSDK/ICPSDK_ALL.js', 'utf8');
const entry = 'ICP_Dispatch_Conf.prototype.joinConf = function (param)';

test('装配插入的行号无关，改名、改参数或多登记一次同名入口均须拒绝', () => {
  expect(verifyDispatchContract(page, '\n\n' + page)).toBe(314);
  for (const changed of [
    page.replace(entry, entry.replace('joinConf', 'joinConference')),
    page.replace(entry, entry.replace('param', 'param, options')),
    page + '\n' + entry + ' {};',
  ])
    expect(() => verifyDispatchContract(page, changed)).toThrow('conf.joinConf');
});

test('免插件内部声明只参加兼容核对，须保留异步返回、默认值和历史拼写', () => {
  const catalog = scanDispatch(page);
  expect(catalog.size).toBe(262);
  expect(catalog.has('noplugin.buildWebsocketCon')).toBe(false);
  // 不能将原异步方法改成普通函数，也不能为了校正拼写改名或调整建链参数。
  for (const [before, after, name] of [
    ['hanndleData_1006 = async function', 'hanndleData_1006 = function', 'hanndleData_1006'],
    [
      'funcMap_callback = function (funcId, param, depth = 0)',
      'funcMap_callback = function (funcId, param, depth = 1)',
      'funcMap_callback',
    ],
    ['(param, type, hanndleData)', '(param, hanndleData, type)', 'buildWebsocketCon'],
  ] as const)
    expect(() => verifyDispatchContract(page, page.replace(before, after))).toThrow('noplugin.' + name);
});
