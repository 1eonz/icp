/**
 * 独立 SDK 的监控握手与并发启动夹具。空白上级页仍加载正式经典脚本、真实 RTP/解码线程与播放器。
 * 只替代媒体 WebSocket 对端和共享业务端口，不要求真实平台、设备或 React。灰度和 SSRC 均为合成值。
 */
import { writeFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { watchMemory, memoryBlock } from './ladder-memory';
import type { TestWindow } from './legacy-port';

type Scenario = '断线恢复' | '首次握手失败' | '首次构造失败' | '释放不重拨' | '并发启动';
type Signal = { cid: string; video_ssrc: number; audio_ssrc: number; windowInfos: { playerContainerID: string } };
type Link = {
  rtpHandleWorker: Worker;
  videoDecodeWorker: Worker;
  mediaRebuildProbe: object | null;
  closedByRelease?: boolean;
};
type MonitorHost = TestWindow & {
  localConfig: { decodeType: number; monitorReconnectDelayMs: number; monitorReconnectMaxRetries: number };
  localDispatch: {
    video: {
      monitorVideo(input: { to: string; playerContainerID: string; callback: (data: { rsp: string }) => void }): void;
      release(input: { cid: string; callback: (data: { rsp: string }) => void }): void;
    };
    noplugin: { buildWebsocketCon(param: Signal, type: string, create: unknown): Link };
  };
};

/**
 * 该函数独立序列化到经典收包线程。真实脚本仍从原 URI 经 importScripts 进入。
 * 收到两份合法首包之后才以 40 ms 一帧发送 H.264。每帧重发完整的合成关键帧，便于单独核实重建。
 */
function socketFixture(source: string, units: number[][][], fail: boolean, rejectCreate: boolean) {
  const channel = self as unknown as {
    MozWebSocket?: unknown;
    WebSocket: unknown;
    importScripts(url: string): void;
    drop: () => void;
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
      const fail = (scenario === '首次握手失败' && !urls.length) || (failed && urls.length >= clips.length);
      const rejectCreate = scenario === '首次构造失败' && !urls.length;
      const body = '(' + source + ')(...' + JSON.stringify([script, clips, fail, rejectCreate]) + ');';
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
    return { node, cid: '000' + (slot + 1), to: '8800' + slot, video: 520000 + slot * 2 };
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
    /** 原号已退出后只关闭存活的窗口。不能再释放一次故障路来抵消内部泄漏。 */
    releaseOthers(index: number) {
      for (let i = 0; i < slots.length; i++) if (i !== index) this.release(i);
    },
    /** 只返回合成标识和次数。每次确认恢复同时要求真实输出及原探测器已经核验当前呼叫。 */
    read() {
      return {
        starts,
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
async function openMonitorHost(page: Page, scenario: Scenario, count: number) {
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
export async function verifyMonitorRecovery(page: Page, scenario: Exclude<Scenario, '并发启动'>) {
  const { probe, read, requests } = await openMonitorHost(page, scenario, 1);
  try {
    const firstHandshake = scenario === '首次握手失败' || scenario === '首次构造失败';
    const exhausted = scenario === '释放不重拨';
    await expect.poll(async () => (await read()).visible, { timeout: 15000 }).toBe(1);
    if (!firstHandshake) {
      const rtp = page.workers().find((worker) => worker.url().startsWith('blob:'))!;
      await rtp.evaluate(() => (self as unknown as { drop: () => void }).drop());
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
 * 先让全部真实解码器稳定出图，再断开中间一路。用线程与 URL 的实际对应关系选路，
 * 不能依赖并发下 Worker 的创建次序。仅从原始通话编号关闭，观察其余窗口在故障前后持续解码。
 */
async function isolateMonitorDrop(
  page: Page,
  fixture: Awaited<ReturnType<typeof openMonitorHost>>,
  count: number,
  fault: '断线恢复' | '释放不重拨',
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
  const replacements = exhausted ? 2 : 1;
  await expect.poll(async () => (await read()).starts.length, { timeout: 15000 }).toBe(count + replacements);
  if (exhausted) {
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
  expect(attempts.filter((entry) => entry.frames >= 3)).toHaveLength(exhausted ? 0 : 1);
  expect(settled.signals.slice(count)).toEqual([[305, cid]]);
  expect(settled.visible).toBe(count - 1);
  expect(settled.queries).toBe(2);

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
    suffix: exhausted ? '-exhausted' : '-recovered',
  };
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
  fault?: '断线恢复' | '释放不重拨',
) {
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
      stopped = memoryBlock(sample);
      if (stopped) void page.close().catch(() => {});
    }, 500);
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
      let expected = { retired: count, closed: count, suffix: '' };
      if (fault) expected = await isolateMonitorDrop(page, fixture, count, fault);
      else await probe.evaluate((host) => host.release());
      await expect.poll(() => page.workers().length, { timeout: 8000 }).toBe(0);
      const result = await read();
      expect(result.retired).toBe(expected.retired);
      expect(result.closed).toEqual(Array<string>(expected.closed).fill('0'));
      expect(result.signals).toHaveLength(count * 2);
      expect(result.queries).toBe(fault ? 2 : 0);
      expect(result.responses).toEqual(running.responses);
      // 每个原号正好一次 305，按次序无关的方式比较，防止一个号重复而另一个号漏挂。
      const released = result.signals.filter(([op]) => op === 305).map(([, cid]) => cid);
      expect(released.sort()).toEqual(running.starts.map((item) => item.cid).sort());
      expect(stopped).toBe('');
      const report = {
        files,
        at: new Date().toISOString(),
        browser: page.context().browser()!.version(),
        count,
        minimumCommitMiB,
        minimumPhysicalMiB,
        requests: requests.length,
        // 冷启动计时到首次出图为止，另外将重建明细保留在 starts。两种故障分组不覆盖默认报告。
        fault,
        lastOpenMs: Math.max(...running.starts.map((row) => row.openMs)),
        lastFrameMs: Math.max(...running.starts.map((row) => row.frameMs)),
        ...result,
      };
      const path = 'dist/reports/monitor-startup-' + browserName + '-' + count + expected.suffix + '.json';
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
      // 多次请求即使全部出图也视作退化。尤其要防止发送端过早 close 导致部分浏览器无法克隆模块。
      expect(requests).toEqual(['GET']);
    } finally {
      if (!page.isClosed()) await probe.evaluate((host) => host.dispose());
      await probe.dispose();
    }
  } finally {
    clearInterval(timer);
    memory.dispose();
  }
}

/**
 * 真正的工作线程等待同页编译期间模拟四种故障。拦截器只截取第一个本地响应，
 * 不向站外发请求。验证原工厂可用、挂断优先以及另一条正常连接不被重开。
 */
export async function verifyStartupFailure(
  page: Page,
  scenario: '首次 503' | '下载中挂断' | '一路先退' | '一路拒绝实例化',
) {
  const paired = scenario === '一路先退' || scenario === '一路拒绝实例化';
  const count = paired ? 2 : 1;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let seen = 0;
  await page.route('**/worker/wasm/sdk.wasm', async (route) => {
    if (++seen === 1) {
      if (scenario === '首次 503') return route.fulfill({ status: 503, body: '' });
      await held;
    }
    // 挂断最后一条连接会在此期间 abort。已取消的路由无需再提交响应。
    await route.continue().catch(() => {});
  });
  const { probe, requests, read } = await openMonitorHost(page, '并发启动', count);
  try {
    await expect.poll(() => seen).toBeGreaterThan(0);
    await expect.poll(async () => (await read()).starts.filter((row) => row.openMs).length).toBe(count);
    if (scenario === '下载中挂断' || scenario === '一路先退') {
      await probe.evaluate((host) => host.release(0));
      // 先等待已取消的两只 Worker 实际退出，证明停止不依赖解码初始化完成。
      await expect.poll(() => page.workers().length).toBe((count - 1) * 2);
      expect((await read()).starts[0]?.frames).toBe(0);
    }
    if (scenario === '一路拒绝实例化') {
      const decoder = page.workers().find((worker) => worker.url().endsWith('/video.play.worker.js'))!;
      await decoder.evaluate(() => {
        // 只拒绝一次从 Module 实例化。原工厂的独立 fetch 和按字节实例化必须仍可用。
        const original = WebAssembly.instantiate;
        WebAssembly.instantiate = new Proxy(original, {
          apply(method, owner, args) {
            if (!(args[0] instanceof WebAssembly.Module)) return Reflect.apply(method, owner, args);
            WebAssembly.instantiate = original;
            return Promise.reject(new Error('模拟本路实例化失败'));
          },
        });
      });
    }
    release();
    if (scenario !== '下载中挂断') {
      const remaining = scenario === '一路先退' ? 1 : count;
      await expect.poll(async () => (await read()).visible, { timeout: 15000 }).toBe(remaining);
      await probe.evaluate((host, lastOnly) => host.release(lastOnly ? 1 : undefined), scenario === '一路先退');
    }
    await expect.poll(() => page.workers().length).toBe(0);
    const result = await read();
    expect(result.retired).toBe(count);
    expect(result.starts).toHaveLength(count);
    expect(result.starts.every((item) => !item.invalid)).toBe(true);
    expect(result.closed).toEqual(Array<string>(count).fill('0'));
    expect(result.signals).toHaveLength(2 * count);
    expect(result.queries).toBe(0);
    expect(requests).toHaveLength(scenario === '首次 503' || scenario === '一路拒绝实例化' ? 2 : 1);
  } finally {
    release();
    await probe.evaluate((host) => host.dispose());
    await probe.dispose();
  }
}
