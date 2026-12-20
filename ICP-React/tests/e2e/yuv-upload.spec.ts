/**
 * 把原版和独立候选播放器放在同一个空白页，各占一张真实 WebGL 画布。输入为合成的紧凑 I420，
 * 对照上传的字节范围、底层缓冲身份和目标像素。逐张两边各自同步读回，不能从这里推断解码或同屏帧率。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { playerPath } from '../../build/player-candidate';
import { verifyResource, targets } from '../../build/runtime';

interface Player {
  mount: () => void;
  handleResize: (width: number, height: number) => void;
  handleYUVData: (bytes: Uint8Array, size: number, pts: number, w: number, h: number, zero: number, source: 1) => void;
  gl: { gl: WebGLRenderingContext; renderImg: (w: number, h: number, bytes: Uint8Array, fit: string) => void };
  rotationAngle: number;
  playerDebug: { isSavedReceivedPCM: boolean };
  stop: () => void;
}

/** 在模块加载前包裹原生上传以观察缓冲身份，保持输入不变，并在最后一次停止后还原。 */
async function compareYuv({ path, original }: { path: string; original: string }) {
  const prototype = WebGLRenderingContext.prototype;
  const upload = prototype.texImage2D;
  const active: { player: Player; box: HTMLElement }[] = [];
  let input: Uint8Array | undefined;
  let same = 0;
  let planes = 0;
  let invalid = 0;
  let different = 0;
  let comparisons = 0;
  const colors = new Set<string>();
  prototype.texImage2D = new Proxy(upload, {
    apply(method, target, args) {
      if (input) {
        // 原渲染器依次取 Y、U、V 平面。旋转时尺寸转置，但三个平面的像素数保持不变。
        const plane = args[8] as Uint8Array;
        const y = (input.byteLength * 2) / 3;
        const offsets = [0, y, y + y / 4];
        if (plane.buffer === input.buffer) same++;
        if (plane.byteOffset !== offsets[planes] || plane.byteLength !== (planes ? y / 4 : y)) invalid++;
        planes++;
      }
      return Reflect.apply(method, target, args);
    },
  });

  /** 强制选择原 WASM 对应的 WebGL 显示入口。此处直接送已解码字节，避免网络和编解码时间影响读回。 */
  async function open(url: string) {
    const { MspPlayer } = (await import(url)) as { MspPlayer: new (config: object) => Player };
    const box = document.createElement('div');
    box.style.cssText = 'width:160px;height:90px;position:relative';
    document.body.appendChild(box);
    const player = new MspPlayer({
      containerBox: box,
      showControls: false,
      audioDecodedInWorker: true,
      rtpConfig: { cid: 8111 + active.length },
      playerConfig: {
        mediaMode: { audio: false, video: true },
        playConfig: { decodeType: true, systemType: 'window' },
      },
    });
    active.push({ player, box });
    player.mount();
    player.handleResize(160, 90);
    if (!player.gl?.gl) throw new Error('本机无可用 WebGL 上下文，未实测软件帧上传');
    return player;
  }

  /** 调试保存仅在本次同步调用内开启，避免测试停止时触发播放器的文件导出。 */
  function draw(player: Player, bytes: Uint8Array, width: number, height: number, rotation: number, debug: boolean) {
    player.rotationAngle = rotation;
    player.playerDebug.isSavedReceivedPCM = debug;
    planes = same = 0;
    input = bytes;
    try {
      player.handleYUVData(bytes, bytes.byteLength, comparisons * 40000, width, height, 0, 1);
    } finally {
      input = undefined;
      player.playerDebug.isSavedReceivedPCM = false;
    }
    if (planes !== 3) throw new Error('未完整上传三平面');
    const gl = player.gl.gl;
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
    const pixels = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (!pixels.length || gl.getError() !== gl.NO_ERROR || gl.isContextLost()) throw new Error('WebGL 读回失败');
    return { same, pixels };
  }

  try {
    const control = await open(original);
    const player = await open(path);
    const loans: number[] = [];
    let baseline = 0;
    let borrowedBytes = 0;
    /** 普通帧用 16 个不同底色并带偏心亮块。两侧必须看到相同的图形和色度，不能只检查调用次数。 */
    function compare(width: number, marker: number, rotation = 0, debug = false, offset = 0) {
      const height = (width * 9) / 16;
      const y = width * height;
      const bytes = new Uint8Array((y * 3) / 2 + offset).subarray(offset);
      bytes.fill(32 + marker * 12, 0, y);
      bytes.fill(112, y, y + y / 4);
      bytes.fill(150, y + y / 4);
      for (let row = 24; row < 66; row++) bytes.fill(192, row * width + 60, row * width + 150);
      const expected = draw(control, bytes, width, height, rotation, debug);
      const received = draw(player, bytes, width, height, rotation, debug);
      if (received.pixels.length !== expected.pixels.length) throw new Error('两侧画布尺寸不符');
      for (let i = 0; i < received.pixels.length; i++) if (received.pixels[i] !== expected.pixels[i]) different++;
      if (comparisons < 16) colors.add(received.pixels.slice(0, 3).join(','));
      comparisons++;
      baseline += expected.same;
      loans.push(received.same);
      if (received.same === 3) borrowedBytes += bytes.byteLength;
    }
    for (let i = 0; i < 16; i++) compare(640, i);
    compare(1920, 3);
    compare(640, 3, 90);
    compare(640, 3, 0, true);
    compare(640, 3, 0, false, 8);

    // 替换渲染方法后主动写入借来的参数。上级自定义实现不可污染输入或同连接下一位消费者。
    const inputBytes = new Uint8Array([17, 18, 19, 20, 128, 128]);
    const render = player.gl.renderImg;
    try {
      player.gl.renderImg = (_width, _height, bytes) => bytes.fill(0);
      player.handleYUVData(inputBytes, 6, 0, 2, 2, 0, 1);
    } finally {
      player.gl.renderImg = render;
    }
    return {
      comparisons,
      different,
      colors: colors.size,
      baseline,
      loans,
      borrowedBytes,
      invalid,
      first: inputBytes[0],
    };
  } finally {
    prototype.texImage2D = upload;
    for (const { player, box } of active) {
      player.stop();
      box.remove();
    }
  }
}

const files = JSON.parse(process.env.ICP_TEST_FILES ?? '{}') as Record<string, string>;
const original = targets.get(playerPath)!;
// 独立候选包含完整 37 个文件。工作台只在 --flow 组合测试同一优化，其余组合保持原复制。
if (files[playerPath] !== original.sha256 && (Object.keys(files).length === 37 || process.env.ICP_TEST_FLOW === '1'))
  test('@media-sdk @media-bridge 112 原 WebGL 上传借用合规像素，逐平面对照并隔离外部渲染器', async ({
    page,
    baseURL,
    browser,
    browserName,
  }) => {
    const url = new URL(playerPath, baseURL!);
    const before = new URL('control/' + playerPath, baseURL!);
    verifyResource(original);
    await page
      .context()
      .route('**/*', (route) =>
        new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort(),
      );
    await page.context().routeWebSocket('**/*', (socket) => socket.close());
    await page.route(before.href, (route) =>
      route.fulfill({ contentType: 'text/javascript', body: readFileSync(original.source) }),
    );
    await page.route('**/sdk/multi/draw.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
    );
    await page.goto('sdk/multi/draw.html');
    const result = await page.evaluate(compareYuv, { path: url.href, original: before.href });
    const hash = files[playerPath]!;
    writeFileSync(
      'dist/reports/yuv-upload-' + browserName + '-' + hash.slice(0, 12) + '.json',
      JSON.stringify({ version: browser.version(), hash, ...result }, null, 2) + '\n',
    );
    expect(result).toEqual({
      comparisons: 20,
      different: 0,
      colors: 16,
      baseline: 0,
      loans: [...Array(17).fill(3), 0, 0, 0],
      borrowedBytes: 16 * 345600 + 3110400,
      invalid: 0,
      first: 17,
    });
  });
