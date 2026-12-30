/**
 * 无 React、无 Demo 的本地上级页面。验证经典脚本、ESM、资源及原页端握手。
 * SharedWorker 使用本地端口对端，不包含登录凭据、不申请设备、不启动远端连接。
 */
import { expect, test, type Page } from '@playwright/test';
import { sha256, targets } from '../../build/runtime';
import { installPort, type TestWindow } from './legacy-port';
import { exerciseDeviceRefresh, exerciseSoundQuery } from './sdk-device-query';
import { exerciseCaptureDenial, verifyDecoderFailureNotice } from './sdk-media-failure';
import { exerciseVoiceSubscription } from './sdk-media-subscription';
import { exercisePendingWall } from './sdk-pending';
import { exerciseOpeningWall } from './sdk-opening-wall';
import { measureConferenceWindow } from './sdk-conference';
import { openMonitorHost, verifyMonitorRecovery, verifyMonitorStartup } from './sdk-monitor';
import { verifyConcurrentLoading, verifyStartupFailure } from './sdk-monitor-loading';
import { exerciseBuildFailure, exerciseNativeBuildFailure } from './sdk-build-failure';
import { mediaMessages } from '../../src/sdk/protocol/media-messages';

/** 仅将合成参数交给页端原方法。固定编号来自锁定版 ReqEnum，重复号码、前导零与省略字段不得重写。 */
const operations = [
  { domain: 'voice', method: 'dial', op: 201, input: { to: '00071', 'Answer-Mode': '0' } },
  { domain: 'voice', method: 'release', op: 204, input: { cid: '71' } },
  {
    domain: 'video',
    method: 'dialVideo',
    op: 302,
    input: { to: '00072', playerContainerID: 'playerDiv1', dialVideoParam: { fmt: '720P' } },
  },
  { domain: 'video', method: 'release', op: 305, input: { cid: '72' } },
  { domain: 'group', method: 'joinTalkingGroup', op: 413, input: { grpid: '003' } },
  { domain: 'group', method: 'leaveTalkingGroup', op: 417, input: { cid: '73' } },
  {
    domain: 'conf',
    method: 'joinConf',
    op: 502,
    input: { confId: '004', isVideo: '1', playerContainerID: 'playerDiv1' },
  },
  { domain: 'conf', method: 'exitVideoConf', op: 508, input: { cid: '74' } },
  {
    domain: 'sms',
    method: 'sendDispSMS',
    op: 601,
    input: { dest: '00075', content: ' 本地样例 ', locationshare: '0' },
  },
  { domain: 'gis', method: 'subscribeGIS', op: 701, input: { uelist: [{ isdn: '00076' }, { isdn: '00076' }] } },
  { domain: 'gis', method: 'unsubscribeGIS', op: 702, input: { uelist: [{ isdn: '00076' }] } },
  { domain: 'device', method: 'getVolume', op: 902, input: { cid: '77' } },
];

interface Host extends TestWindow {
  localDispatch: Record<string, Record<string, (input: object) => unknown>>;
  receipts: { op: number; rsp: string }[];
}

/** 原目录结构和 MIME 保持可用。每一份 GET 结果都与服务启动前重算的摘要比对，拒绝预览回填。 */
test('@media-sdk 独立清单可加载，调试工具与其它组合均不可访问', async ({ request }) => {
  const expected: Record<string, string> = JSON.parse(process.env.ICP_TEST_FILES!);
  expect(Object.keys(expected)).toHaveLength(37);
  for (const [name, hash] of Object.entries(expected)) {
    const response = await request.get(name + '?version=probe');
    expect(response.status(), name).toBe(200);
    const body = await response.body();
    expect(sha256(body), name).toBe(hash);
    // 旧上级可能先探测文件长度再实际加载，HEAD 必须与同一版本 GET 的类型、长度一致且不带正文。
    const head = await request.head(name + '?version=probe');
    expect(head.status(), name).toBe(200);
    expect(head.headers()['content-type'], name).toBe(response.headers()['content-type']);
    expect(head.headers()['content-length'], name).toBe(String(body.length));
    expect((await head.body()).length, name).toBe(0);
    await head.dispose();
    if (name.endsWith('.js')) expect(response.headers()['content-type']).toContain('javascript');
    if (name.endsWith('.wasm')) expect(response.headers()['content-type']).toBe('application/wasm');
    await response.dispose();
  }
  for (const name of [
    'index.html',
    'sdk.json',
    'sdk/multi/index.html',
    'sdk/multi/mock-monitor.html',
    'mock/voice.json',
    'ump/standalone/js/msp-plugin.js',
  ])
    expect((await request.get(name)).status()).toBe(404);
});

/** 保留原上级引入顺序、相对脚本和构造器。只有测试宿主 HTML 来自路由，JS 与 WASM 均来自独立产物。 */
async function openHost(
  page: Page,
  baseURL: string,
  mode: 'explore_more' | 'window' | 'wssflow' = 'explore_more',
  soundQuery = false,
) {
  const origin = new URL(baseURL).origin;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.context().route('**/*', (route) => {
    const request = new URL(route.request().url());
    // 纯插件宿主没有免插件播放器或 WASM 预热步骤。隐式依赖、专用线程启动或跨站请求都应使本次测试失败。
    if (mode !== 'explore_more' && /\/(?:msp-plugin\.js|worker\/)/.test(request.pathname)) {
      errors.push('插件模式误加载免插件运行件 ' + request.pathname);
      return route.abort();
    }
    if (request.origin === origin) return route.continue();
    errors.push('站外请求');
    return route.abort();
  });
  await page.context().routeWebSocket('**/*', (ws) => {
    errors.push('非预期连接');
    ws.close();
  });
  await page.addInitScript(installPort, operations.map((item) => item.op).concat(soundQuery ? [901] : []));
  await page.route('**/sdk/multi/host.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><body><div id="playerDiv1"></div></body></html>',
    }),
  );
  await page.goto('sdk/multi/host.html');
  for (const script of [
    'OpenSource/jquery.min.js',
    'amrnb.min.js',
    'yuv-render/msp-yuv-player.umd.js',
    'yuv-render/demo.js',
    'strings_zh.properties.js',
    'strings_en.properties.js',
    'huaweiSDK/ICPSDK_ALL.js',
  ])
    await page.addScriptTag({ url: new URL('js/' + script, page.url()).href });
  const result = await page.evaluate(async (mode) => {
    const host = window as unknown as TestWindow & {
      ICPSDK: new (options: object) => { dispatch: { video: { monitorVideo: unknown; release: unknown } } };
      ready?: string;
    };
    const media = mode === 'explore_more' ? await import(new URL('js/msp-plugin.js', document.baseURI).href) : null;
    Object.assign(host, {
      Config: { i18n: { common: { label: { user: '用户', usernotlogined: '尚未登录' } } } },
    });
    if (media) {
      Object.assign(host, {
        MspPlayer: media.MspPlayer,
        VideoCapture: media.VideoCapture,
        MSP_GLOBAL_WASM_INSTANCE: await media.loadWasm(),
      });
    }
    const sdk = new host.ICPSDK({
      mode,
      serverAddress: '127.0.0.1',
      serverDomain: '',
      serverHttpPort: '8443',
      serverWSPort: '8443',
      mediaType: '2',
      ssl_enable: true,
      ringFlag: '0',
      debugMode: 'false',
      isDemo: false,
      isOpenEventHandle: false,
      demo_wssflow_enable: true,
      videoConfLocalWindow: true,
      sdkStatusNotify: (data: { status: string }) => {
        host.ready = String(data.status);
      },
    });
    // 测试页面自行持有实例的 dispatch，不增加 SDK 导出或改变真实页面的对象关系。
    Object.assign(host, { localDispatch: sdk.dispatch, localConfig: Reflect.get(sdk, 'config'), receipts: [] });
    return [
      typeof sdk.dispatch.video.monitorVideo,
      typeof sdk.dispatch.video.release,
      typeof media?.MspPlayer,
      typeof media?.VideoCapture,
      Boolean(await media?.loadWasm()),
      'React' in window,
    ];
  }, mode);
  const playing = mode === 'explore_more';
  const available = playing ? 'function' : 'undefined';
  expect(result).toEqual(['function', 'function', available, available, playing, false]);
  await expect.poll(() => page.evaluate(() => (window as unknown as { ready?: string }).ready)).toBe('0');
  return errors;
}

/** 共享端口回送本地异步回执。核对旧脚本的同步返回、参数和回调关联，不使用调试台的参数转换。 */
for (const mode of ['explore_more', 'window', 'wssflow'] as const) {
  const title = mode === 'explore_more' ? '按原相对路径握手并加载免插件播放器' : mode + ' 插件无需加载免插件播放器';
  test('@media-sdk 第三方空白宿主' + title, async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!, mode);
    // 同一任务内发起多个调用。回调由 MessageChannel 异步送回，不能依靠全局最后一个回调或 Promise 包装。
    const contract = await page.evaluate((items) => {
      const host = window as unknown as Host;
      const results = items.map(({ domain, method, input, op }) => {
        const param = { ...input, callback: ({ rsp }: { rsp: string }) => host.receipts.push({ op, rsp }) };
        const returned = host.localDispatch[domain]![method]!(param);
        return { empty: returned === undefined, funcId: (param as { funcId?: number }).funcId };
      });
      return { results, immediate: host.receipts.length };
    }, operations);
    expect(contract.immediate).toBe(0);
    const ids = contract.results.map(({ funcId }) => funcId);
    expect(ids.every(Number.isInteger)).toBe(true);
    expect(new Set(ids).size).toBe(operations.length);
    expect(contract.results.every(({ empty }) => empty)).toBe(true);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Host).receipts))
      .toEqual(operations.map(({ op }) => ({ op, rsp: '0' })));
    const requests = await page.evaluate(() => (window as unknown as Host).wireRecords.filter((row) => row.op > 2));
    expect(requests).toEqual(
      operations.map(({ op, input }, i) => ({
        type: 'request',
        op,
        tab: 'local-test-tab',
        funcId: ids[i],
        args: input,
      })),
    );
    const records = await page.evaluate(() => (window as unknown as TestWindow).wireRecords);
    expect(records.find((row) => row.op === 2)?.args?.mode).toBe(mode);
    const ops = records.map((row) => row.op);
    expect(ops.slice(0, 2)).toEqual([1, 2]);
    expect(ops).not.toContain(101);
    expect(errors).toEqual([]);
  });

  /** 目录调用只验证页端和共享端口契约。传入完全合成的参数，不使用样例业务内容或真实信令。 */
  test('@media-sdk 十域 204 个请求倒序回执和三种缺参处理 ' + mode, async ({ page, baseURL }) => {
    // 按需解析锁定版原件，独立宿主当前加载的版本只做被测方，不能同时作为操作号对照。
    const { sdkBusinessBatch } = await import('../baseline/business-requests');
    const items = sdkBusinessBatch().map(({ domain, method, op }, index) => ({
      domain,
      method,
      op,
      rsp: index % 2 ? '-2' : '0',
      input: {
        probe: 'local-business',
        index,
        tag: '000' + index,
        flag: false,
        limit: 0,
        options: { filters: ['0', '2'] },
        memo: null,
      },
    }));
    const errors = await openHost(page, baseURL!, mode);
    // 三个方法具有页端直连或唤起外部程序的路径，绝不提供地址、文件或链接。
    const result = await page.evaluate((batch) => {
      const host = window as unknown as Host;
      const direct = [
        ['auth', 'configSdkserverDNS'],
        ['ai', 'audio2text'],
        ['device', 'checkMSPIsInstall'],
      ] as const;
      const rejected = direct.map(([domain, method]) => {
        const replies: string[] = [];
        const input = { callback: (data: { rsp: string }) => replies.push(String(data.rsp)) };
        const returned = host.localDispatch[domain]![method]!(input);
        return { replies, empty: returned === undefined, assigned: 'funcId' in input };
      });
      // 每种模式各自发完一整批再答复。首项成功且最后到达，保证前面的重复失败都已经过同一端口。
      host.catalogOperations = batch.map(({ op }) => op);
      host.reverseResponses = batch.map(({ rsp }) => rsp);
      const ids = batch.map(({ domain, method, op, input }) => {
        const param = {
          ...input,
          callback: (data: { rsp: string }) => {
            if ('funcId' in data) throw new Error('内部回调编号泄露 ' + op);
            host.receipts.push({ op, rsp: data.rsp });
          },
        };
        const returned = host.localDispatch[domain]![method]!(param);
        if (returned !== undefined) throw new Error('同步返回不符 ' + op);
        return (param as { funcId?: number }).funcId;
      });
      return { rejected, ids, immediate: host.receipts.length };
    }, items);
    expect(result.rejected).toEqual([['-2'], ['-2'], []].map((replies) => ({ replies, empty: true, assigned: false })));
    expect(result.immediate).toBe(0);
    expect(result.ids.every(Number.isInteger)).toBe(true);
    expect(new Set(result.ids).size).toBe(items.length);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Host).receipts))
      .toEqual(items.map(({ op, rsp }) => ({ op, rsp })).reverse());
    const requests = await page.evaluate(() => (window as unknown as Host).wireRecords.slice(2));
    expect(requests).toEqual(
      items.map(({ op, input }, i) => ({
        type: 'request',
        op,
        tab: 'local-test-tab',
        funcId: result.ids[i],
        args: input,
      })),
    );
    expect(errors).toEqual([]);
  });
}

/** 同一号码连续发起两次视频调用，和其它业务一起逆序结束。这里只检验路由，错误码为端口合成值。 */
test('@media-sdk 十二种业务逆序回执与同号重复失败只触发各自的单次回调', async ({ page, baseURL }) => {
  const errors = await openHost(page, baseURL!);
  const batch = [...operations, operations.find(({ op }) => op === 302)!];
  // 第一项最后返回成功，作为所有重复包均已交付的界标。第二次 302 失败，第一次 302 成功。
  const responses = batch.map((_, i) => (i % 2 || i === batch.length - 1 ? '3009' : '0'));
  const immediate = await page.evaluate(
    ({ items, responses }) => {
      const host = window as unknown as Host & { results: { index: number; rsp: string }[] };
      host.results = [];
      host.reverseResponses = responses;
      items.forEach(({ domain, method, input }, index) => {
        host.localDispatch[domain]![method]!({
          ...input,
          callback: ({ rsp }: { rsp: string }) => host.results.push({ index, rsp }),
        });
      });
      return host.results.length;
    },
    { items: batch, responses },
  );
  expect(immediate).toBe(0);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { results: object[] }).results))
    .toEqual(responses.map((rsp, index) => ({ index, rsp })).reverse());
  const ids = await page.evaluate(() =>
    (window as unknown as Host).wireRecords.filter((r) => r.op > 2).map((r) => r.funcId),
  );
  expect(new Set(ids).size).toBe(batch.length);
  expect(errors).toEqual([]);
});

// 仅候选有取消待绘和迟到帧归还逻辑。这里只测页端的连接隔离，不启动真实的 32 只媒体线程。
const pagePath = 'sdk/multi/js/huaweiSDK/ICPSDK_ALL.js';
const hashes = JSON.parse(process.env.ICP_TEST_FILES ?? '{}') as Record<string, string>;
const integrated = process.env.ICP_TEST_INTEGRATED === '1';
if (integrated) {
  /** 实际像素检查允许视口取整相差一行，显式铺满和监控继承全局时应占满 640 行。 */
  test('@media-sdk 会议合成图缺省等比，显式窗口设置和监控全局回退仍生效', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const sizes = await page.evaluate(measureConferenceWindow);
    expect(sizes).toHaveLength(5);
    for (const [index, size] of sizes.entries()) {
      expect(size.edges).toBe(true);
      if (index === 2 || index === 4) expect(size).toEqual({ top: 0, bottom: 0, height: 640, edges: true });
      else {
        expect(Math.abs(size.height - (927 * 9) / 16)).toBeLessThanOrEqual(1);
        expect(Math.abs(size.top - size.bottom)).toBeLessThanOrEqual(2);
      }
    }
    expect(errors).toEqual([]);
  });

  /** 通过真实上级页的直接入口和 util 转发交替操作，核验同步返回、两次翻转及原号释放。 */
  test('@media-sdk P2-3 监控控制保留同步校验、暂停恢复及释放后的回调', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const before = await page.evaluate(() => {
      const { noplugin, util } = (window as unknown as Host).localDispatch;
      const results: string[] = [];
      const callback = ({ rsp }: { rsp: string }) => results.push(rsp);
      noplugin!.pauseMonitorVideo!({ cid: '42', opType: 'pause', callback });
      // 仅给当前页端同步虚构登录信息，不向业务端口发送登录。独立宿主不补日志或编号校验方法。
      util!.getSessionID!({ value: { isdn: 'local', session: 'test' } });
      for (const cid of ['x', 42, '0042', '2147483648', '0', '2147483647', '42']) {
        noplugin!.pauseMonitorVideo!({ cid, opType: 'play', callback });
      }
      return results;
    });
    expect(before).toEqual(['-3', '-2', '-2', '-2', '-2', '-7', '-7', '-7']);
    const { probe, read } = await openMonitorHost(page, '暂停恢复', 1);
    try {
      await expect.poll(async () => (await read()).visible, { timeout: 15000 }).toBe(1);
      const result = await probe.evaluate((host) => host.control());
      expect(result).toEqual({
        responses: [
          { rsp: '0', desc: '' },
          { rsp: '-2', desc: 'pauseMonitorVideo: The monitoring video has been paused' },
          { rsp: '0', desc: '' },
          { rsp: '-2', desc: 'pauseMonitorVideo: The monitoring video is playing' },
        ],
        paused: [true, true, false, false],
        synchronous: true,
      });
      await probe.evaluate((host) => host.release());
      await expect.poll(() => page.workers().length).toBe(0);
      await expect.poll(async () => (await read()).closed).toEqual(['0']);
      const after = await probe.evaluate((host) => host.control());
      expect(after.synchronous).toBe(true);
      expect(after.responses.map((item) => item.rsp)).toEqual(['-7', '-7', '-7', '-7']);
      expect((await read()).signals).toEqual([
        [301, undefined],
        [305, '42'],
      ]);
      expect(errors).toEqual([]);
    } finally {
      if (!page.isClosed()) await probe.evaluate((host) => host.dispose());
      await probe.dispose();
    }
  });

  /** 1006 讲话人仍可保留纯上行连接。暂停和恢复均要立即失败，随后仍由原话权通知驱动重试。 */
  test('@media-sdk P2-3 纯上行组呼没有播放器时两次控制各失败一次且不关闭连接', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const result = await page.evaluate(exerciseCaptureDenial, 'monitor' as const);
    expect(result.controls).toEqual([
      { rsp: '-7', desc: 'pauseMonitorVideo: The monitor does not exist' },
      { rsp: '-7', desc: 'pauseMonitorVideo: The monitor does not exist' },
    ]);
    expect(result).toMatchObject({ requests: 2, starts: 0, connected: true, retired: 1 });
    expect(result.notices).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  /** 内置枚举捕获拒绝后的空数组不能误触相机，下一轮正常刷新须归还两种临时音视频轨道。 */
  test('@media-sdk P2-2 登录刷新只在枚举成功后读取相机能力并归还临时轨道', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const result = await page.evaluate(exerciseDeviceRefresh);
    expect(result).toEqual({
      failed: { list: [0, 0, null, null, null], requested: ['audio'], stopped: ['audio'] },
      restored: [1, 1, 960, 540, 25],
      requested: ['audio', 'audio', 'video', 'audio'],
      stopped: ['audio', 'audio', 'video', 'audio'],
      count: 3,
    });
    expect(errors).toEqual([]);
  });

  /** 指定 901 请求才由本地共享端口模拟免插件 39 号查询，检查订阅在失败后仍可用。 */
  test('@media-sdk P2-2 设备枚举拒绝、成功空列表和正常话筒按同一事件登记返回', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!, 'explore_more', true);
    const result = await page.evaluate(exerciseSoundQuery);
    const eventName = 'OnGetSoundDeviceResult';
    const empty = { mic: [], speaker: [] };
    expect(result).toEqual({
      raw: JSON.stringify({ videoDevices: [], audioDevices: [] }),
      requests: 3,
      calls: 4,
      selections: 4,
      receipts: ['0', '0', '0'],
      events: [
        { eventName, rsp: '-1', value: empty },
        { eventName, rsp: '0', value: empty },
        { eventName, rsp: '0', value: { mic: [{ kind: 'audioinput', label: 'dev', deviceId: 'mic' }], speaker: [] } },
      ],
    });
    expect(errors).toEqual([]);
  });

  /** 两个订阅者各收到两包，关闭后第五包只播放。使用真实页端解码器和旧 register 的字符串事件键。 */
  test('@media-sdk 公开媒体订阅支持纯语音重注册、换权与关闭', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    expect(await page.evaluate(exerciseVoiceSubscription)).toEqual({ counts: [2, 2], invalid: 0, retired: 1 });
    expect(errors).toEqual([]);
  });

  /** 公开事件注册使用真实多窗口路由，不能用测试直接填充函数表代替。 */
  test('@media-sdk P1-3 拒绝麦克风后通过公开订阅收到两次独立失败', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const result = await page.evaluate(exerciseCaptureDenial, 'group' as const);
    const notice = { eventName: 'onMediaNotify', rsp: '-1', value: { cid: '0016', desc: '用户拒绝访问媒体设备' } };
    expect(result).toEqual({
      requests: 2,
      starts: 0,
      connected: true,
      retired: 1,
      controls: [],
      notices: [notice, notice],
    });
    expect(errors).toEqual([]);
  });

  /** 会议被拒绝使用本地输入，仍可在同一公开注册下接收下行，挂断后清理收包和解码两端。 */
  test('@media-sdk 会议采集权限拒绝后保留下行和握手期订阅', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const result = await page.evaluate(exerciseCaptureDenial, 'conference' as const);
    expect(result).toEqual({
      requests: 1,
      starts: 0,
      connected: true,
      retired: 2,
      controls: [],
      notices: [
        {
          eventName: 'onMediaNotify',
          rsp: '-1',
          value: { cid: '0016', desc: '用户拒绝访问媒体设备', playerContainerID: 'playerDiv1' },
        },
        { eventName: 'onMediaNotify', rsp: '0', value: { cid: '0016', format: 'H264', data: Int8Array.of(1, 2, 3) } },
      ],
    });
    expect(errors).toEqual([]);
  });

  test('@media-sdk P1-4 两代解码线程退出只通知一次并等待上级原号关闭', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    await verifyDecoderFailureNotice(page);
    expect(errors).toEqual([]);
  });

  // 共享请求超时与单路实例化超时走不同的降级路径，均使用浏览器实际计时与相同的初始呼叫编号。
  for (const scenario of [
    '首次 503',
    '下载中挂断',
    '一路先退',
    '一路拒绝实例化',
    '共享下载超时',
    '一路超时后迟到失败',
  ] as const) {
    test('@media-sdk 监控加载隔离 ' + scenario, async ({ page, baseURL }) => {
      test.setTimeout(45000);
      const errors = await openHost(page, baseURL!);
      await verifyStartupFailure(page, scenario);
      expect(errors).toEqual([]);
    });
  }
  for (const scenario of [
    '断线恢复',
    '首次握手失败',
    '首次构造失败',
    '收包线程运行异常',
    '释放不重拨',
    '重建耗尽通知上级',
    '拆窗后断线',
  ] as const) {
    test('@media-sdk 监控按原 cid 关闭 ' + scenario, async ({ page, baseURL }) => {
      test.setTimeout(45000);
      const errors = await openHost(page, baseURL!);
      await verifyMonitorRecovery(page, scenario);
      expect(errors).toEqual([]);
    });
  }

  // 并发启动仅在专项中运行。普通回归不主动占用多份 WASM 堆，16 路整链沿用 wall16 的独立预检。
  const startup = process.env.ICP_MONITOR_STARTUP;
  if (startup === '4' || startup === '9') {
    // 加载组受同样的逐档内存预检保护，和出图后断线的场景分开命名，便于独立复测并定位哪一步超时。
    for (const scenario of ['一路先退', '一路拒绝实例化', '共享下载超时', '一路超时后迟到失败'] as const) {
      test('@media-sdk 监控并发加载专项 ' + scenario, async ({ page, baseURL, browserName }) => {
        test.setTimeout(120000);
        const errors = await openHost(page, baseURL!);
        await verifyConcurrentLoading(page, Number(startup), browserName, hashes, scenario);
        expect(errors).toEqual([]);
      });
    }
    // 断线后在媒体表为空和已经重新握手两个时刻，从旧上级入口关闭。两组均等过原超时再检查。
    for (const timing of ['重试间隔原号关闭', '重建等首帧原号关闭'] as const) {
      test('@media-sdk 监控并发取消专项 ' + timing, async ({ page, baseURL, browserName }) => {
        test.setTimeout(120000);
        const errors = await openHost(page, baseURL!);
        await verifyMonitorStartup(page, Number(startup), browserName, hashes, timing);
        expect(errors).toEqual([]);
      });
    }
    for (const fault of [undefined, '断线恢复', '释放不重拨'] as const) {
      test('@media-sdk 监控并发启动专项 ' + (fault ?? '冷启动'), async ({ page, baseURL, browserName }) => {
        test.setTimeout(120000);
        const errors = await openHost(page, baseURL!);
        await verifyMonitorStartup(page, Number(startup), browserName, hashes, fault);
        expect(errors).toEqual([]);
      });
    }
  }
}
if (hashes[pagePath] && hashes[pagePath] !== targets.get(pagePath)?.sha256) {
  /**
   * 只给真实 RTP 专用线程装本地套接字替身，既不模拟停止分支，也不向外建连。
   * 停在消息 3 已送达而解码就绪 11 还没到的位置。手动扣住私有放行信号以区分网络关闭与端口拆除。
   */
  test('@media-sdk 解码启动中先关闭网络再等待本地数据端口', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    await page.route('**/sdk/multi/stop-host.js', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `
          // 不派发 onopen，无首包、真实 WebSocket 或设备。close 只观察已撤下接收回调和清空缓存的时机。
          self.MozWebSocket = self.WebSocket = class {
            close() {
              self.postMessage({ closed: true, detached: this.onmessage === null, buffered: this.msgBuffer.length });
            }
          };
          importScripts('js/worker/rtp.handle.worker.js');
        `,
      }),
    );
    const result = await page.evaluate(async (types) => {
      const worker = new Worker('stop-host.js');
      const media = new MessageChannel();
      const control = new MessageChannel();
      const order: string[] = [];
      try {
        const stopped = new Promise<unknown>((resolve, reject) => {
          worker.onerror = () => reject(new Error('本地 RTP 线程装载失败'));
          worker.onmessage = ({ data }) => {
            order.push('网络关闭');
            resolve(data);
          };
        });
        const acknowledged = new Promise<unknown>((resolve) => {
          control.port1.onmessage = ({ data }) => {
            order.push('停止确认');
            resolve(data);
          };
        });
        worker.postMessage({ type: types.INIT_MESSAGE_CHANNEL, port: media.port2 }, [media.port2]);
        worker.postMessage({
          type: types.CREATE_WEBSOCKET_TO_BDC,
          websocketParam: { wssUrl: 'wss://127.0.0.1:8443', type: 'audioAndVideo', cid: 4103 },
        });
        worker.postMessage({ type: types.CMD_STOP }, [control.port2]);
        const socket = await stopped;
        // 让已经排队的提前回报有机会送达，避免跨通道消息顺序偶然使同时关闭看起来符合预期。
        await new Promise((resolve) => setTimeout(resolve, 60));
        order.push('解码退出');
        control.port1.postMessage(true);
        return { socket, ok: await acknowledged, order };
      } finally {
        media.port1.close();
        control.port1.close();
        worker.terminate();
      }
    }, mediaMessages.DATA_TYPE);
    expect(result).toEqual({
      socket: { closed: true, detached: true, buffered: 0 },
      order: ['网络关闭', '解码退出', '停止确认'],
      ok: true,
    });
    await expect.poll(() => page.workers().length).toBe(0);
    expect(errors).toEqual([]);
  });

  /** 逐个截断两只线程、管道、两端握手和首次建连，确认抛出同一异常且未发送多余命令。 */
  test('@media-sdk 建链返回前抛错只关闭已创建的专用线程与端口', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const rows = await page.evaluate(exerciseBuildFailure);
    const steps = ['rtp', 'decoder', 'channel', 'port1', 'port2', 'socket'];
    expect(rows.map((row) => row.fault)).toEqual([...steps, 'cleanup']);
    for (const [index, row] of rows.entries()) {
      expect(row.same, row.fault).toBe(true);
      expect(row.steps, row.fault).toEqual(steps.slice(0, index + 1));
      expect(row.sent, row.fault).toEqual([3, 3, 4].slice(0, Math.max(0, index - 2)));
      const closed = steps.slice(0, Math.min(2, index));
      if (index >= 3) closed.push('port1', 'port2');
      expect.soft(row.closed, row.fault).toEqual(closed);
    }
    expect(errors).toEqual([]);
  });

  /** 使用真实浏览器分别转移零个、一个和两个端点后失败，既查 terminate 次数也查实际线程列表。 */
  test('@media-sdk 建链返回前原生 DataCloneError 保留异常且退出两只线程', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const roles = ['rtp', 'decoder'];
    for (const [index, fault] of (['rtp', 'decoder', 'socket'] as const).entries()) {
      const result = await page.evaluate(exerciseNativeBuildFailure, fault);
      expect(result, fault).toEqual({ created: roles, stopped: roles, sent: roles.slice(0, index), same: true });
      // 构造后同步 terminate 的线程有时尚未在调试协议登记。先让出任务，避免把刚创建时的空列表当作退出。
      await page.waitForTimeout(100);
      await expect.poll(() => page.workers().length, { message: fault }).toBe(0);
    }
    expect(errors).toEqual([]);
  });

  /** 实际页端处理合成媒体，通知可同步断开连接，消费期间增减窗口不能跳过幸存者或向新窗口误投。 */
  test('@media-sdk 透传中挂断和同一连接消费时增减窗口', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const result = await page.evaluate(exercisePendingWall, { mode: 'consumers' as const, integrated });
    expect(result).toEqual({
      callbacks: ['通知1', '播放1', '通知2', '通知3', '通知4'],
      audio: ['甲3', '乙3', '乙4', '新4'],
      video: ['甲5', '乙5', '乙6', '新6'],
      software: ['甲7', '乙7', '乙8', '新8'],
      actions: integrated ? ['131/5', '131/6', '130/7', '130/8', '101'] : ['130/7', '130/8', '101'],
      retired: 4,
      closed: integrated ? 2 : 6,
    });
    expect(errors).toEqual([]);
  });

  /** 真实页端在一批绘制结束后报告唯一的首个异常，确认仍须在最后一个有效窗口返回之后发生。 */
  test('@media-sdk 软件帧首窗绘制异常不阻断同批其余窗口，下一批可恢复', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const result = await page.evaluate(exercisePendingWall, 'fault' as const);
    expect(result).toEqual({
      draws: ['甲1', '乙1', '丙1', '甲2', '乙2', '丙2', '新2'],
      accepted: [0, 0, 0, 1, 1, 1, 1],
      // 源码版将单窗错误交给原 GL 恢复入口，不能冒泡成整页异常。两批绘制与回执次数均须一致。
      failures: integrated ? [] : [true],
      actions: ['130/1', '130/2', '101'],
      retired: 2,
    });
    await expect.poll(() => errors).toEqual(integrated ? [] : ['第一窗模拟绘制异常']);
  });

  /** 两代十六路监控均停在播放器登记之前，覆盖主动挂断、迟到的异步返回与换页。 */
  test('@media-sdk 十六路监控等待时逆序撤销，原位重开再换页', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const types = mediaMessages.DATA_TYPE;
    const result = await page.evaluate(exerciseOpeningWall, {
      open: types.WEBSOCKET_TO_BDC_GET_ONPEN,
      stop: types.CMD_STOP,
      decoder: types.INIT_WORKER_VIDEO_DECODER,
      encoder: types.INIT_CAMERA_VIDEO_ENCODER,
    });
    expect(result).toEqual({
      dom: 16,
      decode: 16,
      overlapping: 16,
      active: 16,
      created: 64,
      stoppedOnce: 64,
      acknowledgements: 32,
      initialized: 0,
      owned: 16,
    });
    expect(errors).toEqual([]);
  });

  /** 四路解码器投递失败、四路挂载失败。原地补回八路期间，不允许重建或结束另外八路。 */
  test('@media-sdk 十六路监控半数启动失败，同号补回不影响其余画面', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const types = mediaMessages.DATA_TYPE;
    const result = await page.evaluate(exerciseOpeningWall, {
      open: types.WEBSOCKET_TO_BDC_GET_ONPEN,
      stop: types.CMD_STOP,
      decoder: types.INIT_WORKER_VIDEO_DECODER,
      encoder: types.INIT_CAMERA_VIDEO_ENCODER,
      failSetup: true,
    });
    expect(result).toEqual({
      pending: 8,
      unchanged: 8,
      active: 16,
      playersStopped: 24,
      stopCalls: 24,
      initialized: 20,
      created: 48,
      stoppedOnce: 48,
      acknowledgements: 44,
      empty: 16,
    });
    expect(errors).toEqual([]);
  });

  test('@media-sdk 十六路软件帧交付时断链，迟到确认只回旧连接', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const result = await page.evaluate(exercisePendingWall, { mode: 'software' as const, integrated });
    expect(result).toEqual({ pendingBytes: integrated ? 0 : 49766400, released: 16, redrawn: 16, retired: 64 });
    expect(errors).toEqual([]);
  });

  test('@media-sdk 十六路 115 撤销后同号重开，首位消费者同步断链不影响第二位', async ({ page, baseURL }) => {
    const errors = await openHost(page, baseURL!);
    const result = await page.evaluate(exercisePendingWall, { mode: 'video' as const, integrated });
    expect(result).toEqual(
      integrated
        ? { draws: 64, retired: 64, stopped: 32, stale: 0 }
        : { released: 16, redrawn: 16, retired: 64, stopped: 32, stale: 0 },
    );
    expect(errors).toEqual([]);
  });
}
