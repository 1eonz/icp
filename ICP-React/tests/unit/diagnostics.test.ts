/** 在日志边界覆盖媒体、循环对象、中文占用和认证信息，确保异常数据不影响回调主流程。 */
import { test, expect } from 'vitest';
import { appendLog, stringifyForDisplay, type LogEntry } from '@/diagnostics/safe-log';

test('真实日志隐藏账号、位置、设备和认证内容，二进制只留长度，环引用不会阻塞分析', () => {
  const raw: Record<string, unknown> = {
    user: 'example-account',
    isdn: 8801234,
    token: 'demoSecret',
    nested: { password: 'demoPass', name: 'sampleName' },
    packet: new Uint8Array(64000),
    rsp: '0',
  };
  raw.self = raw;
  const display = stringifyForDisplay(raw, true);
  expect(display).not.toMatch(/example-account|8801234|demoSecret|demoPass|sampleName/);
  expect(display).toContain('64000 B');
  expect(display).toContain('重复引用');
  expect(JSON.parse(display).rsp).toBe('0');
  expect(stringifyForDisplay({ account: { password: 'demoPass' }, url: 'https://localhost/test' })).not.toMatch(
    /demoPass|localhost/,
  );
});

test('限长按 UTF-8 字节数和条目数同时生效，最旧记录先被淘汰', () => {
  let logs: LogEntry[] = [];
  for (let key = 1; key <= 300; key++) {
    logs = appendLog(logs, { key, title: '通知', content: '样例', id: '1', phase: 'event' });
  }
  expect(logs).toHaveLength(200);
  expect(logs[0]?.key).toBe(300);
  expect(logs[0]?.bytes).toBe(12);
  for (let key = 301; key <= 320; key++) {
    logs = appendLog(logs, { key, title: '通知', content: '中'.repeat(11000), id: '1', phase: 'event' });
  }
  expect(logs.reduce((total, item) => total + item.bytes, 0)).toBeLessThanOrEqual(192 * 1024);
  expect(logs[0]?.key).toBe(320);
});

test('离线短信的目标和正文在多层预览中也不进入日志，原输入保持可编辑', () => {
  const input = { dest: '8800002', content: '模拟正文', locationshare: '模拟位置' };
  const log = stringifyForDisplay({ input, body: { param: { ...input } } });
  expect(log).not.toMatch(/8800002|模拟正文|模拟位置/);
  expect(input.content).toBe('模拟正文');
});

/** 二次拨号可用于输入分机等信息。手工 JSON 中的数字和设备事件中的字符串均不能落进可复制日志。 */
test.each([true, false])('真实环境标记为 %s 时请求和事件均隐藏二次拨号按键', (real) => {
  const data = { function: 7, value: { function: '#', functionCode: '9' }, rsp: '0' };
  expect(JSON.parse(stringifyForDisplay(data, real))).toEqual({
    function: '已隐藏',
    value: { function: '已隐藏', functionCode: '已隐藏' },
    rsp: '0',
  });
  expect(data.function).toBe(7);
});
