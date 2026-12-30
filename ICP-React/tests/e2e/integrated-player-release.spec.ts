/**
 * 直接构造组合播放器，核对正常切换显示档位和构造失败两条路径。挂断时须归还宿主的原始尺寸。
 * 打开失败时没有实例供上级 stop，必须由构造路径释放已创建的画布、观察器、声音、定时器和旧回调。
 */
import { expect, test } from '@playwright/test';

interface Player {
  mount(): void;
  changeVideResolution: () => void;
  stop(): void;
  canvas: HTMLCanvasElement | null;
  canvasCtx: CanvasRenderingContext2D | null;
  pcmPlayer: object | null;
  resizeObserver: ResizeObserver | null;
  containerBox: HTMLElement | null;
  onStop: (() => void) | null;
}

/** 故障只作用于本页的合成窗口，原生方法在 finally 中恢复。所有计数均在测试自己的兜底清理前取得。 */
async function exerciseRenderFailure(path: string) {
  const { MspPlayer, loadWasm } = (await import(path)) as {
    MspPlayer: new (options: object) => Player;
    loadWasm: () => Promise<unknown>;
  };
  // 编译器运行时在模块预热时可能安装页面级任务。先完成共享预热，再统计本次播放器新增的周期任务。
  await loadWasm();
  const NativeObserver = window.ResizeObserver;
  const NativeAudio = window.AudioContext;
  const register = window.setInterval;
  const clear = window.clearInterval;
  const timers = new Set<number>();
  const observers = new Set<ResizeObserver>();
  const devices: AudioContext[] = [];
  const canvases: HTMLCanvasElement[] = [];
  const box = document.createElement('div');
  // 播放期间 SDK 临时设置 relative，失败和挂断均须归还宿主的行内优先级。
  box.style.cssText = 'width:320px;height:180px;position:absolute !important';
  const host = document.createElement('button');
  box.append(host);
  document.body.append(box);
  let fault = '';
  let stops = 0;
  let resolutions = 0;
  const observed = new Error('模拟监听失败');
  const disconnected = new Error('模拟取消监听失败');
  const reported = new Error('模拟上级停止回调失败');
  const outcomes = [];
  const append = box.appendChild.bind(box);
  box.appendChild = function <T extends Node>(child: T) {
    if (child instanceof HTMLCanvasElement) canvases.push(child);
    return append(child);
  };
  window.setInterval = ((handler: TimerHandler, ms?: number, ...args: unknown[]) => {
    const id = register(handler, ms, ...args);
    timers.add(id);
    return id;
  }) as typeof window.setInterval;
  window.clearInterval = ((id?: number) => {
    if (id !== undefined) timers.delete(id);
    clear(id);
  }) as typeof window.clearInterval;
  window.AudioContext = new Proxy(NativeAudio, {
    construct(target, args) {
      const device = Reflect.construct(target, args) as AudioContext;
      devices.push(device);
      return device;
    },
  });
  window.ResizeObserver = class extends NativeObserver {
    observe(element: Element) {
      observers.add(this);
      super.observe(element);
      if (fault === 'observer') throw observed;
    }
    disconnect() {
      observers.delete(this);
      super.disconnect();
      if (fault === 'observer' || fault === 'stop') throw disconnected;
    }
  };

  try {
    for (const stage of ['render', 'audio', 'observer', 'stop', 'reopen']) {
      fault = stage;
      let player: Player | undefined;
      let reason = '';
      const before = stops;
      try {
        player = new MspPlayer({
          containerBox: box,
          demo_wssflow_enable: true,
          audioDecodedInWorker: true,
          playerConfig: {
            playConfig: { renderMode: stage === 'render' ? 'invalid' : 'CANVAS', decodeType: false },
            audioConfig: {
              inputCodec: stage === 'audio' ? 'bad-input' : 'Int16',
              channels: 1,
              sampleRate: 8000,
              flushTime: 20,
            },
          },
          onStop() {
            stops++;
            if (stage === 'stop') throw reported;
          },
        });
        player.mount();
        player.changeVideResolution = () => resolutions++;
        const buttons = Array.from(box.querySelectorAll('button')).filter((node) => node !== host);
        try {
          player.stop();
        } finally {
          // 调用方持有原按钮时，挂断也要撤销这些监听，不能让不可见控件在下一通电话里继续操作旧播放器。
          for (const button of buttons) button.click();
        }
      } catch (error) {
        if (error === observed) reason = 'observer';
        else if (error === reported) reason = 'stop';
        else if (error instanceof Error && error.message.includes('Invalid render mode')) reason = 'render';
        else if (error instanceof Error && error.message.includes('Invalid codec')) reason = 'audio';
        else throw error;
      }
      // 重复挂断和同一容器再次创建都不能重复通知。给设备的异步关闭留一个任务间隔。
      player?.stop();
      await new Promise((done) => setTimeout(done, 40));
      outcomes.push({
        stage,
        reason,
        stops: stops - before,
        resolutions,
        host: box.children.length === 1 && box.firstElementChild === host,
        position: [box.style.position, box.style.getPropertyPriority('position')],
        bitmaps: canvases.filter((canvas) => canvas.width || canvas.height).length,
        timers: timers.size,
        observers: observers.size,
        devices: devices.filter((device) => device.state !== 'closed').length,
        retained: !!(
          player &&
          (player.canvas ||
            player.canvasCtx ||
            player.onStop ||
            player.resizeObserver ||
            player.pcmPlayer ||
            player.containerBox)
        ),
      });
    }
    return outcomes;
  } finally {
    fault = '';
    window.setInterval = register;
    window.clearInterval = clear;
    window.ResizeObserver = NativeObserver;
    window.AudioContext = NativeAudio;
    for (const id of timers) clear(id);
    for (const observer of observers) observer.disconnect();
    for (const device of devices) if (device.state !== 'closed') await device.close();
    box.remove();
  }
}

/**
 * 使用组合包的真实按钮和浏览器布局。小窗口不能裁掉按钮，大窗口允许查看较小档位，
 * 窗口临时收窄再展开后应能恢复原档位，最终由播放器归还宿主声明。
 */
async function exerciseResolution(path: string) {
  const { MspPlayer } = (await import(path)) as { MspPlayer: new (options: object) => Player };
  const cell = document.createElement('div');
  const box = document.createElement('div');
  box.dataset.icpResolution = 'bounded';
  box.style.cssText = 'width:100%;height:100%';
  cell.append(box);
  document.body.append(cell);
  /** 按像素调整外层监控格，和真实布局一样保留播放器与原挂载点。 */
  function resize(width: number, height: number) {
    cell.style.width = width + 'px';
    cell.style.height = height + 'px';
  }
  resize(250, 140);
  const player = new MspPlayer({
    containerBox: box,
    demo_wssflow_enable: true,
    audioDecodedInWorker: true,
    // 只观察实际画布和分辨率按钮，尺寸切换不需要初始化音频设备或接入真实流。
    playerConfig: { mediaMode: { video: true, audio: false } },
  });
  player.mount();
  const button = box.querySelector('button')!;
  /** 读取浏览器布局后的 CSS 像素，避免把目标分辨率或设备像素当成实际占用尺寸。 */
  const size = () => [box.clientWidth, box.clientHeight];
  /** 连续点击实际按钮，覆盖五个档位及从最低档回到最高档。 */
  function click() {
    button.click();
    return size();
  }
  try {
    const small = Array.from({ length: 5 }, click);
    resize(1000, 560);
    const large = Array.from({ length: 5 }, click);
    resize(250, 140);
    const narrow = size();
    resize(1000, 560);
    const expanded = size();
    const first = click();
    // 停在最小档位，便于识别 stop 后是否真的恢复了百分比尺寸。
    for (let i = 0; i < 4; i++) click();
    player.stop();
    return { small, large, narrow, expanded, first, stopped: size(), width: box.style.width, height: box.style.height };
  } finally {
    player.stop();
    cell.remove();
  }
}

if (process.env.ICP_TEST_INTEGRATED === '1') {
  // 两项测试均从同一组合包加载，独立空白页仅允许访问本地资源。
  test.beforeEach(async ({ page, baseURL }) => {
    const host = new URL('sdk/multi/failed-player.html', baseURL);
    await page
      .context()
      .route('**/*', (route) =>
        new URL(route.request().url()).origin === host.origin ? route.continue() : route.abort(),
      );
    await page.context().routeWebSocket('**/*', (socket) => socket.close());
    await page.route(host.href, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await page.goto(host.href);
  });

  test('@media-sdk 联调台分辨率按钮不越界，退出时归还窗口尺寸', async ({ page }) => {
    const result = await page.evaluate(exerciseResolution, new URL('js/msp-plugin.js', page.url()).href);
    expect(result).toEqual({
      small: Array(5).fill([250, 140]),
      large: [
        [1000, 560],
        [1000, 560],
        [1000, 560],
        [720, 480],
        [352, 288],
      ],
      narrow: [250, 140],
      expanded: [352, 288],
      first: [1000, 560],
      stopped: [1000, 560],
      width: '100%',
      height: '100%',
    });
  });

  test('@media-sdk 播放器构造失败和挂断异常后能在原容器重新开通', async ({ page }) => {
    const results = await page.evaluate(exerciseRenderFailure, new URL('js/msp-plugin.js', page.url()).href);
    expect(results).toHaveLength(5);
    for (const row of results) {
      expect(row, row.stage).toEqual({
        stage: row.stage,
        reason: row.stage === 'reopen' ? '' : row.stage,
        stops: ['stop', 'reopen'].includes(row.stage) ? 1 : 0,
        resolutions: 0,
        host: true,
        position: ['absolute', 'important'],
        bitmaps: 0,
        timers: 0,
        observers: 0,
        devices: 0,
        retained: false,
      });
    }
  });
}
