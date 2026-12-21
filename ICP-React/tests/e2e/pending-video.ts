/**
 * 本地 3003 / 3006 主动挂断。对原模块已经发起的一次异步工作暂停交付结果，
 * 不替换 SDK 脚本、真实专用线程或原开停方法。只回传代次状态和计数，不记录设备及媒体数据。
 */
import type { MediaWindow } from './call-probe';

type Stage = 'dom' | 'permission' | 'capture' | 'decode' | 'borrowed';
type AsyncTask = (...args: never[]) => Promise<unknown>;

/**
 * 在已完成模拟器预热的页面内运行，仅挂起第一代的一个等待点。第二代使用原方法。
 * waitForDom 实际找到了容器，init 已完成无硬件的初始化，decode 已完成原能力查询。
 * 暂不让外层 await 返回，以便独立检查接到本地挂断后是否仍要等这些结果。
 */
export function parkVideoOpening({ stage, meeting }: { stage: Stage; meeting: boolean }) {
  const host = window as unknown as MediaWindow & {
    VideoCapture: { prototype: { init: AsyncTask; _acquireMediaStream: AsyncTask; stop: AsyncTask } };
    cloudICP: {
      dispatch: {
        noplugin: {
          waitForDom: AsyncTask;
          checkVideoDecodeSupport: AsyncTask;
          hanndleData_3003_3006: AsyncTask;
        };
      };
    };
  };
  const runtime = host.cloudICP.dispatch.noplugin;
  let ready = false;
  let returned = false;
  let continuation!: () => void;
  const gate = new Promise<void>((resolve) => {
    continuation = resolve;
  });
  // 合成音轨来自独立的无声 Web Audio 目标，视频来自测试画布。先建源再记录基线，直到校验后才关闭，
  // 这样能确认轨道由 SDK 主动停止，不能把测试源自己的销毁当成设备回收成功。
  const source = stage === 'permission' ? new AudioContext() : undefined;
  const stream = source?.createMediaStreamDestination().stream;
  if (stream) stream.addTrack(document.createElement('canvas').captureStream(1).getVideoTracks()[0]!);
  const before = { ...host.callStats };
  const capture = host.VideoCapture.prototype;
  const originalStop = capture.stop;
  const acquire = capture._acquireMediaStream;
  let stopCalls = 0;
  // 业务计数按实例去重。这里另数调用次数，防止一次挂断在设备返回后执行第二次 stop。
  capture.stop = function (...args) {
    stopCalls++;
    return originalStop.apply(this, args);
  };
  const previewId = 'captureContainer_early-test-player';
  const borrowed = stage === 'borrowed' ? document.createElement('div') : undefined;
  if (borrowed) {
    // 在 SDK 之前准备好同名节点，挂断时必须完整保留原对象，不能删除后再创建替身。
    const parent =
      document.getElementById('early-test-player') ?? document.body.appendChild(document.createElement('div'));
    parent.id = 'early-test-player';
    borrowed.id = previewId;
    parent.appendChild(borrowed);
  }
  // 先旁听整个原处理器，等旧处理器真的交还控制权后，再核对新会议仍在。
  const handler = runtime.hanndleData_3003_3006;
  runtime.hanndleData_3003_3006 = function (...args) {
    runtime.hanndleData_3003_3006 = handler;
    const result = handler.apply(this, args);
    result.then(
      () => {
        returned = true;
      },
      () => {
        returned = true;
      },
    );
    return result;
  };
  /** 只截住选中的一次异步返回。在挂起期间先还原入口，后一次同号开通不继承阻塞。 */
  function pause<T extends string>(owner: Record<T, AsyncTask>, key: T) {
    const original = owner[key];
    owner[key] = function (...args) {
      owner[key] = original;
      return original.apply(this, args).then((result) => {
        ready = true;
        return gate.then(() => result);
      });
    };
  }
  if (stage === 'dom') pause(runtime, 'waitForDom');
  else if (stage === 'permission') {
    // 只替代本页首次设备提供者，实际 init、并行 WASM 等待和播放器内的迟到轨道检查仍全部执行。
    capture._acquireMediaStream = () => {
      capture._acquireMediaStream = acquire;
      ready = true;
      return gate.then(() => stream!);
    };
  } else if (stage === 'capture') pause(capture, 'init');
  else pause(runtime, 'checkVideoDecodeSupport');
  host.chooseCall(meeting ? 'conference' : 'video', false, meeting ? 3006 : 3003);
  host.startEarly(!!borrowed);

  /** 只读本轮创建与关闭的差值。一个挂断后又启动的新实例也会增加累计数，不能只看余额。 */
  function read() {
    const s = host.callStats;
    return {
      ready,
      returned,
      workers: s.workersCreated - before.workersCreated,
      stopped: s.workersClosed - before.workersClosed,
      captures: s.captures - before.captures,
      starts: s.capturesStarted - before.capturesStarted,
      releases: s.capturesStopped - before.capturesStopped,
      mounted: s.mounted - before.mounted,
      unmounted: s.playersStopped - before.playersStopped,
      earlyDecoders: s.unstartedStopped - before.unstartedStopped,
      decoders: s.initializedDecoders - before.initializedDecoders,
      requested: s.requestedDevices - before.requestedDevices,
      sent: s.stopsSent - before.stopsSent,
      acknowledged: s.stopAcknowledged - before.stopAcknowledged,
      invalid: s.invalidStops - before.invalidStops,
      intervals: s.intervals - before.intervals,
      activeAudio: s.audioCreated - before.audioCreated - (s.audioClosed - before.audioClosed),
      preview: !!document.getElementById(previewId),
      borrowed: !!borrowed && document.getElementById(previewId) === borrowed,
      stopCalls,
      tracks:
        stream
          ?.getTracks()
          .map((track) => track.readyState)
          .sort() ?? [],
    };
  }
  return {
    read,
    /** 原主动挂断入口重复调用，不伪造服务器关闭，不触发模拟器的兜底停止。 */
    close() {
      host.closeCall();
      host.closeCall();
      return read();
    },
    /** 仍用 4001 和相同窗口，反向切换电话与会议。 */
    openNext() {
      host.chooseCall(meeting ? 'video' : 'conference', false, meeting ? 3003 : 3006);
      host.startEarly(true);
    },
    /** 新路挂载之后才交还旧路的结果，不得触发后续旧路挂载或设备启动。 */
    resume() {
      continuation();
    },
    /** 包含异常退出时的测试夹具清理。实际断言只采用调用本方法之前的轨道和设备状态。 */
    async dispose() {
      continuation();
      // 上级借出的节点由测试宿主归还，避免影响同一页面上的下一轮。
      borrowed?.remove();
      capture.stop = originalStop;
      capture._acquireMediaStream = acquire;
      for (const track of stream?.getTracks() ?? []) if (track.readyState !== 'ended') track.stop();
      await source?.close();
    },
  };
}
