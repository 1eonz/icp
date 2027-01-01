/**
 * 从原版适配器的初始化到页面日志走完整个会话，只有构造器、端口和设备加载使用本机替身。
 * 检查来自其它标签的登录变化和离页，确保待发统计不落到另一个账号，失败也不会删除正常下行。
 */
import { expect, test, vi } from 'vitest';
import type { Fields, Trace } from '@/contracts/runtime';
import { createOriginalRuntime } from '@/runtime/sdk';
import { legacy } from '@/runtime/sdk/loader';
import { PageSession } from '@/session';
import { command } from './fixture';

// 只替换本测试文件里的旧加载器。回执、事件及状态仍由真实运行时处理，不能在替身中直接修改会话。
vi.mock('@/runtime/sdk/loader', () => ({
  legacy: {},
  loadLegacy: async () => undefined,
  preparePlayer: async () => undefined,
}));

test('原 SDK 接通后只展示本次登录的媒体摘要，退出和重新进入都不保留旧批次', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { SharedWorker: class {}, isSecureContext: true, setTimeout, clearTimeout });
  const callbacks = new Map<string, (data: Fields) => void>();
  let lifecycle!: (message: { data: string }) => void;
  const register = vi.fn((input: Fields) => {
    callbacks.set(String(input.eventName), input.callback as (data: Fields) => void);
  });
  legacy.myWorker = {
    port: {
      addEventListener: (_: string, callback: typeof lifecycle) => {
        lifecycle = callback;
      },
      removeEventListener: vi.fn(),
    },
  } as unknown as SharedWorker;
  legacy.ICPSDK = class {
    dispatch = { event: { register } };
    constructor(config: Fields) {
      // 原 SDK 的就绪在构造后返回。模拟从主页面继承已登录会话，不提供任何真实账号。
      Promise.resolve().then(() => {
        const ready = config.sdkStatusNotify as (data: Fields) => void;
        ready({ status: '1', serverAddress: '127.0.0.1', rsp: '0' });
      });
    }
  };
  const runtime = createOriginalRuntime('sdk');
  const session = new PageSession('sdk', 'original', runtime);
  try {
    session.start();
    await runtime.load!();
    runtime.connect!({
      mode: 'explore_more',
      serverAddress: '',
      serverDomain: '',
      serverHttpPort: '',
      serverWSPort: '',
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(session.getSnapshot().isLoggedIn).toBe(true);
    const media = callbacks.get('onMediaNotify')!;
    expect(register.mock.calls.filter(([item]) => item.eventName === 'onMediaNotify')).toHaveLength(1);
    const packet = { rsp: '0', value: { format: 'PCM', data: new Uint8Array(320) } };
    const failure = { rsp: '-1', value: { desc: '用户拒绝访问媒体设备' } };
    media(packet);
    lifecycle({ data: JSON.stringify({ type: 'lifecycle', msg: 'user is logout!', value: { rsp: '0' } }) });
    expect(vi.getTimerCount()).toBe(0);
    media(failure);
    media(packet);
    lifecycle({
      data: JSON.stringify({
        type: 'lifecycle',
        msg: 'cloudICP is Init, user is login!',
        isdn: 'local',
        value: { rsp: '0' },
      }),
    });
    vi.advanceTimersByTime(1000);
    expect(session.getSnapshot().logs).toEqual([]);
    media(failure);
    expect(session.getSnapshot().logs[0]?.content).toContain('用户拒绝访问媒体设备');
    expect(session.getSnapshot().isLoggedIn).toBe(true);
    media(packet);
    vi.advanceTimersByTime(1000);
    expect(JSON.parse(session.getSnapshot().logs[0]!.content)).toMatchObject({ count: 1, pcm: 1, typedBytes: 320 });
    media(packet);
    session.close();
    media(packet);
    expect(vi.getTimerCount()).toBe(0);
    expect(session.getSnapshot().logs).toHaveLength(2);
  } finally {
    session.close();
    delete legacy.ICPSDK;
    delete legacy.myWorker;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

/** 超时不会取消原 SDK 回调。第二次手动登录已发出时，旧结果只能进时间线，不能代替最新回执。 */
test.each(['0', '4100'])('登录超时重试后忽略过期状态 %s，保留两次回执和原操作号', async (rsp) => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { SharedWorker: class {}, isSecureContext: true, setTimeout, clearTimeout });
  const replies: ((data: Fields) => void)[] = [];
  legacy.ICPSDK = class {
    dispatch = {
      event: { register: vi.fn() },
      auth: { unifiedLogin: ({ callback }: Fields) => replies.push(callback as (data: Fields) => void) },
    };
    constructor(config: Fields) {
      queueMicrotask(() => (config.sdkStatusNotify as (data: Fields) => void)({ status: '0' }));
    }
  };
  const runtime = createOriginalRuntime('sdk');
  const session = new PageSession('sdk', 'original', runtime);
  try {
    session.start();
    await runtime.load!();
    runtime.connect!({
      mode: 'explore_more',
      serverAddress: 'localhost',
      serverDomain: 'localhost',
      serverHttpPort: '8002',
      serverWSPort: '8002',
    });
    await vi.advanceTimersByTimeAsync(0);
    const { entry } = command('auth.unifiedLogin');
    session.invoke(entry, { user: 'first' });
    vi.advanceTimersByTime(65000);
    expect(session.getView().authBusy).toBe(false);
    session.invoke(entry, { user: 'second' });
    replies[0]!({ rsp });
    expect(session.getView()).toMatchObject({ isLoggedIn: false, authBusy: true, error: '' });
    replies[1]!({ rsp: '0' });
    expect(session.getView()).toMatchObject({ isLoggedIn: true, authBusy: false, error: '' });
    expect(
      session
        .getLogs()
        .filter((row) => row.phase === 'callback')
        .map((row) => row.id),
    ).toEqual(['op-2', 'op-1']);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    session.close();
    delete legacy.ICPSDK;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

/** 插件请求先返回受理，再由 65561 和 655611 各发通知。两次操作共用登记，不能把持续事件当成回执。 */
test.each(['window', 'wssflow'] as const)('%s 在调用透传前完成登记，开关结果与媒体摘要独立', async (mode) => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { SharedWorker: class {}, isSecureContext: true, setTimeout, clearTimeout });
  const events = new Map<string, (data: Fields) => void>();
  const history: Trace[] = [];
  const registered: string[] = [];
  const register = (input: Fields) => {
    if (input.eventType !== 'MSPNotify') return;
    const name = String(input.eventName);
    registered.push(name);
    events.set(name, input.callback as (data: Fields) => void);
  };
  // 只模拟原界面已经确认的载荷。字符串长度不能按字节数累加，号码与媒体数据也不能进入报告。
  const setMediaMode = vi.fn((input: Fields) => {
    expect(registered).toEqual(['OnSetMediaModeResult', 'onMediaNotify']);
    expect(input).toMatchObject({ cid: '006', type: '0', bitDepth: 16 });
    const ack = input.callback as (value: Fields) => void;
    ack({ rsp: '0' });
    events.get('OnSetMediaModeResult')!({ eventName: 'OnSetMediaModeResult', rsp: '0' });
    if (input.switch === '1') {
      events.get('onMediaNotify')!({
        eventName: 'onMediaNotify',
        rsp: '0',
        value: { cid: '006', isdn: 'private', format: 'PCM', data: 'private' },
      });
    }
  });
  legacy.ICPSDK = class {
    dispatch = { event: { register }, device: { setMediaMode } };
    constructor(config: Fields) {
      // 继承已登录的本地测试会话。只检查页面在握手和调用两个时间点各做了哪些登记。
      Promise.resolve().then(() => {
        const ready = config.sdkStatusNotify as (data: Fields) => void;
        ready({ status: '1', serverAddress: '127.0.0.1', rsp: '0' });
      });
    }
  };
  const runtime = createOriginalRuntime('sdk');
  try {
    runtime.start((update) => {
      if (update.kind === 'trace') history.push(update);
    });
    await runtime.load!();
    runtime.connect!({ mode, serverAddress: '', serverDomain: '', serverHttpPort: '', serverWSPort: '' });
    await vi.advanceTimersByTimeAsync(0);
    expect(registered).toEqual([]);
    expect(setMediaMode).not.toHaveBeenCalled();
    for (const enabled of ['1', '0']) {
      const action = command('device.setMediaMode');
      action.input = { ...action.input, cid: '006', switch: enabled };
      runtime.invoke(action);
    }
    expect(setMediaMode).toHaveBeenCalledTimes(2);
    expect(history.map((item) => item.eventName ?? item.phase)).toEqual([
      'request',
      'callback',
      'OnSetMediaModeResult',
      'request',
      'callback',
      'OnSetMediaModeResult',
    ]);
    vi.advanceTimersByTime(1000);
    expect(history).toHaveLength(7);
    expect(history.at(-1)).toMatchObject({ eventName: 'onMediaNotify', data: { count: 1, pcm: 1, typedBytes: 0 } });
    expect(JSON.stringify(history)).not.toContain('private');
  } finally {
    runtime.close();
    delete legacy.ICPSDK;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
