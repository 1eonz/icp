/**
 * 独立 SDK 的监控握手与并发启动夹具。空白上级页仍加载正式经典脚本、真实 RTP/解码线程与播放器。
 * 只替代媒体 WebSocket 对端和共享业务端口，不要求真实平台、设备或 React。灰度和 SSRC 均为合成值。
 */
import { writeFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { watchMemory, memoryBlock } from './ladder-memory';
import type { TestWindow } from './legacy-port';

type CancelTiming = '重试间隔原号关闭' | '重建等首帧原号关闭';
type MonitorFault = '断线恢复' | '释放不重拨' | CancelTiming;
// 拆窗后断线单独检查真实 DOM 与首次释放，不进入保留其它路的并发启动报告。
type Scenario =
  | MonitorFault
  | '重建耗尽通知上级'
  | '拆窗后断线'
  | '首次握手失败'
  | '首次构造失败'
  | '收包线程运行异常'
  | '并发启动'
  | '暂停恢复';
type Signal = { cid: string; video_ssrc: number; audio_ssrc: number; windowInfos: { playerContainerID: string } };
type Link = {
  rtpHandleWorker: Worker;
  videoDecodeWorker: Worker;
  mediaRebuildProbe: object | null;
  /** 只观察开通后本路播放器已有的暂停状态，释放时允许实例已被清理。 */
  MspPlayer?: { pauseStatus: boolean } | null;
  closedByRelease?: boolean;
};
type MonitorHost = TestWindow & {
  localConfig: {
    decodeType: number;
    monitorReconnectDelayMs: number;
    monitorReconnectMaxRetries: number;
    monitorReconnectPolicy?: string;
  };
  localDispatch: {
    event: { register(input: { eventType: string; eventName: string; callback: (message: unknown) => void }): void };
    video: {
      monitorVideo(input: { to: string; playerContainerID: string; callback: (data: { rsp: string }) => void }): void;
      release(input: { cid: string; callback: (data: { rsp: string }) => void }): void;
    };
    noplugin: {
      buildWebsocketCon(param: Signal, type: string, create: unknown): Link;
      pauseMonitorVideo(input: object): void;
    };
    util: { pauseMonitorVideo(input: object): void };
  };
};

/**
 * 该函数独立序列化到经典收包线程。真实脚本仍从原 URI 经 importScripts 进入。
 * 收到两份合法首包之后才以 40 ms 一帧发送 H.264。每帧重发完整的合成关键帧，便于单独核实重建。
 */
function socketFixture(
  source: string,
  units: number[][][],
  fail: boolean,
  rejectCreate: boolean,
  holdPicture: boolean,
) {
  const channel = self as unknown as {
    MozWebSocket?: unknown;
    WebSocket: unknown;
    importScripts(url: string): void;
    drop: () => void;
    waitingPicture?: boolean;
  };
  class LocalSocket {
    onopen!: (event: object) => void;
    onclose!: (event: object) => void;
    onerror!: (event: object) => void;
    onmessage?: (event: { data: ArrayBuffer }) => void;
    active = true;
    ssrc = 0;
    seq = 0;
    stamp = 90000;
    timer?: ReturnType<typeof setInterval>;
    constructor() {
      // 无效地址等错误发生在浏览器接受构造请求之前，因而不会再有原生 error 或 close 事件。
      if (rejectCreate) throw new DOMException('合成地址不可用', 'SyntaxError');
      // 仅由此测试线程主动触发正常的网络错误与关闭事件，不能直接调用 SDK 的恢复方法。
      channel.drop = () => {
        this.onerror({});
        this.onclose({ code: 1006, reason: '' });
        this.close();
      };
      setTimeout(() => {
        if (!this.active) return;
        if (fail) {
          this.onerror({});
          this.onclose({ code: 1006, reason: '' });
        } else this.onopen({});
      }, 0);
    }
    /** 逐路验证视频和音频首包的原型及顺序。首包携带的同步源决定本路图像，不能混用另一窗的输入。 */
    send(bytes: Uint8Array) {
      const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (bytes.byteLength !== 12 || header.getUint8(1) !== 96 || header.getUint16(2) !== 1)
        throw new Error('首包字段变化');
      const ssrc = header.getUint32(8);
      if (!this.ssrc) {
        this.ssrc = ssrc;
        return;
      }
      const clip = units[(this.ssrc - 520000) / 2];
      if (ssrc !== this.ssrc + 1 || !clip || this.timer) throw new Error('媒体同步源不匹配或重复首包');
      // 仅重建取消组让对端在握手完成并收齐两个首包后静默。页面必须在尚未见到新画面时仍能按原号关闭。
      if (holdPicture) {
        channel.waitingPicture = true;
        return;
      }
      this.timer = setInterval(() => {
        for (const [index, unit] of clip.entries()) {
          const packet = new Uint8Array(12 + unit.length);
          const view = new DataView(packet.buffer);
          packet[0] = 128;
          packet[1] = 102 | (index === clip.length - 1 ? 128 : 0);
          view.setUint16(2, ++this.seq);
          view.setUint32(4, this.stamp);
          view.setUint32(8, this.ssrc);
          packet.set(unit, 12);
          this.onmessage?.({ data: packet.buffer });
        }
        this.stamp += 3600;
      }, 40);
    }
    /** 原收包线程自己执行停止和确认。本地只停止数据源，不合成新的业务事件。 */
    close() {
      this.active = false;
      clearInterval(this.timer);
    }
  }
  channel.MozWebSocket = channel.WebSocket = LocalSocket;
  channel.importScripts(source);
}

/**
 * 每路由浏览器编码一张不同亮度的 160×96 I420。拆分 Annex B 的三/四字节起始码，各单元单包发送，
 * 避免测试生成器与正式解码逻辑共用封装代码。此输入只能测启动及隔离，不能衡量播放容量或画质。
 */
export async function grayClips(count: number) {
  const width = 160;
  const height = 96;
  const clips: number[][][] = [];
  for (let slot = 0; slot < count; slot++) {
    const units: number[][] = [];
    const encoder = new VideoEncoder({
      error(error) {
        throw error;
      },
      output(chunk) {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        const offsets: { pos: number; head: number }[] = [];
        for (let index = 2; index < bytes.length; index++) {
          if (bytes[index] === 1 && !bytes[index - 2] && !bytes[index - 1]) {
            offsets.push({ pos: index - (bytes[index - 3] === 0 ? 3 : 2), head: index + 1 });
          }
        }
        for (const [index, item] of offsets.entries()) {
          const unit = bytes.subarray(item.head, offsets[index + 1]?.pos);
          const type = unit[0]! & 31;
          if (type !== 5 && type !== 7 && type !== 8) continue;
          if (unit.length > 1400) throw new Error('灰度关键帧超出单包预算');
          units.push(Array.from(unit));
        }
      },
    });
    const pixels = new Uint8Array((width * height * 3) / 2).fill(128);
    pixels.fill(40 + slot * 20, 0, width * height);
    const frame = new VideoFrame(pixels, { format: 'I420', codedWidth: width, codedHeight: height, timestamp: 0 });
    try {
      encoder.configure({
        codec: 'avc1.42E01F',
        width,
        height,
        framerate: 25,
        bitrate: 240000,
        latencyMode: 'realtime',
        avc: { format: 'annexb' },
      });
      encoder.encode(frame, { keyFrame: true });
      await encoder.flush();
    } finally {
      frame.close();
      if (encoder.state !== 'closed') encoder.close();
    }
    if (![5, 7, 8].every((type) => units.some((unit) => (unit[0]! & 31) === type)))
      throw new Error('缺少 H.264 参数集或关键帧');
    clips.push(units);
  }
  return clips;
}

/**
 * 仅测试宿主持有返回的连接。分别观察收包线程的实际 open、解码输出和正常停止，
 * 不修改 SDK 回调、终止流程、媒体参数或解码器全局对象。
 */
function monitorHost(options: { scenario: Scenario; source: string; clips: number[][][] }) {
  const host = window as unknown as MonitorHost;
  const { noplugin, video } = host.localDispatch;
  const { scenario, source, clips } = options;
  const failed = scenario === '释放不重拨';
  const reportFailure = scenario === '重建耗尽通知上级';
  const notices: unknown[] = [];
  if (reportFailure) {
    // 以公开接口订阅真实失败通知，不直接改函数表。三轮采用正式 2、4、8 秒间隔。
    host.localConfig.monitorReconnectPolicy = 'notify';
    host.localDispatch.event.register({
      eventType: 'MSPNotify',
      eventName: 'onMediaNotify',
      callback: (message) => notices.push(message),
    });
  }
  const nativeWorker = window.Worker;
  const build = noplugin.buildWebsocketCon;
  const urls: string[] = [];
  // 并发场景按真实收包线程查找要断开的那一路。不同浏览器向上级暴露 Worker 的顺序可能不同。
  const socketUrls = new WeakMap<Worker, string>();
  const links: Link[] = [];
  const starts: { cid: string; openMs: number; frameMs: number; frames: number; invalid: number }[] = [];
  const responses: string[] = [];
  const closed: string[] = [];
  let startMs = 0;
  host.mediaCalls = {};
  host.localConfig.decodeType = 1;
  // 正常恢复保留默认次数与时间。耗尽场景只缩短允许配置的两次尝试间隔，仍保留原状态查询延时。
  if (failed) {
    host.localConfig.monitorReconnectMaxRetries = 2;
    host.localConfig.monitorReconnectDelayMs = 120;
  }
  window.Worker = new Proxy(nativeWorker, {
    construct(target, args) {
      if (String(args[0]) !== 'js/worker/rtp.handle.worker.js') return Reflect.construct(target, args);
      const script = new URL(String(args[0]), document.baseURI).href;
      const rebuilding = urls.length >= clips.length;
      // 第一轮各路都正常开通，只有断线后新建的套接字才可能握手失败或不返回首帧。原 SDK 计时器照常运行。
      const fail =
        (scenario === '首次握手失败' && !urls.length) ||
        (rebuilding && (failed || reportFailure || scenario === '重试间隔原号关闭'));
      const rejectCreate = scenario === '首次构造失败' && !urls.length;
      const holdPicture = rebuilding && scenario === '重建等首帧原号关闭';
      const body = '(' + source + ')(...' + JSON.stringify([script, clips, fail, rejectCreate, holdPicture]) + ');';
      const url = URL.createObjectURL(new Blob([body], { type: 'text/javascript' }));
      urls.push(url);
      const worker = new target(url);
      socketUrls.set(worker, url);
      return worker;
    },
  });
  noplugin.buildWebsocketCon = function (param, type, create) {
    const link = build.call(this, param, type, create);
    links.push(link);
    const detail = { cid: param.cid, openMs: 0, frameMs: 0, frames: 0, invalid: 0 };
    starts.push(detail);
    const slot = (param.video_ssrc - 520000) / 2;
    link.rtpHandleWorker.addEventListener('message', (event) => {
      if (event.data.type === 5) detail.openMs = Math.round(performance.now() - startMs);
    });
    link.videoDecodeWorker.addEventListener('message', (event) => {
      if (event.data.type !== 112) return;
      const { width, height, data } = event.data;
      if (!detail.frames) detail.frameMs = Math.round(performance.now() - startMs);
      if (width !== 160 || height !== 96 || Math.abs(new Uint8Array(data)[0]! - (40 + slot * 20)) > 6) detail.invalid++;
      detail.frames++;
    });
    return link;
  };

  const slots = clips.map((_, slot) => {
    const node = document.createElement('div');
    node.id = 'screen-' + slot;
    node.style.cssText = 'display:inline-block;width:160px;height:96px';
    document.body.appendChild(node);
    // 暂停校验遵循原 checkCid，不接受前导零。其余场景仍用原始带零编号检查建链和释放。
    const cid = scenario === '暂停恢复' ? String(42 + slot) : '000' + (slot + 1);
    return { node, cid, to: '8800' + slot, video: 520000 + slot * 2 };
  });

  return {
    /** 从旧上级监控接口发起 301。收到独立受理回执后，服务替身再经原端口发出 STARTMEDIA。 */
    start() {
      startMs = performance.now();
      for (const item of slots) {
        video.monitorVideo({
          to: item.to,
          playerContainerID: item.node.id,
          callback: ({ rsp }) => {
            responses.push(rsp);
            if (rsp !== '0') return;
            host.mediaCalls![item.cid] = { callState: 2 };
            host.deliverMedia(13, {
              cid: item.cid,
              rsp: 3003,
              callee: item.to,
              websocketType: 'audioAndVideo',
              video_ssrc: item.video,
              audio_ssrc: item.video + 1,
              server_video: '127.0.0.1,8443',
              call: { callType: 4 },
              callStatusMgr: { VIDEO: 1, MONITOR: 4, VIDEOCONF: 8 },
              audio: '0',
              fmt: '4',
              videopttype: '102',
              windowInfos: { playerContainerID: item.node.id, videoResizeMode: '0' },
            });
          },
        });
      }
    },
    /** 只在单路控制测试调用。保留当前线程的函数引用，不能假设回调可以随 JSON 发往共享线程。 */
    control() {
      const responses: { rsp: string; desc: string }[] = [];
      const paused: (boolean | undefined)[] = [];
      let synchronous = true;
      for (const opType of ['pause', 'pause', 'play', 'play']) {
        const index = paused.length;
        const value = {
          cid: slots[0]!.cid,
          opType,
          callback: (result: { rsp: string; desc: string }) => responses.push(result),
        };
        const returned =
          index % 2 ? noplugin.pauseMonitorVideo(value) : host.localDispatch.util.pauseMonitorVideo({ value });
        if (returned !== undefined || responses.length !== index + 1) synchronous = false;
        paused.push(links[0]?.MspPlayer?.pauseStatus);
      }
      return { responses, paused, synchronous };
    },
    /** 只从最初受理时保存的原号释放，不能从后续重建对象读取新的通话号。 */
    release(index?: number) {
      const selected = index == null ? slots : [slots[index]!];
      for (const item of selected) video.release({ cid: item.cid, callback: ({ rsp }) => closed.push(rsp) });
    },
    /** 仅从第一次建链的真实收包线程取得本地地址。断线事件在该线程内注入。 */
    socketUrl(cid: string) {
      const first = starts.findIndex((entry) => entry.cid === cid);
      if (!links[first]) throw new Error('缺少初始监控连接');
      return socketUrls.get(links[first].rtpHandleWorker);
    },
    /** 重建时只取真正属于该编号、尚在等待首画的收包线程地址，避免把第一次出画当成已经重建成功。 */
    pendingSocketUrl(cid: string) {
      const current = links.find((entry, index) => starts[index]!.cid === cid && entry.mediaRebuildProbe);
      return current && socketUrls.get(current.rtpHandleWorker);
    },
    /** 原号已退出后只关闭存活的窗口。不能再释放一次故障路来抵消内部泄漏。 */
    releaseOthers(index: number) {
      for (let i = 0; i < slots.length; i++) if (i !== index) this.release(i);
    },
    /** 只返回合成标识和次数。每次确认恢复同时要求真实输出及原探测器已经核验当前呼叫。 */
    read() {
      return {
        starts,
        notices,
        responses,
        closed,
        queries: host.wireRecords.filter((item) => item.type === 'getCloudICP').length,
        signals: host.wireRecords
          .filter((item) => item.op === 301 || item.op === 305)
          .map((item) => [item.op, item.args?.cid]),
        visible: links.filter(
          (link, index) => !link.closedByRelease && !link.mediaRebuildProbe && starts[index]!.frames >= 3,
        ).length,
        retired: links.filter((link) => link.closedByRelease).length,
      };
    },
    /** 先检查 SDK 已自行停止，再撤下测试脚本。不能依靠撤销 URL 或关页掩盖残留线程。 */
    dispose() {
      window.Worker = nativeWorker;
      noplugin.buildWebsocketCon = build;
      for (const { node } of slots) node.remove();
      for (const url of urls) URL.revokeObjectURL(url);
      delete host.mediaCalls;
    },
  };
}

/** 同一页面只创建这一批合成窗口。按浏览器实际请求统计独立 sdk.wasm，页面内嵌的播放器不计入。 */
export async function openMonitorHost(page: Page, scenario: Scenario, count: number) {
  const clips = await page.evaluate(grayClips, count);
  const probe = await page.evaluateHandle(monitorHost, { scenario, source: socketFixture.toString(), clips });
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/worker/wasm/sdk.wasm')) requests.push(request.method());
  });
  const read = () => probe.evaluate((host) => host.read());
  await probe.evaluate((host) => host.start());
  return { probe, requests, read };
}

/** 构造、握手、已开通后断线和恢复耗尽均核对上级原 301、305 和本地查询次数。平台及网络为离线替身。 */
export async function verifyMonitorRecovery(
  page: Page,
  scenario: Exclude<Scenario, '并发启动' | '暂停恢复' | CancelTiming>,
) {
  let interrupted = 0;
  // 只计固定标签。error 之后还会出现 close，两者不能重复报告，测试也不保存其它日志内容。
  page.on('console', (message) => {
    if (message.text().startsWith('[ICP][video-input]')) interrupted++;
  });
  const { probe, read, requests } = await openMonitorHost(page, scenario, 1);
  try {
    const firstHandshake = scenario === '首次握手失败' || scenario === '首次构造失败';
    const exhausted = scenario === '释放不重拨';
    const removed = scenario === '拆窗后断线';
    await expect.poll(async () => (await read()).visible, { timeout: 15000 }).toBe(1);
    // 正常首画后先拆宿主，保留共享呼叫表中的通话。只让真实收包线程随后报告 error 和 1006。
    if (removed) await page.locator('#screen-0').evaluate((node) => node.remove());
    if (!firstHandshake) {
      const rtp = page.workers().find((worker) => worker.url().startsWith('blob:'))!;
      if (scenario === '收包线程运行异常') {
        // 已开通后收包线程中的未捕获异常会令其自行退出。用独立任务抛错，防止测试框架直接捕获异常。
        // 替身不另发 WebSocket error/close。用例必须靠真实工作线程的异常通知唤起原号恢复。
        await rtp.evaluate(() => {
          setTimeout(() => {
            throw new Error('模拟收包线程已无法继续运行');
          }, 0);
        });
      } else await rtp.evaluate(() => (self as unknown as { drop: () => void }).drop());
    }
    if (removed) {
      // 容器已没有读者，第一次状态查询后应直接按原编号释放，不再等待第二次握手或首画。
      await expect.poll(async () => (await read()).signals.length, { timeout: 10000 }).toBe(2);
      await expect.poll(() => page.workers().length).toBe(0);
      expect(await read()).toMatchObject({
        retired: 1,
        queries: 1,
        responses: ['0'],
        signals: [
          [301, undefined],
          [305, '0001'],
        ],
      });
      expect((await read()).starts).toHaveLength(1);
      expect(interrupted).toBe(1);
      return;
    }
    if (scenario === '重建耗尽通知上级') {
      // 原路已成功出图，三次重建均在握手阶段失败。收到失败后仍由上级明确调用一次 305。
      await expect.poll(async () => (await read()).notices.length, { timeout: 25000 }).toBe(1);
      await expect.poll(() => page.workers().length).toBe(0);
      const before = await read();
      expect(before.notices).toEqual([
        {
          eventName: 'onMediaNotify',
          rsp: '-1',
          value: { cid: '0001', playerContainerID: 'screen-0', desc: '监控媒体连接恢复失败' },
        },
      ]);
      expect(before.signals).toEqual([[301, undefined]]);
      expect(before.starts).toHaveLength(4);
      expect(before.retired).toBe(4);
      expect(before.starts.every((item) => item.cid === '0001')).toBe(true);
      await probe.evaluate((host) => host.release());
      await expect.poll(async () => (await read()).closed).toEqual(['0']);
      const after = await read();
      expect(after.signals).toEqual([
        [301, undefined],
        [305, '0001'],
      ]);
      expect(after.notices).toHaveLength(1);
      return;
    }
    if (exhausted) {
      await expect.poll(async () => (await read()).retired, { timeout: 10000 }).toBe(3);
      await expect.poll(async () => (await read()).signals.length).toBe(2);
      // 再跨过两个已配置的重试间隔，确认释放回包不会触发一次新的 301。
      await page.waitForTimeout(350);
    } else {
      await expect.poll(async () => (await read()).starts.length, { timeout: 10000 }).toBe(2);
      await expect.poll(async () => (await read()).visible, { timeout: 12000 }).toBe(1);
      expect((await read()).signals).toEqual([[301, undefined]]);
      await probe.evaluate((host) => host.release());
      await expect.poll(async () => (await read()).closed).toEqual(['0']);
    }
    await expect.poll(() => page.workers().length).toBe(0);
    const result = await read();
    expect(result.responses).toEqual(['0']);
    expect(result.signals).toEqual([
      [301, undefined],
      [305, '0001'],
    ]);
    expect(result.retired).toBe(exhausted ? 3 : 2);
    expect(result.queries).toBe(2);
    expect(result.starts.every((item) => item.cid === '0001' && !item.invalid)).toBe(true);
    expect(result.starts.filter((item) => item.frames >= 3)).toHaveLength(exhausted || firstHandshake ? 1 : 2);
    // 首次握手失败或后两次都在开通前失败，均只有真正打开的一路可以请求 WASM。
    if (firstHandshake || exhausted) expect(requests).toEqual(['GET']);
  } finally {
    await probe.evaluate((host) => host.dispose());
    await probe.dispose();
  }
}

/**
 * 只用旧 video.release 主动结束一次异常恢复。重试间隔内没有可见播放器，等首帧时则已有新的套接字和端口。
 * 先验证当下确实处在相应阶段，再调用上级接口并跨过原时限，避免仅因关页过早而漏掉迟到的第二次重建或 305。
 */
async function cancelMonitorAttempt(
  page: Page,
  fixture: Awaited<ReturnType<typeof openMonitorHost>>,
  count: number,
  index: number,
  cid: string,
  timing: CancelTiming,
) {
  const { read, probe } = fixture;
  const pause = timing === '重试间隔原号关闭';
  if (pause) {
    // 第一只断线、第二只握手失败都应先被回收。此时再走最初的编号，才能覆盖媒体表已无此路的情况。
    await expect.poll(async () => (await read()).retired).toBe(2);
    await expect.poll(() => page.workers().length).toBe(2 * (count - 1));
  } else {
    const url = await probe.evaluate((host, key) => host.pendingSocketUrl(key), cid);
    if (!url) throw new Error('原号没有正在等待首帧的连接');
    await expect.poll(() => page.workers().some((thread) => thread.url() === url)).toBe(true);
    const thread = page.workers().find((thread) => thread.url() === url)!;
    await expect
      .poll(() => thread.evaluate(() => (self as unknown as { waitingPicture: boolean }).waitingPicture))
      .toBe(true);
  }
  const before = await read();
  expect(before.starts).toHaveLength(count + 1);
  expect(before.starts[count]).toMatchObject({ cid, frames: 0 });
  expect(before.starts[count]!.openMs > 0).toBe(!pause);
  expect(before.queries).toBe(1);
  expect(before.signals).toHaveLength(count);
  await probe.evaluate((host, slot) => host.release(slot), index);
  await expect.poll(async () => (await read()).closed).toEqual(['0']);
  await expect.poll(() => page.workers().length).toBe(2 * (count - 1));
  // 不能只等回调。此处保留默认的 2 秒重试间隔与 15 秒首画上限，额外留 350 ms 给浏览器完成已排队的任务。
  await page.waitForTimeout(pause ? 2350 : 15350);
  const after = await read();
  expect(after.starts).toHaveLength(count + 1);
  expect(after.starts[count]!.frames).toBe(0);
  expect(after.queries).toBe(1);
  expect(after.signals.slice(count)).toEqual([[305, cid]]);
  for (const row of before.starts) {
    if (row.cid === cid) continue;
    expect(after.starts.find((item) => item.cid === row.cid)!.frames).toBeGreaterThan(row.frames);
  }
}

/**
 * 先让全部真实解码器稳定出图，再断开中间一路。用线程与 URL 的实际对应关系选路，
 * 不能依赖并发下 Worker 的创建次序。仅从原始通话编号关闭，观察其余窗口在故障前后持续解码。
 */
async function isolateMonitorDrop(
  page: Page,
  fixture: Awaited<ReturnType<typeof openMonitorHost>>,
  count: number,
  fault: MonitorFault,
) {
  const { probe, read } = fixture;
  const index = Math.floor(count / 2);
  const cid = '000' + (index + 1);
  const active = await read();
  const url = await probe.evaluate((host, key) => host.socketUrl(key), cid);
  const rtp = page.workers().find((worker) => worker.url() === url);
  if (!rtp) throw new Error('未找到指定编号的收包线程');
  await rtp.evaluate(() => (self as unknown as { drop: () => void }).drop());

  const exhausted = fault === '释放不重拨';
  const cancellation = fault === '重试间隔原号关闭' || fault === '重建等首帧原号关闭';
  const replacements = exhausted ? 2 : 1;
  await expect.poll(async () => (await read()).starts.length, { timeout: 15000 }).toBe(count + replacements);
  if (cancellation) {
    await cancelMonitorAttempt(page, fixture, count, index, cid, fault);
  } else if (exhausted) {
    // 故障路已耗尽两次握手，SDK 自行发送一次原号释放。其余窗口不能被动收到 305。
    await expect.poll(async () => (await read()).retired, { timeout: 12000 }).toBe(3);
    await expect.poll(async () => (await read()).signals.length).toBe(count + 1);
    await page.waitForTimeout(350);
  } else {
    await expect.poll(async () => (await read()).visible, { timeout: 12000 }).toBe(count);
    expect((await read()).signals).toHaveLength(count);
    await probe.evaluate((host, slot) => host.release(slot), index);
    await expect.poll(async () => (await read()).closed).toEqual(['0']);
  }
  await expect.poll(() => page.workers().length, { timeout: 8000 }).toBe(2 * (count - 1));
  const settled = await read();
  const attempts = settled.starts.slice(count);
  expect(attempts).toHaveLength(replacements);
  expect(attempts.every((entry) => entry.cid === cid && !entry.invalid)).toBe(true);
  expect(attempts.filter((entry) => entry.frames >= 3)).toHaveLength(fault === '断线恢复' ? 1 : 0);
  expect(settled.signals.slice(count)).toEqual([[305, cid]]);
  expect(settled.visible).toBe(count - 1);
  expect(settled.queries).toBe(cancellation ? 1 : 2);

  // 对每个健康窗口，分别比较故障前、故障路退完和再过三帧时的计数，禁止用其它快路的平均值掩盖单格停流。
  const survivors = active.starts.filter((item) => item.cid !== cid);
  for (const item of survivors) {
    expect(settled.starts.find((entry) => entry.cid === item.cid)!.frames).toBeGreaterThan(item.frames);
  }
  await expect
    .poll(async () => {
      const { starts } = await read();
      return settled.starts
        .filter((entry) => entry.cid !== cid)
        .every((item) => {
          const current = starts.find((entry) => entry.cid === item.cid);
          return current && current.frames >= item.frames + 3 && !current.invalid;
        });
    })
    .toBe(true);
  await probe.evaluate((host, slot) => host.releaseOthers(slot), index);
  // 这里只统计通过上级主动调用的关闭回执。耗尽路径的 305 来自 SDK 内部，不能伪造用户回调。
  return {
    retired: count + replacements,
    closed: exhausted ? count - 1 : count,
    queries: cancellation ? 1 : 2,
    suffix: {
      释放不重拨: '-exhausted',
      断线恢复: '-recovered',
      重试间隔原号关闭: '-retry',
      重建等首帧原号关闭: '-picture',
    }[fault],
  };
}

/**
 * 为标准并发和多路加载异常共用同一套内存预检。独立于页面事件循环看守运行期余量，
 * 触发后只关闭本次隔离页。返回快照前再核对停止原因，不能将已中止的组保存为成功样本。
 */
export async function withStartupMemory(
  page: Page,
  count: number,
  exercise: (snapshot: () => { minimumCommitMiB: number; minimumPhysicalMiB: number }) => Promise<void>,
) {
  if (count !== 4 && count !== 9) throw new Error('并发启动专项仅接受 4、9 路');
  const memory = watchMemory();
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    await memory.ready();
    const initial = memory.read();
    const blocked = memoryBlock(initial, count, false, 64);
    if (blocked) throw new Error('并发启动预检未通过 ' + blocked);
    let minimumCommitMiB = initial.commitMiB!;
    let minimumPhysicalMiB = initial.availableMiB;
    let stopped = '';
    timer = setInterval(() => {
      const sample = memory.read();
      minimumCommitMiB = Math.min(minimumCommitMiB, sample.commitMiB ?? 0);
      minimumPhysicalMiB = Math.min(minimumPhysicalMiB, sample.availableMiB);
      stopped ||= memoryBlock(sample);
      if (stopped) void page.close().catch(() => {});
    }, 500);
    await exercise(() => {
      expect(stopped).toBe('');
      return { minimumCommitMiB, minimumPhysicalMiB };
    });
    expect(stopped).toBe('');
  } finally {
    clearInterval(timer);
    memory.dispose();
  }
}

/**
 * 测试小分辨率下并发冷启动及可选单路断线。与逐路升档共用 Windows 内存保护。独立页面和路由禁用 HTTP 缓存，
 * 报告中的请求数不等同于线上传输次数，不能与 16 路带宽、吞吐或端到端延迟混用。
 */
export async function verifyMonitorStartup(
  page: Page,
  count: number,
  browserName: string,
  files: Record<string, string>,
  fault?: MonitorFault,
) {
  await withStartupMemory(page, count, async (snapshot) => {
    const fixture = await openMonitorHost(page, fault ?? '并发启动', count);
    const { probe, requests, read } = fixture;
    try {
      await expect.poll(async () => (await read()).visible, { timeout: 30000 }).toBe(count);
      const running = await read();
      expect(running.starts).toHaveLength(count);
      expect(running.starts.every((item) => item.invalid === 0 && item.openMs > 0 && item.frameMs >= item.openMs)).toBe(
        true,
      );
      expect(running.responses).toEqual(Array<string>(count).fill('0'));
      expect(page.workers()).toHaveLength(2 * count);
      let expected = { retired: count, closed: count, queries: 0, suffix: '' };
      if (fault) expected = await isolateMonitorDrop(page, fixture, count, fault);
      else await probe.evaluate((host) => host.release());
      await expect.poll(() => page.workers().length, { timeout: 8000 }).toBe(0);
      const result = await read();
      expect(result.retired).toBe(expected.retired);
      expect(result.closed).toEqual(Array<string>(expected.closed).fill('0'));
      expect(result.signals).toHaveLength(count * 2);
      expect(result.queries).toBe(expected.queries);
      expect(result.responses).toEqual(running.responses);
      // 每个原号正好一次 305，按次序无关的方式比较，防止一个号重复而另一个号漏挂。
      const released = result.signals.filter(([op]) => op === 305).map(([, cid]) => cid);
      expect(released.sort()).toEqual(running.starts.map((item) => item.cid).sort());
      const report = {
        files,
        at: new Date().toISOString(),
        browser: page.context().browser()!.version(),
        count,
        ...snapshot(),
        requests: requests.length,
        // 冷启动只计到首次出图为止，重建时是否握手、是否有首帧另从 starts 最后一条核对。
        fault,
        lastOpenMs: Math.max(...running.starts.map((row) => row.openMs)),
        lastFrameMs: Math.max(...running.starts.map((row) => row.frameMs)),
        ...result,
      };
      // 在落盘前核对外置 WASM 数量，避免从前一次成功的摘要或回退下载误判本轮共享正常。
      expect(requests).toEqual(['GET']);
      const cancelled = fault === '重试间隔原号关闭' || fault === '重建等首帧原号关闭';
      const prefix = cancelled ? 'monitor-cancel-' : 'monitor-startup-';
      const path = 'dist/reports/' + prefix + browserName + '-' + count + expected.suffix + '.json';
      writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
      console.log(
        '并发启动',
        count,
        'WASM 请求',
        requests.length,
        '最后打开/首帧 ms',
        report.lastOpenMs,
        report.lastFrameMs,
      );
    } finally {
      if (!page.isClosed()) await probe.evaluate((host) => host.dispose());
      await probe.dispose();
    }
  });
}
