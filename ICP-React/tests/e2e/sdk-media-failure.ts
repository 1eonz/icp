/**
 * 在独立 SDK 的空白上级页通过公开 register 订阅失败。页面、权限错误映射、采集器与播放器用打包版本，
 * 只用本地收包替身和明确拒绝的浏览器接口，绝不访问设备、发送信令或读取私有函数表。
 */
import { expect, type Page } from '@playwright/test';
import { openMonitorHost } from './sdk-monitor';

/** 同一持续事件既可能通知采集失败，也可能继续交付视频或音频。两种消息分别保留原始字段。 */
type Notice = { eventName: 'onMediaNotify' } & (
  | { rsp: '-1'; value: { cid: string; desc: string; playerContainerID?: string } }
  | { rsp: '0'; value: { cid: string; format: string; data: Int8Array | Uint8Array } }
);
type Subscriber = {
  register(input: { eventType: string; eventName: string; callback: (notice: Notice) => void }): void;
};

/** 组呼连续拒绝两次，会议拒绝一次并保留下行。两者共用原 register，不能在失败后启动采集。 */
export async function exerciseCaptureDenial(scenario: 'group' | 'monitor' | 'conference') {
  const checkMonitor = scenario === 'monitor';
  const conference = scenario === 'conference';
  class LocalReceiver {
    onmessage!: (message: {
      target?: LocalReceiver;
      data: { type: number; cid: string } & Record<string, unknown>;
    }) => Promise<void>;
    retired = 0;
    subscribed = false;
    /** 仅回复原本地停止端口，所有建链请求均留在测试页。 */
    postMessage(message: { type: number; switch?: string }, ports?: MessagePort[]) {
      if (message.type === 122) this.subscribed = message.switch === '1';
      if (message.type !== 101) return;
      ports?.[0]?.postMessage(true);
      ports?.[0]?.close();
    }
    terminate() {
      this.retired++;
    }
  }
  type Link = {
    rtpHandleWorker: LocalReceiver;
    videoDecodeWorker?: LocalReceiver;
    readyState: number;
    closedByRelease?: boolean;
  };
  const host = window as unknown as {
    localDispatch: {
      event: Subscriber;
      util: { getSessionID(input: object): void };
      device: { audioDevices: object[]; videoDevices: object[]; micPermission?: string };
      noplugin: {
        buildWebsocketCon(input: object, kind: string, create: unknown): Link;
        hanndleData_1006: unknown;
        hanndleData_3003_3006: unknown;
        setMediaMode(input: object): void;
        pauseMonitorVideo(input: object): void;
        hanndleData_2045(input: object): Promise<void>;
        closeMspPlayerAndDom(cid: string): void;
      };
    };
    VideoCapture: { prototype: { start(): Promise<void> } };
  };
  const { event, noplugin, device } = host.localDispatch;
  const notices: Notice[] = [];
  event.register({ eventType: 'MSPNotify', eventName: 'onMediaNotify', callback: (notice) => notices.push(notice) });
  const receiver = window.Worker;
  const devices = navigator.mediaDevices;
  const get = devices.getUserMedia;
  const previous = device.audioDevices;
  const cameras = device.videoDevices;
  const permission = device.micPermission;
  const capture = host.VideoCapture.prototype;
  const start = capture.start;
  // 仅控制用例需要通过旧通话号校验并模拟已登录。已有采集失败用例保留带零编号。
  const cid = checkMonitor ? '16' : '0016';
  const controls: { rsp: string; desc: string }[] = [];
  if (checkMonitor) host.localDispatch.util.getSessionID({ value: { isdn: 'local', session: 'test' } });
  let requests = 0;
  let starts = 0;
  try {
    window.Worker = LocalReceiver as unknown as typeof Worker;
    device.audioDevices = [{}];
    if (conference) device.videoDevices = [{}];
    device.micPermission = 'prompt';
    devices.getUserMedia = async () => {
      requests++;
      throw new DOMException('仅供本机测试的设备标识', 'NotAllowedError');
    };
    capture.start = function () {
      starts++;
      return start.call(this);
    };
    const input = conference
      ? {
          cid,
          rsp: 3006,
          call: { callType: 8 },
          callStatusMgr: { VIDEO: 1, MONITOR: 4, VIDEOCONF: 8 },
          fmt: '4',
          audio: '0',
          audio_ssrc: 42,
          video_ssrc: 43,
          videopttype: '102',
          server_video: '127.0.0.1,8443',
          windowInfos: { playerContainerID: 'playerDiv1' },
        }
      : { cid, rsp: 1006, user: 'local', speaker: 'local', audio: '0', audio_ssrc: 42, server: '127.0.0.1,8443' };
    const link = noplugin.buildWebsocketCon(
      input,
      conference ? 'audioAndVideo' : 'audio',
      conference ? noplugin.hanndleData_3003_3006 : noplugin.hanndleData_1006,
    );
    const worker = link.rtpHandleWorker;
    const decoder = link.videoDecodeWorker;
    // 模拟共享业务已经接通，解码器尚未挂载。失败通知之后仍应通过同一订阅收到成功的下行包。
    if (conference) noplugin.setMediaMode({ value: { cid, type: '2', switch: '1' } });
    await worker.onmessage({ data: { type: 5, cid } });
    await new Promise((done) => setTimeout(done, 0));
    if (checkMonitor) {
      // 只有采集器的媒体项已入表。检查返回时次数，后面的换权重试也必须继续到达该采集器。
      for (const opType of ['pause', 'play']) {
        const count = controls.length;
        noplugin.pauseMonitorVideo({
          cid,
          opType,
          callback: (result: { rsp: string; desc: string }) => controls.push(result),
        });
        if (controls.length !== count + 1) throw new Error('监控控制未同步回调一次');
      }
    }
    const connected = link.readyState === 1 && !link.closedByRelease;
    if (conference) {
      if (!decoder?.subscribed || !document.querySelector('#playerDiv1 canvas')) throw new Error('未保留会议下行');
      // 仅验证真实页端收到 124 时的持续分发，字节为合成标记。实际压缩数据在本机录制回放单独比对。
      await decoder.onmessage({
        target: decoder,
        data: { type: 124, cid, format: 'H264', data: Int8Array.of(1, 2, 3) },
      });
    } else await noplugin.hanndleData_2045({ cid });
    noplugin.closeMspPlayerAndDom(cid);
    const limit = performance.now() + 2000;
    while ((!worker.retired || (decoder && !decoder.retired)) && performance.now() < limit)
      await new Promise((done) => setTimeout(done, 10));
    return { requests, starts, connected, retired: worker.retired + (decoder?.retired ?? 0), controls, notices };
  } finally {
    noplugin.closeMspPlayerAndDom(cid);
    window.Worker = receiver;
    devices.getUserMedia = get;
    device.audioDevices = previous;
    device.videoDevices = cameras;
    device.micPermission = permission;
    capture.start = start;
  }
}

/**
 * 先在真实收包和解码线程中完成首画，再从两代解码线程分别发出内部 133。
 * 检查原 301 没有重拨，第一次退出不报告失败，第二次只留收包线程，最终由上级按原号执行 305。
 */
export async function verifyDecoderFailureNotice(page: Page) {
  const notices = await page.evaluateHandle(() => {
    const host = window as unknown as { localDispatch: { event: Subscriber } };
    const messages: Notice[] = [];
    host.localDispatch.event.register({
      eventType: 'MSPNotify',
      eventName: 'onMediaNotify',
      callback: (notice) => {
        if (notice.rsp !== '0') messages.push(notice);
      },
    });
    return messages;
  });
  const { probe, read } = await openMonitorHost(page, '并发启动', 1);
  const decoders = () => page.workers().filter((worker) => worker.url().endsWith('/video.play.worker.js'));
  try {
    await expect.poll(async () => (await read()).visible, { timeout: 15000 }).toBe(1);
    const first = decoders()[0]!;
    // 只注入恢复耗尽这一条消息，独立线程的实际重试预算与超时由另一个回归套件验证。
    // 页面处理 133 后会立即 terminate 原线程。让注入在下一任务执行，使 Firefox 能先返回
    // evaluate 的确认。最终仍逐一检查新线程身份、退出、通知和业务请求，不能靠等待时间判定成功。
    async function exhaust(worker: typeof first) {
      await worker.evaluate(() => {
        setTimeout(() => self.postMessage({ type: 133, cid: '0001' }), 50);
      });
    }
    await exhaust(first);
    await expect.poll(() => decoders().length === 1 && decoders()[0] !== first).toBe(true);
    expect(await notices.jsonValue()).toEqual([]);
    await exhaust(decoders()[0]!);
    await expect.poll(() => page.workers().length).toBe(1);
    expect(decoders()).toHaveLength(0);
    expect((await read()).signals.map(([op]) => op)).toEqual([301]);
    expect(await notices.jsonValue()).toEqual([
      {
        eventName: 'onMediaNotify',
        rsp: '-1',
        value: { cid: '0001', desc: '解码线程恢复失败', playerContainerID: 'screen-0' },
      },
    ]);
    await probe.evaluate((host) => host.release());
    await expect.poll(() => page.workers().length).toBe(0);
    const result = await read();
    expect(result.signals.filter(([op]) => op === 305)).toEqual([[305, '0001']]);
    expect(result.queries).toBe(0);
    expect(await notices.jsonValue()).toHaveLength(1);
  } finally {
    if (!page.isClosed()) await probe.evaluate((host) => host.dispose());
    await probe.dispose();
    await notices.dispose();
  }
}
