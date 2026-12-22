/**
 * 直接构造组合播放器，覆盖尚未交给调用方就失败的窗口。打开失败时没有实例供上级 stop，
 * 因而必须由构造路径自己释放已创建的画布、观察器、声音、定时器和旧回调。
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

if (process.env.ICP_TEST_INTEGRATED === '1') {
  test('@media-sdk 播放器构造失败和挂断异常后能在原容器重新开通', async ({ page, baseURL }) => {
    const host = new URL('sdk/multi/failed-player.html', baseURL);
    await page
      .context()
      .route('**/*', (route) =>
        new URL(route.request().url()).origin === host.origin ? route.continue() : route.abort(),
      );
    await page.context().routeWebSocket('**/*', (socket) => socket.close());
    await page.route(host.href, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await page.goto(host.href);
    const results = await page.evaluate(exerciseRenderFailure, new URL('js/msp-plugin.js', host).href);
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
