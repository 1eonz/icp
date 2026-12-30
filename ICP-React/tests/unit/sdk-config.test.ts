/** 用内存存储和合成 SDK 验证配置前置校验，不能让错误配置发起连接、刷新或覆盖可用环境。 */
import { afterEach, expect, test, vi } from 'vitest';
import type { Runtime } from '@/contracts/runtime';
import { autoConnect, defaultConfigText, readEnvironment, saveConfigText, savedConfigText } from '@/runtime/sdk/config';

afterEach(() => vi.unstubAllGlobals());

/** 沿用临时联调台的键，必须能读回旧浏览器保存的完整对象。 */
test('旧 JSON 自动连接只初始化一次，不提交登录，保留解码零值和独立证书域名', async () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) });
  expect(savedConfigText()).toBe(defaultConfigText);
  const config = {
    ...JSON.parse(defaultConfigText),
    serverAddress: '127.0.0.1',
    serverDomain: 'local.invalid',
    serverHttpPort: 8002,
    decodeType: 0,
  };
  saveConfigText(JSON.stringify(config));
  expect(JSON.parse(data.get('icp.sdkConfig')!)).toEqual(config);
  const runtime: Runtime = {
    start: vi.fn(),
    close: vi.fn(),
    invoke: vi.fn(),
    load: vi.fn(async () => {}),
    connect: vi.fn(),
  };
  await autoConnect(runtime, savedConfigText());
  expect(runtime.load).toHaveBeenCalledOnce();
  expect(runtime.connect).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      serverAddress: '127.0.0.1',
      serverDomain: 'local.invalid',
      serverHttpPort: '8002',
      decodeType: 0,
      config: expect.objectContaining({ debugMode: 'false', silentConfig: config.silentConfig }),
    }),
  );
  expect(runtime.invoke).not.toHaveBeenCalled();
  expect(readEnvironment(JSON.stringify({ ...config, mode: 'window' }))).not.toHaveProperty('decodeType');
  expect(readEnvironment(defaultConfigText)).not.toHaveProperty('decodeType');
});

test.each([
  '{',
  '[]',
  ...[
    { mode: 'explore_one' },
    { serverAddress: '256.0.0.1' },
    { serverDomain: 'http://example.invalid' },
    { serverHttpPort: 0 },
    { serverWSPort: '65536' },
    { decodeType: '0' },
    { sdkStatusNotify: 0 },
    { password: 'test' },
    { silentConfig: { audio: { token: 'private' } } },
    { silentConfig: { video: { fps: 26 } } },
  ].map((change) => JSON.stringify({ ...JSON.parse(defaultConfigText), ...change })),
])('非法配置不保存、不初始化，第 %# 组', async (text) => {
  const write = vi.fn();
  vi.stubGlobal('localStorage', { setItem: write });
  const runtime: Runtime = { start: vi.fn(), close: vi.fn(), invoke: vi.fn(), load: vi.fn(), connect: vi.fn() };
  await autoConnect(runtime, text);
  expect(() => saveConfigText(text)).toThrow();
  expect(write).not.toHaveBeenCalled();
  expect(runtime.load).not.toHaveBeenCalled();
  expect(runtime.connect).not.toHaveBeenCalled();
});
