/**
 * 仅校验构建阶段的暂存与还原，不把人工示例交给真实编解码器。实际文件由独立 SDK 清单逐字节验证。
 */
import { expect, test } from 'vitest';
import { editPlayerShell } from '../../build/player-shell';

const payload = 'AGFzbQEAAAABrgqT/+/t=';
const moduleText = 'let code = new URL("data:application/wasm;base64,' + payload + '",import.meta.url).href;';

test('适配只拿到 JS 外壳，恢复后保留大小写、填充和前后代码', () => {
  const source = 'before();' + moduleText + 'after();';
  expect(editPlayerShell(source, (body) => body)).toBe(source);
  const result = editPlayerShell(source, (body) => {
    expect(body.includes(payload)).toBe(false);
    return body.replace('before', 'first').replace('after', 'last');
  });
  expect(result).toBe('first();' + moduleText + 'last();');
});

test('缺失、重复、空正文或适配器破坏内联位置时拒绝生成', () => {
  for (const source of ['', moduleText.repeat(2), moduleText.replace(payload, ''), moduleText.replace('href', 'path')])
    expect(() => editPlayerShell(source, (body) => body)).toThrow('边界');
  expect(() => editPlayerShell(moduleText, () => '')).toThrow('位置');
  expect(() => editPlayerShell(moduleText, (body) => body + body)).toThrow('不唯一');
});
