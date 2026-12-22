/** 多窗口兼容基线的消息测试，供 verify.ts 加载。线程使用真实模块，登录数据只在内存中合成。 */
import assert from 'node:assert/strict';
import type { Page } from '@playwright/test';

/**
 * 在同一 Worker 通道记录 132、WASM 的实际初始化参数和完成标志，避免用不同端口推测发送次序。
 * integrated 只区分原生初始化失败后的行为。旧树保留解复用，组合版当场启用 WASM 视频解码。
 */
export async function checkDecode(page: Page, integrated = false) {
  for (const mode of ['software', 'hardware', 'failed', 'wasm', 'recovered', 'degrade']) {
    const { messages, starts } = await page.evaluate(async (mode) => {
      const worker = new Worker('/video.play.worker.js?' + mode, { type: 'module' });
      const channel = new MessageChannel();
      const messages: number[][] = [];
      const starts: { native: number; preceding: number }[] = [];
      const seen = { messages, starts };
      let timer = 0;
      try {
        return await new Promise<typeof seen>((resolve, reject) => {
          timer = window.setTimeout(() => reject(new Error('解码初始化未完成 ' + mode)), 6000);
          worker.onerror = (event) => reject(new Error(event.message));
          worker.onmessage = ({ data }) => {
            if (data.type === 132) messages.push([data.type, data.cid, data.tier]);
            if (data.testInit) starts.push({ native: data.native, preceding: messages.length });
            // 合成 WASM 在原 Worker 初始化尾部回传标志，不与真正的协议编号混用。
            if (mode === 'degrade') {
              if (data.type === 128) {
                messages.push([data.type, data.cid]);
                resolve(seen);
              }
            } else if (mode === 'recovered' ? data.testRecovered : data.testEnd) resolve(seen);
          };
          worker.postMessage({ type: 3, port: channel.port1 }, [channel.port1]);
          const wasm = mode === 'wasm';
          worker.postMessage({
            type: 1,
            cid: 37,
            mspPlayConfig: {
              decodeMode: wasm ? 0 : 1,
              useWebcodecs: !wasm,
              videoPtType: 102,
              systemType: 'windows',
            },
          });
        });
      } finally {
        clearTimeout(timer);
        channel.port2.close();
        worker.terminate();
      }
    }, mode);
    // 运行中逐级降档仍必须在 132/2 后收到 128；首次探测失败时还未注册 WASM，无需换线程。
    const fallback = integrated && mode === 'failed';
    const expected: number[][] = [];
    if (['software', 'recovered', 'degrade'].includes(mode)) expected.push([132, 37, 1]);
    if (fallback) expected.push([132, 37, 2]);
    if (mode === 'degrade') expected.push([132, 37, 2], [128, 37]);
    assert.deepEqual(messages, expected, mode);
    // _InitDecoder 首参 0 表示 WASM 负责解码，1 表示解复用后交给浏览器。各场景只初始化一次。
    assert.deepEqual(starts, [{ native: mode === 'wasm' || fallback ? 0 : 1, preceding: fallback ? 1 : 0 }], mode);
  }
  console.log('解码线程四种起播、重建恢复和逐级降档顺序通过');
}

/** 页面保留真实 sendMsg2ShareWorker 和 onmessage；仅替换外部端口与 Demo 注册函数。 */
export async function checkCallbacks(page: Page) {
  const result = await page.evaluate(() => {
    type Call = { callback: () => void; funcId?: number };
    const sdk = window as unknown as {
      ICPSDK: new (config: object) => { userInfo: Record<string, unknown> };
      isInit: boolean;
      tabPageId?: string;
      ReqEnum: { REGISTER: { EVENTREGISTER: number } };
      sendMsg2ShareWorker: (type: string, op: number, param: Call) => void;
    };
    const sent: number[] = [];
    const registered: boolean[] = [];
    const port = {
      onmessage: null as unknown as (event: { data: string }) => void,
      postMessage([text]: string[]) {
        sent.push(JSON.parse(text!).operateId);
      },
    };
    // 只拦截外部共享线程和 Demo 回调，编号分配、事件分类和释放均由实际页面端执行。
    Object.assign(window, {
      SharedWorker: class {
        port = port;
      },
      registerEvent() {
        registered.push(sdk.isInit);
      },
    });
    const instance = new sdk.ICPSDK({
      serverAddress: '127.0.0.1',
      mode: 'explore_more',
      isDemo: true,
      sdkStatusNotify() {},
    });
    const send = (message: object) => port.onmessage({ data: JSON.stringify(message) });
    // 即使字段碰巧含有旧函数还原器的关键字，也必须按普通数据处理，不得走其原文错误日志。
    const context = {
      session: 'private-synthetic-function',
      ws: '127.0.0.1,1234',
      param: 'private-synthetic',
      isdn: '700',
    };
    send({ type: 'loginContext', value: JSON.stringify(context) });
    send({ type: 'loginContext', value: 'malformed' });
    const restored = Object.entries(context).every(([key, value]) => instance.userInfo[key] === value);
    const early = [sent.length, !!sdk.tabPageId, sdk.isInit];
    send({ tabPageId: 'local-2', value: {} });
    send({ value: { funcId: 'sdkStatusNotify', status: '1' } });
    let once = 0;
    let ongoing = 0;
    const request: Call = { callback: () => once++ };
    const event: Call = { callback: () => ongoing++ };
    sdk.sendMsg2ShareWorker('query', 700, request);
    sdk.sendMsg2ShareWorker('event', sdk.ReqEnum.REGISTER.EVENTREGISTER, event);
    for (const funcId of [request.funcId, event.funcId, request.funcId, event.funcId]) {
      // 普通应答中同名的字符串不应被误判成推送。
      send({ value: { funcId, detail: 'loginContext' } });
    }
    return { restored, early, registered, sent, ids: [request.funcId, event.funcId], once, ongoing };
  });
  assert.deepEqual(result, {
    restored: true,
    early: [1, false, false],
    registered: [true],
    sent: [1, 2, 700, 1001],
    ids: [1000, 1001],
    once: 1,
    ongoing: 2,
  });
  console.log('后加入窗口的上下文、初始化次序、单次和持续回调通过');
}
