/**
 * 监控重建、短期共享查询、提示音及帧回收的故障注入。只模拟浏览器边界，不改正式定时和路由。
 */
import { afterEach, expect, test, vi } from 'vitest';
import { mediaPage, resetMediaPage } from './media-page';

afterEach(resetMediaPage);

/** 注册和首帧由真实重建方法掌管，避免测试依赖 WebSocket 或等待 5 秒的墙钟时间。 */
function rebuild() {
  const env = mediaPage();
  const { sdk, context, read, postMessage, callbacks } = env;
  const owner = {
    onclose: vi.fn(),
    mediaRebuildProbe: null as null | { firstFrame: () => void; closed: (local: boolean) => void },
  };
  const previous = { cid: 42, monitorRequest: { to: 'virtual' }, startParam: { cid: 42 }, hanndleData: vi.fn() };
  sdk.buildWebsocketCon = vi.fn(() => {
    context._mediaWssMap.set(42, { connect: owner });
    return owner;
  });
  const result = read('rebuildMonitorMedia')(previous, { maxRetries: 1, delayMs: 2000 }, vi.fn());
  owner.mediaRebuildProbe!.firstFrame();
  const reply = (data: unknown) => {
    const message = JSON.parse(postMessage.mock.calls.at(-1)![0][0]);
    callbacks[message.value.funcId]!({ data });
  };
  return { ...env, owner, result, reply };
}

test('重建出图后共享查询超时仅补查一次，两次未知也不拆掉已经出画的连接', async () => {
  const { owner, postMessage, result, callbacks } = rebuild();
  await vi.advanceTimersByTimeAsync(5000);
  expect(owner.onclose).not.toHaveBeenCalled();
  expect(postMessage).toHaveBeenCalledTimes(2);
  expect(Object.keys(callbacks)).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(5000);
  expect(await result).toBe('ok');
  expect(owner.onclose).not.toHaveBeenCalled();
  expect(postMessage).toHaveBeenCalledTimes(2);
  expect(Object.keys(callbacks)).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
});

test.each([2, '2', 3])('明确查询结果 %s 沿用旧状态判定，仅处理本代首帧一次', async (callState) => {
  const { owner, postMessage, result, reply, callbacks } = rebuild();
  owner.mediaRebuildProbe?.firstFrame();
  expect(postMessage).toHaveBeenCalledTimes(1);
  reply({ 42: { callState } });
  expect(await result).toBe(callState === 3 ? 'cancel' : 'ok');
  expect(owner.onclose).toHaveBeenCalledTimes(Number(callState === 3));
  expect(Object.keys(callbacks)).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});

test('旧查询到达前同号重开，不能按旧结果关闭当前监控', async () => {
  const { result, owner, context, reply } = rebuild();
  const next = { onclose: vi.fn() };
  context._mediaWssMap.set(42, { connect: next });
  reply({ 42: { callState: 3 } });
  expect(await result).toBe('cancel');
  expect(owner.onclose).not.toHaveBeenCalled();
  expect(next.onclose).not.toHaveBeenCalled();
});

test('无回调不占登记，单次响应即回收，发送异常、迟到重复响应均不得遗留或误删持续事件', () => {
  const { sdk, callbacks, postMessage, read } = mediaPage();
  callbacks.event = vi.fn();
  read('Math.random=()=>0');
  sdk.setCloudICP('state', 'granted');
  expect(Object.keys(callbacks)).toEqual(['event']);
  const callback = vi.fn();
  sdk.callCloudICP('status', [], callback);
  sdk.setCloudICP('status', 1, callback);
  const ids = Object.keys(callbacks).filter((key) => key !== 'event');
  expect(ids).toHaveLength(2);
  for (const id of ids) {
    const reply = callbacks[id]!;
    reply({ data: 1 });
    reply({ data: 2 });
  }
  expect(callback).toHaveBeenCalledTimes(2);
  postMessage.mockImplementationOnce(() => {
    throw new Error('端口已关闭');
  });
  expect(() => sdk.callCloudICP('status', [], callback)).toThrow('端口已关闭');
  expect(Object.keys(callbacks)).toEqual(['event']);
});

test('无解码器或发起查询失败，严格保留原通话号和单个失败事件', () => {
  const { context, sdk, postMessage, callbacks } = mediaPage();
  for (const entry of [
    undefined,
    {},
    {
      videoDecodeWorker: {
        postMessage: () => {
          throw new Error('已停止');
        },
      },
    },
  ]) {
    if (entry) context._mediaWssMap.set('042', entry);
    sdk.queryVideoInfo({ param: { cid: '042' } });
  }
  expect(postMessage).toHaveBeenCalledTimes(3);
  for (const [message] of postMessage.mock.calls) {
    expect(JSON.parse(message[0])).toEqual({
      type: 'SendVideoInfoResult',
      tabPageId: 1,
      value: { funcId: expect.any(String), resultVal: { cid: '042' } },
    });
  }
  expect(Object.keys(callbacks)).toEqual([]);
  context.cloudICP.config.mode = 'explore_one';
  context.cloudICP.dispatch.event = { EVENT_LIST: { MSPNotify: { OnQueryVideoInfoResult: {} } } };
  context.sendEvent2Page = vi.fn();
  sdk.queryVideoInfo({ param: { cid: '042' } });
  expect(context.sendEvent2Page).toHaveBeenCalledWith(1, {
    event: { eventName: 'OnQueryVideoInfoResult', rsp: '-1', value: { cid: '042' } },
  });
});

test('旧铃声的元数据及两遍定时器不能关闭同号新铃声，批量挂断不跳过相邻项和零号', async () => {
  const { sdk, context, read } = mediaPage();
  const sounds: Sound[] = [];
  class Sound extends EventTarget {
    dataset = {};
    duration = 1;
    play = vi.fn();
    pause = vi.fn();
    remove = vi.fn();
    constructor() {
      super();
      sounds.push(this);
    }
  }
  context.document.createElement = () => new Sound();
  context.AudioContext = class {
    createMediaElementSource = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    close = vi.fn(async () => {});
  };
  sdk.playRingtone({ cid: 42, stoneType: '183' });
  sounds[0]!.dispatchEvent(new Event('loadedmetadata'));
  await vi.advanceTimersByTimeAsync(500);
  sdk.playRingtone({ cid: '42', stoneType: 'In' });
  sounds[0]!.dispatchEvent(new Event('loadedmetadata'));
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(2500);
  expect(sounds[1]!.pause).not.toHaveBeenCalled();
  for (const cid of [0, 2, 3]) sdk.playRingtone({ cid, stoneType: '403' });
  sounds.at(-1)!.dispatchEvent(new Event('loadedmetadata'));
  await vi.advanceTimersByTimeAsync(2000);
  expect(sounds.at(-1)!.pause).toHaveBeenCalledOnce();
  sdk.stopAllRingtones_wrequst();
  expect(read('ringingList.length')).toBe(0);
  for (const sound of sounds) expect(sound.pause).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

/** 临时资源未进播放器字段，清理它们时出错也必须保留原画布并安排下一次恢复。 */
test('未挂载的新绘制器销毁抛错不阻断恢复，原画布可等待下次重试', async () => {
  const { context, read } = mediaPage();
  const gl = { isContextLost: () => false };
  let usable = false;
  const close = vi.fn(() => {
    throw new Error('候选绘制器无法关闭');
  });
  context.__MSP_GLRenderer = class {
    gl = usable ? gl : null;
    destroy = close;
  };
  const provisional = Object.assign(new EventTarget(), { width: 32, height: 18, getContext: () => gl });
  const recovered = Object.assign(new EventTarget(), { getContext: () => gl });
  const previous = { cloneNode: () => (usable ? recovered : provisional) };
  const player = { canvas: previous };
  expect(read('switchPlayerRenderToGL')(player, 'gl-yuv')).toBe(false);
  expect(player.canvas).toBe(previous);
  expect(close).toHaveBeenCalledOnce();
  expect([provisional.width, provisional.height]).toEqual([0, 0]);
  expect(vi.getTimerCount()).toBe(1);
  usable = true;
  await vi.advanceTimersByTimeAsync(1000);
  expect(player.canvas).toBe(recovered);
  expect(vi.getTimerCount()).toBe(0);
});

/** 旧上下文退出可能伴随驱动或自定义清理异常，不能让已经成功接管的画布进入另一个重试循环。 */
test('多窗口首次没有 WebGL，重试后旧绘制器退出抛错也只换一次画布，随后立即出图', async () => {
  const { context, read, log } = mediaPage();
  let available = false;
  const gl = { isContextLost: () => false };
  context.__MSP_GLRenderer = class {
    gl = gl;
    destroy = vi.fn();
  };
  const next = Object.assign(new EventTarget(), { getContext: () => (available ? gl : null) });
  const previous = {
    width: 320,
    height: 180,
    cloneNode: vi.fn(() => next),
    parentNode: { replaceChild: vi.fn() },
  };
  const oldGL = {
    gl: { isContextLost: () => true },
    destroy: vi.fn(() => {
      throw new Error('旧上下文释放失败');
    }),
  };
  const player = { canvas: previous, gl: oldGL, handleYUVData: vi.fn() };
  const sender = { postMessage: vi.fn() };
  const firstFrame = vi.fn();
  const link = { videoDecodeWorker: sender, videoPlayers: [player], mediaRebuildProbe: { firstFrame } };
  const deliver = read('deliverDecodedFrame');
  const frame = { target: sender, data: { type: 112, data: new Uint8Array(6) } };
  for (let index = 0; index < 25; index++) deliver(link, frame, 1);
  expect(previous.cloneNode).toHaveBeenCalledOnce();
  expect(firstFrame).not.toHaveBeenCalled();
  expect(log.mock.calls.filter(([message]) => String(message).includes('WebGL 暂不可用'))).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(1);
  available = true;
  await vi.advanceTimersByTimeAsync(1000);
  expect(previous.parentNode.replaceChild).toHaveBeenCalledExactlyOnceWith(next, previous);
  expect(oldGL.destroy).toHaveBeenCalledOnce();
  expect(player.canvas).toBe(next);
  expect(vi.getTimerCount()).toBe(0);
  deliver(link, frame, 1);
  expect(player.handleYUVData).toHaveBeenCalledOnce();
  expect(firstFrame).toHaveBeenCalledOnce();
  expect(sender.postMessage).toHaveBeenCalledTimes(26);
});

/** 二维上下文丢失时 drawImage 可以静默返回，不能据此认定重连后首帧就绪。 */
test('二维上下文丢失或绘制中丢失时仅归还原帧，恢复后才报告重连出图', () => {
  const { read } = mediaPage();
  const deliver = read('deliverDecodedFrame');
  const sender = { postMessage: vi.fn() };
  const firstFrame = vi.fn();
  const close = vi.fn();
  let lost = true;
  const player = {
    canvas: {},
    canvasCtx: { isContextLost: () => lost },
    handleFrame: vi.fn(),
    handleYUVData: vi.fn(),
    drawFirstImageOver: true,
    __glRecoverTimer: 1,
  };
  const link = { videoDecodeWorker: sender, videoPlayers: [player], mediaRebuildProbe: { firstFrame } };
  const frame = { target: sender, data: { type: 115, frameDecData: { close } } };
  deliver(link, frame, 1);
  deliver(link, { target: sender, data: { type: 112, data: new Uint8Array(6) } }, 1);
  expect(player.handleFrame).not.toHaveBeenCalled();
  expect(player.handleYUVData).not.toHaveBeenCalled();
  lost = false;
  player.handleFrame.mockImplementationOnce(() => {
    lost = true;
  });
  deliver(link, frame, 1);
  expect(firstFrame).not.toHaveBeenCalled();
  lost = false;
  deliver(link, frame, 1);
  expect(firstFrame).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledTimes(3);
  expect(sender.postMessage).toHaveBeenCalledTimes(4);
});

test('60 帧均无法绘制时不确认重建成功，仍归还每个序号和原生句柄，恢复后才确认', () => {
  const { read } = mediaPage();
  const deliver = read('deliverDecodedFrame');
  const sender = { postMessage: vi.fn() };
  const firstFrame = vi.fn();
  const player = {
    canvas: Object.assign(new EventTarget(), { cloneNode: () => ({}) }),
    handleYUVData: vi.fn(),
    handleFrame: vi.fn(),
  };
  const link = {
    videoDecodeWorker: sender,
    videoPlayers: [player],
    mediaRebuildProbe: { firstFrame },
    __renderMode: 'gl-frame',
  };
  const close = vi.fn();
  for (let seq = 0; seq < 60; seq++) {
    const data = seq % 2 ? { seq, type: 112, data: new Uint8Array(6) } : { seq, type: 115, frameDecData: { close } };
    deliver(link, { target: sender, data }, 1);
  }
  expect(sender.postMessage.mock.calls.map(([ack]) => ack)).toEqual(
    Array.from({ length: 60 }, (_, seq) => ({ seq, type: seq % 2 ? 130 : 131 })),
  );
  expect(close).toHaveBeenCalledTimes(30);
  expect(firstFrame).not.toHaveBeenCalled();
  expect(player.handleYUVData).not.toHaveBeenCalled();
  Object.assign(player, { gl: { gl: { isContextLost: () => false } }, __glInvalid: false });
  deliver(link, { target: sender, data: { type: 112, data: new Uint8Array(6) } }, 1);
  expect(firstFrame).toHaveBeenCalledOnce();
});
