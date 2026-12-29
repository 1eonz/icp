/**
 * 按组合清单执行真实的页端建链分片，外部只用本地假线程、假端口和可同步重入的回调。
 * 既核对上级收到的连接与回执，也观察发给两只 Worker 的原始对象和先后顺序。
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test, vi } from 'vitest';
import { modules } from '../../build/integrated/fragments';
import { finishPlayerStop, retireMediaLink } from '@/sdk/bridge/retire-link';

// 解码脚本可能在收到开通事件前加载失败。与正式组合保持相同顺序，使用真实的故障记录和监听入口。
const scripts = modules.page
  .filter((name) => ['protocol', 'release', 'decoder-fallback'].includes(name) || name.startsWith('connection'))
  .map((name) => readFileSync('src/sdk/noplugin/page/' + name + '.js', 'utf8'))
  .join('\n;\n');

/** 每条测试重新建立全局作用域和媒体表。故意设置同名全局页号，防止旧的局部省略规则被重构破坏。 */
function fixture() {
  const links = new Map<number, object>();
  const packets: { target: string; data: object; ports?: object[] }[] = [];
  const workers: { url: string; options?: object }[] = [];
  const log = vi.fn();
  const restfulRequest = vi.fn();
  const discarded = vi.fn();
  const stop = vi.fn();
  const abnormal = vi.fn();
  class Worker {
    readonly url: string;

    /** 记录经典收包线程和模块解码线程的原始创建参数，不启动网络。 */
    constructor(url: string, options?: object) {
      this.url = url;
      workers.push({ url, options });
    }

    /** 端口必须随消息的 transfer 列表一起传出。记录引用以便与构造出的 MessageChannel 逐一核对。 */
    postMessage(data: object, ports?: object[]) {
      packets.push({ target: this.url, data, ports });
    }
  }
  const sdk = runInNewContext(scripts + '\nnew ICPSDK_Dispatch_NoPlugin()', {
    Worker,
    console: { log: vi.fn(), warn: log, error: vi.fn() },
    MessageChannel: class {
      port1 = { side: 1 };
      port2 = { side: 2 };
    },
    tabPageId: '不可读取的同名全局页号',
    cloudICP: {
      userInfo: { ws: '192.0.2.20,444', param: 'bdc' },
      config: { mode: 'explore_more' },
      util: { getCurrentDate: () => '0', log, restfulRequest },
    },
    _mediaWssMap: links,
    handleAbnormalMediaClose: abnormal,
    icpMediaLifecycle: {
      retireMediaLink,
      finishMediaCleanup: finishPlayerStop,
      discardUnpublishedVideo: discarded,
      stopMediaWorker: stop,
      retireSharedMonitors: vi.fn(),
      releasePreview: vi.fn(),
    },
  });
  return { sdk, links, workers, packets, log, restfulRequest, stop, abnormal };
}

/** 视频连接只传视频服务器地址，音频 SSRC 仍与视频一起发送。监控参数必须原样保留 0、false 和 null。 */
test('视频建链先按顺序移交两个端口，保持 BDC 域名、监控重建参数和主从页日志', () => {
  const { sdk, workers, packets, log } = fixture();
  const param = {
    cid: '007',
    server_video: '192.0.2.21,456,extra',
    video_ssrc: '0001',
    audio_ssrc: 0,
    callee: 'cam',
    call: { callType: 4 },
    windowInfos: { playerContainerID: 'box', fmt: 0, mute: false, confirm: null, camera: undefined },
  };
  const create = vi.fn();
  const link = sdk.buildWebsocketCon(param, 'audioAndVideo', create);
  const rtp = 'js/worker/rtp.handle.worker.js';
  const decode = 'js/worker/video.play.worker.js';
  const { port1, port2 } = link.channel;
  expect(sdk.buildWebsocketCon.length).toBe(3);
  expect(workers).toEqual([{ url: rtp }, { url: decode, options: { type: 'module' } }]);
  expect(packets).toEqual([
    { target: rtp, data: { type: 3, port: port1 }, ports: [port1] },
    { target: decode, data: { type: 3, port: port2 }, ports: [port2] },
    {
      target: rtp,
      data: {
        type: 4,
        websocketParam: {
          wssUrl: 'wss://bdc1920221.eapp610.huawei.com:456',
          videoArr: ['192.0.2.21', '456', 'extra'],
          videoSsrc: '0001',
          audioArr: null,
          audioSsrc: 0,
          type: 'audioAndVideo',
          cid: '007',
        },
      },
    },
  ]);
  expect(packets[0]!.ports![0]).toBe(port1);
  expect(packets[1]!.ports![0]).toBe(port2);
  expect(link.startParam).toBe(param);
  expect(link.hanndleData).toBe(create);
  expect(link.monitorRequest.monitorParam).not.toHaveProperty('camera');
  expect(link.monitorRequest).toEqual({
    to: 'cam',
    playerContainerID: 'box',
    monitorParam: { fmt: 0, mute: false, confirm: null },
  });
  expect(log.mock.calls.every(([page]) => page === undefined)).toBe(true);
  expect(create).not.toHaveBeenCalled();
});

test.each(['192.0.2.20', '0.0.0.0'])('组呼仅采集时保持连接，使用默认域名并在打开时先提交回执 %s', async (address) => {
  const { sdk, links, packets, workers, restfulRequest, stop, abnormal } = fixture();
  const ack = {};
  const param = { cid: 10, server: address + ',443', audio_ssrc: '01', ackReplyParam: ack, rsp: 1006 };
  const capture = { stop: vi.fn() };
  const create = vi.fn((owner: object) => {
    expect(restfulRequest).toHaveBeenCalledOnce();
    links.set(10, { connect: owner, capture });
    return null;
  });
  const link = sdk.buildWebsocketCon(param, 'audio', create);
  expect(workers).toHaveLength(1);
  expect(packets).toHaveLength(1);
  expect(packets[0]!.data).toEqual({
    type: 4,
    websocketParam: {
      wssUrl: 'wss://eapp610.huawei.com:443',
      videoArr: null,
      videoSsrc: null,
      audioArr: [address, '443'],
      audioSsrc: '01',
      type: 'audio',
      cid: 10,
    },
  });
  expect(restfulRequest).not.toHaveBeenCalled();
  const receive = link.rtpHandleWorker.onmessage;
  await receive({ data: { type: 5, cid: 10 } });
  expect(restfulRequest.mock.calls[0]![0]).toBe(ack);
  expect(ack).toEqual({ cid: 10, ackflag: true, callback: expect.any(Function) });
  expect(create).toHaveBeenCalledOnce();
  expect(link.readyState).toBe(1);
  expect(link.MspPlayer).toBeNull();
  expect(stop).not.toHaveBeenCalled();
  // 网络先报错再关闭。等待原收包线程给出 close 后才能决定是否重建，迟到的第二次关闭不能重复触发。
  await receive({ data: { type: 8, data: { cid: 10 } } });
  expect(stop).toHaveBeenCalledOnce();
  expect(capture.stop).toHaveBeenCalledOnce();
  expect(abnormal).not.toHaveBeenCalled();
  const closed = { cid: 10, code: 1006 };
  await receive({ data: { type: 7, data: closed } });
  await receive({ data: { type: 7, data: closed } });
  expect(abnormal).toHaveBeenCalledExactlyOnceWith(link, closed);
  expect(links.size).toBe(0);
});

/** 异步停止和宿主日志均失败时，不能产生未处理的拒绝，也不能把旧设备的异常正文传给上级。 */
test('过期采集停止拒绝时保留同号新连接，日志抛错仍完成回收', async () => {
  const { sdk, links, log } = fixture();
  const next = { connect: {}, capture: { stop: vi.fn() } };
  const capture = {
    stop: vi.fn(async () => {
      links.set(12, next);
      throw new Error('旧设备私有信息');
    }),
  };
  // 加载完毕时旧连接刚刚关闭。只有这一代的停止会失败，下一代已进入通话表。
  const link = sdk.buildWebsocketCon({ cid: 12, server: '0.0.0.0,443' }, 'audio', (owner: { readyState: number }) => {
    owner.readyState = 0;
    links.set(12, { connect: owner, capture });
    return null;
  });
  log.mockImplementation((message) => {
    if (typeof message === 'string' && message.startsWith('[ICP][capture]')) throw new Error('宿主不接收日志');
  });
  await link.rtpHandleWorker.onmessage({ data: { type: 5, cid: 12 } });
  await vi.waitFor(() => expect(log).toHaveBeenCalledWith('[ICP][capture] 过期采集异步停止失败'));
  expect(JSON.stringify(log.mock.calls)).not.toContain('旧设备私有信息');
  expect(capture.stop).toHaveBeenCalledOnce();
  expect(link.closedByRelease).toBe(true);
  expect(links.get(12)).toBe(next);
  expect(next.capture.stop).not.toHaveBeenCalled();
});

/** 设备授权迟到时旧连接已关闭。旧采集器的 stop 可能通过业务回调开出同号新连接。 */
test.each([false, true])('迟到的空播放器清理采集器时保留同步重开的同号会话，停止抛错 %s', async (throws) => {
  const { sdk, links } = fixture();
  const next = { connect: {}, capture: { stop: vi.fn() } };
  const error = new Error('上级停止回调失败');
  const capture = {
    stop: vi.fn(() => {
      links.set(12, next);
      if (throws) throw error;
    }),
  };
  const create = (owner: { readyState: number }) => {
    owner.readyState = 0;
    links.set(12, { connect: owner, capture });
    return null;
  };
  const link = sdk.buildWebsocketCon({ cid: 12, server: '0.0.0.0,443' }, 'audio', create);
  const pending = link.rtpHandleWorker.onmessage({ data: { type: 5, cid: 12 } });
  if (throws) await expect(pending).rejects.toBe(error);
  else await pending;
  expect(capture.stop).toHaveBeenCalledOnce();
  expect(links.get(12)).toBe(next);
  expect(next.capture.stop).not.toHaveBeenCalled();
  expect(link.closedByRelease).toBe(true);
});
