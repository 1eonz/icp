/** 固定 .090 离线快捷样例的类型、上限和时钟边界。样例只读，避免首轮回放污染下一次调用。 */
import { expect, test } from 'vitest';
import { createSmsInterval, dispatchDraft, dispatchInput, dispatchIssue, smsLength } from '@/services/dispatch';
import { command } from './fixture';

test('三种快捷输入只覆盖本业务字段，保留显式空值、原始类型和 Answer-Mode 拼写', () => {
  const draft = { target: '000912', content: ' 中文 ' };
  const voice = command('voice.dial').entry;
  expect(dispatchInput(voice, draft)).toEqual({ to: '000912', 'Answer-Mode': '1' });
  expect(dispatchInput(command('group.joinTalkingGroup').entry, draft)).toEqual({ grpid: '000912' });
  const sms = command('sms.sendDispSMS').entry;
  expect(dispatchInput(sms, draft)).toEqual({ msgid: '', locationshare: '', dest: '000912', content: ' 中文 ' });
  expect(dispatchDraft(sms).content).toBe('离线样例');
  expect(() => dispatchInput(command('query.queryCameras').entry, draft)).toThrow('快捷参数');
});

test('语音采用原长度条件，群组 ID 保持字符串并核对实际上下限', () => {
  expect(dispatchIssue('voice.dial', { to: '0'.repeat(19) })).toBeUndefined();
  expect(dispatchIssue('voice.dial', { to: '0'.repeat(20) })).toBeTruthy();
  for (const grpid of [1, '1', '9999999999999'])
    expect(dispatchIssue('group.joinTalkingGroup', { grpid })).toBeUndefined();
  for (const grpid of ['01', '0', '10000000000000', ''])
    expect(dispatchIssue('group.joinTalkingGroup', { grpid })).toBeTruthy();
});

test('短信目的地、空格及特殊字符依原逐字符编码检查，避免无效文本中断其他标签', () => {
  const check = (dest: string, content = '好') => dispatchIssue('sms.sendDispSMS', { dest, content });
  expect(smsLength('A 中')).toBe(7);
  expect(check('1', '中'.repeat(3333) + 'A')).toBeUndefined();
  expect(check('1', '中'.repeat(3333) + ' ')).toBeTruthy();
  expect(check('1', '🌙')).toContain('无法');
  expect(check(Array(200).fill('8').join(';'))).toBeUndefined();
  expect(check(Array(201).fill('8').join(';'))).toContain('200');
  for (const dest of ['0', '08', '8;', '8;;9', '8 9', '8；9']) expect(check(dest)).toBeTruthy();
});

test('短信首次可发，刚好一秒拒绝且刷新计时，新会话独立', () => {
  const trySend = createSmsInterval();
  expect([0, 1000, 1001, 2002].map(trySend)).toEqual([true, false, false, true]);
  expect(createSmsInterval()(2002)).toBe(true);
});

/** 语音挂断、退出组呼和查音量各走原始方法。前两者不可使用设备模块特有的全量标记。 */
test('按旧 checkCid 判通话号，只有音量允许 -1', () => {
  for (const method of ['voice.release', 'group.leaveTalkingGroup', 'device.getVolume']) {
    const entry = command(method).entry;
    const draft = dispatchDraft(entry);
    expect(dispatchInput(entry, draft)).toEqual(entry.sample.input);
    expect(dispatchInput(entry, { target: '23', content: '' })).toEqual({ cid: '23' });
    for (const cid of ['0', '1', '2147483647']) expect(dispatchIssue(method, { cid })).toBeUndefined();
    for (const cid of ['01', '00', '2147483648', '', '1.0', 1]) expect(dispatchIssue(method, { cid })).toBeTruthy();
    for (const cid of [-1, '-1']) expect(!dispatchIssue(method, { cid })).toBe(method === 'device.getVolume');
  }
});

/** GIS 接口的数组按次分配，不能修改原样例或复用上一次的 isdn。 */
test('位置订阅和取消订阅保留号码顺序与前导零，空项与第 201 项拒绝', () => {
  for (const method of ['gis.subscribeGIS', 'gis.unsubscribeGIS']) {
    const entry = command(method).entry;
    const draft = dispatchDraft(entry);
    const params = dispatchInput(entry, { ...draft, target: '001;0002;001' });
    expect(params).toEqual({ uelist: [{ isdn: '001' }, { isdn: '0002' }, { isdn: '001' }] });
    expect(dispatchInput(entry, draft)).toEqual(entry.sample.input);
    expect(dispatchInput(entry, draft).uelist).not.toBe(entry.sample.input.uelist);
    const list = Array.from({ length: 200 }, () => ({ isdn: '0'.repeat(19) }));
    expect(dispatchIssue(method, { uelist: list })).toBeUndefined();
    for (const uelist of [[], null, [null], [...list, list[0]], [{ isdn: '1'.repeat(20) }], [{ isdn: '' }]])
      expect(dispatchIssue(method, { uelist })).toBeTruthy();
  }
});
