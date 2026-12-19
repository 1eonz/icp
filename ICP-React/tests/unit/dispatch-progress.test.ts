/** 离线调度进度按操作号关联。覆盖失败重试、迟到回执、反向操作与登出，旧 SDK 只保留原始日志。 */
import { expect, test } from 'vitest';
import { advanceDispatch, beginDispatch } from '@/session/dispatch-progress';
import { command, harness } from './fixture';

/** 一个用户连续点击两次，第一条消息通知不能掩盖第二次的间隔拒绝。 */
test('重复短信与登出隔离操作，真实入口不推断送达状态', () => {
  for (const source of ['mock', 'original'] as const) {
    const { session, answer, snapshot, update } = harness(source);
    const { entry, input } = command('sms.sendDispSMS');
    session.invoke(entry, input);
    session.invoke(entry, input);
    answer(1, { rsp: '-4' });
    answer(0, { rsp: '0' });
    if (source === 'mock') expect(snapshot().dispatch.sms).toMatchObject({ phase: 'failed', id: 'op-2' });
    else expect(snapshot().dispatch).toEqual({});
    expect(JSON.stringify(snapshot().dispatch)).not.toContain(String(input.content));
    update(false);
    expect(snapshot().dispatch).toEqual({});
  }
});

test('振铃、接通与挂断只推进本次操作，不保留正文和迟到通知', () => {
  const progress = beginDispatch({}, 'voice', 'a');
  const connected = {
    kind: 'trace',
    phase: 'event',
    method: 'voice.dial',
    id: 'a',
    eventName: 'voiceNotify',
    data: { rsp: '2003', value: { cid: '13' } },
  } as const;
  const active = advanceDispatch(progress, connected);
  expect(active.voice).toMatchObject({ phase: 'notified', message: '语音已接通', cid: '13' });
  expect(advanceDispatch(active, { ...connected, data: { rsp: '2006' } })).toBe(active);
  expect(advanceDispatch(active, { ...connected, phase: 'callback', data: { rsp: '0' } })).toBe(active);
  const stopping = beginDispatch(active, 'hangup', 'b');
  expect(advanceDispatch(stopping, connected)).toBe(stopping);
  const ended = advanceDispatch(stopping, {
    ...connected,
    method: 'voice.release',
    id: 'b',
    data: { rsp: '2010', value: { cid: '13' } },
  });
  expect(ended.voice?.message).toBe('语音已释放');
});

test('取消后到来的旧位置样例不改变取消结果，入组不外推通话号', () => {
  const progress = beginDispatch(beginDispatch({}, 'subscribe', 'a'), 'unsubscribe', 'b');
  const latest = advanceDispatch(progress, {
    kind: 'trace',
    phase: 'event',
    method: 'gis.unsubscribeGIS',
    id: 'b',
    eventName: 'gisNotify',
    data: { rsp: '0', value: { uelist: [] } },
  });
  expect(latest.location?.message).toBe('已收到取消订阅结果');
  expect(
    advanceDispatch(latest, {
      kind: 'trace',
      phase: 'event',
      method: 'gis.subscribeGIS',
      id: 'a',
      eventName: 'gisNotify',
      data: { rsp: '0', value: { list: [] } },
    }),
  ).toBe(latest);
  const group = advanceDispatch(beginDispatch({}, 'group', 'c'), {
    kind: 'trace',
    phase: 'event',
    method: 'group.joinTalkingGroup',
    id: 'c',
    eventName: 'moduleNotify',
    data: { rsp: '0', value: { type: '1', ret: '0', ObjId: '999' } },
  });
  expect(group.group?.cid).toBeUndefined();
  expect(group.group?.phase).toBe('notified');
});
