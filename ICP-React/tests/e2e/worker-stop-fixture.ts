/**
 * 在受控站点给两端加入停止观测点。共享计数器让页面能在 Worker 被终止后读取最后执行到的位置，
 * 不依赖控制台送达、网络请求或 Worker 已经退出的消息队列。隔离响应头只用于测试文档。
 */
import type { Page } from '@playwright/test';
import { withPageShutdown, withWorkerShutdown } from '../../build/bridge-source';
import { fixtureScript, substitute, withFrameOwner, withOpeningChecks } from './media-fixture';
import { withSoftwareFrames } from '../../build/software-frame';
import { withContinuity } from './continuity-probe';
import { traceCodec, traceWorker } from './decode-probe';
import { withWorkerSurface } from './worker-surface';

export interface StopProbe extends Window {
  stopCounters: Int32Array;
  stopResults: string[];
}

/**
 * 每页安装一组原子计数，RTP 和解码各四项，分别为探针就绪、页面下发、线程进入、清理完成。
 * 探针消息先于原初始化排入同一个 Worker。原 CMD_STOP 的数据对象及所有业务消息均原样转发。
 */
export function installStopProbe() {
  if (!window.crossOriginIsolated) throw new Error('本地停止探针需要隔离文档');
  const host = window as unknown as StopProbe;
  host.stopCounters = new Int32Array(new SharedArrayBuffer(8 * Int32Array.BYTES_PER_ELEMENT));
  host.stopResults = [];
  const Original = window.Worker;
  window.Worker = class extends Original {
    constructor(script: string | URL, options?: WorkerOptions) {
      super(script, options);
      const url = String(script);
      const decoder = url.includes('video.play.worker.js');
      if (!decoder && !url.startsWith('blob:')) return;
      const offset = decoder ? 4 : 0;
      this.postMessage({ icpStopCounters: host.stopCounters });
      this.postMessage = new Proxy(this.postMessage, {
        apply(method, receiver, args) {
          if (args[0]?.type === 101) Atomics.add(host.stopCounters, offset + 1, 1);
          return Reflect.apply(method, receiver, args);
        },
      });
    }
  };
}

/** 只标记真实页面派发的 101，不把自愈时的直接 onmessage 调用计入主动停止。 */
function observeWorker(source: string, decoder: boolean, confirm: boolean) {
  const offset = decoder ? 4 : 0;
  const counter = (slot: number) =>
    'if(event.ports && icpStopCounters) Atomics.add(icpStopCounters,' + (offset + slot) + ',1);';
  const setup = `
    let icpStopCounters;
    self.addEventListener("message", event => {
      if (!event.data?.icpStopCounters) return;
      event.stopImmediatePropagation();
      icpStopCounters = event.data.icpStopCounters;
      Atomics.add(icpStopCounters, ${offset}, 1);
    }, true);
  `;
  const begin = 'case ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP: {';
  const end = decoder ? 'g_yuvStatTime = 0;' : 'workerPort = null;';
  const pos = source.indexOf(begin);
  if (pos < 0) throw new Error('找不到停止分支');
  const body = source.slice(pos);
  const terminal = body.indexOf(end);
  if (terminal < 0 || terminal > body.indexOf('break;')) throw new Error('停止分支末尾未核对');
  let script = substitute(source, begin, begin + counter(2));
  const tail = script.slice(pos);
  const replaced = substitute(tail, end, end + counter(3));
  script = script.slice(0, pos) + replaced;
  // 先在原脚本插入进度计数，再复用独立候选的确认逻辑。进入计数不依赖最终回报能否送达。
  return setup + '\n' + (confirm ? withWorkerShutdown(script, decoder) : script);
}

/** 仅对原模拟页开启跨源隔离。正式页面、原 Worker 路径和服务器均无需增加响应头。 */
export async function prepareStopProbe(
  page: Page,
  baseURL: string,
  confirm: boolean,
  guardOpening = false,
  clock: 'off' | 'original' | 'aligned' = 'off',
  surface = false,
  observeMemory = false,
  degrade = false,
) {
  if (surface && clock !== 'aligned') throw new Error('离屏转换只允许使用校时纯视频源');
  // 三类业务组合使用普通页面独立验证，避免把跨源隔离当作正式运行前提。
  const mock = new URL('sdk/multi/mock-monitor.html', baseURL);
  if (guardOpening) {
    await page.addInitScript(() => {
      (window as unknown as StopProbe).stopResults = [];
    });
  } else {
    await page.route(mock.href, async (route) => {
      const response = await route.fetch({ maxRedirects: 0 });
      await route.fulfill({
        response,
        headers: {
          ...response.headers(),
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
        },
      });
    });
    await page.addInitScript(installStopProbe);
  }
  await fixtureScript(page, baseURL, 'js/mock-monitor.js', (source) => {
    const shell = substitute(
      source,
      'if (st.shell) st.shell.terminate();',
      'if (!st.ws && st.shell) st.shell.terminate();',
    );
    const cleanup = substitute(
      shell,
      'if (st.decode) st.decode.terminate();',
      'if (!st.ws && st.decode) st.decode.terminate();',
    );
    // 同一个脚本只安装一次响应处理，避免第二次路由把停止清理或送流统计覆盖掉。
    return clock === 'off' ? cleanup : withContinuity(cleanup, clock === 'aligned');
  });
  await fixtureScript(page, baseURL, 'js/huaweiSDK/ICPSDK_ALL.js', (source) => {
    const guarded = withFrameOwner(guardOpening ? withOpeningChecks(source) : source);
    return confirm ? withPageShutdown(guarded, true) : guarded;
  });
  await fixtureScript(page, baseURL, 'js/worker/rtp.handle.worker.js', (source) =>
    observeWorker(source, false, confirm),
  );
  await fixtureScript(
    page,
    baseURL,
    'js/worker/video.play.worker.js',
    (source) => {
      let worker = observeWorker(source, true, confirm);
      if (observeMemory) {
        // getter 在采样时读取当前视图。增长会替换 HEAP8，不能在这里缓存视图或引用上一代 WASM 实例。
        worker +=
          '\nself.icpReadLinear = () => ({ cid: g_cid, bytes: wasmInstance?.HEAP8.byteLength, tier: g_decodeTier });';
      }
      if (degrade) {
        // 调用已存在的故障降级入口。只在测试上下文保留触发器，不伪造页面通知或改变看门狗阈值。
        worker = withSoftwareFrames(worker);
        // 只记录第一张软件帧的格式，用真实输出类型区分 I420 的 112 和 BGRX 等原生 115，不保存像素。
        const sample = 'const handleFrame = (videoFrame) => {';
        worker = substitute(
          worker,
          sample,
          sample +
            '\nif (g_decodeTier===1 && !self.icpFirstSoftware) self.icpFirstSoftware={format:videoFrame.format};',
        );
        // 下一任务触发降级，以便 Playwright 能在旧解码器由原 128 分支终止之前收回 evaluate 的返回值。
        worker += '\nself.icpTestDegrade = () => { setTimeout(() => void triggerDegrade("local-playback-test"),0); };';
      }
      if (clock === 'off') return worker;
      const traced = traceWorker(worker);
      return surface ? withWorkerSurface(traced) : traced;
    },
    !guardOpening,
  );
  if (clock !== 'off') await fixtureScript(page, baseURL, 'js/worker/webcodecs.js', traceCodec);
}
