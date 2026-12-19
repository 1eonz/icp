/**
 * 独立 .090 页端开停。把浏览器的异步能力查询挡在手动闸门后，按原顺序执行挂断和同容器重开。
 * 使用原播放器和实际 DOM，解码器只计构造、配置和退出，不申请硬件或模拟解码速度。
 */
import { expect, test } from '@playwright/test';
import { playerBaseline, playerPath } from '../../build/player-candidate';

interface Player {
  mount: () => void;
  stop: () => void;
  canvas: HTMLCanvasElement;
  showPlayerStatusText: (text: string, delay: number) => void;
}

/** 延后所有首次查询，在停止回调内复用挂载点。用真实计时器单独记录未撤销的提示任务。 */
async function exerciseReopen(url: string) {
  const original = window.VideoDecoder;
  const timeout = window.setTimeout;
  const cancel = window.clearTimeout;
  const timers = new Set<number>();
  const box = document.createElement('div');
  box.style.cssText = 'width:160px;height:90px';
  document.body.appendChild(box);
  const delayed: (() => void)[] = [];
  let created = 0;
  let configured = 0;
  let flushed = 0;
  let closed = 0;
  let stops = 0;
  // 选择真正需要页端解码的路径。预热原模块，避免把 WASM 加载时间混入能力查询的闸门。
  const { MspPlayer, loadWasm } = await import(url);
  await loadWasm();
  const active = new Set<Player>();
  /** 仅替换浏览器原生对象。实例在 close 前保持可见，便于识别晚到的初始化。 */
  class Decoder {
    state = 'unconfigured';
    constructor() {
      created++;
    }
    static isConfigSupported() {
      return new Promise((done) => delayed.push(() => done({ supported: true })));
    }
    configure() {
      configured++;
      this.state = 'configured';
    }
    flush() {
      flushed++;
      return Promise.resolve();
    }
    close() {
      closed++;
      this.state = 'closed';
    }
  }
  window.VideoDecoder = Decoder as unknown as typeof VideoDecoder;
  window.setTimeout = new Proxy(timeout, {
    apply(method, target, args) {
      const id = Reflect.apply(method, target, args);
      if (args[1] === 60001) timers.add(id);
      return id;
    },
  });
  window.clearTimeout = (id) => {
    if (typeof id === 'number') timers.delete(id);
    cancel(id);
  };
  /** 所有实例沿用同一 cid 和容器，并挂载原操作按钮，检查清理时有没有误删下一代。 */
  function open(onStop?: () => void) {
    const player: Player = new MspPlayer({
      containerBox: box,
      showControls: true,
      audioDecodedInWorker: false,
      rtpConfig: { cid: 701 },
      playerConfig: {
        mediaMode: { audio: false, video: true },
        playConfig: { decodeType: false, systemType: 'window' },
      },
      onStop: () => {
        active.delete(player);
        stops++;
        onStop?.();
      },
    });
    active.add(player);
    player.mount();
    player.showPlayerStatusText('本地回归', 60001);
    return player;
  }
  try {
    let current!: Player;
    const first = open(() => {
      current = open();
    });
    const previous = first.canvas;
    first.stop();
    const mounted = current.canvas.isConnected;
    const buttons = box.querySelectorAll('button').length;
    const waiting = delayed.length;
    for (const resume of delayed.splice(0)) resume();
    await new Promise((done) => timeout(done, 0));
    current.stop();
    // 再连续提前挂断 16 次。每次都应关闭旧画布且不保留迟来的解码器。
    for (let i = 0; i < 16; i++) open().stop();
    const cancelled = delayed.length;
    for (const resume of delayed.splice(0)) resume();
    await new Promise((done) => timeout(done, 0));
    return {
      waiting,
      cancelled,
      mounted,
      buttons,
      stops,
      created,
      configured,
      flushed,
      closed,
      timers: timers.size,
      previous: previous.width,
      children: box.childElementCount,
    };
  } finally {
    for (const player of active) player.stop();
    window.VideoDecoder = original;
    window.setTimeout = timeout;
    window.clearTimeout = cancel;
    for (const id of timers) cancel(id);
    box.remove();
  }
}

/**
 * 使用浏览器原生能力查询、配置和关闭。首路同步挂断，第二路等待配置完成后在回调内递归挂断并抛错。
 * 保留原生句柄强引用，只有状态真正变成 closed 才算归还。额外投一个迟到的输出，确认它不会触发绘制。
 */
async function exerciseNative(url: string) {
  const { MspPlayer, loadWasm } = await import(url);
  await loadWasm();
  const box = document.createElement('div');
  box.style.cssText = 'width:160px;height:90px';
  document.body.appendChild(box);
  const original = window.VideoDecoder;
  const handles: VideoDecoder[] = [];
  const outputs: VideoFrameOutputCallback[] = [];
  let queries = 0;
  let stops = 0;
  let error = '';
  window.VideoDecoder = new Proxy(original, {
    get(target, key) {
      if (key !== 'isConfigSupported') return Reflect.get(target, key);
      return (config: VideoDecoderConfig) =>
        target.isConfigSupported(config).then((result) => {
          queries++;
          return result;
        });
    },
    construct(target, args) {
      const decoder = Reflect.construct(target, args);
      handles.push(decoder);
      outputs.push(args[0].output);
      return decoder;
    },
  });
  /** 保持真实浏览器自己的异步顺序，超时由断言报告实测数量和状态。 */
  async function until(ready: () => boolean) {
    const end = performance.now() + 3000;
    while (!ready() && performance.now() < end) await new Promise((done) => setTimeout(done, 10));
  }
  const config = {
    containerBox: box,
    showControls: false,
    audioDecodedInWorker: false,
    playerConfig: { mediaMode: { audio: false, video: true }, playConfig: { decodeType: false, systemType: 'window' } },
  };
  try {
    const early: Player = new MspPlayer(config);
    early.stop();
    await until(() => queries === 1);
    const late = handles.length;
    const current: Player = new MspPlayer({
      ...config,
      onStop: () => {
        stops++;
        if (stops === 1) current.stop();
        throw new Error('上级同步结束');
      },
    });
    current.mount();
    await until(() => queries === 2 && handles.some((handle) => handle.state === 'configured'));
    const configured = handles.filter((handle) => handle.state === 'configured').length;
    try {
      current.stop();
    } catch (reason) {
      error = (reason as Error).message;
    }
    await until(() => handles.every((handle) => handle.state === 'closed'));
    const frame = new VideoFrame(new Uint8Array(6), { format: 'I420', codedWidth: 2, codedHeight: 2, timestamp: 0 });
    try {
      outputs.at(-1)?.(frame);
      return {
        queries,
        late,
        stops,
        error,
        configured,
        states: handles.map((handle) => handle.state),
        children: box.childElementCount,
        released: frame.displayWidth === 0,
      };
    } finally {
      frame.close();
    }
  } finally {
    for (const handle of handles) if (handle.state !== 'closed') handle.close();
    window.VideoDecoder = original;
    box.remove();
  }
}

// 两组都限制在同一独立站点，拦截外部请求与 WebSocket。每条用例使用独立页面和浏览器原型。
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page
    .context()
    .route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
  await page.context().routeWebSocket('**/*', (ws) => ws.close());
  await page.route('**/sdk/multi/reopen.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  );
  await page.goto('sdk/multi/reopen.html');
});

test('@media-sdk 同屏重开保留新画布，提前挂断后不再配置页端解码器', async ({ page, baseURL }) => {
  const original = JSON.parse(process.env.ICP_TEST_FILES!)[playerPath] === playerBaseline;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.name));
  const result = await page.evaluate(exerciseReopen, new URL(playerPath, baseURL!).href);
  console.log('同屏重开', JSON.stringify(result));
  expect(errors).toEqual([]);
  expect(result).toEqual({
    waiting: 2,
    cancelled: 16,
    mounted: !original,
    buttons: original ? 0 : 2,
    stops: 18,
    created: original ? 18 : 1,
    configured: original ? 18 : 1,
    flushed: 1,
    closed: 1,
    timers: original ? 18 : 0,
    previous: 0,
    children: 0,
  });
});

test('@media-sdk 原生页端解码器早停和递归挂断后关闭，保留上级异常', async ({ page, baseURL }) => {
  test.skip(JSON.parse(process.env.ICP_TEST_FILES!)[playerPath] === playerBaseline, '不在原件上递归触发关闭');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.name));
  const result = await page.evaluate(exerciseNative, new URL(playerPath, baseURL!).href);
  expect(errors).toEqual([]);
  expect(result).toEqual({
    queries: 2,
    late: 0,
    stops: 1,
    error: '上级同步结束',
    configured: 1,
    states: ['closed'],
    children: 0,
    released: true,
  });
});
