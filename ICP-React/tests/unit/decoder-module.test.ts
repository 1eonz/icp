/**
 * 页内共享编译结果与单线程工厂的配对测试。只替换下载、时钟和外部线程入口，
 * 真实 MessageChannel 传送不可变的 WebAssembly.Module，浏览器专项另跑正式 sdk.wasm。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { postDecoderInit, releaseDecoderModule } from '@/sdk/noplugin/lifecycle/page-module';
import { stopMediaWorker } from '@/sdk/noplugin/lifecycle/worker-stop';
import { decoderModuleLoader } from '@/sdk/noplugin/lifecycle/decoder-module';
import { createWorkerCodec } from '@/sdk/noplugin/lifecycle/worker-codec';

// 最小测试程序只有一页内存和一个导出 memory，不含业务代码。便于按实例验证同一模块没有共用状态。
const binary = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 5, 3, 1, 0, 1, 7, 10, 1, 6, 109, 101, 109, 111, 114, 121, 2, 0,
]);
const base = 'https://example.invalid/portal/sdk/multi/';
const file = base + 'js/worker/wasm/sdk.wasm';
const controls: (() => void)[] = [];

/** 即使断言被打断，也要撤销本例中仍在观察的编译或消息端口，防止后一个用例复用旧模块。 */
afterEach(() => {
  for (const stop of controls.splice(0)) stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** 每个请求创建独立响应体，避免第二次消费同一份字节而误报编译失败。 */
function response(mime = 'application/wasm') {
  return new Response(binary, { headers: { 'content-type': mime } });
}

/** 代替旧加载器的工厂只实现 instantiateWasm 约定。直接加载路径使用独立实例并另外计数。 */
function setup() {
  const fetch = vi.fn<(url: string, settings: RequestInit) => Promise<Response>>(async () => response());
  vi.stubGlobal('window', { location: new URL(base), fetch });
  vi.stubGlobal('document', { baseURI: base });
  vi.stubGlobal('self', { location: new URL('js/worker/video.play.worker.js', base) });
  vi.stubGlobal('fetch', fetch);
  const original = vi.fn(async () => (await WebAssembly.instantiate(binary)).instance);
  // 胶水一旦接收实例就可开辟内存及安装运行时，和外层 Promise 是否被接受需要分别验证。
  const accepted = vi.fn<(instance: WebAssembly.Instance) => void>();
  /** 模拟一次真实的端口交接，页端消息字段仍由原调用者持有。 */
  function open() {
    const start = decoderModuleLoader<WebAssembly.Instance>((options) => {
      if (!options) return original();
      return new Promise((resolve) => {
        options.instantiateWasm({}, (instance) => {
          accepted(instance);
          resolve(instance);
        });
      });
    });
    const post = vi.fn((_message: object, ports?: MessagePort[]) => start.attach(ports?.[0]));
    const worker = { postMessage: post } as unknown as Worker;
    const command = { type: 1, cid: 1, mspPlayConfig: {}, debug: false };
    postDecoderInit(worker, command);
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0]![0]).toBe(command);
    const stop = () => {
      releaseDecoderModule(worker);
      start.stop();
    };
    controls.push(stop);
    return { start, post, stop, worker };
  }
  return { fetch, original, accepted, open };
}

/** 16 个端口在发起实际解码前没有下载。所有连接离开后再次发起才可申请新一代编译。 */
test('16 路仅编译一次，内存逐路隔离，单路自愈不复用旧堆', async () => {
  const { open, fetch, original } = setup();
  const streams = Array.from({ length: 16 }, open);
  expect(fetch).not.toHaveBeenCalled();
  const instances = await Promise.all(streams.map((item) => item.start.load()));
  expect(fetch).toHaveBeenCalledExactlyOnceWith(file, { credentials: 'same-origin', signal: expect.any(AbortSignal) });
  expect(original).not.toHaveBeenCalled();
  const heaps = instances.map((instance) => (instance!.exports.memory as WebAssembly.Memory).buffer);
  expect(new Set(heaps).size).toBe(16);
  heaps.forEach((heap, index) => (new Uint8Array(heap)[0] = index + 1));
  expect(heaps.map((heap) => new Uint8Array(heap)[0])).toEqual(Array.from({ length: 16 }, (_, index) => index + 1));
  const retry = await streams[0]!.start.load();
  expect(new Uint8Array((retry!.exports.memory as WebAssembly.Memory).buffer)[0]).toBe(0);
  for (const entry of streams) entry.stop();
  expect(fetch).toHaveBeenCalledOnce();
  expect(await open().start.load()).toBeInstanceOf(WebAssembly.Instance);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('同时等待时只关闭一路不 abort，最后一路退出撤销未完成的下载，同地址立即可重开', async () => {
  const { open, fetch, original } = setup();
  let resume!: (reply: Response) => void;
  fetch.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resume = resolve;
      }),
  );
  const streams = [open(), open()];
  const pending = streams.map(({ start }) => start.load());
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  const signal = fetch.mock.calls[0]![1].signal!;
  streams[0]!.stop();
  expect(signal.aborted).toBe(false);
  expect(await pending[0]).toBeUndefined();
  streams[1]!.stop();
  expect(signal.aborted).toBe(true);
  expect(await pending[1]).toBeUndefined();
  const next = open().start.load();
  resume(response());
  expect(await next).toBeInstanceOf(WebAssembly.Instance);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(original).not.toHaveBeenCalled();
});

test.each(['503', '拒绝', '无效二进制'])('共享加载%s只影响本轮，下一路重新请求并可复用', async (fault) => {
  const { open, fetch, original } = setup();
  if (fault === '503') fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  else if (fault === '拒绝') fetch.mockRejectedValueOnce(new Error('下载被阻止'));
  else fetch.mockResolvedValueOnce(new Response('无效内容'));
  expect(await open().start.load()).toBeInstanceOf(WebAssembly.Instance);
  expect(original).toHaveBeenCalledOnce();
  expect(await open().start.load()).toBeInstanceOf(WebAssembly.Instance);
  expect(await open().start.load()).toBeInstanceOf(WebAssembly.Instance);
  expect(original).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('非标准 MIME 仍使用同一份响应，某一路实例化失败不影响其它路或缓存', async () => {
  const { open, fetch, original } = setup();
  fetch.mockResolvedValueOnce(response('application/octet-stream'));
  const instantiate = vi.spyOn(WebAssembly, 'instantiate').mockRejectedValueOnce(new Error('单路拒绝实例化'));
  expect(await open().start.load()).toBeInstanceOf(WebAssembly.Instance);
  instantiate.mockRestore();
  expect(await open().start.load()).toBeInstanceOf(WebAssembly.Instance);
  expect(original).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledOnce();
});

test('跨域、Worker 地址不匹配、端口未送达都有独立退路，不能在主页面按任意地址取文件', async () => {
  const { open, fetch, original } = setup();
  vi.stubGlobal('document', { baseURI: 'https://other.invalid/' });
  const cross = open();
  expect(cross.post.mock.calls[0]).toHaveLength(1);
  await cross.start.load();
  vi.stubGlobal('document', { baseURI: base });
  vi.stubGlobal('self', { location: new URL('js/other/video.play.worker.js', base) });
  await open().start.load();
  vi.useFakeTimers();
  const channel = new MessageChannel();
  const missing = decoderModuleLoader(original);
  missing.attach(channel.port2);
  const pending = missing.load();
  await vi.advanceTimersByTimeAsync(5999);
  expect(original).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(await pending).toBeInstanceOf(WebAssembly.Instance);
  missing.stop();
  channel.port1.close();
  expect(original).toHaveBeenCalledTimes(3);
  expect(fetch).not.toHaveBeenCalled();
});

/** 原生实例化不支持中途撤销。过期的成功不能交给旧胶水，过期的失败也不能清掉新一代在用的代码。 */
test.each(['超时后失败', '超时后成功', '取消后失败'])('同一路实例化%s，不再下载或安装过期堆', async (fault) => {
  vi.useFakeTimers();
  const { open, fetch, original, accepted } = setup();
  const { start } = open();
  const waiting = vi.fn(start.load);
  const codec = createWorkerCodec(waiting, 8000);
  const obsolete = (await WebAssembly.instantiate(binary)).instance;
  let finish!: () => void;
  let reportStart!: () => void;
  const started = new Promise<void>((resolve) => {
    reportStart = resolve;
  });
  const instantiate = vi.spyOn(WebAssembly, 'instantiate').mockImplementationOnce(
    () =>
      new Promise<WebAssembly.Instance>((resolve, reject) => {
        finish = () => (fault === '超时后成功' ? resolve(obsolete) : reject(new Error('旧代实例化失败')));
        reportStart();
      }),
  );

  const first = codec.get();
  await started;
  // 同时覆盖超时后已有可用新实例、主动复位后下一次初始化尚未开始两个窗口。
  const cancelled = fault === '取消后失败';
  if (!cancelled) await vi.advanceTimersByTimeAsync(8000);
  codec.reset();
  expect(await first).toBe(cancelled ? undefined : 'WASM_LOAD_TIMEOUT');
  if (!cancelled) expect(await codec.get()).toBeInstanceOf(WebAssembly.Instance);
  finish();
  // 等真正异步的工厂结束。只等 get() 的超时结果会在旧任务重新请求文件之前就错误地通过。
  await waiting.mock.results[0]!.value;
  expect(original).not.toHaveBeenCalled();
  expect(accepted.mock.calls.some(([instance]) => instance === obsolete)).toBe(false);
  codec.reset();
  expect(await codec.get()).toBeInstanceOf(WebAssembly.Instance);
  expect(accepted).toHaveBeenCalledTimes(cancelled ? 1 : 2);
  expect(instantiate).toHaveBeenCalledTimes(cancelled ? 2 : 3);
  expect(fetch).toHaveBeenCalledOnce();
  expect(original).not.toHaveBeenCalled();
});

/** 复位早于共享响应时，原端口只有一次应答机会。重复发问将覆盖旧监听器，遗留定时器和未完成任务。 */
test('下载期间连续复位，只有最新一代使用同一个端口结果', async () => {
  vi.useFakeTimers();
  const { open, fetch, original, accepted } = setup();
  const { start, post, stop } = open();
  const waiting = vi.fn(start.load);
  const codec = createWorkerCodec(waiting, 8000);
  const send = vi.spyOn(post.mock.calls[0]![1]![0]!, 'postMessage');
  let resume!: (value: Response) => void;
  fetch.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resume = resolve;
      }),
  );
  const first = codec.get();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  codec.reset();
  const second = codec.get();
  codec.reset();
  const latest = codec.get();
  expect(await first).toBeUndefined();
  expect(await second).toBeUndefined();
  expect(send).toHaveBeenCalledExactlyOnceWith(file);
  resume(response());
  expect(await latest).toBeInstanceOf(WebAssembly.Instance);
  expect(await waiting.mock.results[0]!.value).toBeUndefined();
  expect(await waiting.mock.results[1]!.value).toBeUndefined();
  expect(accepted).toHaveBeenCalledOnce();
  expect(send).toHaveBeenLastCalledWith(true);
  expect(send).toHaveBeenCalledTimes(2);
  expect(original).not.toHaveBeenCalled();
  stop();
  expect(vi.getTimerCount()).toBe(0);
});

/** 第一次请求迟迟不返回时页面独立终止，第二次同地址编译不依赖第一代的迟到结果。 */
test('共享下载超时后仍能从原工厂出图，后续连接可以重新编译', async () => {
  vi.useFakeTimers();
  const { open, fetch, original } = setup();
  let confirm!: () => void;
  const started = new Promise<void>((resolve) => {
    confirm = resolve;
  });
  fetch.mockImplementationOnce(
    (_url, options) =>
      new Promise((_, reject) => {
        options.signal!.addEventListener('abort', () => reject(new Error('超时取消')), { once: true });
        confirm();
      }),
  );
  const pending = open().start.load();
  await started;
  await vi.advanceTimersByTimeAsync(5499);
  expect(fetch.mock.calls[0]![1].signal!.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch.mock.calls[0]![1].signal!.aborted).toBe(true);
  expect(await pending).toBeInstanceOf(WebAssembly.Instance);
  expect(await open().start.load()).toBeInstanceOf(WebAssembly.Instance);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(original).toHaveBeenCalledOnce();
});

/** 下载仍在进行时停止。真实端口先关闭再抛错，取消下载也失败，验证 101 与成对退出均不受阻。 */
test('编译端口关闭与下载撤销均抛错，解码线程仍能确认停止，下一路独立下载', async () => {
  const { fetch, open } = setup();
  Object.assign(window, { clearTimeout, setTimeout });
  fetch.mockImplementationOnce(
    (_url, options) =>
      new Promise((_, reject) => {
        options.signal!.addEventListener('abort', () => reject(new Error('模拟撤销')), { once: true });
      }),
  );
  const stream = open();
  const old = stream.start.load();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  const signal = fetch.mock.calls[0]![1].signal!;
  const close = MessagePort.prototype.close;
  vi.spyOn(MessagePort.prototype, 'close').mockImplementationOnce(function (this: MessagePort) {
    close.call(this);
    throw new Error('旧端口已无效');
  });
  const abort = AbortController.prototype.abort;
  vi.spyOn(AbortController.prototype, 'abort').mockImplementationOnce(function (this: AbortController) {
    abort.call(this);
    throw new Error('旧下载无法取消');
  });
  // 101 仍使用独立的私有确认端口。无需等待 500 毫秒超时即可放行收包端。
  const terminate = vi.fn();
  const post = vi.fn((_command: object, ports: MessagePort[]) => ports[0]!.postMessage(true));
  Object.assign(stream.worker, { terminate, postMessage: post });
  const settled = vi.fn();
  stopMediaWorker(stream.worker, { type: 101 }, { onSettled: settled });
  expect(signal.aborted).toBe(true);
  expect(post).toHaveBeenCalledExactlyOnceWith({ type: 101 }, expect.any(Array));
  await vi.waitFor(() => expect(settled).toHaveBeenCalledExactlyOnceWith('acknowledged'));
  expect(terminate).toHaveBeenCalledOnce();
  stream.stop();
  expect(await old).toBeUndefined();
  expect(await open().start.load()).toBeInstanceOf(WebAssembly.Instance);
  expect(fetch).toHaveBeenCalledTimes(2);
});

/** 结构化克隆拒绝才允许单参重投，普通线程失败仍走原异常且不能重复初始化。 */
test.each(['DataCloneError', 'InvalidStateError'])('附加端口投递失败 %s 的兼容与回滚', (reason) => {
  const { fetch } = setup();
  const deliver = vi.fn().mockImplementationOnce(() => {
    throw new DOMException('无法交出端口', reason);
  });
  const worker = { postMessage: deliver } as unknown as Worker;
  const message = { type: 1, cid: '07' };
  if (reason === 'DataCloneError') {
    postDecoderInit(worker, message);
    expect(deliver).toHaveBeenCalledTimes(2);
    expect(deliver).toHaveBeenLastCalledWith(message);
  } else {
    expect(() => postDecoderInit(worker, message)).toThrow('无法交出端口');
    expect(deliver).toHaveBeenCalledOnce();
  }
  expect(fetch).not.toHaveBeenCalled();
  releaseDecoderModule(worker);
});
