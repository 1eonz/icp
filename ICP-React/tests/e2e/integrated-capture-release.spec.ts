/**
 * 直接调用第一阶段 VideoCapture，复现设备已经授权、编码器或本地预览随后失败的路径。
 * 输入取本页合成音轨，只有页端函数表使用可控替身。每个故障都在外层调用 stop 兜底之前统计资源，
 * 还要在错误回调内同步重开一次，避免旧清理按同一采集器的字段误删新设备。
 */
import { expect, test } from '@playwright/test';

interface Capture {
  init(options: object): Promise<boolean>;
  switchMicrophone(id: string): Promise<boolean>;
  stop(): Promise<void>;
  videoElement: HTMLVideoElement | null;
  mediaStream: MediaStream | null;
  _rtpCbPtr: number | null;
  _deviceChangeHandler: EventListener | null;
  recorder: { stop(): void; close(): void } | null;
}

type Phase = 'bind' | 'encoder' | 'status' | 'preview' | 'callback' | 'reopen' | 'switch' | 'ok';

/** 所有替身都局限于同一空白测试文档，结束后恢复预热过的真实模块。 */
async function failAfterDevice(path: string) {
  const { VideoCapture, loadWasm } = (await import(path)) as {
    VideoCapture: new (options: object) => Capture;
    loadWasm(): Promise<unknown>;
  };
  await loadWasm();
  const host = window as unknown as { MSP_GLOBAL_WASM_INSTANCE: unknown };
  const original = host.MSP_GLOBAL_WASM_INSTANCE;
  const context = new AudioContext();
  const devices = navigator.mediaDevices;
  const get = devices.getUserMedia;
  const enumerate = devices.enumerateDevices;
  const streams: MediaStream[] = [];
  const slots = new Set<number>();
  const previews: HTMLVideoElement[] = [];
  const box = document.createElement('div');
  box.style.setProperty('background-color', 'blue', 'important');
  const button = document.createElement('button');
  box.append(button);
  document.body.append(box);
  const append = box.appendChild.bind(box);
  const failure = new Error('模拟设备接管失败');
  const invalid: string[] = [];
  const settings = { video: false, audio: true };
  let stage: Phase = 'ok';
  let next = 0;
  let retry: Promise<boolean> | undefined;
  let owner: Capture;
  let success = 0;
  const errors: string[] = [];
  const cases: ({ stage: Phase } & ReturnType<typeof state>)[] = [];

  /** 检查每一条轨道和曾经挂载过的预览对象，不能仅检查最后写入采集器的字段。 */
  function state() {
    return {
      live: streams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').length,
      selected: !!owner.mediaStream,
      listening: !!owner._deviceChangeHandler,
      attached: previews.filter((video) => video.srcObject || video.parentNode).length,
      view: !!owner.videoElement,
      slots: slots.size,
      pointer: !!owner._rtpCbPtr,
      host: button.parentNode === box,
    };
  }

  try {
    devices.getUserMedia = async () => {
      if (stage === 'switch') throw new DOMException('模拟新麦克风被拒绝', 'NotAllowedError');
      const stream = context.createMediaStreamDestination().stream;
      streams.push(stream);
      return stream;
    };
    devices.enumerateDevices = async () => [{ kind: 'audioinput', deviceId: 'virtual-input' } as MediaDeviceInfo];
    box.appendChild = function <T extends Node>(node: T) {
      const added = append(node);
      if (node instanceof HTMLVideoElement) {
        previews.push(node);
        if (['preview', 'reopen'].includes(stage)) throw failure;
      }
      return added;
    };
    host.MSP_GLOBAL_WASM_INSTANCE = {
      addFunction() {
        if (stage === 'bind') throw failure;
        slots.add(++next);
        return next;
      },
      removeFunction(pointer: number) {
        if (!slots.delete(pointer)) invalid.push('重复归还回调槽');
      },
      _InitEncoder(pointer: number) {
        if (!slots.has(pointer)) invalid.push('用无效回调启动编码');
        if (stage === 'encoder') throw failure;
        // 原生模块用非零整数报告失败。其它阶段故意无返回值，兼容宿主提供的旧包装。
        if (stage === 'status') return -1;
      },
    };
    owner = new VideoCapture({
      showToast: false,
      preview: true,
      previewElement: box,
      silentConfig: { enable: false },
      onError(message: string, cause: unknown) {
        // 失败回调内允许立刻重开。此时上一轮预览的黑底必须已归还。
        if (box.style.backgroundColor !== 'blue' || box.style.getPropertyPriority('background-color') !== 'important')
          invalid.push('未还原原有预览背景');
        if (stage === 'status') {
          if (!(cause instanceof Error)) invalid.push('初始化错误码未按原失败通道返回');
        } else if (cause !== failure) invalid.push('次生异常覆盖了原始错误');
        errors.push(message);
        cases.push({ stage, ...state() });
        if (stage === 'reopen') {
          stage = 'ok';
          retry = owner.init(settings);
        }
      },
      onSuccess() {
        if (stage === 'callback') throw failure;
        success++;
      },
    });
    try {
      for (const item of ['bind', 'encoder', 'status', 'preview', 'callback', 'reopen'] as const) {
        stage = item;
        if ((await owner.init(settings)) !== false) invalid.push('故障没有返回 false');
        if (item !== 'reopen') await owner.stop();
      }
      const recovered = await retry;
      const reopened = state();
      // 新麦克风被拒绝时，原流、预览和编码回调必须全部保持可用，直到真正挂断。
      stage = 'switch';
      const switched = await owner.switchMicrophone('virtual-input');
      const afterSwitch = state();
      await owner.stop();
      // 先建立正常采集，再直接改为无设备。旧录音器即使停止出错也须 close，不能等下一次有麦克风才处理。
      stage = 'ok';
      const first = await owner.init(settings);
      const order: string[] = [];
      owner.recorder = {
        stop() {
          order.push('stop');
          throw new Error('模拟旧录音器无法暂停');
        },
        close() {
          order.push('close');
        },
      };
      const second = await owner.init({ video: false, audio: false });
      const replaced = { first, second, order: order.slice(), recorder: !!owner.recorder };
      // 故障版可能直到兜底 stop 才调用旧录音器。仍保留前面的快照，失败点由针对性的断言单独报告。
      await owner.stop().catch(() => invalid.push('挂断时仍持有上一代录音器'));
      if (box.style.backgroundColor !== 'blue') invalid.push('停止后预览背景未恢复');
      return { cases, errors, invalid, success, recovered, reopened, switched, afterSwitch, replaced, ended: state() };
    } finally {
      await owner.stop();
    }
  } finally {
    host.MSP_GLOBAL_WASM_INSTANCE = original;
    devices.getUserMedia = get;
    devices.enumerateDevices = enumerate;
    for (const stream of streams) for (const track of stream.getTracks()) track.stop();
    await context.close();
    box.remove();
  }
}

/** 调试转换窗口在构造期就会申请 WebGL。构造失败时没有采集器可返回，宿主保留的画布也必须主动清空。 */
async function failCaptureCanvas(path: string) {
  const { VideoCapture } = (await import(path)) as { VideoCapture: new (options: object) => Capture };
  const holder = document.createElement('div');
  const control = document.createElement('button');
  holder.append(control);
  document.body.append(holder);
  const getContext = HTMLCanvasElement.prototype.getContext;
  const problem = new Error('模拟调试画布失败');
  const canvases: HTMLCanvasElement[] = [];
  let reason = false;
  HTMLCanvasElement.prototype.getContext = new Proxy(getContext, {
    apply(original, target, args) {
      if (target.parentNode === holder && args[0] === 'webgl') {
        canvases.push(target);
        throw problem;
      }
      return Reflect.apply(original, target, args);
    },
  });
  try {
    new VideoCapture({ renderConverterYUV: true, renderConverterYUVBox: holder, showToast: false });
  } catch (error) {
    reason = error === problem;
  } finally {
    HTMLCanvasElement.prototype.getContext = getContext;
  }
  const leftover = holder.querySelectorAll('canvas').length;
  const host = control.parentNode === holder;
  holder.remove();
  return { reason, host, leftover, pixels: canvases.map((canvas) => canvas.width * canvas.height) };
}

if (process.env.ICP_TEST_INTEGRATED === '1') {
  test('@media-sdk 采集接管后失败立即释放，再次初始化和换麦不误停新实例', async ({ page, baseURL }) => {
    const home = new URL('sdk/multi/capture-rollback.html', baseURL);
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === home.origin ? route.continue() : route.abort(),
    );
    await page.routeWebSocket('**/*', (socket) => socket.close());
    await page.route(home.href, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await page.goto(home.href);
    const path = new URL('js/msp-plugin.js', home).href;
    const failed = await page.evaluate(failCaptureCanvas, path);
    expect.soft(failed).toEqual({ reason: true, host: true, leftover: 0, pixels: [0] });
    const result = await page.evaluate(failAfterDevice, path);
    const idle = {
      live: 0,
      selected: false,
      listening: false,
      attached: 0,
      view: false,
      slots: 0,
      pointer: false,
      host: true,
    };
    expect.soft(result.invalid).toEqual([]);
    expect(result.errors).toEqual(Array(6).fill('发生未知错误'));
    expect
      .soft(result.cases)
      .toEqual(['bind', 'encoder', 'status', 'preview', 'callback', 'reopen'].map((stage) => ({ stage, ...idle })));
    expect(result.recovered).toBe(true);
    expect(result.reopened).toEqual({
      live: 1,
      selected: true,
      listening: true,
      attached: 1,
      view: true,
      slots: 1,
      pointer: true,
      host: true,
    });
    expect(result.switched).toBe(false);
    expect.soft(result.afterSwitch).toEqual(result.reopened);
    expect.soft(result.replaced).toEqual({ first: true, second: true, order: ['stop', 'close'], recorder: false });
    expect(result.success).toBe(3);
    expect(result.ended).toEqual(idle);
  });
}
