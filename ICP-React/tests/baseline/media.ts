/**
 * 通过源码的 buildWebsocketCon 建立局部消息循环。只截获网络线程，使用实际 install 模块、
 * 浏览器 VideoFrame、WebGL 和 ResizeObserver；四角颜色用来发现旋转方向、边缘钳位和纹理污染。
 */
import assert from 'node:assert/strict';
import type { Page } from '@playwright/test';

/** 只描述本次观察到的播放器字段，不作为上级应用的新增公开接口。 */
type Player = {
  canvas: HTMLCanvasElement;
  gl: { gl: WebGLRenderingContext };
  pcmPlayer: { option: { maxDelay: number } };
  rotationAngle: number;
  playConfig: { videoFitMode: string };
  __glRecoverTimer: number | null;
  _resizeDebounceTimer: number | null;
  _keptCanvas: HTMLCanvasElement | null;
  _keptYuv: object | null;
  handleFrame: (frame: VideoFrame, close?: boolean) => void;
  setVideoWindowMode: (mode: string) => void;
  handleResize: (width: number, height: number) => void;
  switchSpeaker: (device: string) => Promise<void>;
  stop: () => void;
};

type Link = {
  videoPlayers: Player[];
  videoDecodeWorker: { onmessage: (event: { target: unknown; data: object }) => void };
};

/** 同一页复用连接、窗口与色块，分别观察切档前后、容器替换、上下文丢失和停止后的行为。 */
export async function checkMedia(page: Page, integrated = false) {
  const result = await page.evaluate(async (integrated) => {
    const sdk = window as unknown as {
      cloudICP: {
        util: object;
        dispatch: { noplugin: { buildWebsocketCon: (p: object, t: string, ready: () => void) => Link } };
      };
      releaseMediaSdkServerWs: (link: Link) => void;
    };
    // 原件先 fetch 内联地址再编译。组合只允许直接读取字节，防止长 URL 进入浏览器脚本记录。
    // 只记录计数和参数类型，不保存 URL 正文、模块堆或任何帧引用。
    const fetch = window.fetch;
    let inlineFetches = 0;
    window.fetch = new Proxy(fetch, {
      apply(target, receiver, args) {
        if (String(args[0] instanceof Request ? args[0].url : args[0]).startsWith('data:')) inlineFetches++;
        return Reflect.apply(target, receiver, args);
      },
    });
    const compiled: string[] = [];
    const original = WebAssembly.instantiate;
    const streaming = WebAssembly.instantiateStreaming;
    WebAssembly.instantiate = new Proxy(original, {
      apply(target, receiver, args) {
        compiled.push(args[0] instanceof ArrayBuffer ? 'buffer' : 'unknown');
        return Reflect.apply(target, receiver, args);
      },
    });
    WebAssembly.instantiateStreaming = new Proxy(streaming, {
      apply(target, receiver, args) {
        compiled.push('stream');
        return Reflect.apply(target, receiver, args);
      },
    });
    const path = '/player.js';
    const module = await import(path);
    const PlayerClass: new (config: object) => Player = module.MspPlayer;
    const wasm = await module.loadWasm();
    window.fetch = fetch;
    if (integrated && (inlineFetches || (await wasm?.ready) !== wasm || 'instantiateWasm' in wasm))
      throw new Error('页端预热必须直接编译字节、返回同一实例且隐藏内部加载入口');
    WebAssembly.instantiate = original;
    WebAssembly.instantiateStreaming = streaming;
    if (!wasm || compiled.join() !== 'buffer') throw new Error('内联 WASM 初始化模式错误 ' + compiled.join());
    const answers: string[] = [];
    // 只收集两类消费确认。替换发生在解码 Worker 独立测试之后，避免接触真实服务器。
    Object.assign(window, {
      Worker: class {
        postMessage(message: { type: number; seq?: number }) {
          if ([130, 131].includes(message.type)) answers.push(message.type + '-' + message.seq);
        }
        terminate() {}
      },
    });
    Object.assign(sdk.cloudICP.util, { getCurrentDate: () => '', log() {} });
    const link = sdk.cloudICP.dispatch.noplugin.buildWebsocketCon(
      { cid: 37, server_video: '127.0.0.1,9999', video_ssrc: 1, audio_ssrc: 2 },
      'audioAndVideo',
      () => {},
    );
    const target = link.videoDecodeWorker;
    const send = (data: object) => target.onmessage({ target, data });
    const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    /** 只在真实事件完成后继续，超时直接指出失败位置。 */
    async function until(ready: () => boolean, step: string) {
      const start = performance.now();
      while (!ready()) {
        if (performance.now() - start > 5000) throw new Error('等候超时 ' + step);
        await delay(20);
      }
    }
    /** 容器均由测试创建，保留自有的兄弟节点，用来检查停止是否误清空上级内容。 */
    function makeBox(id: string) {
      const box = document.createElement('div');
      box.id = id;
      box.style.cssText = 'width:64px;height:64px';
      box.appendChild(document.createElement('span'));
      document.body.appendChild(box);
      return box;
    }
    function makePlayer(box: Element, cid: number) {
      return new PlayerClass({
        containerBox: box,
        rtpConfig: { cid },
        audioDecodedInWorker: true,
        playerConfig: {
          mediaMode: { video: true, audio: false },
          playConfig: { decodeType: false, videoFitMode: 'fill' },
        },
      });
    }
    const firstBox = makeBox('local1');
    const secondBox = makeBox('local2');
    const a = makePlayer(firstBox, 37);
    const b = makePlayer(secondBox, 38);
    link.videoPlayers = [a, b];
    const picture = document.createElement('canvas');
    picture.width = picture.height = 64;
    const ctx = picture.getContext('2d')!;
    ['red', 'lime', 'blue', 'yellow'].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect((i % 2) * 32, Math.floor(i / 2) * 32, 32, 32);
    });
    let closed = 0;
    /** 窗口间共享一次转移的帧。记录 close 次数，避免第二个消费者读到第一路已归还的帧。 */
    function sendFrame(seq: number) {
      const frame = new VideoFrame(picture, { timestamp: seq * 40000 });
      const close = frame.close.bind(frame);
      frame.close = () => {
        closed++;
        close();
      };
      send({ type: 115, cid: 37, frameDecData: frame, seq });
      if (frame.displayWidth !== 0) throw new Error('共享帧未关闭');
    }
    /** WebGL 原点位于左下，统一转换成左上开始的四个角，按通道阈值区分四种纯色。 */
    function colors(player: Player) {
      const { width: w, height: h } = player.canvas;
      const gl = player.gl?.gl;
      const bytes = new Uint8Array(4);
      return [
        [0.25, 0.25],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.75, 0.75],
      ]
        .map(([x, y]) => {
          const left = Math.floor(w * x!),
            top = Math.floor(h * y!);
          if (gl) {
            gl.readPixels(left, h - 1 - top, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
            if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL 纹理或顶点状态错误');
          } else bytes.set(player.canvas.getContext('2d')!.getImageData(left, top, 1, 1).data);
          return (bytes[0]! > 128 ? 4 : 0) + (bytes[1]! > 128 ? 2 : 0) + (bytes[2]! > 128 ? 1 : 0);
        })
        .join('');
    }
    sendFrame(1);
    const before = [colors(a), colors(b)];
    send({ type: 132, cid: 37, tier: 1 });
    const rotations = [0, 90, 180, 270].map((angle, i) => {
      a.rotationAngle = angle;
      sendFrame(i + 2);
      return colors(a);
    });
    a.rotationAngle = 0;
    a.setVideoWindowMode('contain');
    const mode = a.playConfig.videoFitMode;
    // 切页重建后，GL 与 2D 都应只在原持有者仍有效时挂回。容器宽高为零时不可清空画布。
    const newBox = firstBox.cloneNode(true) as HTMLElement;
    firstBox.replaceWith(newBox);
    sendFrame(6);
    const remounted = a.canvas.parentNode === newBox && newBox.querySelectorAll('canvas').length === 1;
    a.handleResize(0, 0);
    const hidden = [a.canvas.width, a.canvas.height];
    const kept = colors(a);
    // 真实触发一次丢失并等待重建。另一路在下次恢复前挂断，旧任务不得再占用上下文。
    const lost = a.canvas;
    a.gl.gl.getExtension('WEBGL_lose_context')!.loseContext();
    await until(() => !!a.__glRecoverTimer, '丢失监听');
    sendFrame(7);
    const surviving = colors(b);
    await until(() => a.canvas !== lost, '重建 WebGL');
    sendFrame(8);
    const recovered = colors(a);
    b.gl.gl.getExtension('WEBGL_lose_context')!.loseContext();
    await until(() => !!b.__glRecoverTimer, '挂断前丢失监听');
    b.stop();
    link.videoPlayers = [a];
    // YUV420P 的红色测试块可识别单纹理绘制后 Y/U/V 状态是否还原。
    send({ type: 132, cid: 37, tier: 2 });
    const yuv = new Uint8Array(64 * 64 * 1.5);
    yuv.fill(82, 0, 4096);
    yuv.fill(90, 4096, 5120);
    yuv.fill(240, 5120);
    send({ type: 112, cid: 37, seq: 9, width: 64, height: 64, data: yuv, size: yuv.length, pts: 0 });
    const after = colors(a);
    newBox.style.width = '80px';
    await until(() => a.canvas.width === 80, '首次调整');
    newBox.style.width = '96px';
    send({ type: 112, cid: 37, seq: 10, width: 64, height: 64, data: yuv, size: yuv.length, pts: 0 });
    const captured = !!a._keptYuv;
    await until(() => a.canvas.width === 96 && a._resizeDebounceTimer == null, '拖动尺寸稳定');
    const released = !a._keptYuv && !a._keptCanvas;
    a.stop();
    sdk.releaseMediaSdkServerWs(link);
    await delay(550);
    const clean =
      !b.__glRecoverTimer &&
      !a.__glRecoverTimer &&
      !a._resizeDebounceTimer &&
      [newBox, secondBox].every((box) => box.querySelector('span') && !box.querySelector('canvas'));

    // 普通 2D 路径验证容器复用。旧容器被移除后同 id 新呼叫优先，旧画布不得抢回新路的位置。
    const previous = makeBox('reused');
    const old = makePlayer(previous, 39);
    previous.remove();
    const current = makeBox('reused');
    const next = makePlayer(current, 40);
    old.handleFrame(new VideoFrame(picture, { timestamp: 1 }));
    const exclusive = current.querySelectorAll('canvas').length === 1 && current.contains(next.canvas);
    old.stop();
    current.style.width = '88px';
    await until(() => next.canvas.width === 88, '2D 缩放');
    next.handleFrame(new VideoFrame(picture, { timestamp: 2 }));
    const retained = !!next._keptCanvas;
    next.stop();
    const cleared = !next._keptCanvas && !next._resizeDebounceTimer && !!current.querySelector('span');
    // 连续三批，每批同时打开 16 个真实 WebGL 上下文，结束后立即复用相同容器。
    // 这里每批共享同一合成输入，只能验证显示与释放，不能用来推断十六路独立解码性能。
    const boxes = Array.from({ length: 16 }, (_, i) => makeBox('wall-' + i));
    for (let cycle = 0; cycle < 3; cycle++) {
      const wall = sdk.cloudICP.dispatch.noplugin.buildWebsocketCon(
        { cid: 51, server_video: '127.0.0.1,9999', video_ssrc: 1, audio_ssrc: 2 },
        'audioAndVideo',
        () => {},
      );
      const worker = wall.videoDecodeWorker;
      const dispatch = (data: object) => worker.onmessage({ target: worker, data });
      wall.videoPlayers = boxes.map((box, i) => makePlayer(box, 51 + i));
      dispatch({ type: 132, cid: 51, tier: 1 });
      await delay(50);
      const frame = new VideoFrame(picture, { timestamp: cycle * 40000 });
      const seq = 20 + cycle;
      dispatch({ type: 115, cid: 51, seq, frameDecData: frame });
      if (frame.displayWidth || answers.pop() !== '131-' + seq) throw new Error('整墙消费确认或帧释放失败');
      const contexts = wall.videoPlayers.map((p) => p.gl?.gl);
      if (new Set(contexts).size !== 16 || wall.videoPlayers.some((p) => colors(p) !== '4216')) {
        throw new Error('整墙发生纹理串路或上下文丢失，轮次 ' + cycle);
      }
      for (const player of wall.videoPlayers) player.stop();
      sdk.releaseMediaSdkServerWs(wall);
      await until(() => contexts.every((gl) => gl.isContextLost()), '整墙上下文释放');
      if (
        boxes.some((box) => box.querySelector('canvas')) ||
        wall.videoPlayers.some((p) => p.__glRecoverTimer != null)
      ) {
        throw new Error('整墙停止后仍持有画布或恢复任务');
      }
    }
    boxes.forEach((box) => box.remove());
    // 音频的单位是秒。检查未传值时的 350 ms 默认上限和两次创建时使用的显式值。
    const delays = [];
    for (const maxDelay of [undefined, 0.24]) {
      const audio = new PlayerClass({
        audioDecodedInWorker: true,
        playerConfig: {
          mediaMode: { audio: true, video: false },
          audioConfig: { inputCodec: 'Int16', channels: 1, sampleRate: 8000, flushTime: 20, maxDelay },
        },
      });
      delays.push(audio.pcmPlayer.option.maxDelay);
      await audio.switchSpeaker('');
      delays.push(audio.pcmPlayer.option.maxDelay);
      audio.stop();
    }
    return {
      before,
      rotations,
      mode,
      remounted,
      hidden,
      kept,
      surviving,
      recovered,
      after,
      captured,
      released,
      clean,
      exclusive,
      retained,
      cleared,
      delays,
      closed,
      answers,
    };
  }, integrated);
  assert.deepEqual(result, {
    before: ['4216', '4216'],
    rotations: ['4216', '1462', '6124', '2641'],
    mode: 'contain',
    remounted: true,
    hidden: [64, 64],
    kept: '4216',
    surviving: '4216',
    recovered: '4216',
    after: '4444',
    captured: true,
    released: true,
    clean: true,
    exclusive: true,
    retained: true,
    cleared: true,
    delays: [0.35, 0.35, 0.24, 0.24],
    closed: 8,
    answers: ['131-1', '131-2', '131-3', '131-4', '131-5', '131-6', '131-7', '131-8', '130-9', '130-10'],
  });
  console.log('真实播放器内联 WASM、2D/GL 绘制、旋转、丢失重建、窗口重挂、消费确认、释放和音频上限通过');
  console.log('16 窗口共享合成帧，3 批共 48 个 WebGL 上下文均已绘制并释放');
}
